import React, { useEffect, useState } from 'react';
import { TextInput, Select, Slider } from "src/components/molecules/form-controls";
import { CHAT_PROVIDER_META } from '../../features/ai/providers/registry';
import { PROVIDER_CHAT_MODELS } from '../../utils/constants';
import { ProviderCapabilities } from '../../features/ai/providers/types';
import { Button } from 'src/components/atoms/button';
import { SettingsCard, SettingsCardHeader, SettingsRow } from 'src/components/molecules/settings-card';
import { ProviderPicker } from 'src/components/molecules/ProviderPicker';
import { SegmentedControl } from 'src/components/molecules/SegmentedControl';
import { TextArea } from "src/components/molecules/form-controls";
import ToggleSwitch from 'src/components/atoms/ToggleSwitch';
import { RoleplayPov, RoleplayStyle, SamplerSettings } from '../../types';
import { ThinkingLevel } from '../../features/ai/utils/thinking';
import PromptInspectorDialog from './PromptInspectorDialog';
import { checkWebGPU } from "src/features/ai/providers/webllmAdapter";
import { semanticMemoryOn, setSemanticMemory } from "src/features/memory/semanticRecall";

const THINKING_OPTIONS: { value: ThinkingLevel; label: string }[] = [
  { value: "minimal", label: "As little as possible" },
  { value: "low", label: "Low (default)" },
  { value: "medium", label: "Medium" },
  { value: "high", label: "High" },
  { value: "auto", label: "Up to the model" },
];

// Which sampler knobs each chat provider's adapter actually forwards (see
// the adapters) - shown so an ignored setting isn't a silent no-op.
const SAMPLER_SUPPORT: Record<string, string> = {
  gemini: "Gemini: all four. Models that don't support the penalties (e.g. 2.5 Pro) get the other settings without them.",
  anthropic: "Anthropic: Top K only.",
  ollama: "Ollama: all four.",
  qwen: "Qwen: all four.",
};
const DEFAULT_SAMPLER_SUPPORT = "This provider: Top P and the two penalties (Top K is not part of its API).";

const POV_OPTIONS: { value: RoleplayPov; label: string }[] = [
  { value: "auto", label: "Any" },
  { value: "first", label: "1st" },
  { value: "second", label: "2nd" },
  { value: "third", label: "3rd" },
];

interface TextModelSettingsProps {
  temperature: number;
  setTemperature: (temp: number) => void;
  chatProvider: string;
  setChatProvider: (provider: string) => void;
  chatProviderCapabilities: ProviderCapabilities;
  providerApiKey: string;
  setProviderApiKey: (key: string) => void;
  ollamaBaseUrl: string;
  setOllamaBaseUrl: (url: string) => void;
  ollamaModels: string[];
  fetchOllamaModels: () => void;
  selectedModel: string;
  setSelectedModel: (model: string) => void;
  modelList: { value: string; label: string }[];
  canFetchModels: boolean;
  fetchModels: () => void;
  replyLengthLimit: number;
  setReplyLengthLimit: (chars: number) => void;
  thinkingLevel: ThinkingLevel;
  setThinkingLevel: (level: ThinkingLevel) => void;
  refusalRetry: boolean;
  setRefusalRetry: (on: boolean) => void;
  compressThreshold: number;
  setCompressThreshold: (threshold: number) => void;
  historyKeepTokens: number;
  setHistoryKeepTokens: (tokens: number) => void;
  samplers: SamplerSettings;
  setSamplers: (samplers: SamplerSettings) => void;
  roleplayStyle: RoleplayStyle;
  setRoleplayStyle: (style: RoleplayStyle) => void;
  helperProvider: string;
  helperModel: string;
  setHelperModel: (provider: string, model: string) => void;
  picturePromptProvider: string;
  picturePromptModel: string;
  setPicturePromptModel: (provider: string, model: string) => void;
  onLogout: () => void;
}

