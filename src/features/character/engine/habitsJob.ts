import { Character } from "../../../types";
import { generateAssistText } from "../../aiSlice";
import { patchCharacter } from "../../characterSlice";
import { zoneOf } from "../characterClock";
import { applyHabitsReply, buildHabitsPrompt, habitsDue } from "../habits";
import { buildScheduleSection } from "../schedule";
import { GetState, PersonalDispatch, personalState } from "./state";

// Writes a character's habits, or this week's news on them. The time is
// recorded even when nothing usable came back, so a failing model isn't
// asked again every hour.
export const writeHabits = async (dispatch: PersonalDispatch, character: Character, now = Date.now()): Promise<void> => {
  let reply = "";
  try {
    reply = await dispatch(generateAssistText({
      instruction: buildHabitsPrompt(character, { routine: buildScheduleSection(character.schedule, now, zoneOf(character)), facts: character.memory || [] }),
      background: true,
      activity: { kind: "habits", text: `${character.name}'s small habits moved on`, characterId: character.id, name: character.name },
    })).unwrap();
  } catch (err) {
    console.warn("Small habits failed (non-fatal):", err);
  }
  await dispatch(patchCharacter(character.id, (fresh) => {
    const habits = applyHabitsReply(fresh.habits, reply, now);
    return { habits: habits.length > 0 ? habits : undefined, habitsWrittenAt: now };
  }));
};

// A check still under way when another starts is left alone (see dayLogJob).
let busy = false;

// Small habits (2026-12-30): once a week, one character per check.
export const habitsCheck = () => async (dispatch: PersonalDispatch, getState: GetState) => {
  if (busy) return;
  const now = Date.now();
  const due = personalState(getState).characters.find((c) => habitsDue(c, now));
  if (!due) return;
  busy = true;
  try {
    await writeHabits(dispatch, due, now);
  } finally {
    busy = false;
  }
};
