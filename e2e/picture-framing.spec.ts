import { test, expect, openChat, sendMessage, waitForReplyDone, messageRow } from "./fixtures";
import { mockComfyUI } from "./comfyui";

// The framing the conversation asks for (2026-12-22, the user's report: a
// back mirror selfie kept coming out as a front selfie). "Selfie" no longer
// means a front selfie at arm's length when the words say mirror, and the
// angle asked for reaches the picture's prompt.

test.use({
  seed: { messages: 2 },
  localStorageOverrides: { image_provider: "comfyui", comfyui_settings: JSON.stringify({ referenceTemplateId: "sdxl-faceid", textTemplateId: "sdxl-txt2img" }) },
});

const everything = (r: { messages: unknown; prompt: string }) => `${JSON.stringify(r.messages)}\n${r.prompt}`;

test("a back mirror selfie you ask for is drawn in the mirror, from behind", async ({ page, mockAI }) => {
  await mockComfyUI(page);
  mockAI.replyOnce(
    "SCENE:\nA woman in a bathroom, back to the mirror, looking over her shoulder, phone in hand.\n\nREPLY:\nLike this? [Image Context: back mirror selfie]",
    "1girl, mirror selfie, from behind, looking back, bathroom"
  );
  await openChat(page);
  const before = mockAI.requests.length;
  await sendMessage(page, "/image send me a back mirror selfie");
  await expect(messageRow(page, "Like this?").getByRole("img", { name: "Generated" })).toBeVisible({ timeout: 20_000 });
  await waitForReplyDone(page);

  const [scene, writer] = mockAI.requests.slice(before).map(everything);
  expect(scene).toContain("It's a photo of yourself that you take and send");
  expect(scene).not.toContain("It's a selfie you took yourself, at arm's length");
  expect(scene).toContain("The picture asked for is taken like this: in a mirror, back mirror selfie.");
  expect(writer).toContain("It's a photo of");
  expect(writer).toContain("that wins over the framing above");
});

test("a selfie the character says is a back mirror selfie is drawn as one", async ({ page, mockAI }) => {
  await mockComfyUI(page);
  await openChat(page);
  await page.evaluate(async () => {
    const db: IDBDatabase = await new Promise((resolve) => { const r = indexedDB.open("ChatAppDB"); r.onsuccess = () => resolve(r.result); });
    const tx = db.transaction("characters", "readwrite");
    const store = tx.objectStore("characters");
    const aria: any = await new Promise((resolve) => { const r = store.get(1); r.onsuccess = () => resolve(r.result); });
    store.put({ ...aria, pictures: { frequency: 100, theySend: true, narrator: false } });
    await new Promise<void>((resolve) => { tx.oncomplete = () => resolve(); });
    db.close();
  });
  await page.reload();
  await expect(page.getByLabel("Message input")).toBeVisible({ timeout: 30_000 });
  mockAI.replyOnce("New dress, what do you think? [Send picture: selfie - back mirror selfie in my bedroom, showing the dress]", "1girl, mirror selfie, from behind, dress");
  const before = mockAI.requests.length;
  await sendMessage(page, "What are you up to?");
  await expect(messageRow(page, "New dress, what do you think?").getByRole("img", { name: "Generated" })).toBeVisible({ timeout: 20_000 });
  await waitForReplyDone(page);

  const writer = mockAI.requests.slice(before).map(everything).find((t) => t.includes("You write prompts for an image generator"))!;
  expect(writer).toContain("It's a photo of");
  expect(writer).not.toContain("is taking at arm's length");
  expect(writer).toContain("The picture asked for is taken like this: in a mirror, back mirror selfie.");
});
