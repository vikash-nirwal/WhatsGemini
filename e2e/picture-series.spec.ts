import type { Page } from "@playwright/test";
import { test, expect, openChat, openRoute, sendMessage, waitForReplyDone, messageRow, editorStep } from "./fixtures";
import { mockComfyUI } from "./comfyui";

// A series of shots of one scene (2026-12-17): "/image 3 ..." or a
// character's "Shots per picture" gives several pictures of the moment, a
// few moments apart, written in one call and drawn one by one. Each is a picture
// of its own (2026-12-23, they came out almost the same): its own seed, and
// not started from the one before. Local image providers only.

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

test("/image 3 draws three shots of the scene, each its own picture on its own seed", async ({ page, mockAI }) => {
  const comfy = await mockComfyUI(page);
  await openChat(page);
  mockAI.replyOnce(
    "SCENE:\nA woman at a mirror, getting ready for a party.\n\nREPLY:\nAlmost ready! [Image Context: getting ready]",
    "SHOT 1:\n1girl, mirror, red dress, brushing hair\nSHOT 2:\n1girl, mirror, red dress, putting on lipstick\nSHOT 3:\n1girl, doorway, red dress, coat, smiling"
  );
  const before = mockAI.requests.length;
  await sendMessage(page, "/image 3 you getting ready for the party");
  const bubble = messageRow(page, "Almost ready!");
  await expect(bubble.getByRole("img", { name: "Generated" })).toHaveCount(3, { timeout: 30_000 });
  await waitForReplyDone(page);

  // One call wrote all three, as a series.
  const writer = mockAI.requests.slice(before)[1];
  expect(writer.prompt).toContain("a set of 3 different pictures from the same scene");
  const queued = comfy.requests.filter((r) => r.path === "/prompt").map((r) => r.body);
  expect(queued).toHaveLength(3);
  const prompts = queued.map((b) => JSON.stringify(b.prompt));
  expect(prompts[0]).toContain("brushing hair");
  expect(prompts[1]).toContain("putting on lipstick");
  expect(prompts[2]).toContain("coat, smiling");
  const seeds = seedsOf(queued);
  expect(new Set(seeds).size).toBe(3);
  expect(prompts.join()).not.toContain("Start from (previous shot)");
});

test("a seed you set yourself still gives different pictures", async ({ page, mockAI }) => {
  const comfy = await mockComfyUI(page);
  await openChat(page);
  await patchAria(page, { localImageSettings: { seed: 500 } });
  mockAI.replyOnce("SCENE:\nA woman at home.\n\nREPLY:\nHere you go! [Image Context: home]", "SHOT 1:\n1girl, sofa, reading\nSHOT 2:\n1girl, kitchen, laughing");
  await sendMessage(page, "/image 2 you at home");
  await expect(messageRow(page, "Here you go!").getByRole("img", { name: "Generated" })).toHaveCount(2, { timeout: 30_000 });
  expect(seedsOf(comfy.requests.filter((r) => r.path === "/prompt").map((r) => r.body))).toEqual([500, 501]);
});

