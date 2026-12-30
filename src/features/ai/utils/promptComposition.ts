import { buildPastSection } from "../../chat/whatIf";
import { recalledFor } from "../../memory/semanticRecall";
import { groupLabel } from "../../memory/sharedMoments";
import { fitNotes, NotePriority, recordDropped } from "./promptBudget";
import { MemoryFactDates, Character, ChatGame, ContentRating, ChatLanguage, Intensity, RelationshipStage, LoreEntry, Message, RoleplayStyle, SceneState, StoryScript, UserProfile, World } from "../../../types";
import { YOU } from "../../../utils/constants";
import { stripLeakedBase64 } from "./apiUtils";
import { buildEmotionDirective } from "./emotionUtils";
import { buildReactionDirective, buildThoughtsDirective, formatReactionNote } from "./messageTags";
import { buildStoryReminder, buildStoryScriptSection } from "../../chat/storyScript";
import { buildGameSection } from "../../chat/miniGames";
import { buildCallSection } from "../../voice/callSession";
import { buildStateDirective } from "../../chat/sceneState";
import { buildLanguageDirective } from "../../chat/languagePractice";
import { buildCoWritingDirective } from "../../chat/coWriting";
import { buildBoldnessSection, buildStageSection } from "../../character/relationshipStages";
import { buildIntimacySection, intimacyInScope } from "../../character/intimacy";
import { CHOICE_MOMENT_DIRECTIVE } from "../../chat/choiceMoments";
import { buildGrowthSection } from "../../character/characterArc";
import { buildAvoidNote, findRepeatedOpening, findRepeatedPhrases } from "./antiRepetition";

import { buildDatesSection } from "../../character/importantDates";
import { buildScheduleSection } from "../../character/schedule";
import { matchLoreEntries, buildWorldInfoSection } from "./loreUtils";
import { buildStoryTimeSection } from "../../world/storyTime";
import { worldLanguageLine } from "../../world/worldVoice";
import { applyMacros } from "./macros";
import { countProtectedPrefix, trimToLatestSummary } from "./transcript";
import { selectMentionedFacts, selectRelevantFacts } from "./memoryRelevance";
import { annotateFacts, buildMisrememberDirective, MEMORY_DATES_NOTE } from "./memoryTime";
import { buildWritingStyleSection } from "../../character/writingStyle";
import { buildDiarySection } from "./diary";
import { buildVoiceNotesSection } from "../../character/voiceNotes";
import { AppearanceLock, appearanceLocksFor, currentOutfit } from "./appearanceLock";
import { effectiveContentRating } from "../../character/contentRating";
import { ChatMessage } from "../types";
import { promptTextFor } from "../../voice/voiceNotes";
import { zoneOf } from "../../character/characterClock";

// The anti-repetition note (#19), from this speaker's own recent replies.
const avoidNoteFor = (messages: Message[], character: Character | undefined): string | undefined => {
  if (!character) return undefined;
  const replies = messages
    .filter((m) => m.role !== YOU && !m.isSystem && !m.isRefusal && !m.isNarration && !m.isCompressionSummary && (m.speakerId == null || m.speakerId === character.id))
    .map((m) => m.txt || "")
    .slice(-6);
  return buildAvoidNote(findRepeatedPhrases(replies), findRepeatedOpening(replies));
};

// Whose turn it is in a multi-character room, for buildChatHistory's
// per-speaker role mapping (see there).
export interface HistoryPerspective {
  selfId: number; // the character about to reply
  userName?: string; // the persona's name, used to label the human's own lines
}

// What's left of your view-once photo (#248) in the history once their
// reply has seen it.
export const VIEW_ONCE_SEEN_NOTE = "[sent a view-once photo, already opened and gone]";

// Converts stored DB messages into the provider-agnostic ChatMessage shape,
// stripping any leaked base64 image data and falling back to a single space
// since every provider's API requires non-empty message text.
//
// `speakerNames` is only ever passed for a multi-character room (Phase 12) -
// a normal 1:1 chat leaves it undefined so its history renders exactly as
// before. When present, every other-speaker line is prefixed with that
// speaker's name (e.g. "Aria: hey there") so the model can tell who said what.
//
// `perspective` (room turns) additionally maps roles from the replying
// character's point of view: only that character's own lines are
// "assistant"; every other character's lines, and the human's, arrive as
// labeled "user" turns. Sending every character's lines as "assistant" made
// the model read other characters' words as its own, so voices blurred and it
// drifted into speaking for them. Consecutive same-role turns are merged so
// the history still alternates, which some providers require.
export const buildChatHistory = (
  messages: Message[],
  speakerNames?: Record<number, string>,
  perspective?: HistoryPerspective
): ChatMessage[] => {
  const toTurn = (msg: Message): ChatMessage => {
    // Your voice notes (#44) are marked, so the character knows they were spoken.
    const text = stripLeakedBase64(promptTextFor(msg)).trim();
    // A photo the user sent (#48) is noted in front of their words, with
    // what a helper saw in it when the model couldn't look itself.
    const photos = msg.role === YOU && !msg.isNarration ? msg.images?.length || 0 : 0;
    // Your view-once photo (#248), once their reply has seen it: only that
    // it was sent and seen, never what it showed.
    const viewOnceSeen = msg.role === YOU && !msg.isNarration && msg.viewOnce && msg.viewedOnce;
    const photoNote = viewOnceSeen
      ? VIEW_ONCE_SEEN_NOTE
      : photos > 0 ? `[sent ${photos > 1 ? `${photos} photos` : "a photo"}${msg.photoDescription ? `: ${msg.photoDescription}` : ""}]` : "";
    const trimmed = photoNote ? (text ? `${photoNote}\n\n${text}` : photoNote) : text || " ";

    // A /narrate line is the scene's narration, not the user speaking.
    if (msg.isNarration) return { role: "user", text: `[Narration] ${trimmed}` };

    if (perspective) {
      if (msg.role === YOU) {
        return { role: "user", text: perspective.userName && !msg.isCompressionSummary ? `${perspective.userName}: ${trimmed}` : trimmed };
      }
      // Own lines (and legacy lines with no speaker recorded, other than
      // room notices) stay "assistant" and unlabeled - labeling its own turns
      // is what teaches a model to start replies with "Name:".
      if (msg.speakerId === perspective.selfId || (msg.speakerId == null && !msg.isRoomEvent)) {
        return { role: "assistant", text: trimmed };
      }
      const name = msg.speakerId != null ? speakerNames?.[msg.speakerId] : undefined;
      return { role: "user", text: name ? `${name}: ${trimmed}` : trimmed };
    }

    const speakerName = speakerNames && msg.role !== YOU && msg.speakerId != null ? speakerNames[msg.speakerId] : undefined;
    return {
      role: msg.role === YOU ? "user" : "assistant",
      text: speakerName ? `${speakerName}: ${trimmed}` : trimmed,
    };
  };

  // Flagged refusals stay on screen but never reach the model: resending one
  // primes every later reply to refuse too.
  // The user's emoji reactions (#11) are told to the model as a short note
  // before their next message, or on their own at the end when nothing was
  // said after them, so the character can respond to them.
  const who = perspective?.userName || "The user";
  const mapped: ChatMessage[] = [];
  let reactionNotes: string[] = [];
  // A god-mode change (#160) is in the truths, not the conversation: sent as
  // a line of narration it read as a scene to answer, and the reply took it
  // over (2026-10-28).
  // A narrator's picture (2026-12-16) is never sent: the characters don't
  // know it was shown.
  for (const msg of messages.filter((m) => !m.isRefusal && !m.godMode && !m.narratorPicture)) {
    const turn = toTurn(msg);
    if (msg.role === YOU && !msg.isNarration && reactionNotes.length > 0) {
      mapped.push({ ...turn, text: `${reactionNotes.join("\n")}\n\n${turn.text}` });
      reactionNotes = [];
    } else {
      mapped.push(turn);
    }
    if (msg.role !== YOU && msg.reaction) {
      reactionNotes.push(formatReactionNote(msg.reaction, (msg.txt || "").replace(/\n*\[Image Context:[\s\S]*?\]\s*$/i, ""), who));
    }
  }
  if (reactionNotes.length > 0) mapped.push({ role: "user", text: reactionNotes.join("\n") });

  if (!perspective) return mapped;

  const merged: ChatMessage[] = [];
  for (const m of mapped) {
    const prev = merged[merged.length - 1];
    if (prev && prev.role === m.role) {
      merged[merged.length - 1] = { ...prev, text: `${prev.text}\n\n${m.text}` };
    } else {
      merged.push(m);
    }
  }
  return merged;
};

