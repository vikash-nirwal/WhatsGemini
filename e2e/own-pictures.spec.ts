import type { Page } from "@playwright/test";
import { test, expect, openChat, openRoute, sendMessage, waitForReplyDone, messageBubble, messageRow, chatMessages, editorStep } from "./fixtures";
import { mockComfyUI } from "./comfyui";

// Pictures on their own (2026-12-16): the character decides whether to send
// a picture, and which kind; the narrator now and then shows the moment in
// a picture the character never learns about. Plus the picture UI: small
// pictures in the chat, the viewer closing on a click beside the picture,
// and a revealed NSFW picture blurring again once the viewer closes.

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

test("the character sends a picture when it chooses to, framed as it said", async ({ page, mockAI }) => {
  const comfy = await mockComfyUI(page);
  await openChat(page);
  await patchAria(page, { pictures: { frequency: 100, theySend: true, narrator: false } });

  mockAI.replyOnce("Burnt the toast again 🙄 [Send picture: selfie - me in the kitchen pulling a face at burnt toast]", "1girl, kitchen, burnt toast, selfie");
  const before = mockAI.requests.length;
  await sendMessage(page, "How's breakfast going?");
  const reply = messageBubble(page, "Burnt the toast again");
  await expect(messageRow(page, "Burnt the toast again").getByRole("img", { name: "Generated" })).toBeVisible({ timeout: 20_000 });
  await waitForReplyDone(page);
  await expect(reply).not.toContainText("Send picture");

  const turn = mockAI.requests.slice(before);
  // The reply was told it may send one, not that it must.
  expect(turn[0].prompt).toContain("You're sending the user a picture with this reply");
  // The picture's prompt came from a brief of the scene, framed as a selfie.
  expect(turn[1].messages).toHaveLength(1);
  expect(turn[1].prompt).toContain("It's a selfie");
  expect(turn[1].prompt).toContain("pulling a face at burnt toast");
  expect(comfy.requests.filter((r) => r.path === "/prompt")).toHaveLength(1);
});

test("at 100% a reply that forgot the tag still comes with a picture", async ({ page, mockAI }) => {
  const comfy = await mockComfyUI(page);
  await openChat(page);
  await patchAria(page, { pictures: { frequency: 100, theySend: true, narrator: false } });
  mockAI.replyOnce("Pretty good, just coffee today.", "1girl, coffee, kitchen");
  await sendMessage(page, "How's breakfast going?");
  await expect(messageRow(page, "Pretty good, just coffee today.").getByRole("img", { name: "Generated" })).toBeVisible({ timeout: 20_000 });
  expect(comfy.requests.filter((r) => r.path === "/prompt")).toHaveLength(1);
});

test("with pictures off, a reply has none", async ({ page, mockAI }) => {
  const comfy = await mockComfyUI(page);
  await openChat(page);
  mockAI.replyOnce("Pretty good, just coffee today.");
  await sendMessage(page, "How's breakfast going?");
  await expect(messageBubble(page, "Pretty good, just coffee today.")).toBeVisible({ timeout: 20_000 });
  await waitForReplyDone(page);
  await expect(chatMessages(page).getByRole("img", { name: "Generated" })).toHaveCount(0);
  expect(comfy.requests.filter((r) => r.path === "/prompt")).toHaveLength(0);
});

test("the narrator shows the moment, and the character never hears of it", async ({ page, mockAI }) => {
  await mockComfyUI(page);
  await openChat(page);
  await patchAria(page, { pictures: { frequency: 100, theySend: false, narrator: true } });

  mockAI.replyOnce("I'm curled up on the couch with a book.", "1girl, couch, reading, cozy lamp light");
  const before = mockAI.requests.length;
  await sendMessage(page, "What are you up to?");
  const narrator = page.locator('[data-slot="narrator-picture"]');
  await expect(narrator.getByRole("img", { name: "Narrator's picture" })).toBeVisible({ timeout: 20_000 });
  await expect(narrator).toContainText("The narrator shows the moment");
  const turn = mockAI.requests.slice(before);
  // The reply wasn't told about a picture; the narrator's brief was written after it.
  expect(turn[0].prompt).not.toContain("Send picture");
  expect(turn[1].prompt).toContain("doesn't know about this picture");
  expect(turn[1].prompt).toContain("curled up on the couch");

  // The next reply's context has no trace of it.
  mockAI.replyOnce("Mm, it's a good one.");
  const next = mockAI.requests.length;
  await sendMessage(page, "What book?");
  await expect(messageBubble(page, "Mm, it's a good one.")).toBeVisible({ timeout: 20_000 });
  const context = JSON.stringify(mockAI.requests[next].messages);
  expect(context).not.toContain("Narration");
  expect(context).not.toContain("cozy lamp light");
});

