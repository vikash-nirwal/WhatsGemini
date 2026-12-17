import { test, expect, openChat, sendMessage, waitForReplyDone, openContactInfo, PHONE_REDESIGN_SKIP } from "./fixtures";

// Our story (#278): the timeline of you and a character, from Contact info.
test.skip(({ isMobile }) => isMobile, PHONE_REDESIGN_SKIP);
test.use({ seed: { messages: 3 } });

test("Our story shows where it started and how long you've known each other", async ({ page, mockAI }) => {
  mockAI.replyOnce("Good to see you.");
  await openChat(page);
  await sendMessage(page, "Hello again.");
  await waitForReplyDone(page);
  await openContactInfo(page);
  await page.getByRole("button", { name: "Our story" }).click();
  const dialog = page.getByRole("dialog", { name: "Our story" });
  await expect(dialog).toContainText("Known each other");
  const timeline = dialog.getByRole("list", { name: "Our story" });
  await expect(timeline.getByRole("listitem").first()).toContainText("Where it started");
});
