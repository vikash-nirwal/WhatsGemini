import { mergeChats } from "./mergeChats";
import { addChildNode, flattenPath, migrateToTree, removeNodes, spliceSummaryIntoConversation } from "../chat/messageTree";
import type { Chat, Message } from "../../types";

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
  it("doesn't merge a broken tree, or messages without ids", () => {
    expect(mergeChats({ content: [], tree: {} as any }, { content: [] })).toBeUndefined();
    expect(mergeChats(chatOf([msg("a", 1)]), { content: [{ role: "you", txt: "old" } as Message] })).toBeUndefined();
  });
});

type Tree = Pick<Chat, "content" | "tree" | "activeLeafId">;
const chatOf = (content: Message[]): Tree => migrateToTree(content);
// A message added under `parent`, which becomes the open branch.
const add = (chat: Tree, parent: string | null, m: Message): Tree => {
  const { tree, nodeId } = addChildNode(chat.tree!, parent, m);
  return { tree, activeLeafId: nodeId, content: flattenPath(tree, nodeId) };
};
const summary = (id: string): Message[] => [
  { ...msg(id, 99), isCompressionSummary: true } as Message,
  { ...msg(`${id}-ok`, 99), isSystem: true } as Message,
];
const summed = (chat: Tree, after: string, id: string): Tree => spliceSummaryIntoConversation(chat as Chat, after, -1, summary(id))!;
const shown = (chat: Partial<Chat>) => chat.content!.map((m) => m.id);

// Every message hangs from one that's there and lists it back, once, and the
// open branch is what the chat shows.
const expectSound = (chat: Partial<Chat>) => {
  const nodes = chat.tree!.nodes;
  for (const [id, node] of Object.entries(nodes)) {
    expect(node.id).toBe(id);
    if (node.parentId) expect(nodes[node.parentId].childIds.filter((c) => c === id)).toHaveLength(1);
    for (const c of node.childIds) expect(nodes[c].parentId).toBe(id);
    let steps = 0;
    for (let at: string | null = id; at; at = nodes[at].parentId) expect(++steps).toBeLessThanOrEqual(Object.keys(nodes).length);
  }
  expect(chat.content).toEqual(flattenPath(chat.tree!, chat.activeLeafId));
};

describe("mergeChats, chats with branches (#275)", () => {
  // a - b, then two versions of the reply: c and c2, with c2 open.
  const base = add(chatOf([msg("a", 1), msg("b", 2), msg("c", 3)]), "b", msg("c2", 4));

  it("makes one line of a conversation that went on on both computers", () => {
    const there = add(add(base, "c2", msg("t1", 10)), "t1", msg("t2", 30));
    const here = add(add(base, "c2", msg("h1", 20)), "h1", msg("h2", 40));
    const merged = mergeChats(there, here)!;
    expect(shown(merged)).toEqual(["a", "b", "c2", "t1", "h1", "t2", "h2"]);
    expect(merged.tree!.nodes.b.childIds).toEqual(["c", "c2"]);
    expectSound(merged);
    // Merged again with either version, nothing more changes.
    expect(mergeChats(merged, here)).toBe(merged);
    expect(mergeChats(merged, there)).toBe(merged);
  });

  it("keeps a regenerated reply as another version, with the newer computer's open", () => {
    const there = add(base, "c2", msg("t1", 10));
    const here = add(base, "b", msg("c3", 20));
    const merged = mergeChats(there, here)!;
    expect(shown(merged)).toEqual(["a", "b", "c2", "t1"]);
    expect(merged.tree!.nodes.b.childIds).toEqual(["c", "c2", "c3"]);
    expectSound(merged);
  });

  it("shows this computer's messages when the other only changed something else", () => {
    const merged = mergeChats({ ...base, title: "Renamed" }, add(base, "c2", msg("h1", 20)))!;
    expect(merged.title).toBe("Renamed");
    expect(shown(merged)).toEqual(["a", "b", "c2", "h1"]);
    expectSound(merged);
  });

  it("merges a chat that got its first branch on one computer only", () => {
    const flat = [msg("a", 1), msg("b", 2), msg("c", 3)];
    const branched = add(chatOf(flat), "b", msg("c2", 4));
    for (const [newer, older] of [[{ content: [...flat, msg("d", 5)] }, branched], [branched, { content: [...flat, msg("d", 5)] }]]) {
      const merged = mergeChats(newer, older)!;
      expect(Object.keys(merged.tree!.nodes).sort()).toEqual(["a", "b", "c", "c2", "d"]);
      expect(merged.tree!.nodes.c.childIds).toEqual(["d"]);
      expectSound(merged);
    }
  });

  it("keeps a summary made on either computer where it was", () => {
    const longer = add(base, "c2", msg("t1", 10));
    for (const [newer, older] of [[longer, summed(base, "a", "s")], [summed(base, "a", "s"), longer]]) {
      const merged = mergeChats(newer, older)!;
      expect(shown(merged)).toEqual(["a", "s", "s-ok", "b", "c2", "t1"]);
      expectSound(merged);
    }
  });

  it("keeps one summary when both summed up to the same message", () => {
    const merged = mergeChats(summed(add(base, "c2", msg("t1", 10)), "a", "s1"), summed(add(base, "c2", msg("h1", 20)), "a", "s2"))!;
    expect(shown(merged)).toEqual(["a", "s1", "s1-ok", "b", "c2", "t1", "h1"]);
    expectSound(merged);
  });

  it("keeps two summaries in a row in order, and one at the end as the end", () => {
    const twice = summed(summed(base, "c2", "s1"), "s1-ok", "s2");
    const merged = mergeChats({ ...base, title: "x" }, twice)!;
    expect(shown(merged)).toEqual(["a", "b", "c2", "s1", "s1-ok", "s2", "s2-ok"]);
    expectSound(merged);
  });

  it("keeps a message the other computer lost in its place", () => {
    const tree = removeNodes(base.tree!, new Set(["b"]));
    const without = { tree, activeLeafId: "c2", content: flattenPath(tree, "c2") };
    for (const [newer, older] of [[without, base], [base, { ...without, ...add(without, "c2", msg("h", 9)) }]]) {
      const merged = mergeChats(newer, older)!;
      expect(shown(merged).slice(0, 3)).toEqual(["a", "b", "c2"]);
      expectSound(merged);
    }
  });

  it("never loses a message or breaks the tree, whatever was done on each side", () => {
    let seed = 7;
    const rand = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
    for (let round = 0; round < 300; round++) {
      const grow = (chat: Tree, who: string) => {
        for (let i = 0; i < rand(6); i++) {
          const ids = Object.keys(chat.tree!.nodes);
          const at = rand(2) ? chat.activeLeafId! : ids[rand(ids.length)];
          const id = `${who}${i}`;
          chat = rand(4) ? add(chat, at, msg(id, rand(50))) : summed(chat, at, id);
        }
        return chat;
      };
      const start = grow(base, "x");
      const there = grow(start, "t");
      const here = grow(start, "h");
      const merged = mergeChats(there, here)!;
      if (merged === there) continue;
      expectSound(merged);
      const real = (c: Partial<Chat>) => Object.values(c.tree!.nodes).filter((n) => !n.message.isCompressionSummary && !n.message.isSystem).map((n) => n.id);
      expect(real(merged).sort()).toEqual(Array.from(new Set([...real(there), ...real(here)])).sort());
    }
  });
});
