import { devanagariShare, hinglishNote, isHinglish, looksHinglish, needsRomanRetry } from "./hinglish";

describe("Hinglish", () => {
  it("spots Hinglish in your messages, and not plain English", () => {
    expect(looksHinglish(["kya kar rahi ho?", "main bas ghar pe hu yaar"])).toBe(true);
    expect(looksHinglish(["acha theek hai, kal milte hain"])).toBe(true);
    expect(looksHinglish(["What are you up to today?", "I went to the main office to do my work"])).toBe(false);
    expect(looksHinglish(["hi"])).toBe(false);
  });

  it("knows a world set to Hinglish", () => {
    expect(isHinglish("Hinglish")).toBe(true);
    expect(isHinglish("Hindi")).toBe(false);
    expect(isHinglish(undefined)).toBe(false);
  });

  it("asks again for a reply in Devanagari, not for one in Roman letters", () => {
    expect(needsRomanRetry("अरे तुम आ गए! कितना wait करवाया")).toBe(true);
    expect(needsRomanRetry("Arre tum aa gaye! Kitna wait karwaya yaar")).toBe(false);
    expect(devanagariShare("*smiles* ok")).toBe(0);
  });

  it("tells the model to write in Roman letters, in the character's voice", () => {
    const note = hinglishNote("Riya");
    expect(note).toContain("never Devanagari");
    expect(note).toContain("Riya");
  });
});
