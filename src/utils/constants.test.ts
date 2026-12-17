import { estimateUsageCost, getModelPricing } from "./constants";

describe("estimateUsageCost", () => {
  it("prices plain input and output at the model's rates", () => {
    // Claude Haiku 5.5: $0.10 in, $0.50 out per million.
    expect(estimateUsageCost("anthropic", "claude-haiku-5-5", { inputTokens: 1_000_000, outputTokens: 1_000_000 })).toBeCloseTo(0.6);
  });

  it("prices Claude's cache reads at a tenth and writes at 1.25x", () => {
    const { input } = getModelPricing("anthropic", "claude-opus-5-5");
    const cost = estimateUsageCost("anthropic", "claude-opus-5-5", { inputTokens: 1_000_000, outputTokens: 0, cachedInputTokens: 800_000, cacheWriteTokens: 100_000 });
    expect(cost).toBeCloseTo((100_000 * input + 800_000 * input * 0.1 + 100_000 * input * 1.25) / 1_000_000);
  });

  it("gives other providers' cached input a cautious half price", () => {
    const { input } = getModelPricing("openai", "gpt-4.1");
    expect(estimateUsageCost("openai", "gpt-4.1", { inputTokens: 1_000_000, outputTokens: 0, cachedInputTokens: 1_000_000 })).toBeCloseTo(input * 0.5);
  });

  it("costs nothing on Ollama", () => {
    expect(estimateUsageCost("ollama", "llama3", { inputTokens: 5000, outputTokens: 5000 })).toBe(0);
  });
});
