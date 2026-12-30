import { addOwnPlans, buildOwnPlansNote, buildOwnPlansPrompt, markTold, mentionsOwnPlan, ownPlanNews, parseOwnPlans } from "./ownPlans";

const DAY = 24 * 60 * 60 * 1000;
const NOW = new Date(2026, 11, 30, 12).getTime(); // a Wednesday
const found = [{ what: "job interview at the gallery", date: "2027-01-01" }];

test("only a reply about themselves and a day ahead is worth asking about", () => {
  expect(mentionsOwnPlan("My interview is on Friday, wish me luck")).toBe(true);
  expect(mentionsOwnPlan("Friday is the best day")).toBe(false);
  expect(mentionsOwnPlan("I love this song")).toBe(false);
  expect(buildOwnPlansPrompt("Aria", "Sam", "Aria: hi", [], NOW)).toContain("2026-12-30");
});

test("reads plans with a day that's still ahead", () => {
  const reply = JSON.stringify({ plans: [...found, { what: "old", date: "2026-12-01" }, { what: "someday", date: "" }] });
  expect(parseOwnPlans("```json\n" + reply + "\n```", NOW)).toEqual(found);
  expect(parseOwnPlans("nothing", NOW)).toEqual([]);
});

test("looks forward to it, tells how it went after the day, and only once", () => {
  const ownPlans = addOwnPlans(undefined, found, NOW);
  const aria = { name: "Aria", followsUp: true, ownPlans };
  expect(addOwnPlans(ownPlans, [{ what: "gallery interview", date: "2027-01-01" }], NOW)).toHaveLength(1);
  expect(buildOwnPlansNote(aria, "Sam", NOW)).toContain("job interview at the gallery (in 2 days). It hasn't happened yet.");
  expect(ownPlanNews(aria, NOW)).toBeUndefined();
  expect(markTold(ownPlans, "The interview? Not yet.", NOW)).toBeUndefined();

  const after = NOW + 3 * DAY;
  expect(buildOwnPlansNote(aria, "Sam", after)).toContain("(yesterday). Say how it went");
  expect(ownPlanNews(aria, after)).toBe("job interview at the gallery (yesterday)");
  expect(markTold(ownPlans, "Lovely weather", after)).toBeUndefined();
  const told = markTold(ownPlans, "So the interview went badly.", after);
  expect(told?.[0].toldAt).toBe(after);
  expect(buildOwnPlansNote({ ...aria, ownPlans: told }, "Sam", after)).toBeUndefined();
  expect(buildOwnPlansNote(aria, "Sam", NOW + 20 * DAY)).toBeUndefined();
  expect(buildOwnPlansNote({ ...aria, followsUp: undefined }, "Sam", after)).toBeUndefined();
});
