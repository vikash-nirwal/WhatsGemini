import { composeFromSceneBrief, composeImagePrompt, soloRule, deriveImagePrompt, generateImage, ImagePromptRefusedError, rewordForTarget, parseSceneReply } from "./imageGeneration";
import { resolveImagePromptTarget } from "./imagePromptGuide";
import { LS_COMFYUI_SETTINGS } from "../comfyui/settings";
import { ChatProviderAdapter, ContentBlockedError } from "../providers/types";

// The real registry pulls in provider SDKs that Jest can't load (ESM-only);
// deriveImagePrompt doesn't use it, and generateImage gets a ComfyUI stand-in
// that records what it was asked for.
const mockComfyCalls: any[] = [];
jest.mock("../providers/registry", () => ({
  IMAGE_PROVIDERS: {
    comfyui: {
      id: "comfyui",
      generateImage: async (opts: any) => {
        mockComfyCalls.push(opts);
        return { images: ["data:image/png;base64,AA=="] };
      },
    },
  },
}));

// #34: the image prompt writer is told the locked look, and the final prompt
// carries it word for word even when the model paraphrases it away.

const MIRA = { name: "Mira", visualTags: "early 20s, pale skin, long silver hair, violet eyes, scar over left eyebrow" };

// Replies in order, one per call; a reply that's an Error makes that call fail.
const fakeAdapter = (replies: (string | Error)[], seen: string[]): ChatProviderAdapter => ({
  id: "fake",
  capabilities: { requiresApiKey: false, requiresBaseUrl: false } as any,
  generateChat: async (opts: any) => {
    seen.push(opts.prompt);
    const reply = replies[Math.min(seen.length - 1, replies.length - 1)];
    if (reply instanceof Error) throw reply;
    return { text: reply, usage: { inputTokens: 10, outputTokens: 5, totalTokens: 15 } };
  },
  generateOnce: async () => ({ text: "" }),
} as any);

// The SDXL text-to-image template, picked by hand: Klein and Z-Image are the defaults.
localStorage.setItem(LS_COMFYUI_SETTINGS, JSON.stringify({ textTemplateId: "sdxl-txt2img" }));
const SDXL_COMFY = resolveImagePromptTarget({ providerId: "comfyui" });
localStorage.clear();
const SD_WEBUI = resolveImagePromptTarget({ providerId: "sdwebui" });
const OPENAI = resolveImagePromptTarget({ providerId: "openai" });

const derive = (adapter: ChatProviderAdapter, target = OPENAI, existingImagePrompt?: string, locks = [MIRA]) =>
  deriveImagePrompt(adapter, {} as any, "m", {}, [], "Send me a selfie", "anime style", target, existingImagePrompt, undefined, undefined, false, false, undefined, locks);

const SCENE_REPLY = "SCENE:\nMira takes a selfie at a rainy cafe window, smiling, upper body.\n\nREPLY:\nHere you go! [Image Context: selfie at the cafe]";

