import { buildCharacterEditPrompt, CharacterEditError, editCardOf, editPatch, parseCharacterEdit, undoPatch } from "./aiEdit";
import { Character } from "../../types";

// Changing a character with AI (2026-12-13).
const mia = {
  id: 7,
  name: "Mia",
  description: "A student who texts too much.",
  prompt: "You are Mia, a cheerful, nosy literature student. You text in lowercase with lots of emoji.",
  personalityTraits: ["Cheerful", "Nosy"],
  relationship: "Best friend",
  first_mes: "omg hiii",
  appearance: "Short curly hair.",
} as Character;
const card = editCardOf(mia);

describe("the change prompt", () => {
  const prompt = buildCharacterEditPrompt({ card, instruction: "  she's a nurse now, not a student ", userName: "Sam" });

  it("quotes the request and asks to keep everything it doesn't touch", () => {
    expect(prompt).toContain('Change this roleplay character as asked: "she\'s a nurse now, not a student"');
    expect(prompt).toContain("Everything else stays as it is, word for word: their established voice");
    expect(prompt).toContain("The user is Sam.");
  });

  it("gives the card's filled fields with their keys, and never their look", () => {
    expect(prompt).toContain("Who they are and how they talk (prompt): You are Mia, a cheerful");
    expect(prompt).toContain("Personality traits (personalityTraits): Cheerful, Nosy");
    expect(prompt).toContain("Opening message (firstMessage): omg hiii");
    expect(prompt).not.toContain("Scenario (scenario):");
    expect(prompt).not.toContain("Short curly hair");
  });

  it("asks for only the changed fields as JSON", () => {
    expect(prompt).toContain("holding only the fields you changed");
    expect(prompt).toContain('- "exampleDialogue": example exchanges');
    expect(prompt).toContain("respond with {}");
  });
});

describe("reading the reply", () => {
  it("keeps only what changed, in the card's order, under either key", () => {
    const reply = "Here you go:\n```json\n" + JSON.stringify({
      firstMessage: "*pulls off her gloves* long shift, hi",
      description: "A night-shift nurse who texts too much.",
      name: "Mia",
      prompt: mia.prompt.replace("literature student", "night-shift nurse"),
      mes_example: "User: hey\nMia: on break!!",
    }) + "\n```";
    const changes = parseCharacterEdit(reply, card);
    expect(changes.map((c) => c.field)).toEqual(["description", "prompt", "first_mes", "mes_example"]);
    expect(changes[0]).toEqual({ field: "description", before: "A student who texts too much.", after: "A night-shift nurse who texts too much." });
    expect(changes[3].before).toBe("");
  });

  it("reads traits as a list or a line, and ignores the same traits reordered", () => {
    expect(parseCharacterEdit('{"personalityTraits": ["nosy", "cheerful"]}', card)).toEqual([]);
    expect(parseCharacterEdit('{"personalityTraits": ["Cheerful", "Nosy", "Sarcastic"]}', card)[0].after).toBe("Cheerful, Nosy, Sarcastic");
    expect(parseCharacterEdit('{"personalityTraits": "Sarcastic, Dry"}', card)[0].after).toBe("Sarcastic, Dry");
  });

  it("copes with chatter, a changes wrapper, trailing commas and raw newlines", () => {
    const changes = parseCharacterEdit('Sure! {"changes": {"scenario": "A hospital break room\nat 3am",}}', card);
    expect(changes).toEqual([{ field: "scenario", before: "", after: "A hospital break room\nat 3am" }]);
  });

  it("never blanks the name, and an empty object is no change", () => {
    expect(parseCharacterEdit('{"name": "  "}', card)).toEqual([]);
    expect(parseCharacterEdit("{}", card)).toEqual([]);
  });

  it("says so when the reply can't be read", () => {
    expect(() => parseCharacterEdit("I can't do that.", card)).toThrow(CharacterEditError);
    expect(() => parseCharacterEdit("{not json", card)).toThrow(CharacterEditError);
    expect(() => parseCharacterEdit("[1, 2]", card)).toThrow(CharacterEditError);
  });
});

describe("saving what you kept", () => {
  it("turns traits back into a list without repeats and clears emptied fields", () => {
    expect(editPatch([
      { field: "personalityTraits", after: "Sarcastic, dry, Sarcastic, " },
      { field: "relationship", after: "  " },
      { field: "description", after: " A nurse. " },
      { field: "name", after: "" },
    ])).toEqual({ personalityTraits: ["Sarcastic", "dry"], relationship: undefined, description: "A nurse." });
  });

  it("can put the changed fields back as they were", () => {
    expect(undoPatch(mia, { description: "x", personalityTraits: ["y"], scenario: "z" })).toEqual({ description: mia.description, personalityTraits: ["Cheerful", "Nosy"], scenario: undefined });
  });
});
