import { test, expect, openChat, sendMessage, messageBubble, messageAction, waitForReplyDone, PHONE_REDESIGN_SKIP, chatMessages, openRoute } from "./fixtures";

// "This felt off" (#277): a reply flagged from the chat is kept with a note
// and what was sent, ready to export with the helper replies.
test.skip(({ isMobile }) => isMobile, PHONE_REDESIGN_SKIP);
test.use({ seed: { messages: 3 } });

test("a flagged reply is kept with the note and what was sent", async ({ page, mockAI }) => {
  mockAI.replyOnce("As an assistant, I think you should rest.");
  await openChat(page, 1);
  await sendMessage(page, "I'm tired.");
  await expect(chatMessages(page).getByText("As an assistant, I think you should rest.")).toBeVisible();
  await waitForReplyDone(page);

  const reply = messageBubble(page, "As an assistant, I think you should rest.");
  await reply.hover();
  await messageAction(page, reply, "This felt off");
  await page.getByRole("textbox", { name: "What felt off" }).fill("Sounded like an assistant");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText("Saved. Export it from")).toBeVisible();

  const saved = await page.evaluate(async () => {
    const db = await new Promise<IDBDatabase>((resolve, reject) => {
      const req = indexedDB.open("ChatAppDB");
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    const tx = db.transaction("settings", "readonly");
    const all = await new Promise<any[]>((resolve) => {
      const req = tx.objectStore("settings").getAll();
      req.onsuccess = () => resolve(req.result);
    });
    return all.find((r) => r.key === "reply_log")?.value;
  });
  expect(saved).toHaveLength(1);
  expect(saved[0]).toMatchObject({ kind: "flagged", note: "Sounded like an assistant", reply: "As an assistant, I think you should rest." });
  expect(saved[0].instruction).toContain("I'm tired.");

  await openRoute(page, "/settings/spending");
  await expect(page.getByTestId("helper-replies-count")).toContainText("1 flagged in chats");
});
