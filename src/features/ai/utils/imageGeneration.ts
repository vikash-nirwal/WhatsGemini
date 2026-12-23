import { tagPurpose } from "../../spending/tokenUsage";
import { askedFramingLine, FOLLOW_ASKED_FRAMING, framingFromWords } from "./pictureFraming";
import { nameLabels, namesIn, PersonKind, withoutNames } from "./hideNames";
import { AISafetySettings, SDImageParams, ArtStyle, ImageShot, LocalImageSettings, PictureKind } from "../../../types";
import { appendCharacterImages } from "./imageProcessing";
import { generateSDImage } from "./sdWebuiUtils";
import { UsageInfo } from "../types";
import { looksBlocked, toneLadder, ToneLevel, toneLevel, toneRetryOn } from "./imageTone";
import { calibrationKey, loadCalibration, startLevel } from "./imageCalibration";
import type { ImageOverrides } from "../imagePresets";
import { ChatProviderAdapter, ComfyDrawOptions, ComfyDrawRequest, ContentBlockedError, ImageProviderAdapter, NamedReferenceImages, ProviderRuntimeConfig } from "../providers/types";
import { IMAGE_PROVIDERS } from "../providers/registry";
import { ART_STYLE_CLAUSES, DEFAULT_ART_STYLE } from "../../../utils/constants";
import { AppearanceLock, applyAppearanceLocks, buildAppearanceLockInstruction } from "./appearanceLock";
import { ADULT_PICTURE_RULE, adultGuideFor, buildImagePromptRequest, ImagePromptTarget, parseImagePromptReply, parseShotsReply } from "./imagePromptGuide";
import { RATING_RULE, SceneRating, SHOT_RATING_RULE, takeRating } from "../comfyui/sceneRating";
import { looksLikePromptRefusal, looksLikeRefusal } from "./refusal";

// A room's OTHER participants (never the speaking character, who is passed
// separately as characterImages/characterName below) - name + raw appearance
// image refs (local: paths or data: URLs, same shape as Character.appearanceImages)
// for every other character present, so a "picture of us together" request in
// a group chat can actually draw everyone instead of just whoever is replying.
export interface RoomReferenceCharacter {
  name: string;
  images: string[];
}

// The derivation prompt below instructs the model to append a trailing
// [Image Context: ...] tag to its reply so it can recall what it sent in later
// turns - that tag needs to stay in the persisted message text (it's fed back
// as history), but isn't meant for the user to actually see or get when
// copying the message. Callers that render/copy message text should run it
// through this first; the DB/history copy stays untouched.
// Only the tag itself: it used to match through to the end of the text, so a
// warning or note added after it (a failed or toned-down picture) vanished.
export const stripImageContextTag = (text: string): string =>
  text.replace(/[ \t]*\n*\[Image Context:[^\]]*\]/gi, "").trimEnd();

export interface ImageDerivationResult {
  derivedImagePrompt: string;
  derivedParams: SDImageParams;
  derivedSummary: string;
  usage?: UsageInfo;
  // The text model refused to describe or prompt the picture. There is no
  // prompt then, and nothing should be sent to the image provider.
  refused?: boolean;
  // Who the prompt calls what ("Aria" -> "the woman"): the prompt has no
  // names left, and the picture's references get the same labels.
  labels?: Record<string, string>;
  // How explicit the prompt writer says the picture is, when it was asked
  // (an 18+ ComfyUI workflow to choose, comfyui/sceneRating.ts).
  rating?: SceneRating;
  // A series of shots (seriesRule): every shot, the first being
  // derivedImagePrompt, each with its own rating. Missing for one picture.
  shots?: ImageShot[];
}

// Everyone a picture's prompt may name, for keeping names from the prompt
// writer (hideNames.ts): the people drawn from references (the replying
// character first, then the others present), everyone else who may come up
// (you, people in the chat or the world), and what each of them is.
export interface PromptPeople {
  references: (string | undefined)[];
  others: string[];
  kindOf?: (name: string) => PersonKind | undefined;
}

// The labels for everyone the text mentions; the references always get one,
// as the picture's legend names them.
const labelsFor = (people: PromptPeople, text: string, locks: AppearanceLock[]): Map<string, string> =>
  nameLabels([...people.references, ...namesIn(text, [...locks.map((l) => l.name), ...people.others])], people.kindOf);

const relabel = (locks: AppearanceLock[], labels: Map<string, string>): AppearanceLock[] =>
  locks.map((l) => ({ ...l, name: labels.get(l.name.trim()) || l.name }));

