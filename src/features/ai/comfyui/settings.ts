import type { ArtStyle } from "../../../types";
import { BUILT_IN_TEMPLATES, DEFAULT_REFERENCE_TEMPLATE_ID, DEFAULT_TEXT_TEMPLATE_ID, WorkflowTemplate } from "./templates";
import { ComfyWorkflow, PlaceholderMapping, usesReference } from "./workflow";

// ComfyUI keeps its own settings in localStorage, under its own keys, rather
// than in the Redux settings slice: the adapter reads them at call time, so
// nothing in aiSlice has to pass them through. Imported workflows get a key
// of their own so one oversized import can't break parsing the rest.
export const LS_COMFYUI_SETTINGS = "comfyui_settings";
export const LS_COMFYUI_CUSTOM_WORKFLOWS = "comfyui_custom_workflows";

export const DEFAULT_COMFYUI_URL = "http://127.0.0.1:8188";
export const DEFAULT_NEGATIVE_PROMPT =
  "lowres, bad anatomy, bad hands, extra fingers, missing fingers, deformed face, blurry, jpeg artifacts, watermark, signature, text";

export interface TemplateOptions {
  checkpoint?: string;
  lora?: string;
  loraStrength?: number;
}

// Per character art style: the checkpoint that draws it and how hard FaceID
// pulls the face toward the reference photo. An anime and a realistic
// character want different models, and FaceID Plus V2, trained on real
// faces, makes anime faces look semi-real at the strength photos need.
export interface ArtStyleOptions {
  // Undefined means not set yet, so Settings may fill in a guess from the
  // server's list; empty means the user cleared it and the template's own
  // checkpoint is used.
  checkpoint?: string;
  faceIdWeight?: number;
  faceIdLoraStrength?: number;
}

// What the user says about one model file (2026-12-17): the way prompts
// should be worded for it when its name doesn't tell, and anything else the
// prompt writer should know (what the model likes, a LoRA's trigger words).
// Kept as a plain string so this file needn't know the prompt guide's types.
export interface ModelNote {
  style?: string;
  notes?: string;
}

// A workflow with no model file of its own to name (an imported one, or one
// whose model is fixed) keeps its notes under its id instead.
export const modelNoteKey = (templateId: string, modelFile?: string): string => modelFile?.trim() || `workflow:${templateId}`;

export interface ComfyUISettings {
  serverUrl: string;
  // Used when the character has a reference photo, and when it has none.
  referenceTemplateId: string;
  textTemplateId: string;
  // The 18+ workflows (sceneRating.ts), with and without a photo. Empty
  // means none: that kind of picture always uses the normal one.
  adultReferenceTemplateId?: string;
  adultTextTemplateId?: string;
  // Off: the 18+ workflow is used only in chats set to it, never by the scene.
  adultByScene?: boolean;
  // 1024 for SDXL and FLUX, 512 or 768 for SD 1.5.
  baseSize: number;
  negativePrompt: string;
  // Empty means a new random seed for every picture.
  seed: string;
  // Per template, since an SDXL checkpoint or LoRA means nothing to FLUX.
  templateOptions: Record<string, TemplateOptions>;
  styleOptions: Partial<Record<ArtStyle, ArtStyleOptions>>;
  // Per model file (or modelNoteKey for a workflow without one).
  modelNotes?: Record<string, ModelNote>;
  // 2026-12-19. Each is on unless switched off, except checkPictures.
  // Show ComfyUI's previews of the picture as it forms, above the message box.
  livePreview?: boolean;
  // The workflow "Change it with words" redraws a picture with: one that
  // takes the picture as its reference photo (FLUX.2 Klein by default).
  editTemplateId?: string;
  // A series shot starts from the shot before it, so the place holds.
  seriesFromPrevious?: boolean;
  // A series is drawn without its upscale; each shot can be upscaled later.
  draftSeries?: boolean;
  // A model that sees pictures checks each chat picture against its prompt
  // and has it drawn once more when it's plainly wrong. Off by default,
  // since every check is a paid call.
  checkPictures?: boolean;
}

