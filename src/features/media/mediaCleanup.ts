import { Table } from "dexie";
import { ConversationTree, Message } from "../../types";
import { db } from "../../services/dbService";
import { isMediaRef, mediaIdOf, mediaRefsIn } from "./mediaRefs";

// Freeing the space pictures take (2026-12-17). Stored pictures live in
// their own table, named from chats by "media:<id>", and deleting a message,
// a chat or a character only ever removed the name: the picture stayed, out
// of sight, so the space a library took only grew. A picture is cleared once
// nothing names it any more - no chat or branch, character, world,
// adventure, saved setting or anything kept in localStorage (personas,
// statuses).

// A picture is stored a moment before the chat that names it is saved, and
// a restore puts pictures back before the chats; one younger than this is
// never taken for unused, so a cleanup can't race either.
export const RECENT_MS = 10 * 60 * 1000;

export interface MediaEntry {
  id: string;
  size: number;
  createdAt: number;
}

export const pickUnused = (entries: MediaEntry[], used: Set<string>, now: number, recentMs = RECENT_MS): MediaEntry[] =>
  entries.filter((e) => !used.has(e.id) && now - e.createdAt >= recentMs);

const refsInLocalStorage = (found: Set<string>) => {
  for (let i = 0; i < localStorage.length; i++) {
    const key = localStorage.key(i);
    const raw = key ? localStorage.getItem(key) : null;
    if (!raw || !raw.includes("media:")) continue;
    try {
      mediaRefsIn(JSON.parse(raw), found);
    } catch {
      mediaRefsIn(raw, found);
    }
  }
};

// Every stored picture something still names. Read a record at a time, so a
// big library isn't all held at once.
export const usedMediaIds = async (): Promise<Set<string>> => {
  const found = new Set<string>();
  const tables = [db.chats, db.characters, db.worlds, db.adventures, db.settings] as Table<unknown, unknown>[];
  for (const table of tables) await table.each((row) => void mediaRefsIn(row, found));
  refsInLocalStorage(found);
  return found;
};

// The pictures' sizes come from their Blobs, which IndexedDB hands over
// without reading what's in them.
const mediaEntries = async (): Promise<MediaEntry[]> => {
  const entries: MediaEntry[] = [];
  await db.media.each((r) => void entries.push({ id: r.id, size: r.blob?.size || 0, createdAt: r.createdAt || 0 }));
  return entries;
};

const total = (entries: MediaEntry[]) => entries.reduce((sum, e) => sum + e.size, 0);

export interface MediaUsage {
  count: number;
  bytes: number;
  unusedCount: number;
  unusedBytes: number;
  // What the whole app takes in this browser, and what it may take, when
  // the browser says.
  usage?: number;
  quota?: number;
}

export const measureMedia = async (now = Date.now()): Promise<MediaUsage> => {
  const [entries, used] = await Promise.all([mediaEntries(), usedMediaIds()]);
  const unused = pickUnused(entries, used, now);
  const estimate = await navigator.storage?.estimate?.().catch(() => undefined);
  return { count: entries.length, bytes: total(entries), unusedCount: unused.length, unusedBytes: total(unused), usage: estimate?.usage, quota: estimate?.quota };
};

// One cleanup at a time: two at once would only do the same work twice.
let running: Promise<{ count: number; bytes: number }> | null = null;
export const clearUnusedMedia = (now = Date.now()): Promise<{ count: number; bytes: number }> => {
  running ??= (async () => {
    const [entries, used] = await Promise.all([mediaEntries(), usedMediaIds()]);
    const unused = pickUnused(entries, used, now);
    if (unused.length) await db.media.bulkDelete(unused.map((e) => e.id));
    return { count: unused.length, bytes: total(unused) };
  })().finally(() => {
    running = null;
  });
  return running;
};

// After a chat, character or adventure is deleted: its pictures go too,
// quietly, and a failure only leaves them for the next time.
export const sweepUnusedMedia = () => {
  void clearUnusedMedia().catch((err) => console.warn("Clearing unused pictures failed (non-fatal):", err));
};