// A refusal sent as a prompt gets drawn ("I can't create..." rendered as a
// picture), so a refused or blocked prompt call stops the picture instead.
export const IMAGE_PROMPT_REFUSED_MESSAGE =
  "The text model wouldn't write the prompt for this picture, so nothing was sent to the image or video generator. Try again, or pick a text model that allows this content.";

export class ImagePromptRefusedError extends Error {
  constructor() {
    super(IMAGE_PROMPT_REFUSED_MESSAGE);
    this.name = "ImagePromptRefusedError";
  }
}

// Appended to the character's reply, like the other image warnings.
export const IMAGE_PROMPT_REFUSED_WARNING = `\n\n[Warning: ${IMAGE_PROMPT_REFUSED_MESSAGE}]`;

// A reply's text without the notes about its picture (refused, failed,
// toned down), for when the picture is drawn again (2026-11-19).
export const withoutPictureWarnings = (text: string): string =>
  text
    .split(IMAGE_PROMPT_REFUSED_WARNING).join("")
    .replace(/\n*\[Warning: Image generation failed[^\]]*\]/g, "")
    .replace(/\n*\[Note: the picture was toned down[^\]]*\]/g, "")
    .replace(/\n*\[Note: the picture was drawn again[^\]]*\]/g, "");

// The in-character SCENE in an 18+ chat: the chat model knows the content
// rule from its system prompt, but still described sex scenes in soft focus,
// and the prompt writer can only draw what the scene says.
export const ADULT_SCENE_NOTE =
  " This is an adult chat: if the moment is nude or sexual, say plainly what is showing and what is happening (bare body parts, the act, the position) instead of softening it or cutting away, and keep how the picture is taken just as the conversation asks for it (a mirror selfie, from behind, the pose); if it isn't, don't make it so.";

