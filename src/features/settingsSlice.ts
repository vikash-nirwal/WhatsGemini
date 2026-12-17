import { createSlice, PayloadAction } from '@reduxjs/toolkit';
import { DEFAULT_THINKING_LEVEL, THINKING_LEVELS, ThinkingLevel } from "./ai/utils/thinking";
import {
  DEFAULT_CHAT_LENGTH,
  DEFAULT_OUTPUT_TOKENS,
  DEFAULT_SAFETY_SETTINGS,
  DEFAULT_TEMPRATURE,
  LS_AI_MODEL,
  LS_MAX_CHAT_LENGTH,
  LS_MAX_OUTPUT_TOKENS,
  LS_REPLY_LENGTH_LIMIT,
  DEFAULT_REPLY_LENGTH_LIMIT,
  LS_THINKING_LEVEL,
  LS_REFUSAL_RETRY,
  LS_SAFETY_SETTINGS,
  LS_TEMPRATURE,
  LS_FONT_SIZE,
  LS_USER_PROFILE,
  LS_USER_PERSONAS,
  LS_ACTIVE_PERSONA_ID,
  LS_IMAGE_RESOLUTION,
  DEFAULT_IMAGE_RESOLUTION,
  LS_GEMINI_IMAGE_SIZE,
  DEFAULT_GEMINI_IMAGE_SIZE,
  LS_PORTRAIT_SAVE_SIZE,
  LS_PORTRAIT_RESIZE_ENABLED,
  DEFAULT_PORTRAIT_SAVE_SIZE,
  LS_IMAGE_MODEL,
  DEFAULT_IMAGE_MODEL,
  LS_VIDEO_MODEL,
  DEFAULT_VIDEO_MODEL,
  LS_IMAGE_GEN_PROMPT,
  DEFAULT_IMAGE_GEN_PROMPT,
  LS_USE_SD_WEBUI,
  LS_SD_WEBUI_API_URL,
  DEFAULT_SD_WEBUI_API_URL,
  LS_SD_WEBUI_BATCH_SIZE,
  DEFAULT_SD_WEBUI_BATCH_SIZE,
  LS_SD_WEBUI_REF_MODE,
  DEFAULT_SD_WEBUI_REF_MODE,
  LS_SD_WEBUI_DENOISING,
  DEFAULT_SD_WEBUI_DENOISING,
  LS_SD_WEBUI_CONTROLNET_MODEL,
  DEFAULT_SD_WEBUI_CONTROLNET_MODEL,
  LS_SD_WEBUI_MODELS,
  LS_SD_WEBUI_MODEL,
  DEFAULT_SD_WEBUI_MODEL,
  LS_COMPRESS_THRESHOLD,
  DEFAULT_COMPRESS_THRESHOLD,
  LS_HISTORY_KEEP_TOKENS,
  DEFAULT_HISTORY_KEEP_TOKENS,
  LS_CHAT_PROVIDER,
  DEFAULT_CHAT_PROVIDER,
  LS_IMAGE_PROVIDER,
  DEFAULT_IMAGE_PROVIDER,
  LS_OLLAMA_BASE_URL,
  DEFAULT_OLLAMA_BASE_URL,
  LS_EMOTION_PANEL_ENABLED,
  LS_ALWAYS_SHOW_INITIALS,
  LS_TEXTING_MODE,
  LS_RECAP_AFTER_DAYS,
  LS_SAMPLERS,
  LS_ROLEPLAY_STYLE,
  DEFAULT_ROLEPLAY_STYLE,
  LS_HELPER_PROVIDER,
  LS_HELPER_MODEL,
  LS_JOB_MODELS,
  LS_PICTURE_PROMPT_PROVIDER,
  LS_PICTURE_PROMPT_MODEL,
  LS_SHOW_NSFW_CHARACTERS,
  LS_PRIVACY,
  DEFAULT_PRIVACY,
  LS_EMOTION_POPUP_ENABLED,
  LS_EMOTION_POPUP_DURATION,
  DEFAULT_EMOTION_POPUP_DURATION,
  models,
} from '../utils/constants';
import { AISafetySettings, PrivacySettings, RoleplayStyle, SamplerSettings, UserProfile } from '../types';
import { RootState } from '../store/store';

