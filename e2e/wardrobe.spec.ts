import { editorStep } from "./fixtures";
import type { Page } from "@playwright/test";
import { test, expect, openChat, openRoute, sendMessage, ARIA, openDetails, openContactInfo } from "./fixtures";

// Wardrobe (#50): named outfits; the one being worn goes into pictures after
// the locked look, and the character knows what they have on.

test.use({ seed: { messages: 4 } });

const patchAria = (page: Page, fields: Record<string, unknown>) =>
  page.evaluate(
    async ({ id, fields }) => {
      const db: IDBDatabase = await new Promise((resolve, reject) => {
        const req = indexedDB.open("ChatAppDB");
        req.onsuccess = () => resolve(req.result);
        req.onerror = () => reject(req.error);
      });
      await new Promise<void>((resolve) => {
        const tx = db.transaction("characters", "readwrite");
        const store = tx.objectStore("characters");
        const get = store.get(id);
        get.onsuccess = () => store.put({ ...get.result, ...fields });
        tx.oncomplete = () => resolve();
      });
      db.close();
    },
    { id: ARIA.id, fields }
  );

const readAria = (page: Page) =>
  page.evaluate(async (id) => {
    const db: IDBDatabase = await new Promise((resolve, reject) => {
      const req = indexedDB.open("ChatAppDB");
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    const c: any = await new Promise((resolve) => {
      const get = db.transaction("characters").objectStore("characters").get(id);
      get.onsuccess = () => resolve(get.result);
    });
    db.close();
    return c;
  }, ARIA.id);

const WARDROBE = [
  { id: "work", name: "Work clothes", description: "charcoal blazer, white shirt" },
  { id: "gym", name: "Gym", description: "black running top, grey shorts" },
];

test("outfits are added in the editor, and one is worn", async ({ page }) => {
  await openRoute(page, `/characters/${ARIA.id}/edit`);
  await expect(page.getByRole("textbox", { name: "Character Name" })).toHaveValue("Aria", { timeout: 30_000 });
  await editorStep(page, "Look");
  const section = page.locator("details").filter({ has: page.locator("summary", { hasText: "Wardrobe" }) });
  await openDetails(section);
  await section.getByRole("button", { name: "Add an outfit" }).click();
  await section.getByLabel("Outfit name").fill("Work clothes");
  await section.getByLabel("What it looks like").fill("charcoal blazer, white shirt");
  await section.getByRole("button", { name: "Wear" }).click();
  await expect(section.locator("summary").first()).toContainText("wearing Work clothes");
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText("Character saved")).toBeVisible();
  const aria = await readAria(page);
  expect(aria.wardrobe).toEqual([expect.objectContaining({ name: "Work clothes", description: "charcoal blazer, white shirt" })]);
  expect(aria.currentOutfitId).toBe(aria.wardrobe[0].id);
});

test("the worn outfit reaches the prompt and pictures, and is switched in the Scene panel", async ({ page, mockAI }) => {
  await openChat(page);
  await patchAria(page, { visualTags: "silver hair, violet eyes", wardrobe: WARDROBE, currentOutfitId: "work" });
  await page.reload();
  await expect(page.getByLabel("Message input")).toBeVisible({ timeout: 30_000 });

  mockAI.reply("PROMPT:\nAria at her desk\n\nSUMMARY:\nHere I am at work!");
  await sendMessage(page, "/image you at work");
  // The in-character call knows the outfit; the prompt-writing call gets the locked look with it.
  await expect.poll(() => mockAI.requests.length).toBeGreaterThan(1);
  expect(JSON.stringify(mockAI.requests[0].messages)).toContain("What you're wearing right now: Work clothes (charcoal blazer, white shirt)");
  expect(mockAI.requests[1].prompt).toContain("silver hair, violet eyes; outfit: charcoal blazer, white shirt");

  await openContactInfo(page);
  const outfit = page.getByRole("combobox", { name: "Aria's outfit" });
  await expect(outfit).toHaveText(/Work clothes/);
  await outfit.click();
  await page.getByRole("option", { name: "Gym" }).click();
  await expect.poll(async () => (await readAria(page)).currentOutfitId).toBe("gym");
});

test("they change clothes by themselves after a few days, unless you switch it off", async ({ page, mockAI }) => {
  await page.clock.install();
  await openChat(page);
  // Last changed four days ago; a schedule keeps them awake at any hour.
  const schedule = { blocks: [{ start: 0, end: 24, activity: "at the office, work all day", status: "free" }] };
  const changedAt = await page.evaluate(() => Date.now() - 4 * 24 * 60 * 60 * 1000);
  await patchAria(page, { wardrobe: WARDROBE, outfitChangedAt: changedAt, schedule });
  // The conversation has been quiet since yesterday.
  await page.evaluate(async () => {
    const db: IDBDatabase = await new Promise((resolve) => {
      const req = indexedDB.open("ChatAppDB");
      req.onsuccess = () => resolve(req.result);
    });
    await new Promise<void>((resolve) => {
      const tx = db.transaction("chats", "readwrite");
      const store = tx.objectStore("chats");
      const all = store.getAll();
      all.onsuccess = () => all.result.forEach((c: any) => store.put({ ...c, content: c.content.map((m: any) => ({ ...m, timestamp: Date.now() - 24 * 60 * 60 * 1000 })) }));
      tx.oncomplete = () => resolve();
    });
    db.close();
  });
  await page.reload();
  await expect(page.getByLabel("Message input")).toBeVisible({ timeout: 30_000 });
  await page.clock.fastForward(20_000);
  await expect.poll(async () => (await readAria(page)).currentOutfitId).toBe("work");
  // Picked in the app, so nothing was asked of the model.
  expect(mockAI.requests).toHaveLength(0);

  await openRoute(page, `/characters/${ARIA.id}/edit`);
  await expect(page.getByRole("textbox", { name: "Character Name" })).toHaveValue("Aria", { timeout: 30_000 });
  await editorStep(page, "Look");
  const section = page.locator("details").filter({ has: page.locator("summary", { hasText: "Wardrobe" }) });
  await openDetails(section);
  const own = section.getByRole("switch", { name: "Aria changes clothes on their own" });
  await expect(own).toBeChecked();
  await own.click();
  await expect(own).not.toBeChecked();
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText("Character saved")).toBeVisible();
  const aria = await readAria(page);
  expect(aria.keepsOutfit).toBe(true);
  expect(aria.currentOutfitId).toBe("work");
});

