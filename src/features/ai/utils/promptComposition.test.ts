import { buildBackgroundInstruction, buildChatHistory, buildSystemInstruction, buildTurnContext, buildPostHistoryNote, buildTimeSection, contentNoteFor, NSFW_CONTENT_RULE, SFW_CONTENT_RULE } from "./promptComposition";
import { DEFAULT_ROLEPLAY_STYLE } from "../../../utils/constants";
import { YOU, AI } from "../../../utils/constants";
import { Character, Message, UserProfile, World } from "../../../types";

// The whole system prompt as the model sees it: the fixed part, then what
// changes per turn (2026-12-19), which now goes after the chat.
const wholeTurn = (...args: Parameters<typeof buildTurnContext>) => {
  const turn = buildTurnContext(...args);
  return { ...turn, systemInstruction: [turn.systemInstruction, turn.postHistoryNote].filter(Boolean).join("\n\n") };
};
const wholeInstruction = (...args: Parameters<typeof buildSystemInstruction>) => {
  const result = buildSystemInstruction(...args);
  return { ...result, text: [result.text, result.turnText].filter(Boolean).join("\n\n") || undefined };
};

const msg = (role: string, txt: string, speakerId?: number): Message => ({ role, txt, speakerId });

const makeCharacter = (overrides: Partial<Character> = {}): Character => ({
  id: 1,
  name: "Aria",
  description: "A test character",
  prompt: "Be helpful.",
  ...overrides,
});

describe("buildChatHistory", () => {
  it("is unchanged (no speaker prefix) when speakerNames is omitted - a plain 1:1 chat", () => {
    const messages = [msg(YOU, "hi"), msg(AI, "hello", 1)];
    const history = buildChatHistory(messages);
    expect(history).toEqual([
      { role: "user", text: "hi" },
      { role: "assistant", text: "hello" },
    ]);
  });

  it("prefixes an AI message with its speaker's name when speakerNames is provided", () => {
    const messages = [msg(YOU, "hi everyone"), msg(AI, "hey!", 1), msg(AI, "yo", 2)];
    const history = buildChatHistory(messages, { 1: "Aria", 2: "Beck" });
    expect(history).toEqual([
      { role: "user", text: "hi everyone" },
      { role: "assistant", text: "Aria: hey!" },
      { role: "assistant", text: "Beck: yo" },
    ]);
  });

  it("marks your voice notes (#44) but not the character's", () => {
    const messages: Message[] = [{ role: YOU, txt: "on my way", isVoiceNote: true }, { role: AI, txt: "hurry up", speakerId: 1, isVoiceNote: true }];
    expect(buildChatHistory(messages)).toEqual([
      { role: "user", text: "(voice note) on my way" },
      { role: "assistant", text: "hurry up" },
    ]);
  });

  it("never prefixes a user-role message even if speakerNames is provided", () => {
    const messages = [msg(YOU, "hi", 1)];
    const history = buildChatHistory(messages, { 1: "Aria" });
    expect(history).toEqual([{ role: "user", text: "hi" }]);
  });

  it("leaves an AI message unprefixed when its speakerId has no entry in speakerNames", () => {
    const messages = [msg(AI, "hello", 99)];
    const history = buildChatHistory(messages, { 1: "Aria" });
    expect(history).toEqual([{ role: "assistant", text: "hello" }]);
  });

  it("leaves an AI message with no speakerId unprefixed even when speakerNames is provided", () => {
    const messages = [msg(AI, "hello")];
    const history = buildChatHistory(messages, { 1: "Aria" });
    expect(history).toEqual([{ role: "assistant", text: "hello" }]);
  });
});

