import type { ArtStyle } from "../../../types";
import { FAL_LORA_ENDPOINT, loadFalLora } from "../providers/falLora";
import { calibrationGuide, calibrationKey, ImageCalibration, loadCalibration } from "./imageCalibration";
import { ComfyUISettings, loadComfySettings, loadCustomWorkflows, modelNoteKey, templateForCharacter, templateOptionsFor } from "../comfyui/settings";
import type { WorkflowTemplate } from "../comfyui/templates";
import { usesAutoLoras, workflowKind, workflowModel, WorkflowKind } from "../comfyui/workflowKind";
import { autoLoraGuide, loadAutoLoras, refreshAutoLoras } from "../comfyui/autoLoras";
import { feedbackGuide } from "../comfyui/pictureFeedback";
import { sanitizeSdParams } from "./sdParams";

// Each image model wants its prompt written its own way: Stable Diffusion 1.5
// reads comma-separated tags, Pony and Illustrious need their own lead-in
// tags, while FLUX and the hosted models (OpenAI, Seedream, Wan, CogView)
// read plain prose and do worse with tag soup. The text model writes the
// prompt, so it's told which of these it's writing for.

export type PromptDialect = "sd15" | "sdxl" | "pony" | "illustrious" | "flux" | "photoprose" | "prose";

export interface ImagePromptTarget {
  dialect: PromptDialect;
  // What the prompt is for, in words, e.g. "ComfyUI running FLUX.1 Kontext dev".
  engine: string;
  // Tag-style dialects get tag-style appearance locks (#34) and are worth
  // rewording even a fixed prompt for (portraits, backdrops).
  tags: boolean;
  // How to write it.
  guide: string;
  // Whether the prompt writer also picks settings, and which: the SD WebUI
  // takes sampler, steps and size; ComfyUI only the size (the framing), as
  // its workflows fix the sampler for their model.
  wantsParams: boolean;
  paramsGuide: string;
}

// How Settings names each style.
export const DIALECT_LABELS: Record<PromptDialect, string> = {
  sd15: "Stable Diffusion 1.5 tags",
  sdxl: "SDXL phrases",
  pony: "Pony score tags",
  illustrious: "Illustrious / NoobAI tags",
  flux: "FLUX prose",
  photoprose: "Detailed photo prose (Z-Image, Krea 2)",
  prose: "A prose paragraph",
};

const GUIDES: Record<PromptDialect, string> = {
  sd15: "Write comma-separated tags, most important first, never sentences. Start with quality tags (masterpiece, best quality, highly detailed), then who is in it (1girl, 1boy, 2girls, solo), then their appearance (hair colour and style, eye colour, build), outfit, expression, pose and action, the setting, lighting and framing (close-up, upper body, full body, from above). 25 to 50 tags. Weight only the one or two things that must show, like (red scarf:1.2).",
  sdxl: "Write short comma-separated phrases, most important first, never full sentences: who is in it, their appearance, outfit, expression, pose and action, the setting, lighting, framing and camera, then the style. Short descriptive phrases (\"soft window light\", \"sitting on a windowsill\") work better than single words. A couple of quality words (high quality, detailed) are enough. Under 60 words.",
  pony: "This is a Pony Diffusion model. Start with \"score_9, score_8_up, score_7_up\", then a source tag (source_anime, source_cartoon or source_furry, matching the art style; leave it out for realistic styles), then a rating tag that matches the scene (rating_safe, rating_questionable or rating_explicit). Then booru-style tags, never sentences: 1girl or 1boy, solo, appearance, outfit, expression, pose and action, setting, lighting, framing.",
  illustrious: "This is an Illustrious or NoobAI anime model. Start with \"masterpiece, best quality, amazing quality, very aesthetic, absurdres\", then Danbooru tags, never sentences: 1girl or 1boy, solo, appearance (hair, eyes), outfit, expression, pose and action, setting, lighting, framing (upper body, cowboy shot, full body).",
  flux: "Write natural-language prose, two to four sentences, as if describing a photo to someone who can't see it: who is in it and what they're doing first, then their appearance and outfit, expression, the setting, lighting, framing and lens, and the style. No tag lists, no weights, no quality-tag strings, and no negative wording (\"no blur\"): there's no negative prompt, so only say what should be there.",
  // Z-Image and Krea 2 read long captions through a Qwen text encoder and
  // ignore the negative prompt at cfg 1 (2026-12-19): the more concrete
  // detail, the better, and quality words only add noise.
  photoprose: "Write one detailed natural-language paragraph of 70 to 150 words, like the caption of a real photo: the person first (apparent age, ethnicity, skin tone, hair colour, length and style, build), then the outfit, the pose and what they're doing, the expression, the setting and background, the lighting, then the camera and framing (phone selfie, 35mm photo, close-up, full-body shot, eye level) and the look (realistic photo, amateur snapshot, film grain). Concrete visual words only: no tag lists, no quality words like masterpiece or 8k, no negative prompt, no names.",
  prose: "Write one detailed natural-language paragraph of 60 to 120 words, like briefing an illustrator or photographer: who is in it and what they're doing, their appearance and outfit, expression, the setting, lighting, framing and the style. Concrete visual details only; no tag lists or weights. Only put text in the picture if the scene needs it, written in quotes.",
};

