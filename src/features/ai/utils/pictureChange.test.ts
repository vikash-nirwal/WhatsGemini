import { changePromptRequest, editInstruction, parseChangedPrompt } from "./pictureChange";

describe("pictureChange", () => {
  it("asks for the original prompt rewritten with only the change", () => {
    const request = changePromptRequest("A woman in a blue dress on a beach at sunset.", "make her dress red");
    expect(request).toContain('"""\nA woman in a blue dress on a beach at sunset.\n"""');
    expect(request).toContain("The change asked for: make her dress red");
    expect(request).toContain("PROMPT:");
  });

  it("reads the rewritten prompt, with or without its label", () => {
    expect(parseChangedPrompt("PROMPT:\nA woman in a red dress on a beach at sunset.")).toBe("A woman in a red dress on a beach at sunset.");
    expect(parseChangedPrompt("```\nPROMPT: \"A woman in a red dress.\"\n```")).toBe("A woman in a red dress.");
    expect(parseChangedPrompt("A woman in a red dress, smiling.")).toBe("A woman in a red dress, smiling.");
    expect(parseChangedPrompt("PROMPT:\n ok")).toBeUndefined();
  });

  it("gives the edit the change, then the picture to end up with", () => {
    expect(editInstruction("make her dress red.", "A woman in a red dress.")).toBe("make her dress red. The picture after the change: A woman in a red dress");
    expect(editInstruction(" make her dress red ")).toBe("make her dress red");
  });
});