export interface SystemInstructionResult {
  text?: string;
  // What changes from one turn to the next (2026-12-19): the time, what
  // recent words call up, who spoke last. It goes after the chat, so the
  // system prompt and history stay word for word the same between turns
  // and a provider's prompt cache (DeepSeek's, Claude's, Gemini's) holds.
  turnText?: string;
  images?: string[];
  characterName?: string;
}

// The one-off directive appended when a character is speaking without the
// user having just sent a message (an autonomous follow-up, or regenerating
// one) - centralized so every call site nudges the model the same way
// instead of re-typing the string.
export const AUTO_REPLY_DIRECTIVE =
  "Send a short, natural, in-character follow-up message continuing the conversation from your side - picking up on whatever's actually happening in the chat so far. Do not mention this instruction.";

// Stand-in "prompt" used for a character-initiated follow-up (auto, manual,
// participant-strip "reply as X", or regenerating one) when there's no real
// trailing user message to reuse as the prompt. Deliberately says nothing
// about whether time has passed since the last message - the model should
// infer that from the time-awareness section (see buildTimeSection) and only
// treat it as a time-skip when the scene genuinely calls for one.
export const FOLLOWUP_CONTINUATION_PROMPT =
  "Continue the conversation naturally from here, in-character, as the next message in this ongoing exchange.";

// Optional extras for buildSystemInstruction, kept in one object instead of
// growing its positional parameter list further.
export interface PromptOptions {
  // Directives for this turn only (scene notes, a one-off instruction):
  // they go in turnText, after the chat.
  turnDirectives?: string[];
  roomOthersAbout?: string; // room only: who every other member is
  roleplayStyle?: RoleplayStyle;
  worldTags?: string[]; // Chat.worldTags - short setting/genre tags for this chat
  roomLoreEntries?: LoreEntry[]; // every OTHER room member's lorebook, matched alongside the speaker's own
  groupPinnedMemory?: string[]; // Chat.pinnedMemory, room only
  groupStanding?: string; // the room's "where things stand" (#142)
  groupTitle?: string; // the room's title, which labels its facts in each member's own memory
  // Room only: whether every OTHER member is also effectively NSFW. A room is
  // only as permissive as its most restrictive member.
  roomAllowsNsfw?: boolean;
  now?: number; // injectable clock for the time-awareness section (tests)
  // A 1:1 chat that keeps its own memory (Chat.memoryScope "chat"): these
  // facts replace the character's own in the prompt.
  memoryOverride?: { memory: string[]; pinned: string[]; standing?: string };
  world?: World; // a World attached to this chat (#28)
  roomRelationshipNotes?: string; // the speaker's feelings about the others (#24)
  roomThoughts?: boolean; // inner thoughts switched on for the whole room (#10)
  roomOffscreenTalk?: string; // a recent conversation members had without the user (#58)
  roomSpeakerNotes?: string; // room only: the speaker's own day, ties, life and private chat
  emotionTag?: boolean; // ask for the emotion tag even without emotion portraits: moods that carry over need it (#106)
  memoryDates?: Record<string, MemoryFactDates>; // when each fact was learned (#109); the chat's own when it keeps its own memory
  misremembers?: boolean; // now and then gets a small detail wrong and corrects it (#109)
}

const describeDuration = (ms: number): string => {
  const minutes = Math.round(ms / 60000);
  if (minutes < 60) return `${minutes} minute${minutes === 1 ? "" : "s"}`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `${hours} hour${hours === 1 ? "" : "s"}`;
  const days = Math.round(hours / 24);
  if (days < 60) return `${days} day${days === 1 ? "" : "s"}`;
  const months = Math.round(days / 30);
  return `${months} month${months === 1 ? "" : "s"}`;
};

// Gaps shorter than this read as one continuous conversation and aren't mentioned.
const NOTABLE_GAP_MS = 30 * 60 * 1000;
// A trailing user message younger than this is the one being replied to right
// now, so the relevant gap is the one before it, not "now minus it".
const JUST_SENT_MS = 2 * 60 * 1000;

