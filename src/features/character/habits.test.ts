import { applyHabitsReply, buildHabitsPrompt, buildHabitsSection, dropHabit, habitsDue, habitsLine, HABITS_GAP_MS } from "./habits";

const NOW = new Date(2026, 11, 30, 12).getTime();
const aria = { name: "Aria", description: "", prompt: "A potter.", smallHabits: true };

test("habits are written once, then news follows on from them", () => {
  expect(buildHabitsPrompt(aria, { facts: [] })).toContain("HABIT:");
  const habits = applyHabitsReply(undefined, "- HABIT: Learning to glaze bowls.\nHABIT: Coffee at Molina's.\nSure!", NOW);
  expect(habits.map((h) => h.text)).toEqual(["Learning to glaze bowls.", "Coffee at Molina's."]);
  expect(buildHabitsPrompt({ ...aria, habits }, { facts: [] })).toContain("2. Coffee at Molina's.");
  const later = applyHabitsReply(habits, "NEWS 1: The third bowl didn't crack.\nNEWS 9: nothing\nHABIT: Another one.", NOW + 1);
  expect(later).toHaveLength(2);
  expect(later[0]).toMatchObject({ text: "Learning to glaze bowls.", latest: "The third bowl didn't crack." });
  expect(buildHabitsSection({ ...aria, habits: later }, NOW)).toContain("Latest (today): The third bowl didn't crack.");
  expect(habitsLine({ ...aria, habits: later })).toBe("The third bowl didn't crack.; Coffee at Molina's.");
  expect(habitsLine({ ...aria, smallHabits: undefined, habits: later })).toBeUndefined();
  expect(dropHabit(dropHabit(later, later[0].id), later[1].id)).toBeUndefined();
});

test("due once a week with the switch on", () => {
  expect(habitsDue({ smallHabits: true }, NOW)).toBe(true);
  expect(habitsDue({}, NOW)).toBe(false);
  expect(habitsDue({ smallHabits: true, habitsWrittenAt: NOW - HABITS_GAP_MS + 1 }, NOW)).toBe(false);
});
