import { Chat, ConversationTree, Message } from "../../types";

// Structural equality for stored chat data (plain JSON-like values read back
// from IndexedDB). Keys holding `undefined` count as absent, since a record
// built in memory and the same record read back from the database can differ
// in whether such a key exists at all.
export const sameValue = (a: unknown, b: unknown): boolean => {
  if (a === b) return true;
  if (Array.isArray(a)) {
    return Array.isArray(b) && a.length === b.length && a.every((v, i) => sameValue(v, b[i]));
  }
  if (a && b && typeof a === "object" && typeof b === "object" && !Array.isArray(b)) {
    const aRec = a as Record<string, unknown>;
    const bRec = b as Record<string, unknown>;
    const aKeys = Object.keys(aRec).filter((k) => aRec[k] !== undefined);
    const bKeys = Object.keys(bRec).filter((k) => bRec[k] !== undefined);
    return aKeys.length === bKeys.length && aKeys.every((k) => sameValue(aRec[k], bRec[k]));
  }
  return false;
};

// A freshly written or re-read chat arrives as all-new objects. These keep the
// previous object wherever nothing actually changed, so memoized message rows
// and sidebar rows only re-render for what really did change.
export const reconcileMessages = (prev: Message[] | undefined, next: Message[]): Message[] => {
  if (!prev || prev.length === 0) return next;
  const prevById = new Map<string, Message>();
  prev.forEach((m) => { if (m.id) prevById.set(m.id, m); });
  let changed = prev.length !== next.length;
  const merged = next.map((m, i) => {
    const old = m.id ? prevById.get(m.id) : prev[i];
    const kept = old && sameValue(old, m) ? old : m;
    if (kept !== prev[i]) changed = true;
    return kept;
  });
  return changed ? merged : prev;
};

export const reconcileTree = (prev: ConversationTree | undefined, next: ConversationTree | undefined): ConversationTree | undefined => {
  if (!prev || !next) return next;
  const prevIds = Object.keys(prev.nodes);
  let changed = prevIds.length !== Object.keys(next.nodes).length;
  const nodes: ConversationTree["nodes"] = {};
  for (const [id, node] of Object.entries(next.nodes)) {
    const old = prev.nodes[id];
    if (old && sameValue(old, node)) {
      nodes[id] = old;
    } else {
      nodes[id] = node;
      changed = true;
    }
  }
  return changed ? { ...next, nodes } : prev;
};

// The previous chat object itself when nothing in it changed, otherwise the
// new one with every unchanged field, message and tree node carried over.
export const reconcileChat = (prev: Chat | undefined, next: Chat): Chat => {
  if (!prev) return next;
  const prevRec = prev as unknown as Record<string, unknown>;
  const nextRec = next as unknown as Record<string, unknown>;
  const merged: Record<string, unknown> = {};
  let changed = false;
  for (const key of Object.keys(nextRec)) {
    let value: unknown;
    if (key === "content") value = reconcileMessages(prev.content, next.content);
    else if (key === "tree") value = reconcileTree(prev.tree, next.tree);
    else value = sameValue(prevRec[key], nextRec[key]) ? prevRec[key] : nextRec[key];
    if (value !== prevRec[key]) changed = true;
    merged[key] = value;
  }
  // A field the new copy no longer has (e.g. a cleared tree) is a change too.
  if (Object.keys(prevRec).some((key) => prevRec[key] !== undefined && !(key in nextRec))) changed = true;
  return changed ? (merged as unknown as Chat) : prev;
};
