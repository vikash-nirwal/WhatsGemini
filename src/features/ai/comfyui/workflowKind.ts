import type { ComfyWorkflow } from "./workflow";

// What a ComfyUI workflow does with the picture it draws (2026-12-19), read
// from its nodes, so the prompt writer can write for it: a face swapped in
// afterwards needs a clear face and the rest of the person described, a
// face reference needs a visible face, an edit of the reference photo wants
// an instruction, and a plain picture wants a full description.
export type WorkflowKind = "faceswap" | "face-reference" | "edit" | "text";

const FACE_SWAP = /faceswap|reactor|inswapper|facefusion/i;
const FACE_REFERENCE = /ipadapter|instantid|pulid|faceid|photomaker/i;
const EDIT = /kontext|referencelatent|qwenimageedit|imageedit|fluxkontext/i;

const classTypes = (workflow: ComfyWorkflow): string[] => Object.values(workflow).map((node) => node?.class_type || "");

export const workflowKind = (workflow: ComfyWorkflow): WorkflowKind => {
  const types = classTypes(workflow);
  if (types.some((t) => FACE_SWAP.test(t))) return "faceswap";
  if (types.some((t) => FACE_REFERENCE.test(t))) return "face-reference";
  if (types.some((t) => EDIT.test(t))) return "edit";
  return "text";
};

// Whether the workflow's prompt node loads LoRAs by the words in the
// prompt (the user's CLIPTextEncodeAutoLoras node).
export const AUTO_LORA_NODE = "CLIPTextEncodeAutoLoras";
export const usesAutoLoras = (workflow: ComfyWorkflow): boolean => classTypes(workflow).includes(AUTO_LORA_NODE);

// The model file a workflow loads, for when no checkpoint is mapped: the
// diffusion model of a UNET loader, or a checkpoint. With it, the text
// encoder's type, which names the model family where the file name doesn't
// (lumina2 is Z-Image, krea2 is Krea 2).
export const workflowModel = (workflow: ComfyWorkflow): { file: string; encoder: string } => {
  let file = "";
  let encoder = "";
  for (const node of Object.values(workflow)) {
    const inputs = node?.inputs || {};
    const name = inputs.unet_name ?? inputs.ckpt_name;
    if (!file && typeof name === "string") file = name;
    if (!encoder && /CLIPLoader/i.test(node?.class_type || "") && typeof inputs.type === "string") encoder = inputs.type;
  }
  return { file, encoder };
};