test("plain /image is still one picture", async ({ page, mockAI }) => {
  const comfy = await mockComfyUI(page);
  await openChat(page);
  mockAI.replyOnce("SCENE:\nA woman at the beach.\n\nREPLY:\nHere! [Image Context: the beach]", "1girl, beach");
  const before = mockAI.requests.length;
  await sendMessage(page, "/image you at the beach");
  await expect(messageRow(page, "Here!").getByRole("img", { name: "Generated" })).toHaveCount(1, { timeout: 30_000 });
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
  await expect(messageRow(page, "Look at this sunset!").getByRole("img", { name: "Generated" })).toHaveCount(2, { timeout: 30_000 });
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

// #296: the composer's "+" menu picks how many pictures the next reply
// draws, for that turn only.
test("the + menu's picture count draws that many shots for the next reply only", async ({ page, mockAI }) => {
  const comfy = await mockComfyUI(page);
  await openChat(page);
  await page.getByRole("button", { name: "Composer options" }).click();
  await page.getByRole("group", { name: "Pictures with the reply" }).getByRole("menuitemradio", { name: "3 pictures" }).click();
  await expect(page.getByText(/3 pictures will be created alongside the reply/)).toBeVisible();

  mockAI.replyOnce(
    "SCENE:\nA woman at a mirror, getting ready for a party.\n\nREPLY:\nAlmost ready! [Image Context: getting ready]",
    "SHOT 1:\n1girl, mirror, red dress, brushing hair\nSHOT 2:\n1girl, mirror, red dress, putting on lipstick\nSHOT 3:\n1girl, doorway, red dress, coat, smiling"
  );
  const before = mockAI.requests.length;
  await sendMessage(page, "show me you getting ready");
  await expect(messageRow(page, "Almost ready!").getByRole("img", { name: "Generated" })).toHaveCount(3, { timeout: 30_000 });
  await waitForReplyDone(page);
  expect(mockAI.requests.slice(before)[1].prompt).toContain("a set of 3 different pictures from the same scene");
  expect(comfy.requests.filter((r) => r.path === "/prompt")).toHaveLength(3);

  // Gone after sending: the image request and the count both.
  await expect(page.getByText(/Image generation on/)).toHaveCount(0);
  await page.getByRole("button", { name: "Composer options" }).click();
  await expect(page.getByRole("menuitemradio", { name: "Usual number of pictures" })).toHaveAttribute("aria-checked", "true");
});

test.describe("on a paid image provider", () => {
  test.use({ localStorageOverrides: { image_provider: "gemini" } });
  test("the + menu has no picture count", async ({ page }) => {
    await openChat(page);
    await page.getByRole("button", { name: "Composer options" }).click();
    await expect(page.getByRole("menuitemcheckbox", { name: "Request an image with this message" })).toBeVisible();
    await expect(page.getByRole("group", { name: "Pictures with the reply" })).toHaveCount(0);
  });
});

// #297: Motion in the "+" menu draws the next reply's picture as frames of
// one move, each frame from the one before at a lower denoise.
test("Motion draws the reply's picture as frames of one move", async ({ page, mockAI }) => {
  const comfy = await mockComfyUI(page);
  await openChat(page);
  await page.getByRole("button", { name: "Composer options" }).click();
  await page.getByRole("menuitemcheckbox", { name: "Motion" }).click();
  const dialog = page.getByRole("dialog", { name: "Motion" });
  await dialog.getByLabel("What happens").fill("she stands up and blows a kiss toward the camera");
  await dialog.getByRole("radio", { name: "4" }).click();
  await dialog.getByRole("button", { name: "Draw 4 frames with the reply" }).click();
  await expect(page.getByText("Motion on — 4 frames with the reply: she stands up and blows a kiss toward the camera")).toBeVisible();

  mockAI.replyOnce(
    "SCENE:\nA woman seated on a sofa, about to stand.\n\nREPLY:\nFor you! [Image Context: a kiss]",
    "SHOT 1:\n1girl, sofa, seated\nSHOT 2:\n1girl, sofa, half risen\nSHOT 3:\n1girl, standing, hand at lips\nSHOT 4:\n1girl, standing, arm extended, kiss"
  );
  const before = mockAI.requests.length;
  await sendMessage(page, "surprise me");
  await expect(messageRow(page, "For you!").getByRole("img", { name: "Generated" })).toHaveCount(4, { timeout: 30_000 });
  await waitForReplyDone(page);

  const [scene, writer] = mockAI.requests.slice(before);
  expect(JSON.stringify(scene.messages)).toContain("motion sequence of 4 frames");
  expect(writer.prompt).toContain("a motion sequence: 4 frames of one continuous move");
  const queued = comfy.requests.filter((r) => r.path === "/prompt").map((r) => r.body.prompt);
  expect(queued).toHaveLength(4);
  // Frames 2-4 start from the frame before, changed less than a series.
  const starts = queued.map((p) => Object.values(p as Record<string, any>).find((n) => n?._meta?.title === "Start from (previous shot)"));
  expect(new Set(seedsOf(queued.map((prompt) => ({ prompt })))).size).toBe(1);
  expect(starts[0]).toBeUndefined();
  expect(starts.slice(1).every(Boolean)).toBe(true);
  expect(JSON.stringify(queued[1])).toContain('"denoise":0.55');
  await expect(page.getByText(/Motion on/)).toHaveCount(0);
});
