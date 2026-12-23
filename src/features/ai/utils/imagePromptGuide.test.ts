import { takeRating } from "../comfyui/sceneRating";
import { ADULT_PICTURE_RULE, parseShotsReply, buildImagePromptRequest, dialectForCheckpoint, guessStyleCheckpoint, parseImagePromptReply, resolveImagePromptTarget } from "./imagePromptGuide";
import { LS_COMFYUI_SETTINGS, LS_COMFYUI_CUSTOM_WORKFLOWS } from "../comfyui/settings";

afterEach(() => localStorage.clear());

describe("dialectForCheckpoint", () => {
  it("reads the model family from the file name", () => {
    expect(dialectForCheckpoint("ponyDiffusionV6XL.safetensors")).toBe("pony");
    expect(dialectForCheckpoint("waiNSFWIllustrious_v140.safetensors")).toBe("illustrious");
    expect(dialectForCheckpoint("juggernautXL_v9.safetensors")).toBe("sdxl");
    expect(dialectForCheckpoint("flux1-dev-Q4_K_S.gguf")).toBe("flux");
    expect(dialectForCheckpoint("flux-2-klein-4b-fp8.safetensors")).toBe("flux");
    expect(dialectForCheckpoint("z_image_turbo_bf16.safetensors")).toBe("photoprose");
    expect(dialectForCheckpoint("Pornmaster_krea2_Turbo_int8_convrot_v4.safetensors")).toBe("photoprose");
    expect(dialectForCheckpoint("anima-base-v1.0.safetensors")).toBe("illustrious");
    expect(dialectForCheckpoint("flux-2-klein-4b-fp8.safetensors")).toBe("flux");
    expect(dialectForCheckpoint("Z-Image-Turbo.safetensors")).toBe("photoprose");
    expect(dialectForCheckpoint("zimage_turbo.safetensors")).toBe("photoprose");
    expect(dialectForCheckpoint("v1-5-pruned-emaonly.safetensors")).toBe("sd15");
    expect(dialectForCheckpoint("")).toBe("sd15");
    expect(dialectForCheckpoint("mystery.safetensors", "sdxl")).toBe("sdxl");
  });
});

describe("guessStyleCheckpoint", () => {
  const installed = [
    "flux1-dev-anime.safetensors",
    "juggernautXL_v9.safetensors",
    "ponyRealism_v22.safetensors",
    "RealVisXL_V5.0.safetensors",
    "sd_xl_base_1.0.safetensors",
    "waiNSFWIllustrious_v140.safetensors",
  ];

  it("finds an anime and a realistic checkpoint by name", () => {
    expect(guessStyleCheckpoint("anime", installed)).toBe("waiNSFWIllustrious_v140.safetensors");
    expect(guessStyleCheckpoint("realistic", installed)).toBe("juggernautXL_v9.safetensors");
    expect(guessStyleCheckpoint("anime", ["animagineXLV31.safetensors"])).toBe("animagineXLV31.safetensors");
  });

  it("guesses nothing when no name fits", () => {
    expect(guessStyleCheckpoint("3d", installed)).toBeUndefined();
    expect(guessStyleCheckpoint("anime", ["sd_xl_base_1.0.safetensors"])).toBeUndefined();
  });
});

