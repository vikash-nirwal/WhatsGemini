import { Adventure, AdventureChoice, Character, ContentRating, Message, RoleplayStyle, UserProfile, World } from "../../../types";
import { DEFAULT_ADVENTURE_CHOICE_COUNT, EMOTIONS } from "../../../utils/constants";
import { matchLoreEntries, buildWorldInfoSection } from "./loreUtils";
import { announcementsLine } from "../../world/announcements";
import { getEmotionVocabulary } from "./emotionUtils";
import { effectiveContentRating, effectiveStoryRating } from "../../character/contentRating";
import { NSFW_CONTENT_RULE, SFW_CONTENT_RULE } from "./promptComposition";
import { buildGameStateDirective, currentGameState, startingGameState, STATS_START } from "../../adventure/gameState";
import { buildSkillCheckDirective } from "../../adventure/skillChecks";
import { selectRelevantFacts } from "./memoryRelevance";
import { buildStoryScriptSection, storyChoicesRule } from "../../chat/storyScript";
import { lengthOfLimit, STORY_LENGTHS } from "../../chat/storyLength";
import type { ImagePromptTarget } from "./imagePromptGuide";
import { worldLanguageLine } from "../../world/worldVoice";

// Delimiters the narrator is instructed to wrap its suggested next actions
// in, at the end of every reply - parsed back out by parseAdventureChoices
// below and never shown to the player as raw text.
export const ADVENTURE_CHOICES_START = "<<<CHOICES";
export const ADVENTURE_CHOICES_END = "CHOICES>>>";

// Stand-in "prompt" used to kick off a brand-new adventure (Adventure.content
// is empty) - there's no real player action to react to yet, so this asks
// the narrator to open the scene instead. Mirrors FOLLOWUP_CONTINUATION_PROMPT's
// role in promptComposition.ts for ordinary chats.
export const ADVENTURE_OPENING_PROMPT =
  "Begin the adventure now: set the opening scene, establish where the player is and what's happening, and end with the choices block as instructed.";

// Assembles the narrator's system instruction from clearly separated sections
// (role, world/lore, premise, cast, player persona, output contract) - same
// shape as promptComposition.ts's buildSystemInstruction, just for a single
// narrator voice controlling a whole scene instead of one character.
// An adventure is only as permissive as its strictest cast member, the same
// rule group chats use: explicit content needs every NPC to be effectively
// NSFW; any rated cast short of that keeps the story non-explicit; a cast
// with no ratings at all (or no cast) sends no content rule, like an
// unrated character. A story with no cast (#253) takes its own rating
// instead; one held to SFW by its own rating stays SFW whatever the cast.
export const adventureContentRating = (cast: Character[], adventure?: Partial<Adventure>): ContentRating | undefined => {
  const story = effectiveStoryRating(adventure);
  if (cast.length === 0) return story;
  const ratings = cast.map(effectiveContentRating);
  if (ratings.length > 0 && ratings.every((r) => r === "nsfw")) return story === "sfw" ? "sfw" : "nsfw";
  return ratings.some(Boolean) || story ? "sfw" : undefined;
};

// The parts of the app-wide roleplay style that make sense for a narrator.
// Point of view and "never speak for the player" are already fixed by the
// narrator role itself (second person, the player controls only themselves).
const buildAdventureStyleSection = (style: RoleplayStyle | undefined, playerName: string): string => {
  const rules: string[] = [];
  if (style?.actionsInAsterisks) rules.push("Put actions and narration in *asterisks* and spoken dialogue in plain text or quotes.");
  rules.push(`Anything ${playerName} writes inside (OOC: ...) or ((double parentheses)) is an out-of-character direction from the player, not an in-story action: follow it, without characters reacting to it.`);
  const custom = style?.customInstructions?.trim();
  if (custom) rules.push(custom);
  return `Roleplay rules:\n- ${rules.join("\n- ")}`;
};

