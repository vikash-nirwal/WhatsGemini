import { buildOurStory, knownFor } from "./ourStory";
import { Character, Chat } from "../../types";

const DAY = 86_400_000;
const t0 = Date.UTC(2026, 0, 1);

const character = (over: Partial<Character> = {}): Character => ({ id: 1, name: "Mira", description: "", prompt: "Sly.", ...over }) as Character;
const chat = (over: Partial<Chat> = {}): Chat => ({ id: 7, title: "Mira", timestamp: t0, content: [], characterIds: [1], ...over }) as Chat;

describe("buildOurStory", () => {
  it("tells the story oldest first from what's stored", () => {
    const events = buildOurStory(
      chat({
        content: [
          { id: "s", role: "ai", isSystem: true, txt: "Joined", timestamp: t0 - DAY },
          { id: "a", role: "ai", txt: "Hey you.", timestamp: t0 },
          { id: "b", role: "you", txt: "Hi!", timestamp: t0 + DAY, bookmarked: true },
          { id: "c", role: "ai", txt: "", isCompressionSummary: true, chapterTitle: "The fair", chapterRecap: "You won her a bear.", timestamp: t0 + 5 * DAY },
        ],
        insideJokes: [{ id: "j", text: "the pigeon", at: t0 + 2 * DAY }],
        plans: [{ id: "p", what: "dinner", when: "Friday", createdAt: t0 + 3 * DAY, doneAt: t0 + 4 * DAY }],
      }),
      character({
        gifts: [{ id: "g", what: "a scarf", at: t0 + 6 * DAY, from: "character", chatId: 7 }, { id: "x", what: "elsewhere", at: t0, from: "you", chatId: 99 }],
        memory: ["You hate mornings", "You two kissed at the fair"],
        memoryCategories: { "You hate mornings": "user", "You two kissed at the fair": "relationship" },
        memoryDates: { "You hate mornings": { learnedAt: t0 }, "You two kissed at the fair": { learnedAt: t0 + 5 * DAY } },
      }),
      "Sam"
    );
    expect(events.map((e) => [e.kind, e.title])).toEqual([
      ["first", "Where it started"],
      ["starred", "Sam said"],
      ["joke", "An inside joke"],
      ["plan", "Made a plan"],
      ["plan", "Did what you planned"],
      ["chapter", "Chapter: The fair"],
      ["memory", "Mira remembers"],
      ["gift", "Mira gave Sam a gift"],
    ]);
    expect(events[0].detail).toBe("Hey you.");
    expect(events[3].detail).toBe("dinner, Friday");
  });

  it("marks round message counts", () => {
    const content = Array.from({ length: 100 }, (_, i) => ({ id: String(i), role: i % 2 ? "you" : "ai", txt: "hi", timestamp: t0 + i }));
    expect(buildOurStory(chat({ content }), character()).filter((e) => e.kind === "milestone").map((e) => e.title)).toEqual(["100 messages"]);
  });
});

test("knownFor says how long you've known each other", () => {
  const events = [{ at: t0, kind: "first" as const, title: "" }];
  expect(knownFor(events, t0 + 3 * DAY)).toBe("3 days");
  expect(knownFor(events, t0 + 21 * DAY)).toBe("3 weeks");
  expect(knownFor(events, t0 + 95 * DAY)).toBe("3 months");
  expect(knownFor([], t0)).toBeUndefined();
});
