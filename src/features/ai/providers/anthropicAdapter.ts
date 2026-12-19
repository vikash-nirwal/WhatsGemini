import { ChatMessage, NormalizedImage, UsageInfo } from "../types";
import { ChatCallOptions, ChatCallResult, ChatProviderAdapter, ContentBlockedError, OnceCallOptions, ProviderRuntimeConfig, WebLookupRequest, WebLookupResult, cleanLookupText, webLookupPrompt } from "./types";
import { readSseStream } from "./sse";
import { ThinkingLevel, THINKING_HEADROOM, claudeEffort, claudeThinksByDefault } from "../utils/thinking";

// Anthropic's Messages API is the only requested provider that isn't OpenAI-Chat-
// Completions-shaped: auth is x-api-key (not Bearer), `system` is a top-level
// field rather than a message, and it requires an explicit opt-in header to be
// called directly from a browser (this app is a pure client-side SPA with no
// backend proxy, so without this header every request looks like a CORS failure).
const ANTHROPIC_BASE_URL = "https://api.anthropic.com/v1";
const ANTHROPIC_VERSION = "2023-06-01";

type AnthropicBlock =
  | { type: "text"; text: string; cache_control?: { type: "ephemeral" } }
  | { type: "image"; source: { type: "base64"; media_type: string; data: string } };

interface AnthropicMessage {
  role: "user" | "assistant";
  content: string | AnthropicBlock[];
}

// Prompt caching: one breakpoint on the system prompt and one on the last
// history message, so each turn reads the character card and the
// conversation so far from cache (billed at a tenth of the input price)
// and pays full price only for the new message. A prompt shorter than the
// model's minimum cacheable length just isn't cached; that's no error.
const cachedText = (text: string): AnthropicBlock[] => [{ type: "text", text, cache_control: { type: "ephemeral" } }];

export const withHistoryBreakpoint = (messages: AnthropicMessage[]): AnthropicMessage[] => {
  if (messages.length < 2) return messages;
  const i = messages.length - 2; // the last message before the new turn
  const target = messages[i].content;
  if (typeof target !== "string") return messages;
  return messages.map((m, j) => (j === i ? { ...m, content: cachedText(target) } : m));
};

// Stands in for your side when a chat opens on the character's greeting:
// the Messages API wants the first message to be the user's.
export const CONVERSATION_START_PLACEHOLDER = "(The conversation begins.)";

// Whitespace-only text is rejected outright, so empty turns are dropped
// rather than padded. Two turns in a row from one side are fine: the API
// joins them.
export const toAnthropicMessages = (history: ChatMessage[], prompt: string, images?: NormalizedImage[]): AnthropicMessage[] => {
  const messages: AnthropicMessage[] = history
    .filter((m) => m.role !== "system" && m.text?.trim())
    .map((m) => ({ role: m.role === "assistant" ? "assistant" : "user", content: m.text }));
  if (messages[0]?.role === "assistant") messages.unshift({ role: "user", content: CONVERSATION_START_PLACEHOLDER });
  const text = prompt.trim() ? prompt : "Continue.";
  // Attached photos (#48) go first in the last turn, as Anthropic recommends.
  messages.push({
    role: "user",
    content: images && images.length > 0
      ? [...images.map((img): AnthropicBlock => ({ type: "image", source: { type: "base64", media_type: img.mimeType, data: img.data } })), { type: "text", text }]
      : text,
  });
  return messages;
};

// Claude Opus 4.7 and later, Sonnet 5 and later, Haiku 5.5 and the Fable
// line reject temperature, top_p and top_k (non-default values, on some).
// Only the 4.6-and-earlier generations get them; an unknown id is taken to
// be newer and gets none.
export const acceptsSamplingParams = (model: string): boolean => {
  if (/^claude-(?:instant|2|3)/.test(model)) return true;
  const match = model.match(/^claude-(?:opus|sonnet|haiku)-(\d+)(?:-(\d{1,2}))?(?:-\d{8})?$/);
  if (!match) return false;
  const major = Number(match[1]);
  const minor = match[2] ? Number(match[2]) : 0;
  return major < 4 || (major === 4 && minor <= 6);
};

interface AnthropicUsage {
  input_tokens?: number;
  output_tokens?: number;
  cache_read_input_tokens?: number;
  cache_creation_input_tokens?: number;
}

// Anthropic's input_tokens counts only the uncached part; cache reads and
// writes come separately and are folded back in here.
const normalizeUsage = (usage?: AnthropicUsage): UsageInfo | undefined => {
  if (!usage) return undefined;
  const cachedInputTokens = usage.cache_read_input_tokens || 0;
  const cacheWriteTokens = usage.cache_creation_input_tokens || 0;
  const inputTokens = (usage.input_tokens || 0) + cachedInputTokens + cacheWriteTokens;
  const outputTokens = usage.output_tokens || 0;
  return {
    inputTokens, outputTokens, totalTokens: inputTokens + outputTokens,
    ...(cachedInputTokens ? { cachedInputTokens } : {}),
    ...(cacheWriteTokens ? { cacheWriteTokens } : {}),
  };
};

