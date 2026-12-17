import { buildStoryIdeaPrompt, parseStoryIdeaReply } from "./storyIdea";

test("the prompt carries genre, tone, idea and the content line", () => {
  const p = buildStoryIdeaPrompt({ genre: "Mystery", tone: "Dark", idea: "a lighthouse keeper vanishes", adult: true });
  expect(p).toContain("mystery, with a dark tone");
  expect(p).toContain("a lighthouse keeper vanishes");
  expect(p).toContain("18 or older");
  expect(buildStoryIdeaPrompt({ genre: "Comedy", tone: "Warm" })).toContain("general audience");
});

test("the reply splits into a title and the story", () => {
  const story = "Mara climbed the stairs. ".repeat(10);
  expect(parseStoryIdeaReply(`TITLE: **The Last Light**\n\n${story}`)).toEqual({ title: "The Last Light", text: story.trim() });
  expect(parseStoryIdeaReply(story)).toEqual({ title: "", text: story.trim() });
  expect(parseStoryIdeaReply("TITLE: X\n\nToo short.")).toBeUndefined();
});
