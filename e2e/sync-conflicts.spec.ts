import { test, expect, openRoute, PHONE_REDESIGN_SKIP } from "./fixtures";

// #292: a chat sync couldn't merge is listed under Sync, to keep one version.
test.skip(({ isMobile }) => isMobile, PHONE_REDESIGN_SKIP);
test.use({ seed: { messages: 4 } });

test("settle a chat's two versions from Settings", async ({ page }) => {
  await openRoute(page, "/settings/data");
  await page.evaluate(async () => {
    const db: IDBDatabase = await new Promise((resolve) => { const r = indexedDB.open("ChatAppDB"); r.onsuccess = () => resolve(r.result); });
    const tx = db.transaction(["chats", "settings"], "readwrite");
    const chats = tx.objectStore("chats");
    const chat: any = await new Promise((resolve) => { const r = chats.get(1); r.onsuccess = () => resolve(r.result); });
    chats.put({ ...chat, id: 50, title: `${chat.title} (other version)` });
    tx.objectStore("settings").put({ key: "sync_conflicts", value: [{ copyId: 50, originalId: 1, title: chat.title, at: Date.now() }] });
    await new Promise<void>((resolve) => { tx.oncomplete = () => resolve(); });
    db.close();
  });
  await page.reload();
  const settle = page.getByRole("region", { name: "Versions to settle" });
  await expect(settle).toBeVisible({ timeout: 30_000 });
  await settle.getByRole("button", { name: "Keep this one" }).click();
  await expect(settle).toHaveCount(0);
  const copyLeft = await page.evaluate(async () => {
    const db: IDBDatabase = await new Promise((resolve) => { const r = indexedDB.open("ChatAppDB"); r.onsuccess = () => resolve(r.result); });
    const row = await new Promise((resolve) => { const r = db.transaction("chats").objectStore("chats").get(50); r.onsuccess = () => resolve(r.result); });
    db.close();
    return row;
  });
  expect(copyLeft).toBeUndefined();
});
