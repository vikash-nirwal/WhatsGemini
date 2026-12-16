// Pictures on their own (2026-12-16). Auto-selfies rolled a dice before the
// reply and then made the character send a selfie, so pictures came at odd
// moments, always as selfies, and read as forced. Now the dice only decides
// whether the character is reminded that it may send a picture this turn;
// the character decides whether one fits, and which kind ([Send picture:]).
// Separately, the narrator now and then shows the moment, as a picture the
// character never learns about.

import type { Character, Message, PictureKind, PictureSettings } from "../../types";
import { AI } from "../../utils/constants";

export const PICTURES_OFF: PictureSettings = { often: "off", theySend: true, narrator: false };

// The card's settings, or its old auto-selfie ones: on at 40% or more was
// "often", any lower frequency "sometimes".
export const picturesFor = (c: Pick<Character, "pictures" | "autoSelfie"> | undefined): PictureSettings => {
  if (c?.pictures) return c.pictures;
  if (c?.autoSelfie?.enabled) return { often: (c.autoSelfie.frequency ?? 0) >= 40 ? "often" : "sometimes", theySend: true, narrator: false };
  return PICTURES_OFF;
};

// How many of the character's replies must come between pictures, and the
// chance of the offer (or a narrator picture) once that many have.
const OFFER = { sometimes: { gap: 6, chance: 0.35 }, often: { gap: 3, chance: 0.7 } };
const NARRATOR = { sometimes: { gap: 8, chance: 0.15 }, often: { gap: 4, chance: 0.3 } };

const hasPicture = (m: Message) => Boolean(m.images?.length || m.isImageRequest || m.narratorPicture);

// The character's replies since the last picture in the chat, of any kind.
export const repliesSincePicture = (messages: Message[], speakerId?: number): number => {
  let count = 0;
  for (let i = messages.length - 1; i >= 0; i--) {
    const m = messages[i];
    if (hasPicture(m)) return count;
    if (m.role === AI && !m.isSystem && (speakerId == null || m.speakerId == null || m.speakerId === speakerId)) count++;
  }
  return Number.POSITIVE_INFINITY;
};

const roll = (settings: PictureSettings, table: typeof OFFER, messages: Message[], speakerId: number | undefined, random: () => number): boolean => {
  if (settings.often === "off") return false;
  const { gap, chance } = table[settings.often];
  return repliesSincePicture(messages, speakerId) >= gap && random() < chance;
};

// Whether the character is told this turn that it may send a picture.
export const offerPictureThisTurn = (settings: PictureSettings, messages: Message[], speakerId?: number, random: () => number = Math.random): boolean =>
  settings.theySend && roll(settings, OFFER, messages, speakerId, random);

// Whether the narrator shows the moment after this reply.
export const narratorPictureThisTurn = (settings: PictureSettings, messages: Message[], speakerId?: number, random: () => number = Math.random): boolean =>
  settings.narrator && roll(settings, NARRATOR, messages, speakerId, random);

// What the character is told when it may send a picture. Most replies
// shouldn't have one; the kind and what it shows are the character's call.
export const PICTURE_OFFER_NOTE =
  "(INTERNAL DIRECTIVE) You can send the user a picture with this reply if, and only if, it truly fits this moment: something you'd really share right now, showing how you look and what you want to express. Most replies have none; don't send one just because you can, and never because you were told you could. To send one, end your reply with [Send picture: selfie - <what it shows>] for a selfie you take, or [Send picture: photo - <what it shows>] for a photo of you that isn't a selfie (a mirror shot, one a friend took, on a timer). Say what it shows in a few words: you, what you're doing, where, your expression.";

const SEND_PICTURE = /\[\s*Send picture\s*:\s*(selfie|photo)\s*(?:[-–—:]\s*([^\]]*))?\]/i;

// The [Send picture: ...] tag, wherever it ended up, taken out of the reply.
export const extractSendPicture = (text: string): { text: string; picture?: { kind: Extract<PictureKind, "selfie" | "photo">; what: string } } => {
  const match = text.match(SEND_PICTURE);
  if (!match) return { text };
  const kind = match[1].toLowerCase() as "selfie" | "photo";
  return { text: text.replace(SEND_PICTURE, "").replace(/[ \t]+\n/g, "\n").trim(), picture: { kind, what: (match[2] || "").trim() } };
};
