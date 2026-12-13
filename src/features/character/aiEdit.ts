import { Character } from "../../types";
import { extractJsonObject } from "./characterDraft";
import { escapeBareControlCharsInStrings, stripTrailingCommas } from "./importCustomize";

// Changing a character with AI (2026-12-13, the user's ask): you say what to
// change ("make her more sarcastic", "she's a nurse now, not a student") and
// the background model rewrites only the parts of their card it touches -
// who they are and how they behave, never their look, pictures, voice or
// model. Each changed field comes back for review, to keep, edit or drop,
// before anything is saved. The world wizard's "Change with AI" (#237,
// fitToWorld.ts) does the same for a cast still being made.

export const EDIT_FIELDS = ["name", "description", "prompt", "personalityTraits", "relationship", "about", "scenario", "first_mes", "mes_example"] as const;
export type EditField = (typeof EDIT_FIELDS)[number];

// The card as text, one string per field; traits are a comma-separated list,
// so a review can edit them like any other field.
export type EditCard = Record<EditField, string>;

export const EDIT_LABELS: Record<EditField, string> = {
  name: "Name",
  description: "In a line",
  prompt: "Who they are and how they talk",
  personalityTraits: "Personality traits",
  relationship: "Relationship to you",
  about: "About line",
  scenario: "Scenario",
  first_mes: "Opening message",
  mes_example: "Example dialogue",
};

// The JSON key the model is asked for, per field. Plain words for the ones
// whose field names mean nothing to a model.
const KEYS: Record<EditField, string> = {
  name: "name",
  description: "description",
  prompt: "prompt",
  personalityTraits: "personalityTraits",
  relationship: "relationship",
  about: "about",
  scenario: "scenario",
  first_mes: "firstMessage",
  mes_example: "exampleDialogue",
};

const WHAT: Record<EditField, string> = {
  name: "their name",
  description: "one sentence summing them up",
  prompt: "their personality, background and behaviour, in the second person (\"You are...\")",
  personalityTraits: "a JSON array of short trait words",
  relationship: "who they are to the user, in a few words",
  about: "the short About line on their profile, in their own voice",
  scenario: "the scene the roleplay opens in",
  first_mes: "their in-character opening message",
  mes_example: "example exchanges showing how they talk",
};

export const editCardOf = (c: Partial<Pick<Character, Exclude<EditField, "personalityTraits">>> & { personalityTraits?: string[] }): EditCard =>
  Object.fromEntries(EDIT_FIELDS.map((f) => [f, f === "personalityTraits" ? (c.personalityTraits || []).join(", ") : ((c[f] as string | undefined) || "").trim()])) as EditCard;

export const buildCharacterEditPrompt = ({ card, instruction, userName }: { card: EditCard; instruction: string; userName?: string }) => {
  const filled = EDIT_FIELDS.filter((f) => card[f].trim());
  return [
    `Change this roleplay character as asked: "${instruction.trim()}"`,
    "",
    "Rewrite only the fields the request touches, and in those only what it needs. Everything else stays as it is, word for word: their established voice, how they talk, their quirks, history, names, places and every detail the request doesn't change. When a change reaches other fields (a new job shows in their scenario and opening message too), change those as well, so the card agrees with itself. Keep each field about as long as it is now, in the same style and person.",
    userName?.trim() ? `The user is ${userName.trim()}.` : "",
    "",
    "Their card now:",
    ...filled.map((f) => `${EDIT_LABELS[f]} (${KEYS[f]}): ${card[f]}`),
    "",
    `Respond with ONLY a single valid JSON object, no fences, no commentary, holding only the fields you changed, with their whole new text. Leave out every field you didn't change. The keys you can use:\n${EDIT_FIELDS.map((f) => `- "${KEYS[f]}": ${WHAT[f]}`).join("\n")}\nIf nothing needs to change, respond with {}.`,
  ].filter((line, i, all) => line !== "" || all[i - 1] !== "").join("\n");
};

export class CharacterEditError extends Error {}

export interface EditChange {
  field: EditField;
  before: string;
  after: string;
}

const valueOf = (field: EditField, raw: unknown): string | undefined => {
  if (field === "personalityTraits") {
    const list = Array.isArray(raw) ? raw : typeof raw === "string" ? raw.split(",") : null;
    if (!list) return undefined;
    return list.filter((t): t is string => typeof t === "string").map((t) => t.trim()).filter(Boolean).join(", ");
  }
  return typeof raw === "string" ? raw.trim() : undefined;
};

const sameTraits = (a: string, b: string) => {
  const norm = (s: string) => s.split(",").map((t) => t.trim().toLowerCase()).filter(Boolean).sort().join(",");
  return norm(a) === norm(b);
};

// The fields that came back different, before and after, in the card's
// order. Defensive like the draft parser: fences, chatter, trailing commas,
// raw newlines, a wrapping {"changes": {...}}, field names instead of the
// asked-for keys. A name never goes blank.
export const parseCharacterEdit = (reply: string, before: EditCard): EditChange[] => {
  const json = extractJsonObject(reply.trim());
  if (!json) throw new CharacterEditError("The AI's reply wasn't a change it could read. Try again.");
  let parsed: unknown;
  try {
    parsed = JSON.parse(stripTrailingCommas(escapeBareControlCharsInStrings(json)));
  } catch {
    throw new CharacterEditError("The AI's reply wasn't a change it could read. Try again.");
  }
  if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new CharacterEditError("The AI's reply wasn't a change it could read. Try again.");
  let obj = parsed as Record<string, unknown>;
  if (obj.changes && typeof obj.changes === "object" && !Array.isArray(obj.changes)) obj = obj.changes as Record<string, unknown>;
  return EDIT_FIELDS.flatMap((f) => {
    const raw = KEYS[f] in obj ? obj[KEYS[f]] : obj[f];
    const after = valueOf(f, raw);
    if (after === undefined) return [];
    if (f === "name" && !after) return [];
    const was = before[f];
    if (f === "personalityTraits" ? sameTraits(after, was) : after === was.trim()) return [];
    return [{ field: f, before: was, after }];
  });
};

// The changes you kept, as a patch for the character. Traits go back to a
// list, without repeats; an emptied text field is cleared.
export const editPatch = (changes: Pick<EditChange, "field" | "after">[]): Partial<Character> => {
  const patch: Partial<Character> = {};
  for (const { field, after } of changes) {
    const text = after.trim();
    if (field === "personalityTraits") {
      const seen = new Set<string>();
      patch.personalityTraits = text.split(",").map((t) => t.trim()).filter((t) => t && !seen.has(t.toLowerCase()) && seen.add(t.toLowerCase()));
    } else if (field === "name") {
      if (text) patch.name = text;
    } else if (field === "description" || field === "prompt") {
      patch[field] = text;
    } else {
      patch[field] = text || undefined;
    }
  }
  return patch;
};

// What to put back if you undo a saved change: each changed field as it was.
export const undoPatch = (character: Character, patch: Partial<Character>): Partial<Character> =>
  Object.fromEntries(Object.keys(patch).map((k) => [k, character[k as keyof Character]])) as Partial<Character>;
