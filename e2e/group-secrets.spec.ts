import type { Page } from "@playwright/test";
import { test, expect, openChat, headerAction, sendMessage, waitForReplyDone, messageBubble, MockAI, MockAIRequest } from "./fixtures";

// Who knows what in a group (#279): each member's lies are their own, the
// others hear them without the truth, and a member left out may notice.

test.use({ seed: { room: true } });

const systemOf = (messages: { role: string; content: string }[]) => messages.find((m) => m.role === "system")?.content || "";
const speakerOf = (messages: { role: string; content: string }[]) => systemOf(messages).match(/You are roleplaying as (\w+)\./)?.[1];
const lastPromptOf = (requests: MockAIRequest[], name: string) => systemOf([...requests].reverse().find((r) => speakerOf(r.messages) === name)?.messages || []);
const repliesFrom = (requests: MockAIRequest[], name: string) => requests.filter((r) => speakerOf(r.messages) === name).length;

const sendToBoth = async (page: Page, mockAI: MockAI, text: string) => {
  const kai = repliesFrom(mockAI.requests, "Kai");
  await sendMessage(page, text);
  await expect.poll(() => repliesFrom(mockAI.requests, "Kai"), { timeout: 20_000 }).toBe(kai + 1);
  await waitForReplyDone(page);
};

test("a member's lie is theirs, and the one left out notices", async ({ page, mockAI }) => {
  let kaiRound = 0;
  mockAI.reply((req) => {
    const speaker = speakerOf(req.messages);
    if (speaker === "Kai") {
      kaiRound += 1;
      return kaiRound === 1 ? "I fixed that engine myself.\n[Lie: a mechanic fixed it]" : "Sure.";
    }
    return `${speaker || "Someone"} nods.`;
  });
  await openChat(page, 2);
  await headerAction(page, "Scene & story");
  await page.getByRole("tab", { name: "Options", exact: true }).click();
  await page.getByRole("switch", { name: "They can lie" }).click();
  await page.getByRole("switch", { name: "They notice who you talk to" }).click();
  await page.getByRole("tab", { name: "Group", exact: true }).click();
  await page.getByRole("button", { name: "Everyone", exact: true }).click();
  await page.getByRole("button", { name: "Close scene panel" }).click();

  await sendToBoth(page, mockAI, "Kai, who fixed your engine?");
  await expect(messageBubble(page, "I fixed that engine myself.")).not.toContainText("[Lie");
  // Kai keeps his own lie with the truth; Aria isn't told the truth.
  await sendToBoth(page, mockAI, "Kai, really?");
  expect(lastPromptOf(mockAI.requests, "Kai")).toContain("the truth: a mechanic fixed it");
  expect(lastPromptOf(mockAI.requests, "Aria")).not.toContain("a mechanic fixed it");
  expect(lastPromptOf(mockAI.requests, "Aria")).toContain("hear every lie too");

  // Four messages to Kai and none to Aria: Aria may notice.
  await sendToBoth(page, mockAI, "Kai, tell me more.");
  await sendToBoth(page, mockAI, "Kai, and then?");
  expect(lastPromptOf(mockAI.requests, "Aria")).toContain("talking mostly to Kai");
  expect(lastPromptOf(mockAI.requests, "Kai")).not.toContain("talking mostly to");
});
