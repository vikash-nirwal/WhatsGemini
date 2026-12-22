// "Change with words" with the picture's own prompt (2026-12-22, the user's
// ask). The edit workflow used to get only your words, so it had to guess
// the rest. Now the picture prompt model first rewrites the prompt the
// picture was drawn from with your change, and the edit workflow gets your
// words as the instruction and the rewritten prompt as the picture to end
// up with.

export const changePromptRequest = (original: string, words: string): string =>
  [
    "You rewrite the prompt of a picture that is being edited.",
    `The prompt the picture was drawn from:\n"""\n${original.trim()}\n"""`,
    `The change asked for: ${words.trim()}`,
    "Write the prompt again with that change made, and only that change: keep every person, look, outfit, pose, place, light and framing it doesn't touch exactly as they are, and drop or replace whatever the change contradicts. Write it as plain sentences, in English, under 120 words, with no names (call people what the prompt calls them).",
    "Reply in exactly this format:\nPROMPT:\n<the rewritten prompt>",
  ].join("\n\n");

// The rewritten prompt from the reply, or nothing when the reply isn't one.
export const parseChangedPrompt = (reply: string): string | undefined => {
  const text = reply.replace(/^```\w*\s*|\s*```$/g, "").trim();
  const marked = text.match(/PROMPT:\s*([\s\S]+)/i);
  const prompt = (marked ? marked[1] : text).replace(/^["“]+|["”]+$/g, "").trim();
  return prompt.length >= 10 ? prompt : undefined;
};

// What goes in the edit workflow's {prompt}: the change, then the picture
// it should end up as when the rewrite worked.
export const editInstruction = (words: string, changedPrompt?: string): string => {
  const change = words.trim().replace(/[.\s]+$/, "");
  return changedPrompt ? `${change}. The picture after the change: ${changedPrompt.trim().replace(/[.\s]+$/, "")}` : change;
};
