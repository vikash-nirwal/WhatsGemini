import { askedFramingLine, framingFromWords, keepAskedFraming } from "./pictureFraming";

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
