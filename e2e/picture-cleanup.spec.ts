import type { Page } from "@playwright/test";
import { test, expect, openRoute } from "./fixtures";

// Freeing the space pictures take (2026-12-17): Settings > Data > Storage
// clears stored pictures nothing shows any more, and the character gallery
// deletes pictures, one from the fullscreen view or several in Select mode,
// out of the chats that show them too.

test.use({ seed: { messages: 4 } });

// The WebKit that runs the iPhone tests on Windows refuses to keep any Blob
// in IndexedDB (a one-byte one fails too), so stored pictures can't be set
// up there; Safari itself keeps them.
test.beforeEach(({}, testInfo) => {
  test.skip(testInfo.project.name === "iphone", "this WebKit can't store pictures in IndexedDB");
});

const PIXEL = "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
const HOUR = 60 * 60 * 1000;

// Stored pictures, and the chat message and gallery that name some of them,
// written straight into the database.
const seedPictures = async (page: Page) => {
  await page.evaluate(
    async ({ pixel, hour }) => {
      const db: IDBDatabase = await new Promise((resolve) => {
        const r = indexedDB.open("ChatAppDB");
        r.onsuccess = () => resolve(r.result);
      });
      const bytes = Uint8Array.from(atob(pixel), (c) => c.charCodeAt(0));
      const blob = () => new Blob([bytes], { type: "image/png" });
      const tx = db.transaction(["media", "chats", "characters"], "readwrite");
      const media = tx.objectStore("media");
      const old = Date.now() - 2 * hour;
      media.put({ id: "in-chat", blob: blob(), createdAt: old });
      media.put({ id: "in-gallery", blob: blob(), createdAt: old });
      media.put({ id: "orphan", blob: blob(), createdAt: old });
      // Unused, but just stored: a chat may be about to name it.
      media.put({ id: "just-stored", blob: blob(), createdAt: Date.now() });
      const chats = tx.objectStore("chats");
      const chat: any = await new Promise((resolve) => {
        const r = chats.get(1);
        r.onsuccess = () => resolve(r.result);
      });
      chat.content[0].images = ["media:in-chat"];
      chats.put(chat);
      const characters = tx.objectStore("characters");
      const aria: any = await new Promise((resolve) => {
        const r = characters.get(1);
        r.onsuccess = () => resolve(r.result);
      });
      characters.put({ ...aria, gallery: ["media:in-gallery"] });
      await new Promise<void>((resolve) => {
        tx.oncomplete = () => resolve();
      });
      db.close();
    },
    { pixel: PIXEL, hour: HOUR }
  );
};

const storedIds = (page: Page) =>
  page.evaluate(async () => {
    const db: IDBDatabase = await new Promise((resolve) => {
      const r = indexedDB.open("ChatAppDB");
      r.onsuccess = () => resolve(r.result);
    });
    const ids: string[] = await new Promise((resolve) => {
      const r = db.transaction("media").objectStore("media").getAllKeys();
      r.onsuccess = () => resolve(r.result as string[]);
    });
    db.close();
    return ids.sort();
  });

const chatImages = (page: Page) =>
  page.evaluate(async () => {
    const db: IDBDatabase = await new Promise((resolve) => {
      const r = indexedDB.open("ChatAppDB");
      r.onsuccess = () => resolve(r.result);
    });
    const chat: any = await new Promise((resolve) => {
      const r = db.transaction("chats").objectStore("chats").get(1);
      r.onsuccess = () => resolve(r.result);
    });
    db.close();
    return chat.content.flatMap((m: any) => m.images || []);
  });

test("Storage clears only the pictures nothing shows", async ({ page }) => {
  await openRoute(page, "/settings/data");
  await seedPictures(page);
  await page.reload();
  await expect(page.getByTestId("storage-media")).toHaveText(/^4 · /, { timeout: 30_000 });
  await expect(page.getByTestId("storage-unused")).toHaveText(/^1 · /);

  await page.getByRole("button", { name: "Clear unused pictures" }).click();
  await page.getByRole("button", { name: "Confirm" }).click();
  await expect(page.getByText("Cleared 1 unused picture")).toBeVisible();
  await expect(page.getByTestId("storage-unused")).toHaveText(/^0 · /);
  await expect(page.getByRole("button", { name: "Clear unused pictures" })).toBeDisabled();
  expect(await storedIds(page)).toEqual(["in-chat", "in-gallery", "just-stored"]);
});

test("the gallery deletes pictures, from the chats that show them too", async ({ page }) => {
  await openRoute(page, "/characters/1/gallery");
  await seedPictures(page);
  await page.reload();
  const tiles = page.getByRole("img", { name: /Aria generated image/ });
  await expect(tiles).toHaveCount(2, { timeout: 30_000 });

  // One, from the fullscreen view.
  await tiles.first().click();
  await page.getByRole("button", { name: "Delete this picture" }).click();
  await page.getByRole("button", { name: "Confirm" }).click();
  await expect(page.getByText("Picture deleted.")).toBeVisible();
  await expect(tiles).toHaveCount(1);

  // The rest, picked in Select mode.
  await page.getByRole("button", { name: "Select", exact: true }).click();
  await page.getByRole("checkbox", { name: "Picture 1" }).click();
  await expect(page.getByText("1 selected")).toBeVisible();
  await page.getByRole("button", { name: "Delete", exact: true }).click();
  await page.getByRole("button", { name: "Confirm" }).click();
  await expect(page.getByText("No images in gallery yet.")).toBeVisible();

  // Out of the chat, the message kept; the stored copies gone, the others left.
  expect(await chatImages(page)).toEqual([]);
  expect(await storedIds(page)).toEqual(["just-stored", "orphan"]);
});
