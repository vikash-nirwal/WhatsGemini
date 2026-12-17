import { FactChange } from "../../types";
import { MemoryChanges } from "../ai/utils/memoryExtraction";

// Facts that changed (#281). The memory update may reword a fact or drop it
// when the chat says otherwise; usually that's right, but a model can also
// "correct" something that was true. Each such change is kept a while, so
// the user can keep it or put the old fact back.

export const MAX_FACT_CHANGES = 12;

const norm = (s: string) => s.toLowerCase().replace(/[^a-z0-9 ]+/g, " ").replace(/\s+/g, " ").trim();

const newId = () => `fc-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;

// The changes worth asking about: a fact dropped, or reworded into
// something that doesn't just add detail to it ("likes tea" to "likes green
// tea" is a refinement, "likes tea" to "hates tea" isn't).
export const factChangesFrom = (existing: string[], changes: MemoryChanges, now: number): FactChange[] => {
  const forgotten = new Set(changes.forgotten);
  const out: FactChange[] = [];
  for (const i of changes.forgotten) {
    const was = existing[i];
    if (was) out.push({ id: newId(), was, at: now });
  }
  for (const { index, text } of changes.updated) {
    const was = existing[index];
    if (!was || forgotten.has(index)) continue;
    const a = norm(was);
    const b = norm(text);
    if (a === b) continue;
    const kept = a.split(" ").filter((w) => w.length > 2);
    if (kept.length > 0 && kept.every((w) => b.includes(w))) continue;
    out.push({ id: newId(), was, now: text, at: now });
  }
  return out;
};

// Newest last, the list capped.
export const addFactChanges = (list: FactChange[] | undefined, fresh: FactChange[]): FactChange[] | undefined =>
  fresh.length === 0 ? list : [...(list || []), ...fresh].slice(-MAX_FACT_CHANGES);

// Put the old fact back: in place of the new wording if it's still there,
// otherwise added again.
export const putBackFact = (memory: string[], change: FactChange): string[] => {
  const at = change.now ? memory.indexOf(change.now) : -1;
  if (at >= 0) return memory.map((f, i) => (i === at ? change.was : f));
  return memory.includes(change.was) ? memory : [...memory, change.was];
};
