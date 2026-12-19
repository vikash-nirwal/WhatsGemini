import { AISafetySettings, ArtStyle, LocalImageSettings, SamplerSettings } from "../../../types";
import { ChatMessage, NormalizedImage, UsageInfo } from "../types";
import { ThinkingLevel } from "../utils/thinking";

// Capability flags let Settings UI hide/disable controls a given provider can't
// actually honor (e.g. Gemini-only safety settings, Ollama's keyless local host).
export interface ProviderCapabilities {
  supportsImageGen: boolean;
  requiresApiKey: boolean;
  requiresBaseUrl: boolean; // true only for local/self-hosted backends (Ollama)
}

export interface ProviderRuntimeConfig {
  apiKey?: string | null;
  baseUrl?: string;
}

export interface ChatCallOptions {
  model: string;
  systemInstruction?: string;
  temperature?: number;
  maxOutputTokens?: number;
  history: ChatMessage[];
  prompt: string;
  signal?: AbortSignal;
  safetySettings?: AISafetySettings; // only honored by adapters that support it (Gemini)
  samplers?: SamplerSettings; // each adapter forwards only the knobs its API accepts
  // When set, the adapter streams and calls this with the full text so far
  // after each chunk, so the UI can show the reply as it's written. The
  // returned ChatCallResult is still the complete text.
  onToken?: (textSoFar: string) => void;
  // Photos the user attached to this prompt (#48). Only sent to models that
  // can see them (see vision.ts); every adapter puts them on the last turn.
  promptImages?: NormalizedImage[];
  // How much a thinking model may think first (Settings -> Thinking). Each
  // adapter sends it the way its models take it, and only to those that do.
  thinking?: ThinkingLevel;
  // Lines that end the reply, such as "\nYou:": a model that starts writing
  // someone else's turn stops instead of spending tokens on it.
  stopSequences?: string[];
}

// For generateOnce: background calls (summaries, memory) think at the same level.
export interface OnceCallOptions {
  thinking?: ThinkingLevel;
  safetySettings?: AISafetySettings; // only honored by adapters that support it (Gemini)
}

export interface ChatCallResult {
  text: string;
  usage?: UsageInfo;
  finishReason?: string; // the provider's own stop reason, for the empty-reply error
}

// Web lookup and link reading (#270, #271): a search, or one page to read.
export interface WebLookupRequest {
  kind: "search" | "open";
  query: string; // what to look up, or the link to read
  signal?: AbortSignal;
}

export interface WebLookupResult {
  text: string; // what was found, in plain words; empty when nothing was
  sources?: { title?: string; url: string }[];
  usage?: UsageInfo;
}

// The one prompt both providers get, so a lookup reads the same either way.
export const UNREADABLE = "UNREADABLE";
export const webLookupPrompt = (request: WebLookupRequest): string =>
  request.kind === "search"
    ? `Look this up on the web and report what you find in a few plain sentences: facts only, with dates and numbers where they matter, and nothing you didn't find. If you find nothing useful, reply with exactly: ${UNREADABLE}\n\nLook up: ${request.query}`
    : `Read the page at ${request.query} and say what's on it in up to eight plain sentences: its title, the main points and any key facts. Report only what the page says. If you can't open it, reply with exactly: ${UNREADABLE}`;

export const cleanLookupText = (text: string): string => (text.includes(UNREADABLE) ? "" : text.trim());

export interface ModelOption {
  value: string;
  label: string;
}

// One character's reference photo(s), labeled by name - lets an adapter tell
// the model which face/appearance each reference image belongs to, so a
// group-room "picture of us together" request can actually place the right
// people rather than blending an unlabeled pile of images into one ambiguous
// subject. Gemini labels each image inline; Wan, OpenAI and fal flatten the
// groups (referenceImages.ts) and name them in the prompt.
export interface NamedReferenceImages {
  name: string;
  images: NormalizedImage[];
}

export interface ImageGenCallOptions {
  model: string;
  prompt: string;
  // ComfyUI only: draw with the 18+ workflow (comfyui/sceneRating.ts).
  adultWorkflow?: boolean;
  referenceImages?: NormalizedImage[];
  // Takes priority over `referenceImages` when present: one group per
  // character in the picture. Adapters that take a single list of images
  // flatten it with collectReferences (referenceImages.ts).
  referenceCharacters?: NamedReferenceImages[];
  signal?: AbortSignal;
  safetySettings?: AISafetySettings;
  // Gemini-only for now (Gemini 3.x image models' `imageConfig`) - other
  // adapters ignore these. imageSize: "1K" | "2K" | "4K" (model default is 1K
  // if omitted). aspectRatio: e.g. "1:1", "3:4", "16:9".
  imageSize?: string;
  aspectRatio?: string;
  // The replying character's seed, LoRA and reference mode (#40). Only the
  // local providers (ComfyUI here; SD WebUI has its own path) use it.
  localImageSettings?: LocalImageSettings;
  // The replying character's name. Never part of the prompt (hideNames.ts):
  // ComfyUI only uses it to find the LoRA named after their first name.
  characterName?: string;
  // The character's art style. ComfyUI uses it to pick the checkpoint and
  // FaceID strength set for that style; other adapters ignore it.
  artStyle?: ArtStyle;
  // fal's SDXL checkpoint and LoRAs from a character's preset, instead of
  // the ones in Settings (falLora.ts).
  falLora?: import("./falLora").FalLoraSettings;
  // ComfyUI only (2026-12-19): how this one picture is drawn.
  comfy?: ComfyDrawOptions;
}

