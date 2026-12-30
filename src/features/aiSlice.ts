import { tagPurpose } from "./spending/tokenUsage";
import { framingFromWords, keepAskedFraming, keepAskedFramingInSet } from "./ai/utils/pictureFraming";
import { imageContextOf } from "./ai/utils/sceneBrief";
import { hinglishNote, needsRomanRetry, romanRetryNote } from "./chat/hinglish";
import { repliesGoCheap } from "./spending/spending";
import type { HelperJob } from "./settingsSlice";
import { extractInvite } from "./chat/invites";
import { buildToneRewritePrompt, cleanToneRewrite, looksBlocked } from "./ai/utils/imageTone";
import { buildWorldBrief, withWorldBrief } from "./world/worldBrief";
import { backgroundAllowed, countBackgroundCall, featureOn } from "./world/worldPrefs";
import { cachedTimeline } from "./world/timeline";
import { onDeviceModel } from "./life/onDevice";
import { extractSticker } from "./character/stickers";
import { extractBlockTags } from "./chat/blocking";
import { ActivityEntry, logActivity } from "./life/activityLog";
import { estimateCallCost, isFreeProvider } from "./spending/spending";
import { createSlice, createAsyncThunk, PayloadAction } from "@reduxjs/toolkit";
import { performChatCompression, buildValidHistory, buildAutoCompressedMessages, truncateHistory, splitTrailingUserMessages, formatTranscript, TranscriptNames, summarizeConversation, parseChapterReply, CHAPTER_INSTRUCTIONS } from "./ai/utils/chatHistoryUtils";
import { AI, getModelPricing, estimateUsageCost, CHEAP_BACKGROUND_MODELS, ART_STYLE_CLAUSES, DEFAULT_ART_STYLE } from "../utils/constants";
import { buildStopSequences } from "./ai/utils/stopSequences";
import { getProviderApiKey, getOllamaBaseUrl, getWanBaseUrl } from "./ai/utils/settings";
import { extractAndSaveBase64ImagesLocally, stripLeakedBase64 } from "./ai/utils/apiUtils";
import { buildSceneBrief, pictureReplyNote } from "./ai/utils/sceneBrief";
import { extractSendPicture, PICTURE_SEND_NOTE } from "./chat/ownPictures";
import { composeFromSceneBrief, composeImagePrompt, deriveImagePrompt, generateImage, rewordForTarget, IMAGE_PROMPT_REFUSED_MESSAGE, IMAGE_PROMPT_REFUSED_WARNING, ImagePromptRefusedError, RoomReferenceCharacter } from "./ai/utils/imageGeneration";
import { ImagePromptTarget, resolveImagePromptTarget, TargetInput } from "./ai/utils/imagePromptGuide";
import { startImageProgress } from "./ai/imageProgress";
import { comfyuiAdapter } from "./ai/providers/comfyuiAdapter";
import { imageDimensions } from "./ai/comfyui/imageSize";
import { changePromptRequest, editInstruction, parseChangedPrompt } from "./ai/utils/pictureChange";
import { OUTFIT_PICTURE_NOTE, outfitPictureFor, withOutfitPicture } from "./ai/utils/outfitPicture";
import { pictureCheckFailure, pictureCheckPrompt, pictureRedrawnNote } from "./ai/comfyui/pictureCheck";
import type { ComfyDrawRequest } from "./ai/providers/types";
import { kindLookup, nameLabels, withoutNames } from "./ai/utils/hideNames";
import { generateVideo } from "./ai/utils/videoGeneration";
import { extractEmotionTag } from "./ai/utils/emotionUtils";
import { extractCorrection, extractReactionTag, extractThoughts } from "./ai/utils/messageTags";
import { extractSecretTag } from "./character/secrets";
import { extractStoryTags, hasStoryTags, StoryTags } from "./chat/storyTags";
import { splitChoiceMoment } from "./chat/choiceMoments";
import { buildRecapPrompt, cleanRecap, latestStorySummary, recentForRecap } from "./chat/recap";
import { extractBeatTag } from "./chat/storyScript";
import { extractForward, extractReplyQuote } from "./chat/replyQuotes";
import { extractGroupName, extractPoll } from "./chat/groupLife";
import { extractContact } from "./chat/sharedContacts";
import { extractGameOverTag, GameOutcome } from "./chat/miniGames";
import { extractStateBlock } from "./chat/sceneState";
import { buildBackdropPrompt } from "./chat/backdrop";
import { buildMapPrompt } from "./world/worldMap";
import { modelSeesImages } from "./ai/vision";
import { appendCharacterImages } from "./ai/utils/imageProcessing";
import type { NormalizedImage } from "./ai/types";

import { extractMemoryChanges } from "./ai/utils/memoryExtraction";
import { looksLikePromptRefusal, looksLikeRefusal, refusalRetryNote } from "./ai/utils/refusal";
import { describeEmptyReply } from "./ai/utils/emptyReply";
import { imageSafetyFor } from "./ai/utils/imageSafety";
import { buildCalibrationPrompt, cleanCalibrationRules } from "./ai/utils/imageCalibration";
import { imageSetupFor } from "./ai/imagePresets";
import { allAdults } from "./character/contentRating";
import { adultBySceneOn, hasAdultWorkflow, loadComfySettings, parseSeed } from "./ai/comfyui/settings";
import { decideWorkflow, PictureWorkflowChoice, SceneRating, WorkflowDecision } from "./ai/comfyui/sceneRating";
import { CHAT_PROVIDERS, IMAGE_PROVIDERS, VIDEO_PROVIDERS } from "./ai/providers/registry";
import { ContentBlockedError, ProviderRuntimeConfig } from "./ai/providers/types";
import { backgroundAdapter } from "./ai/backgroundAdapter";
import { ChatMessage, UsageInfo } from "./ai/types";
import { RootState } from "../store/store";
import { SDImageParams, Message, ArtStyle, AdventureChoice, Character, ContentRating, UserProfile, World, DiaryEntry, LocalImageSettings, SceneState, PictureKind, ImageShot, StoryCastMember } from "../types";
import { buildBackgroundInstruction } from "./ai/utils/promptComposition";
import { shotsFor } from "./ai/utils/pictureSeries";
import { buildDiaryPrompt, cleanDiaryEntry } from "./ai/utils/diary";
import { buildAdventureSceneImageInstruction, findCastInNarration } from "./ai/utils/adventurePrompt";
import { insertCompressionSummary, fetchChatById, incrementChatUsage } from "./chatSlice";
import { dbService } from "../services/dbService";
import { runBackgroundCompression } from "./chat/backgroundCompression";
import { resolveTurnModel } from "./ai/modelResolution";
import { AppearanceLock, appearanceLocksFor, applyAppearanceLocks, buildAppearanceLockInstruction, lockedLookFor } from "./ai/utils/appearanceLock";
import { insertAdventureCompressionSummary } from "./adventureSlice";
import { recordReply, ReplyKind } from "./ai/replyLog";
import { enabledGroups, loadToolSettings } from "./tools/toolSettings";
import { buildToolResultNote, buildToolSection, commandsFor, parseToolCall, stripToolTags } from "./tools/toolTag";
import { runTool } from "./tools/runTool";
import type { ToolUse } from "../types";

// Tools for characters (#266): the most tool calls one reply may make, so a
// model that keeps asking can't run up calls.
const MAX_TOOL_CALLS = 2;

// What a vision-capable helper writes about a photo the chat model can't see.
const PHOTO_DESCRIPTION_PROMPT =
  "Describe this photo for someone who can't see it, in 2 to 4 plain sentences: who or what is in it, what's happening, the setting, and any text in it. Facts only, no guesses about identity.";

// A picture still to draw for a reply that's already shown (drawImage).
export interface PendingImage {
  prompt: string;
  params: SDImageParams;
  labels?: Record<string, string>;
  // The prompt writer's rating, for choosing ComfyUI's 18+ workflow.
  rating?: SceneRating;
  // A series of shots of the scene (2026-12-17), the first being `prompt`.
  shots?: ImageShot[];
  // The shots are frames of one move (#297), drawn to hold steadier.
  motion?: boolean;
}

// ComfyUI's 18+ workflow for one picture (comfyui/sceneRating.ts), or
// undefined when there's none to choose, so nothing is noted on the message.
const workflowFor = (imageProviderId: string, { choice, adults, rating, prompt }: { choice?: PictureWorkflowChoice; adults?: boolean; rating?: SceneRating; prompt: string }): WorkflowDecision | undefined => {
  if (imageProviderId !== "comfyui") return undefined;
  const comfy = loadComfySettings();
  if (!hasAdultWorkflow(comfy)) return undefined;
  return decideWorkflow({ choice, autoOn: adultBySceneOn(comfy), hasAdultWorkflow: true, adults: Boolean(adults), rating, prompt });
};

// The model that writes picture prompts: the picture prompt model if one is
// set, otherwise the chat model.
const pictureWriterFor = async (settings: RootState["settings"]) =>
  (await resolvePicturePromptCall(settings)) || {
    providerId: settings.chatProvider,
    adapter: CHAT_PROVIDERS[settings.chatProvider] || CHAT_PROVIDERS.gemini,
    config: await resolveProviderConfig(settings.chatProvider, (CHAT_PROVIDERS[settings.chatProvider] || CHAT_PROVIDERS.gemini).capabilities.requiresBaseUrl),
    model: settings.selectedModel,
  };

// The prompt the workflow that draws gets (2026-12-17). Prompts are written
// for the normal workflow, before the rating picks the 18+ one; when that
// runs a model worded another way (Pony tags after FLUX prose), or one with
// notes of its own, the prompt is reworded for it. The saved prompt stays as
// written, so drawing it again with the normal workflow still fits.
const promptForWorkflow = async (
  settings: RootState["settings"],
  workflow: WorkflowDecision | undefined,
  prompt: string,
  targetInput: TargetInput,
  signal?: AbortSignal
): Promise<{ prompt: string; usage?: UsageInfo; providerId?: string; model?: string }> => {
  if (!workflow?.adult || targetInput.providerId !== "comfyui") return { prompt };
  const from = resolveImagePromptTarget(targetInput);
  const to = resolveImagePromptTarget({ ...targetInput, adultWorkflow: true });
  if (from.dialect === to.dialect && from.guide === to.guide) return { prompt };
  const writer = await pictureWriterFor(settings);
  // Only the 18+ workflow gets here, and it only runs for an all-adult chat.
  const out = await rewordForTarget(writer.adapter, writer.config, writer.model, { prompt, from, to, safetySettings: settings.safetySettings, signal, adult: true });
  // Rewording for the 18+ model dropped the angle at times (2026-12-22):
  // whatever framing the prompt had, it keeps.
  return { ...out, prompt: keepAskedFraming(out.prompt, prompt, to.tags), providerId: writer.providerId, model: writer.model };
};

// Whether the prompt writer is asked to rate the picture at all: only when
// the answer could change the workflow.
const ratingWanted = (imageProviderId: string, adults?: boolean): boolean =>
  imageProviderId === "comfyui" && Boolean(adults) && hasAdultWorkflow(loadComfySettings());

export interface GenerateAIResponseResult {
  text: string;
  pendingImage?: PendingImage;
  pictureKind?: PictureKind; // the kind of the reply's picture, when the brief wrote it (2026-12-16)
  // The text model wouldn't write the picture's prompt; you can write it.
  imageRefused?: boolean;
  tokenCount: number;
  costEstimate: number;
  imagePrompt: string;
  imageParams: SDImageParams;
  images?: string[];
  videoPrompt?: string;
  videos?: string[];
  emotion?: string;
  thoughts?: string;
  correction?: string; // language practice (#67): the fix for the user's last message
  choices?: AdventureChoice[]; // choice moments (#87): options offered at a turning point
  secretRevealed?: number; // secrets (#81): which revealable secret this reply told, from 1
  storyTags?: StoryTags; // upset, made up, a lie, a rumor raised (#97, #98, #100)
  reaction?: string; // the character's reaction to the message it answered (#11)
  beatDone?: boolean; // the story script's current beat was reached (#57)
  replyQuote?: string; // a [Re: ...] quote of one of your messages (#119)
  forward?: string; // something they forwarded, [Fwd: ...] (#123)
  groupName?: string; // a member renamed the group (#124)
  poll?: { question: string; options: string[] }; // a member started a poll (#124)
  contact?: { name: string; about: string }; // a shared contact card (#128)
  invite?: Message["invite"]; // an event invite (#134)
  sticker?: string; // a sticker's mood (#137)
  blocks?: boolean; // they blocked you (#133)
  patchedUp?: string; // a friend patched it up with whoever blocked you (#133)
  gameOver?: GameOutcome; // the mini-game ended, and who won (#52)
  sceneState?: Partial<SceneState>; // the scene's state as the reply left it (#9)
  toolsUsed?: ToolUse[]; // the tools this reply used, for the chips under it (#266)
  reminders?: { at: number; about: string }[]; // reminders it set (#268)
  photoDescription?: string; // what a helper model saw in the user's photo (#48)
  photoUnseen?: boolean; // nobody could see the user's photo (#48)
  isRefusal?: boolean;
}

// Resolves the runtime config (API key / base URL) a chat or image provider
// adapter needs to actually make a call. Ollama and Wan are the only
// providers with requiresBaseUrl set today, each with its own storage slot.
const resolveProviderConfig = async (providerId: string, requiresBaseUrl: boolean): Promise<ProviderRuntimeConfig> => ({
  apiKey: await getProviderApiKey(providerId),
  baseUrl: !requiresBaseUrl ? undefined : providerId === "wan" ? getWanBaseUrl() : getOllamaBaseUrl(),
});

