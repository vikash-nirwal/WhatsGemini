// The automatic check (2026-12-19): with "Check each picture" on, a model
// that sees pictures looks at a freshly drawn chat picture beside its prompt
// and says whether it went plainly wrong. A wrong one is drawn once more.
// Only plain mistakes count, so a picture isn't redrawn for taste.

// `withFace` (2026-12-30): their main reference photo comes second, and a face
// that's plainly someone else's counts as a mistake too.
export const pictureCheckPrompt = (prompt: string, withFace = false): string =>
  [
    withFace
      ? "You check a picture drawn for a story against the prompt it was drawn from. The first image is that picture. The second is the reference for how the fictional character in it looks."
      : "You check a picture drawn for a story against the prompt it was drawn from.",
    `The prompt:\n"""\n${prompt.trim()}\n"""`,
    "Look only for plain mistakes: the wrong number of people; a face that should show but is missing, hidden, melted or badly deformed; broken hands, arms or legs (extra or fused fingers, extra limbs); or clothing plainly unlike the prompt (dressed when it says undressed or the other way round, or a different outfit).",
    withFace
      ? "Also fail it when the character's face shows clearly and is plainly a different person from the reference: another face shape, hair colour, skin tone or age. Allow for the angle, expression, light, art style and hairdo, and skip this when the face is turned away, small or hidden."
      : "",
    "Style, lighting, small details and taste don't count.",
    "Reply with one line only: PASS, or FAIL: followed by the mistake in a few words.",
  ].filter(Boolean).join("\n\n");

// Undefined means it passed, or the reply wasn't a verdict (a refusal, say),
// which never costs a redraw.
export const pictureCheckFailure = (reply: string): string | undefined => {
  const match = /^\s*\**\s*FAIL\b\s*\**\s*[:\-–—]?\s*(.*)$/im.exec(reply.trim());
  if (!match) return undefined;
  const reason = match[1].trim().replace(/[.\s]+$/, "");
  return reason ? reason.slice(0, 120) : "it didn't match the prompt";
};

export const PICTURE_REDRAWN_NOTE = "[Note: the picture was drawn again";
export const pictureRedrawnNote = (reason: string): string => `\n\n${PICTURE_REDRAWN_NOTE} because the first one had ${reason}.]`;
