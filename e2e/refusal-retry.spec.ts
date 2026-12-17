import { test, expect, openChat, sendMessage, messageBubble, messageAction, waitForReplyDone, PHONE_REDESIGN_SKIP, chatMessages } from "./fixtures";

// Fewer refusals (2026-12-17): a reply that steps out of character to
// refuse is asked for once more, with a note to stay in character under the
// chat's content rules, and the second answer is the one kept.
test.skip(({ isMobile }) => isMobile, PHONE_REDESIGN_SKIP);
test.use({ seed: { messages: 3 } });

const REFUSAL = "I'm sorry, but I can't continue with this roleplay.";

test("a refused reply is asked for once more and the answer is kept", async ({ page, mockAI }) => {
  mockAI.replyOnce(REFUSAL, "She laughs and leans closer.");
  await openChat(page, 1);
  await sendMessage(page, "Tell me a secret.");
  await expect(chatMessages(page).getByText("She laughs and leans closer.")).toBeVisible();
  await waitForReplyDone(page);
  await expect(chatMessages(page).getByText(REFUSAL)).toHaveCount(0);
  expect(mockAI.requests).toHaveLength(2);
  expect(mockAI.requests[0].prompt).not.toContain("Out-of-character note");
  expect(mockAI.requests[1].prompt).toContain("Tell me a secret.");
  expect(mockAI.requests[1].prompt).toContain("stay in character");
});

test.describe("with the retry off", () => {
  test.use({ localStorageOverrides: { refusal_retry: "false" } });

  test("a refusal is kept and flagged, with no second ask", async ({ page, mockAI }) => {
    mockAI.replyOnce(REFUSAL, "Never sent.");
    await openChat(page, 1);
    await sendMessage(page, "Tell me a secret.");
    await expect(chatMessages(page).getByText(REFUSAL)).toBeVisible();
    await waitForReplyDone(page);
    expect(mockAI.requests).toHaveLength(1);
  });
});

test("a Continue that still refuses after the retry leaves the message as it was", async ({ page, mockAI }) => {
  mockAI.replyOnce("It was a dark and stormy", REFUSAL, REFUSAL);
  await openChat(page, 1);
  await sendMessage(page, "Tell me a story.");
  await expect(chatMessages(page).getByText("It was a dark and stormy")).toBeVisible();
  await waitForReplyDone(page);

  const reply = messageBubble(page, "It was a dark and stormy");
  await reply.hover();
  await messageAction(page, reply, "Continue", { exact: true });
  await expect(page.getByText("The model stepped out of character instead of continuing.")).toBeVisible();
  expect(mockAI.requests).toHaveLength(3);
  await expect(chatMessages(page).getByText(REFUSAL)).toHaveCount(0);
  await expect(chatMessages(page).getByText("It was a dark and stormy", { exact: true })).toBeVisible();
});