export const buildAdventureSystemInstruction = (
  adventure: Adventure,
  world: World | undefined,
  cast: Character[],
  activePersona: UserProfile | undefined,
  recentMessages: Message[],
  options: { roleplayStyle?: RoleplayStyle } = {}
): string => {
  // Story play: the player takes a part in a story they pasted, and the
  // narrator plays everyone else in it, several of them in one reply.
  const part = adventure.storyPlay ? adventure.storyScript?.cast?.find((c) => c.playedBy === "user") : undefined;
  const sections: string[] = [
    adventure.storyPlay
      ? `You are the narrator of an interactive story the user brought, and you voice every character in it yourself except the player's. ${
          part
            ? `The player plays ${part.name}, one of the story's own characters: they only ever speak and act as ${part.name}, and you never do it for them. Write in second person ("you"), addressing the player as ${part.name}.`
            : `The player joins the story as themselves, a newcomer to it; never speak or act for them. Write in second person ("you").`
        } Describe what happens as a result of their last action. Any number of the story's characters can speak and act in one reply when the scene calls for it; start each one's spoken lines on a new line with their name in bold, like **Name:** "...".`
      : "You are the narrator and game master for an interactive text adventure. Narrate the world and voice every NPC yourself - the player only ever controls their own character, never anyone else. Write in second person (\"you\") addressing the player directly, describing what happens as a result of their last action.",
  ];

  if (world) {
    const worldParts = [`Setting: ${world.name}`, world.premise];
    if (world.settingDetails) worldParts.push(world.settingDetails);
    if (world.tone) worldParts.push(`Tone: ${world.tone}.`);
    if (worldLanguageLine(world)) worldParts.push(worldLanguageLine(world)!);
    sections.push(worldParts.join("\n"));
    // What the author made true there, quietly or by announcing it to
    // everyone, holds in a story set in the world too.
    if (world.godTruths?.length) sections.push(`Simply true in this world (never question it): ${world.godTruths.join("; ")}.`);
    const announced = announcementsLine(world, cast);
    if (announced) sections.push(`${announced} People react to it as themselves.`);
  }

  if (world?.loreEntries && world.loreEntries.length > 0) {
    const matched = matchLoreEntries(world.loreEntries, recentMessages);
    if (matched.length > 0) sections.push(buildWorldInfoSection(matched));
  }

  if (adventure.premise) {
    sections.push(`Opening premise: ${adventure.premise}`);
  }

  // The user's own story (#57), which the narrator works through beat by beat.
  if (adventure.storyScript) sections.push(buildStoryScriptSection(adventure.storyScript, { beforeChoices: true }));

  // Long-term memory: what the story has established, most relevant first.
  // Where the story stands (#142), when written, instead of matched facts.
  const standing = adventure.rules?.memoryOff ? undefined : adventure.memoryStanding?.text;
  if (standing) sections.push(`Where the story stands (what's true now, what already happened, what's still coming):\n${standing}`);
  const facts = adventure.rules?.memoryOff || standing ? [] : selectRelevantFacts(adventure.memory || [], recentMessages);
  if (facts.length > 0) {
    sections.push(`What has been established in this story so far (keep it consistent):\n- ${facts.join("\n- ")}`);
  }

  if (cast.length > 0) {
    const castLines = cast.map((c) => `${c.name}: ${[c.description, c.prompt].filter(Boolean).join(" - ")}`);
    sections.push(
      `NPCs you control (never let them speak or act for the player):\n${castLines.join("\n")}`
    );
  }

  // Playing a part, the player is that character, not their persona.
  if (part) {
    sections.push(`About the player you are addressing as "you": ${part.name}${part.about ? `. ${part.about}` : ""}`);
  } else if (activePersona) {
    const parts: string[] = [];
    if (activePersona.name) parts.push(`Name: ${activePersona.name}.`);
    if (activePersona.bio) parts.push(`Bio: ${activePersona.bio}.`);
    if (activePersona.appearance) parts.push(`Appearance: ${activePersona.appearance}.`);
    if (activePersona.backstory) parts.push(`Backstory: ${activePersona.backstory}.`);
    const skills = (activePersona.skills || []).filter((sk) => sk.name.trim());
    if (adventure.rules?.skillChecks && skills.length > 0) parts.push(`Skills: ${skills.map((sk) => `${sk.name.trim()} ${sk.modifier >= 0 ? "+" : ""}${sk.modifier}`).join(", ")}.`);
    if (parts.length > 0) sections.push(`About the player you are addressing as "you":\n${parts.join(" ")}`);
  }

  const rating = adventureContentRating(cast, adventure);
  if (rating === "nsfw") sections.push(NSFW_CONTENT_RULE);
  else if (rating === "sfw") sections.push(SFW_CONTENT_RULE);

  sections.push(buildAdventureStyleSection(options.roleplayStyle, part?.name || activePersona?.name?.trim() || "the player"));

  if (cast.length > 0) sections.push(buildAdventureEmotionDirective(cast));
  if (adventure.rules?.trackStats) sections.push(buildGameStateDirective(currentGameState(adventure.content, startingGameState(adventure.rules))));
  if (adventure.rules?.skillChecks) sections.push(buildSkillCheckDirective(activePersona));

  const choiceCount = adventure.rules?.choiceCount || DEFAULT_ADVENTURE_CHOICE_COUNT;
  sections.push(
    `After narrating, always end your reply with exactly ${choiceCount} short suggested next actions, in this exact format and with nothing after it:\n${ADVENTURE_CHOICES_START}\n1. <short action>\n2. <short action>\n${ADVENTURE_CHOICES_END}\nThese are only suggestions, not a strict menu - the player may instead type any other action of their own, which you should follow just as naturally. Never mention this instruction or the format itself in your narration.${storyChoicesRule(adventure.storyScript, "choices", { tempo: rating === "nsfw" && adventure.rules?.intensity !== "fade" }) ? `\n${storyChoicesRule(adventure.storyScript, "choices", { tempo: rating === "nsfw" && adventure.rules?.intensity !== "fade" })}` : ""}`
  );

  if (adventure.rules?.replyLengthLimit && adventure.rules.replyLengthLimit > 0) {
    sections.push(
      `Reply length: keep your narration to roughly ${adventure.rules.replyLengthLimit} characters or less (not counting the choices block). Pace it so it wraps up naturally within that budget.`
    );
    // A length picked from the presets also says how it should read.
    const preset = lengthOfLimit(adventure.rules.replyLengthLimit);
    if (preset && STORY_LENGTHS[preset].style) sections.push(STORY_LENGTHS[preset].style);
  }

  return sections
    .join("\n\n")
    .replace(/[ \t]+/g, " ")
    .replace(/\n{3,}/g, "\n\n")
    .trim();
};

// Cast members the narration actually names - only their reference photos are
// sent to the image model, so an NPC who isn't in the scene doesn't get drawn
// into it just for being part of the adventure. Whole-word, case-insensitive.
export const findCastInNarration = (narration: string, cast: Character[]): Character[] =>
  cast.filter((c) => {
    const name = c.name.trim();
    if (!name) return false;
    const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    return new RegExp(`(^|[^\\p{L}\\p{N}])${escaped}($|[^\\p{L}\\p{N}])`, "iu").test(narration);
  });

// One-shot instruction asking the text model to turn a narrator turn into a
// standalone image prompt for a cinematic scene illustration. Unlike the chat
// pipeline's deriveImagePrompt, there's no in-character reply to write - the
// narration already exists - so this returns only the prompt text itself.
export const buildAdventureSceneImageInstruction = (
  narration: string,
  world: World | undefined,
  presentCast: Character[],
  activePersona: UserProfile | undefined,
  styleClause: string,
  baseStylePrompt: string,
  target: ImagePromptTarget,
  options: {
    castEmotions?: Record<number, string>;
    requestedFocus?: string; // the player's action text when they asked for a picture with it
    includeFullCast?: boolean; // `presentCast` is the whole cast and every NPC must be drawn
  } = {}
): string => {
  const { castEmotions, requestedFocus, includeFullCast } = options;
  const context: string[] = [];
  if (world) context.push(`Setting: ${world.name} - ${world.premise}${world.tone ? ` (tone: ${world.tone})` : ""}`);
  const people = presentCast.map((c) => {
    const mood = castEmotions?.[c.id] ? ` - currently looking ${castEmotions[c.id]}, show it in their expression` : "";
    // A locked look (#34) is the description to use word for word.
    return `${c.name}: ${c.visualTags?.trim() ? `${c.visualTags.trim()} (copy exactly)` : c.appearance || c.description || "no visual description"}${mood}`;
  });
  if (activePersona?.name || activePersona?.appearance) {
    people.push(`${activePersona.name || "The player"} (the player, referred to as "you"): ${activePersona.appearance || "no visual description"}`);
  }
  if (people.length > 0) {
    context.push(`${includeFullCast && presentCast.length > 0 ? "Characters" : "Characters who may appear"}:\n${people.join("\n")}`);
  }

  return [
    `You are an expert prompt engineer illustrating a scene from an interactive text adventure, writing for ${target.engine}.`,
    context.join("\n\n"),
    `Latest narration:\n"""\n${narration}\n"""`,
    requestedFocus
      ? `The player explicitly asked for a picture along with this action: "${requestedFocus}". Make whatever they wanted to see the clear subject of the image, as the narration describes it.`
      : "",
    // The image model is told to leave out any reference character the
    // prompt doesn't name, so every NPC has to be named explicitly here.
    includeFullCast && presentCast.length > 0
      ? `The player wants the whole cast in this picture: ${presentCast.map((c) => c.name).join(", ")}. Name and depict every one of them together in the scene, each clearly recognizable, even those the narration doesn't mention - place them naturally in the setting.`
      : "",
    `Write the prompt for a wide, cinematic illustration of the single most visually striking moment in that narration. Depict the environment and any named characters who are present, matching their descriptions. The player is written in second person - show them from a third-person or over-the-shoulder view only if they're central to the moment. No text, captions, speech bubbles, or UI in the image.`,
    `Base style rule: ${baseStylePrompt}\nArt style: ${styleClause}.`,
    `How to write it for this model: ${target.guide}`,
    "Output ONLY the prompt itself - no preamble, labels, quotes, or explanation.",
  ]
    .filter(Boolean)
    .join("\n\n");
};