// After a message is deleted (#273): the same sweep, half a minute after
// the last delete, so clearing a run of messages reads the library once.
// A picture may still be in a forwarded copy, so nothing goes per message.
export const SWEEP_DELAY_MS = 30_000;
let sweepTimer: ReturnType<typeof setTimeout> | undefined;
export const sweepUnusedMediaSoon = () => {
  if (sweepTimer) clearTimeout(sweepTimer);
  sweepTimer = setTimeout(() => {
    sweepTimer = undefined;
    sweepUnusedMedia();
  }, SWEEP_DELAY_MS);
};

type ChatPart = { content?: Message[]; tree?: ConversationTree };

// The chat without the pictures in `gone`, in its messages and its branches;
// the same object when it had none of them. The messages themselves stay.
export const withoutPictures = <T extends ChatPart>(chat: T, gone: Set<string>): T => {
  const drop = (list: string[] | undefined) => (list && list.some((src) => gone.has(src)) ? list.filter((src) => !gone.has(src)) : list);
  const mapMessage = (m: Message): Message => {
    const images = drop(m.images);
    const videos = drop(m.videos);
    if (images === m.images && videos === m.videos) return m;
    // Drafts are known by position, so they move with the pictures kept.
    const kept = (m.images || []).map((src, i) => (gone.has(src) ? -1 : i)).filter((i) => i >= 0);
    const draftShots = m.draftShots?.map((d) => kept.indexOf(d)).filter((d) => d >= 0);
    return { ...m, images, videos, draftShots: draftShots?.length ? draftShots : undefined };
  };
  let changed = false;
  const content = chat.content?.map((m) => {
    const next = mapMessage(m);
    if (next !== m) changed = true;
    return next;
  });
  let tree = chat.tree;
  if (chat.tree?.nodes) {
    const nodes: ConversationTree["nodes"] = {};
    for (const [id, node] of Object.entries(chat.tree.nodes)) {
      const message = node?.message ? mapMessage(node.message) : undefined;
      if (message && message !== node.message) {
        changed = true;
        nodes[id] = { ...node, message };
      } else nodes[id] = node;
    }
    tree = { ...chat.tree, nodes };
  }
  return changed ? { ...chat, ...(chat.content ? { content } : {}), ...(chat.tree ? { tree } : {}) } : chat;
};

// Deletes pictures you picked: out of every chat that shows them and every
// character's gallery, then the stored copies nothing else names. A picture
// in a save folder on your computer stays there; only the app forgets it.
export const deletePictures = async (srcs: string[]): Promise<number> => {
  const gone = new Set(srcs);
  if (!gone.size) return 0;
  await db.transaction("rw", db.chats, db.characters, async () => {
    await db.chats.toCollection().modify((chat, ref) => {
      const next = withoutPictures(chat, gone);
      if (next !== chat) ref.value = next;
    });
    await db.characters.toCollection().modify((character) => {
      if (character.gallery?.some((src) => gone.has(src))) character.gallery = character.gallery.filter((src) => !gone.has(src));
      if (character.faceImages?.some((src) => gone.has(src))) {
        const faces = character.faceImages.filter((src) => !gone.has(src));
        character.faceImages = faces.length ? faces : undefined;
      }
      if (character.wardrobe?.some((o) => o.picture && gone.has(o.picture))) {
        character.wardrobe = character.wardrobe.map((o) => (o.picture && gone.has(o.picture) ? { ...o, picture: undefined } : o));
      }
    });
  });
  const stored = srcs.filter(isMediaRef).map(mediaIdOf);
  if (stored.length) {
    const used = await usedMediaIds();
    const free = stored.filter((id) => !used.has(id));
    if (free.length) await db.media.bulkDelete(free);
  }
  return gone.size;
};

export const formatBytes = (bytes: number): string =>
  bytes >= 1e9 ? `${(bytes / 1e9).toFixed(1)} GB` : bytes >= 1e6 ? `${(bytes / 1e6).toFixed(1)} MB` : bytes >= 1e3 ? `${Math.round(bytes / 1e3)} KB` : `${bytes} B`;
