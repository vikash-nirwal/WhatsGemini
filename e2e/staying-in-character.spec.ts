import type { Page } from "@playwright/test";
import { test, expect, openChat, sendMessage, waitForReplyDone, openContactInfo, promptText, messageBubble, messageAction, MockAIRequest } from "./fixtures";

// Staying in character and livelier (2026-12-30): notes on how to play them,
// from flagged replies and drift checks; small habits; following through.

const QUIET = { roleplay_style: JSON.stringify({ relationshipSuggestions: false, arcSuggestions: false }) };
const lastSystem = (requests: MockAIRequest[]) => promptText(requests.filter((r) => r.stream).pop()?.messages || []);
const closeContact = (page: Page) => page.getByRole("button", { name: "Close contact info" }).click();
const send = async (page: Page, requests: MockAIRequest[], text: string) => {
  const before = requests.filter((r) => r.stream).length;
  await sendMessage(page, text);
  await expect.poll(() => requests.filter((r) => r.stream).length, { timeout: 15_000 }).toBe(before + 1);
  await waitForReplyDone(page);
};

test.describe("notes on playing them", () => {
  test.use({ seed: { messages: 4 }, localStorageOverrides: QUIET });

  test("a flagged reply becomes a note you can change, keep and remove", async ({ page, mockAI }) => {
    mockAI.reply((req) => (req.prompt.includes("felt off to the user") ? "Note: Teases instead of comforting." : "Oh sweetheart, I'm here for you always."));
    await openChat(page);
    await send(page, mockAI.requests, "Long day.");
    await messageAction(page, messageBubble(page, "Oh sweetheart").last(), "This felt off");
    await page.getByRole("textbox", { name: "What felt off" }).fill("far too sugary");
    await page.getByRole("button", { name: "Save and teach Aria" }).click();
    const note = page.getByRole("textbox", { name: "Note", exact: true });
    await expect(note).toHaveValue("Teases instead of comforting.");
    expect(mockAI.requests.find((r) => r.prompt.includes("felt off to the user"))!.prompt).toContain("far too sugary");
    await note.fill("Teases instead of comforting. No pet names.");
    await page.getByRole("button", { name: "Add the note" }).click();
    await expect(page.getByRole("dialog")).toHaveCount(0);

    await send(page, mockAI.requests, "Still tired.");
    expect(lastSystem(mockAI.requests)).toContain("- Teases instead of comforting. No pet names.");

    await openContactInfo(page);
    const list = page.getByRole("list", { name: "How to play Aria" });
    await expect(list).toContainText("No pet names");
    await page.getByLabel("Add a note on playing Aria").fill("Never says sorry twice");
    await page.getByRole("button", { name: "Add", exact: true }).click();
    await expect(list.getByRole("listitem")).toHaveCount(2);
    await list.getByRole("button", { name: /^Remove: Teases/ }).click();
    await expect(list.getByRole("listitem")).toHaveCount(1);
  });
});

test.describe("drift", () => {
  test.use({ seed: { messages: 60 }, localStorageOverrides: QUIET });

  test("a slip from the card is pointed out, and the note kept", async ({ page, mockAI }) => {
    mockAI.reply((req) => (req.prompt.includes("Compare how Aria has been written lately") ? "Keeps answers short and dry." : "Mock reply"));
    await openChat(page);
    await send(page, mockAI.requests, "Tell me more.");
    const card = page.getByRole("region", { name: "Staying in character" });
    await expect(card).toContainText("Keeps answers short and dry.");
    await card.getByRole("button", { name: "Keep to this" }).click();
    await expect(card).toHaveCount(0);
    await send(page, mockAI.requests, "And then?");
    expect(lastSystem(mockAI.requests)).toContain("- Keeps answers short and dry.");
    // Not asked again until 60 messages later.
    expect(mockAI.requests.filter((r) => r.prompt.includes("Compare how Aria has been written lately"))).toHaveLength(1);
  });
});

test.describe("livelier", () => {
  test.use({ seed: { messages: 4 }, localStorageOverrides: QUIET });

  test("small habits are written, and one slips into the prompt", async ({ page, mockAI }) => {
    mockAI.reply((req) => (req.prompt.includes("keep coming back to in their own life") ? "HABIT: Learning to glaze bowls.\nHABIT: Coffee at Molina's." : "Mock reply"));
    await openChat(page);
    await openContactInfo(page);
    await page.getByRole("switch", { name: "Aria has small habits" }).click();
    const habits = page.getByTestId("habits");
    await habits.getByRole("button", { name: "Write them now" }).click();
    await expect(habits).toContainText("Learning to glaze bowls.");
    await habits.getByRole("button", { name: "Drop: Coffee at Molina's." }).click();
    await expect(habits).not.toContainText("Molina");
    await closeContact(page);
    await send(page, mockAI.requests, "hey");
    expect(lastSystem(mockAI.requests)).toContain("- Learning to glaze bowls.");
    expect(lastSystem(mockAI.requests)).not.toContain("Molina");
  });

  test("something of theirs that was coming up is told once it's over", async ({ page, mockAI }) => {
    await page.clock.install({ time: new Date(2026, 9, 21, 10, 0, 0) }); // a Wednesday
    mockAI.reply((req) => (req.prompt.includes("something of their own is coming up") ? '{"plans":[{"what":"job interview at the gallery","date":"2026-10-23"}]}' : "My interview at the gallery is on Friday!"));
    await openChat(page);
    await openContactInfo(page);
    await page.getByRole("switch", { name: "Aria follows through" }).click();
    await closeContact(page);
    await send(page, mockAI.requests, "Any news?");
    await expect.poll(() => mockAI.requests.filter((r) => r.prompt.includes("something of their own is coming up")).length).toBe(1);
    await send(page, mockAI.requests, "Exciting");
    expect(lastSystem(mockAI.requests)).toContain("job interview at the gallery (in 2 days). It hasn't happened yet.");

    // That reply's own check is done before the days go by.
    await expect.poll(() => mockAI.requests.filter((r) => r.prompt.includes("something of their own is coming up")).length).toBe(2);
    await page.clock.setSystemTime(new Date(2026, 9, 24, 10, 0, 0));
    mockAI.reply("The interview went badly. They'd already picked someone.");
    await send(page, mockAI.requests, "Morning");
    expect(lastSystem(mockAI.requests)).toContain("job interview at the gallery (yesterday). Say how it went, unasked");
    // Told now, so it isn't brought up again.
    await send(page, mockAI.requests, "Oh no");
    expect(lastSystem(mockAI.requests)).not.toContain("Say how it went, unasked");
  });
});
