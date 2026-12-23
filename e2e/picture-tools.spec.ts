import type { Page } from "@playwright/test";
import { test, expect, openChat, sendMessage, waitForReplyDone, messageRow } from "./fixtures";
import { mockComfyUI, PNG_BASE64, PNG64_BASE64 } from "./comfyui";

// A ComfyUI picture's tools (2026-12-19): from its full view you can change
// it with words, use it as the character's face for face swaps, or say what
// went wrong; and a series can draw each shot from the one before.

test.use({
  seed: { messages: 10 },
  localStorageOverrides: { image_provider: "comfyui", comfyui_settings: JSON.stringify({ referenceTemplateId: "sdxl-faceid", textTemplateId: "sdxl-txt2img" }) },
});

const ariaFromDb = (page: Page) =>
  page.evaluate(async () => {
    const db: IDBDatabase = await new Promise((resolve) => { const r = indexedDB.open("ChatAppDB"); r.onsuccess = () => resolve(r.result); });
    const aria: any = await new Promise((resolve) => { const r = db.transaction("characters").objectStore("characters").get(1); r.onsuccess = () => resolve(r.result); });
    db.close();
    return aria;
  });

const drawOne = async (page: Page, mockAI: any) => {
  mockAI.replyOnce("SCENE:\nA woman at the beach.\n\nREPLY:\nHere! [Image Context: the beach]", "1girl, beach, sunset");
  await sendMessage(page, "/image you at the beach");
  const bubble = messageRow(page, "Here!");
  await expect(bubble.getByRole("img", { name: "Generated" })).toHaveCount(1, { timeout: 30_000 });
  await waitForReplyDone(page);
  return bubble;
};

test("a picture's full view has its tools; Use as face marks it on the character", async ({ page, mockAI }) => {
  await mockComfyUI(page);
  await openChat(page);
  const bubble = await drawOne(page, mockAI);
  await bubble.getByRole("img", { name: "Generated" }).click();
  const tools = page.locator("[data-slot=picture-tools]");
  await expect(tools.getByRole("button", { name: "Change with words" })).toBeVisible();
  // A single picture from a workflow without an upscale is no draft.
  await expect(tools.getByRole("button", { name: "Upscale" })).toHaveCount(0);
  await tools.getByRole("button", { name: "Use as face" }).click();
  await expect(tools.getByRole("button", { name: "Used as face" })).toHaveAttribute("aria-pressed", "true");
  await expect.poll(async () => (await ariaFromDb(page)).faceImages?.length ?? 0).toBe(1);
});

test("Change with words redraws the picture with the edit workflow and adds it after the original", async ({ page, mockAI }) => {
  const comfy = await mockComfyUI(page);
  await openChat(page);
  const bubble = await drawOne(page, mockAI);
  await bubble.getByRole("img", { name: "Generated" }).click();
  const tools = page.locator("[data-slot=picture-tools]");
  await tools.getByRole("button", { name: "Change with words" }).click();
  await tools.getByLabel("What to change").fill("make it night");
  // The picture's own prompt is rewritten with the change first (2026-12-22).
  mockAI.replyOnce("PROMPT:\nA woman at the beach at night, under the moon.");
  const before = mockAI.requests.length;
  await tools.getByRole("button", { name: "Change", exact: true }).click();
  await expect(bubble.getByRole("img", { name: "Generated" })).toHaveCount(2, { timeout: 30_000 });
  const rewrite = JSON.stringify(mockAI.requests.slice(before));
  expect(rewrite).toContain("The prompt the picture was drawn from");
  expect(rewrite).toContain("1girl, beach, sunset");
  expect(rewrite).toContain("The change asked for: make it night");
  const last = comfy.requests.filter((r) => r.path === "/prompt").pop()!.body;
  const nodes = Object.values(last.prompt) as any[];
  expect(nodes.find((n) => n.class_type === "UNETLoader")?.inputs.unet_name).toBe("flux-2-klein-4b-fp8.safetensors");
  expect(JSON.stringify(last.prompt)).toContain("Edit image 1: make it night. The picture after the change: A woman at the beach at night, under the moon.");
});

