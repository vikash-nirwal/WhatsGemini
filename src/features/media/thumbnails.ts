// Small copies of pictures for grids (2026-12-17). A big character gallery
// drew every picture at full size at once - often 1000+ pixels each, and
// blurred again for an 18+ character - and the page stopped answering. A
// tile only needs a few hundred pixels: the copy is made once per visit, a
// few at a time, and the full picture is only read for the fullscreen view.

// Made copies, by picture and size, as object URLs kept for the visit. The
// oldest go past this many, which only means making them again.
const MAX_KEPT = 600;
const kept = new Map<string, Promise<string | null>>();

// Decoding a big picture takes memory; a few at a time keeps a fast scroll
// through hundreds of them from asking for it all at once.
const AT_ONCE = 3;
let running = 0;
const waiting: (() => void)[] = [];
const slot = async () => {
  if (running >= AT_ONCE) await new Promise<void>((resolve) => waiting.push(resolve));
  running++;
};
const release = () => {
  running--;
  waiting.shift()?.();
};

const shrink = async (blob: Blob, size: number): Promise<string | null> => {
  if (typeof createImageBitmap !== "function" || typeof document === "undefined") return null;
  await slot();
  try {
    // createImageBitmap decodes away from the page, so the page stays free.
    const bitmap = await createImageBitmap(blob);
    try {
      // Big enough for its shorter side to fill a square tile.
      const scale = Math.min(1, size / Math.min(bitmap.width, bitmap.height));
      if (scale >= 1 && blob.size < 200_000) return null; // already small: the original will do
      const canvas = document.createElement("canvas");
      canvas.width = Math.max(1, Math.round(bitmap.width * scale));
      canvas.height = Math.max(1, Math.round(bitmap.height * scale));
      const context = canvas.getContext("2d");
      if (!context) return null;
      context.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
      const small = await new Promise<Blob | null>((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.85));
      return small ? URL.createObjectURL(small) : null;
    } finally {
      bitmap.close();
    }
  } catch {
    return null;
  } finally {
    release();
  }
};

// An object URL for a small copy of the picture, or null when none can be
// made here (no browser support, a video, a picture that won't decode) and
// the original should be shown.
export const thumbnailUrl = (key: string, blob: Blob, size: number): Promise<string | null> => {
  const id = `${size}|${key}`;
  const known = kept.get(id);
  if (known) {
    // Newest last, so the oldest are the first to go.
    kept.delete(id);
    kept.set(id, known);
    return known;
  }
  const made = shrink(blob, size);
  kept.set(id, made);
  while (kept.size > MAX_KEPT) {
    const [oldest, url] = kept.entries().next().value as [string, Promise<string | null>];
    kept.delete(oldest);
    void url.then((u) => u && URL.revokeObjectURL(u));
  }
  return made;
};

// ---- Near the screen ----

// One watcher for every picture that waits to be scrolled near, rather than
// one each: a gallery can hold thousands.
type Wake = () => void;
const wakes = new Map<Element, Wake>();
let watcher: IntersectionObserver | null = null;

export const whenNearScreen = (element: Element, wake: Wake): (() => void) => {
  if (typeof IntersectionObserver === "undefined") {
    wake();
    return () => undefined;
  }
  watcher ??= new IntersectionObserver(
    (entries) => {
      for (const entry of entries) {
        if (!entry.isIntersecting) continue;
        const fn = wakes.get(entry.target);
        wakes.delete(entry.target);
        watcher?.unobserve(entry.target);
        fn?.();
      }
    },
    { rootMargin: "800px 0px" }
  );
  wakes.set(element, wake);
  watcher.observe(element);
  return () => {
    wakes.delete(element);
    watcher?.unobserve(element);
  };
};
