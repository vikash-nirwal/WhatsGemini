import { allAdults, chatContentRating, detectMinorIndicators, effectiveContentRating, effectiveStoryRating } from "./contentRating";
import { Adventure, Character } from "../../types";

const char = (overrides: Partial<Character>): Character => ({ id: 1, name: "Mira", description: "", prompt: "Sly.", ...overrides });

describe("detectMinorIndicators", () => {
  it.each([
    "She is 16 years old.",
    "a 15-year-old girl",
    "Age: 14",
    "He's 17yo",
    "a high school student",
    "a middle schooler",
    "an underage runaway",
    "loli",
    "She is still a minor.",
    "a little girl",
  ])("flags %p", (text) => {
    expect(detectMinorIndicators([text]).length).toBeGreaterThan(0);
  });

  it.each([
    "She is 24 years old.",
    "Age: 19",
    "a 30-year-old mercenary",
    "She remembers her childhood fondly.",
    "a minor injury",
    "a college student",
  ])("does not flag %p", (text) => {
    expect(detectMinorIndicators([text])).toEqual([]);
  });
});

describe("effectiveContentRating", () => {
  it("is undefined for an unrated, untagged character", () => {
    expect(effectiveContentRating(char({}))).toBeUndefined();
  });

  it("needs the 18+ confirmation before NSFW applies", () => {
    expect(effectiveContentRating(char({ contentRating: "nsfw" }))).toBe("sfw");
    expect(effectiveContentRating(char({ tags: ["NSFW"] }))).toBe("sfw");
    expect(effectiveContentRating(char({ contentRating: "nsfw", adultsConfirmed: true }))).toBe("nsfw");
  });

  it("holds a confirmed NSFW card to SFW if its text indicates a minor", () => {
    expect(effectiveContentRating(char({ contentRating: "nsfw", adultsConfirmed: true, description: "A 16-year-old." }))).toBe("sfw");
  });
});

describe("allAdults", () => {
  const adult = char({ contentRating: "nsfw", adultsConfirmed: true });
  it("needs everyone to be effectively NSFW", () => {
    expect(allAdults([adult, char({ id: 2, contentRating: "nsfw", adultsConfirmed: true })])).toBe(true);
    expect(allAdults([adult, char({ id: 2 })])).toBe(false);
    expect(allAdults([char({ contentRating: "nsfw" })])).toBe(false); // not confirmed 18+
    expect(allAdults([adult, undefined])).toBe(false);
  });
  it("is false with no one", () => {
    expect(allAdults([])).toBe(false);
  });
});

describe("effectiveStoryRating (#253)", () => {
  const story = (overrides: Partial<Adventure> = {}, source = "Two old friends meet again in Paris."): Partial<Adventure> => ({
    title: "Paris",
    storyScript: { premise: "A reunion.", beats: [{ id: "b1", text: "They meet", details: "At a cafe." }], directions: "", mode: "strict", currentBeat: 0, source, cast: [{ id: "c1", name: "Ana", about: "A painter." }] },
    ...overrides,
  });

  it("sends nothing for an unrated story", () => {
    expect(effectiveStoryRating(story())).toBeUndefined();
    expect(effectiveStoryRating(undefined)).toBeUndefined();
  });

  it("is NSFW only with the confirmation and a clean scan", () => {
    expect(effectiveStoryRating(story({ contentRating: "nsfw", adultsConfirmed: true }))).toBe("nsfw");
    expect(effectiveStoryRating(story({ contentRating: "nsfw" }))).toBe("sfw");
    expect(effectiveStoryRating(story({ contentRating: "sfw" }))).toBe("sfw");
  });

  it("holds a story to SFW when anything in it suggests a minor", () => {
    expect(effectiveStoryRating(story({ contentRating: "nsfw", adultsConfirmed: true }, "She was 16 years old that summer."))).toBe("sfw");
    const castHit = story({ contentRating: "nsfw", adultsConfirmed: true });
    castHit.storyScript!.cast = [{ id: "c1", name: "Ana", about: "a high school student" }];
    expect(effectiveStoryRating(castHit)).toBe("sfw");
    const beatHit = story({ contentRating: "nsfw", adultsConfirmed: true });
    beatHit.storyScript!.beats = [{ id: "b1", text: "Prom", details: "Her 9th grader brother tags along." }];
    expect(effectiveStoryRating(beatHit)).toBe("sfw");
  });
});

describe("chatContentRating", () => {
  const adult = char({ contentRating: "nsfw", adultsConfirmed: true });
  const unrated = char({});

  it("is NSFW only when every participant is", () => {
    expect(chatContentRating([adult])).toBe("nsfw");
    expect(chatContentRating([adult, unrated])).toBe("sfw");
    expect(chatContentRating([adult, char({ contentRating: "sfw" })])).toBe("sfw");
  });

  it("holds an unconfirmed NSFW card to SFW, and sends no rule when nobody is rated", () => {
    expect(chatContentRating([char({ contentRating: "nsfw" })])).toBe("sfw");
    expect(chatContentRating([unrated])).toBeUndefined();
    expect(chatContentRating([undefined])).toBeUndefined();
  });
});
