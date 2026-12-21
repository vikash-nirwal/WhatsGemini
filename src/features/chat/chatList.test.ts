import { lastPreview, liveFirst, restoredChatTitle, splitArchived, unreadCount, unreadStart } from "./chatList";
import { Message } from "../../types";

const msg = (role: "you" | "ai", timestamp: number, extra: Partial<Message> = {}): Message => ({ role, txt: `${role} at ${timestamp}`, timestamp, ...extra } as Message);

describe("a WhatsApp chat list (#115)", () => {
  it("counts replies since you last looked", () => {
    const content = [msg("you", 1), msg("ai", 2), msg("ai", 5), msg("ai", 6, { isSystem: true })];
    expect(unreadCount({ content, readAt: 3 })).toBe(1);
    expect(unreadCount({ content, readAt: 10 })).toBe(0);
  });

  it("without a read time, counts only the texts they sent first since you wrote", () => {
    expect(unreadCount({ content: [msg("you", 1), msg("ai", 2)] })).toBe(0);
    expect(unreadCount({ content: [msg("you", 1), msg("ai", 2), msg("ai", 9, { notes: ["texted-first"] }), msg("ai", 12, { notes: ["texted-first"] })] })).toBe(2);
    expect(unreadCount({ content: [] })).toBe(0);
  });

  it("previews the last message in one plain line", () => {
    expect(lastPreview({ content: [msg("you", 1, { txt: "*waves* **hi** there" })] })).toEqual({ text: "waves hi there", fromYou: true, speakerId: undefined });
    expect(lastPreview({ content: [msg("ai", 1, { txt: "", images: ["local:1"], speakerId: 4 })] })).toEqual({ text: "📷 Photo", fromYou: false, speakerId: 4 });
    expect(lastPreview({ content: [msg("ai", 1, { isVoiceNote: true })] })?.text).toBe("🎤 Voice message");
    expect(lastPreview({ content: [msg("ai", 1, { txt: "x".repeat(200) })] })?.text).toHaveLength(90);
    expect(lastPreview({ content: [msg("you", 1, { isNarration: true })] })).toBeUndefined();
  });

  it("keeps archived chats out of the list unless searching", () => {
    const items = [{ chat: { archived: true } }, { chat: {} }];
    expect(splitArchived(items, false)).toEqual({ shown: [items[1]], archived: [items[0]] });
    expect(splitArchived(items, true)).toEqual({ shown: items, archived: [] });
  });
});

describe("unreadStart", () => {
  const m = (id: string, role: "you" | "ai", timestamp: number, extra: Partial<Message> = {}) => ({ id, role, txt: id, timestamp, ...extra } as Message);
  const chat = [m("a", "you", 1), m("b", "ai", 2), m("c", "ai", 5), m("note", "ai", 6, { isRoomEvent: true }), m("d", "ai", 7)];

  it("starts at the first reply after you last read, counting the replies since", () => {
    expect(unreadStart(chat, 3, 10)).toEqual({ id: "c", count: 2 });
  });

  it("is gone when everything was read, the chat was never marked, or you've written since", () => {
    expect(unreadStart(chat, 7, 10)).toBeUndefined();
    expect(unreadStart(chat, undefined, 10)).toBeUndefined();
    expect(unreadStart([...chat, m("e", "you", 8)], 3, 10)).toBeUndefined();
  });

  it("doesn't count replies that came in after the chat was opened", () => {
    expect(unreadStart(chat, 3, 5)).toEqual({ id: "c", count: 1 });
    expect(unreadStart(chat, 7, 7)).toBeUndefined();
  });
});

describe("restoredChatTitle", () => {
  const archived = { id: 1, title: "Aria" };

  it("keeps the name when no chat in the list has it", () => {
    expect(restoredChatTitle(archived, [archived, { id: 2, title: "Kai" }])).toBe("Aria");
  });

  it("takes the next free number when a chat in the list has the name", () => {
    expect(restoredChatTitle(archived, [archived, { id: 2, title: "aria " }])).toBe("Aria (2)");
    expect(restoredChatTitle(archived, [{ id: 2, title: "Aria" }, { id: 3, title: "Aria (2)" }])).toBe("Aria (3)");
  });

  it("ignores other archived chats, which aren't in the list", () => {
    expect(restoredChatTitle(archived, [{ id: 2, title: "Aria", archived: true }])).toBe("Aria");
  });

  it("numbers from the base name rather than stacking numbers", () => {
    expect(restoredChatTitle({ id: 1, title: "Aria, Kai (2)" }, [{ id: 2, title: "Aria, Kai (2)" }])).toBe("Aria, Kai (3)");
  });
});

describe("liveFirst", () => {
  it("picks the chat in use over an archived one, else the archived one", () => {
    expect(liveFirst([{ id: 1, archived: true }, { id: 2 }])?.id).toBe(2);
    expect(liveFirst([{ id: 1, archived: true }])?.id).toBe(1);
    expect(liveFirst([])).toBeUndefined();
  });
});
