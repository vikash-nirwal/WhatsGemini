import { Message } from "src/types";

// A character's gallery, newest picture first. The saved gallery has no
// dates, but pictures are appended to it as they're made, so its order is
// already oldest to newest; chat pictures carry their message's time. A
// gallery picture also seen in a chat takes that message's time, and one
// that isn't takes the time of the gallery picture before it, so the two
// lists interleave in the order the pictures arrived.
export const galleryNewestFirst = (gallery: string[], messages: Message[]): string[] => {
  const seenAt = new Map<string, number>();
  for (const msg of messages) {
    for (const src of msg.images || []) {
      const at = msg.timestamp ?? 0;
      const known = seenAt.get(src);
      if (known === undefined || at < known) seenAt.set(src, at);
    }
  }

  const entries: { src: string; at: number; order: number }[] = [];
  const placed = new Set<string>();
  let lastAt = 0;
  gallery.forEach((src) => {
    if (placed.has(src)) return;
    placed.add(src);
    lastAt = Math.max(lastAt, seenAt.get(src) ?? lastAt);
    entries.push({ src, at: lastAt, order: entries.length });
  });
  seenAt.forEach((at, src) => {
    if (placed.has(src)) return;
    placed.add(src);
    entries.push({ src, at, order: entries.length });
  });

  // Ties keep the later-added picture first, so a series made in one
  // message still reads newest first.
  return entries.sort((a, b) => b.at - a.at || b.order - a.order).map((e) => e.src);
};
