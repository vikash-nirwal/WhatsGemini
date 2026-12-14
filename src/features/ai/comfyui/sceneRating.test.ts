import { decideWorkflow, looksExplicit, takeRating } from "./sceneRating";

describe("18+ workflow by the scene", () => {
  it("takes the rating tag out of the prompt writer's reply", () => {
    expect(takeRating("1girl, beach, waving\n[Rating: safe]")).toEqual({ text: "1girl, beach, waving", rating: "safe" });
    expect(takeRating("PROMPT:\nnude, bed\nPARAMS:\n{\"width\":3}\n[Rating: Explicit]")).toEqual({ text: "PROMPT:\nnude, bed\nPARAMS:\n{\"width\":3}", rating: "explicit" });
    // Anything but the three words is no rating, and still taken out.
    expect(takeRating("a cafe [Rating: maybe]")).toEqual({ text: "a cafe", rating: undefined });
    expect(takeRating("a cafe")).toEqual({ text: "a cafe", rating: undefined });
  });

  it("reads explicit words, not merely suggestive ones", () => {
    expect(looksExplicit("the woman, naked, lying on silk sheets")).toBe(true);
    expect(looksExplicit("sexy red dress, cleavage, bedroom eyes")).toBe(false);
    expect(looksExplicit("sussex countryside, cocktail bar")).toBe(false);
  });

  const base = { autoOn: true, hasAdultWorkflow: true, adults: true, rating: "explicit" as const, prompt: "the woman, nude, bath" };

  it("uses the 18+ workflow only when the rating and the prompt agree", () => {
    expect(decideWorkflow(base).adult).toBe(true);
    expect(decideWorkflow({ ...base, prompt: "the woman in a bath robe" }).adult).toBe(false);
    expect(decideWorkflow({ ...base, rating: "unsure" }).adult).toBe(false);
    expect(decideWorkflow({ ...base, rating: undefined }).adult).toBe(false);
  });

  it("never uses it unless everyone is an 18+ character, whatever was chosen", () => {
    expect(decideWorkflow({ ...base, adults: false }).adult).toBe(false);
    expect(decideWorkflow({ ...base, adults: false, choice: "adult" }).adult).toBe(false);
    expect(decideWorkflow({ ...base, hasAdultWorkflow: false, choice: "adult" }).adult).toBe(false);
  });

  it("follows your choice over the scene, and the switch in Settings", () => {
    expect(decideWorkflow({ ...base, choice: "normal" }).adult).toBe(false);
    expect(decideWorkflow({ ...base, rating: "safe", prompt: "a cafe", choice: "adult" }).adult).toBe(true);
    expect(decideWorkflow({ ...base, autoOn: false }).adult).toBe(false);
    expect(decideWorkflow({ ...base, autoOn: false, choice: "adult" }).adult).toBe(true);
  });
});
