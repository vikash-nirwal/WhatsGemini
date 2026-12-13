import { test, expect, openRoute, openChat, openContactInfo, MockAIRequest } from "./fixtures";

// Changing a character with AI (2026-12-13): say what to change, review each
// changed field before and after (keep, edit or drop it), and only then does
// it reach the character - the editor's form and its Save, or a save straight
// from Contact info with Undo.

const isEditRequest = (req: MockAIRequest) => req.prompt.includes("Change this roleplay character as asked");

// Reads one saved character straight from IndexedDB.
const savedCharacter = (page: import("@playwright/test").Page, id: number) =>
  page.evaluate(async (id) => {
    const db: IDBDatabase = await new Promise((resolve, reject) => {
      const req = indexedDB.open("ChatAppDB");
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    const row: any = await new Promise((resolve, reject) => {
      const req = db.transaction("characters").objectStore("characters").get(id);
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    db.close();
    return row;
  }, id);

const SARCASTIC = {
  description: "A warm, witty companion with a sharp tongue.",
  prompt: "You are Aria: warm, witty, curious and sarcastic.",
  personalityTraits: ["Sarcastic"],
  relationship: "New Friend",
};

test("change a character from the editor: review, keep some, edit one, save", async ({ page, mockAI }) => {
  mockAI.reply((req) => (isEditRequest(req) ? "```json\n" + JSON.stringify(SARCASTIC) + "\n```" : "Mock reply"));
  await openRoute(page, "/characters/1/edit");

  const box = page.getByRole("group", { name: "Change Aria with AI" });
  await box.getByRole("textbox", { name: "What to change about Aria" }).fill("make her more sarcastic");
  await box.getByRole("button", { name: "Change" }).click();

  // The request quotes the instruction and the card as it is; looks stay out.
  await expect(box.getByRole("list", { name: "Changes to Aria" })).toBeVisible();
  const sent = mockAI.requests.filter(isEditRequest);
  expect(sent).toHaveLength(1);
  expect(sent[0].prompt).toContain('"make her more sarcastic"');
  expect(sent[0].prompt).toContain("Who they are and how they talk (prompt): You are Aria: warm, witty and curious.");

  // Only what changed is shown (the relationship came back the same).
  const rows = box.getByRole("listitem");
  await expect(rows).toHaveCount(3);
  await expect(box.getByText("You are Aria: warm, witty and curious.", { exact: true })).toBeVisible();
  await expect(box.getByRole("textbox", { name: "New Relationship to you" })).toHaveCount(0);

  // Nothing is in the form yet.
  const description = page.getByRole("textbox", { name: "Description (Optional)" });
  await expect(description).toHaveValue("A warm, witty companion.");

  // Drop the traits, edit the description, keep the prompt.
  await box.getByRole("checkbox", { name: "Keep the change to Personality traits" }).uncheck();
  await box.getByRole("textbox", { name: "New In a line" }).fill("A warm companion with a dry, sharp tongue.");
  await box.getByRole("button", { name: "Put in the form" }).click();
  await expect(box.getByRole("list", { name: "Changes to Aria" })).toHaveCount(0);
  await expect(description).toHaveValue("A warm companion with a dry, sharp tongue.");

  // Still not saved until the editor's own Save.
  expect((await savedCharacter(page, 1)).description).toBe("A warm, witty companion.");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect.poll(async () => (await savedCharacter(page, 1)).description).toBe("A warm companion with a dry, sharp tongue.");
  const saved = await savedCharacter(page, 1);
  expect(saved.prompt).toBe(SARCASTIC.prompt);
  expect(saved.personalityTraits || []).toEqual([]);
  expect(saved.relationship).toBe("New Friend");
});

test("discarding a review changes nothing", async ({ page, mockAI }) => {
  mockAI.reply((req) => (isEditRequest(req) ? JSON.stringify({ name: "Ariadne" }) : "Mock reply"));
  await openRoute(page, "/characters/1/edit");
  const box = page.getByRole("group", { name: "Change Aria with AI" });
  await box.getByRole("textbox", { name: "What to change about Aria" }).fill("give her a longer name");
  await box.getByRole("button", { name: "Change" }).click();
  await expect(box.getByRole("textbox", { name: "New Name" })).toHaveValue("Ariadne");
  await box.getByRole("button", { name: "Discard" }).click();
  await expect(box.getByRole("list", { name: "Changes to Aria" })).toHaveCount(0);
  await expect(page.getByRole("textbox", { name: "Character Name" })).toHaveValue("Aria");
});

test("change a character from Contact info, saved at once, with undo", async ({ page, mockAI }) => {
  mockAI.reply((req) => (isEditRequest(req) ? JSON.stringify({ prompt: "You are Aria: warm, witty, curious, and terrified of deep water." }) : "Mock reply"));
  await openChat(page);
  await openContactInfo(page);

  await page.getByRole("button", { name: "Change with AI" }).click();
  const box = page.getByRole("group", { name: "Change Aria with AI" });
  await box.getByRole("textbox", { name: "What to change about Aria" }).fill("give her a fear of water");
  await box.getByRole("button", { name: "Change" }).click();
  await expect(box.getByRole("textbox", { name: "New Who they are and how they talk" })).toHaveValue("You are Aria: warm, witty, curious, and terrified of deep water.");
  // Not saved before the review is accepted.
  expect((await savedCharacter(page, 1)).prompt).toBe("You are Aria: warm, witty and curious.");

  await box.getByRole("button", { name: "Save changes" }).click();
  await expect.poll(async () => (await savedCharacter(page, 1)).prompt).toBe("You are Aria: warm, witty, curious, and terrified of deep water.");
  await expect(box).toHaveCount(0);

  await page.getByRole("button", { name: "Undo" }).click();
  await expect.poll(async () => (await savedCharacter(page, 1)).prompt).toBe("You are Aria: warm, witty and curious.");
});
