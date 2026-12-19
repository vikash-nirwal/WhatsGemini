import { ComfyLink, ComfyWorkflow, isLink } from "./workflow";

// Changes made to a filled workflow right before it is queued (2026-12-19),
// for things a template's mappings can't say: draw a series shot from the
// one before it, leave out the upscale for a quick draft, give a face swap
// more than one photo of the face, and upscale a draft on its own later.
// Each works on any workflow built from ComfyUI's usual nodes, bundled or
// imported, and says whether it could; a workflow it doesn't understand is
// drawn as it is.

// Node ids the app adds, kept apart from the workflow's own numbers.
const ADDED = "kindred_";

const EMPTY_LATENT = /^Empty.*Latent/;

// The VAE that turns the sampler's result back into a picture is the one
// that can also turn a picture into a starting latent.
const vaeLink = (workflow: ComfyWorkflow): ComfyLink | undefined => {
  for (const node of Object.values(workflow)) {
    if (node.class_type === "VAEDecode" && isLink(node.inputs.vae)) return node.inputs.vae;
  }
  return undefined;
};

// Draws from a picture instead of from noise: the first KSampler that starts
// from an empty latent starts from the picture instead, encoded at the
// latent's own size, with only `denoise` of it redrawn. A series shot drawn
// this way keeps the room, the clothes and the light of the shot before it
// while the moment moves on. Samplers that keep their denoise elsewhere
// (SamplerCustomAdvanced) are left alone.
export const startFromImage = (workflow: ComfyWorkflow, imageName: string, denoise: number): boolean => {
  const vae = vaeLink(workflow);
  if (!vae) return false;
  for (const node of Object.values(workflow)) {
    if (node.class_type !== "KSampler" && node.class_type !== "KSamplerAdvanced") continue;
    const latent = node.inputs.latent_image;
    if (!isLink(latent)) continue;
    const empty = workflow[latent[0]];
    if (!empty || !EMPTY_LATENT.test(empty.class_type)) continue;
    const width = Number(empty.inputs.width);
    const height = Number(empty.inputs.height);
    if (!width || !height) continue;
    workflow[`${ADDED}start_image`] = { class_type: "LoadImage", inputs: { image: imageName }, _meta: { title: "Start from (previous shot)" } };
    workflow[`${ADDED}start_scale`] = {
      class_type: "ImageScale",
      inputs: { image: [`${ADDED}start_image`, 0], upscale_method: "lanczos", width, height, crop: "center" },
    };
    workflow[`${ADDED}start_latent`] = { class_type: "VAEEncode", inputs: { pixels: [`${ADDED}start_scale`, 0], vae } };
    node.inputs.latent_image = [`${ADDED}start_latent`, 0];
    if (node.class_type === "KSampler") {
      node.inputs.denoise = denoise;
    } else {
      // KSamplerAdvanced has no denoise: it skips the first steps instead.
      const steps = Number(node.inputs.steps) || 20;
      node.inputs.start_at_step = Math.round(steps * (1 - denoise));
      node.inputs.add_noise = "enable";
    }
    return true;
  }
  return false;
};

// The nodes that only make a finished picture bigger. Walking back from the
// saved picture through these finds the picture as it was before them.
const UPSCALE_CLASSES = new Set([
  "ImageUpscaleWithModel",
  "ImageScaleBy",
  "ImageScale",
  "ImageScaleToTotalPixels",
  "ImageCompositeMasked",
  "ImageBlend",
  "ImageSharpen",
]);
// The inputs that carry the picture through each of those.
const IMAGE_INPUTS = ["image", "destination", "image1", "images"];

const beforeUpscale = (workflow: ComfyWorkflow, link: ComfyLink, depth = 0): ComfyLink => {
  const node = workflow[link[0]];
  if (!node || depth > 20 || !UPSCALE_CLASSES.has(node.class_type)) return link;
  for (const input of IMAGE_INPUTS) {
    const from = node.inputs[input];
    if (isLink(from)) return beforeUpscale(workflow, from, depth + 1);
  }
  return link;
};