describe("buildSystemInstruction", () => {
  it("has no group-conversation section for a plain 1:1 chat", () => {
    const { text } = wholeInstruction(makeCharacter());
    expect(text).not.toMatch(/group conversation/i);
  });

  it("adds a group-conversation section naming the other participants when otherParticipants is provided", () => {
    const { text } = wholeInstruction(makeCharacter(), undefined, undefined, undefined, undefined, ["Beck", "Vikash"]);
    expect(text).toMatch(/group conversation/i);
    expect(text).toContain("Beck, Vikash");
    expect(text).toContain("Reply only as yourself, Aria");
  });

  it("omits the group-conversation section when otherParticipants is an empty array", () => {
    const { text } = wholeInstruction(makeCharacter(), undefined, undefined, undefined, undefined, []);
    expect(text).not.toMatch(/group conversation/i);
  });

  it("has no personality traits section when personalityTraits is unset or empty", () => {
    expect(wholeInstruction(makeCharacter()).text).not.toMatch(/key personality traits/i);
    expect(wholeInstruction(makeCharacter({ personalityTraits: [] })).text).not.toMatch(/key personality traits/i);
  });

  it("adds a joined key personality traits section when personalityTraits is set", () => {
    const { text } = wholeInstruction(makeCharacter({ personalityTraits: ["Kind", "Sarcastic", "Shy"] }));
    expect(text).toContain("Key personality traits: Kind, Sarcastic, Shy.");
  });

  it("uses the character's own scenario/memory for a 1:1 chat, ignoring any group scenario/memory arguments", () => {
    const character = makeCharacter({ scenario: "A quiet cafe.", memory: ["Likes tea."] });
    const { text } = wholeInstruction(character, undefined, undefined, undefined, undefined, undefined, "A stormy ship.", ["Group fact."]);
    expect(text).toContain("A quiet cafe.");
    expect(text).not.toContain("A stormy ship.");
    expect(text).toContain("Likes tea.");
    expect(text).not.toContain("Group fact.");
    expect(text).not.toMatch(/group conversation/i);
  });

  it("in a room, uses the shared group scenario instead of the character's own, and includes both personal and group memory", () => {
    const character = makeCharacter({ scenario: "A quiet cafe.", memory: ["Likes tea."] });
    const { text } = wholeInstruction(character, undefined, undefined, undefined, undefined, ["Beck"], "A stormy ship.", ["Everyone is soaked."]);
    expect(text).toContain("A stormy ship.");
    expect(text).not.toContain("A quiet cafe.");
    expect(text).toContain("Likes tea.");
    expect(text).toContain("Everyone is soaked.");
  });

  it("in a room, leaves out the speaker's own copies of that group's facts, which the group section already has", () => {
    const character = makeCharacter({ memory: ["Likes tea.", 'In the group "Bonfire": Sam can\'t swim.', 'In the group "Picnic": Ana brought cake.'] });
    const room = (memory: string[]) => wholeInstruction(character, undefined, undefined, undefined, undefined, ["Beck"], undefined, memory, { groupTitle: "Bonfire" }).text;
    const text = room(["Sam can't swim."]);
    expect(text).not.toContain('In the group "Bonfire"');
    expect(text).toContain('In the group "Picnic": Ana brought cake.');
    expect(text).toContain("Likes tea.");
    // A group with no memory of its own yet keeps them.
    expect(room([])).toContain('In the group "Bonfire": Sam can\'t swim.');
  });

  it("in a room with no group scenario/memory set, omits both sections rather than falling back to the character's own scenario", () => {
    const character = makeCharacter({ scenario: "A quiet cafe.", memory: ["Likes tea."] });
    const { text } = wholeInstruction(character, undefined, undefined, undefined, undefined, ["Beck"]);
    expect(text).not.toContain("A quiet cafe.");
    expect(text).not.toMatch(/current scenario/i);
    expect(text).toContain("Likes tea.");
  });
});

describe("buildChatHistory from a room speaker's perspective", () => {
  it("sends only the speaker's own lines as assistant; others and the user arrive as labeled user turns, merged", () => {
    const messages = [msg(YOU, "hi all"), msg(AI, "hey!", 1), msg(AI, "yo", 2), msg(YOU, "what now?")];
    const history = buildChatHistory(messages, { 1: "Aria", 2: "Beck" }, { selfId: 2, userName: "Arin" });
    expect(history).toEqual([
      { role: "user", text: "Arin: hi all\n\nAria: hey!" },
      { role: "assistant", text: "yo" },
      { role: "user", text: "Arin: what now?" },
    ]);
  });
});

