import { createComfyUIAdapter, referenceFileName } from "./comfyuiAdapter";
import { createFakeComfy, FAKE_PROMPT_ID } from "../comfyui/fakeServer";
import { DEFAULT_COMFYUI_SETTINGS, LS_COMFYUI_SETTINGS, saveComfySettings } from "../comfyui/settings";
import { forgetLoraList } from "../comfyui/loras";

const REF = { mimeType: "image/png", data: btoa("reference-photo-bytes") };
const adapter = createComfyUIAdapter({ pollIntervalMs: 1, timeoutMs: 2000 });
// The SDXL templates, picked by hand now that Klein and Z-Image are the defaults.
const SDXL = { ...DEFAULT_COMFYUI_SETTINGS, referenceTemplateId: "sdxl-faceid", textTemplateId: "sdxl-txt2img" };

const install = (fake: ReturnType<typeof createFakeComfy>) => {
  (global as any).fetch = jest.fn(fake.fetch);
};

beforeEach(() => {
  localStorage.clear();
  forgetLoraList();
});

describe("comfyuiAdapter", () => {
  it("uploads the reference, queues the FaceID workflow, polls history and fetches the image", async () => {
    saveComfySettings({ ...SDXL, serverUrl: "http://127.0.0.1:8188/", seed: "42" });
    const fake = createFakeComfy({ pendingPolls: 2 });
    install(fake);

    const result = await adapter.generateImage({ model: "", prompt: "Aria at the beach", referenceImages: [REF], aspectRatio: "3:4" }, {});

    expect(fake.paths()).toEqual([
      "POST /upload/image",
      "POST /prompt",
      "GET /history/prompt-123",
      "GET /history/prompt-123",
      "GET /history/prompt-123",
      "GET /view",
    ]);
    expect(result.images).toHaveLength(1);
    expect(result.images[0]).toMatch(/^data:image\/png;base64,/);

    const workflow = fake.queuedWorkflow();
    expect(workflow["9"]).toMatchObject({ class_type: "LoadImage", inputs: { image: referenceFileName(REF) } });
    expect(workflow["11"].class_type).toBe("IPAdapterFaceID");
    expect(workflow["3"].inputs.text).toBe("Aria at the beach");
    expect(workflow["6"].inputs.seed).toBe(42);
    expect(workflow["5"].inputs).toMatchObject({ width: 896, height: 1152 });
    // No LoRA set: the loader is gone and FaceID reads the checkpoint directly.
    expect(workflow["2"]).toBeUndefined();
    expect(workflow["10"].inputs.model).toEqual(["1", 0]);
    // No art style: the template's own checkpoint and FaceID strengths.
    expect(workflow["1"].inputs.ckpt_name).toBe("sd_xl_base_1.0.safetensors");
    expect(workflow["11"].inputs.weight).toBe(0.85);
    expect(workflow["10"].inputs.lora_strength).toBe(0.6);

    const promptCall = fake.calls.find((c) => c.path === "/prompt")!;
    expect(JSON.parse(String(promptCall.init?.body)).client_id).toEqual(expect.any(String));
    const viewCall = fake.calls.find((c) => c.path.startsWith("/view"))!;
    expect(viewCall.path).toBe("/view?filename=Kindred_00001_.png&subfolder=&type=output");
  });

  it("runs Klein by default with a reference: the photo, the edit wording, one size for latent and scheduler, the seed on RandomNoise", async () => {
    saveComfySettings({ ...DEFAULT_COMFYUI_SETTINGS, seed: "42" });
    const fake = createFakeComfy();
    install(fake);

    await adapter.generateImage({ model: "", prompt: "Aria at the beach", referenceImages: [REF], aspectRatio: "3:4" }, {});

    const workflow = fake.queuedWorkflow();
    expect(workflow["1"].inputs.unet_name).toBe("flux-2-klein-4b-fp8.safetensors");
    expect(workflow["5"].inputs.image).toBe(referenceFileName(REF));
    expect(workflow["8"].inputs.text).toBe("Keep the person from image 1 the same: same face, identity, hairstyle and body. Show them in this new picture: Aria at the beach");
    expect(workflow["12"].inputs).toMatchObject({ width: 896, height: 1152 });
    expect(workflow["13"].inputs).toMatchObject({ width: 896, height: 1152 });
    expect(workflow["15"].inputs.noise_seed).toBe(42);
    // No LoRA: the guider reads the model directly.
    expect(workflow["2"]).toBeUndefined();
    expect(workflow["16"].inputs.model).toEqual(["1", 0]);
  });

  it("runs Z-Image by default without a reference", async () => {
    const fake = createFakeComfy();
    install(fake);

    await adapter.generateImage({ model: "", prompt: "a lighthouse", artStyle: "anime" }, {});

    const workflow = fake.queuedWorkflow();
    expect(workflow["1"].inputs.unet_name).toBe("z_image_turbo_bf16.safetensors");
    expect(workflow["6"].inputs.text).toBe("a lighthouse");
    expect(workflow["8"].inputs).toMatchObject({ width: 1024, height: 1024 });
    expect(workflow["3"].inputs.model).toEqual(["1", 0]);
  });

  it("uses the text-to-image template and uploads nothing without a reference", async () => {
    saveComfySettings(SDXL);
    const fake = createFakeComfy();
    install(fake);

    await adapter.generateImage({ model: "", prompt: "a lighthouse" }, {});

    expect(fake.paths()[0]).toBe("POST /prompt");
    expect(fake.paths()).not.toContain("POST /upload/image");
    const workflow = fake.queuedWorkflow();
    expect(Object.values(workflow).some((n: any) => n.class_type === "LoadImage")).toBe(false);
    expect(workflow["5"].inputs).toMatchObject({ width: 1024, height: 1024 });
  });

  it("falls back to the group's references when only referenceCharacters is given", async () => {
    const fake = createFakeComfy();
    install(fake);

    await adapter.generateImage(
      { model: "", prompt: "us together", referenceCharacters: [{ name: "Aria", images: [REF] }, { name: "Kai", images: [] }] },
      {}
    );

    expect(fake.paths()[0]).toBe("POST /upload/image");
  });

  it("fills the chosen template's checkpoint and LoRA and wraps the prompt for Kontext", async () => {
    saveComfySettings({
      ...DEFAULT_COMFYUI_SETTINGS,
      referenceTemplateId: "flux-kontext-gguf",
      templateOptions: { "flux-kontext-gguf": { checkpoint: "kontext-Q3.gguf", lora: "aria.safetensors", loraStrength: 0.7 } },
    });
    const fake = createFakeComfy();
    install(fake);

    await adapter.generateImage({ model: "", prompt: "reading in a cafe", referenceImages: [REF] }, {});

    const workflow = fake.queuedWorkflow();
    expect(workflow["1"].inputs.unet_name).toBe("kontext-Q3.gguf");
    expect(workflow["2"].inputs).toMatchObject({ lora_name: "aria.safetensors", strength_model: 0.7 });
    expect(workflow["8"].inputs.text).toMatch(/same person as in the reference image.*reading in a cafe$/);
  });

  it("names the node when ComfyUI rejects the workflow", async () => {
    const fake = createFakeComfy({
      promptStatus: 400,
      promptBody: {
        error: { type: "invalid_prompt", message: "Cannot execute because node IPAdapterFaceID does not exist.", details: "Node ID '#11'" },
        node_errors: {},
      },
    });
    install(fake);

    await expect(adapter.generateImage({ model: "", prompt: "x", referenceImages: [REF] }, {})).rejects.toThrow(
      /IPAdapterFaceID does not exist.*Install the custom nodes/
    );
  });

  it("reports an error raised while the workflow runs", async () => {
    const fake = createFakeComfy({
      historyEntry: {
        outputs: {},
        status: {
          status_str: "error",
          completed: false,
          messages: [["execution_error", { node_id: "10", node_type: "IPAdapterUnifiedLoaderFaceID", exception_message: "No module named 'insightface'" }]],
        },
      },
    });
    install(fake);

    await expect(adapter.generateImage({ model: "", prompt: "x", referenceImages: [REF] }, {})).rejects.toThrow(
      /node 10 \(IPAdapterUnifiedLoaderFaceID\).*insightface/
    );
  });

  it("says CORS is the problem when the server answers a no-cors probe", async () => {
    (global as any).fetch = jest.fn(async (_url: string, init?: RequestInit) => {
      if (init?.mode === "no-cors") return { ok: false, status: 0 };
      throw new TypeError("Failed to fetch");
    });

    await expect(adapter.generateImage({ model: "", prompt: "x" }, {})).rejects.toThrow(/blocked its reply \(CORS\).*--enable-cors-header/);
  });

  it("says ComfyUI can't be reached when nothing answers", async () => {
    (global as any).fetch = jest.fn(async () => {
      throw new TypeError("Failed to fetch");
    });

    await expect(adapter.generateImage({ model: "", prompt: "x" }, {})).rejects.toThrow(/Can't reach ComfyUI at http:\/\/127\.0\.0\.1:8188/);
  });

  it("stops polling and takes the prompt off the queue when aborted", async () => {
    const fake = createFakeComfy({ pendingPolls: 1000 });
    install(fake);
    const controller = new AbortController();
    const slowAdapter = createComfyUIAdapter({ pollIntervalMs: 20, timeoutMs: 5000 });

    const run = slowAdapter.generateImage({ model: "", prompt: "x", signal: controller.signal }, {});
    setTimeout(() => controller.abort(), 50);

    await expect(run).rejects.toThrow();
    await new Promise((r) => setTimeout(r, 10));
    expect(fake.paths()).toContain("POST /queue");
    const queueCall = fake.calls.find((c) => c.path === "/queue")!;
    expect(JSON.parse(String(queueCall.init?.body))).toEqual({ delete: [FAKE_PROMPT_ID] });
  });

  it("ignores broken stored settings", async () => {
    localStorage.setItem(LS_COMFYUI_SETTINGS, "{not json");
    const fake = createFakeComfy();
    install(fake);

    await adapter.generateImage({ model: "", prompt: "x" }, {});

    expect(String((global.fetch as jest.Mock).mock.calls[0][0])).toBe("http://127.0.0.1:8188/prompt");
  });

  describe("the character's art style", () => {
    const styled = {
      ...SDXL,
      styleOptions: { anime: { checkpoint: "waiNSFWIllustrious_v140.safetensors" }, realistic: { checkpoint: "RealVisXL_V5.0.safetensors", faceIdWeight: 0.9 } },
    };

    it("picks the anime checkpoint and a lighter FaceID weight", async () => {
      saveComfySettings(styled);
      const fake = createFakeComfy();
      install(fake);

      await adapter.generateImage({ model: "", prompt: "Aria", referenceImages: [REF], artStyle: "anime" }, {});

      const workflow = fake.queuedWorkflow();
      expect(workflow["1"].inputs.ckpt_name).toBe("waiNSFWIllustrious_v140.safetensors");
      expect(workflow["11"].inputs.weight).toBe(0.6);
    });

    it("uses the user's FaceID weight and the realistic checkpoint, also without a photo", async () => {
      saveComfySettings(styled);
      const fake = createFakeComfy();
      install(fake);

      await adapter.generateImage({ model: "", prompt: "Kai", referenceImages: [REF], artStyle: "realistic" }, {});
      expect(fake.queuedWorkflow()["11"].inputs.weight).toBe(0.9);

      const noPhoto = createFakeComfy();
      install(noPhoto);
      await adapter.generateImage({ model: "", prompt: "Kai", artStyle: "realistic" }, {});
      expect(noPhoto.queuedWorkflow()["1"].inputs.ckpt_name).toBe("RealVisXL_V5.0.safetensors");
    });

    it("falls back to the template's checkpoint when the style has none", async () => {
      saveComfySettings({ ...styled, templateOptions: { "sdxl-faceid": { checkpoint: "juggernautXL_v9.safetensors" } } });
      const fake = createFakeComfy();
      install(fake);

      await adapter.generateImage({ model: "", prompt: "Mo", referenceImages: [REF], artStyle: "3d" }, {});

      expect(fake.queuedWorkflow()["1"].inputs.ckpt_name).toBe("juggernautXL_v9.safetensors");
    });
  });

  describe("a character's own local settings (#40)", () => {
    it("pin the seed, load the character's LoRA and add its trigger word", async () => {
      saveComfySettings({ ...SDXL, seed: "42" });
      const fake = createFakeComfy();
      install(fake);

      await adapter.generateImage(
        { model: "", prompt: "Aria at the beach", referenceImages: [REF], localImageSettings: { seed: 1234, loraName: "aria_v1", loraWeight: 0.65, loraTrigger: "aria_char" } },
        {}
      );

      const workflow = fake.queuedWorkflow();
      expect(workflow["6"].inputs.seed).toBe(1234);
      expect(workflow["2"].inputs).toMatchObject({ lora_name: "aria_v1.safetensors", strength_model: 0.65 });
      expect(workflow["3"].inputs.text).toBe("aria_char, Aria at the beach");
    });

    // 2026-11-05: with no LoRA picked, the one named after their first name.
    const WITH_LORAS = { knownNodes: { LoraLoader: { input: { required: { lora_name: [["characters/Mira.safetensors", "style.safetensors"]] } } } } };

    it("load the LoRA named after their first name when ComfyUI has it, without naming them in the prompt", async () => {
      saveComfySettings(SDXL);
      const fake = createFakeComfy(WITH_LORAS);
      install(fake);
      await adapter.generateImage({ model: "", prompt: "the character at the beach", referenceImages: [REF], characterName: "Mira Voss", localImageSettings: { loraWeight: 0.7 } }, {});
      const workflow = fake.queuedWorkflow();
      expect(workflow["2"].inputs).toMatchObject({ lora_name: "characters/Mira.safetensors", strength_model: 0.7 });
      expect(workflow["3"].inputs.text).toBe("the character at the beach");
    });

    it("load no character LoRA when there's none by that name, or None is picked", async () => {
      saveComfySettings(SDXL);
      const fake = createFakeComfy(WITH_LORAS);
      install(fake);
      await adapter.generateImage({ model: "", prompt: "at the beach", referenceImages: [REF], characterName: "Kai" }, {});
      expect(JSON.stringify(fake.queuedWorkflow())).not.toContain("Mira.safetensors");

      const none = createFakeComfy(WITH_LORAS);
      install(none);
      await adapter.generateImage({ model: "", prompt: "at the beach", referenceImages: [REF], characterName: "Mira", localImageSettings: { noLora: true } }, {});
      expect(JSON.stringify(none.queuedWorkflow())).not.toContain("Mira.safetensors");
      expect(none.paths()).not.toContain("GET /object_info/LoraLoader");
    });

    it("pick the template from the reference mode", async () => {
      const fake = createFakeComfy();
      install(fake);

      await adapter.generateImage({ model: "", prompt: "Aria", referenceImages: [REF], localImageSettings: { referenceMode: "reactor" } }, {});

      expect(Object.values(fake.queuedWorkflow()).some((n: any) => /ReActor/i.test(n.class_type))).toBe(true);
    });

    it("leave the photos out when the mode is none", async () => {
      const fake = createFakeComfy();
      install(fake);

      await adapter.generateImage({ model: "", prompt: "Aria", referenceImages: [REF], localImageSettings: { referenceMode: "none" } }, {});

      expect(fake.paths()).not.toContain("POST /upload/image");
      expect(Object.values(fake.queuedWorkflow()).some((n: any) => n.class_type === "LoadImage")).toBe(false);
    });
  });
});

// How one picture is drawn (2026-12-19): changed with words, started from
// the shot before, drawn as a draft, the face from chosen photos.
describe("comfyuiAdapter draw options", () => {
  // A PNG header for an 832x1216 picture.
  const PICTURE = { mimeType: "image/png", data: btoa(String.fromCharCode(0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 3, 64, 0, 0, 4, 192, 8, 2, 0, 0, 0)) };

  it("changes a picture with the edit workflow: the picture as the photo, the words as the edit, its own shape, no LoRA", async () => {
    saveComfySettings({ ...DEFAULT_COMFYUI_SETTINGS, textTemplateId: "sdxl-txt2img" });
    const fake = createFakeComfy();
    install(fake);

    await adapter.generateImage({ model: "", prompt: "make her dress red", characterName: "Aria", comfy: { edit: { image: PICTURE } } }, {});

    const workflow = fake.queuedWorkflow();
    expect(workflow["1"].inputs.unet_name).toBe("flux-2-klein-4b-fp8.safetensors");
    expect(workflow["5"].inputs.image).toBe(referenceFileName(PICTURE));
    expect(workflow["8"].inputs.text).toMatch(/^Edit image 1: make her dress red\. Keep everything else exactly as it is/);
    expect(workflow["12"].inputs).toMatchObject({ width: 832, height: 1216 });
    expect(workflow["2"]).toBeUndefined();
  });

  it("starts a shot from the one before and asks for previews", async () => {
    saveComfySettings({ ...DEFAULT_COMFYUI_SETTINGS });
    const fake = createFakeComfy();
    install(fake);

    await adapter.generateImage({ model: "", prompt: "she turns to the window", comfy: { startFrom: { image: PICTURE, denoise: 0.65 }, draft: true } }, {});

    const workflow = fake.queuedWorkflow();
    expect(workflow["9"].inputs.latent_image).toEqual(["kindred_start_latent", 0]);
    expect(workflow["9"].inputs.denoise).toBe(0.65);
    const body = JSON.parse(String(fake.calls.find((c) => c.path === "/prompt")!.init?.body));
    expect(body.extra_data).toEqual({ preview_method: "auto" });
  });

  it("asks for no previews when they're switched off", async () => {
    saveComfySettings({ ...DEFAULT_COMFYUI_SETTINGS, livePreview: false });
    const fake = createFakeComfy();
    install(fake);
    await adapter.generateImage({ model: "", prompt: "a quiet street" }, {});
    const body = JSON.parse(String(fake.calls.find((c) => c.path === "/prompt")!.init?.body));
    expect(body.extra_data).toBeUndefined();
  });
});
