import { extractEmotionTag } from "./emotionUtils";

describe("extractEmotionTag", () => {
  it("reads a leading or trailing tag and strips it", () => {
    expect(extractEmotionTag("[Emotion: happy]\nHi!")).toEqual({ text: "Hi!", emotion: "happy" });
    expect(extractEmotionTag("Hi!\n[Emotion: sad]")).toEqual({ text: "Hi!", emotion: "sad" });
    expect(extractEmotionTag("Hi!")).toEqual({ text: "Hi!" });
  });

  // Multi-word moods (2026-12-17): custom emotions can have spaces or hyphens.
  it("reads a custom mood of several words or with a hyphen", () => {
    expect(extractEmotionTag("[Emotion: Very Happy]\nHi!", ["Very Happy"])).toEqual({ text: "Hi!", emotion: "very happy" });
    expect(extractEmotionTag("[Emotion: lovey-dovey]\nHi!", ["lovey-dovey"])).toEqual({ text: "Hi!", emotion: "lovey-dovey" });
  });

  it("still strips a made-up mood without keeping it", () => {
    expect(extractEmotionTag("[Emotion: quietly furious]\nHi!")).toEqual({ text: "Hi!", emotion: undefined });
  });
});
