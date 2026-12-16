import { test, expect, openRoute } from "./fixtures";

// A big character gallery (2026-12-17): drawing every picture at once, at
// full size, stopped the page answering. Tiles now load as they're scrolled
// near, as small copies.

test.use({ seed: { messages: 4 } });

const PIXEL = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
const COUNT = 300;

test("a big gallery loads its pictures as they're scrolled near", async ({ page }) => {
  await openRoute(page, "/characters/1/gallery");
  // Three hundred pictures, each its own (the same pixel, told apart by a fragment).
  await page.evaluate(
    async ({ pixel, count }) => {
      const db: IDBDatabase = await new Promise((resolve) => {
        const r = indexedDB.open("ChatAppDB");
        r.onsuccess = () => resolve(r.result);
      });
      const tx = db.transaction("characters", "readwrite");
      const store = tx.objectStore("characters");
      const aria: any = await new Promise((resolve) => {
        const r = store.get(1);
        r.onsuccess = () => resolve(r.result);
      });
      store.put({ ...aria, gallery: Array.from({ length: count }, (_, i) => `${pixel}#${i}`) });
      await new Promise<void>((resolve) => {
        tx.oncomplete = () => resolve();
      });
      db.close();
    },
    { pixel: PIXEL, count: COUNT }
  );
  await page.reload();

  const loaded = page.getByRole("img", { name: /Aria generated image/ });
  await expect(loaded.first()).toBeVisible({ timeout: 30_000 });
  // Only the pictures near the screen are loaded at first.
  const atFirst = await loaded.count();
  expect(atFirst).toBeGreaterThan(0);
  expect(atFirst).toBeLessThan(COUNT / 2);

  // The last ones load once scrolled to.
  const last = page.getByRole("img", { name: `Aria generated image ${COUNT}`, exact: true });
  await expect(last).toHaveCount(0);
  await page.getByText("No images in gallery yet.").waitFor({ state: "detached" });
  await page.locator(".grid > div").last().scrollIntoViewIfNeeded();
  await expect(last).toBeVisible();
});