// The adapter/config/model for background work (memory extraction, history
// compression): the separately configured helper model when one is set,
// otherwise the main chat model. Lets a user whose main provider filters
// mature content route these calls to one that doesn't, instead of having
// them fail silently.
//
// `cheap` (2026-12-17): bookkeeping that nobody reads as story (summaries,
// recaps, memory, reply suggestions) runs on the provider's cheap model
// when no helper model is set (CHEAP_BACKGROUND_MODELS). Writing you read,
// pictures and photos stay on the chat model.
// `notes` (2026-12-17): summaries, recaps and memory are framed as
// continuity notes on the user's story under the chat's content rule
// (buildBackgroundInstruction); undefined `rating` means no rule.
const resolveHelperCall = async (settings: RootState["settings"], { cheap = false, notes = false, rating, job }: { cheap?: boolean; notes?: boolean; rating?: ContentRating; job?: HelperJob } = {}) => {
  // Models per job (#288): a job set to "chat" uses the chat model as it is.
  const onChat = Boolean(job && settings.jobModels?.[job] === "chat");
  if (onChat) cheap = false;
  const useHelper = !onChat && Boolean(settings.helperProvider && settings.helperModel && CHAT_PROVIDERS[settings.helperProvider]);
  const providerId = useHelper ? settings.helperProvider : settings.chatProvider;
  const base = CHAT_PROVIDERS[providerId] || CHAT_PROVIDERS.gemini;
  const config = await resolveProviderConfig(providerId, base.capabilities.requiresBaseUrl);
  if (!config.apiKey && base.capabilities.requiresApiKey) {
    throw new Error(`No API key saved for ${providerId}. Add one in Settings.`);
  }
  const usual = useHelper ? settings.helperModel : settings.selectedModel;
  const cheapModel = cheap && !useHelper ? CHEAP_BACKGROUND_MODELS[providerId] : undefined;
  const model = cheapModel || usual;
  const background = { thinking: settings.thinkingLevel, safetySettings: settings.safetySettings, systemInstruction: notes ? buildBackgroundInstruction(rating) : undefined };
  return { providerId, adapter: backgroundAdapter(base, background, model !== usual ? { from: model, to: usual } : undefined), config, model };
};


// The picture prompt model (2026-12-11), when one is chosen: "helper" is the
// background model, anything else a provider with its own model id. None
// chosen, or one that isn't set up, means pictures go as before.
export const picturePromptChoice = (settings: Pick<RootState["settings"], "picturePromptProvider" | "picturePromptModel" | "helperProvider" | "helperModel">): { providerId: string; model: string } | undefined => {
  const p = settings.picturePromptProvider;
  if (!p) return undefined;
  if (p === "helper") {
    return settings.helperProvider && settings.helperModel && CHAT_PROVIDERS[settings.helperProvider] ? { providerId: settings.helperProvider, model: settings.helperModel } : undefined;
  }
  return CHAT_PROVIDERS[p] && settings.picturePromptModel.trim() ? { providerId: p, model: settings.picturePromptModel.trim() } : undefined;
};

const resolvePicturePromptCall = async (settings: RootState["settings"]) => {
  const choice = picturePromptChoice(settings);
  if (!choice) return undefined;
  const adapter = CHAT_PROVIDERS[choice.providerId];
  const config = await resolveProviderConfig(choice.providerId, adapter.capabilities.requiresBaseUrl);
  if (!config.apiKey && adapter.capabilities.requiresApiKey) {
    throw new Error(`The picture prompt model uses ${choice.providerId}, but no API key is saved for it. Add one in Settings.`);
  }
  return { providerId: choice.providerId, adapter, config, model: choice.model };
};

// Background calls about pictures (rewording, toning down, calibration):
// the picture prompt model when one is chosen, otherwise the helper.
const resolvePictureWriter = async (settings: RootState["settings"]) => (await resolvePicturePromptCall(settings)) || (await resolveHelperCall(settings));

// Portraits and backdrops start from a fixed English description, which the
// hosted models and FLUX read fine. Stable Diffusion models want tags, so for
// those the helper model rewrites it first; if that fails, the description
// goes as it is.
const rewordForTagModel = async (settings: RootState["settings"], target: ImagePromptTarget, description: string): Promise<string> => {
  if (!target.tags) return description;
  try {
    const helper = await resolvePictureWriter(settings);
    const { prompt } = await composeImagePrompt(helper.adapter, helper.config, helper.model, { target, scene: description, baseStyle: settings.imageGenPrompt, safetySettings: settings.safetySettings });
    return prompt;
  } catch {
    return description;
  }
};

// Toning down an image prompt (2026-10-27), on the helper model: the same
// picture at a stricter content level. Falls back to the prompt as it was.
const toneRewriter = (settings: RootState["settings"]) => async (prompt: string, level: 1 | 2 | 3): Promise<string> => {
  const helper = await resolvePictureWriter(settings);
  tagPurpose("picture-prompt");
  const result = await helper.adapter.generateOnce(buildToneRewritePrompt(prompt, level), helper.model, helper.config);
  return cleanToneRewrite(result.text, prompt);
};

// Async Thunk for generating AI response

// One signal that aborts when either does. AbortSignal.any isn't in every
// browser the app supports (Safari before 17.4).
const eitherSignal = (a: AbortSignal, b: AbortSignal): AbortSignal => {
  const both = new AbortController();
  const abort = () => both.abort();
  if (a.aborted || b.aborted) abort();
  a.addEventListener("abort", abort, { once: true });
  b.addEventListener("abort", abort, { once: true });
  return both.signal;
};

// The reply model once the daily cap says to save (#287): the background
// model when one is set, else the provider's cheap model, else unchanged.
const cheaperForCap = <T extends { provider: string; model: string }>(settings: RootState["settings"], turn: T, media: boolean): T => {
  if (media || !repliesGoCheap()) return turn;
  if (settings.helperProvider && settings.helperModel && CHAT_PROVIDERS[settings.helperProvider]) return { ...turn, provider: settings.helperProvider, model: settings.helperModel };
  const cheap = CHEAP_BACKGROUND_MODELS[turn.provider];
  return cheap ? { ...turn, model: cheap } : turn;
};

// Providers whose prompt cache matches the start of the prompt.
const PREFIX_CACHING = new Set(["deepseek", "anthropic", "gemini", "openai"]);
const HISTORY_CUT_STEP = 12;