// Step 1 of an image request: the text model writes the picture's prompt and
// the character's reply. Two calls, because one call doing both did neither
// well and, when it broke the PROMPT/SUMMARY format, sent the user's own
// message to the image model as the prompt:
//   1. In character, with the chat's history: the reply, plus a plain
//      description of what the picture shows (who, how they look right now,
//      what they're doing, where, the light, the framing).
//   2. Out of character: that description rewritten as a prompt for the
//      image model actually in use (`target`, see imagePromptGuide.ts):
//      tags for Stable Diffusion, Pony's score tags, prose for FLUX or OpenAI.
// Skipped in favor of the prior prompt/params when regenerating an image.
//
// isCharacterInitiated distinguishes two very different situations that both flow
// through this function: a real user turn (toggle + message, which may or may not
// literally ask for a picture in its text) vs. a character-initiated follow-up
// (no user message at all - the character is choosing to share a picture on its
// own). Conflating them used to make every image reply say "here's the picture you
// asked for" even when the user's actual text never asked for one.
export const deriveImagePrompt = async (
  chatAdapter: ChatProviderAdapter,
  chatConfig: ProviderRuntimeConfig,
  selectedModel: string,
  turnConfig: { temperature?: number; maxOutputTokens?: number; systemInstruction?: string; safetySettings?: AISafetySettings },
  historyForSdk: import("../types").ChatMessage[],
  prompt: string,
  imageGenPrompt: string,
  target: ImagePromptTarget,
  existingImagePrompt: string | undefined,
  existingImageParams: SDImageParams | undefined,
  signal?: AbortSignal,
  isCharacterInitiated = false,
  isAutoSelfie = false,
  artStyle?: ArtStyle,
  // Locked looks (#34) of the characters who may appear in the picture.
  appearanceLocks: AppearanceLock[] = [],
  people?: PromptPeople,
  // A selfie the character takes, when the user asked for one or it's an
  // auto-selfie; every other picture is seen through the user's eyes.
  selfie = isAutoSelfie || framingFromWords(prompt).kind === "selfie",
  // Ask the prompt writer to rate the picture (sceneRating.ts).
  askRating = false,
  // An 18+ chat: the picture may be as explicit as the scene
  // (ADULT_PICTURE_RULE); a series of shots (seriesRule), and a redraw's
  // saved shots.
  { adult = false, shots = 1, existingShots, motion }: { adult?: boolean; shots?: number; existingShots?: ImageShot[]; motion?: string } = {}
): Promise<ImageDerivationResult> => {
  const lockStyle = target.tags ? "tags" : "sentences";
  // A refusal saved as an earlier picture's prompt isn't redrawn either.
  if (existingImagePrompt && looksLikePromptRefusal(existingImagePrompt)) {
    return { derivedImagePrompt: "", derivedParams: {}, derivedSummary: "", refused: true };
  }
  if (existingImagePrompt) {
    // A prompt saved before names were kept from the prompt writer still
    // has them; it gets the same labels a new one would.
    const labels = people ? labelsFor(people, existingImagePrompt, appearanceLocks) : undefined;
    const redrawn = (saved: string) => labels ? applyAppearanceLocks(withoutNames(saved, labels), relabel(appearanceLocks, labels), lockStyle) : applyAppearanceLocks(saved, appearanceLocks, lockStyle);
    const regenSummary = isCharacterInitiated || isAutoSelfie
      ? "Here's another look at that same moment.\n[Image Context: Retrying generation of the previous scene]"
      : "Here is the regenerated image you requested.\n[Image Context: Retrying generation of the previous scene]";
    return {
      // Re-applied so a look locked after the first try still reaches the redraw.
      derivedImagePrompt: redrawn(existingImagePrompt),
      derivedParams: existingImageParams || {},
      derivedSummary: regenSummary,
      labels: labels && Object.fromEntries(labels),
      shots: existingShots && existingShots.length > 1 ? existingShots.map((shot) => ({ ...shot, prompt: redrawn(shot.prompt) })) : undefined,
    };
  }

  // Fewer refusals (2026-12-17): worded as the story situation it is.
  // "(INTERNAL DIRECTIVE)", "IN CHARACTER" and "MUST INCLUDE" mid-roleplay
  // read like an injected instruction and drew refusals. The SCENE/REPLY
  // format and the [Image Context] tag are unchanged, so parsing is too.
  const requestContext = isCharacterInitiated
    ? "You're sending a follow-up message, and you've decided on your own to share a picture with it. Nobody asked for one; it just fits the moment."
    : isAutoSelfie
      ? `You're replying to the user's message ("${prompt}"), and you've decided on your own to attach a selfie. They didn't ask for one; it just fits the moment.`
      : `The user's message: "${prompt}"\nA picture goes with your reply. Base it on that message and the scene so far; only treat the message as asking for a picture if it actually does.`;

  const summaryInstruction = isCharacterInitiated || isAutoSelfie
    ? "<Your reply, in character and in your usual voice. Mention the picture as your own idea, never as something the user asked for."
    : "<Your reply to the user's message, in character and in your usual voice. Only say you're sending the picture they asked for if their message actually asked for one; otherwise just reply to what they said.";

  // Who is in it and from where (2026-11-23): pictures mixed in other
  // characters from the chat or the story, and came out as selfies or from
  // a stranger's angle. Now it's only the character replying, seen through
  // the user's eyes, unless it's a selfie.
  const selfieStyleHint = isAutoSelfie
    ? " It's a casual selfie you took yourself (close or medium shot, arm's length), but the pose, expression, outfit, setting and mood are yours to choose for the moment."
    : "";
  // A mirror selfie asked for in words is a photo of you in a mirror, not a
  // selfie at arm's length (pictureFraming.ts), and an angle asked for wins.
  const asked = framingFromWords(prompt);
  const whoAndWhere = (asked.kind === "photo" && !isAutoSelfie
    ? " The picture shows only you: no one else from this conversation or story is in it, not even in the background. It's a photo of yourself that you take and send: a mirror shot, one a friend took or on a timer, whichever the conversation asks for."
    : selfie
    ? " The picture shows only you: no one else from this conversation or story is in it, not even in the background. It's a selfie you took yourself, at arm's length."
    : " The picture shows only you: no one else from this conversation or story is in it, not even in the background. It's seen through the user's own eyes, from where they are with you (first-person point of view): you as they see you right now, not a selfie, and the user isn't in it.") + ` ${FOLLOW_ASKED_FRAMING}${asked.angles.length ? ` ${askedFramingLine(asked)}` : ""}`;

  const scenePrompt = `${requestContext}

Answer in two sections, like this:

SCENE:
<What the picture shows, in plain sentences, following what the conversation has said about this moment (what you wear now, where you are, what you're doing, how the picture is taken) rather than your usual look or a stock pose: who is in it and exactly how they look right now (face, hair, build, outfit), what they're doing and their expression, where it is, the light and mood, and the framing (close-up, upper body, full body, wide shot). Make it match everything this conversation has established. Plain description only: no style keywords or prompt jargon.${whoAndWhere}${selfieStyleHint}${adult ? ADULT_SCENE_NOTE : ""}${shots > 1 ? (motion ? motionSceneNote(shots, motion) : seriesSceneNote(shots)) : ""}>

REPLY:
${summaryInstruction} End it with [Image Context: <a short description of the picture>] so you remember what you sent.>`;

  tagPurpose("picture-prompt");
  const sceneResult = await chatAdapter.generateChat(
    {
      model: selectedModel,
      systemInstruction: turnConfig.systemInstruction,
      temperature: turnConfig.temperature,
      maxOutputTokens: turnConfig.maxOutputTokens,
      safetySettings: turnConfig.safetySettings,
      history: historyForSdk,
      prompt: scenePrompt,
      signal,
    },
    chatConfig
  );
  const { scene: namedScene, reply } = parseSceneReply(sceneResult.text || "", prompt);
  // A whole reply that refuses has no SCENE label, so its fallback scene
  // would quote the refusal; check both.
  if (looksLikeRefusal(namedScene) || looksLikeRefusal(reply)) {
    return { derivedImagePrompt: "", derivedParams: {}, derivedSummary: reply, usage: sceneResult.usage, refused: true };
  }

  // Folds the character's chosen art style (see ArtStyle/ART_STYLE_CLAUSES,
  // constants.ts) into the same instruction that already carries the user's
  // global base-style preference, so an in-chat auto-selfie or requested
  // image matches the character's established look the same way their main
  // avatar and emotion portraits already do (generateAvatarImage, aiSlice.ts).
  const artStyleClause = ART_STYLE_CLAUSES[artStyle || DEFAULT_ART_STYLE];
  // The in-character call knows everyone by name; the prompt writer doesn't
  // (hideNames.ts). It gets "the woman", "the man" in the scene and in the
  // locked looks, and the prompt it writes has no names to take out.
  const labels = people ? labelsFor(people, namedScene, appearanceLocks) : undefined;
  const scene = labels ? withoutNames(namedScene, labels) : namedScene;
  const locks = labels ? relabel(appearanceLocks, labels) : appearanceLocks;
  let composed: Awaited<ReturnType<typeof composeImagePrompt>>;
  try {
    composed = await composeImagePrompt(chatAdapter, chatConfig, selectedModel, {
      target,
      scene,
      baseStyle: imageGenPrompt,
      artStyleClause,
      lockInstruction: buildAppearanceLockInstruction(locks),
      extra: soloRule(labels?.get((people?.references[0] || "").trim()), asked.kind === "photo" && !isAutoSelfie ? "photo" : selfie),
      safetySettings: turnConfig.safetySettings,
      signal,
      askRating,
      adult,
      shots,
      motion,
    });
  } catch (err) {
    if (!(err instanceof ImagePromptRefusedError)) throw err;
    return { derivedImagePrompt: "", derivedParams: {}, derivedSummary: reply, usage: sceneResult.usage, refused: true };
  }

  // Models still paraphrase sometimes; make sure each locked look is there.
  // A name the prompt writer brought back anyway is taken out again.
  const written = labels ? withoutNames(composed.prompt || scene, labels) : composed.prompt || scene;
  const derivedImagePrompt = applyAppearanceLocks(written, locks, lockStyle);
  return {
    derivedImagePrompt,
    derivedParams: composed.params as SDImageParams,
    derivedSummary: reply,
    usage: addUsage(sceneResult.usage, composed.usage),
    labels: labels && Object.fromEntries(labels),
    rating: composed.rating,
    shots: finishShots(composed.shots, labels, locks, lockStyle),
  };
};

