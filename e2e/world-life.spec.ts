import type { Page } from "@playwright/test";
import { test, expect, reloadWorlds, openRoute, chatMessages, ARIA, KAI } from "./fixtures";

// Arrivals and life events (#164): with time, things happen in the lives
// of a world's people, and now and then someone new turns up for you to
// welcome or let pass.

// The feature is off until switched on; these tests switch it on.
const switchOn = (page: import("@playwright/test").Page) => page.addInitScript((prefs) => localStorage.setItem("world_prefs", JSON.stringify(prefs)), { "1": { events: true, arrivals: true, reputation: true } });

test.use({ seed: { messages: 2, room: true } });

const NOW = new Date(2026, 9, 21, 10, 0, 0).getTime();
const DAY = 24 * 60 * 60 * 1000;

const patch = (page: Page, store: string, id: number, change: Record<string, unknown>) =>
  page.evaluate(async ({ store, id, change }) => {
    const db: IDBDatabase = await new Promise((resolve, reject) => {
      const req = indexedDB.open("ChatAppDB");
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    await new Promise<void>((resolve) => {
      const os = db.transaction(store, "readwrite").objectStore(store);
      const get = os.get(id);
      get.onsuccess = () => {
        os.put({ ...get.result, ...change });
        os.transaction.oncomplete = () => resolve();
      };
    });
    db.close();
  }, { store, id, change });

// A world with Aria and Kai in it, where you are. `world` patches the world.
// Rolls come up low, so whatever is due happens.
const harbourTown = async (page: Page, world: Record<string, unknown>) => {
  await switchOn(page);
  await page.addInitScript(() => {
    let n = 0;
    Math.random = () => 0.01 + ((n++ * 0.0137) % 0.2);
  });
  await page.clock.install({ time: NOW });
  await openRoute(page, "/worlds/new");
  await page.locator("#world-name").fill("Harbour Town");
  await page.locator("#world-premise").fill("A rainy port where everyone knows everyone.");
  await page.getByRole("button", { name: "Create World" }).click();
  await page.getByRole("button", { name: "Switch to Harbour Town" }).click();
  await patch(page, "characters", ARIA.id, { worldId: 1 });
  await patch(page, "characters", KAI.id, { worldId: 1 });
  // A storm is on, so the world doesn't start an event of its own.
  await patch(page, "worlds", 1, { events: [{ id: "e1", title: "Storm", text: "Wind.", at: NOW, endsAt: NOW + 3 * DAY }], ...world });
  await reloadWorlds(page, "Harbour Town");
};

test("someone new turns up, and you welcome them", async ({ page, mockAI }) => {
  mockAI.reply((req) =>
    req.prompt.includes("Suggest 1 new people")
      ? '[{"name": "Mira Vale", "idea": "Kai\'s cousin, a ferry pilot back from the islands", "tieWith": "Kai", "tie": "cousin"}]'
      : req.prompt.includes("Create an original roleplay AI character")
        ? '{"name": "Mira Vale", "description": "A ferry pilot.", "prompt": "You are Mira Vale, a ferry pilot.", "first_mes": "Back on dry land."}'
        : "Mock reply"
  );
  await harbourTown(page, { lastLifeAt: NOW });
  await page.clock.fastForward(65_000);
  await expect(page.getByText("Someone new in Harbour Town")).toBeVisible({ timeout: 15_000 });

  await openRoute(page, "/worlds");
  const card = page.getByRole("region", { name: "Someone new" });
  await expect(card).toContainText("Mira Vale · Kai's cousin");
  await card.getByRole("button", { name: "Welcome Mira Vale" }).click();
  await expect(page.getByText("Mira Vale lives in Harbour Town now")).toBeVisible();
  await expect(page.getByRole("region", { name: "Someone new" })).toHaveCount(0);
  const draft = mockAI.requests.find((r) => r.prompt.includes("Mira Vale: Kai's cousin"))!.prompt;
  expect(draft).toContain("They are Kai's cousin");
  await openRoute(page, "/worlds/1/timeline");
  await expect(page.getByRole("list", { name: "World timeline" })).toContainText("Mira Vale arrived");
});

test("something happens in someone's life, and it's on the timeline", async ({ page, mockAI }) => {
  mockAI.reply((req) => (req.prompt.includes("Something just happened in") ? "Aria got the lighthouse keeper's job." : "Mock reply"));
  await harbourTown(page, { lastNewcomerAt: NOW });
  await page.clock.fastForward(65_000);
  await openRoute(page, "/worlds/1/timeline");
  await expect(page.getByRole("list", { name: "World timeline" })).toContainText("Aria got the lighthouse keeper's job.", { timeout: 15_000 });
});

// Your reputation (#166): word gets around, and strangers go by it.
test("word about you gets around, and chats there hear it", async ({ page, mockAI }) => {
  mockAI.reply((req) => (req.prompt.includes("reputation in Harbour Town") ? "The newcomer who asks too many questions, though Aria swears you're kind." : "Mock reply"));
  await harbourTown(page, { lastLifeAt: NOW, lastNewcomerAt: NOW });
  await page.clock.fastForward(65_000);
  await openRoute(page, "/worlds");
  await expect(page.getByRole("region", { name: "Your reputation" })).toContainText("The newcomer who asks too many questions", { timeout: 15_000 });
});

// #173, #174: one check gives each feature its turn, and moving the
// storyline on isn't undone by the event check that follows it.
test("one check moves the storyline, starts an event and moves a life on, all kept", async ({ page, mockAI }) => {
  mockAI.reply((req) =>
    req.prompt.includes("Invent one event") ? "TITLE: Fog Week\nWHAT: Fog has rolled in off the sea.\nDAYS: 3"
      : req.prompt.includes("Something just happened in") ? "Kai finally fixed the ferry engine."
      : "Mock reply"
  );
  await harbourTown(page, {
    events: [],
    lastEventCheckAt: 0,
    lastNewcomerAt: NOW,
    arc: { title: "The Bell", beats: ["A bell rings.", "A rope is cut.", "It ends."], step: 0, startedAt: 0, stepAt: 0 },
  });
  await page.clock.fastForward(65_000);
  await openRoute(page, "/worlds/1/timeline");
  const timeline = page.getByRole("list", { name: "World timeline" });
  await expect(timeline).toContainText("A rope is cut.", { timeout: 15_000 });
  await expect(timeline).toContainText("Fog Week: Fog has rolled in off the sea.");
  await expect(timeline).toContainText("Kai finally fixed the ferry engine.");
  await openRoute(page, "/worlds");
  await expect(page.getByRole("region", { name: "Storyline" })).toContainText("Chapter 2 of 3");
  await expect(page.getByRole("region", { name: "World events" })).toContainText("Fog Week");
});

// #178: something happens in someone's life, and they text you about it.
test("someone texts you their news", async ({ page, mockAI }) => {
  mockAI.reply((req) =>
    req.prompt.includes("Something just happened in Aria") ? "Aria got the lighthouse keeper's job."
      : req.prompt.includes("Something just happened in your life") ? "guess who's the new lighthouse keeper 🙈"
      : "Mock reply"
  );
  await harbourTown(page, { lastNewcomerAt: NOW });
  // A first text 5 hours ago: too recent for the usual one (6 h), not for news (3 h).
  await patch(page, "characters", ARIA.id, { textsFirst: true, lifeEvents: [], firstTexts: [NOW - 5 * 3_600_000] });
  await patch(page, "characters", KAI.id, { lifeEvents: [{ text: "x", at: NOW }] });
  await reloadWorlds(page, "Harbour Town");
  await page.clock.fastForward(65_000);
  // Written in the background; wait for it before opening the chat.
  const lastInChat1 = () => page.evaluate(async () => {
    const db: IDBDatabase = await new Promise((resolve, reject) => {
      const req = indexedDB.open("ChatAppDB");
      req.onsuccess = () => resolve(req.result);
      req.onerror = () => reject(req.error);
    });
    const chat: any = await new Promise((resolve) => {
      const get = db.transaction("chats").objectStore("chats").get(1);
      get.onsuccess = () => resolve(get.result);
    });
    db.close();
    return chat.content[chat.content.length - 1]?.txt;
  });
  await expect.poll(lastInChat1, { timeout: 15_000 }).toBe("guess who's the new lighthouse keeper 🙈");
  await openRoute(page, "/chat/1");
  await expect(chatMessages(page).getByText("guess who's the new lighthouse keeper 🙈")).toHaveCount(1);
});