export const generateAIResponse = createAsyncThunk(
  "ai/generateResponse",
  async ({ prompt, history = [], systemInstruction, postHistoryNote, streamKey, characterImages, adultImages, imagePresetId, characterName, artStyle, isImageRequest = false, isVideoRequest = false, isCharacterInitiated = false, isAutoSelfie = false, existingImagePrompt, existingImageParams, customEmotions, otherRoomCharacters, protectedCount, modelOverride, toolsOff, hinglish, appearanceLocks, localImageSettings, promptImages, keepChoices, hideNames, userName, deferImage = false, sceneStateNow, sendPicture = false, existingImageRating, pictureWorkflow, pictureShots, pictureMotion, existingImageShots, stop }: { stop?: AbortSignal; pictureShots?: number; pictureMotion?: string; existingImageShots?: ImageShot[]; prompt: string; deferImage?: boolean; sceneStateNow?: SceneState; sendPicture?: boolean; existingImageRating?: SceneRating; pictureWorkflow?: PictureWorkflowChoice; history?: ChatMessage[], systemInstruction?: string, postHistoryNote?: string, streamKey?: string, characterImages?: string[], adultImages?: boolean, imagePresetId?: string, characterName?: string, artStyle?: ArtStyle, isImageRequest?: boolean, isVideoRequest?: boolean, isCharacterInitiated?: boolean, isAutoSelfie?: boolean, existingImagePrompt?: string, existingImageParams?: SDImageParams, customEmotions?: string[], otherRoomCharacters?: RoomReferenceCharacter[], protectedCount?: number, modelOverride?: Character["modelOverride"], toolsOff?: Character["toolsOff"], hinglish?: boolean, appearanceLocks?: AppearanceLock[], localImageSettings?: LocalImageSettings, promptImages?: string[], keepChoices?: boolean, hideNames?: string[], userName?: string }, { getState, dispatch, rejectWithValue, signal: thunkSignal }) => {
    // Stop (2026-12-17): the caller's own signal, apart from the thunk's.
    // Aborting the thunk rejects it at once and loses what had streamed;
    // a Stop after text has arrived keeps that text as the reply instead.
    const signal = stop ? eitherSignal(thunkSignal, stop) : thunkSignal;
    let latestText = "";
    let stopped = false;
    try {
      const state = getState() as RootState;
      const settings = state.settings;
      // The replying character's image preset, when they have one, for
      // their pictures in place of Settings' (imagePresets.ts).
      const { settings: imageSettings, overrides: imageOverrides } = imageSetupFor(settings, imagePresetId);

      // The replying character's own model settings (#32), falling back to
      // the app's text model settings for anything it doesn't set.
      // Over the daily cap set to "move to the cheaper model" (#287): text
      // replies use the background model, or the provider's cheap one.
      const turnModel = cheaperForCap(settings, resolveTurnModel(settings, { modelOverride }), isImageRequest || isVideoRequest);
      const chatProviderId = turnModel.provider;
      const chatAdapter = CHAT_PROVIDERS[chatProviderId] || CHAT_PROVIDERS.gemini;
      const chatConfig = await resolveProviderConfig(chatProviderId, chatAdapter.capabilities.requiresBaseUrl);
      if (!chatConfig.apiKey && chatAdapter.capabilities.requiresApiKey) {
        throw new Error(turnModel.overridden && chatProviderId !== settings.chatProvider
          ? `This character uses ${chatProviderId}, but no API key is saved for it. Add one in Settings, or change the character's model.`
          : "API key is missing. Please log in.");
      }

      const imageProviderId = imageSettings.imageProvider;
      const imageAdapter = IMAGE_PROVIDERS[imageProviderId] || IMAGE_PROVIDERS.gemini;
      const useSdWebui = imageProviderId === "sdwebui";
      const imageConfig = useSdWebui
        ? { apiKey: null }
        : await resolveProviderConfig(imageProviderId, imageAdapter.capabilities.requiresBaseUrl);

      // Wan is the only video provider on offer today (see registry.ts) - no
      // settings.videoProvider to resolve, just its model choice. Only
      // actually looked up when a turn is a video request, unlike imageConfig
      // above (image generation predates this and always resolves eagerly).
      const videoProviderId = "wan";
      const videoConfig = isVideoRequest
        ? await resolveProviderConfig(videoProviderId, VIDEO_PROVIDERS[videoProviderId].capabilities.requiresBaseUrl)
        : { apiKey: null };
      const videoModelName = settings.videoModel;

      const selectedModel = turnModel.model;
      const imageModelName = imageSettings.imageModel;

      const turnConfig = {
        maxOutputTokens: settings.maxOutputTokens,
        temperature: turnModel.temperature,
        systemInstruction,
        safetySettings: settings.safetySettings,
      };

      let totalTokens = 0;
      let costEstimate = 0;

      // Adds a call's usage to the running totals, priced by whichever provider/model
      // actually served that call (a turn can span the selected text model and the image model).
      const trackUsage = (usage: UsageInfo | undefined, providerId: string, modelName: string) => {
        if (!usage) return;
        totalTokens += usage.totalTokens;
        costEstimate += estimateUsageCost(providerId, modelName, usage);
      };

      // Prepare the context: dedupe, hard-cap by estimated token count, and make
      // sure it ends on an assistant turn. (Auto-compression already happened, if
      // needed, before this thunk was dispatched - see autoCompressChat.)
      let validHistory = buildValidHistory(history, prompt);
      // Providers that cache the start of the prompt get the history cut in
      // steps, so the start holds for several turns (2026-12-19).
      validHistory = truncateHistory(validHistory, settings.maxChatLength, protectedCount, PREFIX_CACHING.has(chatProviderId) ? HISTORY_CUT_STEP : 1);
      // Unanswered user turns at the end (a double-send, a silent send, or -
      // in a room - other characters' lines since this speaker last talked)
      // are folded into the outgoing prompt rather than dropped, so the
      // history still ends on an assistant turn without losing them.
      const { history: trimmedHistory, trailingText } = splitTrailingUserMessages(validHistory);
      validHistory = trimmedHistory;
      // The trailing turns usually already end with the prompt itself (room
      // history labels it "Name: text", which buildValidHistory's exact-match
      // dedupe misses) - don't send it twice.
      const promptAlreadyTrailing = trailingText === prompt || trailingText.endsWith(`\n\n${prompt}`) || trailingText.endsWith(`: ${prompt}`);
      let fullPrompt = !trailingText ? prompt : promptAlreadyTrailing ? trailingText : `${trailingText}\n\n${prompt}`;

      // Photos the user attached (#48): shown directly to a model that can
      // see images; otherwise described by a vision-capable helper model; and
      // failing that, the character is told there's a photo it can't see.
      let seenImages: NormalizedImage[] | undefined;
      let photoDescription: string | undefined;
      let photoUnseen = false;
      if (promptImages && promptImages.length > 0) {
        const images = await appendCharacterImages(promptImages);
        if (images.length > 0 && modelSeesImages(chatProviderId, selectedModel)) {
          seenImages = images;
        } else if (images.length > 0) {
          try {
            const helper = await resolveHelperCall(settings);
            if (modelSeesImages(helper.providerId, helper.model)) {
              tagPurpose("photo");
              const described = await helper.adapter.generateChat({ model: helper.model, history: [], prompt: PHOTO_DESCRIPTION_PROMPT, promptImages: images, signal }, helper.config);
              trackUsage(described.usage, helper.providerId, helper.model);
              photoDescription = described.text.trim() || undefined;
            }
          } catch (e) {
            console.warn("Couldn't describe the photo:", e);
          }
          photoUnseen = !photoDescription;
        }
        const plural = images.length > 1;
        const note = seenImages
          ? `[The user sent ${plural ? "these photos" : "this photo"} with their message.]`
          : photoDescription
            ? `[The user sent a photo. It shows: ${photoDescription}]`
            : "[The user sent a photo, but you can't see it. If it matters, say so naturally and ask what it shows.]";
        fullPrompt = `${note}\n\n${fullPrompt}`;
      }

      const historyForSdk = [...validHistory];

      let response = "";
      let generatedImages: string[] = [];
      let finalDerivedImagePrompt = "";
      let finalDerivedImageParams: SDImageParams = {};
      let generatedVideos: string[] = [];
      let finalDerivedVideoPrompt = "";
      let pendingImage: PendingImage | undefined;
      let imageRefused = false;
      const toolsUsed: ToolUse[] = [];
      const reminders: { at: number; about: string }[] = [];

      // Only the character replying is drawn (2026-11-23): the others in a
      // room aren't references, and their names are kept out like anyone
      // else's. Their locked looks would bring them back, so they go too.
      const othersHidden = [...(otherRoomCharacters || []).map((c) => c.name), ...(hideNames || [])];
      const ownLocks = characterName && appearanceLocks ? appearanceLocks.filter((l) => l.name.trim() === characterName.trim()) : appearanceLocks;
      const pictureTargetInput: TargetInput = {
        providerId: imageProviderId,
        imageModel: imageModelName,
        sdWebuiModel: settings.sdWebuiModel,
        hasReference: Boolean(characterImages?.length),
        referenceMode: localImageSettings?.referenceMode,
        artStyle: artStyle || DEFAULT_ART_STYLE,
        isVideo: isVideoRequest,
        falCheckpoint: imageOverrides?.falLora?.checkpoint,
        calibration: imageOverrides?.calibration,
      };
      const pictureTarget = resolveImagePromptTarget(pictureTargetInput);
      const promptPeople = {
        references: [characterName],
        others: othersHidden,
        // Whether each one is a woman or a man, from their own card or
        // persona (hideNames.ts), so the prompt writer gets "the woman".
        kindOf: kindLookup([
          ...state.character.characters.map((c) => ({ name: c.name, look: `${c.appearance || ""} ${c.visualTags || ""}`, about: `${c.description || ""} ${c.prompt || ""}` })),
          ...(settings.personas || []).map((p) => ({ name: p.name, look: p.appearance, about: `${p.bio || ""} ${p.backstory || ""}` })),
        ]),
      };
      // A separate picture prompt model (2026-12-11): the chat model writes
      // only the reply, and the picture's prompt is written from a short
      // brief of the scene. A redraw keeps its saved prompt either way.
      const pictureWriter = (isImageRequest || isVideoRequest) && !existingImagePrompt ? await resolvePicturePromptCall(settings) : undefined;
      // "Selfie" in your words is a selfie, but a mirror selfie is a photo of
      // them in a mirror (pictureFraming.ts).
      const askedFraming = framingFromWords(prompt);
      const selfiePicture = Boolean(isAutoSelfie || askedFraming.kind === "selfie");
      // A series only where it's drawn after the reply (deferImage): that's
      // where the shots are drawn one by one.
      const shots = deferImage && !isVideoRequest ? shotsFor(imageProviderId, pictureShots) : 1;
      // A motion sequence (#297) is a series whose shots are frames of one move.
      const motion = shots > 1 && pictureMotion?.trim() ? pictureMotion.trim() : undefined;
      // The words that say how the picture is taken: your message, then what
      // the reply says the picture shows, once there is a reply.
      let framingWords = prompt;

      // What a written picture prompt becomes: a video, a picture drawn now,
      // or one drawn after the reply shows. Returns what to add to the reply.
      const usePicturePrompt = async (written: { derivedImagePrompt: string; derivedParams: SDImageParams; labels?: Record<string, string>; refused?: boolean; rating?: SceneRating; shots?: ImageShot[] }): Promise<string> => {
        // The angle asked for stays in the prompt even when the writer left
        // it out (pictureFraming.ts), most often in 18+ pictures.
        const several = !motion && written.shots && written.shots.length > 1 ? written.shots.map((shot) => shot.prompt) : undefined;
        const keep = (text: string) => several
          ? keepAskedFramingInSet(text, several, prompt, framingWords, pictureTarget.tags)
          : keepAskedFraming(text, framingWords, pictureTarget.tags);
        const derivation = written.refused ? written : { ...written, derivedImagePrompt: keep(written.derivedImagePrompt), shots: written.shots?.map((shot) => ({ ...shot, prompt: keep(shot.prompt) })) };
        // A redraw keeps the rating its prompt was written with.
        const pictureRating = derivation.rating ?? (existingImagePrompt ? existingImageRating : undefined);
        if (derivation.refused) {
          imageRefused = !isVideoRequest;
          // Nothing to draw: the reply is kept, with a note saying why
          // there's no picture.
          return IMAGE_PROMPT_REFUSED_WARNING;
        }
        if (isVideoRequest) {
          finalDerivedVideoPrompt = derivation.derivedImagePrompt;
          const videoResult = await generateVideo(videoProviderId, videoConfig, videoModelName, derivation.derivedImagePrompt, signal, [characterName, ...othersHidden]);
          trackUsage(videoResult.usage, videoProviderId, videoModelName);
          generatedVideos = videoResult.videos;
          return videoResult.warning || "";
        }
        finalDerivedImagePrompt = derivation.derivedImagePrompt;
        finalDerivedImageParams = derivation.derivedParams;
        if (deferImage) {
          // The reply shows now; the picture is drawn after (drawImage).
          pendingImage = { prompt: derivation.derivedImagePrompt, params: derivation.derivedParams, labels: derivation.labels, rating: pictureRating, shots: derivation.shots, motion: motion && derivation.shots ? true : undefined };
          return "";
        }
        const workflow = workflowFor(imageProviderId, { choice: pictureWorkflow, adults: adultImages, rating: pictureRating, prompt: derivation.derivedImagePrompt });
        const drawn = await promptForWorkflow(settings, workflow, derivation.derivedImagePrompt, pictureTargetInput, signal);
        if (drawn.usage) trackUsage(drawn.usage, drawn.providerId!, drawn.model!);
        const outfitPicture = outfitPictureFor(state.character.characters, imageProviderId, drawn.prompt, characterImages, characterName);
        const imageResult = await generateImage(
          imageProviderId, imageConfig, useSdWebui, imageModelName, outfitPicture ? `${drawn.prompt}\n\n${OUTFIT_PICTURE_NOTE}` : drawn.prompt, derivation.derivedParams,
          characterImages && withOutfitPicture(characterImages, outfitPicture), characterName, imageSafetyFor(imageSettings.safetySettings, adultImages), signal, settings.geminiImageSize, undefined, undefined, localImageSettings,
          artStyle || DEFAULT_ART_STYLE, toneRewriter(settings), workflow?.adult ? { ...imageOverrides, adultWorkflow: true } : imageOverrides, othersHidden, derivation.labels
        );
        trackUsage(imageResult.usage, imageProviderId, imageModelName);
        generatedImages = imageResult.images;
        return imageResult.warning || "";
      };

      if ((isImageRequest || isVideoRequest) && !pictureWriter) {
        // Same derivation step for both - it just describes the scene; video
        // gets no extra camera-motion-specific instruction yet.
        const derivation = await deriveImagePrompt(
          chatAdapter, chatConfig, selectedModel, turnConfig, historyForSdk, fullPrompt,
          imageSettings.imageGenPrompt, pictureTarget,
          existingImagePrompt, existingImageParams, signal, isCharacterInitiated, isAutoSelfie, artStyle, ownLocks,
          promptPeople, undefined, !isVideoRequest && ratingWanted(imageProviderId, adultImages),
          { adult: Boolean(adultImages), shots, existingShots: deferImage ? existingImageShots : undefined, motion }
        );
        trackUsage(derivation.usage, chatProviderId, selectedModel);
        response = derivation.derivedSummary;
        framingWords = `${prompt} ${imageContextOf(derivation.derivedSummary) || ""}`;
        response += await usePicturePrompt(derivation);
      } else {
        // Throttled so a fast stream doesn't dispatch (and re-render, and
        // re-sync settings to localStorage) on every token.
        let lastEmit = 0;
        const onToken = (textSoFar: string) => {
          // Tracked on every token, unthrottled, so a Stop keeps everything
          // that had actually arrived.
          latestText = textSoFar;
          if (!streamKey) return;
          const now = Date.now();
          if (now - lastEmit < STREAM_UPDATE_INTERVAL_MS) return;
          lastEmit = now;
          dispatch(setStreamingReply({ key: streamKey, text: textSoFar }));
        };
        if (streamKey) dispatch(setStreamingReply({ key: streamKey, text: "" }));
        // Tools for characters (#266): the tools switched on in Settings are
        // offered in the system prompt. An adventure keeps its own dice and
        // rules, so it gets none.
        const toolSettings = loadToolSettings();
        // A character with some switched off (#272) gets the rest.
        const toolGroups = keepChoices ? [] : enabledGroups(toolSettings).filter((g) => !toolsOff?.includes(g));
        const toolSection = buildToolSection(commandsFor(toolGroups));
        const systemWithTools = toolSection ? [turnConfig.systemInstruction, toolSection].filter(Boolean).join("\n\n") : turnConfig.systemInstruction;
        const withNote = postHistoryNote ? `${fullPrompt}\n\n${postHistoryNote}` : fullPrompt;
        // Pictures on their own (2026-12-16): a picture goes with this reply,
        // and the character says what kind and what it shows ([Send picture:]).
        const offerNote = sendPicture && !isImageRequest && !isVideoRequest ? `\n\n${PICTURE_SEND_NOTE}` : "";
        const notedPrompt = pictureWriter ? `${withNote}\n\n${pictureReplyNote(Boolean(isCharacterInitiated || isAutoSelfie), selfiePicture, Boolean(isVideoRequest))}` : `${withNote}${offerNote}`;
        // Hinglish (2026-12-19): the rules go last, nearest the reply.
        const basePrompt = hinglish ? `${notedPrompt}\n\n${hinglishNote(characterName)}` : notedPrompt;
        const callChat = (promptText: string) => {
          tagPurpose("reply");
          return chatAdapter.generateChat(
            {
              model: selectedModel,
              systemInstruction: systemWithTools,
              temperature: turnConfig.temperature,
              maxOutputTokens: turnConfig.maxOutputTokens,
              safetySettings: turnConfig.safetySettings,
              samplers: turnModel.samplers,
              history: historyForSdk,
              prompt: promptText,
              promptImages: seenImages,
              signal,
              onToken,
              thinking: settings.thinkingLevel,
              // None for an adventure, whose narrator writes several people's
              // lines, or a picture turn, whose answer is a prompt.
              stopSequences: keepChoices || isImageRequest || isVideoRequest ? undefined : buildStopSequences(characterName, userName, (otherRoomCharacters || []).map((c) => c.name)),
            },
            chatConfig
          );
        };
        // Web lookup and link reading (#270, #271) run on the provider's own
        // search: the chat model's when it has one, otherwise the helper's.
        const lookup = async (kind: "search" | "open", query: string) => {
          let target = chatAdapter.webLookup ? { adapter: chatAdapter, config: chatConfig, model: selectedModel, providerId: chatProviderId } : undefined;
          if (!target) {
            const helper = await resolveHelperCall(settings);
            if (helper.adapter.webLookup) target = helper;
          }
          if (!target?.adapter.webLookup) throw new Error("No provider that can look things up is set up.");
          tagPurpose("reply");
          const found = await target.adapter.webLookup({ kind, query, signal }, target.model, target.config);
          trackUsage(found.usage, target.providerId, target.model);
          return found;
        };
        const helperCanLookUp = Boolean(settings.helperProvider && settings.helperModel && CHAT_PROVIDERS[settings.helperProvider]?.webLookup);
        const canLookUp = Boolean(chatAdapter.webLookup) || helperCanLookUp;

        // Fewer refusals (2026-12-17): a reply that refuses out of character,
        // or that the provider blocks, is asked for once more with a note to
        // stay in character under this chat's rules. If that fails too, the
        // first outcome stands: a refusal is kept (flagged), a block errors.
        // Picture and video requests are left alone; their prompt writer
        // handles its own refusals.
        const callWithRetry = async (promptText: string) => {
          let first: Awaited<ReturnType<typeof callChat>> | undefined;
          let blocked: unknown;
          try {
            first = await callChat(promptText);
          } catch (e) {
            if (signal.aborted || !(e instanceof ContentBlockedError)) throw e;
            blocked = e;
          }
          const refused = Boolean(first) && !signal.aborted && looksLikeRefusal(first!.text);
          if (!settings.refusalRetry || isImageRequest || isVideoRequest || (!refused && !blocked)) return first!;
          if (first) trackUsage(first.usage, chatProviderId, selectedModel);
          if (streamKey) dispatch(setStreamingReply({ key: streamKey, text: "" }));
          lastEmit = 0;
          try {
            const second = await callChat(`${promptText}\n\n${refusalRetryNote(characterName)}`);
            if (!first || signal.aborted || !looksLikeRefusal(second.text)) return second;
            trackUsage(second.usage, chatProviderId, selectedModel);
            return first;
          } catch (e) {
            if (first && !signal.aborted) return first;
            throw blocked ?? e;
          }
        };

        let streamed;
        try {
          try {
            streamed = await callWithRetry(basePrompt);
            // A Hinglish reply written in Devanagari is asked for once more
            // in Roman letters; if that fails, the first one stands.
            if (hinglish && !stop?.aborted && needsRomanRetry(streamed.text)) {
              trackUsage(streamed.usage, chatProviderId, selectedModel);
              if (streamKey) dispatch(setStreamingReply({ key: streamKey, text: "" }));
              lastEmit = 0;
              const first = streamed;
              try {
                const again = await callChat(`${basePrompt}\n\n${romanRetryNote}`);
                streamed = again.text.trim() ? again : { ...first, usage: undefined };
              } catch (e) {
                if (signal.aborted) throw e;
                streamed = { ...first, usage: undefined };
              }
            }
          } catch (e) {
            // A Stop once text has arrived: what came is the reply.
            if (!stop?.aborted || !latestText.trim()) throw e;
            streamed = { text: latestText, usage: undefined };
          }
          stopped = Boolean(stop?.aborted);
          trackUsage(streamed.usage, chatProviderId, selectedModel);
          // Nothing written at all (a thinking model spending its whole
          // budget, an "OTHER" stop) is an error, not an empty bubble.
          if (!streamed.text.trim()) throw new Error(describeEmptyReply(streamed.finishReason));
          // A reply that asks for a tool is not the reply: the tool runs and
          // the turn is asked again with what it gave, twice at most. Any
          // text written around the tag is dropped with it.
          const notes: string[] = [];
          for (let used = 0; used < MAX_TOOL_CALLS && toolGroups.length > 0 && !stopped; used++) {
            const call = parseToolCall(streamed.text);
            if (!call) break;
            const outcome = await runTool(call, { groups: toolGroups, now: Date.now(), lookup: canLookUp ? lookup : undefined, reader: toolSettings.reader });
            if (outcome.use) toolsUsed.push(outcome.use);
            if (outcome.reminder) reminders.push(outcome.reminder);
            notes.push(buildToolResultNote(call, outcome.result, used + 1 < MAX_TOOL_CALLS));
            if (streamKey) dispatch(setStreamingReply({ key: streamKey, text: "" }));
            lastEmit = 0;
            streamed = await callChat([basePrompt, ...notes].join("\n\n"));
            trackUsage(streamed.usage, chatProviderId, selectedModel);
          }
        } catch (e) {
          if (streamKey) dispatch(clearStreamingReply(streamKey));
          throw e;
        }
        // A tag that wasn't run (a third one, or tools switched off since the
        // chat last used one) never shows.
        response = stripToolTags(streamed.text);
        // The streamed text stays on screen, whole, until the page shows the
        // saved message and clears it. Cleared here, the bubble vanished and
        // the typing dots came back while the reply was still being finished
        // (its tags, its picture prompt), and only then did the message land.
        if (streamKey) dispatch(setStreamingReply({ key: streamKey, text: response }));
      }

      // Parsed and stripped unconditionally (cheap no-op when the tag isn't
      // present) rather than gated on the character having Emotion Portraits
      // enabled right now - a toggle flip mid-conversation shouldn't require
      // extra plumbing here to stay correct.
      // The reaction tag can come before or after the emotion tag; thoughts
      // close the reply. Like the emotion tag, both are stripped whether or
      // not they were asked for.
      const reactionFirst = extractReactionTag(response);
      const emotionResult = extractEmotionTag(reactionFirst.text, customEmotions);
      const { emotion } = emotionResult;
      const reactionAfter = reactionFirst.reaction ? { text: emotionResult.text, reaction: undefined } : extractReactionTag(emotionResult.text);
      const reaction = reactionFirst.reaction || reactionAfter.reaction;
      const { text: withoutState, state: sceneState } = extractStateBlock(reactionAfter.text);
      const { text: withoutThoughtsTag, thoughts } = extractThoughts(withoutState);
      // Language practice (#67): the fix for the user's last message.
      const { text: withoutCorrection, correction } = extractCorrection(withoutThoughtsTag);
      // Choice moments (#87): a turning point's tappable options. An
      // adventure keeps its block in the text and parses it itself, with its
      // stats and beat tags around it (`keepChoices`).
      const { text: withoutThoughts, choices: momentChoices } = keepChoices ? { text: withoutCorrection, choices: undefined } : splitChoiceMoment(withoutCorrection);
      // Secrets (#81): the [Secret revealed: n] tag, wherever it ended up.
      const { text: withoutSecretTag, secretRevealed } = extractSecretTag(withoutThoughts);
      // Story tags (#97, #98, #100): a fight, making up, a lie, a rumor.
      const { text: withoutSecret, tags: storyTags } = extractStoryTags(withoutSecretTag);
      // A story script's [Beat done] tag (#57) closes the reply, if present.
      const { text: withoutBeat, beatDone } = extractBeatTag(withoutSecret);
      // A mini-game's [Game over] tag (#52), in either order with the beat tag.
      const gameTag = extractGameOverTag(withoutBeat);
      const beatAfter = beatDone ? { text: gameTag.text, beatDone } : extractBeatTag(gameTag.text);
      // Quoted replies (#119): a leading [Re: ...] quote of one of yours.
      const quoted = extractReplyQuote(beatAfter.text);
      const replyQuote = quoted.quote;
      // Forwarded (#123): a leading [Fwd: ...], before or after the quote.
      const forwarded = extractForward(quoted.text);
      const forward = forwarded.forward;
      // Group chats (#124): a new group name at the end, or a poll.
      const renamed = extractGroupName(forwarded.text);
      const polled = extractPoll(renamed.text);
      // Shared contacts (#128): a [Contact: ...] card at the end.
      const carded = extractContact(polled.text);
      // Event invites (#134): an [Invite: ...] card at the end.
      const invited = extractInvite(carded.text);
      // A sticker (#137): [Sticker: mood] at the very end.
      const stickered = extractSticker(invited.text);
      // Blocking (#133): [Block] or a friend's [Patched up: Name].
      const blockTags = extractBlockTags(stickered.text);
      const responseWithoutTags = blockTags.text;
      const contact = carded.contact;
      const groupName = renamed.groupName;
      const poll = polled.poll;
      const gameOver = gameTag.gameOver;

      // A picture the character chose to send ([Send picture: ...]). The tag
      // becomes the reply's [Image Context] so later turns remember it.
      // A reply that should have a picture but forgot the tag still gets
      // one: a selfie of the moment the reply describes.
      const tagged = sendPicture && !isImageRequest && !isVideoRequest ? extractSendPicture(responseWithoutTags) : { text: responseWithoutTags };
      const sent = !stopped && sendPicture && !isImageRequest && !isVideoRequest && !tagged.picture && !looksLikeRefusal(tagged.text)
        ? { text: tagged.text, picture: { kind: "selfie" as const, what: "" } }
        : tagged;
      let replyText = sent.picture ? `${sent.text}${sent.picture.what ? `\n[Image Context: ${sent.picture.what}]` : ""}` : sent.text;
      framingWords = `${prompt} ${sent.picture?.what || ""} ${imageContextOf(replyText) || ""}`;
      let pictureKind: PictureKind | undefined;
      // The picture's prompt from a brief of this one scene, on the picture
      // prompt model, or the chat model when none is chosen.
      const briefWriter = pictureWriter || (sent.picture ? { adapter: chatAdapter, config: chatConfig, model: selectedModel, providerId: chatProviderId } : undefined);
      if (briefWriter && characterName && (pictureWriter || sent.picture)) {
        // What the character says the picture shows beats the tag's kind: a
        // "selfie - back mirror selfie" is drawn in the mirror.
        pictureKind = framingFromWords(sent.picture?.what).kind ?? sent.picture?.kind ?? askedFraming.kind ?? (selfiePicture ? "selfie" : "pov");
        const character = state.character.characters.find((c) => c.name.trim() === characterName.trim());
        const brief = buildSceneBrief({
          name: characterName,
          look: [character?.appearance, character && lockedLookFor(character)].filter((x) => x?.trim()).join("\n"),
          sceneState: {
            location: sceneState?.location || sceneStateNow?.location,
            time: sceneState?.time || sceneStateNow?.time,
            outfit: sceneState?.outfit || sceneStateNow?.outfit,
          },
          recent: validHistory,
          userMessage: isCharacterInitiated ? undefined : prompt,
          reply: replyText,
          kind: pictureKind,
          emotion,
          adult: adultImages,
          shots,
          motion,
        });
        const written = await composeFromSceneBrief(briefWriter.adapter, briefWriter.config, briefWriter.model, {
          brief, target: pictureTarget, imageGenPrompt: imageSettings.imageGenPrompt, artStyle, appearanceLocks: ownLocks, people: promptPeople,
          kind: pictureKind, safetySettings: settings.safetySettings, signal,
          askRating: !isVideoRequest && ratingWanted(imageProviderId, adultImages),
          adult: adultImages,
          shots,
          motion,
        });
        trackUsage(written.usage, briefWriter.providerId, briefWriter.model);
        replyText += await usePicturePrompt(written);
      }

      const finalResponseText = await extractAndSaveBase64ImagesLocally(replyText, generatedImages);

      const returnPayload: GenerateAIResponseResult = {
        text: finalResponseText.trim(),
        pendingImage,
        pictureKind,
        imageRefused: imageRefused || undefined,
        tokenCount: totalTokens,
        costEstimate: costEstimate,
        imagePrompt: finalDerivedImagePrompt,
        imageParams: finalDerivedImageParams,
        emotion,
        thoughts,
        reaction,
        correction,
        choices: momentChoices,
        secretRevealed,
        storyTags: hasStoryTags(storyTags) ? storyTags : undefined,
        photoDescription,
        photoUnseen: photoUnseen || undefined,
        beatDone: beatAfter.beatDone || undefined,
        replyQuote,
        forward,
        groupName,
        poll,
        contact,
        invite: invited.invite,
        sticker: stickered.sticker,
        blocks: blockTags.blocks,
        patchedUp: blockTags.patchedUp,
        gameOver,
        sceneState,
        toolsUsed: toolsUsed.length > 0 ? toolsUsed : undefined,
        reminders: reminders.length > 0 ? reminders : undefined,
        // Only a plain text reply can be an out-of-character refusal; image/
        // video turns carry a derived scene summary instead.
        isRefusal: !isImageRequest && !isVideoRequest && looksLikeRefusal(finalResponseText) ? true : undefined,
      };

      if (generatedImages.length > 0) {
        returnPayload.images = generatedImages;
      }
      if (generatedVideos.length > 0) {
        returnPayload.videos = generatedVideos;
        returnPayload.videoPrompt = finalDerivedVideoPrompt;
      }

      return returnPayload;
    } catch (error: any) {
      console.error("AI Response Error:", error);
      return rejectWithValue(error.message || "An unexpected error occurred.");
    }
  }
);

