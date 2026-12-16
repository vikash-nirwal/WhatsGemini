// The 18+ ComfyUI workflow, chosen by the scene (2026-12-14, the user's ask).
// A model can't be certain, so the 18+ workflow is the exception: it's used
// only when everyone in the picture is an 18+ character AND either you chose
// it, or the prompt writer rated the picture explicit AND the prompt it wrote
// reads that way too. Anything less draws with the normal workflow, so a
// wrong guess gives a tamer picture, never an explicit one you didn't expect.

export type SceneRating = "explicit" | "safe" | "unsure";

// A chat's or a picture's own choice; "auto" leaves it to the scene.
export type PictureWorkflowChoice = "auto" | "normal" | "adult";

// Asked of the prompt writer, after the prompt itself.
export const RATING_RULE =
  "Last, on a line of its own after everything else, rate what the picture will show: [Rating: explicit] only when nudity or sex is plainly in the shot, [Rating: safe] when it plainly isn't, and [Rating: unsure] whenever there is any doubt (suggestive, partly covered, implied, cut off by the framing).";

// The same for a series of shots: each one is rated on its own, so a
// scene that turns explicit halfway gets the 18+ workflow only from there.
export const SHOT_RATING_RULE =
  "After each shot's prompt, on a line of its own, rate what that shot will show: [Rating: explicit] only when nudity or sex is plainly in the shot, [Rating: safe] when it plainly isn't, and [Rating: unsure] whenever there is any doubt (suggestive, partly covered, implied, cut off by the framing).";

const RATING_TAG = /\[Rating:\s*([a-z]+)\s*\]/gi;

// The rating, and the reply without the tag, so the tag never reaches the
// image model. A model that wrote anything but the three words gave none.
export const takeRating = (text: string): { text: string; rating?: SceneRating } => {
  let rating: SceneRating | undefined;
  const stripped = text.replace(RATING_TAG, (_, word: string) => {
    const w = word.toLowerCase();
    if (w === "explicit" || w === "safe" || w === "unsure") rating = w;
    return "";
  });
  return { text: stripped.replace(/[ \t]+\n/g, "\n").trim(), rating };
};

// Words that only an explicit picture's prompt uses. The second check: a
// prompt rated explicit without any of them is treated as not explicit.
const EXPLICIT_WORDS = /\b(nude|naked|nudity|topless|bottomless|nipples?|areolae?|genitals?|genitalia|penis|vagina|vulva|pussy|cock|bare breasts?|breasts out|exposed breasts?|sex|having sex|intercourse|fellatio|blowjob|cunnilingus|masturbat\w*|orgasm\w*|cum|ejaculat\w*|penetrat\w*|rating_explicit|nsfw|fully undressed|completely undressed)\b/i;

export const looksExplicit = (prompt: string): boolean => EXPLICIT_WORDS.test(prompt);

export interface WorkflowDecision {
  adult: boolean;
  // Shown on the picture's chip and in the edit dialog.
  why: string;
}

export const decideWorkflow = ({ choice = "auto", autoOn, hasAdultWorkflow, adults, rating, prompt }: {
  choice?: PictureWorkflowChoice;
  autoOn: boolean;
  hasAdultWorkflow: boolean;
  adults: boolean;
  rating?: SceneRating;
  prompt: string;
}): WorkflowDecision => {
  if (!hasAdultWorkflow) return { adult: false, why: "No 18+ workflow is set in Settings › Images › ComfyUI." };
  // Never overridden, by a chat's choice or yours: the same rule fal.ai's
  // "Off for 18+" uses (allAdults).
  if (!adults) return { adult: false, why: "Not everyone in the picture is an 18+ character." };
  if (choice === "normal") return { adult: false, why: "Set to the normal workflow." };
  if (choice === "adult") return { adult: true, why: "Set to the 18+ workflow." };
  if (!autoOn) return { adult: false, why: "Choosing by the scene is off in Settings." };
  if (rating !== "explicit") return { adult: false, why: rating ? `The prompt writer rated it ${rating}.` : "The prompt writer gave no rating." };
  if (!looksExplicit(prompt)) return { adult: false, why: "The prompt writer rated it explicit, but the prompt doesn't read that way." };
  return { adult: true, why: "The prompt writer rated it explicit, and the prompt agrees." };
};
