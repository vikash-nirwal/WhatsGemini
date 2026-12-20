import { SamplerSettings } from "../../../types";
import { ChatMessage, UsageInfo } from "../types";
import { ChatCallOptions, ChatCallResult, ChatProviderAdapter, ContentBlockedError, ModelOption, ProviderRuntimeConfig } from "./types";
import { readSseStream } from "./sse";
import { ThinkingLevel, THINKING_HEADROOM, openAiReasoningEffort } from "../utils/thinking";

// `top_k` isn't part of OpenAI's own API (it rejects unknown params), but
// these OpenAI-compatible backends accept it.
const ACCEPTS_TOP_K = new Set(["ollama", "qwen", "openrouter"]);
// Providers documented to honor `stream_options.include_usage` - the only way
// a streamed Chat Completions response reports token usage. Others may still
// send usage on their final chunk unprompted, which is picked up either way.
const ACCEPTS_STREAM_USAGE = new Set(["openai", "deepseek", "qwen"]);

// OpenAI's reasoning models (o-series, gpt-5*) take `max_completion_tokens`
// in place of `max_tokens`, and reject temperature, top_p, penalties and
// `stop`. Only OpenAI's own endpoint is matched: routers like OpenRouter
// translate the classic params themselves.
export const isOpenAiReasoningModel = (providerId: string, model: string): boolean =>
  providerId === "openai" && /^(?:o\d|gpt-5)/i.test(model);

// DeepSeek (V4, 2026-12): every model thinks unless told not to, and while
// it thinks, temperature is ignored and the reply waits behind the
// reasoning. Roleplay rarely needs it and loses the character's voice
// without temperature, so the app's two lowest levels (low is the default)
// switch it off; medium and high think at DeepSeek's low and high effort;
// auto leaves DeepSeek's default. deepseek-reasoner is named for thinking,
// so it's left alone.
export const deepseekThinking = (model: string, level: ThinkingLevel | undefined): Record<string, unknown> => {
  if (/reasoner/i.test(model) || !level || level === "auto") return {};
  if (level === "minimal" || level === "low") return { thinking: { type: "disabled" } };
  return { thinking: { type: "enabled" }, reasoning_effort: level === "medium" ? "low" : "high" };
};
const deepseekThinks = (model: string, level: ThinkingLevel | undefined): boolean =>
  /reasoner/i.test(model) || !level || level === "auto" || level === "medium" || level === "high";

// How many stop sequences each takes: DeepSeek 16, OpenAI's format 4. A group
// chat stops on each other member's name, so more of them hold.
const maxStops = (providerId: string): number => (providerId === "deepseek" ? 16 : 4);

// Kimi and GLM take 0 to 1. DeepSeek takes up to 2, but with thinking off
// deepseek-flash fixes top_p at 1, so nothing trims the unlikely words, and
// above 1 its replies came apart into words from any script (the user's
// report, 2026-12-20). A value saved from the old 0-2 slider is capped too.
const TEMPERATURE_MAX: Record<string, number> = { kimi: 1, glm: 1, deepseek: 1 };
const capTemperature = (providerId: string, temperature: number | undefined): number | undefined =>
  temperature != null && TEMPERATURE_MAX[providerId] != null ? Math.min(TEMPERATURE_MAX[providerId], temperature) : temperature;

const samplerParams = (def: OpenAiCompatibleProviderDef, samplers?: SamplerSettings): Record<string, number> => {
  const params: Record<string, number> = {};
  if (!samplers) return params;
  if (samplers.topP != null) params.top_p = samplers.topP;
  if (samplers.topK != null && ACCEPTS_TOP_K.has(def.id)) params.top_k = samplers.topK;
  if (samplers.frequencyPenalty) params.frequency_penalty = samplers.frequencyPenalty;
  if (samplers.presencePenalty) params.presence_penalty = samplers.presencePenalty;
  return params;
};

// Covers every provider that speaks OpenAI's Chat Completions wire format:
// OpenAI itself, DeepSeek, Qwen (via DashScope's compatible-mode endpoint),
// Kimi/Moonshot, and Ollama (via its /v1 endpoint). One factory, parameterized
// by base URL / auth / whether a key is required, replaces five bespoke adapters.
export interface OpenAiCompatibleProviderDef {
  id: string;
  label: string;
  defaultBaseUrl: string;
  requiresApiKey: boolean;
}

type OpenAiContentPart = { type: "text"; text: string } | { type: "image_url"; image_url: { url: string } };