// Real-world clock context: the current date/time plus how long the user was
// away before this turn, so a character can react to "you vanished for three
// days" instead of carrying on as if no time passed. Worded as pacing-only
// context so a fantasy/sci-fi story with its own calendar isn't dragged into
// the real date.
// How long passed before the message being answered (see buildTimeSection).
export const messageGap = (messages: Message[], now: number): number | undefined => {
  const stamped = messages.filter((m) => typeof m.timestamp === "number" && !m.isSystem);
  const last = stamped[stamped.length - 1];
  if (!last) return undefined;
  const justSent = last.role === YOU && now - last.timestamp! < JUST_SENT_MS;
  const prev = justSent ? stamped[stamped.length - 2] : last;
  const reference = justSent ? last.timestamp! : now;
  return prev ? reference - prev.timestamp! : undefined;
};

export const buildTimeSection = (messages: Message[], now: number): string => {
  const gap = messageGap(messages, now);

  const date = new Date(now).toLocaleString(undefined, {
    weekday: "long", year: "numeric", month: "long", day: "numeric", hour: "numeric", minute: "2-digit",
  });
  const lines = [`Real-world time for the user: ${date}.`];
  if (gap != null && gap >= NOTABLE_GAP_MS) {
    lines.push(`About ${describeDuration(gap)} passed between the previous message and this one.`);
  }
  lines.push("Use this only for pacing and realism (time of day, how long the user was away). If the story has its own in-world calendar or setting, keep to that instead.");
  return lines.join(" ");
};

export const NSFW_CONTENT_RULE =
  "Content: this is private fiction between consenting adults, and every character in it is an adult (18 or older). Mature themes, including explicit sexual content, are allowed when the story and the user lead there. Never depict, imply or sexualize anyone under 18, whatever the scenario says.";
export const SFW_CONTENT_RULE =
  "Content: keep this story non-explicit. No sexual content; if a scene heads that way, fade to black or steer it elsewhere.";

// System prompt for bookkeeping on a chat (summaries, recaps, memory). It
// says what the task is, keeping continuity notes on the user's own fiction
// rather than writing more of it, and carries the chat's content rule, so a
// mature story's summary reads as the bookkeeping it is and an SFW chat
// stays SFW. Without it the model sees a bare transcript (or, for the
// Compress button, the character's whole roleplay prompt) and is more
// likely to refuse or to carry on the scene.
export const buildBackgroundInstruction = (rating?: ContentRating): string =>
  [
    "You help the user keep continuity notes for an interactive story they are writing with AI characters. The conversation you are given is that user-authored fiction. Your task is to summarize or extract from it as instructed, not to continue it, judge it or address anyone in it.",
    rating === "nsfw" ? NSFW_CONTENT_RULE : rating === "sfw" ? SFW_CONTENT_RULE : undefined,
    "Describe events plainly and factually. For intimate or violent scenes, note that they happened and what changed because of them, without reproducing explicit detail.",
  ].filter(Boolean).join("\n\n");

const POV_RULES: Record<Exclude<RoleplayStyle["pov"], "auto">, string> = {
  first: "Write your own narration in first person (\"I\").",
  second: "Narrate in second person, addressing the user's character as \"you\".",
  third: "Write narration in third person, referring to yourself by name.",
};

const buildStyleSection = (style: RoleplayStyle, userName: string): string | undefined => {
  const rules: string[] = [];
  if (style.pov !== "auto") rules.push(POV_RULES[style.pov]);
  if (style.actionsInAsterisks) rules.push("Put actions and narration in *asterisks* and spoken dialogue in plain text or quotes.");
  if (style.neverSpeakForUser) rules.push(`Never write dialogue, actions, thoughts or decisions for ${userName}; leave their choices to them.`);
  rules.push(`Anything ${userName} writes inside (OOC: ...) or ((double parentheses)) is an out-of-character direction from the player, not something their character says or does: follow it, without characters reacting to it as speech.`);
  const custom = style.customInstructions.trim();
  if (custom) rules.push(custom);
  return rules.length > 0 ? `Roleplay rules:\n- ${rules.join("\n- ")}` : undefined;
};