describe("buildSystemInstruction additions", () => {
  const persona: UserProfile = { id: "p", name: "Arin", bio: "" };

  it("resolves {{char}}/{{user}} in character fields", () => {
    const { text } = wholeInstruction(makeCharacter({ prompt: "{{char}} adores {{user}}." }), undefined, undefined, persona);
    expect(text).toContain("Aria adores Arin.");
  });

  it("does not double the period after a description that already ends with one", () => {
    const { text } = wholeInstruction(makeCharacter({ description: "A bard." }));
    expect(text).toContain("Character description: A bard.\n");
  });

  it("includes world tags and pinned memory", () => {
    const { text } = wholeInstruction(
      makeCharacter({ pinnedMemory: ["Arin's name is Arin."], memory: ["Likes tea."] }),
      undefined, undefined, undefined, undefined, undefined, undefined, undefined,
      { worldTags: ["Noir", "1920s"] }
    );
    expect(text).toContain("Noir, 1920s");
    // The pinned fact stays in the fixed part; the matched one is per turn.
    expect(text).toContain("remembered from past conversations:\n- Arin's name is Arin.");
    expect(text).toContain("relevant right now:\n- Likes tea.");
  });

  it("adds roleplay style rules only when set", () => {
    const style = { ...DEFAULT_ROLEPLAY_STYLE, pov: "third" as const, actionsInAsterisks: true, timeAwareness: false };
    const { text } = wholeInstruction(makeCharacter(), undefined, undefined, persona, [], undefined, undefined, undefined, { roleplayStyle: style });
    expect(text).toMatch(/third person/);
    expect(text).toMatch(/\*asterisks\*/);
    expect(text).toContain("Never write dialogue, actions, thoughts or decisions for Arin");
    expect(wholeInstruction(makeCharacter()).text).not.toMatch(/Roleplay rules/);
  });

  it("matches other room members' lore in a room turn", () => {
    const { text } = wholeInstruction(
      makeCharacter(), undefined, undefined, undefined, [msg(YOU, "tell me about the Vault")], ["Beck"], undefined, undefined,
      { roomLoreEntries: [{ id: "l", keywords: ["Vault"], content: "Beck's vault is empty." }] }
    );
    expect(text).toContain("Beck's vault is empty.");
  });
});

describe("buildPostHistoryNote / buildTurnContext", () => {
  it("returns nothing when there's no author's note or post-history instructions", () => {
    expect(buildPostHistoryNote(makeCharacter(), undefined)).toBeUndefined();
  });

  it("combines the author's note and the card's post-history instructions, with macros resolved", () => {
    const note = buildPostHistoryNote(makeCharacter({ postHistoryInstructions: "Never speak for {{user}}." }), "It starts raining.", { id: "p", name: "Arin", bio: "" });
    expect(note).toContain("It starts raining.");
    expect(note).toContain("Never speak for Arin.");
  });

  it("keeps the author's note out of the system prompt", () => {
    const ctx = buildTurnContext([msg(YOU, "hi")], makeCharacter(), undefined, undefined, undefined, undefined, { authorNote: "It starts raining." });
    expect(ctx.systemInstruction).not.toContain("It starts raining.");
    expect(ctx.postHistoryNote).toContain("It starts raining.");
  });
});

describe("buildTimeSection", () => {
  const HOUR = 3600 * 1000;
  const now = Date.UTC(2026, 0, 10, 12);

  it("reports the gap before a just-sent user message", () => {
    const messages: Message[] = [
      { role: AI, txt: "bye", timestamp: now - 3 * 24 * HOUR },
      { role: YOU, txt: "I'm back", timestamp: now - 1000 },
    ];
    expect(buildTimeSection(messages, now)).toContain("About 3 days passed");
  });

  it("reports time since the last message for a character-initiated turn", () => {
    const messages: Message[] = [{ role: AI, txt: "hello?", timestamp: now - 5 * HOUR }];
    expect(buildTimeSection(messages, now)).toContain("About 5 hours passed");
  });

  it("does not mention a short gap", () => {
    const messages: Message[] = [
      { role: AI, txt: "a", timestamp: now - 60 * 1000 },
      { role: YOU, txt: "b", timestamp: now - 1000 },
    ];
    expect(buildTimeSection(messages, now)).not.toMatch(/passed/);
  });
});

describe("refusals", () => {
  it("leaves flagged refusals out of the history sent to the model", () => {
    const messages: Message[] = [msg(YOU, "hi"), { role: AI, txt: "I'm sorry, but I can't continue this roleplay.", isRefusal: true }, msg(YOU, "please")];
    expect(buildChatHistory(messages)).toEqual([{ role: "user", text: "hi" }, { role: "user", text: "please" }]);
  });
});