interface OpenAiChatMessage {
  role: "system" | "user" | "assistant";
  content: string | OpenAiContentPart[];
}

const toOpenAiRole = (role: ChatMessage["role"]): "system" | "user" | "assistant" =>
  role === "assistant" ? "assistant" : role === "system" ? "system" : "user";

const toOpenAiMessages = (opts: ChatCallOptions): OpenAiChatMessage[] => {
  const messages: OpenAiChatMessage[] = [];
  if (opts.systemInstruction) messages.push({ role: "system", content: opts.systemInstruction });
  for (const m of opts.history) {
    messages.push({ role: toOpenAiRole(m.role), content: m.text || " " });
  }
  // Attached photos (#48) go as content parts, the format OpenAI, OpenRouter,
  // Ollama and the other compatible APIs share.
  messages.push({
    role: "user",
    content: opts.promptImages && opts.promptImages.length > 0
      ? [...opts.promptImages.map((img): OpenAiContentPart => ({ type: "image_url", image_url: { url: `data:${img.mimeType};base64,${img.data}` } })), { type: "text", text: opts.prompt }]
      : opts.prompt,
  });
  return messages;
};

interface OpenAiUsage {
  prompt_tokens?: number;
  completion_tokens?: number;
  total_tokens?: number;
  prompt_tokens_details?: { cached_tokens?: number }; // OpenAI, OpenRouter, Qwen
  prompt_cache_hit_tokens?: number; // DeepSeek
}

const normalizeUsage = (usage?: OpenAiUsage): UsageInfo | undefined => {
  if (!usage) return undefined;
  const inputTokens = usage.prompt_tokens || 0;
  const outputTokens = usage.completion_tokens || 0;
  const cachedInputTokens = usage.prompt_tokens_details?.cached_tokens || usage.prompt_cache_hit_tokens || 0;
  return {
    inputTokens, outputTokens, totalTokens: usage.total_tokens || inputTokens + outputTokens,
    ...(cachedInputTokens ? { cachedInputTokens } : {}),
  };
};

const buildHeaders = (def: OpenAiCompatibleProviderDef, apiKey?: string | null): Record<string, string> => {
  const headers: Record<string, string> = { "Content-Type": "application/json" };
  if (apiKey) headers["Authorization"] = `Bearer ${apiKey}`;
  return headers;
};

const extractErrorMessage = async (response: Response): Promise<string> => {
  try {
    const body = await response.json();
    return body?.error?.message || body?.message || `${response.status} ${response.statusText}`;
  } catch {
    return `${response.status} ${response.statusText}`;
  }
};

