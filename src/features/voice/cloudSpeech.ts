import { CharacterVoice } from "../../types";
import { getProviderApiKey } from "../ai/utils/settings";

// Paid voices (#284): OpenAI's or ElevenLabs' text-to-speech with the
// user's own key, called straight from the browser like the chat models.
// speak() in speech.ts plays the audio and falls back to the browser's voice
// when anything here fails, so a bad key never leaves a reply silent.

export const OPENAI_TTS_MODEL = "gpt-4o-mini-tts";
export const OPENAI_VOICES = ["alloy", "ash", "ballad", "coral", "echo", "fable", "nova", "onyx", "sage", "shimmer", "verse"];
export const ELEVENLABS_MODEL = "eleven_flash_v2_5";
const OPENAI_URL = "https://api.openai.com/v1/audio/speech";
const ELEVENLABS_URL = "https://api.elevenlabs.io/v1";

// Where each engine's key lives: OpenAI shares the chat provider's key.
export const keySlotFor = (engine: "openai" | "elevenlabs") => engine;

export const usesCloudVoice = (voice?: CharacterVoice): voice is CharacterVoice & { engine: "openai" | "elevenlabs" } =>
  Boolean(voice?.engine && voice.engine !== "browser");

// OpenAI's newer model takes a line on how to say it, so the reply's mood
// (#76) colours the voice there too.
export const openAiInstructions = (emotion?: string, flatTone?: boolean): string | undefined =>
  !flatTone && emotion ? `Speak naturally, in character, sounding ${emotion.toLowerCase()}.` : undefined;

export interface SpeechRequest {
  url: string;
  headers: Record<string, string>;
  body: string;
}

export const buildOpenAiSpeechRequest = (key: string, text: string, voice: CharacterVoice, emotion?: string): SpeechRequest => {
  const instructions = openAiInstructions(emotion, voice.flatTone);
  return {
    url: OPENAI_URL,
    headers: { Authorization: `Bearer ${key}`, "Content-Type": "application/json" },
    body: JSON.stringify({
      model: OPENAI_TTS_MODEL,
      voice: voice.cloudVoiceId || "coral",
      input: text,
      response_format: "mp3",
      ...(voice.rate && voice.rate !== 1 ? { speed: Math.max(0.25, Math.min(4, voice.rate)) } : {}),
      ...(instructions ? { instructions } : {}),
    }),
  };
};

export const buildElevenLabsRequest = (key: string, text: string, voice: CharacterVoice): SpeechRequest => ({
  url: `${ELEVENLABS_URL}/text-to-speech/${encodeURIComponent(voice.cloudVoiceId || "")}?output_format=mp3_44100_128`,
  headers: { "xi-api-key": key, "Content-Type": "application/json", Accept: "audio/mpeg" },
  body: JSON.stringify({ text, model_id: ELEVENLABS_MODEL }),
});

// Recent audio, so playing a reply again doesn't pay for it twice. Object
// URLs are released as entries fall out.
const MAX_CACHED = 30;
const cache = new Map<string, string>();
const remember = (key: string, url: string) => {
  cache.set(key, url);
  while (cache.size > MAX_CACHED) {
    const oldest = cache.keys().next().value as string;
    URL.revokeObjectURL(cache.get(oldest)!);
    cache.delete(oldest);
  }
};

// An object URL for the spoken text, from the cache or the provider.
export const fetchCloudSpeech = async (text: string, voice: CharacterVoice & { engine: "openai" | "elevenlabs" }, emotion?: string): Promise<string> => {
  const cacheKey = JSON.stringify([voice.engine, voice.cloudVoiceId, voice.rate, voice.flatTone ? "" : emotion, text]);
  const hit = cache.get(cacheKey);
  if (hit) return hit;
  const key = await getProviderApiKey(keySlotFor(voice.engine));
  if (!key) throw new Error(`No ${voice.engine === "openai" ? "OpenAI" : "ElevenLabs"} key`);
  if (voice.engine === "elevenlabs" && !voice.cloudVoiceId) throw new Error("No ElevenLabs voice picked");
  const req = voice.engine === "openai" ? buildOpenAiSpeechRequest(key, text, voice, emotion) : buildElevenLabsRequest(key, text, voice);
  const res = await fetch(req.url, { method: "POST", headers: req.headers, body: req.body });
  if (!res.ok) throw new Error(`${voice.engine} said ${res.status}`);
  const url = URL.createObjectURL(await res.blob());
  remember(cacheKey, url);
  return url;
};

// The ElevenLabs voices on the user's account, for the picker.
export const listElevenLabsVoices = async (): Promise<{ id: string; name: string }[]> => {
  const key = await getProviderApiKey("elevenlabs");
  if (!key) return [];
  const res = await fetch(`${ELEVENLABS_URL}/voices`, { headers: { "xi-api-key": key } });
  if (!res.ok) throw new Error(`ElevenLabs said ${res.status}`);
  const data = (await res.json()) as { voices?: { voice_id: string; name: string }[] };
  return (data.voices || []).map((v) => ({ id: v.voice_id, name: v.name }));
};