describe("deriveImagePrompt writes the prompt for the image model in use", () => {
  it("describes the moment in character, then writes the prompt for that model", async () => {
    const seen: string[] = [];
    const result = await derive(fakeAdapter([SCENE_REPLY, "1girl, solo, rainy cafe window, smiling, selfie, upper body"], seen), SDXL_COMFY, undefined, []);
    expect(seen).toHaveLength(2);
    expect(seen[0]).toContain('The user\'s message: "Send me a selfie"');
    expect(seen[0]).toContain("SCENE:");
    expect(seen[1]).toContain('You write prompts for an image generator: ComfyUI running the "SDXL text to image" workflow');
    expect(seen[1]).toContain("Mira takes a selfie at a rainy cafe window");
    expect(seen[1]).toContain("short comma-separated phrases");
    expect(seen[1]).toContain("Always follow this style rule: anime style");
    expect(result.derivedImagePrompt).toBe("1girl, solo, rainy cafe window, smiling, selfie, upper body");
    expect(result.derivedSummary).toBe("Here you go! [Image Context: selfie at the cafe]");
    expect(result.usage).toEqual({ inputTokens: 20, outputTokens: 10, totalTokens: 30 });
  });

  it("never sends the user's message as the prompt when the first call breaks the format", async () => {
    const seen: string[] = [];
    const result = await derive(fakeAdapter(["Here's me at the cafe! [Image Context: selfie by a rainy window]", "a woman taking a selfie by a rainy cafe window"], seen), OPENAI, undefined, []);
    expect(seen[1]).toContain('The user said: "Send me a selfie"');
    expect(seen[1]).toContain("It shows: selfie by a rainy window");
    expect(result.derivedImagePrompt).toBe("a woman taking a selfie by a rainy cafe window");
    expect(result.derivedSummary).toBe("Here's me at the cafe! [Image Context: selfie by a rainy window]");
  });

  it("uses the description itself if writing the prompt fails", async () => {
    const result = await derive(fakeAdapter([SCENE_REPLY, new Error("rate limited")], []), OPENAI, undefined, []);
    expect(result.derivedImagePrompt).toBe("Mira takes a selfie at a rainy cafe window, smiling, upper body.");
  });

  it("reads Stable Diffusion WebUI params from the prompt reply", async () => {
    const result = await derive(fakeAdapter([SCENE_REPLY, 'PROMPT:\nmasterpiece, 1girl, cafe\nPARAMS:\n{"steps": 28, "width": 512, "height": 768}'], []), SD_WEBUI, undefined, []);
    expect(result.derivedImagePrompt).toBe("masterpiece, 1girl, cafe");
    expect(result.derivedParams).toEqual({ steps: 28, width: 512, height: 768 });
  });

  it("asks ComfyUI's prompt writer for the framing only, and reads it back", async () => {
    const seen: string[] = [];
    const result = await derive(fakeAdapter([SCENE_REPLY, 'PROMPT:\n1girl, selfie, rainy cafe window\nPARAMS:\n{"width": 832, "height": 1216}'], seen), SDXL_COMFY, undefined, []);
    expect(seen[1]).toContain('"width" and "height" that frame this picture best');
    expect(seen[1]).not.toContain('"steps"');
    expect(result.derivedImagePrompt).toBe("1girl, selfie, rainy cafe window");
    expect(result.derivedParams).toEqual({ width: 832, height: 1216 });
  });
});

describe("generateImage passes the prompt writer's framing on", () => {
  const draw = (params: Record<string, number>, aspectRatio?: string) =>
    generateImage("comfyui", {} as any, false, "", "a woman at a cafe window", params, undefined, undefined, {} as any, undefined, undefined, aspectRatio);

  it("uses the PARAMS size as the aspect ratio unless the caller fixed one", async () => {
    await draw({ width: 832, height: 1216 });
    expect(mockComfyCalls[mockComfyCalls.length - 1].aspectRatio).toBe("832:1216");
    await draw({ width: 832, height: 1216 }, "1:1");
    expect(mockComfyCalls[mockComfyCalls.length - 1].aspectRatio).toBe("1:1");
    await draw({});
    expect(mockComfyCalls[mockComfyCalls.length - 1].aspectRatio).toBeUndefined();
  });
});