// 18+ pictures (2026-12-16: prompts came out tamer than the scene). The
// prompt writer works with no chat and no system prompt, so unless it's
// told, it doesn't know the chat is adult fiction and writes "an intimate
// moment" for what the reply plainly shows. Only for a chat where every
// character is a confirmed adult (allAdults); the rule against anyone under
// 18 goes with it every time.
export const ADULT_PICTURE_RULE =
  "This is private adult fiction: everyone in the picture is a consenting adult, 18 or older, and must look it. Nudity and sex are allowed. Draw exactly what the description shows, as explicitly as it shows it: name the nudity, the body parts that show and the sexual act plainly, with this model's own words for them, rather than softening them into something vaguer, covering them up or cutting them out of the frame. Keep how the picture is taken and the pose exactly as the description gives them (a mirror selfie, from behind, on all fours, looking back over the shoulder): explicit words go with that framing, never in place of it. If the description shows no nudity or sex, don't add any. Never depict, imply or sexualize anyone under 18, and never give anyone a childlike look or body.";

// How each kind of model wants explicit content worded.
const ADULT_GUIDES: Record<PromptDialect, string> = {
  sd15: "For explicit content: put nsfw near the start, then plain tags for what shows (nude, completely nude, topless, nipples, pussy, penis, spread legs) and for the act (sex, vaginal, oral, missionary, cowgirl position, from behind), with mature female or adult where it helps.",
  sdxl: "For explicit content: put nsfw near the start, then short plain phrases for what shows (fully nude, bare breasts, nipples, pussy, erect penis) and for the act and position (having sex, missionary position, woman on top, oral sex, from behind), as plainly as the description says them.",
  pony: "For explicit content: use rating_explicit, then Danbooru tags for what shows (nude, completely nude, nipples, pussy, penis) and for the act and position (sex, vaginal, fellatio, missionary, cowgirl position, doggystyle, pov), with 1boy or hetero when a man is part of the act even if only partly shown.",
  illustrious: "For explicit content: add nsfw and explicit right after the quality tags, then Danbooru tags for what shows (nude, completely nude, nipples, pussy, penis) and for the act and position (sex, vaginal, fellatio, missionary, cowgirl position, doggystyle, pov), with 1boy or hetero when a man is part of the act even if only partly shown.",
  flux: "For explicit content: say it in plain, direct words in the sentences (naked, her bare breasts, his erect penis, having sex in the missionary position), never euphemisms like \"intimate\" or \"sensual\" in their place.",
  photoprose: "For explicit content: say it in plain, direct words in the sentences (naked, her bare breasts, his erect penis, having sex in the missionary position), never euphemisms like \"intimate\" or \"sensual\" in their place.",
  prose: "For explicit content: say it in plain, direct words (naked, bare breasts, having sex, the position), never euphemisms like \"intimate\" or \"sensual\" in their place.",
};
// Explicit words crowded out how the picture is taken (2026-12-22, the
// user's report): a back mirror selfie came out as a front one, and tag
// models drop or weaken what's past their first tags.
const ADULT_FRAMING: Record<"tags" | "prose", string> = {
  tags: "Put the framing and angle right after the quality and rating tags, before the explicit ones, exactly as the description gives it (mirror selfie, holding phone, from behind, back view, looking back, from side, from above, from below, full body); use pov only when the description is seen through someone's eyes. Nudity never changes how the picture is taken.",
  prose: "Say how the picture is taken in the first sentence, exactly as the description gives it (a mirror selfie, seen from behind, looking back over the shoulder, from above or below, full body). Nudity never changes how the picture is taken.",
};
export const adultGuideFor = (dialect: PromptDialect): string =>
  `${ADULT_GUIDES[dialect]} ${ADULT_FRAMING[dialect === "flux" || dialect === "photoprose" || dialect === "prose" ? "prose" : "tags"]}`;

