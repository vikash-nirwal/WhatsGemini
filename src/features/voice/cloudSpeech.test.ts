import { buildElevenLabsRequest, buildOpenAiSpeechRequest, openAiInstructions, usesCloudVoice, OPENAI_TTS_MODEL, ELEVENLABS_MODEL } from "./cloudSpeech";

test("an OpenAI request carries the voice, speed and the reply's mood", () => {
  const req = buildOpenAiSpeechRequest("sk-test", "Hi there.", { engine: "openai", cloudVoiceId: "nova", rate: 1.2 }, "flirty");
  expect(req.headers.Authorization).toBe("Bearer sk-test");
  expect(JSON.parse(req.body)).toEqual({ model: OPENAI_TTS_MODEL, voice: "nova", input: "Hi there.", response_format: "mp3", speed: 1.2, instructions: "Speak naturally, in character, sounding flirty." });
});

test("a flat tone leaves the mood out", () => {
  expect(openAiInstructions("sad", true)).toBeUndefined();
  expect(JSON.parse(buildOpenAiSpeechRequest("k", "x", { engine: "openai" }).body).voice).toBe("coral");
});

test("an ElevenLabs request goes to the picked voice", () => {
  const req = buildElevenLabsRequest("el-key", "Hello.", { engine: "elevenlabs", cloudVoiceId: "abc 123" });
  expect(req.url).toContain("/text-to-speech/abc%20123?");
  expect(req.headers["xi-api-key"]).toBe("el-key");
  expect(JSON.parse(req.body)).toEqual({ text: "Hello.", model_id: ELEVENLABS_MODEL });
});

test("only a paid engine counts as a cloud voice", () => {
  expect(usesCloudVoice(undefined)).toBe(false);
  expect(usesCloudVoice({ engine: "browser" })).toBe(false);
  expect(usesCloudVoice({ engine: "openai" })).toBe(true);
});
