import { test, expect, openChat, sendMessage, waitForReplyDone, messageBubble } from "./fixtures";

// Hinglish (2026-12-19): your messages in Hinglish bring the rules into the
// request, and a reply in Devanagari is asked for again in Roman letters.
test.use({ seed: { messages: 4 } });

const lastUserText = (messages: { role: string; content: string }[]) =>
  [...messages].reverse().find((m) => m.role === "user")?.content || "";

test("a Hinglish chat gets Hinglish rules, and a Devanagari reply is redone", async ({ page, mockAI }) => {
  mockAI.replyOnce("अरे तुम आ गए! कितना इंतज़ार करवाया", "Arre tum aa gaye! Kitna wait karwaya yaar");
  await openChat(page);
  await sendMessage(page, "kya kar rahi ho yaar? main abhi ghar pe hu");
  await expect(messageBubble(page, "Kitna wait karwaya yaar")).toBeVisible();
  await waitForReplyDone(page);

  expect(lastUserText(mockAI.requests[0].messages)).toContain("reply in Hinglish");
  expect(lastUserText(mockAI.requests[1].messages)).toContain("only Roman (English) letters");
  await expect(page.getByText("कितना")).toHaveCount(0);
});

test("an English chat gets no Hinglish rules", async ({ page, mockAI }) => {
  await openChat(page);
  await sendMessage(page, "What are you up to this evening?");
  await waitForReplyDone(page);
  expect(JSON.stringify(mockAI.requests[0].messages)).not.toContain("reply in Hinglish");
  expect(mockAI.requests).toHaveLength(1);
});