const extractErrorMessage = async (response: Response): Promise<string> => {
  try {
    const body = await response.json();
    return body?.error?.message || `${response.status} ${response.statusText}`;
  } catch {
    return `${response.status} ${response.statusText}`;
  }
};

const messagesCall = async (
  messages: AnthropicMessage[],
  model: string,
  config: ProviderRuntimeConfig,
  extra: { systemInstruction?: string; cache?: boolean; temperature?: number; maxOutputTokens?: number; signal?: AbortSignal; topK?: number; stopSequences?: string[]; thinking?: ThinkingLevel; onToken?: (textSoFar: string) => void }
): Promise<ChatCallResult> => {
  if (!config.apiKey) throw new Error("An Anthropic API key is required.");
  const stream = Boolean(extra.onToken);
  // Claude 5.x and Fable think by default, inside max_tokens: the effort
  // level keeps that in check, and its headroom keeps thinking from using
  // up the reply's budget and leaving an empty reply.
  const thinks = Boolean(extra.thinking) && claudeThinksByDefault(model);
  const effort = thinks ? claudeEffort(extra.thinking!) : undefined;
  const maxTokens = (extra.maxOutputTokens || 4096) + (thinks ? THINKING_HEADROOM[extra.thinking!] : 0);

  const response = await fetch(`${ANTHROPIC_BASE_URL}/messages`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "x-api-key": config.apiKey,
      "anthropic-version": ANTHROPIC_VERSION,
      "anthropic-dangerous-direct-browser-access": "true",
    },
    body: JSON.stringify({
      model,
      messages: extra.cache ? withHistoryBreakpoint(messages) : messages,
      system: extra.cache && extra.systemInstruction ? cachedText(extra.systemInstruction) : extra.systemInstruction,
      max_tokens: maxTokens,
      ...(effort ? { output_config: { effort } } : {}),
      // top_k only: Anthropic has no frequency/presence penalties, and the
      // models that still take sampling reject temperature and top_p together.
      ...(acceptsSamplingParams(model)
        // Claude takes 0 to 1; a value set for DeepSeek (up to 2) is capped.
        ? { temperature: extra.temperature != null ? Math.min(1, extra.temperature) : undefined, ...(extra.topK != null ? { top_k: extra.topK } : {}) }
        : {}),
      ...(extra.stopSequences?.length ? { stop_sequences: extra.stopSequences } : {}),
      ...(stream ? { stream: true } : {}),
    }),
    signal: extra.signal,
  });

  if (!response.ok) {
    throw new Error(`Anthropic error: ${await extractErrorMessage(response)}`);
  }

  if (stream) {
    let text = "";
    let stopReason: string | undefined;
    const usage: AnthropicUsage = {};
    await readSseStream(response, (data) => {
      try {
        const event = JSON.parse(data);
        if (event.type === "content_block_delta" && event.delta?.type === "text_delta") {
          text += event.delta.text || "";
          extra.onToken?.(text);
        } else if (event.type === "message_start" && event.message?.usage) {
          Object.assign(usage, event.message.usage);
        } else if (event.type === "message_delta") {
          if (event.usage) usage.output_tokens = event.usage.output_tokens;
          if (event.delta?.stop_reason) stopReason = event.delta.stop_reason;
        } else if (event.type === "error") {
          throw new Error(`Anthropic error: ${event.error?.message || "stream error"}`);
        }
      } catch (e) {
        if (e instanceof Error && e.message.startsWith("Anthropic error")) throw e;
        console.warn("Could not parse Anthropic stream event:", e);
      }
    }, extra.signal);
    // "refusal" is the stop reason Claude's own safety classifiers report.
    if (stopReason === "refusal" && !text.trim()) throw new ContentBlockedError("Anthropic", "refusal");
    return { text: text.trim(), usage: normalizeUsage(usage), finishReason: stopReason };
  }

  const data = await response.json();
  const text = (data?.content || [])
    .filter((block: { type: string }) => block.type === "text")
    .map((block: { text: string }) => block.text)
    .join("");

  if (data?.stop_reason === "refusal" && !text.trim()) throw new ContentBlockedError("Anthropic", "refusal");
  return { text: text.trim(), usage: normalizeUsage(data?.usage), finishReason: data?.stop_reason };
};

