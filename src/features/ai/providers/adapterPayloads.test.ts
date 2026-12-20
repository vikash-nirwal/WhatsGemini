import { acceptsSamplingParams, anthropicAdapter, CONVERSATION_START_PLACEHOLDER } from "./anthropicAdapter";
import { createOpenAiCompatibleAdapter, isOpenAiReasoningModel } from "./openaiCompatibleAdapter";
import { acceptsOffThreshold, formatSafetySettings, normalizeUsage as geminiUsage, thinkingFor } from "./geminiAdapter";
import { ChatMessage } from "../types";

// The Gemini SDK isn't loaded in tests; its enums are plain strings.
jest.mock("@google/genai", () => ({
  GoogleGenAI: class {},
  HarmCategory: { HARM_CATEGORY_HARASSMENT: "HARASSMENT", HARM_CATEGORY_HATE_SPEECH: "HATE", HARM_CATEGORY_SEXUALLY_EXPLICIT: "SEXUAL", HARM_CATEGORY_DANGEROUS_CONTENT: "DANGEROUS" },
  HarmBlockThreshold: { OFF: "OFF", BLOCK_NONE: "BLOCK_NONE" },
}));

// What each adapter puts on the wire (2026-12-17): newer models reject
// parameters older ones took, so these pin down who gets what.

const okJson = (body: unknown) => ({ ok: true, status: 200, json: async () => body }) as unknown as Response;
let sent: Record<string, any>[] = [];

beforeEach(() => {
  sent = [];
  global.fetch = jest.fn(async (_url: unknown, init?: RequestInit) => {
    sent.push(JSON.parse(String(init?.body)));
    return okJson({
      content: [{ type: "text", text: "Hi." }],
      usage: { input_tokens: 10, output_tokens: 5, cache_read_input_tokens: 900, cache_creation_input_tokens: 100 },
      choices: [{ message: { content: "Hi." } }],
    });
  }) as unknown as typeof fetch;
});

const history: ChatMessage[] = [
  { role: "assistant", text: "Hello there." },
  { role: "user", text: "Hi!" },
  { role: "assistant", text: "   " },
  { role: "assistant", text: "How are you?" },
];

describe("Claude", () => {
  it("only sends temperature and top_k to models from 4.6 back", () => {
    expect(acceptsSamplingParams("claude-sonnet-4-6")).toBe(true);
    expect(acceptsSamplingParams("claude-haiku-4-5")).toBe(true);
    expect(acceptsSamplingParams("claude-opus-4-1")).toBe(true);
    expect(acceptsSamplingParams("claude-opus-4-7")).toBe(false);
    expect(acceptsSamplingParams("claude-sonnet-5-5")).toBe(false);
    expect(acceptsSamplingParams("claude-haiku-5-5")).toBe(false);
    expect(acceptsSamplingParams("claude-fable-5-2")).toBe(false);
    expect(acceptsSamplingParams("something-new")).toBe(false);
  });

  it("caches the system prompt and history, thinks at the chosen effort, and stops on your name", async () => {
    const result = await anthropicAdapter.generateChat(
      { model: "claude-opus-5-5", systemInstruction: "You are Aria.", temperature: 0.9, maxOutputTokens: 500, history, prompt: "Tell me more.", samplers: { topK: 40 }, thinking: "low", stopSequences: ["\nSam:"] },
      { apiKey: "k" }
    );
    const body = sent[0];
    expect(body.system).toEqual([{ type: "text", text: "You are Aria.", cache_control: { type: "ephemeral" } }]);
    // Opens on your side, drops the blank turn, and marks the last message before the new one.
    expect(body.messages[0]).toEqual({ role: "user", content: CONVERSATION_START_PLACEHOLDER });
    expect(body.messages).toHaveLength(5);
    expect(body.messages[3].content).toEqual([{ type: "text", text: "How are you?", cache_control: { type: "ephemeral" } }]);
    expect(body.messages[4]).toEqual({ role: "user", content: "Tell me more." });
    expect(body.temperature).toBeUndefined();
    expect(body.top_k).toBeUndefined();
    expect(body.output_config).toEqual({ effort: "low" });
    expect(body.max_tokens).toBe(500 + 1024);
    expect(body.stop_sequences).toEqual(["\nSam:"]);
    // Cache reads and writes count as input, and are reported apart.
    expect(result.usage).toEqual({ inputTokens: 1010, outputTokens: 5, totalTokens: 1015, cachedInputTokens: 900, cacheWriteTokens: 100 });
  });

  it("leaves 4.x thinking alone and sends it sampling", async () => {
    await anthropicAdapter.generateChat({ model: "claude-sonnet-4-5", temperature: 0.7, maxOutputTokens: 500, history: [], prompt: "Hi", thinking: "high" }, { apiKey: "k" });
    expect(sent[0].output_config).toBeUndefined();
    expect(sent[0].max_tokens).toBe(500);
    expect(sent[0].temperature).toBe(0.7);
  });

  it("doesn't cache one-off calls", async () => {
    await anthropicAdapter.generateOnce("Summarise this.", "claude-haiku-5-5", { apiKey: "k" }, "You keep notes.");
    expect(sent[0].system).toBe("You keep notes.");
  });
});

