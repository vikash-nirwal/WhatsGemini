import { Chat, Message } from "../../types";
import { AI, YOU } from "../../utils/constants";

// A WhatsApp chat list (#115): unread counts, the last message's preview
// and the archived row. Display only; the chat page sets `readAt`.

// Messages a person would see as the conversation: not summaries, system
// notes, narration lines or room events.
const conversation = (content: Message[] | undefined): Message[] =>
  (content || []).filter((m) => !m.isSystem && !m.isCompressionSummary && !m.isNarration && !m.isRoomEvent);

// Replies since you last looked. A chat never opened since this existed
// has no `readAt`; there only the texts they sent first since you last
// wrote count, so old chats don't all light up at once.
export const unreadCount = (chat: Pick<Chat, "content" | "readAt">): number => {
  const messages = conversation(chat.content);
  if (chat.readAt != null) return messages.filter((m) => m.role === AI && (m.timestamp || 0) > chat.readAt!).length;
  let count = 0;
  for (let i = messages.length - 1; i >= 0 && messages[i].role === AI; i--) {
    if (messages[i].notes?.includes("texted-first")) count++;
  }
  return count;
};

export interface ChatPreview {
  text: string;
  fromYou: boolean;
  speakerId?: number;
}

const PREVIEW_MAX = 90;
// Same as imageGeneration's stripImageContextTag, kept here so the list
// doesn't load the AI client.
const IMAGE_CONTEXT_TAG = /\n*\[Image Context:[\s\S]*?\]\s*$/i;

// The last message, as one plain line: no markdown marks, a photo or a
// voice note said in words, the way WhatsApp's list shows them.
export const lastPreview = (chat: Pick<Chat, "content">): ChatPreview | undefined => {
  const messages = conversation(chat.content);
  const last = messages[messages.length - 1];
  if (!last) return undefined;
  const plain = (last.txt || "").replace(IMAGE_CONTEXT_TAG, "")
    .replace(/[*_~`#>]+/g, "")
    .replace(/\s+/g, " ")
    .trim();
  let text = plain;
  if (last.isVoiceNote) text = "🎤 Voice message";
  else if (!plain && last.images?.length) text = "📷 Photo";
  else if (!plain && last.videos?.length) text = "🎥 Video";
  else if (last.images?.length) text = `📷 ${plain}`;
  if (text.length > PREVIEW_MAX) text = `${text.slice(0, PREVIEW_MAX - 1).trimEnd()}…`;
  return { text, fromYou: last.role === YOU, speakerId: last.speakerId };
};

// Archived chats leave the main list for an "Archived" row, unless a
// search is on (search finds them anyway).
export const splitArchived = <T extends { chat: Pick<Chat, "archived"> }>(items: T[], searching: boolean): { shown: T[]; archived: T[] } =>
  searching ? { shown: items, archived: [] } : { shown: items.filter((i) => !i.chat.archived), archived: items.filter((i) => i.chat.archived) };

// Of someone's chats, the one in use before an archived one. Archiving puts
// a chat away, so starting a chat with them begins a new one; where an
// archived chat still says something (a block, the "Archived" badge), it's
// the fallback.
export const liveFirst = <T extends Pick<Chat, "archived">>(chats: T[]): T | undefined => chats.find((c) => !c.archived) ?? chats[0];

// The name an unarchived chat comes back under. While it was away a new chat
// with the same people may have taken its name (a new chat is named after
// them), and two "Aria" rows can't be told apart, so it takes the next free
// "Aria (2)", "Aria (3)"… Its own number, if it had one, isn't kept, and
// names are compared ignoring case and spacing at the ends.
export const restoredChatTitle = (chat: Pick<Chat, "id" | "title">, chats: Pick<Chat, "id" | "title" | "archived">[]): string => {
  const norm = (t: string) => t.trim().toLowerCase();
  const taken = new Set(chats.filter((c) => c.id !== chat.id && !c.archived).map((c) => norm(c.title || "")));
  const title = chat.title || "";
  if (!taken.has(norm(title))) return title;
  const base = title.trim().replace(/\s*\(\d+\)$/, "") || title.trim();
  for (let n = 2; ; n++) {
    const next = `${base} (${n})`;
    if (!taken.has(norm(next))) return next;
  }
};

// Where the unread messages start in an open chat, for the "3 unread
// messages" line other chat apps show: the first reply that came in after
// you last read the chat (`since`) and before you opened it (`until`), so
// replies arriving while you're there don't move it. Gone once you've
// written after them.
export const unreadStart = (messages: Message[], since: number | undefined, until: number): { id: string; count: number } | undefined => {
  if (since == null) return undefined;
  const unread = (m: Message) => m.role === AI && !m.isSystem && !m.isCompressionSummary && !m.isNarration && !m.isRoomEvent && (m.timestamp || 0) > since && (m.timestamp || 0) <= until;
  const first = messages.findIndex(unread);
  if (first < 0 || !messages[first].id) return undefined;
  const after = messages.slice(first);
  if (after.some((m) => m.role === YOU && !m.isNarration)) return undefined;
  return { id: messages[first].id!, count: after.filter(unread).length };
};
