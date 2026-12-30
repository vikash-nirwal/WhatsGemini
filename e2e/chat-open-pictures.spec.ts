import { test, expect, openChat, chatMessages } from "./fixtures";
import { box } from "./layout";

// A chat with pictures opens at its newest message even though the pictures
// finish loading after the first scroll to the end. The scroll events they
// caused used to count as scrolling up, which stopped the list following
// them and left the chat stopped part way up.

const TALL_PICTURE = `<svg xmlns="http://www.w3.org/2000/svg" width="400" height="900"><rect width="400" height="900" fill="#7c9"/></svg>`;
const lastMessage = (page: import("@playwright/test").Page) => chatMessages(page).getByText("User message 30: it was fine, thanks.");

test("a chat opens at its newest message after its pictures load", async ({ page }) => {
  // Each picture arrives at its own time, as from a real profile, so the list
  // keeps growing for a while after it first reaches its end.
  await page.route("https://pictures.test/**", async (route) => {
    const n = Number(new URL(route.request().url()).pathname.match(/\d+/)?.[0] ?? 0);
    await new Promise((resolve) => setTimeout(resolve, 300 + n * 60));
    await route.fulfill({ contentType: "image/svg+xml", body: TALL_PICTURE });
  });
  // A picture on each of Aria's last ten messages.
  await page.goto("./");
  await page.evaluate(async () => {
    const db: IDBDatabase = await new Promise((resolve, reject) => {
      const req = indexedDB.open("ChatAppDB");
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    await new Promise<void>((resolve, reject) => {
      const store = db.transaction("chats", "readwrite").objectStore("chats");
      const get = store.get(1);
      get.onsuccess = () => {
        const chat = get.result;
        for (let i = 10; i < 30; i += 2) chat.content[i].images = [`https://pictures.test/${i}.svg`];
        // Other chats, big enough that reading all of them (done once more
        // after this chat opens) takes as long as on a well-used profile.
        for (let id = 100; id < 140; id++) {
          store.put({ ...chat, id, title: `Old chat ${id}`, content: Array.from({ length: 1500 }, (_, j) => ({ ...chat.content[j % 30], id: `old-${id}-${j}`, images: undefined, txt: `Old message ${j} `.repeat(20) })) });
        }
        const put = store.put(chat);
        // Not before it's saved: a reload right after would drop the write.
        store.transaction.oncomplete = () => resolve();
        put.onerror = () => reject(put.error);
      };
      get.onerror = () => reject(get.error);
    });
    db.close();
  });

  await openChat(page);
  const pictures = chatMessages(page).locator('img[src^="https://pictures.test/"]');
  await expect(pictures).toHaveCount(10);
  await expect.poll(() => pictures.evaluateAll((imgs) => imgs.every((img) => (img as HTMLImageElement).complete && (img as HTMLImageElement).naturalHeight > 0))).toBe(true);
  await page.waitForTimeout(300);

  const list = await chatMessages(page).evaluate((el) => el.scrollHeight - el.scrollTop - el.clientHeight);
  expect(list).toBeLessThanOrEqual(2);
  const message = await box(lastMessage(page));
  const bar = await box(page.locator('[data-slot="composer"]'));
  expect(message.y + message.height).toBeLessThanOrEqual(bar.y);
  await expect(page.getByRole("button", { name: "Scroll to bottom" })).toBeHidden();
});
