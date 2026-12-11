import { test, expect, openChat, openRoute, sendMessage, waitForReplyDone, messageBubble } from "./fixtures";
import { mockComfyUI } from "./comfyui";

// A separate picture prompt model (2026-12-11): the chat model writes only
// the reply, and the picture's prompt comes from the picture prompt model,
// which gets a short brief of the scene instead of the whole chat.

test.use({
  seed: { messages: 2 },
  localStorageOverrides: {
    image_provider: "comfyui",
    comfyui_settings: JSON.stringify({ referenceTemplateId: "sdxl-faceid", textTemplateId: "sdxl-txt2img" }),
    picture_prompt_provider: "ollama",
    picture_prompt_model: "picture-model",
  },
});

test("the picture prompt model writes the prompt from a brief, without the chat", async ({ page, mockAI }) => {
  const comfy = await mockComfyUI(page);
  mockAI.replyOnce("Here's me at the beach! [Image Context: me on the beach at sunset, waving]", "1girl, beach, sunset, waving");
  await openChat(page);
  const before = mockAI.requests.length;
  await sendMessage(page, "/image send me a pic at the beach");
  await expect(messageBubble(page, "Here's me at the beach!").getByRole("img", { name: "Generated" })).toBeVisible({ timeout: 20_000 });
  await waitForReplyDone(page);

  const turn = mockAI.requests.slice(before);
  const reply = turn.find((r) => r.model !== "picture-model" && r.prompt.includes("send me a pic at the beach"))!;
  const picture = turn.find((r) => r.model === "picture-model")!;
  expect(reply).toBeTruthy();
  expect(picture).toBeTruthy();
  // The chat model writes a normal reply, told to note what the picture shows.
  expect(reply.stream).toBe(true);
  expect(reply.prompt).toContain("[Image Context:");
  expect(reply.prompt).not.toContain("SCENE:");
  // The picture prompt model gets one message: the brief, with no names and
  // no system prompt or chat history.
  expect(picture.messages).toHaveLength(1);
  expect(picture.prompt).toContain("send me a pic at the beach");
  expect(picture.prompt).toContain("on the beach at sunset, waving");
  expect(picture.prompt).not.toContain("Aria");

  const texts = Object.values(comfy.requests.filter((r) => r.path === "/prompt")[0].body.prompt as Record<string, { inputs: Record<string, unknown> }>).map((n) => n.inputs.text);
  expect(texts.join(" ")).toContain("1girl, beach, sunset, waving");
});

test("the picture prompt model is picked in Settings", async ({ page }) => {
  await openRoute(page, "/settings/text");
  const select = page.getByLabel("Picture prompt model", { exact: true });
  await expect(select).toBeVisible({ timeout: 30_000 });
  await expect(page.getByLabel("Picture prompt model id")).toHaveValue("picture-model");
  await select.click();
  await page.getByRole("option", { name: "Same as chat model (reads the whole chat)" }).click();
  await expect(page.getByLabel("Picture prompt model id")).toHaveCount(0);
  expect(await page.evaluate(() => localStorage.getItem("picture_prompt_provider"))).toBe("");
});