describe("content rating rule", () => {
  it("sends no content rule for an unrated character", () => {
    const { text } = wholeInstruction(makeCharacter());
    expect(text).not.toContain(NSFW_CONTENT_RULE);
    expect(text).not.toContain(SFW_CONTENT_RULE);
  });

  it("allows explicit content only for a confirmed-adult NSFW character", () => {
    expect(wholeInstruction(makeCharacter({ contentRating: "nsfw", adultsConfirmed: true })).text).toContain(NSFW_CONTENT_RULE);
    expect(wholeInstruction(makeCharacter({ contentRating: "nsfw" })).text).toContain(SFW_CONTENT_RULE);
    expect(wholeInstruction(makeCharacter({ tags: ["NSFW"] })).text).toContain(SFW_CONTENT_RULE);
  });

  it("holds a room to SFW unless every member is NSFW", () => {
    const nsfw = makeCharacter({ contentRating: "nsfw", adultsConfirmed: true });
    const inMixedRoom = wholeInstruction(nsfw, undefined, undefined, undefined, [], ["Beck"], undefined, undefined, { roomAllowsNsfw: false }).text;
    const inNsfwRoom = wholeInstruction(nsfw, undefined, undefined, undefined, [], ["Beck"], undefined, undefined, { roomAllowsNsfw: true }).text;
    expect(inMixedRoom).toContain(SFW_CONTENT_RULE);
    expect(inNsfwRoom).toContain(NSFW_CONTENT_RULE);
  });
});

describe("boundaries and OOC", () => {
  const nsfw = () => makeCharacter({ contentRating: "nsfw", adultsConfirmed: true });

  it("sends hard limits after the history, whatever the rating", () => {
    const ctx = buildTurnContext([msg(YOU, "hi")], makeCharacter(), undefined, undefined, undefined, undefined, { hardLimits: ["gore"] });
    expect(ctx.postHistoryNote).toContain("never include, depict or steer toward these");
    expect(ctx.postHistoryNote).toContain("gore");
    expect(ctx.systemInstruction).not.toContain("gore");
  });

  it("applies intensity only to an effectively NSFW chat", () => {
    const scene = { intensity: "fade" as const };
    expect(buildTurnContext([], nsfw(), undefined, undefined, undefined, undefined, scene).postHistoryNote).toMatch(/fade to black/);
    expect(buildTurnContext([], makeCharacter(), undefined, undefined, undefined, undefined, scene).postHistoryNote).toBeUndefined();
  });

  it("tells the model how to treat OOC directions when a roleplay style is set", () => {
    const { text } = wholeInstruction(makeCharacter(), undefined, undefined, undefined, [], undefined, undefined, undefined, { roleplayStyle: { ...DEFAULT_ROLEPLAY_STYLE, timeAwareness: false } });
    expect(text).toContain("(OOC: ...)");
  });
});

describe("memory in the prompt", () => {
  const withMemory: Character = { id: 9, name: "Mira", description: "", prompt: "", memory: ["Mira's own fact."], pinnedMemory: ["Mira's pinned fact."] };

  it("uses the chat's own memory instead of the character's when the chat keeps its own", () => {
    const { systemInstruction } = wholeTurn([], withMemory, undefined, undefined, undefined, undefined, {
      memoryOverride: { memory: ["A what-if fact."], pinned: [] },
    });
    expect(systemInstruction).toContain("A what-if fact.");
    expect(systemInstruction).not.toContain("Mira's own fact.");
    expect(systemInstruction).not.toContain("Mira's pinned fact.");
  });

  it("uses the character's memory by default", () => {
    const { systemInstruction } = wholeTurn([], withMemory);
    expect(systemInstruction).toContain("Mira's own fact.");
    expect(systemInstruction).toContain("Mira's pinned fact.");
  });

  it("always sends pinned facts, and only the relevant rest of a long list", () => {
    const memory = Array.from({ length: 60 }, (_, i) => `Filler fact number ${i}.`).concat("Mira hides a silver key.");
    const character: Character = { ...withMemory, memory: ["Mira likes boats.", ...memory] };
    const { systemInstruction } = wholeTurn([{ role: YOU, txt: "Where is the silver key?" }], character);
    expect(systemInstruction).toContain("Mira's pinned fact.");
    expect(systemInstruction).toContain("Mira hides a silver key.");
    expect(systemInstruction).not.toContain("Mira likes boats.");
  });
});

