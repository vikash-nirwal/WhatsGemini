import type { Chat, Message } from "../../types";

// A chat changed on two computers between syncs (#275): the messages of
// both, matched by id, in the order they were sent, instead of keeping the
// losing version as an "(other version)" copy. A message on both keeps the
// newer version's copy (an edit, a reaction). Chats with branches aren't
// merged: which branch shows, and where a new one hangs, can't be settled
// from ids alone, so those still keep a copy. Returns undefined then.
export const mergeChats = (newer: Partial<Chat>, older: Partial<Chat>): Partial<Chat> | undefined => {
  if (newer.tree || older.tree) return undefined;
  const theirs = newer.content || [];
  const mine = older.content || [];
  if (theirs.some((m) => !m.id) || mine.some((m) => !m.id)) return undefined;
  const ids = new Set(theirs.map((m) => m.id));
  const extra = mine.filter((m) => !ids.has(m.id));
  if (extra.length === 0) return newer;
  const content: Message[] = [...theirs, ...extra]
    .map((m, i) => ({ m, i }))
    .sort((a, b) => (a.m.timestamp || 0) - (b.m.timestamp || 0) || a.i - b.i)
    .map(({ m }) => m);
  return { ...newer, content, timestamp: Math.max(newer.timestamp || 0, older.timestamp || 0) };
};
