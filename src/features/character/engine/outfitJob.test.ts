import { Character, Chat } from "../../../types";
import type { RootState } from "../../../store/store";
import { loadActivity } from "../../life/activityLog";
import { outfitChangeDue, outfitChoices, pickOutfit } from "../outfitChanges";
import { outfitCheck } from "./outfitJob";

let mockFresh: Partial<Character> = {};
jest.mock("../../characterSlice", () => ({
  patchCharacter: (id: number, change: (c: unknown) => unknown) => ({ type: "character/patch", id, change: change(mockFresh), ...(change(mockFresh) as object) }),
}));
jest.mock("../../chatSlice", () => ({ updateChatOptions: (args: unknown) => ({ type: "chat/patch", args }) }));

const DAY = 24 * 60 * 60 * 1000;
const NOON = new Date(2026, 11, 30, 12).getTime();
const work = { id: "work", name: "Work clothes", description: "charcoal blazer" };
const casual = { id: "casual", name: "Weekend", description: "jeans and a jumper" };
const swim = { id: "swim", name: "Swimsuit", description: "navy one-piece" };
const aria = (fields: Partial<Character> = {}) => ({ id: 1, name: "Aria", prompt: "x", wardrobe: [work, casual, swim], currentOutfitId: "casual", outfitChangedAt: NOON - 4 * DAY, ...fields }) as Character;

const run = async (characters: Character[], chats: Chat[] = []) => {
  const state = {
    world: { worlds: [], currentWorldId: null }, character: { characters }, chat: { chats }, channels: { channels: [] },
    settings: { personas: [], privacy: {} },
  } as unknown as RootState;
  mockFresh = characters[0];
  const actions: any[] = [];
  await outfitCheck(NOON)(((a: any) => { actions.push(a); return a; }) as any, () => state);
  return actions;
};

beforeEach(() => localStorage.clear());
afterEach(() => jest.restoreAllMocks());

describe("choosing", () => {
  test("anything but what they have on, and never an outfit for one occasion", () => {
    expect(outfitChoices(aria()).map((o) => o?.id)).toEqual([undefined, "work"]);
    expect(outfitChoices(aria({ currentOutfitId: "swim" })).map((o) => o?.id)).toEqual([undefined, "work", "casual"]);
    expect(outfitChoices(aria({ wardrobe: [swim], currentOutfitId: undefined }))).toEqual([]);
  });

  test("what goes with what they're doing comes first", () => {
    const schedule = { blocks: [{ start: 9, end: 17, activity: "at work", status: "busy" }] } as Character["schedule"];
    expect(pickOutfit(aria({ schedule }), NOON, {}, () => 0)?.id).toBe("work");
    expect(pickOutfit(aria(), NOON, {}, () => 0)).toBeUndefined();
    expect(pickOutfit(aria(), NOON, {}, () => 0.99)?.id).toBe("work");
  });

  test("due after one to three days, while awake, unless switched off", () => {
    expect(outfitChangeDue(aria(), NOON)).toBe(true);
    expect(outfitChangeDue(aria({ outfitChangedAt: NOON - DAY / 2 }), NOON)).toBe(false);
    expect(outfitChangeDue(aria({ keepsOutfit: true }), NOON)).toBe(false);
    expect(outfitChangeDue(aria(), new Date(2026, 11, 30, 3).getTime())).toBe(false);
    expect(outfitChangeDue(aria({ wardrobe: undefined }), NOON)).toBe(false);
  });
});

describe("the day", () => {
  const coat = { id: "coat", name: "Winter coat", description: "long camel wool coat" };
  const thin = { id: "thin", name: "Sundress", description: "yellow cotton sundress" };
  const rain = { id: "rain", name: "Rainy days", description: "yellow waxed raincoat" };
  const party = { id: "party", name: "Date night", description: "emerald satin dress" };
  const four = aria({ wardrobe: [coat, thin, rain, party], currentOutfitId: undefined });
  const weather = (temperature: number, code = 0) => ({ temperature, code, isDay: true, fetchedAt: NOON });
  const dinner = { id: "p", what: "Dinner at the harbour", date: "2026-12-30", createdAt: 1 };

  test("follows the weather where they live, or the season", () => {
    expect(pickOutfit(four, NOON, { weather: weather(2) }, () => 0)?.id).toBe("coat");
    expect(pickOutfit(four, NOON, { weather: weather(30) }, () => 0)?.id).toBe("thin");
    expect(pickOutfit(four, NOON, { weather: weather(14, 61) }, () => 0)?.id).toBe("rain");
    expect(pickOutfit(four, NOON, { season: "winter" }, () => 0)?.id).toBe("coat");
  });

  test("dresses up for a plan on its day, and changes out of it after", () => {
    const fresh = { ...four, outfitChangedAt: NOON - DAY };
    expect(outfitChangeDue(fresh, NOON, [dinner])).toBe(true);
    expect(pickOutfit(fresh, NOON, { plans: [dinner] })?.id).toBe("party");
    expect(outfitChangeDue(fresh, NOON - DAY, [dinner])).toBe(false);
    // What you picked today stays on.
    expect(outfitChangeDue({ ...fresh, outfitChangedAt: NOON - 3_600_000 }, NOON, [dinner])).toBe(false);
    const dressed = { ...four, currentOutfitId: "party", outfitForDay: "2026-12-30", outfitChangedAt: NOON - 3_600_000 };
    expect(outfitChangeDue(dressed, NOON, [dinner])).toBe(false);
    expect(outfitChangeDue(dressed, NOON + DAY, [dinner])).toBe(true);
  });
});

describe("the check", () => {
  test("changes them, logs it, and updates a chat that tracks its scene", async () => {
    jest.spyOn(Math, "random").mockReturnValue(0.99);
    const chats = [
      { id: 10, characterIds: [1], sceneTracker: true, sceneState: { outfit: "jeans", location: "home" }, content: [{ timestamp: NOON - DAY }] },
      { id: 11, characterIds: [1], sceneState: { outfit: "a red gown" }, content: [] },
    ] as unknown as Chat[];
    const actions = await run([aria()], chats);
    expect(actions[0].change).toEqual({ currentOutfitId: "work", outfitChangedAt: NOON, outfitForDay: undefined });
    expect(actions.slice(1).map((a) => a.args)).toEqual([{ chatId: 10, patch: { sceneState: { outfit: "charcoal blazer", location: "home" } } }]);
    expect(loadActivity()[0]).toMatchObject({ kind: "outfit", text: "Aria changed into Work clothes", characterId: 1 });
  });

  test("the first check only starts the clock", async () => {
    const actions = await run([aria({ outfitChangedAt: undefined })]);
    expect(actions.map((a) => a.change)).toEqual([{ outfitChangedAt: NOON }]);
  });

  test("never in the middle of a conversation", async () => {
    expect(await run([aria()], [{ id: 10, characterIds: [1, 2], content: [{ timestamp: NOON - 60_000 }] }] as unknown as Chat[])).toEqual([]);
  });
});
