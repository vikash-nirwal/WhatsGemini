import { addVoiceNote, buildDriftPrompt, buildFlagNotePrompt, buildVoiceNotesSection, driftCheckDue, MAX_VOICE_NOTES, parseVoiceNote } from "./voiceNotes";

const aria = { name: "Aria", prompt: "A dry, private potter.", growth: ["More open since the lake."], voiceNotes: ["Never uses pet names."] };

test("the prompts carry the card, how they've grown and the notes they have", () => {
  const flagged = buildFlagNotePrompt(aria, "Oh sweetheart!!", "far too sugary");
  for (const part of ["A dry, private potter.", "More open since the lake.", "Never uses pet names.", "Oh sweetheart!!", "far too sugary"]) expect(flagged).toContain(part);
  expect(buildDriftPrompt(aria, "Sam", "Aria: hi")).toContain("reply with only: SAME");
});

test("reads a note, and nothing from SAME, a repeat or an essay", () => {
  expect(parseVoiceNote('Note: "Teases instead of comforting."')).toBe("Teases instead of comforting.");
  expect(parseVoiceNote("SAME")).toBeUndefined();
  expect(parseVoiceNote("never uses pet names.", aria.voiceNotes)).toBeUndefined();
  expect(parseVoiceNote("a".repeat(300))).toBeUndefined();
});

test("keeps the newest notes, and checks every 60 messages", () => {
  const many = Array.from({ length: 10 }, (_, i) => `n${i}`).reduce<string[]>((list, n) => addVoiceNote(list, n), []);
  expect(many).toHaveLength(MAX_VOICE_NOTES);
  expect(many[many.length - 1]).toBe("n9");
  expect(addVoiceNote(["a"], "  ")).toEqual(["a"]);
  expect(buildVoiceNotesSection("Aria", ["a"])).toContain("- a");
  expect(buildVoiceNotesSection("Aria", [])).toBeUndefined();
  expect([driftCheckDue(59, undefined), driftCheckDue(60, undefined), driftCheckDue(100, 60), driftCheckDue(120, 60)]).toEqual([false, true, false, true]);
});
