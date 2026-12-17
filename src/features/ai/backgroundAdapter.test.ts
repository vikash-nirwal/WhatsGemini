import { backgroundAdapter } from "./backgroundAdapter";
import { ChatProviderAdapter } from "./providers/types";

// Background work on a cheap model (2026-12-17): it thinks at the Settings
// level and, when the cheap model fails, tries the usual model once.
const fakeAdapter = (failOn?: string) => {
  const calls: { model: string; thinking?: string }[] = [];
  const adapter = {
    id: "fake",
    capabilities: { supportsImageGen: false, requiresApiKey: true, requiresBaseUrl: false },
    generateOnce: jest.fn(async (_p: string, model: string, _c: unknown, _s?: string, options?: { thinking?: string }) => {
      calls.push({ model, thinking: options?.thinking });
      if (model === failOn) throw new Error("model not found");
      return { text: `from ${model}` };
    }),
    generateChat: jest.fn(async (opts: { model: string; thinking?: string }) => {
      calls.push({ model: opts.model, thinking: opts.thinking });
      if (opts.model === failOn) throw new Error("model not found");
      return { text: `from ${opts.model}` };
    }),
  } as unknown as ChatProviderAdapter;
  return { adapter, calls };
};

test("background calls think at the Settings level", async () => {
  const { adapter, calls } = fakeAdapter();
  await backgroundAdapter(adapter, { thinking: "low" }).generateOnce("x", "cheap", {});
  expect(calls).toEqual([{ model: "cheap", thinking: "low" }]);
});

test("a failed cheap call is tried once on the usual model", async () => {
  const { adapter, calls } = fakeAdapter("cheap");
  const result = await backgroundAdapter(adapter, { thinking: "low" }, { from: "cheap", to: "usual" }).generateOnce("x", "cheap", {});
  expect(result.text).toBe("from usual");
  expect(calls.map((c) => c.model)).toEqual(["cheap", "usual"]);
});

test("a failure on the usual model isn't retried", async () => {
  const { adapter, calls } = fakeAdapter("usual");
  await expect(backgroundAdapter(adapter, { thinking: "low" }, { from: "cheap", to: "usual" }).generateChat({ model: "usual", history: [], prompt: "x" }, {})).rejects.toThrow("model not found");
  expect(calls).toHaveLength(1);
});

test("a stopped call isn't retried", async () => {
  const adapter = { generateOnce: jest.fn(async () => { const e = new Error("stopped"); e.name = "AbortError"; throw e; }) } as unknown as ChatProviderAdapter;
  await expect(backgroundAdapter(adapter, { thinking: "low" }, { from: "cheap", to: "usual" }).generateOnce("x", "cheap", {})).rejects.toThrow("stopped");
  expect(adapter.generateOnce).toHaveBeenCalledTimes(1);
});

test("background calls carry the chat's safety settings, and the framing only when the caller sends no system prompt", async () => {
  const seen: { system?: string; options?: any }[] = [];
  const adapter = { generateOnce: jest.fn(async (_p: string, _m: string, _c: unknown, system?: string, options?: any) => { seen.push({ system, options }); return { text: "ok" }; }) } as unknown as ChatProviderAdapter;
  const safetySettings = { harassment: "BLOCK_NONE", hate_speech: "BLOCK_NONE", sexual: "BLOCK_NONE", dangerous: "BLOCK_NONE" } as any;
  const wrapped = backgroundAdapter(adapter, { thinking: "low", safetySettings, systemInstruction: "Keep continuity notes." });
  await wrapped.generateOnce("x", "m", {});
  await wrapped.generateOnce("x", "m", {}, "Its own prompt.");
  expect(seen[0].system).toBe("Keep continuity notes.");
  expect(seen[1].system).toBe("Its own prompt.");
  expect(seen[0].options).toEqual({ thinking: "low", safetySettings });
});
