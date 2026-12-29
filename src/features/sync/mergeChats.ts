import type { Chat, ConversationTree, Message, MessageNode } from "../../types";
import { flattenPath, insertAfterNode, migrateToTree, removeSummaryFromConversation } from "../chat/messageTree";

// A chat changed on two computers between syncs (#275): the messages of
// both, matched by id, in the order they were sent, instead of keeping the
// losing version as an "(other version)" copy. A message on both keeps the
// newer version's copy (an edit, a reaction). Nothing records what was
// deleted, so a message one computer deleted and the other still has comes
// back. Returns undefined when messages have no ids to match by (or the
// tree is broken), and those chats still keep a copy.
export const mergeChats = (newer: Partial<Chat>, older: Partial<Chat>): Partial<Chat> | undefined => {
  if (newer.tree || older.tree) return mergeBranched(newer, older);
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

// ---- Chats with branches ----

interface Side {
  nodes: Record<string, MessageNode>;
  leaf: string | null;
}

// A chat as a tree, a never-branched one as a single line. Undefined when
// its messages can't be matched by id.
const sideOf = (chat: Partial<Chat>): Side | undefined => {
  if (chat.tree) return chat.tree.nodes ? { nodes: chat.tree.nodes, leaf: chat.activeLeafId ?? null } : undefined;
  const content = chat.content || [];
  if (content.some((m) => !m.id)) return undefined;
  const { tree, activeLeafId } = migrateToTree(content);
  return { nodes: tree.nodes, leaf: activeLeafId };
};

interface Splice {
  after: string;
  messages: Message[];
}

// Summaries only this side has are taken out, and put back once the messages
// are merged. A summary sits between two messages, so left in place it would
// make the same message look as if it followed different ones on each side.
const withoutOwnSummaries = (side: Side, other: Side): { side: Side; splices: Splice[] } => {
  let { nodes, leaf } = side;
  const splices: Splice[] = [];
  const own = Object.keys(nodes).filter((id) => nodes[id].message.isCompressionSummary && !other.nodes[id]);
  // From the top down, so one that directly follows another is noted after
  // the message above both, in order.
  const depth = new Map(own.map((id) => [id, flattenPath({ nodes }, id).length]));
  for (const id of own.sort((a, b) => depth.get(a)! - depth.get(b)!)) {
    const node = nodes[id];
    if (!node?.parentId) continue;
    const without = removeSummaryFromConversation({ content: [], tree: { nodes }, activeLeafId: leaf }, id);
    if (!without) continue;
    const kept = without.tree.nodes;
    // The summary, then its acknowledgement when it went too.
    const ack = node.childIds.find((c) => !kept[c]);
    splices.push({ after: node.parentId, messages: [node.message, ...(ack ? [nodes[ack].message] : [])] });
    nodes = kept;
    leaf = without.activeLeafId;
  }
  return { side: { nodes, leaf }, splices };
};

// The two new ends of one conversation as a single run, by time sent. Each
// side's own order always holds, even where a clock was off.
const interleave = (a: Message[], b: Message[]): Message[] => {
  const out: Message[] = [];
  let i = 0;
  let j = 0;
  while (i < a.length && j < b.length) out.push((b[j].timestamp || 0) < (a[i].timestamp || 0) ? b[j++] : a[i++]);
  return [...out, ...a.slice(i), ...b.slice(j)];
};

// Every message and branch of both. The newer version says how the messages
// both have hang together and which branch shows; the older one's own hang
// where they did. When the conversation simply went on from the same message
// on both computers, the two ends become one line, as in a chat without
// branches; a reply regenerated or edited on one is a branch like any other.
const mergeBranched = (newer: Partial<Chat>, older: Partial<Chat>): Partial<Chat> | undefined => {
  const newerSide = sideOf(newer);
  const olderSide = sideOf(older);
  if (!newerSide || !olderSide) return undefined;
  if (Object.keys(olderSide.nodes).every((id) => newerSide.nodes[id])) return newer;

  const { side: theirs, splices: theirSplices } = withoutOwnSummaries(newerSide, olderSide);
  const { side: mine, splices: mySplices } = withoutOwnSummaries(olderSide, newerSide);

  const parentOf = new Map<string, string | null>();
  for (const [id, node] of Object.entries(theirs.nodes)) parentOf.set(id, node.parentId);
  for (const [id, node] of Object.entries(mine.nodes)) if (!theirs.nodes[id]) parentOf.set(id, node.parentId);
  // Messages of mine that sit between two both have (gone on the other
  // computer, say disappeared there) stay between them.
  for (const [id, node] of Object.entries(mine.nodes)) {
    if (!theirs.nodes[id] || !node.parentId || theirs.nodes[node.parentId]) continue;
    let above: string | null = node.parentId;
    while (above && !theirs.nodes[above]) above = mine.nodes[above]?.parentId ?? null;
    if (theirs.nodes[id].parentId === above) parentOf.set(id, node.parentId);
  }

  // Where the two open branches part, and what each has after that.
  const theirPath = flattenPath({ nodes: theirs.nodes }, theirs.leaf);
  const myPath = flattenPath({ nodes: mine.nodes }, mine.leaf);
  let shared = 0;
  while (shared < theirPath.length && shared < myPath.length && theirPath[shared].id === myPath[shared].id) shared++;
  const theirEnd = theirPath.slice(shared);
  const myEnd = myPath.slice(shared);
  const fork = shared ? theirPath[shared - 1].id! : null;
  let leaf = theirs.leaf;
  if (theirEnd.length === 0 && myEnd.length > 0) leaf = mine.leaf;
  else if (
    myEnd.length > 0 &&
    theirEnd.every((m) => !mine.nodes[m.id!]) &&
    myEnd.every((m) => !theirs.nodes[m.id!]) &&
    // Something both have already followed that message, so the new ones are
    // other versions of it, not the conversation going on.
    !Object.values(theirs.nodes).some((n) => n.parentId === fork && mine.nodes[n.id])
  ) {
    let previous = fork;
    for (const m of interleave(theirEnd, myEnd)) {
      parentOf.set(m.id!, previous);
      previous = m.id!;
    }
    leaf = previous;
  }

  const nodes: Record<string, MessageNode> = {};
  parentOf.forEach((parentId, id) => {
    nodes[id] = { ...(theirs.nodes[id] || mine.nodes[id]), parentId, childIds: [] };
  });
  // Branches keep their order: the newer version's, then the older one's own.
  const place = new Map<string, number>();
  for (const side of [theirs, mine]) for (const n of Object.values(side.nodes)) for (const c of n.childIds) if (!place.has(c)) place.set(c, place.size);
  Object.keys(nodes)
    .sort((a, b) => (place.get(a) ?? -1) - (place.get(b) ?? -1))
    .forEach((id) => {
      const parentId = nodes[id].parentId;
      if (parentId && nodes[parentId]) nodes[parentId].childIds.push(id);
    });

  // Both computers may have summed up to the same message: one is enough.
  const summed = new Set(theirSplices.map((s) => s.after));
  let tree: ConversationTree = { nodes };
  for (const { after, messages } of [...theirSplices, ...mySplices.filter((s) => !summed.has(s.after))].reverse()) {
    const spliced = insertAfterNode(tree, after, messages);
    tree = spliced.tree;
    if (leaf === after && spliced.insertedIds.length) leaf = spliced.insertedIds[spliced.insertedIds.length - 1];
  }
  return { ...newer, tree, activeLeafId: leaf, content: flattenPath(tree, leaf), timestamp: Math.max(newer.timestamp || 0, older.timestamp || 0) };
};
