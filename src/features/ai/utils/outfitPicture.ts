import { Character } from "../../../types";
import { currentOutfit } from "./appearanceLock";
import { LOCAL_IMAGE_PROVIDERS } from "./pictureSeries";

// An outfit's own picture as a reference (2026-12-30): words leave room for
// the clothes to drift, a picture of them doesn't. It goes second, after the
// main photo, so a service that takes a single reference still gets the face.
// Not on ComfyUI or SD WebUI: their workflows read every reference as a face.

type Wearer = Pick<Character, "name" | "appearanceImages" | "wardrobe" | "currentOutfitId">;

const normalize = (s: string) => s.toLowerCase().replace(/\s+/g, " ").trim();

// The person a set of reference photos belongs to: by their main photo,
// since two worlds can have people of the same name.
const wearerOf = (characters: Wearer[], images: string[], name: string | undefined) =>
  characters.find((c) => images[0] && c.appearanceImages?.[0] === images[0] && (!name || c.name.trim() === name.trim()));

// Only when the prompt still has them in that outfit: a scene that dressed
// them otherwise must not be pulled back by the picture.
export const outfitPictureFor = (characters: Wearer[], providerId: string, prompt: string, images: string[] | undefined, name?: string): string | undefined => {
  if (!images?.length || LOCAL_IMAGE_PROVIDERS.includes(providerId)) return undefined;
  const wearer = wearerOf(characters, images, name);
  const worn = wearer && currentOutfit(wearer);
  if (!worn?.picture || images.includes(worn.picture)) return undefined;
  return normalize(prompt).includes(normalize(worn.description).replace(/[.;,\s]+$/, "")) ? worn.picture : undefined;
};

export const withOutfitPicture = (images: string[], picture: string | undefined): string[] =>
  picture ? [images[0], picture, ...images.slice(1)] : images;

export const OUTFIT_PICTURE_NOTE = "If a second reference image is given, it shows the exact outfit: copy the clothes from it, and the face from the first.";