// Draws a reply's picture after the reply is shown (2026-11-19): the reply's
// own text no longer waits minutes for ComfyUI. Also redraws a picture from a
// prompt you edited or wrote yourself. Never rejects for a failed picture:
// it comes back as a warning, as it did inside the reply.
// A narrator's picture of the moment (2026-12-16): its prompt, from a brief
// of the scene after the reply. The character isn't asked and never knows;
// the picture goes on a narration message of its own (drawImage draws it).
// Undefined when the writer refused, so there's simply no picture.
export const writeNarratorPicture = createAsyncThunk(
  "ai/writeNarratorPicture",
  async (
    { characterName, recent, reply, emotion, sceneStateNow, characterImages, adultImages, imagePresetId, artStyle, appearanceLocks, otherRoomCharacters, hideNames, localImageSettings, shots: wantedShots }: {
      shots?: number; // a series of shots, on a local image provider
      characterName: string; recent: ChatMessage[]; reply: string; emotion?: string; sceneStateNow?: SceneState;
      characterImages?: string[]; adultImages?: boolean; imagePresetId?: string; artStyle?: ArtStyle; appearanceLocks?: AppearanceLock[];
      otherRoomCharacters?: RoomReferenceCharacter[]; hideNames?: string[]; localImageSettings?: LocalImageSettings;
    },
    { getState, signal, rejectWithValue }
  ): Promise<{ pending?: PendingImage; tokenCount: number; costEstimate: number } | ReturnType<typeof rejectWithValue>> => {
    try {
      const state = getState() as RootState;
      const settings = state.settings;
      const { settings: imageSettings, overrides: imageOverrides } = imageSetupFor(settings, imagePresetId);
      const writer = await pictureWriterFor(settings);
      const target = resolveImagePromptTarget({
        providerId: imageSettings.imageProvider,
        imageModel: imageSettings.imageModel,
        sdWebuiModel: settings.sdWebuiModel,
        hasReference: Boolean(characterImages?.length),
        referenceMode: localImageSettings?.referenceMode,
        artStyle: artStyle || DEFAULT_ART_STYLE,
        falCheckpoint: imageOverrides?.falLora?.checkpoint,
        calibration: imageOverrides?.calibration,
      });
      const character = state.character.characters.find((c) => c.name.trim() === characterName.trim());
      const brief = buildSceneBrief({
        name: characterName,
        look: [character?.appearance, character && lockedLookFor(character)].filter((x) => x?.trim()).join("\n"),
        sceneState: sceneStateNow,
        recent,
        reply,
        kind: "narrator",
        emotion,
        adult: adultImages,
        shots: shotsFor(imageSettings.imageProvider, wantedShots),
      });
      const ownLocks = appearanceLocks ? appearanceLocks.filter((l) => l.name.trim() === characterName.trim()) : appearanceLocks;
      const written = await composeFromSceneBrief(writer.adapter, writer.config, writer.model, {
        brief, target, imageGenPrompt: imageSettings.imageGenPrompt, artStyle, appearanceLocks: ownLocks,
        people: {
          references: [characterName],
          others: [...(otherRoomCharacters || []).map((c) => c.name), ...(hideNames || [])],
          kindOf: kindLookup([
            ...state.character.characters.map((c) => ({ name: c.name, look: `${c.appearance || ""} ${c.visualTags || ""}`, about: `${c.description || ""} ${c.prompt || ""}` })),
            ...(settings.personas || []).map((p) => ({ name: p.name, look: p.appearance, about: `${p.bio || ""} ${p.backstory || ""}` })),
          ]),
        },
        kind: "narrator", safetySettings: settings.safetySettings, signal,
        askRating: ratingWanted(imageSettings.imageProvider, adultImages),
        adult: adultImages,
        shots: shotsFor(imageSettings.imageProvider, wantedShots),
      });
      const usage = written.usage;
      const tokenCount = usage?.totalTokens || 0;
      const costEstimate = usage ? estimateUsageCost(writer.providerId, writer.model, usage) : 0;
      if (written.refused || !written.derivedImagePrompt) return { tokenCount, costEstimate };
      return { pending: { prompt: written.derivedImagePrompt, params: written.derivedParams, labels: written.labels, rating: written.rating, shots: written.shots }, tokenCount, costEstimate };
    } catch (error: any) {
      return rejectWithValue(error?.message || "Couldn't write the narrator's picture.");
    }
  }
);

