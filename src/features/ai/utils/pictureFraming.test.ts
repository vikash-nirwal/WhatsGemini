import { askedFramingLine, framingFromWords, keepAskedFraming, keepAskedFramingInSet } from "./pictureFraming";

describe("framingFromWords", () => {
  it("reads a mirror selfie as a photo in a mirror, keeping the angle", () => {
    const framing = framingFromWords("send me a back mirror selfie in the gym");
    expect(framing.kind).toBe("photo");
    expect(framing.angles).toEqual(["in a mirror", "back mirror selfie"]);
    expect(askedFramingLine(framing)).toBe("The picture asked for is taken like this: in a mirror, back mirror selfie. Keep that framing exactly.");
  });

  it("keeps a plain selfie a selfie, and finds angles without one", () => {
    expect(framingFromWords("take a selfie for me").kind).toBe("selfie");
    expect(framingFromWords("a pic from behind, looking over her shoulder")).toEqual({ kind: undefined, angles: ["from behind", "over her shoulder"] });
    expect(framingFromWords("hi there")).toEqual({ kind: undefined, angles: [] });
    expect(askedFramingLine(framingFromWords("hi there"))).toBe("");
  });
});

describe("keepAskedFraming", () => {
  it("puts a dropped angle back after the leading tags of a tag prompt", () => {
    expect(keepAskedFraming("score_9, rating_explicit, 1girl, nude, bedroom", "a back mirror selfie", true)).toBe(
      "score_9, rating_explicit, mirror selfie, holding phone, reflection, from behind, back view, 1girl, nude, bedroom"
    );
  });

  it("leaves a prompt that kept it, and says it first in prose", () => {
    expect(keepAskedFraming("1girl, from behind, mirror selfie", "back mirror selfie", true)).toBe("1girl, from behind, mirror selfie");
    expect(keepAskedFraming("A woman on the bed.", "send one from behind", false)).toBe("Seen from behind, the back to the camera. A woman on the bed.");
    expect(keepAskedFraming("A woman on the bed.", "send a pic", false)).toBe("A woman on the bed.");
  });
});

describe("keepAskedFramingInSet", () => {
  const all = ["1girl, bed, lying down", "1girl, window, standing"];

  it("puts an angle you asked for on every picture", () => {
    const ask = "3 pics from behind";
    expect(all.map((p) => keepAskedFramingInSet(p, all, ask, ask, true))).toEqual(["from behind, back view, 1girl, bed, lying down", "from behind, back view, 1girl, window, standing"]);
  });

  it("leaves a mix alone once a picture has the angle, or gives it to the first", () => {
    const ask = "one from behind and another from the front";
    const kept = ["1girl, bed", "1girl, from behind, window"];
    expect(kept.map((p) => keepAskedFramingInSet(p, kept, ask, ask, true))).toEqual(kept);
    expect(all.map((p) => keepAskedFramingInSet(p, all, ask, ask, true))).toEqual(["from behind, back view, 1girl, bed, lying down", all[1]]);
  });

  it("doesn't spread an angle only the reply's description mentions", () => {
    const kept = ["1girl, bed", "1girl, looking back, window"];
    expect(kept.map((p) => keepAskedFramingInSet(p, kept, "send me 2 pics", "send me 2 pics Aria looking back", true))).toEqual(kept);
  });
});