// With a separate picture prompt model (2026-12-11): the chat model only
// writes the reply, and this model writes the picture's prompt from a short
// brief of the scene (sceneBrief.ts) instead of the whole chat. Names are
// swapped for labels as in deriveImagePrompt; a refusal or a blocked call
// means no picture, and the reply stays.
export const composeFromSceneBrief = async (
  promptAdapter: ChatProviderAdapter,
  promptConfig: ProviderRuntimeConfig,
  promptModel: string,
  {
    brief, target, imageGenPrompt, artStyle, appearanceLocks = [], people, selfie, kind, safetySettings, signal, askRating = false, adult = false, shots = 1, motion,
  }: {
    brief: string;
    target: ImagePromptTarget;
    imageGenPrompt: string;
    artStyle?: ArtStyle;
    appearanceLocks?: AppearanceLock[];
    people?: PromptPeople;
    // The picture's kind; a bare selfie flag means a selfie or your view.
    selfie?: boolean;
    kind?: PictureKind;
    safetySettings?: AISafetySettings;
    signal?: AbortSignal;
    askRating?: boolean;
    adult?: boolean; // an 18+ chat (ADULT_PICTURE_RULE)
    shots?: number; // a series of this many shots (seriesRule)
    motion?: string; // the move those shots show as frames (motionRule, #297)
  }
): Promise<Omit<ImageDerivationResult, "derivedSummary">> => {
  const lockStyle = target.tags ? "tags" : "sentences";
  const labels = people ? labelsFor(people, brief, appearanceLocks) : undefined;
  const scene = labels ? withoutNames(brief, labels) : brief;
  const locks = labels ? relabel(appearanceLocks, labels) : appearanceLocks;
  let composed: Awaited<ReturnType<typeof composeImagePrompt>>;
  try {
    composed = await composeImagePrompt(promptAdapter, promptConfig, promptModel, {
      target,
      scene,
      baseStyle: imageGenPrompt,
      artStyleClause: ART_STYLE_CLAUSES[artStyle || DEFAULT_ART_STYLE],
      lockInstruction: buildAppearanceLockInstruction(locks),
      extra: soloRule(labels?.get((people?.references[0] || "").trim()), kind ?? Boolean(selfie)),
      safetySettings,
      signal,
      askRating,
      adult,
      shots,
      motion,
    });
  } catch (err) {
    if (!(err instanceof ImagePromptRefusedError)) throw err;
    return { derivedImagePrompt: "", derivedParams: {}, refused: true };
  }
  const written = labels ? withoutNames(composed.prompt || scene, labels) : composed.prompt || scene;
  return {
    derivedImagePrompt: applyAppearanceLocks(written, locks, lockStyle),
    derivedParams: composed.params as SDImageParams,
    usage: composed.usage,
    labels: labels && Object.fromEntries(labels),
    rating: composed.rating,
    shots: finishShots(composed.shots, labels, locks, lockStyle),
  };
};