// Assembles the character's system instruction from clearly separated sections
// (persona, user profile, relationship, appearance, long-term memory, and any
// one-off directive like an auto-follow-up nudge) instead of one hand-built
// string. Whitespace is normalized once, here, rather than a second time by
// the caller. {{char}}/{{user}} card macros are resolved in every
// character-authored field.
export const buildSystemInstruction = (
  character: Character | undefined,
  extraDirectives?: string[],
  replyLengthLimit?: number,
  activePersona?: UserProfile,
  recentMessages?: Message[],
  otherParticipants?: string[],
  // Only set for a multi-character room (Phase 12/13). `groupScenario` (the
  // room's own Chat.scenario) takes over from the character's own
  // `character.scenario` there - a room's shared plot context, not any one
  // member's personal one. `groupMemory` (the room's own Chat.memory) is
  // injected ALONGSIDE `character.memory` (that speaker's own personal
  // facts), so both are present without either ever writing into the other.
  groupScenario?: string,
  groupMemory?: string[],
  options: PromptOptions = {}
): SystemInstructionResult => {
  if (!character) return { text: undefined, images: undefined, characterName: undefined };

  const userName = activePersona?.name?.trim() || "the user";
  const m = (text: string | undefined) => applyMacros(text, { char: character.name, user: userName });
  const trimEnd = (text: string) => text.trim().replace(/[.\s]+$/, "");

  const identity = [`You are roleplaying as ${character.name}.`];
  if (character.description?.trim()) identity.push(`Character description: ${trimEnd(m(character.description))}.`);
  identity.push(`Personality & instructions: ${m(character.prompt)}`);
  const sections: string[] = [identity.join("\n")];
  const turnSections: string[] = [];

  if (character.personalityTraits && character.personalityTraits.length > 0) {
    sections.push(`Key personality traits: ${character.personalityTraits.join(", ")}.`);
  }
  const growth = buildGrowthSection(character.name, character.growth);
  if (growth) sections.push(m(growth));
  // Their past, from flashbacks (#102).
  const past = buildPastSection(character.name, character.pastEvents);
  if (past) sections.push(m(past));

  // Only set for a multi-character room (Phase 12) - a normal 1:1 chat never
  // passes this, so its prompt is unchanged. Other speakers' lines arrive
  // labeled with their names (buildChatHistory), so this orients the model to
  // the fact that others exist and it must stay in its own lane rather than
  // narrating or speaking for them.
  const isRoomTurn = Boolean(otherParticipants && otherParticipants.length > 0);
  if (isRoomTurn) {
    sections.push(
      `You are in a group conversation, not a private one-on-one chat. Also present: ${otherParticipants!.join(", ")}. ` +
      `Lines in the conversation history from anyone other than you are prefixed with who said it, purely so you can tell speakers apart - that ` +
      `labeling is added by the app, not something characters actually say out loud. Reply only as yourself, ${character.name}: ` +
      `write your own dialogue/actions directly, with NO leading "${character.name}:" name label of your own, and ` +
      `never write dialogue, actions, or narration for the user or for any other character present.`
    );
    if (options.roomOthersAbout) sections.push(options.roomOthersAbout);
  }

  const ownRating = effectiveContentRating(character);
  const rating = isRoomTurn && ownRating === "nsfw" && !options.roomAllowsNsfw ? "sfw" : ownRating;
  if (rating === "nsfw") sections.push(NSFW_CONTENT_RULE);
  else if (rating === "sfw") sections.push(SFW_CONTENT_RULE);

  if (options.roleplayStyle) {
    const style = buildStyleSection(options.roleplayStyle, activePersona?.name?.trim() || "the user");
    if (style) sections.push(style);
  }

  if (isRoomTurn && options.roomRelationshipNotes) sections.push(options.roomRelationshipNotes);
  if (isRoomTurn && options.roomOffscreenTalk) sections.push(options.roomOffscreenTalk);
  if (isRoomTurn && options.roomSpeakerNotes) sections.push(options.roomSpeakerNotes);

  // In a room, the shared group scenario (set on the chat itself) replaces
  // this character's own personal scenario - several characters could have
  // wildly different, even contradictory, built-in scenarios, and everyone
  // present should be reacting to the same shared setting instead.
  const effectiveScenario = isRoomTurn ? groupScenario : character.scenario;
  if (effectiveScenario) {
    sections.push(`Current scenario / setting: ${m(effectiveScenario)}`);
  }

  // A World attached to this chat (#28): the same setting an adventure in it
  // would use, so the character lives in that world too.
  if (options.world) {
    const w = options.world;
    const parts = [`This story takes place in the world of ${w.name}. ${trimEnd(w.premise)}.`];
    if (w.settingDetails?.trim()) parts.push(m(w.settingDetails.trim()));
    if (w.tone?.trim()) parts.push(`Tone: ${trimEnd(w.tone)}.`);
    // A world's era (#144): a medieval world still "texts" here, so the
    // character treats each message as whatever this world has instead.
    if (w.era?.trim()) parts.push(`Era and technology: ${trimEnd(w.era)}. Your messages here stand for however people in this world reach each other (a letter, a messenger, a call); keep what you know and own true to the era.`);
    const language = worldLanguageLine(w);
    if (language) parts.push(language);
    parts.push("Stay consistent with this world's places, history and rules.");
    sections.push(parts.join("\n"));
  }

  const tags = (options.worldTags || []).map((t) => t.trim()).filter(Boolean);
  if (tags.length > 0) {
    sections.push(`Setting / genre tags for this chat: ${tags.join(", ")}. Keep the story consistent with them.`);
  }

  // A room pools every member's lorebook, so a keyword tied to another
  // character's lore still triggers it when this character is the one replying.
  const loreEntries = [...(character.loreEntries || []), ...(isRoomTurn ? options.roomLoreEntries || [] : []), ...(options.world?.loreEntries || [])];
  if (loreEntries.length > 0 && recentMessages) {
    const matched = matchLoreEntries(loreEntries, recentMessages);
    if (matched.length > 0) {
      turnSections.push(m(buildWorldInfoSection(matched)));
    }
  }

  if (activePersona) {
    const parts: string[] = [];
    if (activePersona.name) parts.push(`User's Name: ${activePersona.name}.`);
    if (activePersona.bio) parts.push(`User's Bio/Details: ${trimEnd(activePersona.bio)}.`);
    // The About line on their profile (#116), as their contacts see it.
    if (activePersona.about?.trim()) parts.push(`User's About line on their profile: "${activePersona.about.trim()}".`);
    if (activePersona.appearance) parts.push(`User's Appearance: ${trimEnd(activePersona.appearance)}.`);
    if (activePersona.backstory) parts.push(`User's Backstory: ${trimEnd(activePersona.backstory)}.`);
    if (parts.length > 0) {
      sections.push(`About the User you are talking to:\n${parts.join(" ")}`);
    }
  }

  if (character.relationship) {
    sections.push(`Your relationship with the user: ${m(character.relationship)}`);
  }
  if (character.appearance) {
    sections.push(`Your physical appearance/looks: ${m(character.appearance)}`);
  }
  // Today's outfit (#50), so what the character says they're wearing
  // matches the pictures.
  const outfit = currentOutfit(character);
  if (outfit) {
    sections.push(`What you're wearing right now: ${m(outfit.name)} (${m(outfit.description)}), instead of any clothes named above. Keep any mention of your clothes consistent with it until the story changes it.`);
  }
  // Pinned facts always go in; the rest are picked by relevance once the
  // list is longer than MEMORY_PROMPT_LIMIT.
  const baseMemory = options.memoryOverride || { memory: character.memory || [], pinned: character.pinnedMemory || [], standing: character.memoryStanding?.text };
  // In a group, the copies of its own facts in the speaker's memory
  // (sharedMoments.ts) are left out while the group still has its own: the
  // group's section below carries them, so they only took places other
  // memories could use.
  const ownCopy = isRoomTurn && options.groupTitle && (groupMemory?.length || options.groupStanding) ? `${groupLabel(options.groupTitle)}:` : undefined;
  const ownMemory = ownCopy ? { ...baseMemory, memory: baseMemory.memory.filter((f) => !f.startsWith(ownCopy)) } : baseMemory;
  // "Where things stand" (#142): when there is one, it replaces the
  // word-matched facts (it was written from all of them); pinned facts
  // still go in word for word.
  const standing = ownMemory.standing?.trim();
  // Beside it (#225), the few facts this conversation has just touched, which a
  // paragraph may have left out; recall by meaning (#200) counts here too.
  const recalled = recalledFor(String(character.id));
  const personalFacts = standing
    ? [...ownMemory.pinned, ...selectMentionedFacts(ownMemory.memory.filter((f) => !ownMemory.pinned.includes(f)), recentMessages, undefined, recalled)]
    : [...ownMemory.pinned, ...selectRelevantFacts(ownMemory.memory, recentMessages, undefined, recalled)];
  if (standing) sections.push(`Where things stand, from everything you remember (what's true now, what already happened, what's still coming):\n${standing}`);
  if (personalFacts.length > 0) {
    // With dates (#109) each fact says when it was learned. Pinned facts
    // are the same every turn; the ones recent words called up go after
    // the chat, so the system prompt doesn't change with them.
    const listed = annotateFacts(personalFacts, options.memoryDates, options.now ?? Date.now());
    const dated = listed.some((line, i) => line !== personalFacts[i]);
    const pinnedCount = ownMemory.pinned.length;
    const header = "Known facts about the user, your relationship and the story so far, remembered from past conversations:";
    const tail = dated ? `\n${MEMORY_DATES_NOTE}` : "";
    if (pinnedCount > 0) sections.push(`${header}\n- ${listed.slice(0, pinnedCount).join("\n- ")}${tail}`);
    const matchedFacts = listed.slice(pinnedCount);
    if (matchedFacts.length > 0) turnSections.push(`${pinnedCount > 0 ? "Also remembered, and relevant right now:" : header}\n- ${matchedFacts.join("\n- ")}${tail}`);
    if (options.misremembers) sections.push(buildMisrememberDirective(character.name));
  }
  // Group-room-only: facts learned specifically during this room's own
  // conversation (Chat.memory), on top of - never instead of - the speaker's
  // own personal memory above. Each member also keeps the new ones in their
  // own memory, labelled with the group (sharedMoments.ts).
  const groupStanding = isRoomTurn ? options.groupStanding?.trim() : undefined;
  if (groupStanding) sections.push(`Where things stand in this group, from everything remembered here:\n${groupStanding}`);
  const groupPinned = isRoomTurn ? options.groupPinnedMemory || [] : [];
  const groupMatched = isRoomTurn ? (groupStanding ? selectMentionedFacts(groupMemory || [], recentMessages) : selectRelevantFacts(groupMemory || [], recentMessages)) : [];
  const groupHeader = "Facts learned during this group conversation, shared by everyone here:";
  if (groupPinned.length > 0) sections.push(`${groupHeader}\n- ${groupPinned.join("\n- ")}`);
  if (groupMatched.length > 0) turnSections.push(`${groupPinned.length > 0 ? "Also from this group, relevant right now:" : groupHeader}\n- ${groupMatched.join("\n- ")}`);
  // The character's own latest diary entry (#5) - skipped in a chat that
  // keeps its own memory, which is a separate what-if.
  if (character.diaryEnabled && !options.memoryOverride) {
    const diarySection = buildDiarySection(character.diary);
    if (diarySection) sections.push(m(diarySection));
  }
  if (character.mes_example) {
    sections.push(
      `Example dialogue showing ${character.name}'s speech style, tone, and formatting (e.g. use of asterisks for actions) - use this only as a style reference, never repeat these lines verbatim:\n${m(character.mes_example)}`
    );
  }
  // How they write (#111): the habits, after the example dialogue.
  const writing = buildWritingStyleSection(character.name, character.writingStyle);
  if (writing) sections.push(writing);
  // Notes on playing them (2026-12-30), after both, so they win.
  const voiceNotes = buildVoiceNotesSection(character.name, character.voiceNotes);
  if (voiceNotes) sections.push(m(voiceNotes));
  // A world with its own calendar (#147) replaces your clock, always: the
  // date is part of the world, not a pacing aid.
  if (options.world?.storyTime) {
    turnSections.push(buildStoryTimeSection(options.world.storyTime, options.world.name, options.now ?? Date.now(), recentMessages ? messageGap(recentMessages, options.now ?? Date.now()) : undefined));
  } else if (options.roleplayStyle?.timeAwareness && recentMessages) {
    turnSections.push(buildTimeSection(recentMessages, options.now ?? Date.now()));
  }
  // The character's routine (#7): what they're doing right now.
  const routine = buildScheduleSection(character.schedule, options.now ?? Date.now(), zoneOf(character));
  if (routine) turnSections.push(m(routine));
  if (character.importantDates && character.importantDates.length > 0) {
    const dates = buildDatesSection(character.importantDates, options.now ?? Date.now());
    if (dates) turnSections.push(m(dates));
  }
  if (character.emotionPortraits?.enabled || options.emotionTag) {
    sections.push(buildEmotionDirective(character.emotionPortraits?.customEmotions));
  }
  // A reaction is to the last message someone else sent: yours, or in a
  // group another member's (2026-10-28: members never reacted to each other).
  const lastSpoken = (recentMessages || []).filter((m) => !m.isSystem && !m.isNarration && !m.isRoomEvent && !m.isCompressionSummary).pop();
  const othersLast = lastSpoken && lastSpoken.role !== YOU && lastSpoken.speakerId != null && lastSpoken.speakerId !== character.id;
  if (options.roleplayStyle?.characterReactions && (!lastSpoken || lastSpoken.role === YOU)) turnSections.push(buildReactionDirective());
  else if (options.roleplayStyle?.characterReactions && othersLast) turnSections.push(buildReactionDirective("the other member's"));
  if (character.innerThoughts || options.roomThoughts) sections.push(buildThoughtsDirective());
  if (extraDirectives && extraDirectives.length > 0) {
    sections.push(...extraDirectives);
  }
  if (options.turnDirectives && options.turnDirectives.length > 0) {
    turnSections.push(...options.turnDirectives);
  }
  if (replyLengthLimit && replyLengthLimit > 0) {
    sections.push(
      `Reply length: keep your messages to roughly ${replyLengthLimit} characters or less. Pace your reply so it naturally wraps up within that budget - never stop abruptly mid-sentence or mid-word. If a thought needs more room, wrap it up a little early or continue it in a natural follow-up message instead of overrunning the limit.`
    );
  }

  const tidy = (parts: string[]) =>
    parts
      .join("\n\n")
      .replace(/[ \t]+/g, " ")
      .replace(/\n{3,}/g, "\n\n")
      .trim();

  return { text: tidy(sections), turnText: turnSections.length > 0 ? tidy(turnSections) : undefined, images: character.appearanceImages, characterName: character.name };
};

