import { outfitPictureFor, withOutfitPicture } from "./outfitPicture";

const aria = { name: "Aria", appearanceImages: ["face", "side"], wardrobe: [{ id: "w", name: "Work", description: "charcoal blazer, white shirt.", picture: "work" }], currentOutfitId: "w" };
const prompt = "Silver hair; outfit: Charcoal blazer,  white shirt, at a desk";

test("the worn outfit's picture goes second, while the prompt still has them in it", () => {
  const picture = outfitPictureFor([aria], "gemini", prompt, aria.appearanceImages, "Aria");
  expect(picture).toBe("work");
  expect(withOutfitPicture(aria.appearanceImages, picture)).toEqual(["face", "work", "side"]);
  expect(outfitPictureFor([aria], "gemini", "in a red gown", aria.appearanceImages)).toBeUndefined();
});

test("not for local workflows, someone else's photos, or an outfit without one", () => {
  expect(outfitPictureFor([aria], "comfyui", prompt, aria.appearanceImages)).toBeUndefined();
  expect(outfitPictureFor([aria], "gemini", prompt, ["other"], "Aria")).toBeUndefined();
  expect(outfitPictureFor([{ ...aria, currentOutfitId: undefined }], "gemini", prompt, aria.appearanceImages)).toBeUndefined();
  expect(withOutfitPicture(["face"], undefined)).toEqual(["face"]);
});
