import { lifeScaled } from "../life/lifeDial";
import { Character, Outfit, SharedPlan } from "../../types";
import { daysUntilPlan, openPlans } from "../chat/sharedPlans";
import { clockIn, zoneOf } from "./characterClock";
import { awakeAt } from "./firstTexts";
import type { Weather } from "./realWorld";
import { currentBlock } from "./schedule";

// Changing clothes (2026-12-30): a character with a wardrobe (#50) puts on
// something else every one to three days, by themselves. It's picked here,
// without a model, so it costs nothing and works offline.

const DAY_MS = 24 * 60 * 60 * 1000;
// Nobody changes halfway through a conversation.
export const OUTFIT_QUIET_MS = 3 * 60 * 60 * 1000;

type Dresser = Pick<Character, "wardrobe" | "currentOutfitId" | "keepsOutfit" | "outfitChangedAt" | "outfitForDay" | "schedule" | "home">;

// Clothes for one occasion, by their name: a swimsuit or pyjamas would look
// odd for days on end, so these are only for a plan that calls for them
// (`outfitForPlans`) or for you to put on.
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

const wordsOf = (text: string): string[] => text.toLowerCase().match(/[a-z]{4,}/g) || [];
const TOO_COMMON = new Set(["clothes", "outfit", "dress", "wear", "with", "together", "some", "going", "have"]);

// Plans and the outfits that go with them, when they don't share a word.
const OCCASIONS = [
  /\b(date|dinner|anniversary|restaurant|night out|evening)\b/i,
  /\b(party|birthday|club|clubbing|dancing)\b/i,
  /\b(beach|pool|swim\w*|sea|lake|bikini)\b/i,
  /\b(gym|run|running|workout|yoga|training|sports?\w*|hike|hiking)\b/i,
  /\b(wedding|gala|ball|opera|theat(?:re|er)|formal|ceremony|tuxedo|gown)\b/i,
];

// The outfit for something you two planned for today, if they have one.
export const outfitForPlans = (character: Dresser, plans: SharedPlan[], now: number): Outfit | undefined => {
  const today = openPlans(plans).filter((p) => daysUntilPlan(p, now) === 0).map((p) => p.what);
  return (character.wardrobe || []).find((o) => {
    if (!o.description.trim()) return false;
    const words = wordsOf(o.name).filter((w) => !TOO_COMMON.has(w));
    return today.some((what) => OCCASIONS.some((re) => re.test(what) && re.test(o.name)) || wordsOf(what).some((w) => words.includes(w)));
  });
};

export const dayOf = (character: Dresser, at: number): string => clockIn(at, zoneOf(character)).dayKey;

export const canChangeOutfit = (character: Dresser): boolean => !character.keepsOutfit && Boolean(character.wardrobe?.length) && outfitChoices(character).length > 0;

// Due after the gap; on the day of a plan they have something for; and the
// day after one, to change out of it. An outfit you picked today stays.
export const outfitChangeDue = (character: Dresser, now: number, plans: SharedPlan[] = []): boolean => {
  if (character.outfitChangedAt == null || character.keepsOutfit || !awakeAt(character, now)) return false;
  const today = dayOf(character, now);
  if (character.outfitForDay) return character.outfitForDay !== today;
  const planned = outfitForPlans(character, plans, now);
  if (planned && planned.id !== character.currentOutfitId && dayOf(character, character.outfitChangedAt) !== today) return true;
  return canChangeOutfit(character) && now - character.outfitChangedAt >= lifeScaled(gapFor(character.outfitChangedAt));
};

// What an outfit is good for, from its name and description.
const WARM = /\b(coat|parka|puffer|wool\w*|sweater|jumper|scarf|gloves|thermal|winter\w*|fleece|beanie|knit\w*|turtleneck)\b/i;
const LIGHT = /\b(shorts|sundress|tank top|crop top|sandals|flip.?flops|sleeveless|summer\w*)\b/i;
const RAIN = /\b(rain\w*|waterproof|waxed|umbrella|wellies|trench)\b/i;
const isWet = (code: number) => code >= 51;

export interface OutfitDay {
  weather?: Weather; // where they live (#112)
  season?: string;
  plans?: SharedPlan[];
}

// Something for today's plan; else what goes with what they're doing ("at
// work" and "Work clothes"); else what the weather calls for; else any of
// them. Nothing too warm or too thin for the day is picked if there's a choice.
export const pickOutfit = (character: Dresser, now: number, day: OutfitDay = {}, random: () => number = Math.random): Outfit | undefined => {
  const planned = outfitForPlans(character, day.plans || [], now);
  if (planned) return planned;
  const { weather, season } = day;
  const cold = weather ? weather.temperature <= 10 : season === "winter";
  const hot = weather ? weather.temperature >= 25 : season === "summer";
  const textOf = (o: Outfit | undefined) => (o ? `${o.name} ${o.description}` : "");
  const all = outfitChoices(character);
  const bearable = all.filter((o) => !(cold && LIGHT.test(textOf(o))) && !(hot && WARM.test(textOf(o))));
  const choices = bearable.length > 0 ? bearable : all;
  const doing = wordsOf(currentBlock(character.schedule, now, zoneOf(character))?.activity || "");
  const fitting = choices.filter((o) => o && wordsOf(o.name).some((w) => doing.includes(w)));
  const called = weather && isWet(weather.code) ? RAIN : cold ? WARM : hot ? LIGHT : undefined;
  const suited = called ? choices.filter((o) => called.test(textOf(o))) : [];
  const from = fitting.length > 0 ? fitting : suited.length > 0 ? suited : choices;
  return from[Math.min(from.length - 1, Math.floor(random() * from.length))];
};
