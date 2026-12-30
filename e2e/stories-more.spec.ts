import type { Page } from "@playwright/test";
import { test, expect, openChat, openRoute, sendMessage, waitForReplyDone, messageBubble } from "./fixtures";

// Phase 5: stay in this moment (#257), privacy for 18+ stories (#260) and
// a story written from a genre, a tone and an idea (#286).
test.use({ seed: { messages: 0 } });

test("Stay in this moment holds the beat, even when the reply says it's done, until Move on", async ({ page, mockAI }) => {
  await openChat(page);
  await page.getByRole("button", { name: "Write the story" }).click();
  const dialog = page.getByRole("dialog", { name: "Story script" });
  await dialog.getByRole("textbox", { name: "Premise", exact: true }).fill("Two strangers on a night train.");
  await dialog.getByLabel("Beat 1", { exact: true }).fill("They meet in the dining car.");
  await dialog.getByRole("button", { name: "Add beat" }).click();
  await dialog.getByLabel("Beat 2", { exact: true }).fill("A storm stops the train.");
  await dialog.getByRole("button", { name: "Save script" }).click();

  mockAI.replyOnce("Hello.");
  await sendMessage(page, "Hi.");
  await waitForReplyDone(page);
  await page.getByRole("button", { name: /^Story progress: Beat 1 of 2/ }).click();
  const progress = page.getByRole("region", { name: "Story progress" });
  await progress.getByRole("button", { name: "Stay in this moment" }).click();
  await expect(progress).toContainText("Beat 1 of 2, staying in this moment");

  const before = mockAI.requests.length;
  mockAI.reply("*She lingers over her tea.*\n[Beat done]");
  await sendMessage(page, "Tell me about yourself.");
  await expect(messageBubble(page, "She lingers over her tea.")).toBeVisible();
  await waitForReplyDone(page);
  // The story reminder goes after the conversation, where it weighs most.
  expect(JSON.stringify(mockAI.requests[before].messages)).toContain("The reader asked to stay in this moment");
  await expect(progress).toContainText("Beat 1 of 2, staying in this moment");
  // No helper beat check while held.
  expect(mockAI.requests.length).toBe(before + 1);

  await progress.getByRole("button", { name: "Move on" }).click();
  await expect(progress).toContainText("Beat 1 of 2");
  await expect(progress).not.toContainText("staying in this moment");
});

const addAdultStory = (page: Page) =>
  page.evaluate(async () => {
    const db: IDBDatabase = await new Promise((resolve, reject) => {
      const req = indexedDB.open("ChatAppDB");
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    await new Promise<void>((resolve) => {
      const tx = db.transaction("adventures", "readwrite");
      tx.objectStore("adventures").add({
        title: "Velvet Nights", premise: "A secret affair.", storyPlay: true, contentRating: "nsfw", adultsConfirmed: true,
        content: [], timestamp: Date.now(), status: "active", characterIds: [],
        storyScript: { premise: "A secret affair.", beats: [], directions: "", mode: "loose", currentBeat: 0 },
      });
      tx.oncomplete = () => resolve();
    });
    db.close();
  });

test("18+ stories hide with NSFW off, and go untitled in discreet mode", async ({ page }) => {
  await openRoute(page, "/stories");
  await addAdultStory(page);
  // The app saves all its settings on every change, so one written while it
  // runs can be overwritten before the reload. These go in as it starts.
  await page.addInitScript(() => {
    const settings = JSON.parse(sessionStorage.getItem("__e2e_settings") || '{"show_nsfw_characters":"false"}');
    for (const [k, v] of Object.entries(settings)) localStorage.setItem(k, v as string);
  });
  await page.reload();
  await expect(page.getByText("1 18+ hidden")).toBeVisible({ timeout: 30_000 });
  await expect(page.getByText("Velvet Nights")).toHaveCount(0);

  await page.evaluate(() =>
    sessionStorage.setItem("__e2e_settings", JSON.stringify({ show_nsfw_characters: "true", privacy_settings: JSON.stringify({ discreetMode: true }) }))
  );
  await page.reload();
  const list = page.getByRole("list", { name: "Stories" });
  await expect(list).toContainText("An 18+ story", { timeout: 30_000 });
  await expect(list).not.toContainText("Velvet Nights");
  await expect(list).not.toContainText("A secret affair.");
});

test("no story to paste: one is written from a genre, a tone and an idea", async ({ page, mockAI }) => {
  await openRoute(page, "/stories/new");
  const panel = page.getByRole("region", { name: "Write one for me" });
  await panel.getByRole("combobox", { name: "Genre" }).click();
  await page.getByRole("option", { name: "Mystery" }).click();
  await panel.getByRole("combobox", { name: "Tone" }).click();
  await page.getByRole("option", { name: "Dark" }).click();
  await panel.getByLabel("Story idea (optional)").fill("a lighthouse keeper vanishes");
  const story = "Mara climbed the lighthouse stairs and found the lamp cold. ".repeat(6).trim();
  mockAI.replyOnce(`TITLE: The Last Light\n\n${story}`);
  await panel.getByRole("button", { name: "Write a story" }).click();
  await expect(page.getByLabel("Story to play")).toHaveValue(story);
  expect(mockAI.requests[0].prompt).toContain("mystery, with a dark tone");
  expect(mockAI.requests[0].prompt).toContain("a lighthouse keeper vanishes");
  // Then it's read like a pasted story, and keeps the title it was given.
  mockAI.replyOnce(JSON.stringify({ premise: "A keeper vanishes.", beats: ["The lamp is cold.", "A note is found."], cast: [{ name: "Mara", about: "The keeper's niece." }], directions: "", ending: "" }));
  await page.getByRole("button", { name: "Read the story" }).click();
  await expect(page.getByPlaceholder("Name this story")).toHaveValue("The Last Light");
});
