// The most stop sequences every supported provider takes (OpenAI's limit).
export const MAX_STOP_SEQUENCES = 4;

// Ends a reply the moment the model starts a new line as someone else
// ("\nSam:"), so it doesn't spend tokens writing your turn or another
// character's. Only a name and colon at the start of a line matches, so a
// name mentioned mid-sentence never cuts a reply short. You come first,
// since speaking for you is the most common slip.
export const buildStopSequences = (characterName: string | undefined, userName: string | undefined, otherParticipants: string[] = []): string[] => {
  const self = characterName?.trim().toLowerCase();
  const names = [userName?.trim() || "User", ...otherParticipants]
    .map((n) => n.trim())
    .filter((n) => n && n.toLowerCase() !== self);
  return Array.from(new Set(names)).slice(0, MAX_STOP_SEQUENCES).map((n) => `\n${n}:`);
};
