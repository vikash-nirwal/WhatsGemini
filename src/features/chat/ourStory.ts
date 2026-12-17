import { Character, Chat, Message, MemoryCategory, MemoryFactDates } from "../../types";

// Our story (#278): a timeline of you and a character, built from what the
// app already keeps (no model call): the first messages, chapters, starred
// moments, gifts, inside jokes, plans, letters, album photos sent on a date,
// relationship memories with the day they were learned, and round-number
// message counts. Oldest first, so it reads as a story.

export type StoryEventKind = "first" | "chapter" | "starred" | "gift" | "joke" | "plan" | "letter" | "photo" | "memory" | "milestone";

export interface StoryEvent {
  at: number;
  kind: StoryEventKind;
  title: string;
  detail?: string;
}

const MILESTONES = [100, 500, 1000, 2500, 5000, 10000];
const SNIPPET = 160;

const snippet = (text: string | undefined) => {
  const clean = (text || "").replace(/\[Image Context:[\s\S]*?\]/gi, "").replace(/\s+/g, " ").trim();
  return clean.length > SNIPPET ? `${clean.slice(0, SNIPPET - 1)}…` : clean;
};

// The messages that count as the two of you talking: not notices, summaries
// or narration.
const spoken = (messages: Message[]) => messages.filter((m) => !m.isSystem && !m.isCompressionSummary && m.timestamp);

// The facts a 1:1 chat uses: its own when it keeps them apart, otherwise the
// character's.
const memorySource = (chat: Chat, character: Character): { memory: string[]; categories: Record<string, MemoryCategory>; dates: Record<string, MemoryFactDates> } =>
  chat.memoryScope === "chat"
    ? { memory: chat.memory || [], categories: chat.memoryCategories || {}, dates: chat.memoryDates || {} }
    : { memory: [...(character.pinnedMemory || []), ...(character.memory || [])], categories: character.memoryCategories || {}, dates: character.memoryDates || {} };

export const buildOurStory = (chat: Chat, character: Character, userName = "You"): StoryEvent[] => {
  const name = character.name;
  const events: StoryEvent[] = [];
  const talk = spoken(chat.content || []);

  const first = talk[0];
  if (first?.timestamp) events.push({ at: first.timestamp, kind: "first", title: "Where it started", detail: snippet(first.txt) });

  talk.forEach((m, i) => {
    const count = i + 1;
    if (MILESTONES.includes(count) && m.timestamp) events.push({ at: m.timestamp, kind: "milestone", title: `${count.toLocaleString()} messages` });
    if (m.bookmarked && m.timestamp) events.push({ at: m.timestamp, kind: "starred", title: m.role === "you" ? `${userName} said` : `${name} said`, detail: snippet(m.txt) });
  });

  for (const m of chat.content || []) {
    if (m.chapterTitle && m.timestamp) events.push({ at: m.timestamp, kind: "chapter", title: `Chapter: ${m.chapterTitle}`, detail: m.chapterRecap ? snippet(m.chapterRecap) : undefined });
  }

  for (const gift of character.gifts || []) {
    if (gift.chatId !== undefined && gift.chatId !== chat.id) continue;
    events.push({ at: gift.at, kind: "gift", title: gift.from === "you" ? `${userName} gave ${name} a gift` : `${name} gave ${userName === "You" ? "you" : userName} a gift`, detail: gift.what });
  }

  for (const joke of chat.insideJokes || []) events.push({ at: joke.at, kind: "joke", title: "An inside joke", detail: joke.text });

  for (const plan of chat.plans || []) {
    events.push({ at: plan.createdAt, kind: "plan", title: "Made a plan", detail: [plan.what, plan.when || plan.date].filter(Boolean).join(", ") });
    if (plan.doneAt) events.push({ at: plan.doneAt, kind: "plan", title: "Did what you planned", detail: plan.what });
  }

  for (const letter of character.letters || []) {
    if (letter.chatId !== undefined && letter.chatId !== chat.id) continue;
    events.push({ at: letter.at, kind: "letter", title: `${name} wrote you a letter`, detail: snippet(letter.text) });
  }

  for (const photo of character.album || []) {
    if (photo.sentAt) events.push({ at: photo.sentAt, kind: "photo", title: `${name} sent a photo from their album`, detail: photo.caption });
  }

  const { memory, categories, dates } = memorySource(chat, character);
  for (const fact of memory) {
    const learned = dates[fact]?.learnedAt;
    if (categories[fact] === "relationship" && learned) events.push({ at: learned, kind: "memory", title: `${name} remembers`, detail: fact });
  }

  // Same-moment events keep the order they were added in (sort is stable).
  return events.sort((a, b) => a.at - b.at);
};

// "Known each other 3 months": from the first message to now.
export const knownFor = (events: StoryEvent[], now = Date.now()): string | undefined => {
  const start = events.find((e) => e.kind === "first")?.at;
  if (!start) return undefined;
  const days = Math.floor((now - start) / 86_400_000);
  if (days < 1) return "Since today";
  if (days < 14) return `${days} ${days === 1 ? "day" : "days"}`;
  if (days < 60) return `${Math.floor(days / 7)} weeks`;
  if (days < 730) return `${Math.floor(days / 30)} months`;
  return `${Math.floor(days / 365)} years`;
};
