import type { Page } from "@playwright/test";
import { test, expect, openChat, openRoute, messageBubble, openContactInfo, ARIA, PHONE_REDESIGN_SKIP } from "./fixtures";

// Phase 3, memory and continuity: a plan's day brings a message first
// (#282), changed facts can be put back (#281), and Contact info lists
// what's still open (#280).
test.skip(({ isMobile }) => isMobile, PHONE_REDESIGN_SKIP);
test.use({ seed: { messages: 3 } });

const db = <T,>(page: Page, fn: string, arg: unknown) =>
  page.evaluate(
    async ({ fn, arg }) => {
      const open: IDBDatabase = await new Promise((resolve, reject) => {
        const req = indexedDB.open("ChatAppDB");
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
      // eslint-disable-next-line no-new-func
      const result = await new Function("db", "arg", fn)(open, arg);
      open.close();
      return result;
    },
    { fn, arg }
  ) as Promise<T>;

const patch = (page: Page, store: string, id: number, fields: Record<string, unknown>) =>
  db(page, `return new Promise((resolve) => { const tx = db.transaction(arg.store, "readwrite"); const s = tx.objectStore(arg.store); const get = s.get(arg.id); get.onsuccess = () => s.put({ ...get.result, ...arg.fields }); tx.oncomplete = () => resolve(); });`, { store, id, fields });
const read = (page: Page, store: string, id: number) =>
  db<any>(page, `return new Promise((resolve) => { const get = db.transaction(arg.store).objectStore(arg.store).get(arg.id); get.onsuccess = () => resolve(get.result); });`, { store, id });

const isoToday = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

test("on a plan's day Aria messages first, once, and it's an open thread", async ({ page, mockAI }) => {
  mockAI.reply("Is the picnic still on for today?");
  await openRoute(page, "/characters");
  await expect(page.getByText("Aria").first()).toBeVisible({ timeout: 30_000 });
  await patch(page, "chats", 1, { plans: [{ id: "p1", what: "Picnic in the park", date: isoToday(), createdAt: Date.now() - 86_400_000 }] });
  await page.reload();
  await openChat(page);

  await expect(messageBubble(page, "Is the picnic still on")).toBeVisible({ timeout: 30_000 });
  expect(JSON.stringify(mockAI.requests[0].messages)).toContain("Today is the day for what you and");
  await expect.poll(async () => (await read(page, "chats", 1)).plans[0].remindedAt).toBeTruthy();

  await openContactInfo(page);
  await expect(page.getByRole("region", { name: "Open threads" })).toContainText("Plan: Picnic in the park (today)");
  await page.reload();
  await openChat(page);
  await expect(messageBubble(page, "Is the picnic still on")).toHaveCount(1);
});

test("a fact the memory update changed can be put back", async ({ page }) => {
  await openRoute(page, "/characters");
  await expect(page.getByText("Aria").first()).toBeVisible({ timeout: 30_000 });
  await patch(page, "characters", ARIA.id, {
    memory: ["You moved to York"],
    factChanges: [{ id: "fc1", was: "You live in Leeds", now: "You moved to York", at: Date.now() }],
  });
  await page.reload();
  await openChat(page);
  await openContactInfo(page);
  const changed = page.getByRole("region", { name: "Changed lately" });
  await expect(changed).toContainText("You moved to York");
  await changed.getByRole("button", { name: "Put back: You live in Leeds" }).click();
  await expect(changed).toHaveCount(0);
  await expect.poll(async () => (await read(page, "characters", ARIA.id)).memory).toEqual(["You live in Leeds"]);
});
