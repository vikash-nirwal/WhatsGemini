import type { PictureKind } from "../../../types";

// How a picture is taken, from the words that asked for it (2026-12-22, the
// user's report: a back mirror selfie kept coming out as a front selfie).
// "Selfie" anywhere used to mean a front selfie at arm's length, and that
// fixed framing went to every step after, beating what the conversation
// said. A mirror selfie is a photo of yourself in a mirror (PictureKind
// "photo"), and the angle the words ask for is kept and handed on.

const MIRROR = /\bmirror\b/i;
const SELFIE = /\bselfies?\b/i;
// Angles worth handing on word for word: the image model draws the front
// of a person unless told otherwise.
const ANGLES: RegExp[] = [
  /\b(?:back|rear)\s+(?:mirror\s+)?(?:selfie|shot|view|pic(?:ture)?|photo)\b/i,
  /\bfrom\s+(?:behind|the\s+back|the\s+side|above|below)\b/i,
  /\b(?:back|bum|butt|ass)\s+to\s+the\s+(?:camera|mirror)\b/i,
  /\bover\s+(?:her|his|their|my|the)\s+shoulder\b/i,
  /\b(?:facing|turned)\s+away\b/i,
  /\bshowing\s+(?:off\s+)?(?:her|his|their|my)\s+back\b/i,
  /\b(?:side|profile)\s+(?:view|shot)\b/i,
  /\b(?:full[- ]body|head[- ]to[- ]toe)\b/i,
  /\b(?:low|high)[- ]angle\b/i,
];

export interface AskedFraming {
  // The kind the words ask for, if they say: a mirror selfie is a photo.
  kind?: Extract<PictureKind, "selfie" | "photo">;
  // The angle phrases found, as written ("back mirror selfie", "from behind").
  angles: string[];
}

export const framingFromWords = (text: string | undefined): AskedFraming => {
  const words = text || "";
  const angles = ANGLES.map((re) => words.match(re)?.[0].trim()).filter((a): a is string => Boolean(a));
  if (MIRROR.test(words)) angles.unshift("in a mirror");
  const kind = MIRROR.test(words) ? "photo" : SELFIE.test(words) ? "selfie" : undefined;
  return { kind, angles: Array.from(new Set(angles.map((a) => a.toLowerCase()))) };
};

// Every framing rule ends with this: what the conversation asks for wins.
export const FOLLOW_ASKED_FRAMING =
  "If the conversation asks for a particular way the picture is taken or seen (a mirror selfie, from behind or with the back to the camera, over the shoulder, from above or below, full body), that wins over the framing above: show exactly that, and say it plainly in the picture (a mirror selfie shows the phone in the reflection; from behind shows the back, the face turned away or seen over the shoulder).";

// The angle the words asked for, said outright for the next step, which
// may only see a summary of the moment.
export const askedFramingLine = (framing: AskedFraming): string =>
  framing.angles.length ? `The picture asked for is taken like this: ${framing.angles.join(", ")}. Keep that framing exactly.` : "";

