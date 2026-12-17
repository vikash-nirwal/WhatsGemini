import { configureStore } from "@reduxjs/toolkit";
import chatReducer from "../features/chatSlice";
import characterReducer from "../features/characterSlice";
import worldReducer from "../features/worldSlice";
import adventureReducer from "../features/adventureSlice";
import aiReducer from "../features/aiSlice";
import settingsReducer from "../features/settingsSlice";
import myStatusReducer from "../features/myStatusSlice";
import channelReducer from "../features/channelSlice";
import tasksReducer from "../features/tasks/tasksSlice";
import {
  LS_AI_MODEL,
  LS_MAX_CHAT_LENGTH,
  LS_MAX_OUTPUT_TOKENS,
  LS_REPLY_LENGTH_LIMIT,
  LS_THINKING_LEVEL,
  LS_REFUSAL_RETRY,
  LS_SAFETY_SETTINGS,
  LS_TEMPRATURE,
  LS_FONT_SIZE,
  LS_USER_PERSONAS,
  LS_ACTIVE_PERSONA_ID,
  LS_IMAGE_RESOLUTION,
  LS_GEMINI_IMAGE_SIZE,
  LS_PORTRAIT_SAVE_SIZE,
  LS_PORTRAIT_RESIZE_ENABLED,
  LS_IMAGE_MODEL,
  LS_VIDEO_MODEL,
  LS_IMAGE_GEN_PROMPT,
  LS_USE_SD_WEBUI,
  LS_SD_WEBUI_API_URL,
  LS_SD_WEBUI_BATCH_SIZE,
  LS_SD_WEBUI_REF_MODE,
  LS_SD_WEBUI_DENOISING,
  LS_SD_WEBUI_CONTROLNET_MODEL,
  LS_SD_WEBUI_MODELS,
  LS_SD_WEBUI_MODEL,
  LS_COMPRESS_THRESHOLD,
  LS_HISTORY_KEEP_TOKENS,
  LS_CHAT_PROVIDER,
  LS_IMAGE_PROVIDER,
  LS_OLLAMA_BASE_URL,
  LS_EMOTION_PANEL_ENABLED,
  LS_EMOTION_POPUP_ENABLED,
  LS_EMOTION_POPUP_DURATION,
  LS_ALWAYS_SHOW_INITIALS,
  LS_TEXTING_MODE,
  LS_RECAP_AFTER_DAYS,
  LS_SAMPLERS,
  LS_ROLEPLAY_STYLE,
  LS_HELPER_PROVIDER,
  LS_HELPER_MODEL,
  LS_JOB_MODELS,
  LS_PICTURE_PROMPT_PROVIDER,
  LS_PICTURE_PROMPT_MODEL,
  LS_SHOW_NSFW_CHARACTERS,
  LS_PRIVACY,
} from "../utils/constants";

// Configure Redux Store
export const store = configureStore({
  reducer: {
    chat: chatReducer,
    character: characterReducer,
    world: worldReducer,
    adventure: adventureReducer,
    ai: aiReducer,
    settings: settingsReducer,
    myStatus: myStatusReducer,
    channels: channelReducer,
    tasks: tasksReducer,
  },
  devTools: process.env.NODE_ENV !== "production", // Enable Redux DevTools in development
});

// Infer the `RootState` and `AppDispatch` types from the store itself
export type RootState = ReturnType<typeof store.getState>;
export type AppDispatch = typeof store.dispatch;