describe("reactions and inner thoughts (#10, #11)", () => {
  it("tells the model about a reaction before the user's next message", () => {
    const history = buildChatHistory([msg(YOU, "guess what"), { ...msg(AI, "What?! Tell me!", 1), reaction: "😂" }, msg(YOU, "I got the job")]);
    expect(history[2]).toEqual({ role: "user", text: '[The user reacted 😂 to: "What?! Tell me!"]\n\nI got the job' });
  });

  it("adds a reaction on the last reply as its own turn", () => {
    const history = buildChatHistory([msg(YOU, "hi"), { ...msg(AI, "Hello there", 1), reaction: "❤️" }]);
    expect(history[history.length - 1]).toEqual({ role: "user", text: '[The user reacted ❤️ to: "Hello there"]' });
  });

  it("names the user in a room", () => {
    const history = buildChatHistory([{ ...msg(AI, "Hi all", 1), reaction: "👍" }, msg(YOU, "hey")], { 1: "Aria" }, { selfId: 1, userName: "Vik" });
    expect(history[1].text).toBe('[Vik reacted 👍 to: "Hi all"]\n\nVik: hey');
  });

  it("never sends a reply's thoughts", () => {
    const history = buildChatHistory([msg(YOU, "hi"), { ...msg(AI, "Hello", 1), thoughts: "He looks tired." }]);
    expect(JSON.stringify(history)).not.toContain("tired");
  });

  it("asks for thoughts and reactions only when switched on", () => {
    const plain = wholeInstruction(makeCharacter()).text || "";
    expect(plain).not.toContain("<thoughts>");
    expect(plain).not.toContain("[React:");
    const both = wholeInstruction(makeCharacter({ innerThoughts: true }), undefined, undefined, undefined, undefined, undefined, undefined, undefined, {
      roleplayStyle: { ...DEFAULT_ROLEPLAY_STYLE, characterReactions: true },
    }).text || "";
    expect(both).toContain("<thoughts>...</thoughts>");
    expect(both).toContain("[React: <emoji>]");
    // In a group, a member answering another member may react to theirs
    // (2026-10-28); never to their own message.
    const style = { roleplayStyle: { ...DEFAULT_ROLEPLAY_STYLE, characterReactions: true } };
    const afterMember = wholeInstruction(makeCharacter({ id: 2 }), undefined, undefined, undefined, [msg(YOU, "hi"), msg(AI, "Hey", 1)], ["Kai"], undefined, undefined, style).text || "";
    expect(afterMember).toContain("react to the other member's last message");
    const afterSelf = wholeInstruction(makeCharacter({ id: 1 }), undefined, undefined, undefined, [msg(YOU, "hi"), msg(AI, "Hey", 1)], ["Kai"], undefined, undefined, style).text || "";
    expect(afterSelf).not.toContain("[React:");
  });

  it("tells a group member who the others are", () => {
    const text = wholeInstruction(makeCharacter(), undefined, undefined, undefined, undefined, ["Kai"], undefined, undefined, { roomOthersAbout: "Who else is in this group:\n- Kai: A mechanic." }).text || "";
    expect(text).toContain("Also present: Kai.");
    expect(text).toContain("- Kai: A mechanic.");
  });
});

