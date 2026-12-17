import { test, expect, openRoute, chatMessages, PHONE_REDESIGN_SKIP } from "./fixtures";

// #294: a search across all chats opens the chat at the match.
test.skip(({ isMobile }) => isMobile, PHONE_REDESIGN_SKIP);
test.use({ seed: { messages: 12 } });

test("a message match opens its chat with the search running", async ({ page }) => {
  await openRoute(page, "/");
  const word = "fine, thanks";
  await page.getByPlaceholder("Search chats and messages").fill(word);
  const row = page.getByRole("link").filter({ hasText: "it was fine, thanks" });
  await expect(row).toBeVisible({ timeout: 30_000 });
  await expect(row.getByLabel("6 matching messages")).toBeVisible();
  await row.click();
  await expect(page.getByRole("textbox", { name: /search/i }).last()).toHaveValue(word);
  await expect(chatMessages(page).filter({ hasText: "fine, thanks" }).first()).toBeVisible();
});