const chatCompletions = async (
  def: OpenAiCompatibleProviderDef,
  messages: OpenAiChatMessage[],
  model: string,
  config: ProviderRuntimeConfig,
  extra: { temperature?: number; maxOutputTokens?: number; signal?: AbortSignal; samplers?: SamplerSettings; stopSequences?: string[]; thinking?: ThinkingLevel; onToken?: (textSoFar: string) => void }
): Promise<ChatCallResult> => {
  if (def.requiresApiKey && !config.apiKey) {
    throw new Error(`An API key is required for ${def.label}.`);
  }

  const stream = Boolean(extra.onToken);
  const baseUrl = (config.baseUrl || def.defaultBaseUrl).replace(/\/$/, "");
  const reasoning = isOpenAiReasoningModel(def.id, model);
  const effort = reasoning && extra.thinking ? openAiReasoningEffort(model, extra.thinking) : undefined;
  const response = await fetch(`${baseUrl}/chat/completions`, {
    method: "POST",
    headers: buildHeaders(def, config.apiKey),
    body: JSON.stringify({
      model,
      messages,
      ...(reasoning
        ? {
          // Reasoning shares max_completion_tokens with the reply, so the
          // thinking level's headroom goes on top of the reply's budget.
          max_completion_tokens: extra.maxOutputTokens && extra.thinking ? extra.maxOutputTokens + THINKING_HEADROOM[extra.thinking] : extra.maxOutputTokens,
          ...(effort ? { reasoning_effort: effort } : {}),
        }
        : def.id === "deepseek"
          ? {
            temperature: capTemperature(def.id, extra.temperature),
            // Its reasoning shares max_tokens with the reply, like OpenAI's.
            max_tokens: extra.maxOutputTokens && deepseekThinks(model, extra.thinking) ? extra.maxOutputTokens + THINKING_HEADROOM[extra.thinking || "auto"] : extra.maxOutputTokens,
            ...(extra.samplers?.topP != null ? { top_p: extra.samplers.topP } : {}),
            ...deepseekThinking(model, extra.thinking),
          }
          : { temperature: capTemperature(def.id, extra.temperature), max_tokens: extra.maxOutputTokens, ...samplerParams(def, extra.samplers) }),
      ...(extra.stopSequences?.length && !reasoning ? { stop: extra.stopSequences.slice(0, maxStops(def.id)) } : {}),
      stream,
      ...(stream && ACCEPTS_STREAM_USAGE.has(def.id) ? { stream_options: { include_usage: true } } : {}),
    }),
    signal: extra.signal,
  });

  if (!response.ok) {
    throw new Error(`${def.label} error: ${await extractErrorMessage(response)}`);
  }

  if (stream) {
    let text = "";
    let usage: OpenAiUsage | undefined;
    let finishReason: string | undefined;
    await readSseStream(response, (data) => {
      let chunk: any;
      try {
        chunk = JSON.parse(data);
      } catch (e) {
        console.warn(`Could not parse ${def.label} stream chunk:`, e);
        return;
      }
      // Some routers (OpenRouter) report upstream/moderation failures as an
      // error object mid-stream, after the 200 response has already started.
      if (chunk?.error) throw new Error(`${def.label} error: ${chunk.error.message || "stream error"}`);
      finishReason = chunk?.choices?.[0]?.finish_reason || finishReason;
      const delta = chunk?.choices?.[0]?.delta?.content;
      if (typeof delta === "string" && delta) {
        text += delta;
        extra.onToken?.(text);
      }
      if (chunk?.usage) usage = chunk.usage;
    }, extra.signal);
    if (finishReason === "content_filter" && !text.trim()) throw new ContentBlockedError(def.label, "content_filter");
    return { text: text.trim(), usage: normalizeUsage(usage), finishReason };
  }

  const data = await response.json();
  const text = data?.choices?.[0]?.message?.content || "";
  if (data?.choices?.[0]?.finish_reason === "content_filter" && !text.trim()) throw new ContentBlockedError(def.label, "content_filter");
  return { text: text.trim(), usage: normalizeUsage(data?.usage), finishReason: data?.choices?.[0]?.finish_reason };
};

// GET .../models is the one part of the OpenAI wire format DeepSeek, Qwen and
// Kimi all implement identically (`{ data: [{ id: "..." }, ...] }`), so this
// generic call gives every provider built from this factory a live model
// list for free - same idea as Gemini's models.list fetch in SettingsPage,
// just against the OpenAI-shaped endpoint instead of Google's.
const listModels = async (def: OpenAiCompatibleProviderDef, config: ProviderRuntimeConfig): Promise<ModelOption[]> => {
  if (def.requiresApiKey && !config.apiKey) {
    throw new Error(`An API key is required for ${def.label}.`);
  }

  const baseUrl = (config.baseUrl || def.defaultBaseUrl).replace(/\/$/, "");
  const response = await fetch(`${baseUrl}/models`, { headers: buildHeaders(def, config.apiKey) });
  if (!response.ok) {
    throw new Error(`${def.label} error: ${await extractErrorMessage(response)}`);
  }

  const data = await response.json();
  const list: any[] = data?.data || [];
  return list
    .map((m) => ({ value: m.id as string, label: m.id as string }))
    .filter((m) => !!m.value)
    .sort((a, b) => a.value.localeCompare(b.value));
};

export const createOpenAiCompatibleAdapter = (def: OpenAiCompatibleProviderDef): ChatProviderAdapter => ({
  id: def.id,
  capabilities: { supportsImageGen: false, requiresApiKey: def.requiresApiKey, requiresBaseUrl: def.id === "ollama" },
  generateChat: (opts, config) =>
    chatCompletions(def, toOpenAiMessages(opts), opts.model, config, {
      temperature: opts.temperature,
      maxOutputTokens: opts.maxOutputTokens,
      signal: opts.signal,
      samplers: opts.samplers,
      stopSequences: opts.stopSequences,
      thinking: opts.thinking,
      onToken: opts.onToken,
    }),
  generateOnce: (prompt, model, config, systemInstruction, options) => {
    const messages: OpenAiChatMessage[] = [];
    if (systemInstruction) messages.push({ role: "system", content: systemInstruction });
    messages.push({ role: "user", content: prompt });
    return chatCompletions(def, messages, model, config, { thinking: options?.thinking });
  },
  listModels: (config) => listModels(def, config),
});
