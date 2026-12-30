import { Character, OwnPlan } from "../../types";
import { daysUntilPlan, todayLabel } from "../chat/sharedPlans";

// Follow-through (2026-12-30): when a character says something of their own
// is coming up ("my interview is on Friday"), it's noted with its date, and
// once the day has passed they say how it went without being asked. Plans
// you two make together are sharedPlans.ts; these are theirs alone.

const MAX_KEPT = 6;
const TELL_WITHIN_DAYS = 5; // after that it's old news
const FURTHEST_DAYS = 60;

// Only a reply that speaks of themselves and of a day ahead is worth a call.
const SOON = /\b(tomorrow|tonight|this (?:weekend|evening|afternoon|week)|next (?:week|month)|in (?:a few|two|three|\d+) days|(?:mon|tues|wednes|thurs|fri|satur|sun)day)\b/i;
const MINE = /\b(i|i'm|i’m|i've|i’ve|i'll|i’ll|my)\b/i;
export const mentionsOwnPlan = (text: string): boolean => SOON.test(text) && MINE.test(text);

const isoDay = (t: number) => {
  const d = new Date(t);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, "0")}-${String(d.getDate()).padStart(2, "0")}`;
};

export const buildOwnPlansPrompt = (name: string, userName: string, transcript: string, known: OwnPlan[], now: number): string =>
  `Today is ${todayLabel(now)} (${isoDay(now)}).

The latest exchange between ${userName} and ${name}:
${transcript}

Did ${name} say that something of their own is coming up on a certain day: an interview, a visit, a deadline, an exam, a trip? Not something they'll do together with ${userName}, and not an everyday routine.
${known.length > 0 ? `Already noted: ${known.map((p) => `${p.what} (${p.date})`).join("; ")}. Leave these out.\n` : ""}
Reply with only JSON, no code fence: {"plans": [{"what": "a few words, e.g. \\"job interview at the gallery\\"", "date": "YYYY-MM-DD, worked out from today's date"}]}. Use {"plans": []} when there's nothing, or no day can be worked out.`;

export const parseOwnPlans = (reply: string, now: number): Pick<OwnPlan, "what" | "date">[] => {
  const start = reply.indexOf("{");
  const end = reply.lastIndexOf("}");
  if (start < 0 || end <= start) return [];
  try {
    const data = JSON.parse(reply.slice(start, end + 1));
    return (Array.isArray(data?.plans) ? data.plans : [])
      .map((p: any) => ({ what: typeof p?.what === "string" ? p.what.trim() : "", date: typeof p?.date === "string" ? p.date.trim() : "" }))
      .filter((p: { what: string; date: string }) => {
        const days = daysUntilPlan(p, now);
        return p.what && p.what.length <= 120 && days !== undefined && days >= 0 && days <= FURTHEST_DAYS;
      })
      .slice(0, 2);
  } catch {
    return [];
  }
};

// The longer words of a plan, to tell when it's being talked about.
const keyWords = (what: string) => (what.toLowerCase().match(/[\p{L}]{4,}/gu) || []).filter((w) => !["with", "their", "from", "about"].includes(w));

export const addOwnPlans = (plans: OwnPlan[] | undefined, found: Pick<OwnPlan, "what" | "date">[], now: number): OwnPlan[] => {
  // Told or stale ones have done their work.
  const kept = (plans || []).filter((p) => !p.toldAt && (daysUntilPlan(p, now) ?? 0) >= -TELL_WITHIN_DAYS);
  const fresh = found.filter((f) => !(plans || []).some((p) => p.what.toLowerCase() === f.what.toLowerCase() || (p.date === f.date && keyWords(p.what).some((w) => keyWords(f.what).includes(w)))));
  return [...kept, ...fresh.map((f, i) => ({ ...f, id: `own-${now.toString(36)}-${i}`, saidAt: now }))].slice(-MAX_KEPT);
};

export const toTell = (plans: OwnPlan[] | undefined, now: number): OwnPlan[] =>
  (plans || []).filter((p) => {
    const days = daysUntilPlan(p, now);
    return !p.toldAt && days !== undefined && days < 0 && days >= -TELL_WITHIN_DAYS;
  });

// The ones this text talks about, so they're told once.
export const markTold = (plans: OwnPlan[] | undefined, text: string, now: number): OwnPlan[] | undefined => {
  const lower = text.toLowerCase();
  const told = new Set(toTell(plans, now).filter((p) => keyWords(p.what).some((w) => lower.includes(w))).map((p) => p.id));
  return told.size > 0 ? plans!.map((p) => (told.has(p.id) ? { ...p, toldAt: now } : p)) : undefined;
};

const when = (days: number) => (days === 0 ? "today" : days === 1 ? "tomorrow" : days === -1 ? "yesterday" : days < 0 ? `${-days} days ago` : `in ${days} days`);

type Planner = Pick<Character, "name" | "followsUp" | "ownPlans">;

export const buildOwnPlansNote = (c: Planner, userName: string, now: number): string | undefined => {
  if (!c.followsUp) return undefined;
  const over = toTell(c.ownPlans, now);
  const ahead = (c.ownPlans || []).filter((p) => (daysUntilPlan(p, now) ?? -1) >= 0);
  if (over.length === 0 && ahead.length === 0) return undefined;
  const list = (plans: OwnPlan[]) => plans.map((p) => `${p.what} (${when(daysUntilPlan(p, now)!)})`).join("; ");
  return [
    ahead.length > 0 && `Coming up for ${c.name}, as they told ${userName}: ${list(ahead)}. It hasn't happened yet.`,
    over.length > 0 && `${c.name} told ${userName} about this, and it has happened since: ${list(over)}. Say how it went, unasked, as soon as it fits: decide it now, in keeping with who they are and not always well, and stick to it.`,
  ].filter(Boolean).join("\n");
};

// For a first text (#93): what they'd be bursting to tell.
export const ownPlanNews = (c: Planner, now: number): string | undefined => {
  const over = c.followsUp ? toTell(c.ownPlans, now)[0] : undefined;
  return over && `${over.what} (${when(daysUntilPlan(over, now)!)})`;
};

