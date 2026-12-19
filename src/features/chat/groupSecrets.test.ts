import { buildGroupSecretsSection, groupSecretsFor } from "../character/secrets";
import { addLie, buildGroupLiesSection, catchLie, standingLies } from "./lies";
import { groupJealousyNoteFor } from "./jealousy";
import type { Character, Chat, Message } from "../../types";

// Who knows what in a group (#279).
const aria = { id: 1, name: "Aria", secrets: [
  { id: "s1", text: "She was once engaged.", reveal: "asked" },
  { id: "s2", text: "She can't swim.", reveal: "asked" },
], knowsAbout: [2] } as unknown as Character;
const kai = { id: 2, name: "Kai" } as Character;
const you = (txt: string): Message => ({ id: txt, role: "you", txt, timestamp: 1 } as Message);

describe("group secrets", () => {
  it("keeps one told in private from the others, and offers the rest with a warning", () => {
    const group = { id: 9, characterIds: [1, 2], content: [] } as unknown as Chat;
    const own = { id: 3, characterIds: [1], revealedSecrets: ["s1"] } as unknown as Chat;
    const g = groupSecretsFor(aria, group, [group, own]);
    expect(g.toldPrivately.map((s) => s.id)).toEqual(["s1"]);
    const note = buildGroupSecretsSection(aria, "Sam", ["Kai"], g)!;
    expect(note).toContain("keep it between you two");
    expect(note).toContain("She was once engaged.");
    expect(note).toContain("1. She can't swim.");
    expect(note).toContain("Kai hear too");
  });
});

describe("group lies", () => {
  it("keeps each member's lies apart and numbers them per member", () => {
    let lies = addLie(undefined, "I was at work", "at the beach", 1, 1);
    lies = addLie(lies, "I love jazz", "hates it", 2, 2);
    expect(standingLies(lies, 1).map((l) => l.truth)).toEqual(["at the beach"]);
    lies = catchLie(lies, 1, 3, 2)!;
    expect(standingLies(lies, 2)).toEqual([]);
    expect(standingLies(lies, 1)).toHaveLength(1);
  });
  it("tells a member the others' lies only for people they know, without the truth", () => {
    const lies = addLie(undefined, "I love jazz", "hates it", 2, 2);
    const note = buildGroupLiesSection({ id: 1, name: "Aria" }, "Sam", [{ id: 1, name: "Aria", knows: false }, { id: 2, name: "Kai", knows: true }], lies);
    expect(note).toContain('Kai said: "I love jazz"');
    expect(note).not.toContain("hates it");
    const kaiNote = buildGroupLiesSection({ id: 2, name: "Kai" }, "Sam", [{ id: 1, name: "Aria", knows: false }, { id: 2, name: "Kai", knows: true }], lies);
    expect(kaiNote).toContain("the truth: hates it");
  });
});

describe("group jealousy", () => {
  const chat = (msgs: string[]) => ({ id: 9, jealousy: true, characterIds: [1, 2], content: msgs.map(you) } as unknown as Chat);
  it("notices when you keep talking to someone else", () => {
    const note = groupJealousyNoteFor(aria, chat(["Kai, hi", "Kai you're funny", "what do you think Kai", "Kai!"]), [aria, kai], "Sam");
    expect(note).toContain("talking mostly to Kai");
  });
  it("fades once you turn to them, and stays off with the switch off", () => {
    expect(groupJealousyNoteFor(aria, chat(["Kai, hi", "Kai", "Kai", "Kai", "Aria?"]), [aria, kai], "Sam")).toBeUndefined();
    expect(groupJealousyNoteFor(aria, { ...chat(["Kai", "Kai", "Kai", "Kai"]), jealousy: undefined }, [aria, kai], "Sam")).toBeUndefined();
  });
});
