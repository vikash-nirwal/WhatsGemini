import { test, expect, openRoute } from "./fixtures";

// Settings › Text model › Thinking (2026-12-17): how much a thinking model
// may think before replying. Low by default, and kept across a reload.
test("the thinking level is chosen in Settings and kept", async ({ page }) => {
  await openRoute(page, "/settings/text");
  const thinking = page.getByRole("combobox", { name: "Thinking" });
  await expect(thinking).toContainText("Low (default)", { timeout: 30_000 });
  await thinking.click();
  await page.getByRole("option", { name: "High", exact: true }).click();
  await expect.poll(() => page.evaluate(() => localStorage.getItem("thinking_level"))).toBe('"high"');
  await page.reload();
  await expect(page.getByRole("combobox", { name: "Thinking" })).toContainText("High", { timeout: 30_000 });
});