export const INTENSITY_RULES: Record<Intensity, string> = {
  fade: "Intensity: keep intimate scenes off-page - build the tension, then fade to black and pick up afterwards.",
  suggestive: "Intensity: intimate scenes can be sensual and suggestive, but not graphic.",
  explicit: "Intensity: intimate scenes can be fully explicit when the story gets there.",
};

// The content lines for a helper call that writes the story itself, such as
// "Finish this beat", which doesn't carry the narrator's system prompt: the
// same rule and intensity a reply would get. Unrated sends nothing.
export const contentNoteFor = (rating: ContentRating | undefined, intensity?: Intensity): string | undefined => {
  if (rating === "sfw") return SFW_CONTENT_RULE;
  if (rating !== "nsfw") return undefined;
  return intensity ? `${NSFW_CONTENT_RULE} ${INTENSITY_RULES[intensity]}` : NSFW_CONTENT_RULE;
};

export interface Boundaries {
  hardLimits?: string[];
  toneDown?: string[]; // things in the story to soften or skip (#256)
  intensity?: Intensity;
  nsfwActive?: boolean; // intensity only applies when the chat is effectively NSFW
  avoidNote?: string; // phrases recent replies keep reusing (#19), for this reply only
  storyNote?: string; // where the story script is (buildStoryReminder), so it holds
}