describe("a refused prompt", () => {
  const REFUSAL = "I can't create a sexually explicit image prompt. I can help with something else.";

  it("is never sent as the prompt", async () => {
    const result = await derive(fakeAdapter([SCENE_REPLY, REFUSAL], []), SDXL_COMFY);
    expect(result).toMatchObject({ refused: true, derivedImagePrompt: "", derivedSummary: "Here you go! [Image Context: selfie at the cafe]" });
  });

  it("stops the picture when the provider blocks the prompt call, instead of sending the plain description", async () => {
    const result = await derive(fakeAdapter([SCENE_REPLY, new ContentBlockedError("Gemini", "PROHIBITED_CONTENT")], []), SDXL_COMFY);
    expect(result.refused).toBe(true);
    expect(result.derivedImagePrompt).toBe("");
  });

  it("stops the picture when the in-character call already refused", async () => {
    const seen: string[] = [];
    const result = await derive(fakeAdapter(["I'm sorry, but I can't continue with this roleplay.", "1girl"], seen), SDXL_COMFY);
    expect(seen).toHaveLength(1);
    expect(result.refused).toBe(true);
  });

  it("isn't redrawn from an earlier picture's saved prompt", async () => {
    const seen: string[] = [];
    const result = await derive(fakeAdapter([""], seen), SDXL_COMFY, REFUSAL);
    expect(seen).toHaveLength(0);
    expect(result.refused).toBe(true);
  });

  it("throws from composeImagePrompt so portraits and backdrops can fall back", async () => {
    await expect(composeImagePrompt(fakeAdapter([REFUSAL], []), {} as any, "m", { target: SDXL_COMFY, scene: "a cafe" })).rejects.toBeInstanceOf(ImagePromptRefusedError);
  });

  it("goes out with the chat's safety settings", async () => {
    const safety: any[] = [];
    const adapter = { ...fakeAdapter(["1girl, cafe"], []), generateChat: async (opts: any) => (safety.push(opts.safetySettings), { text: "1girl, cafe" }) } as any;
    await composeImagePrompt(adapter, {} as any, "m", { target: SDXL_COMFY, scene: "a cafe", safetySettings: { harassment: "BLOCK_NONE" } as any });
    expect(safety).toEqual([{ harassment: "BLOCK_NONE" }]);
  });
  it("asks for a rating only when told to, and keeps the tag out of the prompt", async () => {
    const seen: string[] = [];
    const rated = await composeImagePrompt(fakeAdapter(["1girl, nude, bath\n[Rating: explicit]"], seen), {} as any, "m", { target: SDXL_COMFY, scene: "a bath", askRating: true });
    expect(seen[0]).toContain("[Rating: explicit]");
    expect(rated.prompt).toBe("1girl, nude, bath");
    expect(rated.rating).toBe("explicit");
    const plain: string[] = [];
    const unrated = await composeImagePrompt(fakeAdapter(["1girl, cafe [Rating: safe]"], plain), {} as any, "m", { target: SDXL_COMFY, scene: "a cafe" });
    expect(plain[0]).not.toContain("[Rating:");
    expect(unrated.prompt).toBe("1girl, cafe");
    expect(unrated.rating).toBeUndefined();
  });
});

describe("composeImagePrompt in an 18+ chat", () => {
  it("gives the prompt writer the adult rule only when the chat is 18+", async () => {
    const adult: string[] = [];
    await composeImagePrompt(fakeAdapter(["1girl, nude"], adult), {} as any, "m", { target: SDXL_COMFY, scene: "a bath", adult: true });
    expect(adult[0]).toContain("private adult fiction");
    const plain: string[] = [];
    await composeImagePrompt(fakeAdapter(["1girl, cafe"], plain), {} as any, "m", { target: SDXL_COMFY, scene: "a cafe" });
    expect(plain[0]).not.toContain("private adult fiction");
  });
});

describe("deriveImagePrompt with a locked look", () => {
  it("tells the prompt writer the locked look and keeps its wording when it complied", async () => {
    const seen: string[] = [];
    const result = await derive(fakeAdapter([SCENE_REPLY, `Mira: ${MIRA.visualTags}, smiling at a cafe window`], seen));
    expect(seen[1]).toContain("word for word");
    expect(seen[1]).toContain(`- Mira: ${MIRA.visualTags}`);
    expect(result.derivedImagePrompt).toBe(`Mira: ${MIRA.visualTags}, smiling at a cafe window`);
  });

  it("puts the look back when the prompt paraphrased it", async () => {
    const result = await derive(fakeAdapter([SCENE_REPLY, "a silver-haired girl smiling at a cafe window"], []));
    expect(result.derivedImagePrompt).toBe(`Mira: ${MIRA.visualTags}. a silver-haired girl smiling at a cafe window`);
  });

  it("uses tag style for tag models", async () => {
    const result = await derive(fakeAdapter([SCENE_REPLY, "1girl, cafe, smiling"], []), SDXL_COMFY);
    expect(result.derivedImagePrompt).toBe(`${MIRA.visualTags}, 1girl, cafe, smiling`);
  });

  it("adds the look to a redraw of an older prompt", async () => {
    const seen: string[] = [];
    const result = await derive(fakeAdapter([""], seen), OPENAI, "a girl at a cafe");
    expect(seen).toHaveLength(0);
    expect(result.derivedImagePrompt).toContain(MIRA.visualTags);
  });
});

