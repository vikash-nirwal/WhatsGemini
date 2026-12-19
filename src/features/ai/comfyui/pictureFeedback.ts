// "Bad picture" (2026-12-19): you say what went wrong with a picture, and
// the reasons add up per ComfyUI workflow. The prompt writer then gets a
// line of advice for each thing that keeps going wrong with that workflow,
// the way a model's notes reach it. Plain counting, no extra AI call. Kept
// in localStorage beside the other ComfyUI settings.

export const LS_PICTURE_FEEDBACK = "comfyui_picture_feedback";

export type BadReason = "face" | "hands" | "outfit" | "people" | "place" | "framing" | "too-explicit" | "not-explicit";

export const BAD_REASONS: { id: BadReason; label: string; advice: string; issue: string }[] = [
  { id: "face", label: "Wrong or broken face", issue: "a wrong or broken face", advice: "Keep the face large, lit and turned to the camera, not covered or turned far away." },
  { id: "hands", label: "Bad hands or limbs", issue: "bad hands or limbs", advice: "Keep hands simple: resting, holding one thing or out of the frame." },
  { id: "outfit", label: "Ignored the outfit", issue: "the outfit ignored", advice: "Put the clothing early in the prompt and name each piece plainly: colour, garment and fit." },
  { id: "people", label: "Extra or missing people", issue: "extra or missing people", advice: "Say exactly how many people are in the picture and that nobody else is in it." },
  { id: "place", label: "Wrong place", issue: "the wrong place", advice: "Describe the place early and concretely: the room, its light, two or three things in it." },
  { id: "framing", label: "Bad framing or crop", issue: "bad framing", advice: "Name the shot plainly (close-up, waist up, full body) and keep the head inside the frame." },
  { id: "too-explicit", label: "Too explicit", issue: "more shown than the scene had", advice: "Show only what the scene says; when it isn't explicit, keep the person dressed." },
  { id: "not-explicit", label: "Not explicit enough", issue: "less shown than the scene had", advice: "When the scene is explicit, say plainly what shows instead of hinting at it." },
];

interface WorkflowFeedback {
  counts: Partial<Record<BadReason, number>>;
  // Your own words, newest last; only the last few are kept.
  notes?: string[];
}

type FeedbackStore = Record<string, WorkflowFeedback>;

const MAX_NOTES = 3;

export const loadFeedback = (): FeedbackStore => {
  try {
    const raw = localStorage.getItem(LS_PICTURE_FEEDBACK);
    const parsed = raw ? JSON.parse(raw) : {};
    return parsed && typeof parsed === "object" ? parsed : {};
  } catch {
    return {};
  }
};

const save = (store: FeedbackStore) => localStorage.setItem(LS_PICTURE_FEEDBACK, JSON.stringify(store));

export const recordBadPicture = (workflowId: string, reasons: BadReason[], note?: string): void => {
  const store = loadFeedback();
  const entry: WorkflowFeedback = store[workflowId] || { counts: {} };
  for (const r of reasons) entry.counts[r] = (entry.counts[r] || 0) + 1;
  const words = note?.trim();
  if (words) entry.notes = [...(entry.notes || []), words.slice(0, 200)].slice(-MAX_NOTES);
  store[workflowId] = entry;
  save(store);
};

export const clearFeedback = (workflowId: string): void => {
  const store = loadFeedback();
  delete store[workflowId];
  save(store);
};

// Each reason with how often it came up, most often first.
export const feedbackCounts = (workflowId: string, store = loadFeedback()): { id: BadReason; label: string; count: number }[] => {
  const counts = store[workflowId]?.counts || {};
  return BAD_REASONS.filter((r) => (counts[r.id] || 0) > 0)
    .map((r) => ({ id: r.id, label: r.label, count: counts[r.id] || 0 }))
    .sort((a, b) => b.count - a.count);
};

// What the prompt writer is told: one line per thing that went wrong, most
// often first, then your own words.
export const feedbackGuide = (workflowId: string, store = loadFeedback()): string => {
  const entry = store[workflowId];
  if (!entry) return "";
  const lines = feedbackCounts(workflowId, store).map(({ id, count }) => {
    const r = BAD_REASONS.find((b) => b.id === id)!;
    return `${count > 1 ? `${count} pictures` : "A picture"} came out with ${r.issue}: ${r.advice}`;
  });
  const notes = (entry.notes || []).map((n) => `"${n}"`);
  if (!lines.length && !notes.length) return "";
  return [
    "The user marked earlier pictures from this workflow as bad.",
    ...lines,
    notes.length ? `In their words: ${notes.join("; ")}.` : "",
  ].filter(Boolean).join(" ");
};
