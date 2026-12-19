import type { ImageGenCallOptions, ImageGenCallResult, ImageProviderAdapter } from "./types";
import type { NormalizedImage } from "../types";
import { watchComfyProgress } from "../comfyui/progress";
import { cancelPrompt, fetchOutputImage, normalizeServerUrl, queuePrompt, uploadImage, waitForOutputs } from "../comfyui/client";
import { editTemplate, faceIdOptionsFor, findTemplate, loadComfySettings, loadCustomWorkflows, livePreviewOn, parseSeed, templateForCharacter, templateOptionsFor } from "../comfyui/settings";
import { characterLoraFile, listLoras } from "../comfyui/loras";
import { ComfyWorkflow, fillWorkflow, PlaceholderValues, randomSeed, REFERENCE_PLACEHOLDERS, sizeForAspectRatio } from "../comfyui/workflow";
import { workflowKind } from "../comfyui/workflowKind";
import { aspectOf } from "../comfyui/imageSize";
import { addFacePhotos, startFromImage, upscaleModelOf, upscaleWorkflow, withoutUpscale } from "../comfyui/workflowEdits";

// A local ComfyUI server (#39). Everything the adapter needs (server URL,
// template, checkpoint, LoRA) comes from the ComfyUI settings in
// localStorage (comfyui/settings.ts), so it takes no API key or base URL from
// the app's provider config. The flow is ComfyUI's own HTTP API: upload the
// reference photo(s), queue the filled workflow, poll its history until
// outputs appear, then download each image as a data: URL.

export interface ComfyUIAdapterOptions {
  pollIntervalMs?: number;
  // FLUX on Apple Silicon can take many minutes, and the prompt may wait
  // behind others in ComfyUI's queue, so the default is generous.
  timeoutMs?: number;
}

const EXTENSIONS: Record<string, string> = { "image/png": "png", "image/jpeg": "jpg", "image/webp": "webp", "image/gif": "gif" };

// The same photo always gets the same name, so repeated pictures of one
// character reuse ComfyUI's copy instead of filling its input folder.
const hashData = (data: string): string => {
  let hash = 0x811c9dc5;
  for (let i = 0; i < data.length; i++) {
    hash ^= data.charCodeAt(i);
    hash = Math.imul(hash, 0x01000193);
  }
  return (hash >>> 0).toString(16).padStart(8, "0");
};

export const referenceFileName = (image: NormalizedImage): string =>
  `kindred-ref-${hashData(image.data)}-${image.data.length.toString(36)}.${EXTENSIONS[image.mimeType] || "png"}`;