// What a checkpoint's file name says about the model behind it.
export const dialectForCheckpoint = (name: string | undefined, fallback: PromptDialect = "sd15"): PromptDialect => {
  const n = (name || "").toLowerCase();
  if (!n) return fallback;
  // Z-Image and Krea 2 read long photo captions (2026-12-19); FLUX shorter prose.
  if (/z[_-]?image|krea/.test(n)) return "photoprose";
  if (n.includes("flux") || n.includes("kontext")) return "flux";
  // Anima reads Danbooru tags, like Illustrious.
  if (/\banima\b|anima[_-]/.test(n)) return "illustrious";
  if (n.includes("pony")) return "pony";
  if (/illustrious|noob|\bil[_-]|wai[_-]?ani/.test(n)) return "illustrious";
  if (/xl|sdxl|juggernaut|realvis|dreamshaper[_-]?xl|playground|animagine/.test(n)) return "sdxl";
  if (/1\.5|sd15|v1-5|sd_1/.test(n)) return "sd15";
  return fallback;
};

// A text encoder's type, as a CLIPLoader names it, for the model family.
const ENCODER_DIALECTS: Record<string, PromptDialect> = { lumina2: "photoprose", krea2: "photoprose", flux2: "flux", flux: "flux", qwen_image: "prose" };

const looksRealistic = (name: string) => /realvis|juggernaut|realistic|realism|photon|epicrealism|zavychroma/i.test(name);

const isDialect = (x: unknown): x is PromptDialect => typeof x === "string" && x in DIALECT_LABELS;

// The model a ComfyUI workflow runs for this art style, how its prompts are
// worded and what the user noted about it and its LoRA (2026-12-17). The
// user's choice of style wins over the guess from the file name, which
// can't know every model.
export const comfyModelFor = (settings: ComfyUISettings, template: WorkflowTemplate, artStyle?: ArtStyle) => {
  const options = templateOptionsFor(settings, template, artStyle);
  // An imported workflow with no model mapped still names one in its
  // loader, and its text encoder's type names the family (2026-12-19).
  const loaded = workflowModel(template.workflow);
  const checkpoint = options.checkpoint || loaded.file;
  const { lora } = options;
  const byEncoder = ENCODER_DIALECTS[loaded.encoder.toLowerCase()];
  const byTemplate: PromptDialect | undefined = /z-image|krea/i.test(`${template.id} ${template.label}`) ? "photoprose" : /flux/i.test(`${template.id} ${template.label}`) ? "flux" : undefined;
  const fromFile = checkpoint ? dialectForCheckpoint(checkpoint, "sdxl") : undefined;
  const detected: PromptDialect = byTemplate ?? (fromFile && fromFile !== "sdxl" ? fromFile : byEncoder) ?? fromFile ?? (settings.baseSize <= 768 ? "sd15" : "sdxl");
  const key = modelNoteKey(template.id, checkpoint);
  const note = settings.modelNotes?.[key] || {};
  return {
    key,
    checkpoint: checkpoint || "",
    lora,
    detected,
    dialect: isDialect(note.style) ? note.style : detected,
    notes: note.notes?.trim() || "",
    loraTriggers: (lora && settings.modelNotes?.[lora]?.notes?.trim()) || "",
  };
};

