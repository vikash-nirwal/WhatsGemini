import { normalizeServerUrl } from "./client";

// The user's auto-LoRA list (2026-12-19). Their CLIPTextEncodeAutoLoras node
// loads a LoRA when the prompt contains one of its keywords, so a prompt
// that says "she takes him in her mouth" where the list says "blowjob" never
// gets the LoRA. The node serves the list at /whatsgemini/auto_loras; it's
// kept here so the prompt writer, which runs synchronously, can be told the
// words to use.

export interface AutoLora {
  file: string;
  keywords: string[];
  group?: string | null;
}

export const LS_AUTO_LORAS = "comfyui_auto_loras";
const REFRESH_MS = 10 * 60_000;

const clean = (raw: unknown): AutoLora[] => {
  const list = (raw && typeof raw === "object" && Array.isArray((raw as { loras?: unknown }).loras) ? (raw as { loras: unknown[] }).loras : []) as Partial<AutoLora>[];
  return list
    .filter((l) => typeof l?.file === "string")
    .map((l) => ({ file: l.file as string, keywords: (Array.isArray(l.keywords) ? l.keywords : []).filter((k): k is string => typeof k === "string" && k.trim() !== ""), group: l.group ?? null }));
};

export const loadAutoLoras = (): AutoLora[] => {
  try {
    return clean(JSON.parse(localStorage.getItem(LS_AUTO_LORAS) || "{}"));
  } catch {
    return [];
  }
};

let lastTry: { url: string; at: number } | undefined;

// Fetches the list again at most every ten minutes per server. A server
// without the route (an older node, or no node) leaves what's kept.
export const refreshAutoLoras = async (serverUrl: string, { force = false } = {}): Promise<AutoLora[]> => {
  const url = normalizeServerUrl(serverUrl);
  if (!force && lastTry && lastTry.url === url && Date.now() - lastTry.at < REFRESH_MS) return loadAutoLoras();
  lastTry = { url, at: Date.now() };
  try {
    const response = await fetch(`${url}/whatsgemini/auto_loras`);
    if (!response.ok) return loadAutoLoras();
    const data = await response.json();
    localStorage.setItem(LS_AUTO_LORAS, JSON.stringify({ loras: clean(data) }));
  } catch {
    // Unreachable: keep the last list.
  }
  return loadAutoLoras();
};

// A friendly name for a LoRA in the guide: its file name, tidied.
const nameOf = (file: string) => file.replace(/\.(safetensors|pt|ckpt)$/i, "").replace(/[_-]+/g, " ").trim();

// The prompt writer's note: for each LoRA with keywords, the words that
// load it. Up to six words each, to keep the note short; the first ones in
// the list are the plainest.
export const autoLoraGuide = (loras: AutoLora[], adult: boolean): string => {
  const withWords = loras.filter((l) => l.keywords.length > 0);
  if (!withWords.length) return "";
  const lines = withWords.map((l) => `${l.keywords.slice(0, 6).map((k) => `"${k}"`).join(", ")} (${nameOf(l.file)})`);
  return [
    "This workflow adds extra models (LoRAs) when the prompt uses certain words.",
    `When the picture shows one of these things, use one of its words exactly as written: ${lines.join("; ")}.`,
    "Use only the ones that really fit what the picture shows.",
    adult ? "" : "Leave out any that are explicit; this picture isn't.",
  ].filter(Boolean).join(" ");
};