describe("resolveImagePromptTarget", () => {
  it("writes prose for hosted models and tags for the SD WebUI", () => {
    expect(resolveImagePromptTarget({ providerId: "openai", imageModel: "gpt-image-1" })).toMatchObject({ dialect: "prose", tags: false, wantsParams: false });
    expect(resolveImagePromptTarget({ providerId: "fal", imageModel: "fal-ai/flux-pro/kontext" }).dialect).toBe("flux");
    expect(resolveImagePromptTarget({ providerId: "sdwebui", sdWebuiModel: "ponyDiffusionV6XL" })).toMatchObject({ dialect: "pony", tags: true, wantsParams: true });
    expect(resolveImagePromptTarget({ providerId: "openai", isVideo: true }).guide).toContain("how the camera moves");
  });

  it("follows the ComfyUI workflow that will run", () => {
    // Bundled defaults: Z-Image without a reference photo, Klein with one,
    // both written as prose.
    const zImage = resolveImagePromptTarget({ providerId: "comfyui" });
    expect(zImage).toMatchObject({ dialect: "photoprose", tags: false, wantsParams: true });
    expect(zImage.engine).toContain('"Z-Image Turbo text to image"');
    // The writer picks the framing, not the sampler: the workflow fixes that.
    expect(zImage.paramsGuide).toContain('"width" and "height"');
    expect(zImage.paramsGuide).not.toContain("steps");
    expect(resolveImagePromptTarget({ providerId: "comfyui", hasReference: true }).engine).toContain("FLUX.2 Klein 4B");
    // The SDXL FaceID template, picked by the character's controlnet reference mode.
    expect(resolveImagePromptTarget({ providerId: "comfyui", hasReference: true, referenceMode: "controlnet" }).dialect).toBe("sdxl");
    // Z-Image stays prose even with its file renamed.
    localStorage.setItem(LS_COMFYUI_SETTINGS, JSON.stringify({ templateOptions: { "z-image-turbo-txt2img": { checkpoint: "my-turbo.safetensors" } } }));
    expect(resolveImagePromptTarget({ providerId: "comfyui" }).dialect).toBe("photoprose");
    localStorage.setItem(LS_COMFYUI_SETTINGS, JSON.stringify({ textTemplateId: "sdxl-txt2img", templateOptions: { "sdxl-txt2img": { checkpoint: "ponyDiffusionV6XL.safetensors" } } }));
    const pony = resolveImagePromptTarget({ providerId: "comfyui" });
    expect(pony.dialect).toBe("pony");
    expect(pony.engine).toContain("ponyDiffusionV6XL.safetensors");
  });

  it("writes for the checkpoint the character's art style runs on", () => {
    localStorage.setItem(LS_COMFYUI_SETTINGS, JSON.stringify({ referenceTemplateId: "sdxl-faceid", styleOptions: { anime: { checkpoint: "waiNSFWIllustrious_v140.safetensors" } } }));
    expect(resolveImagePromptTarget({ providerId: "comfyui", hasReference: true, artStyle: "anime" }).dialect).toBe("illustrious");
    expect(resolveImagePromptTarget({ providerId: "comfyui", hasReference: true, artStyle: "realistic" }).dialect).toBe("sdxl");
  });

  it("matches the adapter when the reference mode leaves the photo out", () => {
    localStorage.setItem(LS_COMFYUI_SETTINGS, JSON.stringify({ referenceTemplateId: "flux-kontext-gguf", textTemplateId: "sdxl-txt2img" }));
    expect(resolveImagePromptTarget({ providerId: "comfyui", hasReference: true }).dialect).toBe("flux");
    expect(resolveImagePromptTarget({ providerId: "comfyui", hasReference: true, referenceMode: "none" }).dialect).toBe("sdxl");
  });
});

describe("the prompt-writing call", () => {
  it("gives the scene, the style and the model's own rules", () => {
    localStorage.setItem(LS_COMFYUI_SETTINGS, JSON.stringify({ textTemplateId: "sdxl-txt2img" }));
    const t = resolveImagePromptTarget({ providerId: "comfyui" });
    const request = buildImagePromptRequest({ target: t, scene: "Aria waves from a rainy bus stop.", baseStyle: "Cinematic.", artStyleClause: "anime style" });
    expect(request).toContain('You write prompts for an image generator: ComfyUI running the "SDXL text to image" workflow');
    expect(request).toContain('"""\nAria waves from a rainy bus stop.\n"""');
    expect(request).toContain("Always follow this style rule: Cinematic.\nArt style: anime style.");
    expect(request).toContain("short comma-separated phrases");
    expect(request).toContain('PARAMS:\n<a JSON object with the "width" and "height" that frame this picture best');
    expect(request).not.toContain("cfg_scale");
    expect(buildImagePromptRequest({ target: resolveImagePromptTarget({ providerId: "sdwebui" }), scene: "A cat." })).toContain('"steps" (15-40), "cfg_scale" (1-15)');
    expect(buildImagePromptRequest({ target: resolveImagePromptTarget({ providerId: "openai" }), scene: "A cat." })).toContain("Reply with only the prompt");
  });

  it("reads the prompt and params back", () => {
    expect(parseImagePromptReply('PROMPT:\n"1girl, rain, bus stop"', false).prompt).toBe("1girl, rain, bus stop");
    expect(parseImagePromptReply("1girl, rain\nPARAMS:\n```json\n{\"steps\": 28}\n```", true)).toEqual({ prompt: "1girl, rain", params: { steps: 28 } });
    expect(parseImagePromptReply("PROMPT: a cat\nPARAMS: not json", true)).toEqual({ prompt: "a cat", params: {} });
    expect(parseImagePromptReply("PROMPT:\na cat on a sofa\n\nSUMMARY:\nHere you go!", false).prompt).toBe("a cat on a sofa");
  });
});

