import { BUILT_IN_TEMPLATES } from "./templates";
import { usesAutoLoras, workflowKind, workflowModel } from "./workflowKind";
import { autoLoraGuide } from "./autoLoras";
import type { ComfyWorkflow } from "./workflow";

const byId = (id: string) => BUILT_IN_TEMPLATES.find((t) => t.id === id)!.workflow;

// Like the user's "Face swap v5": Z-Image, the auto-LoRA prompt node, then the face swap.
const faceSwapV5: ComfyWorkflow = {
  "1": { class_type: "UNETLoader", inputs: { unet_name: "z_image_turbo_bf16.safetensors", weight_dtype: "default" } },
  "2": { class_type: "CLIPLoader", inputs: { clip_name: "qwen_3_4b.safetensors", type: "lumina2" } },
  "3": { class_type: "CLIPTextEncodeAutoLoras", inputs: { text: "a woman", clip: ["2", 0], model: ["1", 0] } },
  "4": { class_type: "WhatsGeminiFaceSwap", inputs: { target: "largest face" } },
};

describe("workflowKind", () => {
  it("tells the bundled workflows apart", () => {
    expect(workflowKind(byId("sdxl-reactor"))).toBe("faceswap");
    expect(workflowKind(byId("sdxl-faceid"))).toBe("face-reference");
    expect(workflowKind(byId("flux-kontext-gguf"))).toBe("edit");
    expect(workflowKind(byId("sdxl-txt2img"))).toBe("text");
    expect(workflowKind(byId("z-image-turbo-txt2img"))).toBe("text");
  });

  it("reads the user's face swap workflow: its kind, model and auto LoRAs", () => {
    expect(workflowKind(faceSwapV5)).toBe("faceswap");
    expect(usesAutoLoras(faceSwapV5)).toBe(true);
    expect(workflowModel(faceSwapV5)).toEqual({ file: "z_image_turbo_bf16.safetensors", encoder: "lumina2" });
    expect(usesAutoLoras(byId("sdxl-txt2img"))).toBe(false);
  });
});

describe("autoLoraGuide", () => {
  const loras = [
    { file: "bjz.safetensors", keywords: ["blowjob", "oral sex"], group: "pose" },
    { file: "RealisticSnapshot.safetensors", keywords: [], group: "style" },
  ];

  it("lists the words that load each LoRA, and leaves out ones that are always on", () => {
    const guide = autoLoraGuide(loras, true);
    expect(guide).toContain('"blowjob", "oral sex" (bjz)');
    expect(guide).not.toContain("RealisticSnapshot");
    expect(guide).not.toContain("isn't");
  });

  it("says nothing without keywords, and keeps a tame picture tame", () => {
    expect(autoLoraGuide([loras[1]], true)).toBe("");
    expect(autoLoraGuide(loras, false)).toContain("Leave out any that are explicit");
  });
});