test("chat pictures are small, and the viewer closes on a click beside the picture", async ({ page, mockAI, isMobile }) => {
  await mockComfyUI(page);
  mockAI.replyOnce("SCENE:\nA woman at the beach.\n\nREPLY:\nHere! [Image Context: the beach]", "1girl, beach");
  await openChat(page);
  await sendMessage(page, "/image send me a pic at the beach");
  const picture = messageRow(page, "Here!").getByRole("img", { name: "Generated" });
  await expect(picture).toBeVisible({ timeout: 20_000 });
  const box = await picture.boundingBox();
  expect(box!.width).toBeLessThanOrEqual(281);
  expect(box!.height).toBeLessThanOrEqual(321);

  await picture.click();
  const viewer = page.locator('[data-slot="fullscreen-image"]');
  await expect(viewer.getByRole("img", { name: "Fullscreen" })).toBeVisible();
  // Beside the picture, inside the full-screen frame.
  const vb = (await viewer.boundingBox())!;
  await page.mouse.click(vb.x + 4, vb.y + vb.height / 2);
  await expect(viewer).toHaveCount(0);
  void isMobile;
});

test("a revealed NSFW picture blurs again when the viewer closes", async ({ page, mockAI }) => {
  await mockComfyUI(page);
  await page.addInitScript(() => localStorage.setItem("privacy_settings", JSON.stringify({ blurNsfwMedia: true })));
  await openChat(page);
  await patchAria(page, { contentRating: "nsfw" });
  mockAI.replyOnce("SCENE:\nA woman at the beach.\n\nREPLY:\nHere! [Image Context: the beach]", "1girl, beach");
  await sendMessage(page, "/image send me a pic at the beach");
  const bubble = messageRow(page, "Here!");
  const reveal = bubble.getByRole("button", { name: "Tap to show" });
  await expect(reveal).toBeVisible({ timeout: 20_000 });
  await reveal.click();
  await bubble.getByRole("img", { name: "Generated" }).click();
  await page.keyboard.press("Escape");
  await expect(page.locator('[data-slot="fullscreen-image"]')).toHaveCount(0);
  await expect(reveal).toBeVisible();
});

test("the character gallery shows or blurs every picture at once", async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem("privacy_settings", JSON.stringify({ blurNsfwMedia: true })));
  await openChat(page);
  const pixel = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
  await patchAria(page, { contentRating: "nsfw", gallery: [pixel, `${pixel}#2`] });
  await openRoute(page, "/characters/1/gallery");
  await expect(page.getByRole("button", { name: "Tap to show" })).toHaveCount(2, { timeout: 30_000 });
  await page.getByRole("button", { name: "Show all" }).click();
  await expect(page.getByRole("button", { name: "Tap to show" })).toHaveCount(0);
  await page.getByRole("button", { name: "Blur all" }).click();
  await expect(page.getByRole("button", { name: "Tap to show" })).toHaveCount(2);
});

test("the editor sets how often pictures come", async ({ page }) => {
  await openRoute(page, "/characters/1/edit");
  await expect(page.getByRole("textbox", { name: "Character Name" })).toHaveValue("Aria", { timeout: 30_000 });
  await editorStep(page, "Look");
  const block = page.locator('[data-slot="pictures-on-their-own"]');
  await expect(block.getByTestId("pictures-frequency")).toHaveText("Off");
  await block.getByRole("slider").focus();
  await page.keyboard.press("End");
  await expect(block.getByTestId("pictures-frequency")).toHaveText("100%");
  await expect(block.getByText("Narrator moments")).toBeVisible();
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText("Character saved")).toBeVisible();
});

// The mood panel only shows on wide screens.
test("a blurred mood panel shows with a tap", async ({ page, mockAI }, testInfo) => {
  test.skip(testInfo.project.name !== "desktop", "the mood panel is desktop-only");
  await page.addInitScript(() => localStorage.setItem("privacy_settings", JSON.stringify({ blurNsfwMedia: true })));
  await openChat(page);
  const pixel = "data:image/png;base64,iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==";
  await patchAria(page, { contentRating: "nsfw", emotionPortraits: { enabled: true, images: { happy: pixel } } });
  mockAI.reply("[Emotion: happy] Hi there!");
  await sendMessage(page, "hello");
  await waitForReplyDone(page);
  const reveal = page.getByRole("button", { name: "Show mood portraits" });
  await expect(reveal).toBeVisible({ timeout: 20_000 });
  await expect(page.getByRole("img", { name: "Aria's current mood" })).toHaveClass(/blur-xl/);
  await reveal.click();
  await expect(reveal).toHaveCount(0);
  await expect(page.getByRole("img", { name: "Aria's current mood" })).not.toHaveClass(/blur-xl/);
});
