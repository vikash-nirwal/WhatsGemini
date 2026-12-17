import { ChatProviderAdapter } from "./providers/types";
import { ThinkingLevel } from "./utils/thinking";
import { AISafetySettings } from "../../types";

export interface BackgroundOptions {
  thinking: ThinkingLevel;
  // The chat's safety settings (Gemini only), so background work isn't
  // held to stricter defaults than the chat itself.
  safetySettings?: AISafetySettings;
  // Used when the caller sends no system prompt of its own: the
  // continuity-notes framing for summaries, recaps and memory.
  systemInstruction?: string;
}

// The adapter as background work uses it: at the Thinking level from
// Settings, with the chat's safety settings, and, on the cheap model, tried
// once more on the usual model when it fails (a key without access to it,
// a model that refuses). The cost is still priced at the cheap model's rate
// then; it's an estimate.
export const backgroundAdapter = (adapter: ChatProviderAdapter, background: BackgroundOptions, fallback?: { from: string; to: string }): ChatProviderAdapter => {
  const { thinking, safetySettings } = background;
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
      retried(model, (m) => adapter.generateOnce(prompt, m, config, systemInstruction ?? background.systemInstruction, { thinking, safetySettings, ...options })),
    generateChat: (opts, config) => retried(opts.model, (m) => adapter.generateChat({ thinking, safetySettings, ...opts, model: m }, config)),
  };
};