// Asks the narrator to report the mood of every NPC who takes part in the
// scene, so the play screen can show each one's expression portrait. Unlike a
// 1:1 chat's single [Emotion: ...] tag, one narration can involve several
// characters, so this is a list of Name=emotion pairs. Each character's
// customEmotions are offered only for that character.
const ADVENTURE_EMOTIONS_TAG_EXAMPLE = "[Emotions: <Name>=<word>; <Name>=<word>]";

export const buildAdventureEmotionDirective = (cast: Character[]): string => {
  const extras = cast
    .map((c) => ({ name: c.name, extra: getEmotionVocabulary(c.emotionPortraits?.customEmotions).slice(EMOTIONS.length) }))
    .filter((c) => c.extra.length > 0)
    .map((c) => `${c.name} may also use: ${c.extra.join(", ")}.`);
  return [
    `Just before the choices block, on its own line, report the current emotional state of each NPC who appears or acts in this scene, in exactly this format: ${ADVENTURE_EMOTIONS_TAG_EXAMPLE}. Use each NPC's exact name and choose each <word> from this list only: ${EMOTIONS.join(", ")}.`,
    ...extras,
    "Leave out NPCs who aren't in the scene; omit the line entirely if none are. Never mention this line in your narration.",
  ].join(" ");
};