const getStoredValue = <T>(key: string, defaultValue: T): T => {
  try {
    const val = localStorage.getItem(key);
    return val ? JSON.parse(val) : defaultValue;
  } catch {
    return defaultValue;
  }
};

const generatePersonaId = () => `persona_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

// Migrates the old single { name, bio } LS_USER_PROFILE object (if present
// and no personas array has been saved yet) into a one-item personas array,
// so upgrading users don't lose the persona they already set up.
const loadInitialPersonas = (): UserProfile[] => {
  const stored = getStoredValue<UserProfile[] | null>(LS_USER_PERSONAS, null);
  if (stored && stored.length > 0) return stored;
  const legacy = getStoredValue<{ name: string; bio: string } | null>(LS_USER_PROFILE, null);
  if (legacy && (legacy.name || legacy.bio)) {
    return [{ id: generatePersonaId(), name: legacy.name || '', bio: legacy.bio || '' }];
  }
  return [];
};

export interface SettingsState {
  personas: UserProfile[];
  activePersonaId: string;
  chatProvider: string;
  imageProvider: string;
  ollamaBaseUrl: string;
  selectedModel: string;
  imageModel: string;
  videoModel: string;
  imageGenPrompt: string;
  useSdWebui: boolean;
  sdWebuiApiUrl: string;
  sdWebuiBatchSize: number;
  sdWebuiRefMode: string;
  sdWebuiDenoising: number;
  sdWebuiControlnetModel: string;
  sdWebuiModels: { title: string; model_name: string }[];
  sdWebuiModel: string;
  maxOutputTokens: number;
  replyLengthLimit: number;
  thinkingLevel: ThinkingLevel; // how much a thinking model may think before replying
  refusalRetry: boolean; // a refused or blocked reply is asked for once more
  compressThreshold: number;
  historyKeepTokens: number; // recent chat kept word for word; older is summarised
  maxChatLength: number;
  temperature: number;
  samplers: SamplerSettings;
  roleplayStyle: RoleplayStyle;
  // Optional separate provider/model for background calls (memory
  // extraction, history compression). "" = use the main chat model.
  helperProvider: string;
  helperModel: string;
  // Models per job (#288): which model does memory, summaries and the other
  // helper work. Unset = the background model (the chat model's cheaper one
  // when no background model is set), as before.
  jobModels: JobModels;
  // Optional model that writes chat pictures' prompts from a short brief of
  // the scene (sceneBrief.ts) instead of the chat model reading the whole
  // chat. "" = the chat model, as before; "helper" = the background model.
  picturePromptProvider: string;
  picturePromptModel: string;
  showNsfwCharacters: boolean; // list NSFW characters in the gallery and new-chat picker
  privacy: PrivacySettings;
  safetySettings: AISafetySettings;
  fontSize: string;
  imageResolution: string;
  geminiImageSize: string;
  portraitSaveSize: string;
  portraitResizeEnabled: boolean;
  emotionPanelEnabled: boolean;
  emotionPopupEnabled: boolean;
  emotionPopupDuration: number;
  alwaysShowInitials: boolean;
  // Texting mode (#6): replies as several bubbles, revealed with typing pauses.
  textingMode: boolean;
  // "Previously on..." after this many days away (#46); 0 = off.
  recapAfterDays: number;
}

const initialPersonas = loadInitialPersonas();

const initialState: SettingsState = {
  personas: initialPersonas,
  activePersonaId: localStorage.getItem(LS_ACTIVE_PERSONA_ID) || initialPersonas[0]?.id || '',
  chatProvider: localStorage.getItem(LS_CHAT_PROVIDER) || DEFAULT_CHAT_PROVIDER,
  // Migrates the old useSdWebui boolean into the new imageProvider choice for
  // existing users who never saw an explicit provider picker before.
  imageProvider:
    localStorage.getItem(LS_IMAGE_PROVIDER) ||
    (localStorage.getItem(LS_USE_SD_WEBUI) === 'true' ? 'sdwebui' : DEFAULT_IMAGE_PROVIDER),
  ollamaBaseUrl: localStorage.getItem(LS_OLLAMA_BASE_URL) || DEFAULT_OLLAMA_BASE_URL,
  selectedModel: localStorage.getItem(LS_AI_MODEL) || models[0],
  imageModel: localStorage.getItem(LS_IMAGE_MODEL) || DEFAULT_IMAGE_MODEL,
  videoModel: localStorage.getItem(LS_VIDEO_MODEL) || DEFAULT_VIDEO_MODEL,
  imageGenPrompt: localStorage.getItem(LS_IMAGE_GEN_PROMPT) || DEFAULT_IMAGE_GEN_PROMPT,
  useSdWebui: localStorage.getItem(LS_USE_SD_WEBUI) === 'true',
  sdWebuiApiUrl: localStorage.getItem(LS_SD_WEBUI_API_URL) || DEFAULT_SD_WEBUI_API_URL,
  sdWebuiBatchSize: parseInt(localStorage.getItem(LS_SD_WEBUI_BATCH_SIZE) || '1', 10) || DEFAULT_SD_WEBUI_BATCH_SIZE,
  sdWebuiRefMode: localStorage.getItem(LS_SD_WEBUI_REF_MODE) || DEFAULT_SD_WEBUI_REF_MODE,
  sdWebuiDenoising: parseFloat(localStorage.getItem(LS_SD_WEBUI_DENOISING) || String(DEFAULT_SD_WEBUI_DENOISING)),
  sdWebuiControlnetModel: localStorage.getItem(LS_SD_WEBUI_CONTROLNET_MODEL) || DEFAULT_SD_WEBUI_CONTROLNET_MODEL,
  sdWebuiModels: getStoredValue(LS_SD_WEBUI_MODELS, []),
  sdWebuiModel: localStorage.getItem(LS_SD_WEBUI_MODEL) || DEFAULT_SD_WEBUI_MODEL,
  maxOutputTokens: getStoredValue(LS_MAX_OUTPUT_TOKENS, DEFAULT_OUTPUT_TOKENS),
  replyLengthLimit: getStoredValue(LS_REPLY_LENGTH_LIMIT, DEFAULT_REPLY_LENGTH_LIMIT),
  refusalRetry: getStoredValue(LS_REFUSAL_RETRY, true),
  thinkingLevel: THINKING_LEVELS.includes(getStoredValue<ThinkingLevel>(LS_THINKING_LEVEL, DEFAULT_THINKING_LEVEL)) ? getStoredValue<ThinkingLevel>(LS_THINKING_LEVEL, DEFAULT_THINKING_LEVEL) : DEFAULT_THINKING_LEVEL,
  compressThreshold: getStoredValue(LS_COMPRESS_THRESHOLD, DEFAULT_COMPRESS_THRESHOLD),
  historyKeepTokens: getStoredValue(LS_HISTORY_KEEP_TOKENS, DEFAULT_HISTORY_KEEP_TOKENS),
  maxChatLength: getStoredValue(LS_MAX_CHAT_LENGTH, DEFAULT_CHAT_LENGTH),
  temperature: getStoredValue(LS_TEMPRATURE, DEFAULT_TEMPRATURE),
  samplers: getStoredValue<SamplerSettings>(LS_SAMPLERS, {}) || {},
  roleplayStyle: { ...DEFAULT_ROLEPLAY_STYLE, ...getStoredValue<Partial<RoleplayStyle>>(LS_ROLEPLAY_STYLE, {}) },
  helperProvider: localStorage.getItem(LS_HELPER_PROVIDER) || "",
  helperModel: localStorage.getItem(LS_HELPER_MODEL) || "",
  jobModels: getStoredValue<JobModels>(LS_JOB_MODELS, {}),
  picturePromptProvider: localStorage.getItem(LS_PICTURE_PROMPT_PROVIDER) || "",
  picturePromptModel: localStorage.getItem(LS_PICTURE_PROMPT_MODEL) || "",
  showNsfwCharacters: localStorage.getItem(LS_SHOW_NSFW_CHARACTERS) !== "false",
  privacy: { ...DEFAULT_PRIVACY, ...getStoredValue<Partial<PrivacySettings>>(LS_PRIVACY, {}) },
  safetySettings: getStoredValue(LS_SAFETY_SETTINGS, DEFAULT_SAFETY_SETTINGS as unknown as AISafetySettings),
  fontSize: localStorage.getItem(LS_FONT_SIZE) || '16px',
  imageResolution: localStorage.getItem(LS_IMAGE_RESOLUTION) || DEFAULT_IMAGE_RESOLUTION,
  geminiImageSize: localStorage.getItem(LS_GEMINI_IMAGE_SIZE) || DEFAULT_GEMINI_IMAGE_SIZE,
  portraitSaveSize: localStorage.getItem(LS_PORTRAIT_SAVE_SIZE) || DEFAULT_PORTRAIT_SAVE_SIZE,
  portraitResizeEnabled: localStorage.getItem(LS_PORTRAIT_RESIZE_ENABLED) !== 'false',
  emotionPanelEnabled: localStorage.getItem(LS_EMOTION_PANEL_ENABLED) !== 'false',
  emotionPopupEnabled: localStorage.getItem(LS_EMOTION_POPUP_ENABLED) !== 'false',
  emotionPopupDuration: getStoredValue(LS_EMOTION_POPUP_DURATION, DEFAULT_EMOTION_POPUP_DURATION),
  alwaysShowInitials: localStorage.getItem(LS_ALWAYS_SHOW_INITIALS) === 'true',
  textingMode: localStorage.getItem(LS_TEXTING_MODE) === 'true',
  recapAfterDays: getStoredValue<number>(LS_RECAP_AFTER_DAYS, 3),
};

// Background jobs and the model each uses (#288).
export type HelperJob = "memory" | "summaries" | "helpers";
export type JobModelChoice = "background" | "chat";
export type JobModels = Partial<Record<HelperJob, JobModelChoice>>;

// Settings that backups carry as fields (2026-12-17): providers, models,
// the picture setup, addresses and privacy, which the older per-key export
// left out. Never API keys or the PIN, which aren't in this state at all.
export const BACKUP_FIELDS = [
  "chatProvider", "imageProvider", "ollamaBaseUrl", "imageModel", "videoModel", "imageGenPrompt",
  "useSdWebui", "sdWebuiApiUrl", "sdWebuiBatchSize", "sdWebuiRefMode", "sdWebuiDenoising", "sdWebuiControlnetModel", "sdWebuiModel",
  "helperProvider", "helperModel", "jobModels", "picturePromptProvider", "picturePromptModel",
  "showNsfwCharacters", "privacy", "geminiImageSize",
] as const satisfies readonly (keyof SettingsState)[];
export const BACKUP_SETTINGS_KEY = "settings_fields";

// What sync carries between computers (#275): the model setup, not keys,
// addresses, privacy or the PIN, which stay each computer's own.
export const SYNCED_SETTINGS = [
  "chatProvider", "selectedModel", "temperature", "imageProvider", "imageModel", "videoModel", "imageGenPrompt",
  "helperProvider", "helperModel", "jobModels", "picturePromptProvider", "picturePromptModel", "geminiImageSize",
] as const satisfies readonly (keyof SettingsState)[];

const settingsSlice = createSlice({
  name: 'settings',
  initialState,
  reducers: {
    addPersona: (state, action: PayloadAction<Omit<UserProfile, 'id'>>) => {
      const persona: UserProfile = { ...action.payload, id: generatePersonaId() };
      state.personas.push(persona);
      if (!state.activePersonaId) state.activePersonaId = persona.id;
    },
    updatePersona: (state, action: PayloadAction<UserProfile>) => {
      const i = state.personas.findIndex((p) => p.id === action.payload.id);
      if (i !== -1) state.personas[i] = action.payload;
    },
    deletePersona: (state, action: PayloadAction<string>) => {
      state.personas = state.personas.filter((p) => p.id !== action.payload);
      if (state.activePersonaId === action.payload) {
        state.activePersonaId = state.personas[0]?.id || '';
      }
    },
    setActivePersonaId: (state, action: PayloadAction<string>) => {
      state.activePersonaId = action.payload;
    },
    // Bulk-replaces the whole personas array - used by settings import/restore.
    // Entries missing an id (e.g. from a legacy single-profile import) get one
    // generated; if the current active id no longer exists, falls back to the
    // first persona.
    setPersonas: (state, action: PayloadAction<UserProfile[]>) => {
      state.personas = action.payload.map((p) => (p.id ? p : { ...p, id: generatePersonaId() }));
      if (!state.personas.find((p) => p.id === state.activePersonaId)) {
        state.activePersonaId = state.personas[0]?.id || '';
      }
    },
    setChatProvider: (state, action: PayloadAction<string>) => {
      state.chatProvider = action.payload;
    },
    setImageProvider: (state, action: PayloadAction<string>) => {
      state.imageProvider = action.payload;
      // Keep the legacy boolean in sync so any remaining reader of it
      // (imports/exports, older code paths) still sees a consistent value.
      state.useSdWebui = action.payload === 'sdwebui';
    },
    setOllamaBaseUrl: (state, action: PayloadAction<string>) => {
      state.ollamaBaseUrl = action.payload;
    },
    setSelectedModel: (state, action: PayloadAction<string>) => {
      state.selectedModel = action.payload;
    },
    setImageModel: (state, action: PayloadAction<string>) => {
      state.imageModel = action.payload;
    },
    setVideoModel: (state, action: PayloadAction<string>) => {
      state.videoModel = action.payload;
    },
    setImageGenPrompt: (state, action: PayloadAction<string>) => {
      state.imageGenPrompt = action.payload;
    },
    setUseSdWebui: (state, action: PayloadAction<boolean>) => {
      state.useSdWebui = action.payload;
    },
    setSdWebuiApiUrl: (state, action: PayloadAction<string>) => {
      state.sdWebuiApiUrl = action.payload;
    },
    setSdWebuiBatchSize: (state, action: PayloadAction<number>) => {
      state.sdWebuiBatchSize = action.payload;
    },
    setSdWebuiRefMode: (state, action: PayloadAction<string>) => {
      state.sdWebuiRefMode = action.payload;
    },
    setSdWebuiDenoising: (state, action: PayloadAction<number>) => {
      state.sdWebuiDenoising = action.payload;
    },
    setSdWebuiControlnetModel: (state, action: PayloadAction<string>) => {
      state.sdWebuiControlnetModel = action.payload;
    },
    setSdWebuiModels: (state, action: PayloadAction<{ title: string; model_name: string }[]>) => {
      state.sdWebuiModels = action.payload;
    },
    setSdWebuiModel: (state, action: PayloadAction<string>) => {
      state.sdWebuiModel = action.payload;
    },
    setMaxOutputTokens: (state, action: PayloadAction<number>) => {
      state.maxOutputTokens = action.payload;
    },
    setReplyLengthLimit: (state, action: PayloadAction<number>) => {
      state.replyLengthLimit = action.payload;
    },
    setThinkingLevel: (state, action: PayloadAction<ThinkingLevel>) => {
      state.thinkingLevel = action.payload;
    },
    setRefusalRetry: (state, action: PayloadAction<boolean>) => {
      state.refusalRetry = action.payload;
    },
    // A restore puts back only the listed fields, each only when its type
    // matches what's there, so an odd or old file can't break the state.
    restoreSettingsFields: (state, action: PayloadAction<Record<string, unknown>>) => {
      const target = state as unknown as Record<string, unknown>;
      for (const field of BACKUP_FIELDS) {
        const value = action.payload?.[field];
        if (value === undefined || value === null || typeof value !== typeof target[field]) continue;
        target[field] = typeof value === "object" ? { ...(target[field] as object), ...(value as object) } : value;
      }
    },
    setHistoryKeepTokens: (state, action: PayloadAction<number>) => {
      state.historyKeepTokens = action.payload;
    },
    setCompressThreshold: (state, action: PayloadAction<number>) => {
      state.compressThreshold = action.payload;
    },
    setMaxChatLength: (state, action: PayloadAction<number>) => {
      state.maxChatLength = action.payload;
    },
    setTemperature: (state, action: PayloadAction<number>) => {
      state.temperature = action.payload;
    },
    setSamplers: (state, action: PayloadAction<SamplerSettings>) => {
      state.samplers = action.payload;
    },
    setRoleplayStyle: (state, action: PayloadAction<RoleplayStyle>) => {
      state.roleplayStyle = action.payload;
    },
    setPrivacy: (state, action: PayloadAction<PrivacySettings>) => {
      state.privacy = action.payload;
    },
    setShowNsfwCharacters: (state, action: PayloadAction<boolean>) => {
      state.showNsfwCharacters = action.payload;
    },
    setHelperModel: (state, action: PayloadAction<{ provider: string; model: string }>) => {
      state.helperProvider = action.payload.provider;
      state.helperModel = action.payload.model;
    },
    setJobModel: (state, action: PayloadAction<{ job: HelperJob; model: JobModelChoice }>) => {
      if (action.payload.model === "background") delete state.jobModels[action.payload.job];
      else state.jobModels = { ...state.jobModels, [action.payload.job]: action.payload.model };
    },
    setPicturePromptModel: (state, action: PayloadAction<{ provider: string; model: string }>) => {
      state.picturePromptProvider = action.payload.provider;
      state.picturePromptModel = action.payload.model;
    },
    setSafetySettings: (state, action: PayloadAction<AISafetySettings>) => {
      state.safetySettings = action.payload;
    },
    setFontSize: (state, action: PayloadAction<string>) => {
      state.fontSize = action.payload;
    },
    setImageResolution: (state, action: PayloadAction<string>) => {
      state.imageResolution = action.payload;
    },
    setGeminiImageSize: (state, action: PayloadAction<string>) => {
      state.geminiImageSize = action.payload;
    },
    setPortraitSaveSize: (state, action: PayloadAction<string>) => {
      state.portraitSaveSize = action.payload;
    },
    setPortraitResizeEnabled: (state, action: PayloadAction<boolean>) => {
      state.portraitResizeEnabled = action.payload;
    },
    setEmotionPanelEnabled: (state, action: PayloadAction<boolean>) => {
      state.emotionPanelEnabled = action.payload;
    },
    setEmotionPopupEnabled: (state, action: PayloadAction<boolean>) => {
      state.emotionPopupEnabled = action.payload;
    },
    setEmotionPopupDuration: (state, action: PayloadAction<number>) => {
      state.emotionPopupDuration = action.payload;
    },
    setAlwaysShowInitials: (state, action: PayloadAction<boolean>) => {
      state.alwaysShowInitials = action.payload;
    },
    setTextingMode: (state, action: PayloadAction<boolean>) => {
      state.textingMode = action.payload;
    },
    setRecapAfterDays: (state, action: PayloadAction<number>) => {
      state.recapAfterDays = action.payload;
    },
  },
});

export const {
  addPersona,
  updatePersona,
  deletePersona,
  setActivePersonaId,
  setPersonas,
  setChatProvider,
  setImageProvider,
  setOllamaBaseUrl,
  setSelectedModel,
  setImageModel,
  setVideoModel,
  setImageGenPrompt,
  setUseSdWebui,
  setSdWebuiApiUrl,
  setSdWebuiBatchSize,
  setSdWebuiRefMode,
  setSdWebuiDenoising,
  setSdWebuiControlnetModel,
  setSdWebuiModels,
  setSdWebuiModel,
  setMaxOutputTokens,
  setReplyLengthLimit,
  setThinkingLevel,
  setRefusalRetry,
  restoreSettingsFields,
  setCompressThreshold,
  setHistoryKeepTokens,
  setMaxChatLength,
  setTemperature,
  setSamplers,
  setRoleplayStyle,
  setHelperModel,
  setJobModel,
  setPicturePromptModel,
  setShowNsfwCharacters,
  setPrivacy,
  setSafetySettings,
  setFontSize,
  setImageResolution,
  setGeminiImageSize,
  setPortraitSaveSize,
  setPortraitResizeEnabled,
  setEmotionPanelEnabled,
  setEmotionPopupEnabled,
  setEmotionPopupDuration,
  setAlwaysShowInitials,
  setTextingMode,
  setRecapAfterDays,
} = settingsSlice.actions;

// The persona characters actually see: the active one, falling back to the
// first persona if activePersonaId somehow points at nothing (stale id).
export const selectActivePersona = (state: RootState): UserProfile | undefined =>
  state.settings.personas.find((p) => p.id === state.settings.activePersonaId) || state.settings.personas[0];

export default settingsSlice.reducer;
