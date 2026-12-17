// A start screen for stories (#286): instead of pasting a story, pick a
// genre and a tone (and an idea, if you have one) and the AI writes a short
// original story. It goes into the story box, where the usual "Read the
// story" finds its people and beats, so the rest of the page works as for
// a pasted one.

export const STORY_GENRES = ["Romance", "Fantasy", "Mystery", "Thriller", "Sci-fi", "Horror", "Slice of life", "Adventure", "Drama", "Comedy"];
export const STORY_TONES = ["Warm", "Playful", "Dark", "Tense", "Bittersweet", "Steamy", "Epic"];

export interface StoryIdea {
  genre: string;
  tone: string;
  idea?: string;
  adult?: boolean;
}

export const buildStoryIdeaPrompt = ({ genre, tone, idea, adult }: StoryIdea): string =>
  [
    `Write an original short story to be played as interactive fiction: ${genre.toLowerCase()}, with a ${tone.toLowerCase()} tone.`,
    idea?.trim() ? `Build it on this idea: ${idea.trim()}` : "Invent a fresh premise; avoid the most obvious one for the genre.",
    "Give it two to four named characters with clear wants, a setting, and six to ten events that build to an ending, told as prose in about 600 to 900 words.",
    "Leave room for a reader to step into the main character's shoes: show what they face, not every choice they make.",
    adult
      ? "It's for adults only: every character is 18 or older, and intimate scenes may be part of the story where they fit."
      : "Keep it suitable for a general audience.",
    "Answer with the title on the first line as `TITLE: <title>`, then a blank line, then the story. Nothing else.",
  ].join("\n");

export const parseStoryIdeaReply = (reply: string): { title: string; text: string } | undefined => {
  const clean = reply.replace(/^```\w*\n?|```$/g, "").trim();
  const m = clean.match(/^\s*\**\s*title\s*:\s*\**\s*(.+?)\**\s*\n([\s\S]+)$/i);
  const title = (m?.[1] || "").replace(/["*]/g, "").trim();
  const text = (m ? m[2] : clean).trim();
  return text.length >= 80 ? { title, text } : undefined;
};
