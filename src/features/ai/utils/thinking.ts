// How much hidden reasoning a thinking model may do before replying (Settings
// -> Thinking). Roleplay rarely needs much, and on most providers thinking
// tokens are billed as output and share the reply's max-token budget - a
// model that thinks too long either costs a lot or runs out of room and
// returns an empty reply. "auto" leaves it to the provider.
export type ThinkingLevel = "minimal" | "low" | "medium" | "high" | "auto";

export const THINKING_LEVELS: ThinkingLevel[] = ["minimal", "low", "medium", "high", "auto"];
export const DEFAULT_THINKING_LEVEL: ThinkingLevel = "low";

// Extra output tokens added on top of the user's "Max output tokens" for
// thinking models, so the thinking itself doesn't eat the reply's budget.
export const THINKING_HEADROOM: Record<ThinkingLevel, number> = {
  minimal: 256,
  low: 1024,
  medium: 4096,
  high: 8192,
  auto: 8192,
};

// Gemini 2.5's numeric thinking budgets. 2.5 Pro can't switch thinking off
// (its minimum is 128); Flash and Flash-Lite accept 0. Flash-Lite doesn't
// think unless asked, so low keeps it that way rather than switching it on.
export const geminiThinkingBudget = (model: string, level: ThinkingLevel): number | undefined => {
  if (level === "auto") return -1;
  const isPro = /pro/i.test(model);
  if (/flash-lite/i.test(model) && (level === "minimal" || level === "low")) return 0;
  switch (level) {
    case "minimal": return isPro ? 128 : 0;
    case "low": return 512;
    case "medium": return 2048;
    case "high": return 8192;
  }
};

export const isGemini25 = (model: string): boolean => /^gemini-2\.5-/i.test(model) && !/image/i.test(model);
export const isGemini3 = (model: string): boolean => /^gemini-3/i.test(model) && !/image/i.test(model);

// Gemini 3's named levels. Pro models only take low and high.
export const gemini3ThinkingLevel = (model: string, level: ThinkingLevel): "MINIMAL" | "LOW" | "MEDIUM" | "HIGH" | undefined => {
  if (level === "auto") return undefined;
  if (/pro/i.test(model)) return level === "minimal" || level === "low" ? "LOW" : "HIGH";
  return level.toUpperCase() as "MINIMAL" | "LOW" | "MEDIUM" | "HIGH";
};

// OpenAI reasoning models' reasoning_effort. Only gpt-5 takes "minimal".
export const openAiReasoningEffort = (model: string, level: ThinkingLevel): string | undefined => {
  if (level === "auto") return undefined;
  if (level === "minimal") return /^gpt-5/i.test(model) ? "minimal" : "low";
  return level;
};

// Claude models that think adaptively unless told otherwise (5.x, Fable).
// The 4.x line doesn't think at all unless asked, so it gets nothing.
export const claudeThinksByDefault = (model: string): boolean => {
  if (/^claude-(?:fable|mythos)/.test(model)) return true;
  const match = model.match(/^claude-(?:opus|sonnet|haiku)-(\d+)/);
  return Boolean(match && Number(match[1]) >= 5);
};

// Claude's effort control: "low" is its lowest, so minimal maps there too.
export const claudeEffort = (level: ThinkingLevel): string | undefined =>
  level === "auto" ? undefined : level === "minimal" ? "low" : level;
