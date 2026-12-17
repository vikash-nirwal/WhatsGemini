import { test, expect, openChat, openRoute, sendMessage, waitForReplyDone, PHONE_REDESIGN_SKIP } from "./fixtures";

// Phase 6: a daily cap (#287), models per job (#288) and what fills the
// context (#289).
test.skip(({ isMobile }) => isMobile, PHONE_REDESIGN_SKIP);
test.use({ seed: { messages: 3 } });

test("set a daily cap that moves to the cheaper model", async ({ page }) => {
  await openRoute(page, "/settings/spending");
  await expect(page.getByRole("list", { name: "Last 7 days" })).toBeVisible({ timeout: 30_000 });
  await page.getByLabel("Daily cap in US dollars").fill("2");
  await page.getByRole("button", { name: "Use the cheaper model" }).click();
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem("spending_budget") || "{}"))).toMatchObject({ dailyLimit: 2, dailyMode: "cheap" });
});

test("models per job: memory can use the chat model", async ({ page }) => {
  await openRoute(page, "/settings/text");
  const card = page.getByRole("group", { name: "Memory model" });
  await expect(card).toBeVisible({ timeout: 30_000 });
  await card.getByRole("button", { name: "Chat model" }).click();
  await expect.poll(() => page.evaluate(() => JSON.parse(localStorage.getItem("job_models") || "{}"))).toEqual({ memory: "chat" });
  await expect(page.getByLabel("Who does what")).toContainText("Memory");
});

test("the context ring says what fills the context", async ({ page, mockAI }) => {
  mockAI.reply("Hi.");
  await openChat(page);
  await sendMessage(page, "Hello.");
  await waitForReplyDone(page);
  await page.getByLabel("Message input").fill("A draft in progress");
  await page.locator('[data-slot="context-budget"]').click();
  const parts = page.getByRole("list", { name: "What fills the context" });
  await expect(parts).toContainText("Character, memory and notes");
  await expect(parts).toContainText(/Chat history \(\d+ messages\)/);
  await expect(parts).toContainText("Your message so far");
});
