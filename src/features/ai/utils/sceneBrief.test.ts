import { buildSceneBrief, BRIEF_RECENT_LINES, imageContextOf, pictureReplyNote } from "./sceneBrief";

const recent = Array.from({ length: 10 }, (_, i) => ({ role: (i % 2 ? "assistant" : "user") as "user" | "assistant", text: `line ${i}` }));

describe("buildSceneBrief", () => {
  it("keeps only the last few lines of the chat", () => {
    const brief = buildSceneBrief({ name: "Aria", recent, reply: "Here you go", selfie: false });
    expect(brief).toContain("line 9");
    expect(brief).toContain(`line ${10 - BRIEF_RECENT_LINES}`);
    expect(brief).not.toContain(`line ${9 - BRIEF_RECENT_LINES}`);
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
    expect(brief).toContain("How Aria looks: long red hair, green eyes");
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