const TextModelSettings: React.FC<TextModelSettingsProps> = ({
  temperature,
  setTemperature,
  chatProvider,
  setChatProvider,
  chatProviderCapabilities,
  providerApiKey,
  setProviderApiKey,
  ollamaBaseUrl,
  setOllamaBaseUrl,
  ollamaModels,
  fetchOllamaModels,
  selectedModel,
  setSelectedModel,
  modelList,
  canFetchModels,
  fetchModels,
  replyLengthLimit,
  setReplyLengthLimit,
  thinkingLevel,
  setThinkingLevel,
  refusalRetry,
  setRefusalRetry,
  compressThreshold,
  setCompressThreshold,
  historyKeepTokens,
  setHistoryKeepTokens,
  samplers,
  setSamplers,
  roleplayStyle,
  setRoleplayStyle,
  helperProvider,
  helperModel,
  setHelperModel,
  picturePromptProvider,
  picturePromptModel,
  setPicturePromptModel,
  onLogout,
}) => {
  const isOllama = chatProviderCapabilities.requiresBaseUrl;
  // Whether the in-browser model (#55) can run here; checked when it's picked.
  const [webgpu, setWebgpu] = useState<boolean | null>(null);
  useEffect(() => {
    if (chatProvider !== "webllm") return;
    let live = true;
    checkWebGPU().then((ok) => live && setWebgpu(ok));
    return () => {
      live = false;
    };
  }, [chatProvider]);
  const [inspectorOpen, setInspectorOpen] = useState(false);
  const [semantic, setSemantic] = useState(semanticMemoryOn);

  // Blank input = unset = the provider's own default.
  const samplerInput = (key: keyof SamplerSettings, step: string, placeholder: string, min?: string, max?: string) => (
    <TextInput
      type="number"
      step={step}
      min={min}
      max={max}
      value={samplers[key] ?? ""}
      onChange={(e) => {
        const raw = e.target.value;
        const next = { ...samplers };
        if (raw === "" || Number.isNaN(Number(raw))) delete next[key];
        else next[key] = Number(raw);
        setSamplers(next);
      }}
      placeholder={placeholder}
      className="w-40"
    />
  );
  const updateStyle = (patch: Partial<RoleplayStyle>) => setRoleplayStyle({ ...roleplayStyle, ...patch });

  return (
    <div className="flex flex-col gap-5">
      <SettingsCard>
        <div className="p-5 flex flex-col gap-3">
          <SettingsCardHeader title="Provider" hint="Chat and image generation providers can be set independently" />
          <ProviderPicker providers={CHAT_PROVIDER_META} value={chatProvider} onChange={setChatProvider} />
        </div>

        {chatProviderCapabilities.requiresApiKey && (
          <SettingsRow label="API key" hint="Stored encrypted, only on this device.">
            <TextInput
              type="password"
              value={providerApiKey}
              onChange={(e) => setProviderApiKey(e.target.value)}
              placeholder="Paste your API key here..."
            />
          </SettingsRow>
        )}

        {chatProviderCapabilities.requiresApiKey && (
          <SettingsRow label="Log out" hint="Clears the saved API key for this provider on this device - you'll need to re-enter it to use the app again.">
            <Button
              type="button"
              variant="outline"
              onClick={onLogout}
              className="text-destructive border-destructive/40 hover:bg-destructive/10 hover:text-destructive"
            >
              Log out
            </Button>
          </SettingsRow>
        )}

        {chatProvider === "webllm" && (
          <SettingsRow label="Runs on this device" hint="Free and private: the model runs on your GPU and nothing leaves this browser." align="start">
            <div className="flex flex-col gap-1 text-xs text-muted-foreground max-w-md">
              <span>The first reply downloads the model (about 1-2 GB) and keeps it in the browser's cache, so later chats start quickly. Small models write simpler roleplay than the big cloud ones.</span>
              {webgpu != null && (
                <span className={webgpu ? "text-foreground" : "text-destructive"}>
                  {webgpu ? "This browser has WebGPU, so it can run here." : "This browser can't use the GPU (no WebGPU), so it can't run here. Try recent Chrome or Edge on a computer with a GPU."}
                </span>
              )}
            </div>
          </SettingsRow>
        )}

        {isOllama && (
          <SettingsRow label="Ollama server URL" hint="Ollama's OpenAI-compatible endpoint - no API key needed.">
            <TextInput
              type="text"
              value={ollamaBaseUrl}
              onChange={(e) => setOllamaBaseUrl(e.target.value)}
              placeholder="http://localhost:11434/v1"
            />
          </SettingsRow>
        )}

        {isOllama ? (
          <SettingsRow
            label="Model"
            hint={
              <Button
                type="button"
                variant="link"
                onClick={fetchOllamaModels}
                className="h-auto p-0 text-xs text-primary hover:text-primary-hover no-underline hover:no-underline"
              >
                Fetch installed models
              </Button>
            }
          >
            <TextInput
              type="text"
              list="ollama-model-options"
              value={selectedModel}
              onChange={(e) => setSelectedModel(e.target.value)}
              placeholder="e.g. llama3.1"
            />
            <datalist id="ollama-model-options">
              {ollamaModels.map((m) => (
                <option key={m} value={m} />
              ))}
            </datalist>
          </SettingsRow>
        ) : (
          <SettingsRow
            label="Model"
            hint={
              canFetchModels ? (
                <Button
                  type="button"
                  variant="link"
                  onClick={fetchModels}
                  className="h-auto p-0 text-xs text-primary hover:text-primary-hover no-underline hover:no-underline"
                >
                  Fetch available models
                </Button>
              ) : undefined
            }
          >
            <Select value={selectedModel} onChange={(e) => setSelectedModel(e.target.value)}>
              {modelList.map((model) => (
                <option key={model.value} value={model.value}>
                  {model.label}
                </option>
              ))}
            </Select>
          </SettingsRow>
        )}
      </SettingsCard>

      <SettingsCard>
        <SettingsRow label="Creativity" hint="Temperature" align="start">
          <div className="flex justify-between text-xs text-subtle mb-2">
            <span>Precise</span>
            <span className="text-foreground font-semibold tabular-nums">{Math.min(1, temperature).toFixed(1)}</span>
            <span>Creative</span>
          </div>
          {/* 0 to 1 for every provider: above 1, DeepSeek without thinking
              wrote gibberish (2026-12-20), and an older value is capped. */}
          <Slider value={Math.min(1, temperature)} min={0} max={1} step={0.1} onChange={setTemperature} />
          {chatProvider === "deepseek" && (
            <p className="mt-2 text-xs text-muted-foreground">
              For DeepSeek, 0.8 to 1 keeps replies lively without them falling apart. It's ignored while the model thinks (Thinking set to medium or above).
            </p>
          )}
        </SettingsRow>

        <SettingsRow
          label="Reply length target"
          hint="Characters. The model finishes its thought within this budget instead of being cut off. 0 = no target."
          align="start"
        >
          <TextInput
            type="number"
            min="0"
            step="50"
            value={replyLengthLimit}
            onChange={(e) => setReplyLengthLimit(Number(e.target.value))}
            placeholder="0 for no limit"
            className="w-40"
          />
        </SettingsRow>

        <SettingsRow
          label="Thinking"
          hint="How much a thinking model (Gemini 2.5 and 3, OpenAI o-series and gpt-5, Claude 5) may think before it replies. Thinking costs as much as reply text and is never shown; roleplay rarely needs much. Other models ignore this."
          align="start"
        >
          <Select aria-label="Thinking" value={thinkingLevel} onChange={(e) => setThinkingLevel(e.target.value as ThinkingLevel)} className="w-48">
            {THINKING_OPTIONS.map((o) => <option key={o.value} value={o.value}>{o.label}</option>)}
          </Select>
        </SettingsRow>

        <SettingsRow
          label="Retry refused replies"
          hint="When the model refuses out of character, or the provider blocks the reply, it's asked once more with a short note to stay in character under this chat's content rules. Nothing else is loosened."
          align="start"
        >
          <ToggleSwitch checked={refusalRetry} onChange={setRefusalRetry} />
        </SettingsRow>

        {/* By size (2026-10-30): the recent chat word for word, older summarised. */}
        <SettingsRow
          label="Keep word for word"
          hint={`Tokens of recent chat sent as written${historyKeepTokens > 0 ? ` (about ${(Math.round((historyKeepTokens * 0.75) / 100) * 100).toLocaleString()} words, roughly ${Math.round(historyKeepTokens / 80).toLocaleString()} messages)` : ""}. Older messages are summarised into a note that keeps names, plans, promises and facts. 0 = never summarise by size.`}
          align="start"
        >
          <TextInput
            type="number"
            min="0"
            step="1000"
            aria-label="Keep word for word"
            value={historyKeepTokens}
            onChange={(e) => setHistoryKeepTokens(Math.max(0, Number(e.target.value) || 0))}
            className="w-40"
          />
        </SettingsRow>

        <SettingsRow
          label="Auto-compress history"
          hint="Messages. Once the chat has this many messages, the oldest half are summarized into one pinned note. 0 = disabled."
          align="start"
        >
          <TextInput
            type="number"
            min="0"
            step="10"
            value={compressThreshold}
            onChange={(e) => setCompressThreshold(Number(e.target.value))}
            placeholder="0 to disable"
            className="w-40"
          />
        </SettingsRow>
      </SettingsCard>

      <SettingsCard>
        <div className="p-5">
          <SettingsCardHeader
            title="Advanced sampling"
            hint={`Leave blank to use the provider's default. ${SAMPLER_SUPPORT[chatProvider] || DEFAULT_SAMPLER_SUPPORT}`}
          />
        </div>
        <SettingsRow label="Top P" hint="0-1. Lower keeps word choice to the most likely options." align="start">
          {samplerInput("topP", "0.05", "default", "0", "1")}
        </SettingsRow>
        <SettingsRow label="Top K" hint="Only sample from the K most likely next words." align="start">
          {samplerInput("topK", "1", "default", "1")}
        </SettingsRow>
        <SettingsRow label="Frequency penalty" hint="Discourages repeating the same words and stock phrases. Try 0.2-0.5." align="start">
          {samplerInput("frequencyPenalty", "0.1", "0", "-2", "2")}
        </SettingsRow>
        <SettingsRow label="Presence penalty" hint="Nudges the model toward new topics instead of circling back." align="start">
          {samplerInput("presencePenalty", "0.1", "0", "-2", "2")}
        </SettingsRow>
      </SettingsCard>

      <SettingsCard>
        <div className="p-5">
          <SettingsCardHeader
            title="Background model"
            hint="Used for long-term memory and history compression instead of the chat model. Useful when your chat model's content filter blocks those calls. Its provider needs its own saved API key."
          />
        </div>
        <SettingsRow label="Provider" align="start">
          <Select
            value={helperProvider}
            onChange={(e) => setHelperModel(e.target.value, e.target.value ? PROVIDER_CHAT_MODELS[e.target.value]?.[0] || "" : "")}
          >
            <option value="">Same as chat model</option>
            {CHAT_PROVIDER_META.map((p) => (
              <option key={p.id} value={p.id}>{p.label}</option>
            ))}
          </Select>
        </SettingsRow>
        {helperProvider && (
          <SettingsRow label="Model" hint="Exact model id, e.g. from that provider's model list." align="start">
            <TextInput
              value={helperModel}
              onChange={(e) => setHelperModel(helperProvider, e.target.value.trim())}
              placeholder={PROVIDER_CHAT_MODELS[helperProvider]?.[0] || "model id"}
              className="w-72"
            />
          </SettingsRow>
        )}
      </SettingsCard>

      <SettingsCard>
        <div className="p-5">
          <SettingsCardHeader
            title="Picture prompt model"
            hint="Writes the prompt for pictures in chats from a short brief of the scene: who's in it, how they look, where, and the last few lines. The chat model then only writes the reply and never sees the picture instructions. Also used for adventure pictures and for rewording or toning down picture prompts."
          />
        </div>
        <SettingsRow label="Model" align="start">
          <Select
            value={picturePromptProvider}
            onChange={(e) => {
              const v = e.target.value;
              setPicturePromptModel(v, v && v !== "helper" ? PROVIDER_CHAT_MODELS[v]?.[0] || "" : "");
            }}
            aria-label="Picture prompt model"
          >
            <option value="">Same as chat model (reads the whole chat)</option>
            <option value="helper" disabled={!helperProvider}>Background model{helperProvider ? "" : " (set one above first)"}</option>
            {CHAT_PROVIDER_META.map((p) => (
              <option key={p.id} value={p.id}>{p.label}</option>
            ))}
          </Select>
        </SettingsRow>
        {picturePromptProvider && picturePromptProvider !== "helper" && (
          <SettingsRow label="Model id" hint="Exact model id, e.g. from that provider's model list. Its provider needs its own saved API key." align="start">
            <TextInput
              value={picturePromptModel}
              onChange={(e) => setPicturePromptModel(picturePromptProvider, e.target.value.trim())}
              placeholder={PROVIDER_CHAT_MODELS[picturePromptProvider]?.[0] || "model id"}
              className="w-72"
              aria-label="Picture prompt model id"
            />
          </SettingsRow>
        )}
      </SettingsCard>

      <SettingsCard>
        <div className="p-5">
          <SettingsCardHeader title="Roleplay style" hint="Rules added to every character's prompt, so you don't have to repeat them in each one." />
        </div>
        <SettingsRow label="Narration point of view" hint="Any = let each character's own prompt decide." align="start">
          <SegmentedControl value={roleplayStyle.pov} onChange={(v) => updateStyle({ pov: v as RoleplayPov })} options={POV_OPTIONS} />
        </SettingsRow>
        <SettingsRow label="Actions in *asterisks*" hint="Narration and actions in asterisks, dialogue in plain text." align="start">
          <ToggleSwitch checked={roleplayStyle.actionsInAsterisks} onChange={(v) => updateStyle({ actionsInAsterisks: v })} />
        </SettingsRow>
        <SettingsRow label="Never speak for me" hint="Characters won't write your character's dialogue, actions or decisions." align="start">
          <ToggleSwitch checked={roleplayStyle.neverSpeakForUser} onChange={(v) => updateStyle({ neverSpeakForUser: v })} />
        </SettingsRow>
        <SettingsRow label="Time awareness" hint="Tell characters the current date/time and how long you were away, so they can react to it." align="start">
          <ToggleSwitch checked={roleplayStyle.timeAwareness} onChange={(v) => updateStyle({ timeAwareness: v })} />
        </SettingsRow>
        <SettingsRow label="Character reactions" hint="Characters can now and then react to your messages with an emoji." align="start">
          <ToggleSwitch checked={Boolean(roleplayStyle.characterReactions)} onChange={(v) => updateStyle({ characterReactions: v })} />
        </SettingsRow>
        <SettingsRow label="Avoid repetition" hint="When recent replies keep reusing the same phrases or openings, the next reply is asked to say it differently." align="start">
          <ToggleSwitch checked={roleplayStyle.antiRepetition !== false} onChange={(v) => updateStyle({ antiRepetition: v })} />
        </SettingsRow>
        <SettingsRow label="Suggest relationship updates" hint="Every 20 messages, a cheap check whether you and the character have grown closer or apart. You approve each change; a chat can switch it off too." align="start">
          <ToggleSwitch checked={roleplayStyle.relationshipSuggestions !== false} onChange={(v) => updateStyle({ relationshipSuggestions: v })} />
        </SettingsRow>
        <SettingsRow label="Suggest character growth" hint="Every 40 messages, a cheap check whether the story has changed the character (more open, more confident...). You approve each note; it's added to how they act, and the personality you wrote stays as it is." align="start">
          <ToggleSwitch checked={roleplayStyle.arcSuggestions !== false} onChange={(v) => updateStyle({ arcSuggestions: v })} label={<span className="sr-only">Suggest character growth</span>} />
        </SettingsRow>
        <SettingsRow label="Check they stay in character" hint="Every 60 messages, a cheap check whether recent replies still sound like the character you wrote. You approve each note; it's kept in the chat's Memory tab." align="start">
          <ToggleSwitch checked={roleplayStyle.driftChecks !== false} onChange={(v) => updateStyle({ driftChecks: v })} label={<span className="sr-only">Check they stay in character</span>} />
        </SettingsRow>
        <SettingsRow label="Extra rules" hint="Anything else every character should follow." align="start">
          <TextArea
            value={roleplayStyle.customInstructions}
            onChange={(e) => updateStyle({ customInstructions: e.target.value })}
            placeholder="e.g. Keep replies under three paragraphs. Use British spelling."
            className="resize-none min-h-[80px]"
          />
        </SettingsRow>
      </SettingsCard>

      <SettingsCard>
        <SettingsRow
          label="Prompt inspector"
          hint="See exactly what was sent to the model on a recent request: the system prompt by section, the history, and the reply. Kept until the page is reloaded."
          align="start"
        >
          <Button type="button" variant="outline" onClick={() => setInspectorOpen(true)}>
            Show last request
          </Button>
        </SettingsRow>
      </SettingsCard>
      {/* Memory recall by meaning (#200). */}
      <SettingsCard>
        <SettingsRow
          label="Find memories by meaning"
          hint="Characters recall what fits what you're saying, not only what shares its words (“the thing with my sister” finds “your sister Nora is sick”). Downloads a small model (about 25 MB) once; runs in this browser, free."
          align="start"
        >
          <ToggleSwitch
            checked={semantic}
            onChange={(on) => {
              setSemantic(on);
              setSemanticMemory(on);
            }}
            label={<span className="sr-only">Find memories by meaning</span>}
          />
        </SettingsRow>
      </SettingsCard>
      <PromptInspectorDialog isOpen={inspectorOpen} onClose={() => setInspectorOpen(false)} />
    </div>
  );
};

export default TextModelSettings;