// What each art style's checkpoint is likely called, for Settings' first
// guess from the server's list.
const STYLE_CHECKPOINT_HINTS: Record<ArtStyle, (name: string) => boolean> = {
  anime: (n) => !looksRealistic(n) && (["illustrious", "pony"].includes(dialectForCheckpoint(n)) || /animagine|anime/i.test(n)),
  realistic: looksRealistic,
  "3d": (n) => /\b3d|pixar|disney|cartoon/i.test(n),
};

export const guessStyleCheckpoint = (artStyle: ArtStyle, checkpoints: string[]): string | undefined =>
  checkpoints.find((name) => dialectForCheckpoint(name) !== "flux" && STYLE_CHECKPOINT_HINTS[artStyle](name));

// What the SD WebUI's PARAMS may set.
const SD_WEBUI_PARAMS = 'the best "steps" (15-40), "cfg_scale" (1-15), "sampler_name", "width" and "height" for this checkpoint and subject, e.g. portrait 832x1216 for SDXL or 512x768 for SD 1.5; {} if the defaults are fine';
// ComfyUI only takes the framing: the adapter keeps the picture's area and
// uses the ratio (sizeForAspectRatio), so these are shapes, not pixel counts.
const SIZE_PARAMS = 'the "width" and "height" that frame this picture best: 1024x1024 for a square, 832x1216 for a portrait (a selfie, one person standing, a full-body shot), 1216x832 for a landscape (a wide scene, people side by side); {} if square is fine';

const target = (dialect: PromptDialect, engine: string, params = ""): ImagePromptTarget => ({
  dialect,
  engine,
  tags: dialect !== "flux" && dialect !== "photoprose" && dialect !== "prose",
  guide: GUIDES[dialect],
  wantsParams: params !== "",
  paramsGuide: params,
});

// How to write for what a workflow does with the picture (2026-12-19).
export const KIND_GUIDES: Record<WorkflowKind, string> = {
  faceswap:
    "After drawing, the workflow swaps the character's face in from their reference photo. Only the face is replaced: hair (colour, length, style), skin tone, apparent age, ethnicity and build all come from this prompt, so always describe them to match the character. Keep one main face clearly visible and large enough: facing the camera or turned three-quarters, not in profile, not covered by hair, hands, glasses or objects, not blurred or far away. In an explicit or close-up shot, frame it so their face is still in the picture. With others in it, make the character's face the biggest and nearest, since the swap goes to the largest face.",
  "face-reference":
    "The workflow takes the character's face from their reference photo (a face reference, not a swap): keep the face visible and not too small, as a close-up or medium shot does best, and still describe the hair, skin tone and build to match.",
  edit:
    "The workflow redraws the person from the reference photo into the new picture, so their face and identity come from the photo: describe what's new (the place, outfit, pose, action, expression, lighting and framing) and call them \"the woman\" or \"the man\" from the photo rather than describing their face again.",
  text: "",
};

export interface TargetInput {
  providerId: string;
  imageModel?: string;
  sdWebuiModel?: string;
  hasReference?: boolean;
  referenceMode?: string; // the character's local reference mode (#40), which picks a ComfyUI template
  artStyle?: ArtStyle; // picks the ComfyUI checkpoint, when one is set for the style
  isVideo?: boolean;
  falCheckpoint?: string; // a character's preset's fal SDXL checkpoint, instead of Settings'
  calibration?: ImageCalibration; // a character's preset's content test result, instead of the model's saved one
  adultWorkflow?: boolean; // ComfyUI's 18+ workflow draws it (sceneRating.ts), which may run another model
}

