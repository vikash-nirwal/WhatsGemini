import { test, expect, openRoute, chatMessages } from "./fixtures";

// #293: a new user picks one of three sample characters, with a short tour
// of what the app does. On a phone or tablet it sits in the chat list, which
// is the home screen there.
test.use({ seed: false });

test("pick a sample character from the first-run tour", async ({ page, mockAI }) => {
  mockAI.reply("Rain on the glass, partner. We've got a case.");
  await openRoute(page, "/");
  await expect(page.getByRole("heading", { name: "Welcome to Kindred" })).toBeVisible({ timeout: 30_000 });
  await expect(page.getByRole("list", { name: "How Kindred works" })).toContainText("Your AI.");
  const samples = page.getByRole("list", { name: "Sample characters" });
  await expect(samples.getByRole("button")).toHaveCount(3);
  await samples.getByRole("button", { name: /Chat with Inspector Vale/ }).click();
  await expect(page).toHaveURL(/#\/chat\/\d+/);
  await expect(chatMessages(page)).toBeVisible();
});