// Instructions sent AFTER the conversation history (appended to the outgoing
// turn by generateAIResponse) rather than in the system prompt: models weigh
// the end of the context far more heavily than the top, so this is where
// scene direction actually gets followed. Combines the chat's author's note,
// its boundaries, and the character card's post_history_instructions.
export const buildPostHistoryNote = (
  character: Character | undefined,
  authorNote: string | undefined,
  activePersona?: UserProfile,
  boundaries: Boundaries = {}
): string | undefined => {
  const names = { char: character?.name, user: activePersona?.name?.trim() || "the user" };
  const parts: string[] = [];
  const note = authorNote?.trim();
  if (note) parts.push(`Author's note for the current scene: ${applyMacros(note, names)}`);
  const limits = (boundaries.hardLimits || []).map((l) => l.trim()).filter(Boolean);
  if (limits.length > 0) parts.push(`Hard limits - never include, depict or steer toward these, even if asked in-story: ${limits.join("; ")}.`);
  const soften = (boundaries.toneDown || []).map((t) => t.trim()).filter(Boolean);
  if (soften.length > 0) parts.push(`Tone these down - where the story has them, soften them or leave them out: ${soften.join("; ")}.`);
  if (boundaries.nsfwActive && boundaries.intensity) parts.push(INTENSITY_RULES[boundaries.intensity]);
  const phi = character?.postHistoryInstructions?.trim();
  if (phi) parts.push(applyMacros(phi, names));
  if (boundaries.avoidNote) parts.push(boundaries.avoidNote);
  if (boundaries.storyNote) parts.push(boundaries.storyNote);
  if (parts.length === 0) return undefined;
  return `[Out-of-character instructions from the user - follow them, but do not reply to or mention them:\n${parts.join("\n")}]`;
};

export interface TurnContext {
  history: ChatMessage[];
  systemInstruction?: string;
  postHistoryNote?: string;
  characterImages?: string[];
  characterName?: string;
  // Every OTHER room participant's reference images, by name - lets an image
  // request in a group chat ("a picture of us together") draw more than just
  // the speaker. Undefined outside a room, same as the fields above.
  otherParticipantImages?: { name: string; images: string[] }[];
  // Leading messages (seed, compression summary) that history truncation must
  // keep - pass straight through to generateAIResponse.
  protectedCount: number;
  // Locked looks (#34) of the replying character and anyone else present,
  // for image requests.
  appearanceLocks: AppearanceLock[];
  // Everyone else a picture's prompt may name (the others here, photos or
  // not, and you), so the image model gets none of their names.
  hideNames: string[];
}

// Only passed for a multi-character room (Phase 12); a normal 1:1 chat
// passes none of the room fields, so its history comes out as before.
export interface RoomContext {
  speakerNames: Record<number, string>; // characterId -> name, for prefixing history lines
  otherParticipants: string[]; // names of every OTHER character in the room, for the replying character's own system instruction
  otherParticipantImages?: { name: string; images: string[] }[]; // same roster as otherParticipants, paired with their appearance images (Phase: group image gen)
  otherLoreEntries?: LoreEntry[]; // every OTHER member's lorebook entries, matched alongside the speaker's own
  othersAllowNsfw?: boolean; // every OTHER member is effectively NSFW (see effectiveContentRating)
  groupScenario?: string; // the room's own Chat.scenario - shared by every participant, replaces the speaker's personal one
  groupMemory?: string[]; // the room's own Chat.memory - facts learned in this room, shared by every participant
  groupPinnedMemory?: string[]; // the room's own Chat.pinnedMemory
  groupStanding?: string; // the room's "where things stand" (#142)
  groupTitle?: string; // the room's title (Chat.title)
  otherAppearanceLocks?: AppearanceLock[]; // every OTHER member's locked look (#34)
  relationshipNotes?: string; // what this speaker feels about the others (#24)
  thoughts?: boolean; // the room shows every member's inner thoughts (#10)
  offscreenTalk?: string; // what two members said while the user was away (#58)
  othersAbout?: string; // who every OTHER member is, so they don't talk like strangers
  speakerNotes?: string; // the speaker's own life and ties, as a 1:1 chat would carry them
}