// A change drawn smaller than the picture it changes is upscaled
// (2026-12-22, changed pictures came back soft).
test("a change smaller than the original is upscaled with your workflow's upscale model", async ({ page, mockAI }) => {
  const upscaler = { id: "custom:up", name: "With upscale", mappings: [], workflow: { "1": { class_type: "UpscaleModelLoader", inputs: { model_name: "4x-UltraSharp.pth" } } } };
  await page.addInitScript((w) => localStorage.setItem("comfyui_custom_workflows", JSON.stringify([w])), upscaler);
  const comfy = await mockComfyUI(page, { views: [PNG64_BASE64, PNG_BASE64] });
  await openChat(page);
  const bubble = await drawOne(page, mockAI);
  await bubble.getByRole("img", { name: "Generated" }).click();
  const tools = page.locator("[data-slot=picture-tools]");
  await tools.getByRole("button", { name: "Change with words" }).click();
  await tools.getByLabel("What to change").fill("make it night");
  mockAI.replyOnce("PROMPT:\nA woman at the beach at night.");
  await tools.getByRole("button", { name: "Change", exact: true }).click();
  await expect(bubble.getByRole("img", { name: "Generated" })).toHaveCount(2, { timeout: 30_000 });
  const last = comfy.requests.filter((r) => r.path === "/prompt").pop()!.body;
  expect(JSON.stringify(last.prompt)).toContain('"model_name":"4x-UltraSharp.pth"');
  expect(JSON.stringify(last.prompt)).toContain("ImageUpscaleWithModel");
});

test("Bad picture counts the reasons for the workflow, and the next prompt gets the advice", async ({ page, mockAI }) => {
  await mockComfyUI(page);
  await openChat(page);
  const bubble = await drawOne(page, mockAI);
  await bubble.getByRole("img", { name: "Generated" }).click();
  const tools = page.locator("[data-slot=picture-tools]");
  await tools.getByRole("button", { name: "Bad picture" }).click();
  await tools.getByRole("button", { name: "Bad hands or limbs" }).click();
  await tools.getByLabel("Draw it again").uncheck();
  await tools.getByRole("button", { name: "Send" }).click();
  await expect.poll(() => page.evaluate(() => localStorage.getItem("comfyui_picture_feedback") || "")).toContain('"hands":1');
  await page.keyboard.press("Escape");

  mockAI.replyOnce("SCENE:\nA woman in a cafe.\n\nREPLY:\nCoffee time! [Image Context: the cafe]", "1girl, cafe");
  const before = mockAI.requests.length;
  await sendMessage(page, "/image you at the cafe");
  await expect(messageRow(page, "Coffee time!").getByRole("img", { name: "Generated" })).toHaveCount(1, { timeout: 30_000 });
  await waitForReplyDone(page);
  const writer = mockAI.requests.slice(before)[1];
  expect(writer.prompt).toContain("A picture came out with bad hands or limbs");
});

// Off by default since 2026-12-23: it made a set's pictures look alike.
test("each shot of a series after the first starts from the one before, when that's switched on", async ({ page, mockAI }) => {
  await page.addInitScript(() => localStorage.setItem("comfyui_settings", JSON.stringify({ referenceTemplateId: "sdxl-faceid", textTemplateId: "sdxl-txt2img", seriesFromPrevious: true })));
  const comfy = await mockComfyUI(page);
  await openChat(page);
  mockAI.replyOnce(
    "SCENE:\nA woman at a mirror.\n\nREPLY:\nAlmost ready! [Image Context: getting ready]",
    "SHOT 1:\n1girl, mirror, brushing hair\nSHOT 2:\n1girl, mirror, putting on lipstick"
  );
  await sendMessage(page, "/image 2 you getting ready");
  await expect(messageRow(page, "Almost ready!").getByRole("img", { name: "Generated" })).toHaveCount(2, { timeout: 30_000 });
  await waitForReplyDone(page);
  const queued = comfy.requests.filter((r) => r.path === "/prompt").map((r) => r.body);
  expect(queued).toHaveLength(2);
  expect(queued[0].prompt.kindred_start_image).toBeUndefined();
  expect(queued[1].prompt.kindred_start_image).toBeDefined();
  const sampler = (Object.values(queued[1].prompt) as any[]).find((n) => n.class_type === "KSampler");
  expect(sampler.inputs.latent_image).toEqual(["kindred_start_latent", 0]);
  expect(sampler.inputs.denoise).toBe(0.65);
});