export const livePreviewOn = (s: ComfyUISettings): boolean => s.livePreview !== false;
// Off unless switched on (2026-12-23, the user's report: several pictures
// came out almost the same): starting from the picture before keeps its pose
// and framing too. Motion sequences always do it.
export const seriesFromPreviousOn = (s: ComfyUISettings): boolean => s.seriesFromPrevious === true;
export const draftSeriesOn = (s: ComfyUISettings): boolean => s.draftSeries !== false;

// How much of a series shot is redrawn over the shot before it: enough for a
// new pose and expression, little enough that the room and clothes hold.
export const SERIES_DENOISE = 0.65;
// A motion sequence's frame (#297) changes less: only the pose moves, a
// small step each frame, and the face, clothes and room must not drift.
// Not yet tuned on a real ComfyUI.
export const MOTION_DENOISE = 0.55;

// The workflow pictures are changed with: the one picked, while it still
// takes a photo, or else the bundled FLUX.2 Klein.
export const editTemplate = (settings: ComfyUISettings, customs?: CustomWorkflow[]): WorkflowTemplate => {
  const picked = settings.editTemplateId ? findTemplate(settings.editTemplateId, customs) : undefined;
  return picked && usesReference(picked.mappings) ? picked : findTemplate(DEFAULT_REFERENCE_TEMPLATE_ID, [])!;
};

export interface CustomWorkflow {
  id: string; // always starts with CUSTOM_PREFIX
  name: string;
  workflow: ComfyWorkflow;
  mappings: PlaceholderMapping[];
  // The file it was read from in ComfyUI's saved workflows, when it was
  // picked from the list, so picking it again updates it.
  source?: string;
}

export const CUSTOM_PREFIX = "custom:";

// A character's reference mode (#40), set in the character editor in SD
// WebUI terms, picks the matching bundled template.
export const REFERENCE_MODE_TEMPLATES: Record<string, string> = {
  controlnet: "sdxl-faceid",
  reactor: "sdxl-reactor",
  img2img: "flux2-klein-4b-reference",
};

export const DEFAULT_COMFYUI_SETTINGS: ComfyUISettings = {
  serverUrl: DEFAULT_COMFYUI_URL,
  referenceTemplateId: DEFAULT_REFERENCE_TEMPLATE_ID,
  textTemplateId: DEFAULT_TEXT_TEMPLATE_ID,
  baseSize: 1024,
  negativePrompt: DEFAULT_NEGATIVE_PROMPT,
  seed: "",
  templateOptions: {},
  styleOptions: {},
  modelNotes: {},
};

export const DEFAULT_FACEID: Record<ArtStyle, { weight: number; loraStrength: number }> = {
  anime: { weight: 0.6, loraStrength: 0.6 },
  realistic: { weight: 0.85, loraStrength: 0.6 },
  "3d": { weight: 0.85, loraStrength: 0.6 },
};

const readJson = <T>(key: string): T | undefined => {
  try {
    const raw = localStorage.getItem(key);
    return raw ? (JSON.parse(raw) as T) : undefined;
  } catch {
    return undefined;
  }
};

export const loadComfySettings = (): ComfyUISettings => {
  const stored = readJson<Partial<ComfyUISettings>>(LS_COMFYUI_SETTINGS) || {};
  return {
    ...DEFAULT_COMFYUI_SETTINGS,
    ...stored,
    templateOptions: { ...(stored.templateOptions || {}) },
    styleOptions: { ...(stored.styleOptions || {}) },
    modelNotes: { ...(stored.modelNotes || {}) },
  };
};

