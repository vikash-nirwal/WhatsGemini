import { SDImageParams } from "../../../types";

// Sampler names the SD WebUI (A1111/Forge) API accepts. The model picks one
// for the PARAMS block; anything else is dropped so the WebUI default applies
// instead of the request failing.
export const SD_SAMPLERS = [
  "Euler a", "Euler", "LMS", "Heun", "DPM2", "DPM2 a", "DPM++ 2S a", "DPM++ 2M", "DPM++ SDE", "DPM++ 2M SDE",
  "DPM++ 3M SDE", "DPM fast", "DPM adaptive", "LMS Karras", "DPM2 Karras", "DPM2 a Karras", "DPM++ 2S a Karras",
  "DPM++ 2M Karras", "DPM++ SDE Karras", "DPM++ 2M SDE Karras", "DPM++ 3M SDE Karras", "DDIM", "PLMS", "UniPC",
  "Restart", "LCM",
];

const toNumber = (value: unknown): number | undefined => {
  const n = typeof value === "string" ? Number(value.trim()) : value;
  return typeof n === "number" && Number.isFinite(n) ? n : undefined;
};

const clamp = (n: number, min: number, max: number) => Math.min(max, Math.max(min, n));

// Image sides: a multiple of 64 between 256 and 1536.
const side = (value: unknown): number | undefined => {
  const n = toNumber(value);
  return n === undefined ? undefined : clamp(Math.round(n / 64) * 64, 256, 1536);
};

// Generation params as the model wrote them (parsed JSON, so anything) cut
// down to what the WebUI can use: known keys only, numbers within the ranges
// the derivation prompt asks for, and a sampler it actually has.
export const sanitizeSdParams = (raw: unknown): SDImageParams => {
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return {};
  const input = raw as Record<string, unknown>;
  const params: SDImageParams = {};

  const width = side(input.width);
  const height = side(input.height);
  if (width !== undefined) params.width = width;
  if (height !== undefined) params.height = height;

  const steps = toNumber(input.steps);
  if (steps !== undefined) params.steps = clamp(Math.round(steps), 15, 40);

  const cfg = toNumber(input.cfg_scale);
  if (cfg !== undefined) params.cfg_scale = clamp(cfg, 1, 15);

  if (typeof input.sampler_name === "string") {
    const wanted = input.sampler_name.trim().toLowerCase();
    const sampler = SD_SAMPLERS.find((s) => s.toLowerCase() === wanted);
    if (sampler) params.sampler_name = sampler;
  }

  const seed = toNumber(input.seed);
  if (seed !== undefined && Number.isInteger(seed)) params.seed = seed;

  return params;
};
