import { lifeScaled } from "../life/lifeDial";
import { Character, Outfit } from "../../types";
import { zoneOf } from "./characterClock";
import { awakeAt } from "./firstTexts";
import { currentBlock } from "./schedule";

// Changing clothes (2026-12-30): a character with a wardrobe (#50) puts on
// something else every one to three days, by themselves. It's picked here,
// without a model, so it costs nothing and works offline.

const DAY_MS = 24 * 60 * 60 * 1000;
// Nobody changes halfway through a conversation.
export const OUTFIT_QUIET_MS = 3 * 60 * 60 * 1000;

type Dresser = Pick<Character, "wardrobe" | "currentOutfitId" | "keepsOutfit" | "outfitChangedAt" | "schedule" | "home">;

// Clothes for one occasion, by their name: a swimsuit or pyjamas would look
// odd for days on end, so only you put these on.
const OCCASION = /\b(swim\w*|bikini|beach\w*|pool|gym|sports?\w*|workout|running|yoga|sleep\w*|night(?:wear|gown|ie|dress|shirt)?|pyjamas?|pajamas?|pjs|bed(?:time|room)|lingerie|underwear|nude|naked|bath\w*|towel|costume|cosplay|halloween|christmas|wedding|bridal|funeral|prom|party|formal|gala|ball ?gown|tuxedo|evening)\b/i;

const wearable = (character: Dresser): Outfit[] => (character.wardrobe || []).filter((o) => o.description.trim() && !OCCASION.test(o.name));

// What they could change into now; undefined is their usual look.
export const outfitChoices = (character: Dresser): (Outfit | undefined)[] => {
  const all = [undefined, ...wearable(character)];
  return all.filter((o) => o?.id !== character.currentOutfitId);
};

// One to three days, worked out from the last change so that it stays the
// same from one check to the next.
const gapFor = (changedAt: number) => DAY_MS * (1 + (Math.floor(changedAt / 1000) % 3));

export const canChangeOutfit = (character: Dresser): boolean => !character.keepsOutfit && Boolean(character.wardrobe?.length) && outfitChoices(character).length > 0;

export const outfitChangeDue = (character: Dresser, now: number): boolean =>
  canChangeOutfit(character) && character.outfitChangedAt != null && now - character.outfitChangedAt >= lifeScaled(gapFor(character.outfitChangedAt)) && awakeAt(character, now);

const wordsOf = (text: string): string[] => text.toLowerCase().match(/[a-z]{4,}/g) || [];

// Something that goes with what they're doing ("at work" and "Work clothes")
// if they have it, otherwise any of them.
export const pickOutfit = (character: Dresser, now: number, random: () => number = Math.random): Outfit | undefined => {
  const choices = outfitChoices(character);
  const doing = wordsOf(currentBlock(character.schedule, now, zoneOf(character))?.activity || "");
  const fitting = choices.filter((o) => o && wordsOf(o.name).some((w) => doing.includes(w)));
  const from = fitting.length > 0 ? fitting : choices;
  return from[Math.min(from.length - 1, Math.floor(random() * from.length))];
};
