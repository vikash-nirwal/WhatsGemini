import { ToldLie } from "../../types";

// Lies (#100): with the switch on, the character may tell a small lie when
// they really would, and close that reply with [Lie: the truth]. The truth is
// kept on the chat but hidden from you unless you ask the Story tab for it.
// Lies still standing go back into the prompt, so they stay consistent; if
// you catch them out, the reply that admits it adds [Lie caught: n].

const KEEP = 20;
const IN_PROMPT = 6;

export const newLieId = () => `lie-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;

// A group's lies (#279) are each member's own: `byId` picks the teller's.
export const standingLies = (lies: ToldLie[] | undefined, byId?: number): ToldLie[] =>
  (lies || []).filter((l) => !l.caught && (byId == null || l.byId === byId)).slice(-IN_PROMPT);

// What they said, short enough for the prompt and the Story tab.
export const lieExcerpt = (text: string): string => {
  const flat = text.replace(/\s+/g, " ").trim();
  return flat.length > 140 ? `${flat.slice(0, 137).trimEnd()}...` : flat;
};

export const addLie = (lies: ToldLie[] | undefined, said: string, truth: string, now: number, byId?: number): ToldLie[] =>
  [...(lies || []), { id: newLieId(), said: lieExcerpt(said), truth: truth.trim(), at: now, ...(byId != null ? { byId } : {}) }].slice(-KEEP);

// Marks the n-th standing lie (1-based, as the prompt numbered them) caught.
export const catchLie = (lies: ToldLie[] | undefined, n: number, now: number, byId?: number): ToldLie[] | undefined => {
  const target = standingLies(lies, byId)[n - 1];
  if (!target) return undefined;
  return (lies || []).map((l) => (l.id === target.id ? { ...l, caught: now } : l));
};

export const buildLiesSection = (name: string, userName: string, lies: ToldLie[] | undefined, byId?: number): string => {
  const lines = [
    `${name} can lie. When ${name} really would - to save face, hide a surprise, spare ${userName}'s feelings or protect a secret - tell a small, believable lie, rarely, and never about anything that matters to ${userName}'s safety. In that reply, add [Lie: the truth, in a few words] on its own line at the very end. Never hint in the reply itself that it's a lie.`,
  ];
  const standing = standingLies(lies, byId);
  if (standing.length > 0) {
    lines.push(`Lies you've told ${userName} that still stand - stay consistent with them:`);
    standing.forEach((l, i) => lines.push(`${i + 1}. You said: "${l.said}" (the truth: ${l.truth})`));
    lines.push(`If ${userName} catches you out - points out a contradiction or finds out - admit it or double down, as ${name} would. In the reply where the truth comes out, add [Lie caught: n] (that lie's number) on its own line at the very end.`);
  }
  return lines.join("\n");
};

// In a group (#279): the speaker's own lies, told in front of the others,
// who could catch them; and the others' lies the speaker heard, without the
// truth - someone who knows the liar may sense one doesn't add up.
export const buildGroupLiesSection = (
  speaker: { id: number; name: string },
  userName: string,
  members: { id: number; name: string; knows: boolean }[],
  lies: ToldLie[] | undefined
): string => {
  const others = members.filter((m) => m.id !== speaker.id);
  const lines = [buildLiesSection(speaker.name, userName, lies, speaker.id)];
  lines.push(`This is a group: ${others.map((m) => m.name).join(" and ")} hear every lie too and may know better, so a lie here is riskier; if one of them calls it out, that counts as being caught out.`);
  const heard = others
    .filter((m) => m.knows)
    .flatMap((m) => standingLies(lies, m.id).map((l) => `- ${m.name} said: "${l.said}"`));
  if (heard.length > 0) {
    lines.push(`Things said here by people you know, which may not be quite true - you don't know for sure. If something doesn't add up from what ${speaker.name} knows of them, ${speaker.name} may raise an eyebrow, tease or call it out, as they would; or let it go:`);
    lines.push(...heard);
  }
  return lines.join("\n");
};
