import type { Page } from "@playwright/test";
import { test, expect, openChat, chatMessages as chatMessagesRegion } from "./fixtures";

// A WhatsApp chat list (#115): the last message's preview with ticks,
// unread counts, and mute and archive from each row's menu.

test.use({ seed: { messages: 4, room: true } });

const sidebar = (page: Page) => page.getByRole("complementary", { name: "Sidebar" });
// Below 1024px the list is the home screen (#150): a chat goes back to it.
const showList = async (page: Page) => {
  const back = page.locator("header").first().getByRole("button", { name: "Back to chats" });
  // A chat just opened may not have its header yet, so look again.
  await expect(async () => {
    if (await back.isVisible()) await back.click();
    await expect(sidebar(page)).toBeInViewport({ timeout: 1000 });
  }).toPass({ timeout: 15_000 });
};
const row = (page: Page, title: string) => sidebar(page).getByRole("link").filter({ hasText: title });
// Aria's own 1:1 chat, not the group chat "Aria & Kai".
const ariaRow = (page: Page) => row(page, "Aria").filter({ hasNotText: "Kai" });
// Picks from a row's menu, once the last menu has finished closing.
// A mouse opens it from the row's chevron; a touch screen long-presses the
// row (#150).
const pick = async (page: Page, rowLocator: ReturnType<typeof row>, title: string, item: string) => {
  await expect(page.getByRole("menu")).toHaveCount(0);
  if (await page.evaluate(() => window.matchMedia("(hover: none)").matches)) await rowLocator.dispatchEvent("contextmenu");
  else await rowLocator.getByRole("button", { name: `Chat options for ${title}` }).click();
  await page.getByRole("menuitem", { name: item }).click();
};

test("rows preview the last message, and a chat can be muted and archived", async ({ page }) => {
  await openChat(page, 2);
  await showList(page);
  // The 1:1 chat ends with your message: ticks, then the text.
  const aria = ariaRow(page);
  await expect(aria.locator('[data-slot="chat-preview"]')).toContainText("✓✓");
  await expect(aria.locator('[data-slot="chat-preview"]')).toContainText("User message 4");

  await pick(page, aria, "Aria", "Mute");
  await expect(aria.getByLabel("Muted")).toBeVisible();

  await pick(page, aria, "Aria", "Archive chat");
  await expect(row(page, "Aria")).toHaveCount(1); // only the group chat "Aria & Kai" is left
  await sidebar(page).getByRole("button", { name: "Archived, 1 chat" }).click();
  const archived = ariaRow(page);
  await expect(archived).toBeVisible();
  await pick(page, archived, "Aria", "Unarchive chat");
  await expect(sidebar(page).getByRole("button", { name: /^Archived/ })).toHaveCount(0);
  await expect(row(page, "Aria")).toHaveCount(2);
});

test("a text they sent first shows as unread until the chat is opened", async ({ page, mockAI }) => {
  await page.clock.install({ time: new Date(2026, 9, 21, 9, 0, 0) });
  mockAI.reply((req) => (req.prompt.includes("You two haven't texted each other yet") ? "hey, it's Kai" : "Mock reply"));
  await openChat(page, 1);
  // Kai texts first; he has no 1:1 chat yet.
  await page.evaluate(async () => {
    const db: IDBDatabase = await new Promise((resolve, reject) => {
      const req = indexedDB.open("ChatAppDB");
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    await new Promise<void>((resolve) => {
      const store = db.transaction("characters", "readwrite").objectStore("characters");
      const get = store.get(2);
      get.onsuccess = () => {
        store.put({ ...get.result, textsFirst: true });
        store.transaction.oncomplete = () => resolve();
      };
    });
    db.close();
  });
  await page.reload();
  await expect(page.getByLabel("Message input")).toBeVisible({ timeout: 30_000 });
  await page.clock.fastForward(25_000);
  await showList(page);
  const kai = row(page, "Kai").filter({ hasNotText: "Aria" });
  await expect(kai.getByLabel("1 unread")).toBeVisible({ timeout: 15_000 });
  await expect(kai.locator('[data-slot="chat-preview"]')).toContainText("hey, it's Kai");
  await kai.click();
  await expect(page.getByText("hey, it's Kai").first()).toBeVisible();
  await showList(page);
  await expect(kai.getByLabel("1 unread")).toHaveCount(0);
});

test("an unarchived chat whose name is taken comes back under a free one", async ({ page }) => {
  // An older chat with Aria, archived, named like the one in the list.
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
        const put = store.put({ ...get.result, id: 3, archived: true, content: get.result.content.slice(0, 2) });
        // Not before it's saved: a reload right after would drop the write.
        store.transaction.oncomplete = () => resolve();
        put.onerror = () => reject(put.error);
      };
      get.onerror = () => reject(get.error);
    });
    db.close();
  });
  await openChat(page, 2);
  await showList(page);
  await sidebar(page).getByRole("button", { name: "Archived, 1 chat" }).click();
  await pick(page, ariaRow(page), "Aria", "Unarchive chat");
  await expect(sidebar(page).getByRole("button", { name: /^Archived/ })).toHaveCount(0);
  await expect(row(page, "Aria (2)")).toHaveCount(1);
  await expect(ariaRow(page)).toHaveCount(2);
  // Kept after a reload: the new name is saved with the chat.
  await page.reload();
  await showList(page);
  await expect(row(page, "Aria (2)")).toHaveCount(1);
});

test("a new chat with someone whose chat is archived starts a new one", async ({ page }) => {
  await openChat(page, 2);
  await showList(page);
  await pick(page, ariaRow(page), "Aria", "Archive chat");
  await expect(sidebar(page).getByRole("button", { name: "Archived, 1 chat" })).toBeVisible();

  await sidebar(page).getByRole("button", { name: "New chat" }).click();
  await page.getByRole("dialog").getByRole("button", { name: /\bAria New Friend\b/ }).click();
  await expect(page).toHaveURL(/#\/chat\/(?!1$)\d+$/);
  await expect(page.getByLabel("Message input")).toBeVisible();
  await expect(chatMessagesRegion(page).getByText("User message 2: it was fine, thanks.")).toHaveCount(0);

  // The old chat stays archived, and comes back beside the new one under a free name.
  await page.locator("header").first().getByRole("button", { name: "Back to chats" }).or(sidebar(page).getByRole("button", { name: "New chat" })).first().waitFor();
  await showList(page);
  await expect(ariaRow(page)).toHaveCount(1);
  await sidebar(page).getByRole("button", { name: "Archived, 1 chat" }).click();
  await pick(page, ariaRow(page), "Aria", "Unarchive chat");
  await expect(row(page, "Aria (2)")).toHaveCount(1);
});
