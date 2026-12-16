import { test, expect, openChat, sendMessage, waitForReplyDone, messageBubble, messageRow, messageAction, headerAction, ARIA } from "./fixtures";
import { mockComfyUI } from "./comfyui";

// ComfyUI's 18+ workflow chosen by the scene (2026-12-14): only when the
// prompt writer rates the picture explicit and its prompt agrees, only for
// 18+ characters, and you can draw a picture again with the other one.
// The normal workflow here is SDXL; the 18+ one Z-Image, whose
// ModelSamplingAuraFlow node tells the two apart in what ComfyUI gets.

test.use({
  seed: { messages: 2 },
  localStorageOverrides: {
    image_provider: "comfyui",
    comfyui_settings: JSON.stringify({ referenceTemplateId: "sdxl-faceid", textTemplateId: "sdxl-txt2img", adultTextTemplateId: "z-image-turbo-txt2img" }),
  },
});
test.skip(({ isMobile }) => isMobile, "the hover toolbar is desktop's");

const SCENE = (reply: string) => `SCENE:\nThe woman in the bath, upper body.\n\nREPLY:\n${reply} [Image Context: the bath]`;

const makeAdult = (page: import("@playwright/test").Page, adult: boolean) =>
  page.evaluate(async ({ id, adult }) => {
    const db: IDBDatabase = await new Promise((resolve) => { const r = indexedDB.open("ChatAppDB"); r.onsuccess = () => resolve(r.result); });
    const tx = db.transaction("characters", "readwrite");
    const store = tx.objectStore("characters");
    const aria: any = await new Promise((resolve) => { const r = store.get(id); r.onsuccess = () => resolve(r.result); });
    store.put({ ...aria, contentRating: adult ? "nsfw" : "sfw", adultsConfirmed: adult });
    await new Promise<void>((resolve) => { tx.oncomplete = () => resolve(); });
    db.close();
  }, { id: ARIA.id, adult });

// A picture in a chat with an 18+ character is blurred until tapped
// (Privacy › Blur NSFW images), so either counts as drawn.
const drawn = (bubble: import("@playwright/test").Locator) =>
  bubble.getByRole("img", { name: "Generated" }).or(bubble.getByRole("button", { name: "Tap to show" }));

const usedAdult = (comfy: Awaited<ReturnType<typeof mockComfyUI>>, n: number) =>
  JSON.stringify(comfy.requests.filter((r) => r.path === "/prompt")[n]?.body).includes("ModelSamplingAuraFlow");

test("an explicit scene with an 18+ character uses the 18+ workflow, and Edit can draw it with the normal one", async ({ page, mockAI }) => {
  const comfy = await mockComfyUI(page);
  await openChat(page);
  await makeAdult(page, true);
  await page.reload();
  await expect(page.getByLabel("Message input")).toBeVisible({ timeout: 30_000 });

  mockAI.replyOnce(SCENE("Join me?"), "1girl, nude, bath, steam\n[Rating: explicit]");
  await sendMessage(page, "/image a pic from the bath");
  const reply = messageBubble(page, "Join me?");
  await expect(drawn(messageRow(page, "Join me?"))).toBeVisible({ timeout: 20_000 });
  await waitForReplyDone(page);
  expect(usedAdult(comfy, 0)).toBe(true);
  // The tag never reaches the image model.
  expect(JSON.stringify(comfy.requests.filter((r) => r.path === "/prompt")[0].body)).not.toContain("[Rating");
  await expect(reply.locator('[data-slot="picture-workflow"]')).toHaveText("18+ workflow");

  await messageAction(page, reply, "Edit", { exact: true });
  const dialog = page.getByRole("dialog", { name: "Edit Message" });
  await expect(dialog.locator('[data-slot="picture-workflow-note"]')).toContainText("Last drawn with the 18+ workflow");
  await dialog.getByRole("group", { name: "ComfyUI workflow for this picture" }).getByRole("button", { name: "Normal" }).click();
  await dialog.getByRole("button", { name: "Save Changes" }).click();
  await expect.poll(() => comfy.requests.filter((r) => r.path === "/prompt").length, { timeout: 20_000 }).toBe(2);
  expect(usedAdult(comfy, 1)).toBe(false);
  await expect(reply.locator('[data-slot="picture-workflow"]')).toHaveCount(0);
});