export const drawImage = createAsyncThunk(
  "ai/drawImage",
  async (
    { chatId, prompt, params = {}, labels, characterImages, adultImages, imagePresetId, characterName, artStyle, otherRoomCharacters, localImageSettings: ownLocal, hideNames, rating, workflow: choice, seed, seedStep = 0, comfy, check = false }: {
      // A picture of several gets its seed from the caller (seedForShot).
      seed?: number;
      // Added to a seed you set yourself, so several pictures still differ.
      seedStep?: number;
      // ComfyUI only (2026-12-19): start from the shot before, draw a
      // draft, take the face from these photos.
      comfy?: ComfyDrawRequest;
      // Have the picture checked and drawn once more if plainly wrong, when
      // that's switched on in Settings › ComfyUI.
      check?: boolean;
      chatId: number; prompt: string; params?: SDImageParams; labels?: Record<string, string>; characterImages?: string[]; adultImages?: boolean; imagePresetId?: string; characterName?: string; artStyle?: ArtStyle; otherRoomCharacters?: RoomReferenceCharacter[]; localImageSettings?: LocalImageSettings; hideNames?: string[];
      // For ComfyUI's 18+ workflow: the prompt writer's rating, and the
      // chat's or this picture's own choice.
      rating?: SceneRating; workflow?: PictureWorkflowChoice;
    },
    { getState, signal }
  ): Promise<{ images: string[]; warning?: string; tokenCount: number; costEstimate: number; workflow?: WorkflowDecision; draft?: boolean }> => {
    const settings = (getState() as RootState).settings;
    const { settings: imageSettings, overrides: imageOverrides } = imageSetupFor(settings, imagePresetId);
    const imageProviderId = imageSettings.imageProvider;
    const imageAdapter = IMAGE_PROVIDERS[imageProviderId] || IMAGE_PROVIDERS.gemini;
    const useSdWebui = imageProviderId === "sdwebui";
    const end = startImageProgress(chatId);
    const workflow = workflowFor(imageProviderId, { choice, adults: adultImages, rating, prompt });
    // A seed you set yourself (the character's, or ComfyUI's own) still wins.
    const setSeed = ownLocal?.seed ?? (imageProviderId === "comfyui" ? parseSeed(loadComfySettings().seed) : undefined);
    const ownSeed = setSeed != null;
    const localImageSettings = ownSeed
      ? (seedStep ? { ...ownLocal, seed: setSeed + seedStep } : ownLocal)
      : seed != null ? { ...ownLocal, seed } : ownLocal;
    try {
      const imageConfig = useSdWebui ? { apiKey: null } : await resolveProviderConfig(imageProviderId, imageAdapter.capabilities.requiresBaseUrl);
      const drawn = await promptForWorkflow(settings, workflow, prompt, {
        providerId: imageProviderId,
        imageModel: imageSettings.imageModel,
        sdWebuiModel: settings.sdWebuiModel,
        hasReference: Boolean(characterImages?.length),
        referenceMode: localImageSettings?.referenceMode,
        artStyle: artStyle || DEFAULT_ART_STYLE,
        falCheckpoint: imageOverrides?.falLora?.checkpoint,
        calibration: imageOverrides?.calibration,
      }, signal);
      const comfyUi = imageProviderId === "comfyui";
      const overrides = { ...imageOverrides, ...(workflow?.adult ? { adultWorkflow: true } : {}), ...(comfyUi && comfy ? { comfy } : {}) };
      const outfitPicture = outfitPictureFor((getState() as RootState).character.characters, imageProviderId, drawn.prompt, characterImages, characterName);
      const draw = (local: LocalImageSettings | undefined) => generateImage(
        imageProviderId, imageConfig, useSdWebui, imageSettings.imageModel, outfitPicture ? `${drawn.prompt}\n\n${OUTFIT_PICTURE_NOTE}` : drawn.prompt, params,
        characterImages && withOutfitPicture(characterImages, outfitPicture), characterName, imageSafetyFor(imageSettings.safetySettings, adultImages), signal, settings.geminiImageSize, undefined, undefined, local,
        // Only the character replying is drawn; the others' names are hidden.
        artStyle || DEFAULT_ART_STYLE, toneRewriter(settings), overrides, [...(otherRoomCharacters || []).map((c) => c.name), ...(hideNames || [])], labels
      );
      let result = await draw(localImageSettings);
      const costOf = (usage: UsageInfo | undefined, providerId: string, model: string) => {
        return usage ? estimateUsageCost(providerId, model, usage) : 0;
      };
      let tokens = (result.usage?.totalTokens || 0) + (drawn.usage?.totalTokens || 0);
      let cost = costOf(result.usage, imageProviderId, imageSettings.imageModel) + (drawn.usage ? costOf(drawn.usage, drawn.providerId!, drawn.model!) : 0);
      let note = "";
      // The automatic check (2026-12-19): one more try, on a new seed unless
      // the seed is yours, when the first is plainly wrong.
      if (check && comfyUi && result.images.length && loadComfySettings().checkPictures) {
        const verdict = await checkPicture(settings, result.images[0], drawn.prompt, signal, characterImages?.[0]);
        tokens += verdict.usage?.totalTokens || 0;
        cost += verdict.usage ? costOf(verdict.usage, verdict.providerId!, verdict.model!) : 0;
        if (verdict.failure && !signal.aborted) {
          const again = await draw(ownSeed ? localImageSettings : { ...localImageSettings, seed: Math.floor(Math.random() * 2 ** 31) });
          if (again.images.length) {
            result = again;
            note = pictureRedrawnNote(verdict.failure);
          }
        }
      }
      const images = [...result.images];
      // Saved to the save folder, as a reply's pictures always were.
      await extractAndSaveBase64ImagesLocally("", images);
      return {
        images,
        warning: `${result.warning || ""}${note}` || undefined,
        tokenCount: tokens,
        costEstimate: cost,
        workflow,
        ...(result.draft ? { draft: true } : {}),
      };
    } catch (err) {
      return { images: [], warning: `\n\n[Warning: Image generation failed${err instanceof Error && err.message ? `: ${err.message.slice(0, 300)}` : ""}.]`, tokenCount: 0, costEstimate: 0, workflow };
    } finally {
      end();
    }
  }
);

// "Change it with words" (2026-12-19): ComfyUI's edit workflow redraws a
// picture as your words say. Names in them are hidden like any prompt's.
export const changePicture = createAsyncThunk(
  "ai/changePicture",
  async ({ chatId, image, words, prompt, characterName, hideNames }: { chatId: number; image: string; words: string; prompt?: string; characterName?: string; hideNames?: string[] }, { getState, signal }) => {
    const settings = (getState() as RootState).settings;
    const end = startImageProgress(chatId);
    try {
      // The picture's own prompt, rewritten with the change first
      // (pictureChange.ts). If that fails the edit still runs on your words.
      let changedPrompt: string | undefined;
      if (prompt?.trim()) {
        try {
          const writer = await resolvePictureWriter(settings);
          tagPurpose("picture-change");
          const reply = await writer.adapter.generateChat({ model: writer.model, history: [], prompt: changePromptRequest(prompt, words), signal }, writer.config);
          changedPrompt = parseChangedPrompt(reply.text);
        } catch (err) {
          if (signal.aborted) throw err;
        }
      }
      const result = await generateImage(
        "comfyui", { apiKey: null }, false, "", editInstruction(words, changedPrompt), {}, undefined, characterName, imageSafetyFor(settings.safetySettings), signal,
        undefined, undefined, undefined, undefined, undefined, undefined, { comfy: { edit: { image } } }, hideNames
      );
      if (!result.images.length) throw new Error((result.warning || "").replace(/^\s*\[Warning: |\.?\]\s*$/g, "") || "ComfyUI returned no picture.");
      const images = await sharpAsOriginal(image, result.images, signal);
      await extractAndSaveBase64ImagesLocally("", images);
      return { images, prompt: changedPrompt };
    } finally {
      end();
    }
  }
);

// Changed pictures came back soft (2026-12-22, the user's report): the edit
// model draws at about a megapixel with no upscale, while the picture it
// changes was usually upscaled by its own workflow. When the change is
// smaller than the original it goes through the same upscale as a draft's
// Upscale; if that can't run, the change is kept as drawn.
const sharpAsOriginal = async (original: string, changed: string[], signal: AbortSignal): Promise<string[]> => {
  const [before] = await appendCharacterImages([original]);
  const wide = (data?: string) => (data ? imageDimensions(data)?.width ?? 0 : 0);
  const originalWidth = wide(before?.data);
  return Promise.all(changed.map(async (img) => {
    try {
      const [after] = await appendCharacterImages([img]);
      if (!after || wide(after.data) >= originalWidth * 0.9) return img;
      return await comfyuiAdapter.upscale(after, signal);
    } catch (err) {
      if (signal.aborted) throw err;
      return img;
    }
  }));
};

// A draft from a series, upscaled on its own (comfyui/workflowEdits.ts).
export const upscalePicture = createAsyncThunk(
  "ai/upscalePicture",
  async ({ chatId, image }: { chatId: number; image: string }, { signal }) => {
    const end = startImageProgress(chatId);
    try {
      const [data] = await appendCharacterImages([image]);
      if (!data) throw new Error("Couldn't read the picture.");
      const out = await comfyuiAdapter.upscale(data, signal);
      await extractAndSaveBase64ImagesLocally("", [out]);
      return out;
    } finally {
      end();
    }
  }
);

// Minimum gap between streamed-text UI updates.
const STREAM_UPDATE_INTERVAL_MS = 60;

interface AIState {
  // The reply currently being streamed, keyed by whatever the caller passed as
  // streamKey (ChatPage uses the chat id) so a view only shows its own.
  streamingReply: { key: string; text: string } | null;
  response: string;
  loading: boolean; // any reply under way
  // Which replies are under way, by streamKey ("" for one without), so a
  // chat only looks busy while its own reply is written (2026-10-28: leave
  // a chat mid-reply and every other chat showed it typing and wouldn't send).
  loadingKeys: string[];
  compressing: boolean;
  error: string | null;
  tokenCount: number;
  costEstimate: number;
}

// One reply finished: its key goes (one copy, if the same chat had two).
const dropLoadingKey = (state: AIState, key: string | undefined) => {
  const i = state.loadingKeys.indexOf(key ?? "");
  if (i >= 0) state.loadingKeys.splice(i, 1);
  state.loading = state.loadingKeys.length > 0;
};

const initialState: AIState = {
  streamingReply: null,
  response: "",
  loading: false,
  loadingKeys: [],
  compressing: false,
  error: null,
  tokenCount: 0,
  costEstimate: 0,
};