// Each shot of a series gets what the single prompt gets: names taken out
// again and the locked looks made sure of.
const finishShots = (shots: ImageShot[] | undefined, labels: Map<string, string> | undefined, locks: AppearanceLock[], lockStyle: "tags" | "sentences"): ImageShot[] | undefined =>
  shots?.map((shot) => ({ ...shot, prompt: applyAppearanceLocks(labels ? withoutNames(shot.prompt, labels) : shot.prompt, locks, lockStyle) }));

// The in-character SCENE for a series: how the moment unfolds, so the prompt
// writer has more than one instant to spread across the shots.
export const motionSceneNote = (frames: number, motion: string): string =>
  ` The picture is a motion sequence of ${frames} frames, a split second apart, of this move: ${motion.trim()}. Describe where it starts, then in a sentence or two how the body moves through it to the end. The camera, the place and the light stay as they are.`;
export const seriesSceneNote = (shots: number): string =>
  ` There are ${shots} different pictures of this scene, not one picture ${shots} times: after describing what they share (you, what you wear, the place), add a sentence for each, "Picture 1: ..." to "Picture ${shots}: ...", saying what you're doing in it, your pose, what you feel and how it shows on your face, and how it's taken. Make each clearly different from the others, drawn from what is happening, what was asked for and how you feel right now. What the user asked to see holds in all of them unless they asked for different things.`;

// The same rule for the prompt writer, who may still find other people in
// the description: one person, and whose eyes the picture is seen through.
export const soloRule = (label: string | undefined, kind: boolean | PictureKind): string => {
  const who = label || "the main character";
  const shot = pictureKindOf(kind);
  const framing: Record<PictureKind, string> = {
    selfie: `It's a selfie ${who} is taking at arm's length.`,
    photo: `It's a photo of ${who} that ${who} is sending: a mirror shot, one a friend took, or on a timer, whichever fits; ${who} knows it's being taken. Not a selfie at arm's length, and the viewer isn't shown.`,
    pov: `It's seen through the viewer's own eyes (first-person point of view, POV): ${who} as the viewer sees them, usually looking at the viewer. Not a selfie, and the viewer isn't shown.`,
    narrator: `Nobody is taking a photo: it's a still of this moment, like a frame from a film. If the description has the viewer there with ${who} in person, show it through the viewer's own eyes (POV, the viewer not shown); otherwise show ${who} wherever they are, unposed and not looking at the camera.`,
  };
  return `Only one person is in the picture: ${who}. Leave out everyone else the description mentions, even in the background (for tag-based models, say solo). ${framing[shot]} ${FOLLOW_ASKED_FRAMING}`;
};

// A selfie flag from older callers is a selfie or the viewer's own eyes.
export const pictureKindOf = (kind: boolean | PictureKind | undefined): PictureKind =>
  typeof kind === "string" ? kind : kind ? "selfie" : "pov";