test("a rating the prompt doesn't back up, or a character who isn't 18+, gets the normal workflow", async ({ page, mockAI }) => {
  const comfy = await mockComfyUI(page);
  await openChat(page);
  await makeAdult(page, true);
  await page.reload();
  await expect(page.getByLabel("Message input")).toBeVisible({ timeout: 30_000 });

  mockAI.replyOnce(SCENE("Relaxing!"), "1girl, bath robe, steam, smiling\n[Rating: explicit]");
  await sendMessage(page, "/image a pic from the bath");
  await expect(drawn(messageRow(page, "Relaxing!"))).toBeVisible({ timeout: 20_000 });
  await waitForReplyDone(page);
  expect(usedAdult(comfy, 0)).toBe(false);

  await makeAdult(page, false);
  await page.reload();
  await expect(page.getByLabel("Message input")).toBeVisible({ timeout: 30_000 });
  mockAI.replyOnce(SCENE("Here!"), "1girl, nude, bath\n[Rating: explicit]");
  await sendMessage(page, "/image another one");
  await expect(drawn(messageRow(page, "Here!"))).toBeVisible({ timeout: 20_000 });
  await waitForReplyDone(page);
  expect(usedAdult(comfy, 1)).toBe(false);
});

test("a chat set to the normal workflow keeps to it, whatever the scene", async ({ page, mockAI }) => {
  const comfy = await mockComfyUI(page);
  await openChat(page);
  await makeAdult(page, true);
  await page.reload();
  await expect(page.getByLabel("Message input")).toBeVisible({ timeout: 30_000 });
  await headerAction(page, "Scene & story");
  await page.getByRole("tab", { name: "Options", exact: true }).click();
  await page.getByRole("group", { name: "Picture workflow" }).getByRole("button", { name: "Normal" }).click();
  await page.getByRole("button", { name: "Close scene panel" }).click();

  mockAI.replyOnce(SCENE("Join me?"), "1girl, nude, bath, steam\n[Rating: explicit]");
  await sendMessage(page, "/image a pic from the bath");
  await expect(drawn(messageRow(page, "Join me?"))).toBeVisible({ timeout: 20_000 });
  await waitForReplyDone(page);
  expect(usedAdult(comfy, 0)).toBe(false);
});

// The prompt is written for the normal workflow (SDXL phrases here); the
// 18+ one runs Z-Image, worded as prose, so the prompt is reworded for it
// before it draws (2026-12-17). The saved prompt stays as written.
test("the 18+ workflow gets the prompt reworded for its own model", async ({ page, mockAI }) => {
  const comfy = await mockComfyUI(page);
  await openChat(page);
  await makeAdult(page, true);
  await page.reload();
  await expect(page.getByLabel("Message input")).toBeVisible({ timeout: 30_000 });

  mockAI.replyOnce(SCENE("Join me?"), "1girl, nude, bath, steam\n[Rating: explicit]", "A woman relaxes nude in a steaming bath, soft candlelight.");
  const before = mockAI.requests.length;
  await sendMessage(page, "/image a pic from the bath");
  await expect(drawn(messageRow(page, "Join me?"))).toBeVisible({ timeout: 20_000 });
  await waitForReplyDone(page);
  const reword = mockAI.requests.slice(before).find((r) => r.prompt.includes("Rewrite this prompt for another image generator"));
  expect(reword?.prompt).toContain("Z-Image Turbo");
  expect(reword?.prompt).toContain("1girl, nude, bath, steam");
  const queued = JSON.stringify(comfy.requests.filter((r) => r.path === "/prompt")[0].body);
  expect(queued).toContain("A woman relaxes nude in a steaming bath");
  expect(queued).not.toContain("1girl, nude, bath, steam");
});
