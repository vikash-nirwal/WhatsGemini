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
