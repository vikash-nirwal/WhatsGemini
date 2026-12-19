import { BUILT_IN_TEMPLATES } from "./templates";
import type { ComfyWorkflow } from "./workflow";
import { addFacePhotos, startFromImage, upscaleModelOf, upscaleWorkflow, withoutUpscale } from "./workflowEdits";

const copyOf = (id: string): ComfyWorkflow => JSON.parse(JSON.stringify(BUILT_IN_TEMPLATES.find((t) => t.id === id)!.workflow));

// Like the user's "Face swap v5" (2026-12-19): Z-Image draws, the face swap
// puts the face in, then a 4x upscale, back to 2x, with a plain 2x face
// laid over it through the swap's face mask.
const faceSwapV5 = (): ComfyWorkflow => ({
  "1": { class_type: "UNETLoader", inputs: { unet_name: "z_image_turbo_bf16.safetensors", weight_dtype: "default" } },
  "5": { class_type: "VAELoader", inputs: { vae_name: "ae.safetensors" } },
  "8": { class_type: "EmptySD3LatentImage", inputs: { width: 832, height: 1216, batch_size: 1 } },
  "9": { class_type: "KSampler", inputs: { seed: 5, steps: 8, cfg: 1, denoise: 1, model: ["1", 0], latent_image: ["8", 0] } },
  "10": { class_type: "VAEDecode", inputs: { samples: ["9", 0], vae: ["5", 0] } },
  "11": { class_type: "LoadImage", inputs: { image: "ref.png" } },
  "12": { class_type: "WhatsGeminiFaceSwap", inputs: { image: ["10", 0], "faces.face0": ["11", 0], target: "largest face" } },
  "44": { class_type: "UpscaleModelLoader", inputs: { model_name: "RealESRGAN_x4plus.pth" } },
  "45": { class_type: "ImageUpscaleWithModel", inputs: { upscale_model: ["44", 0], image: ["12", 0] } },
  "46": { class_type: "ImageScaleBy", inputs: { image: ["45", 0], upscale_method: "lanczos", scale_by: 0.5 } },
  "47": { class_type: "ImageScaleBy", inputs: { image: ["12", 0], upscale_method: "lanczos", scale_by: 2 } },
  "48": { class_type: "ImageCompositeMasked", inputs: { destination: ["46", 0], source: ["47", 0], mask: ["12", 1], x: 0, y: 0, resize_source: false } },
  "13": { class_type: "SaveImage", inputs: { images: ["48", 0], filename_prefix: "WhatsGemini" } },
});

describe("startFromImage", () => {
  it("starts the KSampler from the picture, at the latent's size, redrawing only part of it", () => {
    const w = faceSwapV5();
    expect(startFromImage(w, "previous.png", 0.65)).toBe(true);
    expect(w.kindred_start_image.inputs.image).toBe("previous.png");
    expect(w.kindred_start_scale.inputs).toMatchObject({ width: 832, height: 1216, image: ["kindred_start_image", 0] });
    expect(w.kindred_start_latent.inputs).toEqual({ pixels: ["kindred_start_scale", 0], vae: ["5", 0] });
    expect(w["9"].inputs.latent_image).toEqual(["kindred_start_latent", 0]);
    expect(w["9"].inputs.denoise).toBe(0.65);
  });

  it("works on the bundled Z-Image template and leaves Klein, which has no denoise, alone", () => {
    const z = copyOf("z-image-turbo-txt2img");
    expect(startFromImage(z, "p.png", 0.6)).toBe(true);
    expect(z["9"].inputs.denoise).toBe(0.6);
    const klein = copyOf("flux2-klein-4b-reference");
    const before = JSON.stringify(klein);
    expect(startFromImage(klein, "p.png", 0.6)).toBe(false);
    expect(JSON.stringify(klein)).toBe(before);
  });
});

describe("withoutUpscale", () => {
  it("saves the face-swapped picture from before the upscale, and says there was one", () => {
    const w = faceSwapV5();
    expect(withoutUpscale(w)).toBe(true);
    expect(w["13"].inputs.images).toEqual(["12", 0]);
    expect(upscaleModelOf(w)).toBe("RealESRGAN_x4plus.pth");
  });

  it("changes nothing in a workflow without an upscale", () => {
    const z = copyOf("z-image-turbo-txt2img");
    expect(withoutUpscale(z)).toBe(false);
    expect(z["11"].inputs.images).toEqual(["10", 0]);
  });
});

describe("addFacePhotos", () => {
  it("gives the face swap node one more input per extra photo", () => {
    const w = faceSwapV5();
    expect(addFacePhotos(w, ["face2.png", "face3.png"])).toBe(2);
    expect(w["12"].inputs["faces.face1"]).toEqual(["kindred_face_1", 0]);
    expect(w["12"].inputs["faces.face2"]).toEqual(["kindred_face_2", 0]);
    expect(w.kindred_face_2.inputs.image).toBe("face3.png");
  });

  it("skips the inputs the workflow already fills with its own photos", () => {
    const w = faceSwapV5();
    w["12"].inputs["faces.face1"] = ["11", 0];
    w["12"].inputs["faces.face2"] = ["11", 0];
    expect(addFacePhotos(w, ["a.png", "b.png", "c.png", "d.png"])).toBe(3);
    expect(w["12"].inputs["faces.face3"]).toEqual(["kindred_face_3", 0]);
    expect(w.kindred_face_5.inputs.image).toBe("c.png");
    expect(w["12"].inputs["faces.face6"]).toBeUndefined();
  });

  it("does nothing without the user's face swap node", () => {
    expect(addFacePhotos(copyOf("sdxl-reactor"), ["face2.png"])).toBe(0);
  });
});

test("the upscale on its own runs the model, halves it and mixes in a plain 2x", () => {
  const w = upscaleWorkflow("draft.png", "RealESRGAN_x4plus.pth");
  expect(w["1"].inputs.image).toBe("draft.png");
  expect(w["2"].inputs.model_name).toBe("RealESRGAN_x4plus.pth");
  expect(w["6"].inputs).toMatchObject({ image1: ["4", 0], image2: ["5", 0], blend_mode: "normal" });
  expect(w["7"]).toMatchObject({ class_type: "SaveImage", inputs: { images: ["6", 0] } });
});
