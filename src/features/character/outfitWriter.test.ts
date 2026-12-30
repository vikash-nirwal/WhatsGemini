import { buildOutfitDetailPrompt, buildOutfitsPrompt, cleanOutfitDescription, parseOutfitsReply } from "./outfitWriter";

const context = { name: "Aria", personality: "A potter by the sea.", look: "silver hair", adult: false };

test("asks for outfits that fit them, unlike the ones they have, or for what you want", () => {
  const schedule = { blocks: [{ start: 0, end: 7, activity: "asleep", status: "asleep" as const }, { start: 9, end: 17, activity: "at the studio", status: "busy" as const }] };
  const prompt = buildOutfitsPrompt({ ...context, schedule }, [{ id: "a", name: "Work", description: "linen apron" }, { id: "b", name: "", description: "" }]);
  expect(prompt).toContain("A potter by the sea.");
  expect(prompt).toContain("Their day: at the studio\n");
  expect(prompt).toContain("- Work: linen apron");
  expect(prompt).not.toContain("- Unnamed");
  expect(prompt).toContain("non-sexual");
  expect(buildOutfitsPrompt({ ...context, adult: true }, [], "something for a gala")).toContain("What the user wants: something for a gala");
});

test("adding detail keeps what's written", () => {
  const prompt = buildOutfitDetailPrompt(context, { name: "Work", description: "blue apron" });
  expect(prompt).toContain("What's written so far: blue apron");
  expect(prompt).toContain("Keep everything already written");
});

test("a description comes back as one plain line", () => {
  expect(cleanOutfitDescription('Outfit: "navy linen apron,\ncream cotton shirt."')).toBe("navy linen apron, cream cotton shirt");
});

test("reads outfits through fences, chatter and a bare list, and drops empty ones", () => {
  const one = { name: "Studio", description: "navy linen apron, cream shirt." };
  const read = [{ name: "Studio", description: "navy linen apron, cream shirt" }];
  expect(parseOutfitsReply("Here:\n```json\n" + JSON.stringify({ outfits: [one, { name: "Empty" }] }) + "\n```")).toEqual(read);
  expect(parseOutfitsReply(JSON.stringify([one]))).toEqual(read);
  expect(() => parseOutfitsReply("Sorry, no.")).toThrow("Try again");
  expect(() => parseOutfitsReply('{"outfits": []}')).toThrow("Try again");
});