// If the part of the chat the model sees has grown past
// settings.compressThreshold, summarizes its older portion into one persisted,
// visible summary placed right after the messages it covers (nothing is
// deleted), and returns the chat's new active path; otherwise returns
// `messages` unchanged.
// Called from ChatPage before building turn context for a new send, so the
// compression - and its cost - happens once, up front, rather than being
// silently redone on every subsequent turn.
// Return shape carries this call's own real usage/cost (0 when no summarization
// call actually happened) alongside the resulting message list, so the caller
// can fold a compression's spend into the chat's running total instead of it
// being silently dropped.
// Shared by the chat and adventure versions below: works out whether a
// compression is due and, if so, splices the summary in via `insert` and
// returns the conversation's new active path.
const runAutoCompression = async (
  settings: RootState["settings"],
  messages: Message[],
  names: TranscriptNames | undefined,
  insert: (args: { afterMessageId?: string; afterIndex: number; summaryMessages: Message[] }) => Promise<Message[]>,
  rating?: ContentRating
): Promise<{ messages: Message[]; tokens: number; cost: number; error?: string }> => {
  try {
    if (settings.compressThreshold <= 0 && settings.historyKeepTokens <= 0) return { messages, tokens: 0, cost: 0 };
    const helper = await resolveHelperCall(settings, { job: "summaries", cheap: true, notes: true, rating });

    const result = await buildAutoCompressedMessages(helper.adapter, helper.config, helper.model, messages, settings.compressThreshold, names, settings.historyKeepTokens);
    // `error` lets the caller tell the user compression is failing (e.g. a
    // content filter rejecting the transcript) instead of it silently
    // never happening while the history keeps growing.
    if (!result.compressed || !result.summaryMessages || result.afterIndex == null) return { messages, tokens: 0, cost: 0, error: result.error };

    // Spliced into the tree after the last summarized message - nothing is
    // deleted, and the returned path includes everything plus the summary
    // (prompt building trims to the newest summary).
    const content = await insert({
      afterMessageId: messages[result.afterIndex]?.id,
      afterIndex: result.afterIndex,
      summaryMessages: result.summaryMessages,
    });

    const tokens = result.usage?.totalTokens || 0;
    const cost = result.usage ? estimateUsageCost(helper.providerId, helper.model, result.usage) : 0;
    return { messages: content, tokens, cost };
  } catch (error: any) {
    console.warn("Auto-compression failed, continuing with full history.", error);
    return { messages, tokens: 0, cost: 0, error: error?.message || String(error) };
  }
};

export const autoCompressChat = createAsyncThunk(
  "ai/autoCompressChat",
  async ({ chatId, messages, names, contentRating }: { chatId: number; messages: Message[]; names?: TranscriptNames; contentRating?: ContentRating }, { getState, dispatch }) =>
    runAutoCompression((getState() as RootState).settings, messages, names, async (args) => {
      const inserted = await dispatch(insertCompressionSummary({ chatId, ...args })).unwrap();
      dispatch(fetchChatById(chatId));
      return "skipped" in inserted ? messages : inserted.content;
    }, contentRating)
);

// The chat's summary on send, in the background (2026-11-20): ChatPage starts
// it alongside the reply instead of awaiting it first, so the reply goes out
// at once with the history as it is (the prompt's size budget still keeps
// that in bounds) and the summary goes in when it's ready. It reads the chat
// as saved, so the message just sent is in it, and only goes in if the chat
// still fits what it summarised (summaryStillFits): messages sent meanwhile
// stay after it, and a summary added or undone meanwhile wins. One at a time
// per chat (runBackgroundCompression). Its spend goes on the chat it was for,
// even if you've left it. Resolves with an error to show, never rejects.
export const compressChatInBackground = createAsyncThunk(
  "ai/compressChatInBackground",
  async ({ chatId, names, contentRating }: { chatId: number; names?: TranscriptNames; contentRating?: ContentRating }, { getState, dispatch }): Promise<{ error?: string }> => {
    const settings = (getState() as RootState).settings;
    if (settings.compressThreshold <= 0 && settings.historyKeepTokens <= 0) return {};
    const outcome = await runBackgroundCompression(chatId, {
      read: async () => (await dbService.getChatById(chatId)).content,
      summarise: async (messages) => {
        const helper = await resolveHelperCall(settings, { job: "summaries", cheap: true, notes: true, rating: contentRating });
        const result = await buildAutoCompressedMessages(helper.adapter, helper.config, helper.model, messages, settings.compressThreshold, names, settings.historyKeepTokens);
        return { ...result, pricing: getModelPricing(helper.providerId, helper.model) };
      },
      insert: async (args) => {
        const inserted = await dispatch(insertCompressionSummary({ chatId, ...args })).unwrap();
        if ("skipped" in inserted) return false;
        dispatch(fetchChatById(chatId));
        return true;
      },
    });
    if (outcome.status === "failed") {
      console.warn("Auto-compression failed, continuing with full history.", outcome.error);
      return { error: outcome.error };
    }
    if (outcome.status === "done" && outcome.result.usage) {
      const { usage, pricing } = outcome.result;
      const cost = (usage.inputTokens / 1_000_000) * pricing.input + (usage.outputTokens / 1_000_000) * pricing.output;
      await dispatch(incrementChatUsage({ chatId, tokens: usage.totalTokens || 0, cost }));
    }
    return {};
  }
);

// Same as autoCompressChat, for an adventure's narrator/player turns.
export const autoCompressAdventure = createAsyncThunk(
  "ai/autoCompressAdventure",
  async ({ adventureId, messages, names }: { adventureId: number; messages: Message[]; names?: TranscriptNames }, { getState, dispatch }) =>
    runAutoCompression((getState() as RootState).settings, messages, names, async (args) => {
      const inserted = await dispatch(insertAdventureCompressionSummary({ adventureId, ...args })).unwrap();
      return inserted.content;
    })
);

// Async Thunk for compressing chat history (manual "Compress" button)
export const compressChatHistory = createAsyncThunk(
  "ai/compressHistory",
  async ({ messages, names, contentRating }: { messages: Message[]; names?: TranscriptNames; contentRating?: ContentRating }, { getState, rejectWithValue }) => {
    try {
      const helper = await resolveHelperCall((getState() as RootState).settings, { job: "summaries", cheap: true, notes: true, rating: contentRating });
      return await performChatCompression(helper.adapter, helper.config, helper.providerId, helper.model, formatTranscript(messages, names));
    } catch (error: any) {
      console.error("AI Compress Error:", error);
      return rejectWithValue(error.message || "Failed to compress history.");
    }
  }
);

// "End chapter": summarizes the conversation since the last summary into a
// titled chapter - a short recap of just this chapter, plus the usual
// whole-story summary the next replies build on.
export const summarizeChapter = createAsyncThunk(
  "ai/summarizeChapter",
  async ({ messages, names, contentRating }: { messages: Message[]; names?: TranscriptNames; contentRating?: ContentRating }, { getState, rejectWithValue }) => {
    try {
      const helper = await resolveHelperCall((getState() as RootState).settings, { job: "summaries", cheap: true, notes: true, rating: contentRating });
      const { summary: reply, usage } = await summarizeConversation(
        helper.adapter, helper.config, helper.model, formatTranscript(messages, names), undefined, CHAPTER_INSTRUCTIONS
      );
      const parsed = parseChapterReply(reply);
      if (!parsed.summary) throw new Error("The model returned an empty summary.");
      const tokens = usage?.totalTokens || 0;
      const cost = usage ? estimateUsageCost(helper.providerId, helper.model, usage) : 0;
      return { ...parsed, tokens, cost };
    } catch (error: any) {
      console.error("Chapter summary error:", error);
      return rejectWithValue(error.message || "Failed to summarize the chapter.");
    }
  }
);

// Character diary (#5): one background call writing a short private entry
// in the character's voice about the recent conversation.
export const writeDiaryEntry = createAsyncThunk(
  "ai/writeDiaryEntry",
  async (
    { charName, userName, recentMessages, names, previousEntry, others }: { charName: string; userName: string; recentMessages: Message[]; names?: TranscriptNames; previousEntry?: DiaryEntry; others?: string[] },
    { getState, rejectWithValue }
  ) => {
    try {
      const helper = await resolveHelperCall((getState() as RootState).settings, { job: "helpers" });
      const prompt = buildDiaryPrompt(charName, userName, formatTranscript(recentMessages, names), previousEntry, others);
      tagPurpose("memory");
      const result = await helper.adapter.generateOnce(prompt, helper.model, helper.config);
      return cleanDiaryEntry(result.text);
    } catch (error: any) {
      console.error("Diary entry error:", error);
      return rejectWithValue(error.message || "Failed to write a diary entry.");
    }
  }
);

// "Previously on..." (#46): a short recap for a user coming back after a
// few days, on the cheaper background model when one is set.
export const writeRecap = createAsyncThunk(
  "ai/writeRecap",
  async ({ messages, names, contentRating }: { messages: Message[]; names: TranscriptNames; contentRating?: ContentRating }, { getState, rejectWithValue }) => {
    try {
      const helper = await resolveHelperCall((getState() as RootState).settings, { job: "summaries", cheap: true, notes: true, rating: contentRating });
      const prompt = buildRecapPrompt(formatTranscript(recentForRecap(messages), names), latestStorySummary(messages), names.charName || "the character", names.userName || "the user");
      tagPurpose("memory");
      const result = await helper.adapter.generateOnce(prompt, helper.model, helper.config);
      const text = cleanRecap(result.text);
      if (!text) throw new Error("The recap came back empty.");
      return text;
    } catch (error: any) {
      return rejectWithValue(error.message || "Failed to write the recap.");
    }
  }
);

// Bare one-shot call with a caller-built instruction and no history - backs the
// Character Editor's "AI assist" buttons (expand a personality idea, draft a
// greeting from the scenario). Same generateOnce path summarization/memory
// extraction use, just with a freeform instruction instead of a fixed prompt.
// Character from a photo (#92): a one-off call with a picture, so it needs a
// model that can see it - the helper model when it can, else the chat model.
// Unlike chat photos, there's no describing it in words first: the look is
// the whole point.
// A model that sees pictures: the helper model if it can, else the chat
// model if it can, else none.
const visionCall = async (settings: RootState["settings"]) => {
  const helper = await resolveHelperCall(settings, { job: "helpers" }).catch(() => undefined);
  if (helper && modelSeesImages(helper.providerId, helper.model)) return helper;
  if (!modelSeesImages(settings.chatProvider, settings.selectedModel)) return undefined;
  const adapter = CHAT_PROVIDERS[settings.chatProvider] || CHAT_PROVIDERS.gemini;
  const config = await resolveProviderConfig(settings.chatProvider, adapter.capabilities.requiresBaseUrl);
  if (!config.apiKey && adapter.capabilities.requiresApiKey) throw new Error("API key is missing. Please log in.");
  return { providerId: settings.chatProvider, adapter, config, model: settings.selectedModel };
};

// The automatic check (comfyui/pictureCheck.ts): what's wrong with the
// picture, if anything, and what asking cost. No model that sees pictures,
// or a failed call, counts as a pass.
const checkPicture = async (settings: RootState["settings"], image: string, prompt: string, signal?: AbortSignal, face?: string): Promise<{ failure?: string; usage?: UsageInfo; providerId?: string; model?: string }> => {
  try {
    const call = await visionCall(settings);
    if (!call || signal?.aborted) return {};
    const images = await appendCharacterImages([image]);
    if (!images.length) return {};
    // Their main photo beside it, to see whether it's still them.
    const reference = face ? await appendCharacterImages([face]).catch(() => []) : [];
    images.push(...reference);
    tagPurpose("picture-check");
    const result = await call.adapter.generateChat({ model: call.model, history: [], prompt: pictureCheckPrompt(prompt, reference.length > 0), promptImages: images, signal }, call.config);
    return { failure: pictureCheckFailure(result.text), usage: result.usage, providerId: call.providerId, model: call.model };
  } catch {
    return {};
  }
};

export const generateAssistTextWithImage = createAsyncThunk(
  "ai/generateAssistTextWithImage",
  async ({ instruction, image }: { instruction: string; image: string }, { getState, rejectWithValue }) => {
    try {
      const settings = (getState() as RootState).settings;
      const images = await appendCharacterImages([image]);
      if (images.length === 0) throw new Error("Couldn't read that photo. Try another one.");
      const call = await visionCall(settings);
      if (!call) {
        throw new Error("Your chat model can't see pictures. Pick one that can (a GPT-4o, Claude, Gemini or vision model) in Settings › Text Generation, as the chat or helper model.");
      }
      tagPurpose("helper");
      const result = await call.adapter.generateChat({ model: call.model, history: [], prompt: instruction, promptImages: images }, call.config);
      return result.text.trim();
    } catch (error: any) {
      console.error("AI Assist Error:", error);
      return rejectWithValue(error.message || "Failed to generate text.");
    }
  }
);

// What a helper call was for, in the token log (tokenUsage.ts): the
// caller's own word for it, or background life by its kind.
const backgroundPurpose = (activity: { kind: string } | undefined, purpose: string | undefined) =>
  purpose || (activity ? `life:${activity.kind}` : "background");

