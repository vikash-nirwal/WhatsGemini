// Pictures on their own (2026-12-16, a slider again 2026-12-17). The
// frequency is the chance that a reply comes with a picture, so 100% gives
// every reply one. On a hit the character sends it and decides what kind
// (a selfie or a photo) and what it shows ([Send picture:]); with the
// narrator on, now and then the narrator shows the moment instead, in a
// picture the character never learns about.

import type { Character, PictureKind, PictureSettings } from "../../types";

export const PICTURES_OFF: PictureSettings = { frequency: 0, theySend: true, narrator: false };

// What the 2026-12-16 choices were as a frequency.
const LEGACY_OFTEN = { off: 0, sometimes: 20, often: 50 } as const;

// The card's settings, or its older ones: the pre-slider choice, or the
// first auto-selfie switch and its frequency.
export const picturesFor = (c: Pick<Character, "pictures" | "autoSelfie"> | undefined): PictureSettings => {
  const p = c?.pictures;
  if (p) return { frequency: typeof p.frequency === "number" ? p.frequency : LEGACY_OFTEN[p.often || "off"], theySend: p.theySend, narrator: p.narrator, ...(p.shots && p.shots > 1 ? { shots: p.shots } : {}) };
  if (c?.autoSelfie?.enabled) return { frequency: c.autoSelfie.frequency ?? 15, theySend: true, narrator: false };
  return PICTURES_OFF;
};

// Of the pictures, the share the narrator shows when both are on.
const NARRATOR_SHARE = 0.25;

// Who shows a picture with this reply, if anyone: one roll at the
// frequency, then the character or the narrator.
export const pictureThisTurn = (settings: PictureSettings, random: () => number = Math.random): "character" | "narrator" | undefined => {
  if (settings.frequency <= 0 || (!settings.theySend && !settings.narrator)) return undefined;
  if (random() * 100 >= settings.frequency) return undefined;
  if (settings.theySend && settings.narrator) return random() < NARRATOR_SHARE ? "narrator" : "character";
  return settings.theySend ? "character" : "narrator";
};

// What the character is told when a picture goes with its reply. It must
// send one, but the kind and what it shows are its call, to fit the moment.
export const PICTURE_SEND_NOTE =
  "You're sending the user a picture with this reply, as people do while texting: pick what fits this moment, showing how you look right now and what you want to express. End your reply with [Send picture: selfie - <what it shows>] for a selfie you take, or [Send picture: photo - <what it shows>] for a photo of you that isn't a selfie (a mirror selfie, one a friend took, on a timer). Say what it shows in a few words: you, what you're doing, where, your expression, and the angle if it isn't from the front (from behind, over the shoulder, in the mirror). Mention it only if you naturally would.";

const SEND_PICTURE = /\[\s*Send picture\s*:\s*(selfie|photo)\s*(?:[-–—:]\s*([^\]]*))?\]/i;

// The [Send picture: ...] tag, wherever it ended up, taken out of the reply.
export const extractSendPicture = (text: string): { text: string; picture?: { kind: Extract<PictureKind, "selfie" | "photo">; what: string } } => {
  const match = text.match(SEND_PICTURE);
  if (!match) return { text };
  const kind = match[1].toLowerCase() as "selfie" | "photo";
  return { text: text.replace(SEND_PICTURE, "").replace(/[ \t]+\n/g, "\n").trim(), picture: { kind, what: (match[2] || "").trim() } };
};