describe("OpenAI and compatible", () => {
  const openai = createOpenAiCompatibleAdapter({ id: "openai", label: "OpenAI", defaultBaseUrl: "https://api.openai.com/v1", requiresApiKey: true });
  const deepseek = createOpenAiCompatibleAdapter({ id: "deepseek", label: "DeepSeek", defaultBaseUrl: "https://api.deepseek.com/v1", requiresApiKey: true });

  it("knows OpenAI's reasoning models", () => {
    expect(isOpenAiReasoningModel("openai", "o4-mini")).toBe(true);
    expect(isOpenAiReasoningModel("openai", "gpt-5-mini")).toBe(true);
    expect(isOpenAiReasoningModel("openai", "gpt-4.1")).toBe(false);
    expect(isOpenAiReasoningModel("openrouter", "openai/o4-mini")).toBe(false);
  });

  it("sends a reasoning model max_completion_tokens and effort, and nothing it rejects", async () => {
    await openai.generateChat({ model: "o4-mini", temperature: 0.8, maxOutputTokens: 400, history: [], prompt: "Hi", samplers: { topP: 0.9 }, thinking: "medium", stopSequences: ["\nSam:"] }, { apiKey: "k" });
    const body = sent[0];
    expect(body.max_completion_tokens).toBe(400 + 4096);
    expect(body.reasoning_effort).toBe("medium");
    expect(body.max_tokens).toBeUndefined();
    expect(body.temperature).toBeUndefined();
    expect(body.top_p).toBeUndefined();
    expect(body.stop).toBeUndefined();
  });

  it("sends other models the classic params, with at most four stops", async () => {
    await openai.generateChat({ model: "gpt-4.1", temperature: 0.8, maxOutputTokens: 400, history: [], prompt: "Hi", thinking: "low", stopSequences: ["\na:", "\nb:", "\nc:", "\nd:", "\ne:"] }, { apiKey: "k" });
    const body = sent[0];
    expect(body.max_tokens).toBe(400);
    expect(body.temperature).toBe(0.8);
    expect(body.reasoning_effort).toBeUndefined();
    expect(body.stop).toHaveLength(4);
  });

  it("switches DeepSeek's thinking off at low, so temperature counts, and sends up to 16 stops", async () => {
    const stops = Array.from({ length: 20 }, (_, i) => `\n${i}:`);
    await deepseek.generateChat({ model: "deepseek-flash", temperature: 1.3, maxOutputTokens: 400, history: [], prompt: "Hi", thinking: "low", stopSequences: stops, samplers: { frequencyPenalty: 0.5 } }, { apiKey: "k" });
    const body = sent[0];
    expect(body.thinking).toEqual({ type: "disabled" });
    expect(body.max_tokens).toBe(400);
    // Capped at 1: above it, without thinking, replies came apart (2026-12-20).
    expect(body.temperature).toBe(1);
    expect(body.frequency_penalty).toBeUndefined();
    expect(body.stop).toHaveLength(16);
  });

  it("lets DeepSeek think at medium, with room for it in max_tokens", async () => {
    await deepseek.generateChat({ model: "deepseek-flash", temperature: 1, maxOutputTokens: 400, history: [], prompt: "Hi", thinking: "medium" }, { apiKey: "k" });
    expect(sent[0].thinking).toEqual({ type: "enabled" });
    expect(sent[0].reasoning_effort).toBe("low");
    expect(sent[0].max_tokens).toBe(400 + 4096);
  });
});

describe("Gemini", () => {
  it("sends Off as OFF to text models from 2.0, and BLOCK_NONE to the rest", () => {
    expect(acceptsOffThreshold("gemini-2.5-flash")).toBe(true);
    expect(acceptsOffThreshold("gemini-3.6-flash")).toBe(true);
    expect(acceptsOffThreshold("gemini-2.5-flash-image")).toBe(false);
    expect(acceptsOffThreshold("gemini-1.5-pro")).toBe(false);
    expect(acceptsOffThreshold(undefined)).toBe(false);
    const settings = { harassment: "BLOCK_NONE", hate_speech: "BLOCK_ONLY_HIGH", sexual: "BLOCK_NONE", dangerous: "BLOCK_NONE" };
    expect(formatSafetySettings(settings, "gemini-2.5-flash")!.map((s) => s.threshold)).toEqual(["OFF", "BLOCK_ONLY_HIGH", "OFF", "OFF"]);
    expect(formatSafetySettings(settings, "gemini-2.5-flash-image")!.map((s) => s.threshold)).toEqual(["BLOCK_NONE", "BLOCK_ONLY_HIGH", "BLOCK_NONE", "BLOCK_NONE"]);
  });

  it("gives 2.5 a budget and 3 a level, with headroom for the thinking", () => {
    expect(thinkingFor("gemini-2.5-flash", "low", 500)).toEqual({ thinkingConfig: { thinkingBudget: 512 }, maxOutputTokens: 1524 });
    expect(thinkingFor("gemini-2.5-flash-lite", "low", 500)).toEqual({ thinkingConfig: { thinkingBudget: 0 }, maxOutputTokens: 500 });
    expect(thinkingFor("gemini-3.6-flash", "medium", 500)).toEqual({ thinkingConfig: { thinkingLevel: "MEDIUM" }, maxOutputTokens: 4596 });
    expect(thinkingFor("gemini-2.5-flash-image", "high", 500)).toEqual({ maxOutputTokens: 500 });
  });

  it("counts thinking as output and reports cached input", () => {
    expect(geminiUsage({ promptTokenCount: 1000, candidatesTokenCount: 50, thoughtsTokenCount: 200, cachedContentTokenCount: 600, totalTokenCount: 1250 })).toEqual({
      inputTokens: 1000, outputTokens: 250, totalTokens: 1250, cachedInputTokens: 600,
    });
  });
});