// Fired after either save, so things that read these settings (the image
// prompt style shown in Settings) can refresh.
export const COMFYUI_SETTINGS_EVENT = "comfyui-settings-changed";
const announce = () => {
  if (typeof window !== "undefined") window.dispatchEvent(new Event(COMFYUI_SETTINGS_EVENT));
};

export const saveComfySettings = (settings: ComfyUISettings): void => {
  localStorage.setItem(LS_COMFYUI_SETTINGS, JSON.stringify(settings));
  announce();
};

export const loadCustomWorkflows = (): CustomWorkflow[] => {
  const stored = readJson<CustomWorkflow[]>(LS_COMFYUI_CUSTOM_WORKFLOWS);
  return Array.isArray(stored) ? stored.filter((w) => w && typeof w.id === "string" && w.workflow) : [];
};

export const saveCustomWorkflows = (workflows: CustomWorkflow[]): void => {
  localStorage.setItem(LS_COMFYUI_CUSTOM_WORKFLOWS, JSON.stringify(workflows));
  announce();
};

export const newCustomWorkflowId = (): string =>
  `${CUSTOM_PREFIX}${Date.now().toString(36)}${Math.random().toString(36).slice(2, 6)}`;

// An imported workflow behaves like a bundled template, with its loader
// dropdowns taken from whichever node its checkpoint and LoRA are mapped to.
export const customToTemplate = (custom: CustomWorkflow): WorkflowTemplate => {
  const sourceOf = (placeholder: "checkpoint" | "lora") => {
    const mapping = custom.mappings.find((m) => m.placeholder === placeholder);
    const node = mapping && custom.workflow[mapping.nodeId];
    return node && mapping ? { classType: node.class_type, input: mapping.input } : undefined;
  };
  const checkpointMapping = custom.mappings.find((m) => m.placeholder === "checkpoint");
  const savedCheckpoint = checkpointMapping && custom.workflow[checkpointMapping.nodeId]?.inputs[checkpointMapping.input];
  return {
    id: custom.id,
    label: custom.name,
    description: usesReference(custom.mappings) ? "Imported workflow, uses the reference photo." : "Imported workflow.",
    workflow: custom.workflow,
    mappings: custom.mappings,
    defaultCheckpoint: typeof savedCheckpoint === "string" ? savedCheckpoint : "",
    defaultLoraStrength: 0.8,
    checkpointSource: sourceOf("checkpoint"),
    loraSource: sourceOf("lora"),
    requirements: { customNodes: [], models: [], vram: "" },
  };
};

export const allTemplates = (customs: CustomWorkflow[] = loadCustomWorkflows()): WorkflowTemplate[] => [
  ...BUILT_IN_TEMPLATES,
  ...customs.map(customToTemplate),
];

export const findTemplate = (id: string, customs?: CustomWorkflow[]): WorkflowTemplate | undefined =>
  allTemplates(customs).find((t) => t.id === id);

// With a reference photo: the reference template (which may also be a
// text-only one, if the user wants references ignored). Without one: the
// text template, unless it needs a reference after all, in which case the
// bundled text-to-image template stands in, since an empty LoadImage would
// only fail on the server.
export const chooseTemplate = (
  settings: ComfyUISettings,
  hasReference: boolean,
  customs?: CustomWorkflow[]
): WorkflowTemplate => {
  const fallbackText = findTemplate(DEFAULT_TEXT_TEMPLATE_ID, [])!;
  if (hasReference) {
    return findTemplate(settings.referenceTemplateId, customs) || findTemplate(DEFAULT_REFERENCE_TEMPLATE_ID, [])!;
  }
  const text = findTemplate(settings.textTemplateId, customs);
  return text && !usesReference(text.mappings) ? text : fallbackText;
};

// The template a picture runs on. The character's reference mode (#40) picks
// one when there's a photo to use, and "none" ignores the photo. The adapter
// and the prompt guide both call this, so the prompt is written for the
// workflow that actually runs.
// Whether any 18+ workflow is set, so the prompt writer is asked to rate
// the picture at all.
export const hasAdultWorkflow = (settings: ComfyUISettings): boolean =>
  Boolean(settings.adultReferenceTemplateId || settings.adultTextTemplateId);