export const generateAssistText = createAsyncThunk(
  "ai/generateAssistText",
  // `background`: use the cheaper background model (see resolveHelperCall),
  // for helpers like reply suggestions that run after every reply.
  // `activity` (#131): a background job's call, noted in the activity log
  // with its estimated cost.
  // `worldId`: the world a background call is about, when no character is
  // named in `activity`; either way its brief goes first (worldBrief.ts).
  // `replyKind` (#214): which prompt this is, for the helper reply log.
  async ({ instruction, background = false, activity, worldId, replyKind, purpose }: { instruction: string; background?: boolean; purpose?: string; activity?: Omit<ActivityEntry, "id" | "at" | "cost"> & { at?: number }; worldId?: number; replyKind?: ReplyKind }, { getState, rejectWithValue }) => {
    const keep = (reply: string, model: string) => void recordReply({ instruction, reply, model, kind: replyKind, fallbackKind: activity?.kind });
    try {
      const state = getState() as RootState;
      const settings = state.settings;
      if (background) {
        const about = state.character.characters.find((c) => c.id === activity?.characterId);
        const briefWorld = state.world.worlds.find((w) => w.id === (worldId ?? about?.worldId));
        // A world's limit and quiet hours (#192), for life in the background.
        const callWorld = briefWorld ? briefWorld.id : null;
        if (activity && !backgroundAllowed(callWorld, Date.now())) throw new Error("Background life is paused in this world (quiet hours or today's limit).");
        // A reply you're waiting for comes first (2026-10-27): background
        // life holding the provider at the same moment can push your reply
        // into a rate limit. It tries again on its next turn.
        if (activity && state.ai.loading) throw new Error("A reply is being written; background life waits its turn.");
        if (activity) countBackgroundCall(callWorld, Date.now());
        const brief = buildWorldBrief(briefWorld, activity?.at ?? Date.now(), { events: briefWorld ? featureOn(briefWorld.id, "events") : false, history: briefWorld ? cachedTimeline(briefWorld.id) : undefined });
        // Background life on this device (#199): free, on the in-browser
        // model; other helper work (memory, suggestions) stays on the helper.
        const local = activity ? onDeviceModel() : undefined;
        if (local) {
          const adapter = CHAT_PROVIDERS.webllm;
          const config = await resolveProviderConfig("webllm", adapter.capabilities.requiresBaseUrl);
          tagPurpose(backgroundPurpose(activity, purpose));
          const result = await adapter.generateOnce(withWorldBrief(instruction, brief), local, config);
          logActivity({ ...activity!, ...(briefWorld ? { world: briefWorld.name } : {}) });
          keep(result.text, local);
          return result.text.trim();
        }
        const helper = await resolveHelperCall(settings, { job: "helpers", cheap: !activity });
        tagPurpose(backgroundPurpose(activity, purpose));
        const result = await helper.adapter.generateOnce(withWorldBrief(instruction, brief), helper.model, helper.config);
        if (activity) {
          const cost = isFreeProvider(helper.providerId) ? undefined : estimateCallCost({ kind: "text", providerId: helper.providerId, model: helper.model, usage: result.usage });
          // Which world it happened in (#146), for the log's rows and filter.
          const who = state.character.characters.find((c) => c.id === activity.characterId);
          const world = who?.worldId ? state.world.worlds.find((w) => w.id === who.worldId)?.name : undefined;
          logActivity({ ...activity, cost, ...(world ? { world } : {}) });
        }
        keep(result.text, helper.model);
        return result.text.trim();
      }
      const chatProviderId = settings.chatProvider;
      const chatAdapter = CHAT_PROVIDERS[chatProviderId] || CHAT_PROVIDERS.gemini;
      const chatConfig = await resolveProviderConfig(chatProviderId, chatAdapter.capabilities.requiresBaseUrl);
      if (!chatConfig.apiKey && chatAdapter.capabilities.requiresApiKey) {
        throw new Error("API key is missing. Please log in.");
      }
      tagPurpose("helper");
      const result = await chatAdapter.generateOnce(instruction, settings.selectedModel, chatConfig);
      keep(result.text, settings.selectedModel);
      return result.text.trim();
    } catch (error: any) {
      console.error("AI Assist Error:", error);
      return rejectWithValue(error.message || "Failed to generate text.");
    }
  }
);

// Generates a character portrait image from a text prompt. Uses the configured
// image provider (Gemini Imagen / OpenAI DALL-E / SD WebUI) with a simple
// portrait-optimized prompt rather than the full deriveImagePrompt pipeline
// (which expects chat history and a conversational context).
// A chat backdrop (#13): a wide, empty scene of where the story is set, in
// the character's art style, on whatever image provider is set up.
export const generateBackdropImage = createAsyncThunk(
  "ai/generateBackdropImage",
  async ({ setting, artStyle }: { setting: string; artStyle?: ArtStyle }, { getState, rejectWithValue }) => {
    try {
      const settings = (getState() as RootState).settings;
      const imageProviderId = settings.imageProvider;
      const useSdWebui = imageProviderId === "sdwebui";
      const imageConfig = useSdWebui
        ? { apiKey: null }
        : await resolveProviderConfig(imageProviderId, IMAGE_PROVIDERS[imageProviderId]?.capabilities.requiresBaseUrl || false);
      const target = resolveImagePromptTarget({ providerId: imageProviderId, imageModel: settings.imageModel, sdWebuiModel: settings.sdWebuiModel, artStyle: artStyle || DEFAULT_ART_STYLE });
      const result = await generateImage(
        imageProviderId, imageConfig, useSdWebui, settings.imageModel,
        await rewordForTagModel(settings, target, buildBackdropPrompt(setting, ART_STYLE_CLAUSES[artStyle || DEFAULT_ART_STYLE])),
        useSdWebui ? { width: 1024, height: 576 } : {},
        undefined, undefined, settings.safetySettings, undefined, settings.geminiImageSize, "16:9", undefined, undefined, artStyle || DEFAULT_ART_STYLE, toneRewriter(settings)
      );
      if (!result.images || result.images.length === 0) throw new Error(result.warning?.replace(/^\s*\[Warning:\s*|\]\s*$/g, "") || "No image was generated. Check your image provider in Settings.");
      return result.images[0];
    } catch (error: any) {
      return rejectWithValue(error.message || "Failed to make a backdrop.");
    }
  }
);

// A World's map (#66): a wide illustrated map with its places as landmarks.
export const generateWorldMapImage = createAsyncThunk(
  "ai/generateWorldMapImage",
  async ({ world, places, artStyle }: { world: Pick<World, "name" | "premise" | "tone">; places: string[]; artStyle?: ArtStyle }, { getState, rejectWithValue }) => {
    try {
      const settings = (getState() as RootState).settings;
      const imageProviderId = settings.imageProvider;
      const useSdWebui = imageProviderId === "sdwebui";
      const imageConfig = useSdWebui
        ? { apiKey: null }
        : await resolveProviderConfig(imageProviderId, IMAGE_PROVIDERS[imageProviderId]?.capabilities.requiresBaseUrl || false);
      const target = resolveImagePromptTarget({ providerId: imageProviderId, imageModel: settings.imageModel, sdWebuiModel: settings.sdWebuiModel, artStyle: artStyle || DEFAULT_ART_STYLE });
      const result = await generateImage(
        imageProviderId, imageConfig, useSdWebui, settings.imageModel,
        await rewordForTagModel(settings, target, buildMapPrompt(world, places, ART_STYLE_CLAUSES[artStyle || DEFAULT_ART_STYLE])),
        useSdWebui ? { width: 1024, height: 768 } : {},
        undefined, undefined, settings.safetySettings, undefined, settings.geminiImageSize, "4:3", undefined, undefined, artStyle || DEFAULT_ART_STYLE, toneRewriter(settings)
      );
      if (!result.images || result.images.length === 0) throw new Error(result.warning?.replace(/^\s*\[Warning:\s*|\]\s*$/g, "") || "No image was generated. Check your image provider in Settings.");
      return result.images[0];
    } catch (error: any) {
      return rejectWithValue(error.message || "Failed to draw the map.");
    }
  }
);

export const generateAvatarImage = createAsyncThunk(
  "ai/generateAvatarImage",
  async (
    { name, appearance, visualTags, appearanceImages, emotion, artStyle, hint, localImageSettings, imagePresetId, fullLength }: { imagePresetId?: string; fullLength?: boolean; name: string; appearance?: string; visualTags?: string; appearanceImages?: string[]; emotion?: string; artStyle?: ArtStyle; hint?: string; localImageSettings?: LocalImageSettings },
    { getState, rejectWithValue }
  ) => {
    try {
      const state = getState() as RootState;
      const settings = state.settings;
      // The character's own image preset, when they have one.
      const { settings: imageSettings, overrides: imageOverrides } = imageSetupFor(settings, imagePresetId);

      const imageProviderId = imageSettings.imageProvider;
      const useSdWebui = imageProviderId === "sdwebui";
      const imageConfig = useSdWebui
        ? { apiKey: null }
        : await resolveProviderConfig(imageProviderId, IMAGE_PROVIDERS[imageProviderId]?.capabilities.requiresBaseUrl || false);
      const imageModelName = imageSettings.imageModel;

      // Build a portrait-optimized prompt from the character's appearance (no name: image models never get one, see hideNames.ts).
      // For an emotion portrait, the reference images (ideally including the
      // existing neutral portrait) keep it recognizably the same character
      // while the prompt's only job is to change the expression/pose.
      // The style clause is pinned explicitly (rather than left as a vague
      // "stylized") so separate generation calls for the same character don't
      // drift between anime/realistic/in-between looks.
      const styleClause = ART_STYLE_CLAUSES[artStyle || DEFAULT_ART_STYLE];
      const parts = ["Character portrait"];
      // The locked look first (#34), so every portrait and mood variant
      // starts from the same fixed traits; the free text adds the rest.
      if (visualTags?.trim()) parts.push(visualTags.trim());
      if (appearance) parts.push(appearance);
      if (emotion) parts.push(`Showing a clear, unmistakable "${emotion}" facial expression and body language, same character and outfit as usual`);
      if (hint) parts.push(`Also incorporate this direction: ${hint}`);
      // An outfit's own picture has to show all of it, shoes included.
      parts.push(`${fullLength ? "Full length, standing, facing the viewer, the whole outfit in view from head to shoes" : "Head and shoulders"}, 3:4 aspect ratio, ${styleClause}, high quality, detailed`);
      // Emotion portraits are meant to eventually render as a backgroundless
      // sprite (see portraitUtils.ts's removeChromaKeyBackground), so they get
      // a specific, unnatural chroma-key backdrop instead of the main avatar's
      // ordinary "plain background" - magenta rather than the traditional
      // green-screen green, since green shows up far more often in character
      // coloring (eyes, clothing, magic effects) and would get punched out
      // along with the real background. The main avatar (no emotion) keeps
      // the plain-background look with no chroma-key/removal step applied.
      parts.push(
        emotion
          ? 'Solid, perfectly flat, uniform chroma-key background in pure magenta (hex #FF00FF) - no gradient, no shadow, no vignette, no texture, the entire background must be one single uniform color for background removal, only the character visible in the foreground, PNG output'
          : "Plain, uncluttered solid-color background, no scenery or props, only the character visible, PNG output"
      );
      const target = resolveImagePromptTarget({
        providerId: imageProviderId,
        imageModel: imageModelName,
        sdWebuiModel: settings.sdWebuiModel,
        falCheckpoint: imageOverrides?.falLora?.checkpoint,
        calibration: imageOverrides?.calibration,
        hasReference: Boolean(appearanceImages?.length),
        referenceMode: localImageSettings?.referenceMode,
        artStyle: artStyle || DEFAULT_ART_STYLE,
      });
      const prompt = await rewordForTagModel(settings, target, parts.join(". ") + ".");

      const result = await generateImage(
        imageProviderId, imageConfig, useSdWebui, imageModelName,
        prompt, {}, // no SD-specific params
        appearanceImages, name,
        imageSettings.safetySettings, undefined, settings.geminiImageSize, "3:4", undefined, localImageSettings, artStyle || DEFAULT_ART_STYLE, toneRewriter(settings), imageOverrides
      );

      if (!result.images || result.images.length === 0) {
        throw new Error("No image was generated. The image provider returned an empty result.");
      }

      return { images: result.images };
    } catch (error: any) {
      console.error("Avatar generation error:", error);
      return rejectWithValue(error.message || "Failed to generate avatar.");
    }
  }
);

// Illustrates one adventure narrator turn: asks the text model for a scene
// prompt (skipped when regenerating with an existing one), then renders a wide
// image with reference photos of whichever cast members the narration names,
// plus the player's persona photos. Saved to the Image Save Directory the
// same way chat images are, so callers get back local: refs when possible.
// Whether a story person is named in the narration, as a whole word.
const namedIn = (text: string, name: string): boolean =>
  new RegExp(`(^|[^\\p{L}\\p{N}])${name.trim().replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}($|[^\\p{L}\\p{N}])`, "iu").test(text);

