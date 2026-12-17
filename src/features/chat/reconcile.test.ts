import { reconcileChat, reconcileMessages, reconcileTree, sameValue } from "./reconcile";
import { Chat, ConversationTree, Message } from "../../types";

const msg = (id: string, txt: string, extra: Partial<Message> = {}): Message => ({ id, role: "ai", txt, timestamp: 1, ...extra });
const clone = <T,>(value: T): T => JSON.parse(JSON.stringify(value));

describe("sameValue", () => {
  it("treats undefined-valued keys as absent", () => {
    expect(sameValue({ a: 1, b: undefined }, { a: 1 })).toBe(true);
  });

  it("compares nested arrays and objects by value", () => {
    expect(sameValue({ images: ["x"], params: { w: 1 } }, { images: ["x"], params: { w: 1 } })).toBe(true);
    expect(sameValue({ images: ["x"] }, { images: ["y"] })).toBe(false);
    expect(sameValue([1], { 0: 1 })).toBe(false);
  });
});

describe("reconcileMessages", () => {
  it("keeps the previous object for every unchanged message", () => {
    const prev = [msg("a", "hi"), msg("b", "hello")];
    const next = clone(prev);
    next[1].txt = "hello, friend";
    const merged = reconcileMessages(prev, next);
    expect(merged[0]).toBe(prev[0]);
    expect(merged[1]).toBe(next[1]);
  });

  it("returns the previous array when nothing changed", () => {
    const prev = [msg("a", "hi"), msg("b", "hello")];
    expect(reconcileMessages(prev, clone(prev))).toBe(prev);
  });

  it("returns a new array when a message is added", () => {
    const prev = [msg("a", "hi")];
    const next = [...clone(prev), msg("b", "new")];
    const merged = reconcileMessages(prev, next);
    expect(merged).not.toBe(prev);
    expect(merged[0]).toBe(prev[0]);
  });
});

describe("reconcileTree", () => {
  it("keeps unchanged nodes and the whole tree when nothing changed", () => {
    const prev: ConversationTree = { nodes: { a: { id: "a", parentId: null, childrenIds: [], message: msg("a", "hi") } } as any };
    expect(reconcileTree(prev, clone(prev))).toBe(prev);
  });
});

describe("reconcileChat", () => {
  const chat = (): Chat => ({ id: 1, title: "t", timestamp: 1, characterIds: [1], content: [msg("a", "hi"), msg("b", "hello")] } as Chat);

  it("returns the previous chat when a re-read has nothing new", () => {
    const prev = chat();
    expect(reconcileChat(prev, clone(prev))).toBe(prev);
  });

  it("keeps the message list when only a usage total changed", () => {
    const prev = chat();
    const next = { ...clone(prev), totalTokensUsed: 42 };
    const merged = reconcileChat(prev, next);
    expect(merged).not.toBe(prev);
    expect(merged.content).toBe(prev.content);
    expect(merged.characterIds).toBe(prev.characterIds);
    expect(merged.totalTokensUsed).toBe(42);
  });

  it("notices a field that was removed", () => {
    const prev = { ...chat(), tree: { nodes: {} } } as Chat;
    const next = clone(prev);
    delete next.tree;
    expect(reconcileChat(prev, next)).not.toBe(prev);
  });
});