test("an outfit keeps a picture of its own", async ({ page }) => {
  await openRoute(page, `/characters/${ARIA.id}/edit`);
  await expect(page.getByRole("textbox", { name: "Character Name" })).toHaveValue("Aria", { timeout: 30_000 });
  await editorStep(page, "Look");
  const section = page.locator("details").filter({ has: page.locator("summary", { hasText: "Wardrobe" }) });
  await openDetails(section);
  await section.getByRole("button", { name: "Add an outfit" }).click();
  await section.getByLabel("Outfit name").fill("Studio");
  const studio = section.getByRole("group", { name: "Studio" });
  // Nothing to draw until it's described.
  await expect(studio.getByRole("button", { name: "Draw it" })).toBeDisabled();
  await studio.getByLabel("What it looks like").fill("navy linen apron");
  await expect(studio.getByRole("button", { name: "Draw it" })).toBeEnabled();
  const choosing = page.waitForEvent("filechooser");
  await studio.getByRole("button", { name: "Upload a picture" }).click();
  await (await choosing).setFiles({ name: "studio.png", mimeType: "image/png", buffer: Buffer.from("iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8DwHwAFBQIAX8jx0gAAAABJRU5ErkJggg==", "base64") });
  await expect(studio.getByRole("img", { name: "Studio, the reference picture" })).toBeVisible();
  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText("Character saved")).toBeVisible();
  expect((await readAria(page)).wardrobe[0].picture).toBeTruthy();
});

test("AI suggests outfits that suit them, and spells one out in detail", async ({ page, mockAI }) => {
  await openRoute(page, `/characters/${ARIA.id}/edit`);
  await expect(page.getByRole("textbox", { name: "Character Name" })).toHaveValue("Aria", { timeout: 30_000 });
  await editorStep(page, "Look");
  const section = page.locator("details").filter({ has: page.locator("summary", { hasText: "Wardrobe" }) });
  await openDetails(section);

  const rain = "mustard yellow waxed-cotton raincoat to mid-thigh, black rubber ankle boots";
  mockAI.replyOnce(JSON.stringify({ outfits: [{ name: "Rainy days", description: rain }, { name: "Studio", description: "navy linen apron over a cream cotton shirt" }] }));
  await section.getByLabel("What kind of outfits").fill("rainy weather");
  await section.getByRole("button", { name: "Suggest outfits" }).click();
  const first = section.getByRole("group", { name: "Rainy days" });
  await expect(first.getByLabel("What it looks like")).toHaveValue(rain);
  await expect(section.getByRole("group", { name: "Studio" })).toBeVisible();
  expect(mockAI.requests[0].prompt).toContain("What the user wants: rainy weather");

  // Detail is added to what's written, and can be taken back.
  await section.getByRole("button", { name: "Add an outfit" }).click();
  await section.getByLabel("Outfit name").last().fill("Date night");
  const date = section.getByRole("group", { name: "Date night" });
  await date.getByLabel("What it looks like").fill("green dress");
  const full = "emerald green satin midi dress with a square neckline, black suede heels";
  mockAI.replyOnce(`Outfit: ${full}.`);
  await date.getByRole("button", { name: "Add detail with AI" }).click();
  await expect(date.getByLabel("What it looks like")).toHaveValue(full);
  expect(mockAI.requests[1].prompt).toContain("What's written so far: green dress");
  await date.getByRole("button", { name: "Undo" }).click();
  await expect(date.getByLabel("What it looks like")).toHaveValue("green dress");

  // A reply that can't be read says so and leaves the wardrobe alone.
  mockAI.replyOnce("Sorry, I can't do that.");
  await section.getByRole("button", { name: "Suggest outfits" }).click();
  await expect(section.getByRole("alert")).toContainText("Try again");
  await expect(section.getByLabel("Outfit name")).toHaveCount(3);

  await page.getByRole("button", { name: "Save", exact: true }).click();
  await expect(page.getByText("Character saved")).toBeVisible();
  expect((await readAria(page)).wardrobe.map((o: any) => o.description)).toEqual([rain, "navy linen apron over a cream cotton shirt", "green dress"]);
});