export const generateAdventureSceneImage = createAsyncThunk(
  "ai/generateAdventureSceneImage",
  async (
    { narration, world, cast, persona, artStyle, existingImagePrompt, castEmotions, requestedFocus, includeFullCast, adults, storyCast }: { narration: string; world?: World; cast: Character[]; persona?: UserProfile; artStyle?: ArtStyle; existingImagePrompt?: string; castEmotions?: Record<number, string>; requestedFocus?: string; includeFullCast?: boolean; adults?: boolean; storyCast?: StoryCastMember[] },
    { getState, rejectWithValue }
  ) => {
    try {
      const state = getState() as RootState;
      const settings = state.settings;

      const imageProviderId = settings.imageProvider;
      const useSdWebui = imageProviderId === "sdwebui";
      const imageConfig = useSdWebui
        ? { apiKey: null }
        : await resolveProviderConfig(imageProviderId, IMAGE_PROVIDERS[imageProviderId]?.capabilities.requiresBaseUrl || false);
      const imageModelName = settings.imageModel;

      let tokens = 0;
      let cost = 0;
      const trackUsage = (usage: UsageInfo | undefined, providerId: string, modelName: string) => {
        if (!usage) return;
        tokens += usage.totalTokens;
        cost += estimateUsageCost(providerId, modelName, usage);
      };

      // Normally only NPCs the narration names; an explicit request can ask for everyone.
      const presentCast = includeFullCast ? cast : findCastInNarration(narration, cast);
      // The story's own people (#259) with a look, when they're in the scene
      // and no card plays them: their look is locked in like a card's.
      const storyLocks: AppearanceLock[] = (storyCast || [])
        .filter((m) => !m.playedById && m.look?.trim() && m.name.trim() && (includeFullCast || namedIn(narration, m.name)))
        .map((m) => ({ name: m.name.trim(), visualTags: m.look!.trim() }));
      const hasReferences = presentCast.some((c) => c.appearanceImages?.length) || Boolean(persona?.avatar || persona?.appearanceImages?.length);
      const sceneTarget = resolveImagePromptTarget({ providerId: imageProviderId, imageModel: imageModelName, sdWebuiModel: settings.sdWebuiModel, hasReference: hasReferences, artStyle: artStyle || DEFAULT_ART_STYLE });
      let imagePrompt = existingImagePrompt;
      if (!imagePrompt) {
        // The picture prompt model when one is chosen; this call already
        // gets only the scene, never the adventure's whole story.
        const pictureWriter = await resolvePicturePromptCall(settings);
        const writerId = pictureWriter?.providerId || settings.chatProvider;
        const writerModel = pictureWriter?.model || settings.selectedModel;
        const chatAdapter = pictureWriter?.adapter || CHAT_PROVIDERS[settings.chatProvider] || CHAT_PROVIDERS.gemini;
        const chatConfig = pictureWriter?.config || await resolveProviderConfig(settings.chatProvider, chatAdapter.capabilities.requiresBaseUrl);
        if (!chatConfig.apiKey && chatAdapter.capabilities.requiresApiKey) {
          throw new Error("API key is missing. Please log in.");
        }
        const instruction = buildAdventureSceneImageInstruction(
          stripLeakedBase64(narration), world, presentCast, persona,
          ART_STYLE_CLAUSES[artStyle || DEFAULT_ART_STYLE], settings.imageGenPrompt, sceneTarget,
          { castEmotions, requestedFocus, includeFullCast }
        ) + (storyLocks.length ? `\n\n${buildAppearanceLockInstruction(storyLocks)}` : "");
        tagPurpose("picture-prompt");
        const derivation = await chatAdapter.generateOnce(instruction, writerModel, chatConfig);
        trackUsage(derivation.usage, writerId, writerModel);
        imagePrompt = derivation.text.trim() || narration;
      }
      if (looksLikePromptRefusal(imagePrompt)) throw new Error(IMAGE_PROMPT_REFUSED_MESSAGE);
      // Each drawn NPC's locked look (#34), guaranteed in the final prompt.
      imagePrompt = applyAppearanceLocks(imagePrompt, [...appearanceLocksFor(presentCast), ...storyLocks], sceneTarget.tags ? "tags" : "sentences");

      const references: RoomReferenceCharacter[] = presentCast
        .filter((c) => c.appearanceImages && c.appearanceImages.length > 0)
        .map((c) => ({ name: c.name, images: withOutfitPicture(c.appearanceImages!, outfitPictureFor([c], imageProviderId, imagePrompt!, c.appearanceImages, c.name)) }));
      const personaImages = [...(persona?.avatar ? [persona.avatar] : []), ...(persona?.appearanceImages || [])];
      if (personaImages.length > 0) {
        references.push({ name: `${persona?.name || "The player"} (the player)`, images: personaImages });
      }

      // Always the named-reference path (never a single "speaking character"),
      // since a scene has no one subject the way a chat reply does. A scene
      // of one person (a status photo) still gets their seed and LoRA.
      const solo = presentCast.length === 1 ? presentCast[0] : undefined;
      const result = await generateImage(
        imageProviderId, imageConfig, useSdWebui, imageModelName, imagePrompt,
        useSdWebui ? { width: 768, height: 512 } : {},
        // A story confirmed adult (#259) counts for "Off for 18+", like a chat of adults.
        undefined, solo?.name, imageSafetyFor(settings.safetySettings, adults ?? allAdults(cast)), undefined, settings.geminiImageSize, "16:9",
        references.length > 0 ? references : undefined, solo?.localImageSettings, artStyle || DEFAULT_ART_STYLE, toneRewriter(settings), undefined,
        // The cast without photos, and the player, by name.
        [...presentCast.map((c) => c.name), ...storyLocks.map((l) => l.name), ...(persona?.name ? [persona.name] : [])]
      );
      trackUsage(result.usage, imageProviderId, imageModelName);

      if (!result.images || result.images.length === 0) {
        throw new Error("No image was generated. Check your image provider in Settings.");
      }

      const images = [...result.images];
      await extractAndSaveBase64ImagesLocally("", images);
      return { images, imagePrompt, tokens, cost };
    } catch (error: any) {
      console.error("Adventure scene image error:", error);
      return rejectWithValue(error.message || "Failed to illustrate the scene.");
    }
  }
);

// The image playground (#238): a picture from your own prompt and the
// reference photos you pick, with the image provider from Settings, to try
// prompts, models and references without a chat. Nothing is saved: the
// picture comes back as data for the page, and no chat, character or
// album is touched.
export interface PlaygroundPerson {
  name: string;
  images: string[]; // the reference photos chosen for this try
  visualTags?: string; // their locked look (#34), when "add locked looks" is on
}
export const generatePlaygroundImage = createAsyncThunk(
  "ai/generatePlaygroundImage",
  async (
    { prompt, people, adults, aspectRatio, artStyle, writeWithAI, addLocks, model }: { prompt: string; people: PlaygroundPerson[]; adults?: boolean; aspectRatio: string; artStyle: ArtStyle; writeWithAI: boolean; addLocks: boolean; model?: string },
    { getState, rejectWithValue, signal }
  ) => {
    try {
      const settings = (getState() as RootState).settings;
      const imageProviderId = settings.imageProvider;
      const useSdWebui = imageProviderId === "sdwebui";
      const imageConfig = useSdWebui ? { apiKey: null } : await resolveProviderConfig(imageProviderId, IMAGE_PROVIDERS[imageProviderId]?.capabilities.requiresBaseUrl || false);
      const imageModelName = model?.trim() || settings.imageModel;
      const target = resolveImagePromptTarget({ providerId: imageProviderId, imageModel: imageModelName, sdWebuiModel: settings.sdWebuiModel, hasReference: people.some((p) => p.images.length > 0), artStyle });
      // As written, or written by the helper the way a chat picture is.
      let finalPrompt = prompt.trim();
      if (writeWithAI) {
        const helper = await resolvePictureWriter(settings);
        finalPrompt = (await composeImagePrompt(helper.adapter, helper.config, helper.model, { target, scene: finalPrompt, baseStyle: settings.imageGenPrompt, artStyleClause: ART_STYLE_CLAUSES[artStyle], safetySettings: settings.safetySettings, signal })).prompt;
      }
      if (addLocks) finalPrompt = applyAppearanceLocks(finalPrompt, people.flatMap((p) => (p.visualTags?.trim() ? [{ name: p.name, visualTags: p.visualTags.trim() }] : [])), target.tags ? "tags" : "sentences");
      const started = Date.now();
      // One person goes as the picture's subject, as in a 1:1 chat; several
      // go as named references, as in a group. Everyone picked is named so
      // their name is kept from the image model, photos or not.
      const group = people.length > 1;
      const one = people[0];
      const result = await generateImage(
        imageProviderId, imageConfig, useSdWebui, imageModelName, finalPrompt, {},
        group || !one?.images.length ? undefined : one.images, group ? undefined : one?.name,
        imageSafetyFor(settings.safetySettings, adults), signal, settings.geminiImageSize, aspectRatio,
        group ? people.map((p) => ({ name: p.name, images: p.images })) : undefined,
        undefined, artStyle, toneRewriter(settings)
      );
      // The prompt as the image model got it: names swapped the same way.
      const sent = withoutNames(finalPrompt, nameLabels(group ? [undefined, ...people.map((p) => p.name)] : [one?.name]));
      return { images: result.images, prompt: sent, warning: result.warning?.replace(/^\s*\[Warning: |\]\s*$/g, "").trim() || undefined, ms: Date.now() - started, model: imageModelName, provider: imageProviderId };
    } catch (error: any) {
      if (error instanceof ImagePromptRefusedError) return rejectWithValue(IMAGE_PROMPT_REFUSED_MESSAGE);
      return rejectWithValue(error?.message || "Couldn't make the picture.");
    }
  }
);

// The content test (imageCalibration.ts), one step at a time so the page
// can show each as it lands. A test picture is drawn once, with no tone-down
// or retry, and has nobody's photos in it. It's an adult by its own prompt,
// so "Off for 18+" counts it as one.
export const drawTestPicture = createAsyncThunk(
  "ai/drawTestPicture",
  async ({ prompt, model }: { prompt: string; model?: string }, { getState, rejectWithValue, signal }) => {
    try {
      const settings = (getState() as RootState).settings;
      const imageProviderId = settings.imageProvider;
      const useSdWebui = imageProviderId === "sdwebui";
      const imageConfig = useSdWebui ? { apiKey: null } : await resolveProviderConfig(imageProviderId, IMAGE_PROVIDERS[imageProviderId]?.capabilities.requiresBaseUrl || false);
      const imageModelName = model?.trim() || settings.imageModel;
      const result = await generateImage(imageProviderId, imageConfig, useSdWebui, imageModelName, prompt, {}, undefined, undefined, imageSafetyFor(settings.safetySettings, true), signal, settings.geminiImageSize, "3:4");
      const warning = result.warning?.replace(/^\s*\[Warning: |\]\s*$/g, "").trim() || undefined;
      return { images: result.images, blocked: !result.images.length && Boolean(warning && looksBlocked(warning)), warning };
    } catch (error: any) {
      return rejectWithValue(error?.message || "Couldn't make the test picture.");
    }
  }
);

export const toneDownTestPrompt = createAsyncThunk(
  "ai/toneDownTestPrompt",
  async ({ prompt, level }: { prompt: string; level: 1 | 2 | 3 }, { getState, rejectWithValue }) => {
    try {
      return await toneRewriter((getState() as RootState).settings)(prompt, level);
    } catch (error: any) {
      return rejectWithValue(error?.message || "Couldn't tone the prompt down.");
    }
  }
);

export const writeCalibrationRules = createAsyncThunk(
  "ai/writeCalibrationRules",
  async ({ refused, accepted, model }: { refused: { level: number; prompt: string }[]; accepted: { level: number; prompt: string }; model: string }, { getState, rejectWithValue }) => {
    try {
      const helper = await resolvePictureWriter((getState() as RootState).settings);
      tagPurpose("picture-prompt");
      const result = await helper.adapter.generateOnce(buildCalibrationPrompt(refused, accepted, model), helper.model, helper.config);
      return cleanCalibrationRules(result.text);
    } catch (error: any) {
      return rejectWithValue(error?.message || "Couldn't write the rules.");
    }
  }
);

// Async Thunk for working out what to add, correct, drop or reconfirm in
// long-term memory from a slice of recent messages. Returns the changes, not
// a new list - the caller applies them (applyMemoryChanges) to the same
// `memory` snapshot it passed in, since the changes refer to it by index.
export const extractCharacterMemory = createAsyncThunk(
  "ai/extractCharacterMemory",
  async (
    { recentMessages, memory, pinnedMemory, names, contentRating }: { recentMessages: Message[]; memory: string[]; pinnedMemory: string[]; names?: TranscriptNames; contentRating?: ContentRating },
    { getState, rejectWithValue }
  ) => {
    try {
      const helper = await resolveHelperCall((getState() as RootState).settings, { job: "memory", cheap: true, notes: true, rating: contentRating });
      const conversationText = formatTranscript(recentMessages, names);

      const { changes } = await extractMemoryChanges(helper.adapter, helper.config, helper.model, conversationText, memory, pinnedMemory, names);
      return changes;
    } catch (error: any) {
      console.error("Memory extraction error:", error);
      return rejectWithValue(error.message || "Failed to extract memory.");
    }
  }
);

// AI Slice
const aiSlice = createSlice({
  name: AI,
  initialState,
  reducers: {
    clearResponse: (state) => {
      state.response = "";
      state.error = null;
    },
    setStreamingReply: (state, action: PayloadAction<{ key: string; text: string }>) => {
      state.streamingReply = action.payload;
    },
    // Only its own: another chat's reply may be streaming meanwhile.
    clearStreamingReply: (state, action: PayloadAction<string | undefined>) => {
      if (!action.payload || state.streamingReply?.key === action.payload) state.streamingReply = null;
    },
  },
  extraReducers: (builder) => {
    builder
      .addCase(generateAIResponse.pending, (state, action) => {
        state.loadingKeys.push(action.meta.arg.streamKey ?? "");
        state.loading = true;
        state.error = null;
      })
      .addCase(generateAIResponse.fulfilled, (state, action) => {
        dropLoadingKey(state, action.meta.arg.streamKey);
        state.response = action.payload.text;
        state.tokenCount = action.payload.tokenCount;
        state.costEstimate = action.payload.costEstimate;
      })
      .addCase(generateAIResponse.rejected, (state, action) => {
        dropLoadingKey(state, action.meta.arg.streamKey);
        // A reply that failed after its text streamed never becomes a message.
        if (action.meta.arg.streamKey && state.streamingReply?.key === action.meta.arg.streamKey) state.streamingReply = null;
        state.error = action.payload as string;
      })
      .addCase(compressChatHistory.pending, (state) => {
        state.compressing = true;
        state.error = null;
      })
      .addCase(compressChatHistory.fulfilled, (state) => {
        state.compressing = false;
      })
      .addCase(compressChatHistory.rejected, (state, action) => {
        state.compressing = false;
        state.error = action.payload as string;
      });
  },
});

export const { clearResponse, setStreamingReply, clearStreamingReply } = aiSlice.actions;
export default aiSlice.reducer;
