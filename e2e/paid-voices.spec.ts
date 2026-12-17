import { test, expect, openChat, openRoute, sendMessage, waitForReplyDone, messageBubble, messageAction, editorStep, ARIA } from "./fixtures";
import { installSpeechFakes, spoken } from "./speechFakes";

// Paid voices (#284): OpenAI or ElevenLabs reads the character, with the
// browser's voice as the fallback when the call fails.
test.use({ seed: { messages: 3 } });

test("choose an OpenAI voice in the editor, with a key", async ({ page }) => {
  await installSpeechFakes(page);
  await openRoute(page, "/characters/1/edit");
  await expect(page.getByRole("textbox", { name: "Character Name" })).toHaveValue("Aria", { timeout: 30_000 });
  await editorStep(page, "Personality");
  const section = page.locator("details").filter({ has: page.locator("summary", { hasText: "Voice" }) });
  await section.locator("summary").click();
  await section.getByRole("group", { name: "Read by" }).getByRole("button", { name: "OpenAI" }).click();
  await section.getByLabel("OpenAI API key").fill("sk-test-key");
  await section.getByRole("button", { name: "Save", exact: true }).click();
  await expect(section.getByLabel("OpenAI API key")).toHaveCount(0);
  await section.getByRole("combobox", { name: "OpenAI voice" }).click();
  await page.getByRole("option", { name: "Nova" }).click();
  await expect(section.locator("summary")).toContainText("OpenAI nova");

  await page.getByRole("button", { name: "Save", exact: true }).last().click();
  await expect(page.getByText("Character saved")).toBeVisible();
  await page.reload();
  await expect(page.getByRole("textbox", { name: "Character Name" })).toHaveValue("Aria", { timeout: 30_000 });
  await editorStep(page, "Personality");
  await expect(section.locator("summary")).toContainText("OpenAI nova");
});

test("a reply is read by OpenAI, and by the browser when OpenAI fails", async ({ page, mockAI }) => {
  await installSpeechFakes(page);
  await page.addInitScript(() => localStorage.setItem("provider_api_key_openai", "sk-test-key"));
  const asked: any[] = [];
  await page.route("https://api.openai.com/v1/audio/speech", async (route) => {
    asked.push(JSON.parse(route.request().postData() || "{}"));
    await route.fulfill({ status: 500, body: "nope" });
  });
  mockAI.reply("[Emotion: happy] I'm right here.");
  await openChat(page);
  await page.evaluate(async (id) => {
    const db: IDBDatabase = await new Promise((resolve, reject) => {
      const req = indexedDB.open("ChatAppDB");
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    await new Promise<void>((resolve) => {
      const tx = db.transaction("characters", "readwrite");
      const store = tx.objectStore("characters");
      const get = store.get(id);
      get.onsuccess = () => store.put({ ...get.result, voice: { engine: "openai", cloudVoiceId: "nova", voiceURI: "test-bruno", voiceName: "Test Bruno", lang: "en-GB" } });
      tx.oncomplete = () => resolve();
    });
    db.close();
  }, ARIA.id);
  await page.reload();
  await expect(page.getByLabel("Message input")).toBeVisible({ timeout: 30_000 });

  await sendMessage(page, "Are you there?");
  await expect(messageBubble(page, "I'm right here.")).toBeVisible();
  await waitForReplyDone(page);
  await messageAction(page, "I'm right here.", "Read aloud");
  await expect.poll(() => asked.length).toBe(1);
  expect(asked[0]).toMatchObject({ voice: "nova", input: "I'm right here.", instructions: "Speak naturally, in character, sounding happy." });
  await expect.poll(() => spoken(page)).toEqual([expect.objectContaining({ text: "I'm right here.", voice: "test-bruno" })]);
});