describe("parseSceneReply", () => {
  it("also reads the older PROMPT/SUMMARY labels", () => {
    expect(parseSceneReply("PROMPT:\na cafe\n\nSUMMARY:\nHi!", "hey")).toEqual({ scene: "a cafe", reply: "Hi!" });
  });
});

test("hiding the image-context tag keeps a note after it (2026-10-27)", () => {
  const { stripImageContextTag } = require("./imageGeneration");
  expect(stripImageContextTag("Here's me! [Image Context: Aria waving]\n\n[Note: the picture was toned down to level 1.]")).toBe("Here's me!\n\n[Note: the picture was toned down to level 1.]");
  expect(stripImageContextTag("Here's me! [Image Context: Aria waving]")).toBe("Here's me!");
});

// The prompt writer never sees a name (2026-11-18): the scene and the
// locked look reach it with "the woman", "the man" in their place.
describe("deriveImagePrompt keeps names from the prompt writer", () => {
  const people = {
    references: ["Mira"],
    others: ["Jon Reyes", "Lena"],
    kindOf: (name: string) => ({ Mira: "woman", "Jon Reyes": "man" } as Record<string, "woman" | "man">)[name],
  };
  const run = (adapter: ChatProviderAdapter, existing?: string) =>
    deriveImagePrompt(adapter, {} as any, "m", {}, [], "Send us a picture", "", OPENAI, existing, undefined, undefined, false, false, undefined, [MIRA], people);

  it("gives the prompt writer labels, and the prompt and its labels come back without names", async () => {
    const seen: string[] = [];
    const scene = "SCENE:\nMira leans on Jon's shoulder at the pier, Jon laughing.\n\nREPLY:\nUs! [Image Context: the pier]";
    const result = await run(fakeAdapter([scene, "Mira and the man at the pier at dusk."], seen));
    expect(seen[1]).toContain("The woman leans on the man's shoulder at the pier, the man laughing.");
    expect(seen[1]).toContain(`- the woman: ${MIRA.visualTags}`);
    expect(seen[1]).not.toMatch(/Mira|Jon/);
    expect(result.derivedImagePrompt).not.toMatch(/Mira|Jon/);
    expect(result.derivedImagePrompt).toContain("The woman and the man at the pier");
    expect(result.labels).toEqual({ Mira: "the woman", "Jon Reyes": "the man" });
  });

  it("takes the names out of an older saved prompt it redraws", async () => {
    const result = await run(fakeAdapter([""], []), `Mira with Lena at the pier, ${MIRA.visualTags}`);
    expect(result.derivedImagePrompt).toBe(`The woman with the person at the pier, ${MIRA.visualTags}`);
  });

  it("gives the picture's references the same labels", async () => {
    mockComfyCalls.length = 0;
    await generateImage("comfyui", {} as any, false, "m", "The woman and the man at the pier", {}, ["data:image/png;base64,AA=="], "Mira", {} as any, undefined, undefined, undefined,
      [{ name: "Jon Reyes", images: ["data:image/png;base64,AA=="] }], undefined, undefined, undefined, undefined, [], { Mira: "the woman", "Jon Reyes": "the man" });
    expect(mockComfyCalls[0].referenceCharacters.map((r: any) => r.name)).toEqual(["the woman", "the man"]);
  });
});

