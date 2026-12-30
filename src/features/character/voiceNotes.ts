// Staying in character (2026-12-30): short notes on how to play someone,
// such as "Never apologises twice; deflects with a joke instead." They come
// from replies you flag with "This felt off" and from a check every
// DRIFT_INTERVAL messages that compares recent replies with the card. Each
// is approved by you first, and the card you wrote is never rewritten.

export const DRIFT_INTERVAL = 60; // messages between checks
export const MAX_VOICE_NOTES = 8;
const MAX_NOTE = 240;

export const driftCheckDue = (messageCount: number, lastCheckedAt: number | undefined): boolean =>
  messageCount >= DRIFT_INTERVAL && messageCount - (lastCheckedAt ?? 0) >= DRIFT_INTERVAL;

interface Played {
  name: string;
  description?: string;
  prompt?: string;
  mes_example?: string;
  personalityTraits?: string[];
  growth?: string[];
  voiceNotes?: string[];
}

const cardLines = (c: Played): string =>
  [
    `Who ${c.name} is: ${[c.description, c.prompt].filter(Boolean).join(" ").slice(0, 1200)}`,
    c.personalityTraits?.length && `Traits: ${c.personalityTraits.join(", ")}`,
    c.mes_example?.trim() && `How they talk, for example:\n${c.mes_example.trim().slice(0, 600)}`,
    c.growth?.length && `How the story has changed them (these are meant):\n- ${c.growth.join("\n- ")}`,
    c.voiceNotes?.length && `Notes already given (don't repeat them):\n- ${c.voiceNotes.join("\n- ")}`,
  ].filter(Boolean).join("\n\n");

const NOTE_SHAPE = `One or two short sentences, at most 40 words, that hold for any conversation: how they'd talk or act, and what they'd never say or do. For example: "Teases instead of comforting. Never gives speeches about feelings."`;

export const buildFlagNotePrompt = (c: Played, reply: string, complaint: string): string => `A reply written for the roleplay character ${c.name} felt off to the user. Write a note that keeps it from happening again.

${cardLines(c)}

The reply:
${reply.trim().slice(0, 1500)}

What felt off, in the user's words: ${complaint.trim() || "they didn't say; work it out from the card"}

${NOTE_SHAPE}
Write about how to play ${c.name}, not about this one reply. Reply with only the note.`;

export const buildDriftPrompt = (c: Played, userName: string, transcript: string): string => `Compare how ${c.name} has been written lately with who they are, in this roleplay with ${userName}.

${cardLines(c)}

Recent messages:
${transcript}

Has ${c.name}'s own voice or character clearly slipped: become generic, too agreeable, too formal, too wordy, or gone against the card? A mood, a hard moment or growth in the story is not a slip.
If so, reply with only a note that puts it right. ${NOTE_SHAPE}
If they still sound like themselves, reply with only: SAME`;

export const parseVoiceNote = (reply: string, existing: string[] = []): string | undefined => {
  const text = reply
    .trim()
    .replace(/\s*\n+\s*/g, " ")
    .replace(/^(?:the )?note\s*:\s*/i, "")
    .replace(/^["“'*]+|["”'*]+$/g, "")
    .trim();
  if (!text || /^same\b/i.test(text) || text.length > MAX_NOTE) return undefined;
  if (existing.some((n) => n.toLowerCase() === text.toLowerCase())) return undefined;
  return text;
};

export const addVoiceNote = (notes: string[] | undefined, note: string): string[] => {
  const text = note.trim().slice(0, MAX_NOTE);
  return text ? [...(notes || []).filter((n) => n !== text), text].slice(-MAX_VOICE_NOTES) : notes || [];
};

export const buildVoiceNotesSection = (name: string, notes: string[] | undefined): string | undefined =>
  notes?.length ? `Notes on playing ${name}, from the user. Keep to them in every reply, without ever mentioning them:\n- ${notes.join("\n- ")}` : undefined;