// The SCENE and REPLY sections of the in-character call. Older models
// sometimes answer PROMPT/SUMMARY or skip the labels; whatever comes back,
// the image model gets a description of the moment, never just the user's
// message.
export const parseSceneReply = (text: string, userMessage: string): { scene: string; reply: string } => {
  const sceneMatch = text.match(/(?:SCENE|PROMPT):\s*([\s\S]*?)(?=\n\s*(?:REPLY|SUMMARY|PARAMS):)/i);
  const replyMatch = text.match(/(?:REPLY|SUMMARY):\s*([\s\S]*)$/i);
  const reply = (replyMatch ? replyMatch[1] : text.replace(/(?:SCENE|PROMPT):\s*/i, "")).trim();
  const scene = sceneMatch?.[1].trim()
    || `The picture goes with this moment in the chat. The user said: "${userMessage.trim()}". The reply that comes with the picture: "${stripImageContextTag(reply)}"${/\[Image Context:\s*([^\]]+)\]/i.test(reply) ? `. It shows: ${reply.match(/\[Image Context:\s*([^\]]+)\]/i)![1].trim()}` : ""}`;
  return { scene, reply };
};

const addUsage = (a?: UsageInfo, b?: UsageInfo): UsageInfo | undefined =>
  a && b ? { inputTokens: a.inputTokens + b.inputTokens, outputTokens: a.outputTokens + b.outputTokens, totalTokens: a.totalTokens + b.totalTokens } : a || b;

// Step 2 on its own: a description of a picture in, a prompt for this image
// model out. Also used for portraits and backdrops. A call that fails for a
// technical reason falls back to the description itself, so the picture
// still gets made. A refusal, in words or as a provider block, throws
// ImagePromptRefusedError instead: falling back there sent the plain-prose
// description to tag models like SDXL, and the refusal text itself got drawn.
// The chat's safety settings go with the call, as they do with the chat's
// own calls; without them Gemini applies its stricter defaults here alone.
export const composeImagePrompt = async (
  chatAdapter: ChatProviderAdapter,
  chatConfig: ProviderRuntimeConfig,
  model: string,
  { target, scene, baseStyle, artStyleClause, lockInstruction, extra, safetySettings, signal, askRating = false, adult = false, shots = 1, motion }: { target: ImagePromptTarget; scene: string; baseStyle?: string; artStyleClause?: string; lockInstruction?: string; extra?: string; safetySettings?: AISafetySettings; signal?: AbortSignal; askRating?: boolean; adult?: boolean; shots?: number; motion?: string }
): Promise<{ prompt: string; params: Record<string, unknown>; usage?: UsageInfo; rating?: SceneRating; shots?: ImageShot[] }> => {
  try {
    tagPurpose("picture-prompt");
    const rule = askRating ? (shots > 1 ? SHOT_RATING_RULE : RATING_RULE) : "";
    const result = await chatAdapter.generateChat(
      { model, history: [], prompt: buildImagePromptRequest({ target, scene, baseStyle, artStyleClause, lockInstruction, extra: [extra, rule].filter(Boolean).join("\n"), adult, shots, motion }), temperature: 0.7, safetySettings, signal },
      chatConfig
    );
    if (shots > 1) {
      // A series: each shot with its own rating. A refused first shot is a
      // refusal; a later one that reads like one is dropped.
      const { shots: written, params } = parseShotsReply(result.text || "", target.wantsParams, takeRating);
      if (!written.length || looksLikePromptRefusal(written[0].prompt)) {
        if (looksLikePromptRefusal(result.text || "")) throw new ImagePromptRefusedError();
        return { prompt: scene, params, usage: result.usage };
      }
      const kept = written.filter((shot) => !looksLikePromptRefusal(shot.prompt)).slice(0, shots).map((shot) => ({ prompt: shot.prompt, rating: askRating ? shot.rating : undefined }));
      return { prompt: kept[0].prompt, params, usage: result.usage, rating: kept[0].rating, shots: kept.length > 1 ? kept : undefined };
    }
    // The rating tag comes out first, so it never reaches the image model
    // or breaks the PARAMS JSON it may follow.
    const { text, rating } = takeRating(result.text || "");
    const { prompt, params } = parseImagePromptReply(text, target.wantsParams);
    if (looksLikePromptRefusal(prompt)) throw new ImagePromptRefusedError();
    return { prompt: prompt || scene, params, usage: result.usage, rating: askRating ? rating : undefined };
  } catch (err) {
    if (signal?.aborted || err instanceof ImagePromptRefusedError) throw err;
    if (err instanceof ContentBlockedError) throw new ImagePromptRefusedError();
    console.warn("Writing the image prompt failed; using the description as it is:", err);
    return { prompt: scene, params: {} };
  }
};