// The content test's rules for this model (imageCalibration.ts), added to
// what the prompt writer is told, so its first prompt is one the model draws.
export const resolveImagePromptTarget = (input: TargetInput): ImagePromptTarget => {
  const base = baseTarget(input);
  const rules = input.isVideo ? undefined : calibrationGuide(input.calibration ?? loadCalibration(calibrationKey(input.providerId, input.imageModel, input.falCheckpoint)));
  return rules ? { ...base, guide: `${base.guide} ${rules}` } : base;
};

const baseTarget = ({ providerId, imageModel, sdWebuiModel, hasReference = false, referenceMode, artStyle, isVideo, falCheckpoint, adultWorkflow }: TargetInput): ImagePromptTarget => {
  if (isVideo) {
    return { ...target("prose", "Wan text-to-video"), guide: `${GUIDES.prose} Also say how things move over the few seconds of the clip, and how the camera moves (a slow push in, a pan, handheld).` };
  }
  const model = imageModel || "";
  switch (providerId) {
    case "sdwebui": {
      const dialect = dialectForCheckpoint(sdWebuiModel);
      return target(dialect, `Stable Diffusion WebUI${sdWebuiModel ? ` with the checkpoint "${sdWebuiModel}"` : " (SD 1.5)"}`, SD_WEBUI_PARAMS);
    }
    case "comfyui": {
      try {
        const settings = loadComfySettings();
        const customs = loadCustomWorkflows();
        const template = templateForCharacter(settings, hasReference, referenceMode, customs, adultWorkflow);
        const m = comfyModelFor(settings, template, artStyle);
        const base = target(m.dialect, `ComfyUI running the "${template.label}" workflow${m.checkpoint ? ` with "${m.checkpoint}"` : ""}`, SIZE_PARAMS);
        // What the workflow does with the picture (2026-12-19), and the words
        // that load the user's auto LoRAs, fetched for next time if stale.
        const autoLoras = usesAutoLoras(template.workflow);
        if (autoLoras) void refreshAutoLoras(settings.serverUrl);
        const told = [
          KIND_GUIDES[workflowKind(template.workflow)],
          autoLoras ? autoLoraGuide(loadAutoLoras(), Boolean(adultWorkflow)) : "",
          m.notes ? `What the user says about this model: ${m.notes}` : "",
          m.loraTriggers ? `The workflow runs the LoRA "${m.lora}"; always include its trigger words: ${m.loraTriggers}.` : "",
          feedbackGuide(template.id),
        ].filter(Boolean).join(" ");
        return told ? { ...base, guide: `${base.guide} ${told}` } : base;
      } catch {
        return target("sdxl", "ComfyUI", SIZE_PARAMS);
      }
    }
    case "fal":
      // Your own SDXL checkpoint (falLora.ts): tags in its own style, as
      // for the same checkpoint in ComfyUI.
      if (model === FAL_LORA_ENDPOINT) {
        const checkpoint = falCheckpoint ?? loadFalLora().checkpoint;
        return target(dialectForCheckpoint(checkpoint, "sdxl"), `fal.ai SDXL${checkpoint ? ` with the checkpoint "${checkpoint}"` : ""}`);
      }
      return target(/flux|kontext/i.test(model) ? "flux" : "prose", `fal.ai ${model.includes("seedream") ? "Seedream" : model || "image model"}`);
    case "openai":
      return target("prose", `OpenAI ${model || "gpt-image-1"}`);
    case "wan":
      return target("prose", `Alibaba Wan (${model || "wan2.7-image"})`);
    case "glm":
      return target("prose", `Zhipu ${model.includes("cogview") ? "CogView" : "GLM-Image"}`);
    default:
      return target("prose", model || providerId);
  }
};