// How ComfyUI draws one picture (2026-12-19). The app asks with stored
// pictures (ComfyDrawRequest: data: URLs or the app's own picture refs);
// generateImage reads them and the adapter gets them as image data.
export interface ComfyDrawRequest<Img = string> {
  // Start from this picture, redrawing only `denoise` of it: a series shot
  // drawn from the one before it.
  startFrom?: { image: Img; denoise: number };
  // Change this picture as the prompt says, with the edit workflow.
  edit?: { image: Img };
  // Leave out the workflow's upscale; it can be upscaled later.
  draft?: boolean;
  // The photos a face swap takes the face from, in place of the reference
  // photos (the character's "Use as face" pictures).
  faces?: Img[];
}

export type ComfyDrawOptions = ComfyDrawRequest<NormalizedImage>;

export interface ImageGenCallResult {
  images: string[]; // data: URLs, same shape the app already stores
  usage?: UsageInfo;
  // ComfyUI: the pictures came out without their upscale (a draft).
  draft?: boolean;
}

export interface ChatProviderAdapter {
  id: string;
  capabilities: ProviderCapabilities;
  // Full conversational call (threaded history + system instruction). Used both
  // for the actual chat reply and for the image-prompt-derivation step, which
  // needs the same context but a different prompt string.
  generateChat(opts: ChatCallOptions, config: ProviderRuntimeConfig): Promise<ChatCallResult>;
  // Bare one-shot call with no history - used for summarization/compression and
  // long-term memory extraction.
  generateOnce(
    prompt: string,
    model: string,
    config: ProviderRuntimeConfig,
    systemInstruction?: string,
    options?: OnceCallOptions
  ): Promise<ChatCallResult>;
  // Optional - providers that expose a "list models" API implement this so
  // Settings can offer a live-fetched dropdown instead of (or on top of)
  // PROVIDER_CHAT_MODELS' hardcoded fallback list.
  listModels?(config: ProviderRuntimeConfig): Promise<ModelOption[]>;
  // Optional - providers whose API can search the web and open pages itself
  // (Gemini's Google Search and URL context, Claude's web search and web
  // fetch). The app has no backend, so a browser can't fetch other sites;
  // this is the only way a character gets to look something up.
  webLookup?(request: WebLookupRequest, model: string, config: ProviderRuntimeConfig): Promise<WebLookupResult>;
}

export interface ImageProviderAdapter {
  id: string;
  capabilities: Pick<ProviderCapabilities, "requiresApiKey" | "requiresBaseUrl">;
  generateImage(opts: ImageGenCallOptions, config: ProviderRuntimeConfig): Promise<ImageGenCallResult>;
  // Optional - same idea as ChatProviderAdapter.listModels, for providers
  // whose image-capable models can be discovered via an API call instead of
  // only the PROVIDER_IMAGE_MODELS hardcoded fallback list.
  listModels?(config: ProviderRuntimeConfig): Promise<ModelOption[]>;
}

export interface VideoGenCallOptions {
  model: string;
  prompt: string;
  signal?: AbortSignal;
}

export interface VideoGenCallResult {
  videos: string[]; // data: URLs when convertible, otherwise the provider's (possibly temporary) URL
  usage?: UsageInfo;
}

export interface VideoProviderAdapter {
  id: string;
  capabilities: Pick<ProviderCapabilities, "requiresApiKey" | "requiresBaseUrl">;
  generateVideo(opts: VideoGenCallOptions, config: ProviderRuntimeConfig): Promise<VideoGenCallResult>;
}

// Thrown by an adapter when the provider itself withheld the reply (a safety
// filter, a policy block, a model-level refusal stop) rather than failing
// technically - lets the UI say "blocked, try again or switch model" instead
// of a generic error, and keeps nothing from being saved as a reply.
export class ContentBlockedError extends Error {
  constructor(providerLabel: string, reason: string) {
    super(`${providerLabel} blocked this reply (${reason}). Try regenerating, rephrasing, or switching to a model that allows this content.`);
    this.name = "ContentBlockedError";
  }
}