// ComfyUI's 18+ workflow may run another kind of model than the prompt was
// written for (2026-12-17: Pony got FLUX prose), so before it draws, the
// prompt is reworded for it, keeping everything it shows. A failure or a
// refusal keeps the prompt as it was: the picture still gets drawn.
export const rewordForTarget = async (
  chatAdapter: ChatProviderAdapter,
  chatConfig: ProviderRuntimeConfig,
  model: string,
  { prompt, from, to, safetySettings, signal, adult = false }: { prompt: string; from: ImagePromptTarget; to: ImagePromptTarget; safetySettings?: any; signal?: AbortSignal; adult?: boolean }
): Promise<{ prompt: string; usage?: UsageInfo }> => {
  if (from.dialect === to.dialect && from.guide === to.guide) return { prompt };
  try {
    tagPurpose("picture-prompt");
    const request = [
      `Rewrite this prompt for another image generator: ${to.engine}.`,
      `The prompt, written for ${from.engine}:\n"""\n${prompt.trim()}\n"""`,
      `How to write it for this model: ${to.guide}${adult ? ` ${adultGuideFor(to.dialect)}` : ""}`,
      adult ? ADULT_PICTURE_RULE : "",
      "Keep everything it shows: the same people, called the same way ('the woman', 'the man'), their looks, clothes, pose, expression, the setting, lighting and framing. Change only how it's worded. Never give anyone a name.",
      "Reply with only the prompt: no label, quotes or explanation.",
    ].filter(Boolean).join("\n\n");
    const result = await chatAdapter.generateChat({ model, history: [], prompt: request, temperature: 0.4, safetySettings, signal }, chatConfig);
    const { prompt: reworded } = parseImagePromptReply(takeRating(result.text || "").text, false);
    return { prompt: reworded && !looksLikePromptRefusal(reworded) ? reworded : prompt, usage: result.usage };
  } catch (err) {
    if (signal?.aborted) throw err;
    console.warn("Rewording the prompt for the 18+ workflow failed; drawing it as written:", err);
    return { prompt };
  }
};

// The stored pictures a ComfyUI request names, read as image data.
const readComfyRequest = async (request: ComfyDrawRequest): Promise<ComfyDrawOptions> => {
  const one = async (image: string) => (await appendCharacterImages([image]))[0];
  const startFrom = request.startFrom ? await one(request.startFrom.image) : undefined;
  const edit = request.edit ? await one(request.edit.image) : undefined;
  if (request.edit && !edit) throw new Error("Couldn't read the picture to change.");
  const faces = request.faces?.length ? await appendCharacterImages(request.faces) : undefined;
  return {
    ...(startFrom ? { startFrom: { image: startFrom, denoise: request.startFrom!.denoise } } : {}),
    ...(edit ? { edit: { image: edit } } : {}),
    ...(request.draft ? { draft: true } : {}),
    ...(faces?.length ? { faces } : {}),
  };
};

export interface ImageGenerationResult {
  images: string[];
  warning?: string;
  usage?: UsageInfo;
  // ComfyUI drew them without the upscale, to be upscaled on request.
  draft?: boolean;
}

// Step 2 of an image request: actually render the image, via the local SD WebUI,
// Gemini's native image output, or another configured image provider (e.g. OpenAI).
// Never throws - generation failures come back as a warning so the text reply can
// still be saved.
// The framing the prompt writer chose (imagePromptGuide.ts), as an aspect
// ratio for providers that take one, when the caller didn't fix it.
const framingOf = ({ width, height }: SDImageParams): string | undefined => (width && height ? `${width}:${height}` : undefined);