// A quick draft: each saved picture is the one from before the upscale.
// The upscale nodes are left in place but nothing reads them any more, so
// ComfyUI doesn't run them. Says whether there was an upscale to skip.
export const withoutUpscale = (workflow: ComfyWorkflow): boolean => {
  let skipped = false;
  for (const node of Object.values(workflow)) {
    if (node.class_type !== "SaveImage" && node.class_type !== "PreviewImage") continue;
    const images = node.inputs.images;
    if (!isLink(images)) continue;
    const source = beforeUpscale(workflow, images);
    if (source[0] !== images[0] || source[1] !== images[1]) {
      node.inputs.images = source;
      skipped = true;
    }
  }
  return skipped;
};

export const hasUpscale = (workflow: ComfyWorkflow): boolean =>
  Object.values(workflow).some((n) => n.class_type === "ImageUpscaleWithModel");

// The upscale model a workflow loads, to upscale its drafts with later.
export const upscaleModelOf = (workflow: ComfyWorkflow): string | undefined => {
  for (const node of Object.values(workflow)) {
    if (node.class_type === "UpscaleModelLoader" && typeof node.inputs.model_name === "string") return node.inputs.model_name;
  }
  return undefined;
};

// The user's own face swap node (WhatsGeminiFaceSwap) averages every photo
// it gets into one face, so more photos of the face give a steadier
// likeness. It takes them on inputs named faces.face0, faces.face1...; the
// template fills face0, and each extra photo gets a LoadImage of its own.
export const FACE_SWAP_NODE = "WhatsGeminiFaceSwap";
const MAX_FACES = 6;

export const addFacePhotos = (workflow: ComfyWorkflow, imageNames: string[]): number => {
  const swap = Object.values(workflow).find((n) => n.class_type === FACE_SWAP_NODE);
  if (!swap || imageNames.length === 0) return 0;
  // A workflow may already fill some of the inputs with its own photos (the
  // user's Kiravee v2 fills four), so each photo takes the next free one.
  let added = 0;
  let slot = 1;
  for (const name of imageNames) {
    while (slot < MAX_FACES && swap.inputs[`faces.face${slot}`] !== undefined) slot++;
    if (slot >= MAX_FACES) break;
    const id = `${ADDED}face_${slot}`;
    workflow[id] = { class_type: "LoadImage", inputs: { image: name }, _meta: { title: `Face photo ${slot + 1}` } };
    swap.inputs[`faces.face${slot}`] = [id, 0];
    added++;
  }
  return added;
};

// Upscales a draft on its own: the model's 4x, back down to 2x, then mixed
// with a plain 2x so faces don't come out waxy (the same reason the user's
// workflows put a plain-scaled face over the upscaled picture).
export const upscaleWorkflow = (imageName: string, upscaleModel: string, prefix = "Kindred"): ComfyWorkflow => ({
  "1": { class_type: "LoadImage", inputs: { image: imageName }, _meta: { title: "Draft" } },
  "2": { class_type: "UpscaleModelLoader", inputs: { model_name: upscaleModel } },
  "3": { class_type: "ImageUpscaleWithModel", inputs: { upscale_model: ["2", 0], image: ["1", 0] } },
  "4": { class_type: "ImageScaleBy", inputs: { image: ["3", 0], upscale_method: "lanczos", scale_by: 0.5 } },
  "5": { class_type: "ImageScaleBy", inputs: { image: ["1", 0], upscale_method: "lanczos", scale_by: 2 } },
  "6": { class_type: "ImageBlend", inputs: { image1: ["4", 0], image2: ["5", 0], blend_factor: 0.35, blend_mode: "normal" } },
  "7": { class_type: "SaveImage", inputs: { images: ["6", 0], filename_prefix: prefix } },
});