// On unless switched off, once there's an 18+ workflow to choose.
export const adultBySceneOn = (settings: ComfyUISettings): boolean => settings.adultByScene !== false;

// The 18+ workflow for this kind of picture, if one is set; it wins over the
// character's reference mode, since it was chosen for this one picture.
const adultTemplate = (settings: ComfyUISettings, withReference: boolean, customs?: CustomWorkflow[]): WorkflowTemplate | undefined => {
  if (withReference) return settings.adultReferenceTemplateId ? findTemplate(settings.adultReferenceTemplateId, customs) : undefined;
  const text = settings.adultTextTemplateId ? findTemplate(settings.adultTextTemplateId, customs) : undefined;
  return text && !usesReference(text.mappings) ? text : undefined;
};

export const templateForCharacter = (
  settings: ComfyUISettings,
  hasReference: boolean,
  referenceMode: string | undefined,
  customs?: CustomWorkflow[],
  adult = false
): WorkflowTemplate => {
  const withReference = hasReference && referenceMode !== "none";
  const forAdults = adult ? adultTemplate(settings, withReference, customs) : undefined;
  if (forAdults) return forAdults;
  const modeTemplateId = withReference && referenceMode ? REFERENCE_MODE_TEMPLATES[referenceMode] : undefined;
  return (modeTemplateId && findTemplate(modeTemplateId, customs)) || chooseTemplate(settings, withReference, customs);
};

// Only the bundled templates that load an SD checkpoint take the art style's
// checkpoint: FLUX loads a different kind of file, and an imported workflow
// keeps the checkpoint it was set up with.
export const takesStyleCheckpoint = (template: WorkflowTemplate): boolean =>
  !template.id.startsWith(CUSTOM_PREFIX) && template.checkpointSource?.classType === "CheckpointLoaderSimple";

// The art style's checkpoint wins over the template's, since it's the more
// specific choice; without one, the template's checkpoint is used as before.
export const templateOptionsFor = (settings: ComfyUISettings, template: WorkflowTemplate, artStyle?: ArtStyle): Required<TemplateOptions> => {
  const opts = settings.templateOptions[template.id] || {};
  const styleCheckpoint = artStyle && takesStyleCheckpoint(template) ? settings.styleOptions?.[artStyle]?.checkpoint?.trim() : "";
  return {
    checkpoint: styleCheckpoint || opts.checkpoint?.trim() || template.defaultCheckpoint,
    lora: opts.lora?.trim() || "",
    loraStrength: typeof opts.loraStrength === "number" && Number.isFinite(opts.loraStrength) ? opts.loraStrength : template.defaultLoraStrength,
  };
};

const finiteOr = (value: unknown, fallback: number): number =>
  typeof value === "number" && Number.isFinite(value) ? value : fallback;

// Values for the faceIdWeight and faceIdLoraStrength placeholders. Templates
// that don't map them ignore these. Without an art style, the workflow keeps
// its own values.
export const faceIdOptionsFor = (settings: ComfyUISettings, artStyle?: ArtStyle): { faceIdWeight?: number; faceIdLoraStrength?: number } => {
  const defaults = artStyle && DEFAULT_FACEID[artStyle];
  if (!defaults) return {};
  const opts = settings.styleOptions?.[artStyle!] || {};
  return { faceIdWeight: finiteOr(opts.faceIdWeight, defaults.weight), faceIdLoraStrength: finiteOr(opts.faceIdLoraStrength, defaults.loraStrength) };
};

export const parseSeed = (seed: string): number | undefined => {
  const trimmed = seed.trim();
  if (!/^\d+$/.test(trimmed)) return undefined;
  const n = Number(trimmed);
  return Number.isSafeInteger(n) ? n : undefined;
};