test("every image prompt is written to what can be seen (2026-10-27)", () => {
  const { buildImagePromptRequest, resolveImagePromptTarget } = require("./imagePromptGuide");
  const request = buildImagePromptRequest({ target: resolveImagePromptTarget({ providerId: "fal", imageModel: "fal-ai/flux/dev" }), scene: "Aria laughing at the pier" });
  expect(request).toContain("Only what can be seen");
  expect(request).toContain("Describe people by how they look");
});

describe("what the user says about a ComfyUI model", () => {
  const set = (settings: object) => localStorage.setItem(LS_COMFYUI_SETTINGS, JSON.stringify(settings));

  it("uses the chosen prompt style over the guess from the name, and passes on the notes", () => {
    set({ textTemplateId: "sdxl-txt2img", templateOptions: { "sdxl-txt2img": { checkpoint: "myMix_v3.safetensors" } }, modelNotes: { "myMix_v3.safetensors": { style: "pony", notes: "Loves rim light." } } });
    const t = resolveImagePromptTarget({ providerId: "comfyui" });
    expect(t.dialect).toBe("pony");
    expect(t.guide).toContain("What the user says about this model: Loves rim light.");
  });

  it("keeps the guess when the style is left on Auto, and adds a LoRA's trigger words", () => {
    set({ textTemplateId: "sdxl-txt2img", templateOptions: { "sdxl-txt2img": { checkpoint: "juggernautXL.safetensors", lora: "aria_v1.safetensors" } }, modelNotes: { "aria_v1.safetensors": { notes: "aria_v1, silver hair" } } });
    const t = resolveImagePromptTarget({ providerId: "comfyui" });
    expect(t.dialect).toBe("sdxl");
    expect(t.guide).toContain('runs the LoRA "aria_v1.safetensors"; always include its trigger words: aria_v1, silver hair.');
  });

  it("notes a workflow by its own id when it names no model file", () => {
    set({ modelNotes: { "workflow:z-image-turbo-txt2img": { notes: "Bilingual." } } });
    // Z-Image's template has a default model file, so its notes go under that.
    expect(resolveImagePromptTarget({ providerId: "comfyui" }).guide).not.toContain("Bilingual.");
  });

  it("is worded for the 18+ workflow's own model when that one draws", () => {
    set({ adultTextTemplateId: "sdxl-txt2img", templateOptions: { "sdxl-txt2img": { checkpoint: "ponyDiffusionV6XL.safetensors" } } });
    expect(resolveImagePromptTarget({ providerId: "comfyui" }).dialect).toBe("photoprose");
    const adult = resolveImagePromptTarget({ providerId: "comfyui", adultWorkflow: true });
    expect(adult.dialect).toBe("pony");
    expect(adult.engine).toContain("SDXL text to image");
  });
});

describe("18+ pictures", () => {
  const scene = "The woman lies naked on the bed.";
  it("tells the prompt writer it's adult fiction, with the model's own explicit wording", () => {
    const pony = buildImagePromptRequest({ target: resolveImagePromptTarget({ providerId: "sdwebui", sdWebuiModel: "ponyDiffusionV6XL" }), scene, adult: true });
    expect(pony).toContain(ADULT_PICTURE_RULE);
    expect(pony).toContain("rating_explicit");
    expect(pony).toMatch(/never .*under 18/i);
    const flux = buildImagePromptRequest({ target: resolveImagePromptTarget({ providerId: "fal", imageModel: "fal-ai/flux/dev" }), scene, adult: true });
    expect(flux).toContain("never euphemisms");
  });

  it("says nothing of it in other chats", () => {
    const request = buildImagePromptRequest({ target: resolveImagePromptTarget({ providerId: "openai" }), scene });
    expect(request).not.toContain(ADULT_PICTURE_RULE);
    expect(request).not.toContain("For explicit content");
  });
});

