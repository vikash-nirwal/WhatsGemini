import { ADULT_BRIEF_LINE_CHARS, buildSceneBrief, BRIEF_LINE_CHARS, BRIEF_RECENT_LINES, imageContextOf, pictureReplyNote } from "./sceneBrief";

const recent = Array.from({ length: 10 }, (_, i) => ({ role: (i % 2 ? "assistant" : "user") as "user" | "assistant", text: `line ${i}` }));

describe("buildSceneBrief", () => {
  it("keeps only the last few lines of the chat", () => {
    const brief = buildSceneBrief({ name: "Aria", recent, reply: "Here you go", selfie: false });
    expect(brief).toContain("line 9");
    expect(brief).toContain(`line ${10 - BRIEF_RECENT_LINES}`);
    expect(brief).not.toContain(`line ${9 - BRIEF_RECENT_LINES}`);
  });

  it("asks how a motion sequence's move goes, rather than how a series unfolds (#297)", () => {
    const brief = buildSceneBrief({ name: "Aria", recent: [], reply: "Here you go", shots: 6, motion: "she stands up and blows a kiss" });
    expect(brief).toContain("a motion sequence of 6 frames, a split second apart, of one move: she stands up and blows a kiss");
    expect(brief).not.toContain("6 different pictures");
  });

  it("gives the look, place, time and outfit, and the picture's own context", () => {
    const brief = buildSceneBrief({
      name: "Aria",
      look: "long red hair, green eyes",
      sceneState: { location: "the beach", time: "sunset", outfit: "a yellow sundress" },
      recent: [],
      userMessage: "send me a pic",
      reply: "Look at this view! [Image Context: Aria on the beach at sunset, waving]",
      selfie: false,
    });
    expect(brief).toContain("How Aria usually looks: long red hair, green eyes");
    // Background, not orders (2026-12-22): the chat decides this picture.
    expect(brief).toContain("Last noted in the scene (the chat may have moved on since):");
    expect(brief).toContain("Where they say something different from the usual look or the last noted scene, follow the chat.");
    expect(brief).toContain("Where: the beach");
    expect(brief).toContain("When: sunset");
    expect(brief).toContain("Aria is wearing: a yellow sundress");
    expect(brief).toContain("The user: send me a pic");
    expect(brief).toContain("What the picture shows: Aria on the beach at sunset, waving");
    // The note itself isn't repeated in the reply.
    expect(brief).toMatch(/reply, which the picture goes with:\nLook at this view!\n/);
    expect(brief).toContain("through the user's own eyes");
  });

  it("says selfie when it is one, and doesn't repeat the user's message", () => {
    const brief = buildSceneBrief({ name: "Aria", recent: [{ role: "user", text: "selfie?" }], userMessage: "selfie?", reply: "ok", selfie: true });
    expect(brief.match(/The user: selfie\?/g)).toHaveLength(1);
    expect(brief).toContain("It's a selfie Aria takes at arm's length and sends.");
  });

  it("clips long lines and drops pictures' data", () => {
    const brief = buildSceneBrief({ name: "Aria", recent: [{ role: "assistant", text: `${"word ".repeat(300)} data:image/png;base64,AAAA` }], reply: "hi", selfie: false });
    expect(brief).not.toContain("base64");
    expect(brief).toContain("…");
  });
});

describe("imageContextOf", () => {
  it("reads the note", () => {
    expect(imageContextOf("hey [Image Context: a cat]")).toBe("a cat");
    expect(imageContextOf("hey")).toBeUndefined();
  });
});

describe("pictureReplyNote", () => {
  it("asks for the Image Context note and frames who asked", () => {
    expect(pictureReplyNote(true, false)).toContain("your own idea");
    expect(pictureReplyNote(false, true)).toContain("A selfie goes with this reply");
    expect(pictureReplyNote(false, false, true)).toContain("what the video shows");
    expect(pictureReplyNote(false, false)).toContain("[Image Context:");
  });
});

describe("picture kinds in the brief", () => {
  const base = { name: "Aria", recent: [], reply: "ok", emotion: "sad" };
  it("frames each kind and gives the mood", () => {
    expect(buildSceneBrief({ ...base, kind: "photo" })).toContain("not a selfie: a mirror shot");
    expect(buildSceneBrief({ ...base, kind: "narrator" })).toContain("Aria doesn't know about this picture");
    expect(buildSceneBrief({ ...base, kind: "pov" })).toContain("through the user's own eyes");
    expect(buildSceneBrief({ ...base, kind: "selfie" })).toContain("How Aria feels right now: sad");
  });
});

describe("the brief for an 18+ chat", () => {
  const long = `${"She leans in close. ".repeat(50)}Then she drops the towel.`;
  it("keeps more of the reply and asks for the moment as plainly as it's told", () => {
    const brief = buildSceneBrief({ name: "Aria", recent: [], reply: long, sceneState: { outfit: "a towel" }, adult: true });
    expect(long.length).toBeGreaterThan(BRIEF_LINE_CHARS * 2);
    expect(long.length).toBeLessThan(ADULT_BRIEF_LINE_CHARS * 2);
    expect(brief).toContain("drops the towel");
    expect(brief).toContain("unless the reply shows them in less");
    expect(brief).toContain("adult chat between consenting adults");
  });

  it("stays as it was otherwise", () => {
    const brief = buildSceneBrief({ name: "Aria", recent: [], reply: long, sceneState: { outfit: "a towel" } });
    expect(brief).not.toContain("drops the towel");
    expect(brief).not.toContain("adult chat");
  });
});