// The angles a final prompt must keep, as tags for tag-based models (SD,
// Pony, Illustrious) and as a sentence for the rest (2026-12-22: in 18+
// pictures the explicit tags crowded the framing out, or the rewording for
// the 18+ model dropped it, and tag models draw the front of a person by
// default). `asked` finds it in the words; `kept` finds it in a prompt.
interface FramingNeed {
  asked: RegExp;
  kept: RegExp;
  tags: string;
  prose: string;
}
const NEEDS: FramingNeed[] = [
  { asked: /\bmirror\b/i, kept: /\bmirror\b/i, tags: "mirror selfie, holding phone, reflection", prose: "A mirror selfie, the phone held up in the reflection." },
  {
    asked: /\b(?:back|rear)\s+(?:mirror\s+)?(?:selfie|shot|view|pic(?:ture)?|photo)\b|\bfrom\s+(?:behind|the\s+back)\b|\b(?:back|bum|butt|ass)\s+to\s+the\s+(?:camera|mirror)\b|\b(?:facing|turned)\s+away\b|\bshowing\s+(?:off\s+)?(?:her|his|their|my)\s+back\b/i,
    kept: /\bfrom\s+behind\b|\bback\s+view\b|\bfrom\s+the\s+back\b|\b(?:back|bum|butt|ass)\s+to\s+the\b|\bfacing\s+away\b/i,
    tags: "from behind, back view",
    prose: "Seen from behind, the back to the camera.",
  },
  { asked: /\bover\s+(?:her|his|their|my|the)\s+shoulder\b|\blooking\s+back\b/i, kept: /\bover\s+(?:her|his|their|the)\s+shoulder\b|\blooking\s+back\b/i, tags: "looking back, looking over shoulder", prose: "Looking back over the shoulder." },
  { asked: /\b(?:side|profile)\s+(?:view|shot)\b|\bfrom\s+the\s+side\b/i, kept: /\bfrom\s+(?:the\s+)?side\b|\b(?:side|profile)\s+view\b|\bin\s+profile\b/i, tags: "from side", prose: "Seen from the side." },
  { asked: /\bfrom\s+above\b|\bhigh[- ]angle\b/i, kept: /\bfrom\s+above\b|\bhigh[- ]angle\b/i, tags: "from above", prose: "Seen from above." },
  { asked: /\bfrom\s+below\b|\blow[- ]angle\b/i, kept: /\bfrom\s+below\b|\blow[- ]angle\b/i, tags: "from below", prose: "Seen from below." },
  { asked: /\b(?:full[- ]body|head[- ]to[- ]toe)\b/i, kept: /\bfull[- ]body\b|\bhead[- ]to[- ]toe\b/i, tags: "full body", prose: "Full body, head to toe." },
];

// Tags that lead a prompt and should stay first (quality, rating, nsfw).
const LEADING_TAG = /^(?:score_\w+|rating_\w+|source_\w+|masterpiece|best quality|high quality|highres|absurdres|very aesthetic|nsfw|explicit|\(.*\)|[\w ]*quality[\w ]*)$/i;

const withNeeds = (prompt: string, needs: FramingNeed[], tags: boolean): string => {
  if (!tags) return `${needs.map((n) => n.prose).join(" ")} ${prompt.trim()}`;
  const parts = prompt.split(",").map((p) => p.trim()).filter(Boolean);
  let lead = 0;
  while (lead < parts.length && LEADING_TAG.test(parts[lead])) lead++;
  return [...parts.slice(0, lead), ...needs.map((n) => n.tags), ...parts.slice(lead)].join(", ");
};

// The framing the words asked for, put into the prompt when it's missing:
// right after the leading quality and rating tags for tag models, where the
// model weighs it, or as a first sentence otherwise.
export const keepAskedFraming = (prompt: string, words: string | undefined, tags: boolean): string => {
  const missing = NEEDS.filter((n) => n.asked.test(words || "") && !n.kept.test(prompt));
  return missing.length && prompt.trim() ? withNeeds(prompt, missing, tags) : prompt;
};

// Words that ask for a mix, so no one angle goes on every picture.
const ASKS_FOR_MIX = /\b(?:different|various|several|multiple|all|other)\s+(?:\w+\s+)?(?:angles?|poses?|views?|sides?|positions?)\b|\bone\b[^.!?]*\b(?:another|other|one)\b|\bfront\s+and\s+back\b/i;

// The same for one of several pictures (2026-12-23). An angle you asked for
// goes on every one of them. When you asked for a mix, or only the reply's
// description of the set mentions the angle, one picture having it is enough
// (the first, if none does): on all of them it would make them alike.
export const keepAskedFramingInSet = (prompt: string, all: string[], asked: string, words: string, tags: boolean): string => {
  const own = ASKS_FOR_MIX.test(asked) ? prompt : keepAskedFraming(prompt, asked, tags);
  if (prompt !== all[0]) return own;
  const missingInAll = NEEDS.filter((n) => n.asked.test(words) && !n.kept.test(own) && !all.some((p) => n.kept.test(p)));
  return missingInAll.length ? withNeeds(own, missingInAll, tags) : own;
};
