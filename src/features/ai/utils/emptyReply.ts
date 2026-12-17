// Stop reasons meaning the reply ran out of output budget. On thinking models
// the hidden reasoning shares that budget, so it can be used up before any
// visible text is written.
const OUT_OF_TOKENS = new Set(["MAX_TOKENS", "length", "max_tokens"]);

// The error shown when a provider returns no text at all, instead of saving an
// empty message bubble. Names the provider's own finish reason, plus the fix
// when the cause is a known one.
export const describeEmptyReply = (finishReason?: string): string => {
  const reason = finishReason ? ` (finish reason: ${finishReason})` : "";
  if (finishReason && OUT_OF_TOKENS.has(finishReason)) {
    return `The model returned an empty reply${reason}: it used up its output token budget, often on hidden thinking. Raise "Max output tokens" in Settings or pick a non-thinking model.`;
  }
  return `The model returned an empty reply${reason}. Try regenerating, or switch models.`;
};