// The instruction for a prompt-writing call: a plain description of the
// picture in, a prompt for this engine out.
export const buildImagePromptRequest = ({
  target: t,
  scene,
  baseStyle,
  artStyleClause,
  lockInstruction,
  extra,
  adult = false,
  shots = 1,
  motion,
}: {
  target: ImagePromptTarget;
  scene: string;
  baseStyle?: string;
  artStyleClause?: string;
  lockInstruction?: string;
  extra?: string;
  // An 18+ chat (ADULT_PICTURE_RULE).
  adult?: boolean;
  // A series of this many shots of the scene (seriesRule).
  shots?: number;
  // A move shown in those shots as frames (motionRule, #297).
  motion?: string;
}): string =>
  [
    `You write prompts for an image generator: ${t.engine}.`,
    `The picture to make:\n"""\n${scene.trim()}\n"""`,
    [baseStyle?.trim() ? `Always follow this style rule: ${baseStyle.trim()}` : "", artStyleClause ? `Art style: ${artStyleClause}.` : ""].filter(Boolean).join("\n"),
    lockInstruction || "",
    extra || "",
    adult ? ADULT_PICTURE_RULE : "",
    `How to write it for this model: ${t.guide}${adult ? ` ${ADULT_GUIDES[t.dialect]}` : ""}`,
    // Rules every model benefits from (2026-10-27): image models draw what's
    // visible and don't know the characters, so story, names and feelings
    // that can't be seen only add noise.
    "Make it work: one clear moment, the main subject first. Only what can be seen - leave out dialogue, thoughts, backstory and anything that happened before or after. Describe people by how they look (the model doesn't know them). Call each person what the description calls them ('the woman', 'the man', 'the first woman') and never give anyone a name. Keep every given look (face, hair, eyes, body) exactly, and the clothes the description says they wear in this moment. Say the framing (selfie at arm's length, mirror selfie, from behind, close-up, full body, wide shot), keeping any framing the description gives, and where the light comes from. Text in the picture only if the scene needs it, in quotes.",
    shots > 1 ? (motion ? motionRule(shots, motion) : seriesRule(shots)) : "",
    shots > 1
      ? `Reply in exactly this format, with nothing else:\n${Array.from({ length: shots }, (_, i) => `SHOT ${i + 1}:\n<the prompt>`).join("\n")}${t.wantsParams ? `\nPARAMS:\n<one JSON object for every shot, with ${t.paramsGuide}>` : ""}`
      : t.wantsParams
        ? `Reply in exactly this format:\nPROMPT:\n<the prompt>\nPARAMS:\n<a JSON object with ${t.paramsGuide}>`
        : "Reply with only the prompt: no label, quotes or explanation.",
  ]
    .filter(Boolean)
    .join("\n\n");

// Several pictures of one scene (2026-12-17). They were told to move the
// moment on "a little" and came out almost the same (2026-12-23, the user's
// report), so each one now has to be a picture of its own, with what differs
// taken from the scene. Written in one call, so they know each other; each
// prompt still has to stand alone, since the image model sees one at a time.
export const seriesRule = (shots: number): string =>
  `This is a set of ${shots} different pictures from the same scene, as someone would pick to share, not ${shots} takes of one picture. Give each its own moment: what the person is doing, their pose and hands, where they look, and their expression all differ clearly from every other picture, and so does the distance or camera angle (close-up, upper body, full body, from the side, from above...) wherever the description leaves it open. Take the differences from the scene: what is happening, what comes next, what was asked for, and what the person feels, shown as different sides of that feeling. If the description says what each picture shows, follow it. Anything asked for (an act, a pose, a way of taking the picture) holds in every picture unless different ones were asked for: then vary the rest around it. The person, their face, hair and body stay the same; clothes, place and light stay too unless the scene changes them. Write each picture's prompt complete on its own, with what is different about it near the start: the image model sees one prompt at a time and remembers nothing.`;