describe("photos the user sent (#48)", () => {
  it("are noted in front of the user's words, with what a helper saw", () => {
    const history = buildChatHistory([{ ...msg(YOU, "Meet Max"), images: ["data:image/png;base64,AAA"], photoDescription: "A dog on a beach." }, msg(AI, "Cute!", 1)]);
    expect(history[0]).toEqual({ role: "user", text: "[sent a photo: A dog on a beach.]\n\nMeet Max" });
  });

  it("a view-once one is noted as seen, without what it showed, once opened (#248)", () => {
    const unopened = buildChatHistory([{ ...msg(YOU, "Just for you"), images: ["a"], viewOnce: true }]);
    expect(unopened[0].text).toBe("[sent a photo]\n\nJust for you");
    const opened = buildChatHistory([{ ...msg(YOU, "Just for you"), viewOnce: true, viewedOnce: true, photoDescription: "A secret tattoo." }]);
    expect(opened[0].text).toBe("[sent a view-once photo, already opened and gone]\n\nJust for you");
    expect(opened[0].text).not.toContain("tattoo");
  });

  it("stand alone without words, and are counted", () => {
    const history = buildChatHistory([{ ...msg(YOU, ""), images: ["a", "b"] }]);
    expect(history[0].text).toBe("[sent 2 photos]");
  });

  it("aren't noted on the character's own pictures", () => {
    const history = buildChatHistory([{ ...msg(AI, "Here I am", 1), images: ["a"] }]);
    expect(history[0].text).toBe("Here I am");
  });
});

describe("anti-repetition (#19)", () => {
  const repeating = [
    msg(YOU, "hi"),
    msg(AI, "*She tucks a strand of hair behind her ear.* Hey!", 1),
    msg(YOU, "what's up"),
    msg(AI, "Not much. *She tucks a strand of hair behind her ear.*", 1),
    msg(YOU, "cool"),
  ];

  it("asks the next reply to avoid phrases the character keeps reusing", () => {
    const { postHistoryNote } = buildTurnContext(repeating, makeCharacter(), undefined, undefined, undefined, undefined, { roleplayStyle: DEFAULT_ROLEPLAY_STYLE });
    expect(postHistoryNote).toContain('"she tucks a strand of hair behind her ear"');
  });

  it("can be switched off", () => {
    const { postHistoryNote } = buildTurnContext(repeating, makeCharacter(), undefined, undefined, undefined, undefined, { roleplayStyle: { ...DEFAULT_ROLEPLAY_STYLE, antiRepetition: false } });
    expect(postHistoryNote || "").not.toContain("keep reusing");
  });
});

describe("an attached World (#28)", () => {
  const world: World = {
    id: 7,
    name: "Eldoria",
    premise: "A floating archipelago where storms carry magic.",
    settingDetails: "The Sky Council rules from the capital, Vey.",
    tone: "Hopeful high fantasy",
    loreEntries: [{ id: "l1", keywords: ["sky council"], content: "The Sky Council has nine seats, one per island." }],
  };

  it("adds the world's setting to the prompt", () => {
    const { text } = wholeInstruction(makeCharacter(), undefined, undefined, undefined, [msg(YOU, "hi")], undefined, undefined, undefined, { world });
    expect(text).toContain("This story takes place in the world of Eldoria. A floating archipelago where storms carry magic.");
    expect(text).toContain("The Sky Council rules from the capital, Vey.");
    expect(text).toContain("Tone: Hopeful high fantasy.");
  });

  it("matches the world's lorebook alongside the character's", () => {
    const { text } = wholeInstruction(makeCharacter(), undefined, undefined, undefined, [msg(YOU, "Who sits on the Sky Council?")], undefined, undefined, undefined, { world });
    expect(text).toContain("The Sky Council has nine seats, one per island.");
  });
});

describe("where things stand in the prompt (#142)", () => {
  it("replaces the matched facts, keeps pinned ones, and falls back without it", () => {
    const facts = { memory: ["Sam likes jazz.", "Sam has a sister."], pinnedMemory: ["Sam is allergic to cats."] };
    const withStanding = wholeInstruction(makeCharacter({ ...facts, memoryStanding: { text: "Sam and Aria are close; the jazz night already happened.", at: 1 } })).text;
    expect(withStanding).toContain("Where things stand, from everything you remember");
    expect(withStanding).toContain("the jazz night already happened");
    expect(withStanding).toContain("Sam is allergic to cats.");
    expect(withStanding).not.toContain("Sam has a sister.");
    const without = wholeInstruction(makeCharacter(facts)).text;
    expect(without).not.toContain("Where things stand");
    expect(without).toContain("Sam has a sister.");
  });

  it("still brings in a fact the conversation just touched, which the paragraph left out", () => {
    const aria = makeCharacter({ memory: ["Sam's sister Nora is sick in hospital.", "Sam likes jazz."], memoryStanding: { text: "Sam and Aria are close.", at: 1 } });
    const { text } = wholeInstruction(aria, undefined, undefined, undefined, [msg(YOU, "I visited Nora at the hospital today")]);
    expect(text).toContain("Where things stand");
    expect(text).toContain("Sam's sister Nora is sick in hospital.");
    expect(text).not.toContain("Sam likes jazz.");
  });
});

