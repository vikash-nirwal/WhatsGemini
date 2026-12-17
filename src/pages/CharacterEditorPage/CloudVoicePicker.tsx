import React, { useEffect, useState } from "react";
import { Select } from "src/components/molecules/form-controls";
import { SegmentedControl } from "src/components/molecules/SegmentedControl";
import { Input } from "src/components/atoms/input";
import { Button } from "src/components/atoms/button";
import { CharacterVoice, VoiceEngine } from "src/types";
import { getProviderApiKey, saveProviderApiKey } from "src/features/ai/utils/settings";
import { keySlotFor, listElevenLabsVoices, OPENAI_VOICES } from "src/features/voice/cloudSpeech";

const ENGINE_OPTIONS: { value: VoiceEngine; label: string }[] = [
  { value: "browser", label: "Browser" },
  { value: "openai", label: "OpenAI" },
  { value: "elevenlabs", label: "ElevenLabs" },
];

const ENGINE_NOTES: Record<VoiceEngine, string> = {
  browser: "Free, built into your browser; voices differ from device to device.",
  openai: "Natural voices that follow the mood. Paid per character read, on your OpenAI key (the same one chat uses).",
  elevenlabs: "The most lifelike voices, including your own designed or cloned ones. Paid on your ElevenLabs plan.",
};

// Paid voices (#284): which engine reads this character aloud, the voice,
// and the key if there isn't one yet. Keys are stored like the chat
// providers' (encrypted, never in backups).
const CloudVoicePicker: React.FC<{ voice: CharacterVoice; update: (patch: Partial<CharacterVoice>) => void }> = ({ voice, update }) => {
  const engine = voice.engine || "browser";
  const [hasKey, setHasKey] = useState<boolean | null>(null);
  const [keyDraft, setKeyDraft] = useState("");
  const [elVoices, setElVoices] = useState<{ id: string; name: string }[]>([]);
  const [loadError, setLoadError] = useState("");

  useEffect(() => {
    if (engine === "browser") return;
    let live = true;
    setHasKey(null);
    void getProviderApiKey(keySlotFor(engine)).then((k) => live && setHasKey(Boolean(k)));
    return () => {
      live = false;
    };
  }, [engine]);

  const loadVoices = async () => {
    setLoadError("");
    try {
      const list = await listElevenLabsVoices();
      setElVoices(list);
      if (list.length === 0) setLoadError("No voices on this account yet.");
    } catch (e) {
      setLoadError((e as Error).message || "Couldn't load voices.");
    }
  };
  useEffect(() => {
    if (engine === "elevenlabs" && hasKey) void loadVoices();
  }, [engine, hasKey]);

  const saveKey = async () => {
    if (engine === "browser" || !keyDraft.trim()) return;
    await saveProviderApiKey(keySlotFor(engine), keyDraft.trim());
    setKeyDraft("");
    setHasKey(true);
  };

  return (
    <div className="flex flex-col gap-2">
      <span id="voice-engine-label" className="text-[11.5px] text-muted-foreground">Read by</span>
      <div role="group" aria-labelledby="voice-engine-label">
        <SegmentedControl value={engine} onChange={(v) => update({ engine: v === "browser" ? undefined : (v as VoiceEngine), cloudVoiceId: undefined, cloudVoiceName: undefined })} options={ENGINE_OPTIONS} />
      </div>
      <p className="text-xs text-subtle">{ENGINE_NOTES[engine]}</p>

      {engine !== "browser" && hasKey === false && (
        <form
          className="flex gap-2"
          onSubmit={(e) => {
            e.preventDefault();
            void saveKey();
          }}
        >
          <Input type="password" aria-label={`${engine === "openai" ? "OpenAI" : "ElevenLabs"} API key`} value={keyDraft} onChange={(e) => setKeyDraft(e.target.value)} placeholder="Paste your API key" className="h-8 text-[12.5px]" />
          <Button type="submit" size="sm" disabled={!keyDraft.trim()}>Save</Button>
        </form>
      )}

      {engine === "openai" && (
        <label className="flex flex-col gap-1.5">
          <span className="text-[11.5px] text-muted-foreground">OpenAI voice</span>
          <Select aria-label="OpenAI voice" value={voice.cloudVoiceId || "coral"} onChange={(e) => update({ cloudVoiceId: e.target.value, cloudVoiceName: e.target.value })}>
            {OPENAI_VOICES.map((v) => (
              <option key={v} value={v}>{v[0].toUpperCase() + v.slice(1)}</option>
            ))}
          </Select>
        </label>
      )}

      {engine === "elevenlabs" && hasKey && (
        <label className="flex flex-col gap-1.5">
          <span className="text-[11.5px] text-muted-foreground">ElevenLabs voice</span>
          <Select
            aria-label="ElevenLabs voice"
            value={voice.cloudVoiceId || ""}
            onChange={(e) => update({ cloudVoiceId: e.target.value || undefined, cloudVoiceName: elVoices.find((v) => v.id === e.target.value)?.name })}
          >
            <option value="">Pick a voice</option>
            {voice.cloudVoiceId && !elVoices.some((v) => v.id === voice.cloudVoiceId) && <option value={voice.cloudVoiceId}>{voice.cloudVoiceName || voice.cloudVoiceId}</option>}
            {elVoices.map((v) => (
              <option key={v.id} value={v.id}>{v.name}</option>
            ))}
          </Select>
          {loadError && <span className="text-xs text-destructive">{loadError}</span>}
        </label>
      )}
      {engine !== "browser" && <p className="text-xs text-subtle">If it can't be reached, the browser voice below reads instead.</p>}
    </div>
  );
};

export default CloudVoicePicker;
