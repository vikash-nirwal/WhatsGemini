import type { Page } from "@playwright/test";
import { test, expect, openChat, openRoute, sendMessage, waitForReplyDone, messageBubble, editorStep } from "./fixtures";
import { mockComfyUI } from "./comfyui";

// A series of shots of one scene (2026-12-17): "/image 3 ..." or a
// character's "Shots per picture" gives several pictures of the moment, a
// few moments apart, written in one call and drawn one by one with the same
// seed. Local image providers only.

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

// The seed every queued workflow was drawn with.
const seedsOf = (bodies: any[]): number[] =>
  bodies.map((body) => {
    const nodes = Object.values(body?.prompt || {}) as any[];
    const sampler = nodes.find((n) => n?.inputs && ("seed" in n.inputs || "noise_seed" in n.inputs));
    return sampler?.inputs.seed ?? sampler?.inputs.noise_seed;
  });

test("/image 3 draws three shots of the scene, one after another, with one seed", async ({ page, mockAI }) => {
  const comfy = await mockComfyUI(page);
  await openChat(page);
  mockAI.replyOnce(
    "SCENE:\nA woman at a mirror, getting ready for a party.\n\nREPLY:\nAlmost ready! [Image Context: getting ready]",
    "SHOT 1:\n1girl, mirror, red dress, brushing hair\nSHOT 2:\n1girl, mirror, red dress, putting on lipstick\nSHOT 3:\n1girl, doorway, red dress, coat, smiling"
  );
  const before = mockAI.requests.length;
  await sendMessage(page, "/image 3 you getting ready for the party");
  const bubble = messageBubble(page, "Almost ready!");
  await expect(bubble.getByRole("img", { name: "Generated" })).toHaveCount(3, { timeout: 30_000 });
  await waitForReplyDone(page);

  // One call wrote all three, as a series.
  const writer = mockAI.requests.slice(before)[1];
  expect(writer.prompt).toContain("a series of 3 shots of the same scene");
  const queued = comfy.requests.filter((r) => r.path === "/prompt").map((r) => r.body);
  expect(queued).toHaveLength(3);
  const prompts = queued.map((b) => JSON.stringify(b.prompt));
  expect(prompts[0]).toContain("brushing hair");
  expect(prompts[1]).toContain("putting on lipstick");
  expect(prompts[2]).toContain("coat, smiling");
  const seeds = seedsOf(queued);
  expect(new Set(seeds).size).toBe(1);
  expect(typeof seeds[0]).toBe("number");
});

test("plain /image is still one picture", async ({ page, mockAI }) => {
  const comfy = await mockComfyUI(page);
  await openChat(page);
  mockAI.replyOnce("SCENE:\nA woman at the beach.\n\nREPLY:\nHere! [Image Context: the beach]", "1girl, beach");
  const before = mockAI.requests.length;
  await sendMessage(page, "/image you at the beach");
  await expect(messageBubble(page, "Here!").getByRole("img", { name: "Generated" })).toHaveCount(1, { timeout: 30_000 });
  await waitForReplyDone(page);
  expect(mockAI.requests.slice(before)[1].prompt).not.toContain("SHOT 1:");
  expect(comfy.requests.filter((r) => r.path === "/prompt")).toHaveLength(1);
});

test("a character's own pictures come as a series when set", async ({ page, mockAI }) => {
  const comfy = await mockComfyUI(page);
  await openChat(page);
  await patchAria(page, { pictures: { frequency: 100, theySend: true, narrator: false, shots: 2 } });
  mockAI.replyOnce("Look at this sunset! [Send picture: photo - me on the balcony at sunset]", "SHOT 1:\n1girl, balcony, sunset, leaning on rail\nSHOT 2:\n1girl, balcony, sunset, turning to camera");
  await sendMessage(page, "What are you up to?");
  await expect(messageBubble(page, "Look at this sunset!").getByRole("img", { name: "Generated" })).toHaveCount(2, { timeout: 30_000 });
  expect(comfy.requests.filter((r) => r.path === "/prompt")).toHaveLength(2);
});

test("the editor sets shots per picture when pictures are drawn locally", async ({ page }) => {
  await openRoute(page, "/characters/1/edit");
  await expect(page.getByRole("textbox", { name: "Character Name" })).toHaveValue("Aria", { timeout: 30_000 });
  await editorStep(page, "Look");
  const block = page.locator('[data-slot="pictures-on-their-own"]');
  await expect(block.getByTestId("pictures-shots")).toHaveCount(0);
  await block.getByRole("slider").first().focus();
  await page.keyboard.press("End");
  await expect(block.getByTestId("pictures-shots")).toHaveText("1 picture");
  await block.locator('[data-slot="pictures-shots"]').getByRole("slider").focus();
  await page.keyboard.press("ArrowRight");
  await page.keyboard.press("ArrowRight");
  await expect(block.getByTestId("pictures-shots")).toHaveText("3 shots");
});