// A picture's prompt may name you, or someone here without photos; those
// names are kept from the image model too (2026-10-31).
test("the turn context lists everyone else a picture's prompt may name", () => {
  const persona = { id: "p", name: "Vikash" } as UserProfile;
  const room = { otherParticipants: ["Kai", "Lena"], otherParticipantImages: [] } as any;
  expect(buildTurnContext([msg(YOU, "hi")], makeCharacter(), undefined, undefined, persona, room).hideNames).toEqual(["Kai", "Lena", "Vikash"]);
  expect(buildTurnContext([msg(YOU, "hi")], makeCharacter()).hideNames).toEqual([]);
});

describe("tone down and content notes (#254, #256)", () => {
  it("asks for listed things to be softened, after the history", () => {
    const note = buildPostHistoryNote(undefined, undefined, undefined, { toneDown: ["gore", " "] });
    expect(note).toContain("Tone these down");
    expect(note).toContain("gore.");
    expect(buildPostHistoryNote(undefined, undefined, undefined, { toneDown: [" "] })).toBeUndefined();
  });

  it("gives a helper call the same content rule and intensity a reply gets", () => {
    expect(contentNoteFor(undefined, "explicit")).toBeUndefined();
    expect(contentNoteFor("sfw", "explicit")).toBe(SFW_CONTENT_RULE);
    expect(contentNoteFor("nsfw")).toBe(NSFW_CONTENT_RULE);
    expect(contentNoteFor("nsfw", "fade")).toContain("fade to black");
  });
});

describe("buildBackgroundInstruction", () => {
  it("frames the task as continuity notes and carries the chat's content rule", () => {
    const nsfw = buildBackgroundInstruction("nsfw");
    expect(nsfw).toContain("continuity notes");
    expect(nsfw).toContain(NSFW_CONTENT_RULE);
    expect(nsfw).toMatch(/without reproducing explicit detail/);
    expect(buildBackgroundInstruction("sfw")).toContain(SFW_CONTENT_RULE);
    const unrated = buildBackgroundInstruction(undefined);
    expect(unrated).not.toContain(NSFW_CONTENT_RULE);
    expect(unrated).not.toContain(SFW_CONTENT_RULE);
  });
});

describe("a prompt that stays the same between turns (2026-12-19)", () => {
  const character = { id: 1, name: "Mira", prompt: "Be warm.", memory: ["Pinned: the user is Sam.", "The user loves tea."], pinnedMemory: ["Pinned: the user is Sam."] } as unknown as Character;
  const scene = { roleplayStyle: { timeAwareness: true, characterReactions: true, customInstructions: "" }, moodNote: "Mira is a little tired today." } as unknown as Parameters<typeof buildTurnContext>[6];

  it("keeps the system prompt word for word as the chat goes on, with what changes each turn after the chat", () => {
    const early = buildTurnContext([{ role: YOU, txt: "hi", timestamp: Date.now() - 60_000 }], character, undefined, undefined, undefined, undefined, scene);
    const later = buildTurnContext(
      [{ role: YOU, txt: "hi", timestamp: Date.now() - 60_000 }, { role: "ai", txt: "Hey!", timestamp: Date.now() - 50_000 }, { role: YOU, txt: "want some tea?", timestamp: Date.now() }],
      character, ["Answer briefly this time."], undefined, undefined, undefined, scene
    );
    expect(later.systemInstruction).toBe(early.systemInstruction);
    expect(later.postHistoryNote).toContain("Answer briefly this time.");
  });

  // The user's report (2026-12-20): with a living world's notes glued after
  // their message, replies made no sense. The notes go before the chat.
  it("keeps the scene notes in the system prompt, not after the user's message", () => {
    const turn = buildTurnContext([{ role: YOU, txt: "want some tea?", timestamp: Date.now() }], character, undefined, undefined, undefined, undefined, scene);
    expect(turn.systemInstruction).toContain("tired today");
    expect(turn.postHistoryNote || "").not.toContain("tired today");
  });
});
