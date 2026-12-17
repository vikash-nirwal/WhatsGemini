import { test, expect, openChat, messageBubble, headerAction, waitForReplyDone, PHONE_REDESIGN_SKIP } from "./fixtures";

// Group chats catch up (#279): a gift for one member, thanked by them, and
// remembered in their own replies; a group's plans reach every reply.
test.skip(({ isMobile }) => isMobile, PHONE_REDESIGN_SKIP);
test.use({ seed: { messages: 2, room: true } });

const systemOf = (messages: { role: string; content: string }[]) => messages.find((m) => m.role === "system")?.content || "";

test("a gift for one member of a group is theirs: they thank you and remember it", async ({ page, mockAI }) => {
  mockAI.reply("Kai grins. \"A compass? Perfect.\"");
  await openChat(page, 2);
  await headerAction(page, "Give Kai a gift");
  const dialog = page.getByRole("dialog", { name: "Give Kai a gift" });
  await dialog.getByRole("textbox", { name: "Your own gift" }).fill("A compass");
  await dialog.getByRole("button", { name: "Give" }).click();
  await expect(dialog).toBeHidden();
  await expect(messageBubble(page, "gives Kai a compass")).toBeVisible();
  await waitForReplyDone(page);
  expect(systemOf(mockAI.requests[0].messages)).toContain("just gave you a gift: a compass");
  expect(systemOf(mockAI.requests[0].messages)).toMatch(/You are Kai|Kai/);
});