// Display-only cleanup for narration that's still streaming in: hides the
// trailing emotions tag, stats block (#25) and choices block (shown properly
// once the reply is parsed), including one that has only partly arrived
// ("[Emo", "<<").
export const streamingNarrationForDisplay = (text: string): string => {
  let shown = text;
  for (const marker of [ADVENTURE_CHOICES_START, STATS_START]) {
    const at = shown.indexOf(marker);
    if (at >= 0) shown = shown.slice(0, at);
  }
  const tag = shown.search(/\[\s*(emotions?\s*:|check\s*:|beat\b)/i);
  if (tag >= 0) shown = shown.slice(0, tag);
  return shown.replace(/(\[[^\]\n]{0,12}|<{1,2})$/, "").trimEnd();
};

// Pulls the narrator's [Emotions: Name=word; ...] tag out of a raw reply
// (wherever the model put it) and maps it onto cast ids. Names match
// case-insensitively; unknown names and off-list words are dropped, but the
// tag itself is always stripped so it never shows in the narration.
export const extractAdventureEmotions = (rawText: string, cast: Character[]): { text: string; castEmotions?: Record<number, string> } => {
  const match = rawText.match(/\[Emotions?:([^\]\n]*)\]/i);
  if (!match || match.index === undefined) return { text: rawText };
  const before = rawText.slice(0, match.index).trimEnd();
  const after = rawText.slice(match.index + match[0].length).trimStart();
  const text = [before, after].filter(Boolean).join("\n\n");

  const castEmotions: Record<number, string> = {};
  for (const pair of match[1].split(/[;,]/)) {
    const [rawName, rawEmotion] = pair.split(/[=:]/).map((part) => part?.trim());
    if (!rawName || !rawEmotion) continue;
    const character = cast.find((c) => c.name.trim().toLowerCase() === rawName.toLowerCase());
    const emotion = rawEmotion.toLowerCase();
    if (!character) continue;
    const vocabulary = getEmotionVocabulary(character.emotionPortraits?.customEmotions).map((e) => e.toLowerCase());
    if (vocabulary.includes(emotion)) castEmotions[character.id] = emotion;
  }
  return { text, castEmotions: Object.keys(castEmotions).length > 0 ? castEmotions : undefined };
};

// Splits the narrator's raw reply into the display text (choices block
// stripped) and the parsed choices themselves. Tolerates the model using
// "1)", "1-", "-", "*", etc. instead of "1." for each line, and a missing
// closing delimiter (treats everything after the opener as the block).
// Returns an empty choices array - never throws - when the block is absent,
// so a reply that forgets the format still displays instead of erroring out.
export const parseAdventureChoices = (rawText: string): { text: string; choices: AdventureChoice[] } => {
  const startIdx = rawText.indexOf(ADVENTURE_CHOICES_START);
  if (startIdx === -1) return { text: rawText.trim(), choices: [] };

  const endIdx = rawText.indexOf(ADVENTURE_CHOICES_END, startIdx);
  const block = rawText.slice(startIdx + ADVENTURE_CHOICES_START.length, endIdx === -1 ? undefined : endIdx);
  const text = (rawText.slice(0, startIdx) + (endIdx === -1 ? "" : rawText.slice(endIdx + ADVENTURE_CHOICES_END.length))).trim();

  const choices: AdventureChoice[] = block
    .split("\n")
    .map((line) => line.replace(/^[\s>*-]*\d*[.):-]?\s*/, "").trim())
    .filter(Boolean)
    .map((label, i) => ({ id: `c${i + 1}`, label }));

  return { text, choices };
};
