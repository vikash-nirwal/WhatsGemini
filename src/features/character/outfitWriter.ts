import { CharacterSchedule, Outfit } from "../../types";
import { cleanVisualTags } from "../ai/utils/appearanceLock";
import { extractJsonObject } from "./characterDraft";
import { escapeBareControlCharsInStrings, stripTrailingCommas } from "./importCustomize";

// Writing outfits with AI (2026-12-30, the user's ask). An outfit's
// description is copied word for word into every picture, so whatever it
// leaves open ("a nice dress") the image model fills in differently each
// time. These prompts ask for every garment pinned down: colour, material,
// cut and where it sits, with nothing left to choose.

export interface OutfitWriterContext {
  name: string;
  about?: string; // the one-line description
  personality?: string; // the character prompt
  look?: string; // the locked look, or the appearance text
  schedule?: CharacterSchedule;
  // Adults-only characters may be given revealing clothes when asked for.
  adult: boolean;
}

export const OUTFITS_PER_ASK = 3;

export class OutfitWriteError extends Error {}

const DETAIL_RULES = `- Describe only clothes, shoes and accessories: never the face, hair, body, pose, mood, setting or lighting.
- Cover every visible piece from top to bottom, shoes and accessories included. For each give one exact colour ("deep burgundy", not "red"), the material, the cut and fit, and what sets it apart: neckline, sleeve length, hem length, buttons, pattern, how it's worn (tucked in, sleeves rolled).
- Leave nothing open: no "or", no "maybe", no "various", and no vague words such as nice, stylish or matching.
- Only what an image can show. No brand names, no readable text or logos.
- One comma-separated line of 25 to 50 words, such as "fitted charcoal wool blazer with one black button, white cotton shirt with a pointed collar, top button open, high-waisted black tailored trousers, black leather ankle boots with a low heel, thin silver chain necklace".`;

const ratingRule = (adult: boolean) =>
  adult
    ? "- This is an adults-only character: revealing clothes are fine where the outfit calls for them."
    : "- Keep the clothes everyday and non-sexual.";

const aboutLines = ({ name, about, personality, look, schedule }: OutfitWriterContext): string =>
  [
    `Character: ${name.trim() || "unnamed"}`,
    about?.trim() && `About them: ${about.trim().slice(0, 300)}`,
    personality?.trim() && `Personality and background: ${personality.trim().slice(0, 900)}`,
    look?.trim() && `How they look: ${look.trim().slice(0, 500)}`,
    schedule?.blocks?.length && `Their day: ${Array.from(new Set(schedule.blocks.filter((b) => b.status !== "asleep").map((b) => b.activity))).join("; ").slice(0, 300)}`,
  ].filter(Boolean).join("\n");

const described = (outfits: Outfit[]) => outfits.filter((o) => o.name.trim() || o.description.trim());

export const buildOutfitsPrompt = (context: OutfitWriterContext, existing: Outfit[], idea?: string): string => {
  const have = described(existing).map((o) => `- ${o.name.trim() || "Unnamed"}${o.description.trim() ? `: ${o.description.trim().slice(0, 200)}` : ""}`).join("\n");
  return `Put together ${OUTFITS_PER_ASK} outfits for this character's wardrobe. Each is used in many pictures and has to come out the same every time.

${aboutLines(context)}
${have ? `\nOutfits they already have (make different ones):\n${have}\n` : ""}${idea?.trim() ? `\nWhat the user wants: ${idea.trim()}\n` : "\nMake them fit who they are, the time and world they live in, and what their days look like, each for a different part of their life.\n"}
Rules for each description:
${DETAIL_RULES}
${ratingRule(context.adult)}

Respond with ONLY a single valid JSON object in exactly this shape, with no markdown code fences and no commentary:
{"outfits": [{"name": "2 to 3 words for when it's worn, like Work clothes", "description": "the comma-separated line"}]}`;
};

export const buildOutfitDetailPrompt = (context: OutfitWriterContext, outfit: Pick<Outfit, "name" | "description">): string =>
  `Write this outfit out in full, so an image generator draws the same clothes in every picture.

${aboutLines(context)}

The outfit: ${outfit.name.trim() || "unnamed"}
What's written so far: ${outfit.description.trim() || "nothing yet, only the name"}

- Keep everything already written: its garments, colours and details stay as they are. Fill in only what it leaves open, choosing what suits the character.
${DETAIL_RULES}
${ratingRule(context.adult)}
- Output only the line: no name, no label, no explanation.`;

export const cleanOutfitDescription = (reply: string): string =>
  cleanVisualTags(reply.trim().replace(/^```\w*\s*|\s*```$/g, "").replace(/^(the )?(outfit|description)\s*:\s*/i, "")).replace(/[.;,\s]+$/, "");

export const parseOutfitsReply = (reply: string): Pick<Outfit, "name" | "description">[] => {
  const unreadable = () => new OutfitWriteError("The AI's reply wasn't outfits it could read. Try again.");
  // Some models answer with the bare list; wrapped, it reads the same way.
  const body = reply.trim().replace(/^```\w*\s*|\s*```$/g, "");
  const json = body.startsWith("[") ? `{"outfits": ${body}}` : extractJsonObject(reply);
  if (!json) throw unreadable();
  let parsed: any;
  try {
    parsed = JSON.parse(stripTrailingCommas(escapeBareControlCharsInStrings(json)));
  } catch {
    throw unreadable();
  }
  const list: unknown[] = Array.isArray(parsed?.outfits) ? parsed.outfits : [];
  const outfits = list
    .map((o: any) => ({
      name: typeof o?.name === "string" ? o.name.trim().slice(0, 40) : "",
      description: typeof o?.description === "string" ? cleanOutfitDescription(o.description) : "",
    }))
    .filter((o) => o.description)
    .slice(0, OUTFITS_PER_ASK);
  if (outfits.length === 0) throw unreadable();
  return outfits;
};
