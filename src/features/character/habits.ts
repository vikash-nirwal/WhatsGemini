import { lifeScaled } from "../life/lifeDial";
import { Character, Habit } from "../../types";

// Small habits (2026-12-30): two or three things a character keeps coming
// back to - a hobby, a favourite place, a little routine - written once by
// the helper model, then moved on a step every week ("the third bowl finally
// didn't crack"). Preoccupations (#110) come and go; these stay, so weeks
// later there's still the same café and the same half-finished project.

export const HABITS_GAP_MS = 7 * 24 * 60 * 60 * 1000;
export const MAX_HABITS = 4;
const START_WITH = 3;
const DAY_MS = 24 * 60 * 60 * 1000;

export const habitsDue = (c: Pick<Character, "smallHabits" | "habitsWrittenAt">, now: number): boolean =>
  Boolean(c.smallHabits) && (!c.habitsWrittenAt || now - c.habitsWrittenAt >= lifeScaled(HABITS_GAP_MS));

export const buildHabitsPrompt = (c: Pick<Character, "name" | "description" | "prompt" | "habits">, ctx: { routine?: string; facts: string[] }): string => {
  const habits = c.habits || [];
  const about = `About ${c.name}: ${[c.description, c.prompt].filter(Boolean).join(" ").slice(0, 700)}
${ctx.routine ? `${ctx.routine}\n` : ""}${ctx.facts.length > 0 ? `Lately:\n- ${ctx.facts.slice(-6).join("\n- ")}\n` : ""}`;
  if (habits.length === 0) {
    return `What small things does ${c.name} keep coming back to in their own life?

${about}
Write exactly ${START_WITH} lines, nothing else, each starting with HABIT:
- a hobby or project that can get further over the weeks
- a place they like to go, with its name
- a small routine or quirk
HABIT: <one short, specific sentence in the third person, in keeping with their life and world>`;
  }
  return `A week has passed in ${c.name}'s life. What's new with the small things they keep coming back to?

${about}
Their habits:
${habits.map((h, i) => `${i + 1}. ${h.text}${h.latest ? ` (last: ${h.latest})` : ""}`).join("\n")}

Write one or two lines, nothing else, for the ones where something small has happened since. Follow on from the last news; most weeks it's a small step, sometimes a setback:
NEWS <number>: <one short sentence in the third person>`;
};

export const applyHabitsReply = (habits: Habit[] | undefined, reply: string, now: number): Habit[] => {
  const next = [...(habits || [])];
  const adding = next.length === 0;
  for (const raw of reply.split("\n")) {
    const line = raw.replace(/^[\s*\-•]+/, "").trim();
    const habit = line.match(/^HABIT\s*\d*\s*:\s*(.+)$/i);
    const news = line.match(/^NEWS\s*(\d+)\s*:\s*(.+)$/i);
    const text = (habit?.[1] || news?.[2] || "").trim().replace(/^["“]|["”]$/g, "").slice(0, 200);
    if (text.length < 4) continue;
    if (habit && adding && next.length < MAX_HABITS) next.push({ id: `hb-${now.toString(36)}-${next.length}`, text });
    const index = news ? Number(news[1]) - 1 : -1;
    if (news && next[index]) next[index] = { ...next[index], latest: text, latestAt: now };
  }
  return next;
};

export const dropHabit = (habits: Habit[] | undefined, id: string): Habit[] | undefined => {
  const next = (habits || []).filter((h) => h.id !== id);
  return next.length > 0 ? next : undefined;
};

const ago = (at: number, now: number) => {
  const days = Math.max(0, Math.round((now - at) / DAY_MS));
  return days === 0 ? "today" : days === 1 ? "yesterday" : `${days} days ago`;
};

type HabitOwner = Pick<Character, "name" | "smallHabits" | "habits">;

export const buildHabitsSection = (c: HabitOwner, now: number): string | undefined =>
  c.smallHabits && c.habits?.length
    ? [
        `Small things ${c.name} keeps coming back to. Let one slip in now and then when it fits, the same details each time; never list them:`,
        ...c.habits.map((h) => `- ${h.text}${h.latest ? ` Latest (${ago(h.latestAt || now, now)}): ${h.latest}` : ""}`),
      ].join("\n")
    : undefined;

// The one-liner statuses and first texts get: only what's new.
export const habitsLine = (c: HabitOwner): string | undefined => {
  const fresh = c.smallHabits ? (c.habits || []).map((h) => h.latest || h.text) : [];
  return fresh.length > 0 ? fresh.join("; ") : undefined;
};
