import { test, expect, openRoute, ARIA, PHONE_REDESIGN_SKIP } from "./fixtures";

// #273: a character's pictures are stored apart, like a chat's, and still
// show where they did.
test.skip(({ isMobile }) => isMobile, PHONE_REDESIGN_SKIP);

// A real 64x64 PNG, padded into a data URL long enough to be moved.
const bigPicture = async (page: import("@playwright/test").Page) =>
  page.evaluate(() => {
    const c = document.createElement("canvas");
    c.width = c.height = 256;
    const g = c.getContext("2d")!;
    for (let i = 0; i < 256; i++) {
      g.fillStyle = `hsl(${i}, 70%, ${30 + (i % 40)}%)`;
      g.fillRect(i, 0, 1, 256);
    }
    return c.toDataURL("image/png");
  });

const readAria = (page: import("@playwright/test").Page) =>
  page.evaluate(async (id) => {
    const db: IDBDatabase = await new Promise((resolve) => { const r = indexedDB.open("ChatAppDB"); r.onsuccess = () => resolve(r.result); });
    const row: any = await new Promise((resolve) => { const r = db.transaction("characters").objectStore("characters").get(id); r.onsuccess = () => resolve(r.result); });
    db.close();
    return row;
  }, ARIA.id);

test("pictures inside a character move out at start-up and still show", async ({ page }) => {
  await openRoute(page, "/characters");
  const picture = await bigPicture(page);
  expect(picture.length).toBeGreaterThan(4096);
  await page.evaluate(async ({ id, picture }) => {
    const db: IDBDatabase = await new Promise((resolve) => { const r = indexedDB.open("ChatAppDB"); r.onsuccess = () => resolve(r.result); });
    const tx = db.transaction("characters", "readwrite");
    const store = tx.objectStore("characters");
    const aria: any = await new Promise((resolve) => { const r = store.get(id); r.onsuccess = () => resolve(r.result); });
    store.put({ ...aria, appearanceImages: [picture], stickers: [{ id: "s1", mood: "happy", image: picture }] });
    await new Promise<void>((resolve) => { tx.oncomplete = () => resolve(); });
    db.close();
  }, { id: ARIA.id, picture });

  await page.reload();
  await expect.poll(async () => (await readAria(page)).appearanceImages[0], { timeout: 30_000 }).toMatch(/^media:/);
  const aria = await readAria(page);
  expect(aria.stickers[0].image).toBe(aria.appearanceImages[0]);

  // Still drawn: the avatar loads from the stored copy.
  await openRoute(page, "/characters");
  await expect.poll(() => page.locator("img[src^='blob:']").count(), { timeout: 30_000 }).toBeGreaterThan(0);
});

test("pictures in your statuses move out at start-up too", async ({ page }) => {
  await openRoute(page, "/characters");
  const picture = await bigPicture(page);
  const readStatuses = () =>
    page.evaluate(async () => {
      const db: IDBDatabase = await new Promise((resolve) => { const r = indexedDB.open("ChatAppDB"); r.onsuccess = () => resolve(r.result); });
      const row: any = await new Promise((resolve) => { const r = db.transaction("settings").objectStore("settings").get("my_statuses"); r.onsuccess = () => resolve(r.result); });
      db.close();
      return row?.value;
    });
  await page.evaluate(async (picture) => {
    const db: IDBDatabase = await new Promise((resolve) => { const r = indexedDB.open("ChatAppDB"); r.onsuccess = () => resolve(r.result); });
    const tx = db.transaction("settings", "readwrite");
    tx.objectStore("settings").put({ key: "my_statuses", value: [{ id: "st1", text: "At the beach", image: picture, at: Date.now() }] });
    await new Promise<void>((resolve) => { tx.oncomplete = () => resolve(); });
    db.close();
  }, picture);
  await page.reload();
  await expect.poll(async () => (await readStatuses())?.[0]?.image, { timeout: 30_000 }).toMatch(/^media:/);
  expect((await readStatuses())[0].text).toBe("At the beach");
});