describe("a series of shots", () => {
  const sdxl = resolveImagePromptTarget({ providerId: "openai" });
  it("asks for every shot under its own label, moving the moment on", () => {
    const request = buildImagePromptRequest({ target: sdxl, scene: "She gets ready for the party.", shots: 3 });
    expect(request).toContain("a set of 3 different pictures from the same scene");
    expect(request).toMatch(/SHOT 1:\n<the prompt>\nSHOT 2:\n<the prompt>\nSHOT 3:\n<the prompt>/);
    expect(buildImagePromptRequest({ target: sdxl, scene: "A cat." })).not.toContain("SHOT 1:");
  });

  it("asks for a motion sequence's frames as steps of one move, the camera held still (#297)", () => {
    const request = buildImagePromptRequest({ target: sdxl, scene: "She sits on the sofa.", shots: 4, motion: "she stands up and blows a kiss toward the camera" });
    expect(request).toContain("a motion sequence: 4 frames of one continuous move");
    expect(request).toContain("The move: she stands up and blows a kiss toward the camera.");
    expect(request).toContain("The camera does not move");
    expect(request).not.toContain("a set of 4 different pictures");
    expect(request).toMatch(/SHOT 4:\n<the prompt>/);
  });

  it("puts one PARAMS object after every shot for SD WebUI", () => {
    const request = buildImagePromptRequest({ target: resolveImagePromptTarget({ providerId: "sdwebui" }), scene: "A cat.", shots: 2 });
    expect(request).toContain("SHOT 2:\n<the prompt>\nPARAMS:\n<one JSON object for every shot");
  });

  it("reads the shots, their ratings and the params back", () => {
    const reply = 'Here are the shots:\nSHOT 1:\n1girl, mirror, dress\n[Rating: safe]\n**SHOT 2:**\n1girl, mirror, lipstick\n[Rating: unsure]\nSHOT 3:\n1girl, doorway, coat\nPARAMS:\n{"steps": 30}';
    const { shots, params } = parseShotsReply(reply, true, takeRating);
    expect(shots).toEqual([
      { prompt: "1girl, mirror, dress", rating: "safe" },
      { prompt: "1girl, mirror, lipstick", rating: "unsure" },
      { prompt: "1girl, doorway, coat", rating: undefined },
    ]);
    expect(params).toEqual({ steps: 30 });
  });

  it("takes a reply without labels as one shot", () => {
    expect(parseShotsReply("1girl, mirror", false, takeRating).shots).toEqual([{ prompt: "1girl, mirror", rating: undefined }]);
  });
});

describe("a ComfyUI workflow's kind and auto LoRAs (2026-12-19)", () => {
  beforeEach(() => localStorage.clear());

  it("writes for a face swap, with the user's LoRA words, when the workflow has them", () => {
    localStorage.setItem(LS_COMFYUI_CUSTOM_WORKFLOWS, JSON.stringify([{
      id: "custom:swap", name: "Face swap v5", mappings: [{ placeholder: "prompt", nodeId: "3", input: "text" }],
      workflow: {
        "1": { class_type: "UNETLoader", inputs: { unet_name: "pornmaster_zimage_turbo_v35_bf16.safetensors" } },
        "2": { class_type: "CLIPLoader", inputs: { type: "lumina2" } },
        "3": { class_type: "CLIPTextEncodeAutoLoras", inputs: { text: "" } },
        "4": { class_type: "WhatsGeminiFaceSwap", inputs: {} },
      },
    }]));
    localStorage.setItem(LS_COMFYUI_SETTINGS, JSON.stringify({ textTemplateId: "custom:swap", referenceTemplateId: "custom:swap" }));
    localStorage.setItem("comfyui_auto_loras", JSON.stringify({ loras: [{ file: "spread legs v1-1.safetensors", keywords: ["spread legs"], group: "pose" }] }));
    const target = resolveImagePromptTarget({ providerId: "comfyui", hasReference: true, adultWorkflow: true });
    expect(target.dialect).toBe("photoprose");
    expect(target.guide).toContain("Only the face is replaced");
    expect(target.guide).toContain('"spread legs"');
  });

  it("adds nothing for a plain picture", () => {
    const target = resolveImagePromptTarget({ providerId: "comfyui" });
    expect(target.guide).not.toContain("face is replaced");
    expect(target.guide).not.toContain("LoRAs");
  });
});