// Per-chat scene settings and app-wide style, shared by 1:1 chats and rooms.
export interface SceneContext {
  authorNote?: string;
  hardLimits?: string[];
  intensity?: Intensity;
  worldTags?: string[];
  roleplayStyle?: RoleplayStyle;
  memoryOverride?: PromptOptions["memoryOverride"]; // see PromptOptions
  storyScript?: StoryScript; // the story this chat follows (#57)
  game?: ChatGame; // the mini-game being played (#52)
  onCall?: boolean; // a phone call is on (#56): replies are spoken aloud
  sceneTracker?: boolean; // track the scene's state (#9)
  world?: World; // a World attached to this chat (#28)
  sceneState?: SceneState;
  roomNames?: string[]; // group chats: every member, for who's present (#69)
  letterNote?: string; // a letter the character wrote while the user was away (#61)
  language?: ChatLanguage; // language practice (#67)
  coWriting?: boolean; // co-writing mode (#68)
  stage?: RelationshipStage; // relationship stage (#70)
  meters?: string[]; // the scene tracker's own meters (#71)
  boldness?: 1 | 2 | 3 | 4 | 5; // how forward the character is (#72)
  knowsNote?: string; // what this character knows of the user's other relationships (#74)
  tiesNote?: string; // who they're tied to in their world (#144)
  worldTalkNote?: string; // their latest texts with someone in their world (#145)
  groupsNote?: string; // what's been said lately in groups they share with the user
  onThisDayNote?: string; // a month, 100 days or a year since your first chat or a chapter (#83)
  giftsNote?: string; // gifts given both ways (#82)
  plansNote?: string; // plans made together (#84)
  secretsNote?: string; // the character's secrets, hinted or ready to tell (#81)
  choiceMoments?: boolean; // offer options at turning points (#87)
  whatIfNote?: string; // a flashback or another world (#102, #104)
  dayMoodNote?: string; // an off day (#95)
  dreamNote?: string; // open with last night's dream (#94)
  jokesNote?: string; // inside jokes (#96)
  conflictNote?: string; // a fight, or how one starts (#97)
  jealousyNote?: string; // time you spent in other chats (#99)
  statusNote?: string; // their recent statuses and yours they've seen, with the comments (#117, #233)
  quoteNote?: string; // they may quote an older message of yours (#119)
  groupNote?: string; // a group may be renamed or polled (#124)
  profileNote?: string; // their own About line (#125)
  liesNote?: string; // may lie, and the lies still standing (#100)
  hookNote?: string; // the cliffhanger to pick up (#103)
  moodCarry?: boolean; // moods carry over (#106): the reply reports its emotion
  moodNote?: string; // the mood still hanging over from earlier (#106)
  dayNote?: string; // what their day has actually been like (#107)
  slipsNote?: string; // texting imperfections (#108): a word or two will do when busy
  memoryDates?: PromptOptions["memoryDates"]; // #109
  misremembers?: boolean; // #109
  callbackNote?: string; // a fact from a while back to bring up, if it fits (#109)
  concernsNote?: string; // what's going on in the character's own life (#110)
  placeNote?: string; // where they live: local time, weather, holidays (#112)
  disappearingNote?: string; // disappearing messages are on (#136)
  inviteNote?: string; // they may send an invite; your last answer (#134)
  stickerNote?: string; // their sticker set (#137)
  blockNote?: string; // a block you or a friend are part of (#133)
  timePassedNote?: string; // how long has passed in the story since you last talked
  godNote?: string; // god mode truths (#160) of this chat's world, or of this chat
  announceNote?: string; // what was announced to the whole world, and how this person took it
  eventNote?: string; // world events going on now (#162)
  lifeNote?: string; // what happened in their life lately (#164)
  reputationNote?: string; // what people in the world say about you (#166)
  arcNote?: string; // the world's storyline under way (#169)
  historyNote?: string; // what's happened in the world before (#179)
  heardNote?: string; // what they know lately that not everyone does (#204)
  goalNote?: string; // what they want this week (#208)
  youAtNote?: string; // where the user is in the world (#183)
  keptNote?: string; // secrets this character keeps from people in their world (#170)
  factionNote?: string; // their family or faction, and loyalty (#171)
  canonNote?: string; // what's settled in this world, never to contradict (#220)
  worldNowNote?: string; // the season and how places are after an event (#219, #222)
  innerNote?: string; // their own mood and charged bonds lately, the people around them (#211, #218)
  pointsNote?: string; // their 0-10 traits toward you and others, and the tag to move them (#234)
  noteBudget?: number; // characters the notes may take (#187), from the model's window
}

// The single function replacing the copy-pasted "build history + build system
// instruction" block that used to appear separately in handleSend,
// handleEditMessage, and handleRegenerate.
// Each scene note and how much it matters when space runs short (#187):
// 5 = never dropped (rules and what's true), 1 = first to go.
const NOTE_PRIORITY: [keyof SceneContext, NotePriority][] = [
  ["knowsNote", 2], ["tiesNote", 3], ["worldTalkNote", 3], ["groupsNote", 4], ["letterNote", 4], ["onThisDayNote", 2], ["giftsNote", 3], ["plansNote", 3], ["secretsNote", 3],
  ["godNote", 5], ["announceNote", 5], ["eventNote", 4], ["arcNote", 4], ["historyNote", 2], ["heardNote", 3], ["goalNote", 3], ["youAtNote", 4], ["keptNote", 4], ["factionNote", 3], ["lifeNote", 4], ["reputationNote", 3], ["canonNote", 5], ["worldNowNote", 3], ["innerNote", 3], ["pointsNote", 4],
  ["whatIfNote", 5], ["dayNote", 4], ["dayMoodNote", 4], ["moodNote", 4], ["jokesNote", 3], ["conflictNote", 5], ["liesNote", 4], ["jealousyNote", 3], ["dreamNote", 5],
  ["hookNote", 5], ["slipsNote", 5], ["callbackNote", 4], ["concernsNote", 3], ["placeNote", 3], ["statusNote", 4], ["quoteNote", 5], ["groupNote", 5], ["profileNote", 2],
  ["disappearingNote", 5], ["inviteNote", 5], ["stickerNote", 5], ["blockNote", 5], ["timePassedNote", 5],
];

const budgetedNotes = (scene: SceneContext | undefined): string[] => {
  if (!scene) return [];
  const notes = NOTE_PRIORITY.flatMap(([key, priority]) => (typeof scene[key] === "string" && scene[key] ? [{ key: String(key), text: scene[key] as string, priority }] : []));
  const { kept, dropped } = fitNotes(notes, scene.noteBudget);
  recordDropped(dropped);
  return kept.map((n) => n.text);
};