const makeClientId = (): string =>
  typeof crypto !== "undefined" && typeof crypto.randomUUID === "function"
    ? crypto.randomUUID()
    : `kindred-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;

// The replying character's photos come first in referenceImages. In a group
// picture referenceCharacters may be all there is; its first entry is still
// the replying character.
const pickReferences = (opts: ImageGenCallOptions): NormalizedImage[] => {
  if (opts.referenceImages && opts.referenceImages.length > 0) return opts.referenceImages;
  return opts.referenceCharacters?.flatMap((c) => c.images) || [];
};

// "Change it with words" (2026-12-19): the edit workflow gets the picture as
// its reference photo and your words as an instruction. Without the second
// sentence an edit model tends to redraw more than it was asked to.
export const EDIT_PROMPT_FORMAT =
  "Edit image 1: {prompt}. Keep everything else exactly as it is: the same person, face, hair, body, pose, framing, background and light, except what this asks to change.";

// Uploads a picture under a name made from its content.
const upload = (serverUrl: string, image: NormalizedImage, signal?: AbortSignal): Promise<string> =>
  uploadImage(serverUrl, image.data, image.mimeType, referenceFileName(image), signal);

export const createComfyUIAdapter = (adapterOptions: ComfyUIAdapterOptions = {}): ImageProviderAdapter & { upscale: (image: NormalizedImage, signal?: AbortSignal) => Promise<string> } => {
  const pollIntervalMs = adapterOptions.pollIntervalMs ?? 1000;
  const timeoutMs = adapterOptions.timeoutMs ?? 20 * 60 * 1000;
  const clientId = makeClientId();

  // Queues a workflow, shows its progress (and previews) above the message
  // box, and brings back its pictures.
  const run = async (serverUrl: string, workflow: ComfyWorkflow, preview: boolean, signal?: AbortSignal): Promise<string[]> => {
    // Opened before queueing, so the job's start isn't missed (progress.ts).
    const progress = watchComfyProgress(serverUrl, clientId);
    try {
      const promptId = await queuePrompt(serverUrl, workflow, clientId, signal, preview ? "auto" : undefined);
      progress.track(promptId);
      try {
        const outputs = await waitForOutputs(serverUrl, promptId, { signal, pollIntervalMs, timeoutMs });
        return await Promise.all(outputs.map((o) => fetchOutputImage(serverUrl, o, signal)));
      } catch (err) {
        if (signal?.aborted) void cancelPrompt(serverUrl, promptId);
        throw err;
      }
    } finally {
      progress.close();
    }
  };

  const generateImage = async (opts: ImageGenCallOptions): Promise<ImageGenCallResult> => {
    const settings = loadComfySettings();
    const serverUrl = normalizeServerUrl(settings.serverUrl);
    const comfy = opts.comfy || {};
    const editing = Boolean(comfy.edit);
    // The character's own settings win over the app-wide ones.
    const character = opts.localImageSettings;
    const customs = loadCustomWorkflows();
    const references = editing ? [comfy.edit!.image] : character?.referenceMode === "none" ? [] : pickReferences(opts);
    const template = editing ? editTemplate(settings, customs) : templateForCharacter(settings, references.length > 0, character?.referenceMode, customs, opts.adultWorkflow);
    // The art style picks the checkpoint and the FaceID strength, if set.
    const options = templateOptionsFor(settings, template, opts.artStyle);
    // ComfyUI's LoRA list is only asked for when there's a LoRA to look for.
    // An edit keeps to the edit model, whose LoRAs a character's don't fit.
    const lookFor = !editing && !character?.noLora && Boolean(character?.loraName?.trim() || opts.characterName?.trim());
    const characterLora = lookFor ? characterLoraFile(character, opts.characterName, await listLoras(serverUrl, { signal: opts.signal })) : undefined;
    const trigger = editing ? undefined : character?.loraTrigger?.trim();
    const prompt = trigger && !opts.prompt.toLowerCase().includes(trigger.toLowerCase()) ? `${trigger}, ${opts.prompt}` : opts.prompt;
    // A changed picture keeps its own shape.
    const { width, height } = sizeForAspectRatio((editing && aspectOf(comfy.edit!.image.data)) || opts.aspectRatio, settings.baseSize || 1024);
    const format = editing ? EDIT_PROMPT_FORMAT : template.promptFormat;
    // A face swap takes the face from the "Use as face" photos when there
    // are any; they go in its reference slots in place of the usual photos.
    const swapsFaces = !editing && workflowKind(template.workflow) === "faceswap";
    const faces = swapsFaces && comfy.faces?.length ? comfy.faces : [];
    const slotPhotos = faces.length ? faces : references;

    const values: PlaceholderValues = {
      positivePrompt: format ? format.replace("{prompt}", prompt) : prompt,
      negativePrompt: settings.negativePrompt,
      seed: character?.seed ?? parseSeed(settings.seed) ?? randomSeed(),
      width,
      height,
      lora: editing ? "" : characterLora || options.lora,
      loraStrength: characterLora ? character?.loraWeight ?? 0.8 : options.loraStrength,
      ...faceIdOptionsFor(settings, opts.artStyle),
    };
    if (options.checkpoint) values.checkpoint = options.checkpoint;

    // Upload only as many photos as the template has reference slots for.
    const slots = REFERENCE_PLACEHOLDERS.filter((p) => template.mappings.some((m) => m.placeholder === p));
    for (let i = 0; i < slots.length && i < slotPhotos.length; i++) {
      const ref = slotPhotos[i];
      values[slots[i]] = await uploadImage(serverUrl, ref.data, ref.mimeType, referenceFileName(ref), opts.signal);
    }

    const workflow = fillWorkflow(template.workflow, template.mappings, values);
    // Face photos past the template's slots go to the face swap node's own
    // extra inputs, which average them into one face.
    const extraFaces = faces.slice(slots.length);
    if (extraFaces.length) {
      const names = await Promise.all(extraFaces.map((f) => uploadImage(serverUrl, f.data, f.mimeType, referenceFileName(f), opts.signal)));
      addFacePhotos(workflow, names);
    }
    if (!editing && comfy.startFrom) {
      startFromImage(workflow, await upload(serverUrl, comfy.startFrom.image, opts.signal), comfy.startFrom.denoise);
    }
    const draft = !editing && Boolean(comfy.draft) && withoutUpscale(workflow);
    const images = await run(serverUrl, workflow, livePreviewOn(settings), opts.signal);
    return draft ? { images, draft: true } : { images };
  };

  // A draft upscaled on its own, with the upscale model of the workflow that
  // drew it (or of any workflow you have that loads one).
  const upscale = async (image: NormalizedImage, signal?: AbortSignal): Promise<string> => {
    const settings = loadComfySettings();
    const serverUrl = normalizeServerUrl(settings.serverUrl);
    const customs = loadCustomWorkflows();
    const model = [settings.referenceTemplateId, settings.textTemplateId, settings.adultReferenceTemplateId, settings.adultTextTemplateId, ...customs.map((c) => c.id)]
      .map((id) => (id ? findTemplate(id, customs) : undefined))
      .map((t) => (t ? upscaleModelOf(t.workflow) : undefined))
      .find(Boolean);
    if (!model) throw new Error("None of your ComfyUI workflows loads an upscale model to upscale with.");
    const [out] = await run(serverUrl, upscaleWorkflow(await upload(serverUrl, image, signal), model), false, signal);
    if (!out) throw new Error("ComfyUI returned no picture.");
    return out;
  };

  return {
    id: "comfyui",
    capabilities: { requiresApiKey: false, requiresBaseUrl: false },
    generateImage,
    upscale,
  };
};

export const comfyuiAdapter = createComfyUIAdapter();
