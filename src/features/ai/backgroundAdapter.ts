import { ChatProviderAdapter } from "./providers/types";
import { ThinkingLevel } from "./utils/thinking";

// The adapter as background work uses it: at the Thinking level from
// Settings, and, on the cheap model, tried once more on the usual model
// when it fails (a key without access to it, a model that refuses).
// The cost is still priced at the cheap model's rate then; it's an estimate.
export const backgroundAdapter = (adapter: ChatProviderAdapter, thinking: ThinkingLevel, fallback?: { from: string; to: string }): ChatProviderAdapter => {
  const retried = async <T,>(model: string, run: (m: string) => Promise<T>): Promise<T> => {
    try {
      return await run(model);
    } catch (e) {
      if (!fallback || model !== fallback.from || (e instanceof Error && e.name === "AbortError")) throw e;
      console.warn(`${fallback.from} failed for background work; trying ${fallback.to}.`, e);
      return run(fallback.to);
    }
  };
  return {
    ...adapter,
    generateOnce: (prompt, model, config, systemInstruction, options) =>
      retried(model, (m) => adapter.generateOnce(prompt, m, config, systemInstruction, { thinking, ...options })),
    generateChat: (opts, config) => retried(opts.model, (m) => adapter.generateChat({ thinking, ...opts, model: m }, config)),
  };
};