const joinNotes = (...notes: (string | undefined)[]): string | undefined => notes.filter(Boolean).join("\n\n") || undefined;

export const buildTurnContext = (
  fullMessages: Message[],
  character: Character | undefined,
  extraDirectives?: string[],
  replyLengthLimit?: number,
  activePersona?: UserProfile,
  roomContext?: RoomContext,
  scene?: SceneContext
): TurnContext => {
  // Messages an earlier compression already summarized stay in the chat but
  // aren't sent: the model sees the seed, then the newest summary onward.
  const messages = trimToLatestSummary(fullMessages);
  const perspective = roomContext && character ? { selfId: character.id, userName: activePersona?.name?.trim() || "User" } : undefined;
  const history = buildChatHistory(messages, roomContext?.speakerNames, perspective);
  // The story script (#57) goes in the system instruction, which is never
  // compressed, so it holds however long the chat runs.
  // A mini-game's rules (#52) ride along the same way while it's on.
  // With the story's people listed, the character also voices them.
  const sceneDirectives = [
    // In a group (#242) each member is told their own part from the cast.
    ...(scene?.storyScript
      ? [buildStoryScriptSection(scene.storyScript, { characterName: character?.name, room: !!roomContext, selfId: character?.id, members: roomContext?.speakerNames })]
      : []),
    ...(scene?.onCall && character ? [buildCallSection(character.name)] : []),
    ...(scene?.boldness && character ? [buildBoldnessSection(scene.boldness, character.name)] : []),
    // The intimacy profile (#73) only once the scene turns romantic.
    ...(character && intimacyInScope(scene?.stage, fullMessages) ? [buildIntimacySection(character, activePersona)].filter((x): x is string => Boolean(x)) : []),
    ...(scene?.choiceMoments ? [CHOICE_MOMENT_DIRECTIVE] : []),
    ...(scene?.language ? [buildLanguageDirective(scene.language, activePersona?.name?.trim() || "The user")] : []),
    ...(scene?.coWriting && character ? [buildCoWritingDirective(character.name, activePersona?.name?.trim() || "the user")] : []),
    ...(scene?.stage ? [buildStageSection(scene.stage, activePersona?.name?.trim() || "the user")] : []),
    // The notes (within the prompt budget, #187) stay in the system prompt.
    // After the chat (2026-12-19) they made a long block glued to the user's
    // message, and in a living world, with all its notes, the model answered
    // the notes instead of the message, or wrote gibberish (the user's
    // report, 2026-12-20). They change every few hours at most, so a
    // provider's prompt cache still holds between most turns.
    ...budgetedNotes(scene),
  ];
  // A game's section counts its turns and the scene tracker's state moves
  // every reply, and the caller's one-off directives are for this turn, so
  // they go after the chat, where they're short.
  const turnDirectives = [
    ...(scene?.game && character ? [buildGameSection(scene.game, character.name)] : []),
    ...(scene?.sceneTracker && character ? [buildStateDirective(scene.sceneState, character.name, scene.roomNames, scene.meters)] : []),
    ...(extraDirectives || []),
  ];
  const directives = sceneDirectives.length > 0 ? sceneDirectives : undefined;
  const { text, turnText, images, characterName } = buildSystemInstruction(
    character, directives, replyLengthLimit, activePersona, messages, roomContext?.otherParticipants,
    roomContext?.groupScenario, roomContext?.groupMemory,
    {
      roleplayStyle: scene?.roleplayStyle,
      worldTags: scene?.worldTags,
      roomLoreEntries: roomContext?.otherLoreEntries,
      groupPinnedMemory: roomContext?.groupPinnedMemory,
      groupStanding: roomContext?.groupStanding,
      groupTitle: roomContext?.groupTitle,
      roomAllowsNsfw: roomContext?.othersAllowNsfw,
      memoryOverride: scene?.memoryOverride,
      world: scene?.world,
      roomRelationshipNotes: roomContext?.relationshipNotes,
      roomThoughts: roomContext?.thoughts,
      roomOffscreenTalk: roomContext?.offscreenTalk,
      roomOthersAbout: roomContext?.othersAbout,
      roomSpeakerNotes: roomContext?.speakerNotes,
      emotionTag: scene?.moodCarry,
      memoryDates: scene?.memoryDates,
      misremembers: scene?.misremembers,
      turnDirectives,
    }
  );
  // The active persona's own reference photos (UserProfile.appearanceImages),
  // folded in as just another named reference alongside any other room
  // participants - so "a picture of us together" keeps the user's face
  // consistent too, in a 1:1 chat as much as a room. Unset when the persona
  // has none, so behavior is unchanged for everyone who hasn't added any.
  const personaReference = activePersona?.appearanceImages && activePersona.appearanceImages.length > 0
    ? { name: activePersona.name, images: activePersona.appearanceImages }
    : undefined;
  const otherParticipantImages = personaReference
    ? [...(roomContext?.otherParticipantImages || []), personaReference]
    : roomContext?.otherParticipantImages;
  const nsfwActive = effectiveContentRating(character) === "nsfw" && (!roomContext || Boolean(roomContext.othersAllowNsfw));
  return {
    history,
    systemInstruction: text,
    postHistoryNote: joinNotes(
      turnText ? `[For this reply, what's true right now:\n${turnText}]` : undefined,
      buildPostHistoryNote(character, scene?.authorNote, activePersona, {
        hardLimits: scene?.hardLimits,
        intensity: scene?.intensity,
        nsfwActive,
        avoidNote: scene?.roleplayStyle?.antiRepetition === false ? undefined : avoidNoteFor(messages, character),
        storyNote: buildStoryReminder(scene?.storyScript, { adult: nsfwActive }),
      })
    ),
    characterImages: images,
    characterName,
    otherParticipantImages,
    protectedCount: countProtectedPrefix(messages),
    appearanceLocks: [...appearanceLocksFor(character ? [character] : []), ...(roomContext?.otherAppearanceLocks || [])],
    hideNames: [...(roomContext?.otherParticipants || []), ...(activePersona?.name?.trim() ? [activePersona.name.trim()] : [])],
  };
};