export const generateImage = async (
  imageProvider: string,
  imageConfig: ProviderRuntimeConfig,
  useSdWebui: boolean,
  imageModelName: string,
  derivedImagePrompt: string,
  derivedParams: SDImageParams,
  characterImages: string[] | undefined,
  characterName: string | undefined,
  safetySettings: AISafetySettings,
  signal?: AbortSignal,
  // Gemini-only for now - ignored by SD WebUI/other providers.
  imageSize?: string,
  aspectRatio?: string,
  // Room-only (Gemini-only for now, see NamedReferenceImages) - every OTHER
  // character present besides characterName/characterImages above.
  otherRoomCharacters?: RoomReferenceCharacter[],
  // Local generation only (#40): the character's seed, LoRA and reference
  // mode, for the SD WebUI and ComfyUI.
  localImageSettings?: LocalImageSettings,
  // The character's art style; ComfyUI picks its checkpoint by it.
  artStyle?: ArtStyle,
  // Toning down (2026-10-27): rewrites the prompt at a level, on the text
  // model. Without it, prompts go as written.
  rewrite?: (prompt: string, level: 1 | 2 | 3) => Promise<string>,
  // A character's image preset (imagePresets.ts): its tone-down and fal
  // SDXL setup in place of the ones in Settings.
  overrides?: ImageOverrides,
  // Everyone else the prompt may name without being a reference: you, and
  // people in the chat or scene who have no photos (2026-10-31: their names
  // reached the image model, along with their locked look's "Name: ...").
  alsoHide?: string[],
  // The labels the prompt was written with (deriveImagePrompt), so the
  // references are called what the prompt calls them.
  knownLabels?: Record<string, string>
): Promise<ImageGenerationResult> => {
  // The chosen level first, then - if a service blocks it and retrying is on -
  // each stricter one, keeping the picture's idea.
  // A model the content test was run on starts at the level it drew.
  const tone = overrides?.tone ?? { level: toneLevel(), retry: toneRetryOn() };
  const ladder = rewrite ? toneLadder(startLevel(tone.level, overrides?.calibration ?? loadCalibration(calibrationKey(imageProvider, imageModelName, overrides?.falLora?.checkpoint))), tone.retry) : [0 as ToneLevel];
  let lastError: unknown;
  for (const level of ladder) {
    if (signal?.aborted) break;
    const prompt = level === 0 || !rewrite ? derivedImagePrompt : await rewrite(derivedImagePrompt, level as 1 | 2 | 3).catch(() => derivedImagePrompt);
    try {
      const result = await drawOnce(prompt);
      return level > 0 && level !== ladder[0] ? { ...result, warning: `\n\n[Note: the picture was toned down to level ${level} so the image service would draw it.]` } : result;
    } catch (err) {
      lastError = err;
      const message = err instanceof Error ? err.message : String(err);
      if (!(err instanceof ContentBlockedError) && !looksBlocked(message)) break;
    }
  }
  console.error("Image generation failed:", lastError);
  // The provider's own message says what to fix (a ComfyUI started
  // without CORS, a missing node, a rejected key), so pass it on.
  const reason = lastError instanceof Error && lastError.message ? `: ${lastError.message.slice(0, 300)}` : " due to API error";
  return { images: [], warning: `\n\n[Warning: Image generation failed${reason}.]` };

  async function drawOnce(namedPrompt: string): Promise<ImageGenerationResult> {
    // No names go to the image model (hideNames.ts): the prompt and the
    // reference legend say "the character" or "person 1", "person 2".
    const references = [characterName, ...(otherRoomCharacters || []).map((c) => c.name)];
    const labels = knownLabels ? new Map(Object.entries(knownLabels)) : nameLabels([...references, ...namesIn(namedPrompt, alsoHide || [])]);
    // Anyone a toned-down rewrite named who has no label yet.
    if (knownLabels) namesIn(namedPrompt, [...references, ...(alsoHide || [])]).forEach((n) => !labels.has(n.trim()) && labels.set(n.trim(), "another person"));
    const derivedImagePrompt = withoutNames(namedPrompt, labels);
    const labelOf = (name: string | undefined) => (name && labels.get(name.trim())) || "the character";
    if (useSdWebui) {
      // The name still picks the face model on your own SD WebUI; it isn't
      // part of the prompt.
      const images = await generateSDImage(derivedImagePrompt, derivedParams, characterImages, characterName, signal, localImageSettings);
      return { images };
    }

    const adapter: ImageProviderAdapter = IMAGE_PROVIDERS[imageProvider] || IMAGE_PROVIDERS.gemini;
    const hasOthers = otherRoomCharacters && otherRoomCharacters.length > 0;
    const referenceImages = !hasOthers && characterImages && characterImages.length > 0
      ? await appendCharacterImages(characterImages)
      : undefined;

    // Only built when other room participants actually have reference images
    // to contribute - keeps a normal 1:1 chat's call byte-identical to before
    // (flat `referenceImages`, no name labels) since there's only ever one
    // face in play there anyway.
    let referenceCharacters: NamedReferenceImages[] | undefined;
    if (hasOthers) {
      referenceCharacters = [];
      if (characterImages && characterImages.length > 0) {
        referenceCharacters.push({ name: labelOf(characterName), images: await appendCharacterImages(characterImages) });
      }
      for (const other of otherRoomCharacters!) {
        if (!other.images || other.images.length === 0) continue;
        referenceCharacters.push({ name: labelOf(other.name), images: await appendCharacterImages(other.images) });
      }
    }

    const result = await adapter.generateImage(
      { model: imageModelName, prompt: derivedImagePrompt, referenceImages, referenceCharacters, signal, safetySettings, imageSize, aspectRatio: aspectRatio ?? framingOf(derivedParams), localImageSettings, characterName, artStyle, ...(overrides?.falLora ? { falLora: overrides.falLora } : {}), ...(overrides?.adultWorkflow ? { adultWorkflow: true } : {}), ...(overrides?.comfy ? { comfy: await readComfyRequest(overrides.comfy) } : {}) },
      imageConfig
    );
    return { images: result.images, usage: result.usage, ...(result.draft ? { draft: true } : {}) };
  }
};