// Subscribe to store changes to sync settings to localStorage
store.subscribe(() => {
  const state = store.getState().settings;
  localStorage.setItem(LS_USER_PERSONAS, JSON.stringify(state.personas));
  localStorage.setItem(LS_ACTIVE_PERSONA_ID, state.activePersonaId);
  localStorage.setItem(LS_CHAT_PROVIDER, state.chatProvider);
  localStorage.setItem(LS_IMAGE_PROVIDER, state.imageProvider);
  localStorage.setItem(LS_OLLAMA_BASE_URL, state.ollamaBaseUrl);
  localStorage.setItem(LS_AI_MODEL, state.selectedModel);
  localStorage.setItem(LS_IMAGE_MODEL, state.imageModel);
  localStorage.setItem(LS_VIDEO_MODEL, state.videoModel);
  localStorage.setItem(LS_IMAGE_GEN_PROMPT, state.imageGenPrompt);
  localStorage.setItem(LS_USE_SD_WEBUI, state.useSdWebui.toString());
  localStorage.setItem(LS_SD_WEBUI_API_URL, state.sdWebuiApiUrl);
  localStorage.setItem(LS_SD_WEBUI_BATCH_SIZE, state.sdWebuiBatchSize.toString());
  localStorage.setItem(LS_SD_WEBUI_REF_MODE, state.sdWebuiRefMode);
  localStorage.setItem(LS_SD_WEBUI_DENOISING, state.sdWebuiDenoising.toString());
  localStorage.setItem(LS_SD_WEBUI_CONTROLNET_MODEL, state.sdWebuiControlnetModel);
  localStorage.setItem(LS_SD_WEBUI_MODELS, JSON.stringify(state.sdWebuiModels));
  localStorage.setItem(LS_SD_WEBUI_MODEL, state.sdWebuiModel);
  localStorage.setItem(LS_MAX_OUTPUT_TOKENS, JSON.stringify(state.maxOutputTokens));
  localStorage.setItem(LS_REPLY_LENGTH_LIMIT, JSON.stringify(state.replyLengthLimit));
  localStorage.setItem(LS_THINKING_LEVEL, JSON.stringify(state.thinkingLevel));
  localStorage.setItem(LS_REFUSAL_RETRY, JSON.stringify(state.refusalRetry));
  localStorage.setItem(LS_COMPRESS_THRESHOLD, JSON.stringify(state.compressThreshold));
  localStorage.setItem(LS_HISTORY_KEEP_TOKENS, JSON.stringify(state.historyKeepTokens));
  localStorage.setItem(LS_MAX_CHAT_LENGTH, JSON.stringify(state.maxChatLength));
  localStorage.setItem(LS_TEMPRATURE, JSON.stringify(state.temperature));
  localStorage.setItem(LS_SAMPLERS, JSON.stringify(state.samplers));
  localStorage.setItem(LS_ROLEPLAY_STYLE, JSON.stringify(state.roleplayStyle));
  localStorage.setItem(LS_HELPER_PROVIDER, state.helperProvider);
  localStorage.setItem(LS_HELPER_MODEL, state.helperModel);
  localStorage.setItem(LS_JOB_MODELS, JSON.stringify(state.jobModels));
  localStorage.setItem(LS_PICTURE_PROMPT_PROVIDER, state.picturePromptProvider);
  localStorage.setItem(LS_PICTURE_PROMPT_MODEL, state.picturePromptModel);
  localStorage.setItem(LS_SHOW_NSFW_CHARACTERS, String(state.showNsfwCharacters));
  localStorage.setItem(LS_PRIVACY, JSON.stringify(state.privacy));
  localStorage.setItem(LS_SAFETY_SETTINGS, JSON.stringify(state.safetySettings));
  localStorage.setItem(LS_FONT_SIZE, state.fontSize);
  localStorage.setItem(LS_IMAGE_RESOLUTION, state.imageResolution);
  localStorage.setItem(LS_GEMINI_IMAGE_SIZE, state.geminiImageSize);
  localStorage.setItem(LS_PORTRAIT_SAVE_SIZE, state.portraitSaveSize);
  localStorage.setItem(LS_PORTRAIT_RESIZE_ENABLED, state.portraitResizeEnabled.toString());
  localStorage.setItem(LS_EMOTION_PANEL_ENABLED, state.emotionPanelEnabled.toString());
  localStorage.setItem(LS_EMOTION_POPUP_ENABLED, state.emotionPopupEnabled.toString());
  localStorage.setItem(LS_EMOTION_POPUP_DURATION, JSON.stringify(state.emotionPopupDuration));
  localStorage.setItem(LS_ALWAYS_SHOW_INITIALS, state.alwaysShowInitials.toString());
  localStorage.setItem(LS_TEXTING_MODE, state.textingMode.toString());
  localStorage.setItem(LS_RECAP_AFTER_DAYS, String(state.recapAfterDays));
});

// Debug Logging (Only in Development)
// Chats/characters can carry embedded base64 image data, so log their sizes
// instead of full contents - dumping that on every action floods devtools
// and can noticeably slow the page down during active image generation.
if (process.env.NODE_ENV === "development") {
  store.subscribe(() => {
    const state = store.getState();
    console.debug("Updated Redux State:", {
      ...state,
      chat: { ...state.chat, chats: `${state.chat.chats.length} chat(s)` },
      character: { ...state.character, characters: `${state.character.characters.length} character(s)` },
      world: { ...state.world, worlds: `${state.world.worlds.length} world(s)` },
      adventure: { ...state.adventure, adventures: `${state.adventure.adventures.length} adventure(s)` },
    });
  });
}

export default store;