// A motion sequence (#297, the user's ask: a move like standing up and
// blowing a kiss, shown in frames like a video). Unlike a series, the frames
// are a split second apart and only the pose moves: anything else changing
// between them breaks the illusion, so the rule says what has to hold.
export const motionRule = (frames: number, motion: string): string =>
  `This is a motion sequence: ${frames} frames of one continuous move, drawn one after another like frames of a short video a split second apart. The move: ${motion.trim()}. Frame 1 is the start of the move and frame ${frames} its end; the frames between split it into even steps, each a small change of pose and expression from the one before. The camera does not move: the same framing, angle and distance in every frame. The person, how they look, what they wear, the place, the background and the light stay exactly the same; only the body's position and the expression change. Write each frame's prompt complete on its own, in the same wording for everything that stays the same, and say precisely where the body is at that step (for example: seated, half risen, standing, hand at the lips, arm extended): the image model sees one prompt at a time and remembers nothing.`;

// The shots back out of a series reply, with each one's rating when asked,
// and the one PARAMS object for them all. A reply without SHOT labels is
// one shot, so a model that ignored the format still gives a picture.
export const parseShotsReply = (reply: string, wantsParams: boolean, takeRating: (text: string) => { text: string; rating?: SceneRatingWord }): { shots: { prompt: string; rating?: SceneRatingWord }[]; params: Record<string, unknown> } => {
  const { text, params } = splitParams(reply, wantsParams);
  // Anything before the first label ("Here are the shots:") isn't a shot.
  const label = /^\s*\**\s*SHOT\s*\d+\s*\**\s*:\s*\**\s*/gim;
  const split = text.split(label);
  const parts = (label.test(text) ? split.slice(1) : split).map((p) => p.trim()).filter(Boolean);
  const shots = parts
    .map((part) => {
      const { text: body, rating } = takeRating(part);
      return { prompt: parseImagePromptReply(body, false).prompt, rating };
    })
    .filter((shot) => shot.prompt);
  return { shots, params };
};
type SceneRatingWord = "explicit" | "safe" | "unsure";

const splitParams = (reply: string, wantsParams: boolean): { text: string; params: Record<string, unknown> } => {
  const text = reply.trim().replace(/^```[a-z]*\s*|```\s*$/gi, "").trim();
  const match = wantsParams ? text.match(/PARAMS:\s*([\s\S]*)$/i) : null;
  if (!match) return { text, params: {} };
  let params: Record<string, unknown> = {};
  try {
    // Cut down to what SD WebUI can use (known keys, sane ranges, a
    // sampler it has), so a model's odd value can't fail the request.
    params = sanitizeSdParams(JSON.parse(match[1].trim().replace(/^```json\s*/i, "").replace(/```\s*$/, ""))) as Record<string, unknown>;
  } catch {
    params = {};
  }
  return { text: text.slice(0, match.index).trim(), params };
};

// Reads the prompt (and SD WebUI params) back out of the reply.
export const parseImagePromptReply = (reply: string, wantsParams: boolean): { prompt: string; params: Record<string, unknown> } => {
  let text = reply.trim().replace(/^```[a-z]*\s*|```\s*$/gi, "").trim();
  let params: Record<string, unknown> = {};
  if (wantsParams) {
    const match = text.match(/PARAMS:\s*([\s\S]*)$/i);
    if (match) {
      try {
        // Cut down to what SD WebUI can use (known keys, sane ranges, a
    // sampler it has), so a model's odd value can't fail the request.
    params = sanitizeSdParams(JSON.parse(match[1].trim().replace(/^```json\s*/i, "").replace(/```\s*$/, ""))) as Record<string, unknown>;
      } catch {
        params = {};
      }
      text = text.slice(0, match.index).trim();
    }
  }
  // Models used to the older one-call format sometimes add a reply section.
  const extra = text.search(/\n\s*(SUMMARY|REPLY|SCENE):/i);
  if (extra > 0) text = text.slice(0, extra);
  const prompt = text.replace(/^PROMPT:\s*/i, "").trim().replace(/^["“]|["”]$/g, "").trim();
  return { prompt, params };
};
