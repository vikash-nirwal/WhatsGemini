import { mergeChats } from "./mergeChats";
import type { Message } from "../../types";

const msg = (id: string, at: number, txt = id): Message => ({ id, timestamp: at, role: "you", txt } as Message);

describe("mergeChats (#275)", () => {
  it("keeps the messages of both, in the order sent", () => {
    const shared = [msg("a", 1), msg("b", 2)];
    const there = { title: "Aria", timestamp: 5, content: [...shared, msg("c", 5)] };
    const here = { title: "Aria", timestamp: 4, content: [...shared, msg("d", 4)] };
    const merged = mergeChats(there, here)!;
    expect(merged.content!.map((m) => m.id)).toEqual(["a", "b", "d", "c"]);
    expect(merged.timestamp).toBe(5);
  });
  it("prefers the newer copy of a message on both", () => {
    const merged = mergeChats({ content: [msg("a", 1, "edited")] }, { content: [msg("a", 1, "first")] })!;
    expect(merged.content).toEqual([msg("a", 1, "edited")]);
  });
  it("doesn't merge chats with branches", () => {
    expect(mergeChats({ content: [], tree: {} as any }, { content: [] })).toBeUndefined();
  });
});
