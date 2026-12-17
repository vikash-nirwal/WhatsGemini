import { claudeEffort, claudeThinksByDefault, gemini3ThinkingLevel, geminiThinkingBudget, isGemini25, isGemini3, openAiReasoningEffort } from "./thinking";

describe("thinking level mapping", () => {
  it("gives Gemini 2.5 numeric budgets, never 0 on Pro", () => {
    expect(geminiThinkingBudget("gemini-2.5-flash", "minimal")).toBe(0);
    expect(geminiThinkingBudget("gemini-2.5-pro", "minimal")).toBe(128);
    expect(geminiThinkingBudget("gemini-2.5-flash", "low")).toBe(512);
    expect(geminiThinkingBudget("gemini-2.5-flash", "auto")).toBe(-1);
    // Flash-Lite doesn't think by default; low keeps it off.
    expect(geminiThinkingBudget("gemini-2.5-flash-lite", "low")).toBe(0);
    expect(geminiThinkingBudget("gemini-2.5-flash-lite", "medium")).toBe(2048);
  });

  it("gives Gemini 3 named levels, low/high only on Pro", () => {
    expect(gemini3ThinkingLevel("gemini-3.5-flash", "minimal")).toBe("MINIMAL");
    expect(gemini3ThinkingLevel("gemini-3.1-pro-preview", "medium")).toBe("HIGH");
    expect(gemini3ThinkingLevel("gemini-3.1-pro-preview", "minimal")).toBe("LOW");
    expect(gemini3ThinkingLevel("gemini-3.5-flash", "auto")).toBeUndefined();
  });

  it("tells Gemini generations apart, ignoring image models", () => {
    expect(isGemini25("gemini-2.5-flash-lite")).toBe(true);
    expect(isGemini25("gemini-2.5-flash-image")).toBe(false);
    expect(isGemini3("gemini-3.6-flash")).toBe(true);
    expect(isGemini3("gemini-3-pro-image")).toBe(false);
  });

  it("maps OpenAI reasoning effort, minimal only on gpt-5", () => {
    expect(openAiReasoningEffort("gpt-5-mini", "minimal")).toBe("minimal");
    expect(openAiReasoningEffort("o4-mini", "minimal")).toBe("low");
    expect(openAiReasoningEffort("o4-mini", "auto")).toBeUndefined();
  });

  it("only steers Claude models that think by default", () => {
    expect(claudeThinksByDefault("claude-opus-5-5")).toBe(true);
    expect(claudeThinksByDefault("claude-haiku-5-5")).toBe(true);
    expect(claudeThinksByDefault("claude-sonnet-4-6")).toBe(false);
    expect(claudeEffort("minimal")).toBe("low");
    expect(claudeEffort("auto")).toBeUndefined();
  });
});
