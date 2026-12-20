import type { Page } from "@playwright/test";
import { test, expect, openChat, sendMessage, waitForReplyDone, messageBubble, messageRow } from "./fixtures";
import { mockComfyUI } from "./comfyui";

// The user's report (2026-12-20): the reply's text showed, then the typing
// dots, then the message. The streamed text was cleared as soon as the stream
// ended, while the reply was still being finished (a picture's prompt is
// written after it) and saved, so the dots came back in between. Once any of
// the reply's text is on screen, the dots must not show again for that reply.

test.use({
  seed: { messages: 10 },
  localStorageOverrides: { image_provider: "comfyui", comfyui_settings: JSON.stringify({ referenceTemplateId: "sdxl-faceid", textTemplateId: "sdxl-txt2img" }) },
});

const patchAria = async (page: Page, patch: Record<string, unknown>) => {
  await page.evaluate(async (fields) => {
    const db: IDBDatabase = await new Promise((resolve) => { const r = indexedDB.open("ChatAppDB"); r.onsuccess = () => resolve(r.result); });
    const tx = db.transaction("characters", "readwrite");
    const store = tx.objectStore("characters");
    const aria: any = await new Promise((resolve) => { const r = store.get(1); r.onsuccess = () => resolve(r.result); });
    store.put({ ...aria, ...fields });
    await new Promise<void>((resolve) => { tx.oncomplete = () => resolve(); });
    db.close();
  }, patch);
  await page.reload();
  await expect(page.getByLabel("Message input")).toBeVisible({ timeout: 30_000 });
};

// Every change to the page is checked as it happens, so even a dots bubble
// that shows for a single frame is caught.
const watchForDotsAfterText = (page: Page, text: string) =>
  page.evaluate((needle) => {
    const w = window as any;
    w.__dotsAfterText = false;
    w.__sawText = false;
    const check = () => {
      const region = document.querySelector('[role="region"][aria-label="Messages"]');
      if (region?.textContent?.includes(needle)) w.__sawText = true;
      if (w.__sawText && document.querySelector('[aria-label="Typing"]')) w.__dotsAfterText = true;
    };
    new MutationObserver(check).observe(document.body, { childList: true, subtree: true, characterData: true, attributes: true });
  }, text);

test("a streamed reply's text never gives way to the typing dots", async ({ page, mockAI }) => {
  await mockComfyUI(page);
  await openChat(page);
  await patchAria(page, { pictures: { frequency: 100, theySend: true, narrator: false } });

  mockAI.replyOnce("Burnt the toast again [Send picture: selfie - me pulling a face at burnt toast]", "1girl, kitchen, burnt toast, selfie");
  // The picture's prompt is asked for after the reply has streamed: held a
  // moment, as a real model takes a while to write it.
  const before = mockAI.requests.length;
  const release = mockAI.hold((req) => mockAI.requests.length > before + 1 && !req.stream);
  await watchForDotsAfterText(page, "Burnt the toast");

  await sendMessage(page, "How's breakfast going?");
  await expect(page.getByRole("region", { name: "Messages" }).getByText("Burnt the toast again")).toBeVisible();
  await expect.poll(() => mockAI.requests.length).toBeGreaterThan(before + 1);
  await page.waitForTimeout(800);
  release();

  await expect(messageRow(page, "Burnt the toast again").getByRole("img", { name: "Generated" })).toBeVisible({ timeout: 20_000 });
  await waitForReplyDone(page);
  expect(await page.evaluate(() => (window as any).__sawText)).toBe(true);
  expect(await page.evaluate(() => (window as any).__dotsAfterText)).toBe(false);
  // The held text is cleared once the message shows: the reply appears once.
  await expect(page.getByRole("region", { name: "Messages" }).getByText("Burnt the toast again")).toHaveCount(1);
});

test("a plain reply shows once, without the dots after its text", async ({ page, mockAI }) => {
  mockAI.reply("Streamed hello there, how was your day?");
  await openChat(page);
  await watchForDotsAfterText(page, "Streamed hello");
  await sendMessage(page, "Hi!");
  await waitForReplyDone(page);
  await expect(messageBubble(page, "Streamed hello there, how was your day?")).toBeVisible();
  expect(await page.evaluate(() => (window as any).__dotsAfterText)).toBe(false);
  await expect(page.getByRole("region", { name: "Messages" }).getByText("Streamed hello there, how was your day?")).toHaveCount(1);
});