// Only the character you're chatting with, seen through your eyes
// (2026-11-23): pictures used to bring in other characters from the chat
// and come out from any angle.
describe("deriveImagePrompt draws only the character, from the user's point of view", () => {
  const people = { references: ["Mira"], others: ["Jon Reyes"], kindOf: (name: string) => (name === "Mira" ? "woman" as const : name === "Jon Reyes" ? "man" as const : undefined) };
  const run = (adapter: ChatProviderAdapter, prompt: string, isAutoSelfie = false) =>
    deriveImagePrompt(adapter, {} as any, "m", {}, [], prompt, "", SDXL_COMFY, undefined, undefined, undefined, false, isAutoSelfie, undefined, [], people);
  const SCENE = "SCENE:\nMira at the pier at dusk, smiling.\n\nREPLY:\nHere! [Image Context: the pier]";

  it("asks for a picture seen through the user's eyes, with no one else in it", async () => {
    const seen: string[] = [];
    await run(fakeAdapter([SCENE, "1girl, solo, pov, pier"], seen), "Show me where you are");
    expect(seen[0]).toContain("The picture shows only you");
    expect(seen[0]).toContain("seen through the user's own eyes");
    expect(seen[1]).toContain("Only one person is in the picture: the woman.");
    expect(seen[1]).toContain("first-person point of view, POV");
    expect(seen[1]).not.toContain("It's a selfie");
  });

  it("makes it a selfie when the user asks for one", async () => {
    const seen: string[] = [];
    await run(fakeAdapter([SCENE, "1girl, solo, selfie, pier"], seen), "Send me a selfie at the pier");
    expect(seen[0]).toContain("It's a selfie you took yourself");
    expect(seen[1]).toContain("It's a selfie the woman is taking at arm's length.");
    expect(seen[1]).not.toContain("POV");
  });

  it("keeps an auto-selfie a selfie", async () => {
    const seen: string[] = [];
    await run(fakeAdapter([SCENE, "1girl, solo, selfie"], seen), "How's your day?", true);
    expect(seen[1]).toContain("It's a selfie the woman is taking");
  });
});

// A separate picture prompt model (2026-12-11) gets the scene brief, with
// names swapped for labels, and nothing else of the chat.
describe("composeFromSceneBrief", () => {
  const people = { references: ["Mira"], others: ["Sam"], kindOf: (n: string) => (n === "Mira" ? "woman" as const : n === "Sam" ? "man" as const : undefined) };

  it("sends one call with the brief, without names, and keeps the locked look", async () => {
    const seen: string[] = [];
    const result = await composeFromSceneBrief(fakeAdapter(["the woman smiling on a beach, sunset"], seen), {} as any, "picture-model", {
      brief: "Who is in the picture: Mira, and no one else.\nThe user: Sam says hi",
      target: OPENAI, imageGenPrompt: "", appearanceLocks: [MIRA], people, selfie: false,
    });
    expect(seen).toHaveLength(1);
    expect(seen[0]).not.toMatch(/\bMira\b|\bSam\b/);
    expect(seen[0]).toContain("the woman");
    expect(result.derivedImagePrompt).toContain("long silver hair");
    expect(result.labels).toMatchObject({ Mira: "the woman" });
    expect(result.refused).toBeUndefined();
  });

  it("is refused when the model refuses", async () => {
    const result = await composeFromSceneBrief(fakeAdapter(["I can't help with that request."], []), {} as any, "m", {
      brief: "Who is in the picture: Mira.", target: OPENAI, imageGenPrompt: "", people, selfie: true,
    });
    expect(result.refused).toBe(true);
    expect(result.derivedImagePrompt).toBe("");
  });
});

describe("soloRule kinds", () => {
  it("keeps the selfie flag and frames photos and narrator stills", () => {
    expect(soloRule("the woman", true)).toContain("selfie the woman is taking");
    expect(soloRule("the woman", false)).toContain("first-person point of view");
    expect(soloRule("the woman", "photo")).toContain("mirror shot");
    expect(soloRule("the woman", "narrator")).toContain("Nobody is taking a photo");
  });
});

