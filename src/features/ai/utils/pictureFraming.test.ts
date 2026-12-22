import { askedFramingLine, framingFromWords } from "./pictureFraming";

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