const generateChat = (opts: ChatCallOptions, config: ProviderRuntimeConfig): Promise<ChatCallResult> =>
  messagesCall(toAnthropicMessages(opts.history, opts.prompt, opts.promptImages), opts.model, config, {
    systemInstruction: opts.systemInstruction,
    temperature: opts.temperature,
    maxOutputTokens: opts.maxOutputTokens,
    signal: opts.signal,
    topK: opts.samplers?.topK,
    stopSequences: opts.stopSequences,
    thinking: opts.thinking,
    onToken: opts.onToken,
    // Only a conversation repeats from turn to turn, so only it is cached.
    cache: opts.history.length > 0,
  });

const generateOnce = (
  prompt: string,
  model: string,
  config: ProviderRuntimeConfig,
  systemInstruction?: string,
  options?: OnceCallOptions
): Promise<ChatCallResult> =>
  messagesCall([{ role: "user", content: prompt }], model, config, { systemInstruction, thinking: options?.thinking });

// Web lookup and link reading (#270, #271): Claude's web search and web
// fetch tools, which Anthropic runs. Newer models take the 2026 versions;
// older ones answer 400 to those, so the basic versions are tried next.
const WEB_TOOLS = {
  search: ["web_search_20260209", "web_search_20250305"],
  open: ["web_fetch_20260209", "web_fetch_20250910"],
} as const;
const LOOKUP_MAX_TOKENS = 2048;
// A long search can pause the turn; it's sent back to carry on, a few times.
const MAX_RESUMES = 3;

interface LookupBlock {
  type: string;
  text?: string;
  content?: unknown;
}

export const lookupSources = (blocks: LookupBlock[]): { title?: string; url: string }[] => {
  const sources: { title?: string; url: string }[] = [];
  for (const block of blocks) {
    // A failed search carries an error object here, not a list.
    if (block.type !== "web_search_tool_result" || !Array.isArray(block.content)) continue;
    for (const hit of block.content as { type?: string; url?: string; title?: string }[]) {
      if (hit?.type === "web_search_result" && hit.url && !sources.some((s) => s.url === hit.url)) sources.push({ url: hit.url, title: hit.title });
    }
  }
  return sources;
};

const webLookup = async (request: WebLookupRequest, model: string, config: ProviderRuntimeConfig): Promise<WebLookupResult> => {
  if (!config.apiKey) throw new Error("An Anthropic API key is required.");
  const apiKey = config.apiKey;
  const call = (tool: string, messages: unknown[]) =>
    fetch(`${ANTHROPIC_BASE_URL}/messages`, {
      method: "POST",
      headers: { "Content-Type": "application/json", "x-api-key": apiKey, "anthropic-version": ANTHROPIC_VERSION, "anthropic-dangerous-direct-browser-access": "true" },
      body: JSON.stringify({
        model,
        max_tokens: LOOKUP_MAX_TOKENS,
        messages,
        tools: [request.kind === "search" ? { type: tool, name: "web_search", max_uses: 3 } : { type: tool, name: "web_fetch", max_uses: 1, max_content_tokens: 8000 }],
      }),
      signal: request.signal,
    });

  const messages: unknown[] = [{ role: "user", content: webLookupPrompt(request) }];
  const blocks: LookupBlock[] = [];
  const usage: AnthropicUsage = { input_tokens: 0, output_tokens: 0 };
  let tool: string = WEB_TOOLS[request.kind][0];
  for (let turn = 0; turn <= MAX_RESUMES; turn++) {
    let response = await call(tool, messages);
    if (response.status === 400 && turn === 0) {
      tool = WEB_TOOLS[request.kind][1];
      response = await call(tool, messages);
    }
    if (!response.ok) throw new Error(`Anthropic error: ${await extractErrorMessage(response)}`);
    const data = await response.json();
    const content = (data?.content || []) as LookupBlock[];
    blocks.push(...content);
    usage.input_tokens = (usage.input_tokens || 0) + (data?.usage?.input_tokens || 0);
    usage.output_tokens = (usage.output_tokens || 0) + (data?.usage?.output_tokens || 0);
    if (data?.stop_reason !== "pause_turn") break;
    messages.push({ role: "assistant", content });
  }
  // The answer is the text after the last tool result: what comes before
  // is Claude saying what it's about to look up.
  const lastResult = blocks.map((b) => b.type).lastIndexOf(request.kind === "search" ? "web_search_tool_result" : "web_fetch_tool_result");
  const text = blocks.slice(lastResult + 1).filter((b) => b.type === "text").map((b) => b.text || "").join("");
  const sources = lookupSources(blocks);
  return { text: cleanLookupText(text), sources: sources.length > 0 ? sources : undefined, usage: normalizeUsage(usage) };
};

export const anthropicAdapter: ChatProviderAdapter = {
  id: "anthropic",
  capabilities: { supportsImageGen: false, requiresApiKey: true, requiresBaseUrl: false },
  generateChat,
  generateOnce,
  webLookup,
};
