import { addFactChanges, factChangesFrom, putBackFact, MAX_FACT_CHANGES } from "./factChanges";
import { NO_MEMORY_CHANGES } from "../ai/utils/memoryExtraction";

const existing = ["You like tea", "You live in Leeds", "You have a cat"];

test("a dropped fact and a reworded one that says otherwise are kept to review", () => {
  const changes = { ...NO_MEMORY_CHANGES, updated: [{ index: 0, text: "You like green tea" }, { index: 1, text: "You moved to York" }], forgotten: [2] };
  expect(factChangesFrom(existing, changes, 5).map(({ was, now }) => [was, now])).toEqual([
    ["You have a cat", undefined],
    ["You live in Leeds", "You moved to York"],
  ]);
});

test("putting a fact back replaces the new wording, or adds it again", () => {
  expect(putBackFact(["You moved to York"], { id: "a", was: "You live in Leeds", now: "You moved to York", at: 0 })).toEqual(["You live in Leeds"]);
  expect(putBackFact(["You like tea"], { id: "b", was: "You have a cat", at: 0 })).toEqual(["You like tea", "You have a cat"]);
});

test("the list stays short", () => {
  const many = Array.from({ length: MAX_FACT_CHANGES + 3 }, (_, i) => ({ id: String(i), was: `f${i}`, at: i }));
  expect(addFactChanges(undefined, many)).toHaveLength(MAX_FACT_CHANGES);
  expect(addFactChanges(undefined, [])).toBeUndefined();
});