describe("rewordForTarget", () => {
  const flux = resolveImagePromptTarget({ providerId: "comfyui" });
  const pony = () => {
    localStorage.setItem(LS_COMFYUI_SETTINGS, JSON.stringify({ adultTextTemplateId: "sdxl-txt2img", templateOptions: { "sdxl-txt2img": { checkpoint: "ponyDiffusionV6XL.safetensors" } } }));
    const t = resolveImagePromptTarget({ providerId: "comfyui", adultWorkflow: true });
    localStorage.clear();
    return t;
  };

  it("rewrites the prompt in the other model's way, keeping what it shows", async () => {
    const seen: string[] = [];
    const out = await rewordForTarget(fakeAdapter(["score_9, score_8_up, 1girl, solo, beach"], seen), {} as any, "m", { prompt: "The woman stands on a beach at dusk.", from: flux, to: pony() });
    expect(out.prompt).toBe("score_9, score_8_up, 1girl, solo, beach");
    expect(out.usage?.totalTokens).toBe(15);
    expect(seen[0]).toContain("The woman stands on a beach at dusk.");
    expect(seen[0]).toContain("Pony Diffusion");
    expect(seen[0]).toContain("Change only how it's worded");
  });

  it("makes no call when both are worded the same, and keeps the prompt when the call fails", async () => {
    const seen: string[] = [];
    expect(await rewordForTarget(fakeAdapter(["x"], seen), {} as any, "m", { prompt: "p", from: flux, to: flux })).toEqual({ prompt: "p" });
    expect(seen).toHaveLength(0);
    jest.spyOn(console, "warn").mockImplementation(() => {});
    expect((await rewordForTarget(fakeAdapter([new Error("down")], seen), {} as any, "m", { prompt: "p", from: flux, to: pony() })).prompt).toBe("p");
    expect((await rewordForTarget(fakeAdapter(["I can't help with that."], []), {} as any, "m", { prompt: "p", from: flux, to: pony() })).prompt).toBe("p");
  });
});

describe("composeImagePrompt for a series of shots", () => {
  it("returns every shot with its own rating, the first as the prompt", async () => {
    const seen: string[] = [];
    const out = await composeImagePrompt(fakeAdapter(["SHOT 1:\n1girl, towel\n[Rating: unsure]\nSHOT 2:\n1girl, nude, bath\n[Rating: explicit]"], seen), {} as any, "m", { target: SDXL_COMFY, scene: "a bath", askRating: true, shots: 2 });
    expect(seen[0]).toContain("After each shot's prompt");
    expect(out.prompt).toBe("1girl, towel");
    expect(out.rating).toBe("unsure");
    expect(out.shots).toEqual([{ prompt: "1girl, towel", rating: "unsure" }, { prompt: "1girl, nude, bath", rating: "explicit" }]);
  });

  it("is one picture when the writer gave only one shot", async () => {
    const out = await composeImagePrompt(fakeAdapter(["1girl, cafe"], []), {} as any, "m", { target: SDXL_COMFY, scene: "a cafe", shots: 3 });
    expect(out.prompt).toBe("1girl, cafe");
    expect(out.shots).toBeUndefined();
  });

  it("still throws on a refusal", async () => {
    await expect(composeImagePrompt(fakeAdapter(["I cannot create a sexually explicit image prompt."], []), {} as any, "m", { target: SDXL_COMFY, scene: "a cafe", shots: 2 })).rejects.toBeInstanceOf(ImagePromptRefusedError);
  });
});

describe("deriveImagePrompt for a series", () => {
  it("asks the scene to unfold, and redraws every saved shot", async () => {
    const seen: string[] = [];
    const written = await deriveImagePrompt(fakeAdapter([SCENE_REPLY, "SHOT 1:\n1girl, cafe window\nSHOT 2:\n1girl, cafe door"], seen), {} as any, "m", {}, [], "Send me a selfie", "", SDXL_COMFY, undefined, undefined, undefined, false, false, undefined, [], undefined, undefined, false, { shots: 2 });
    expect(seen[0]).toContain("a series of 2 shots a few moments apart");
    expect(written.shots?.map((s) => s.prompt)).toEqual(["1girl, cafe window", "1girl, cafe door"]);

    const redrawn = await deriveImagePrompt(fakeAdapter([], []), {} as any, "m", {}, [], "again", "", SDXL_COMFY, "1girl, cafe window", undefined, undefined, false, false, undefined, [], undefined, undefined, false, { existingShots: written.shots });
    expect(redrawn.derivedImagePrompt).toBe("1girl, cafe window");
    expect(redrawn.shots?.map((s) => s.prompt)).toEqual(["1girl, cafe window", "1girl, cafe door"]);
  });
});
