import {
  GoogleGenAI,
  Content,
  GenerateContentConfig,
  GenerateContentResponseUsageMetadata,
  SafetySetting,
  HarmCategory,
  HarmBlockThreshold,
  Part,
  ThinkingConfig,
  ThinkingLevel as GeminiThinkingLevel,
} from "@google/genai";
import { AISafetySettings } from "../../../types";
import { ChatMessage, UsageInfo } from "../types";
import {
  ChatCallOptions,
  ChatCallResult,
  ChatProviderAdapter,
  ImageGenCallOptions,
  ImageGenCallResult,
  ImageProviderAdapter,
  ProviderRuntimeConfig,
  ContentBlockedError,
  WebLookupRequest,
  WebLookupResult,
  cleanLookupText,
  webLookupPrompt,
  OnceCallOptions,
} from "./types";
import { ThinkingLevel, THINKING_HEADROOM, gemini3ThinkingLevel, geminiThinkingBudget, isGemini25, isGemini3 } from "../utils/thinking";

// Finish reasons meaning Gemini withheld output on content grounds, not a
// normal stop or length cutoff. RECITATION (copyright) is included since it
// equally leaves the reply empty.
const BLOCKING_FINISH_REASONS = new Set(["SAFETY", "PROHIBITED_CONTENT", "BLOCKLIST", "SPII", "RECITATION", "IMAGE_SAFETY"]);

// Returns why a response chunk was blocked, if it was.
const blockReasonOf = (response: { promptFeedback?: { blockReason?: string }; candidates?: { finishReason?: string }[] }): string | undefined => {
  const promptBlock = response.promptFeedback?.blockReason;
  if (promptBlock) return promptBlock;
  const finish = response.candidates?.[0]?.finishReason;
  return finish && BLOCKING_FINISH_REASONS.has(finish) ? finish : undefined;
};

const toGeminiRole = (role: ChatMessage["role"]): "user" | "model" => (role === "assistant" ? "model" : "user");

const toGeminiHistory = (history: ChatMessage[]): Content[] =>
  history.map((m) => ({ role: toGeminiRole(m.role), parts: [{ text: m.text || " " }] }));

// Thinking is billed as output, so it counts as output here: leaving it out
// made thinking models' replies look far cheaper than they were.
export const normalizeUsage = (usage?: GenerateContentResponseUsageMetadata): UsageInfo | undefined => {
  if (!usage) return undefined;
  const inputTokens = usage.promptTokenCount || 0;
  const outputTokens = (usage.candidatesTokenCount || 0) + (usage.thoughtsTokenCount || 0);
  const cachedInputTokens = usage.cachedContentTokenCount || 0;
  return {
    inputTokens, outputTokens, totalTokens: usage.totalTokenCount || inputTokens + outputTokens,
    ...(cachedInputTokens ? { cachedInputTokens } : {}),
  };
};

// BLOCK_NONE still lets Gemini withhold a reply it scores as highly likely
// to be harmful; OFF turns the adjustable filter off. Text models from
// Gemini 2.0 on take OFF; image models and older ones keep BLOCK_NONE.
export const acceptsOffThreshold = (model?: string): boolean => {
  const major = Number(model?.match(/^gemini-(\d+)/)?.[1]);
  return major >= 2 && !/image/i.test(model || "");
};

// Gemini is the only provider with a safety-settings concept - other adapters
// simply ignore this param. Settings' "Off" is stored as BLOCK_NONE and sent
// as OFF to the models that take it; stricter choices go as they are.
export const formatSafetySettings = (settings?: AISafetySettings, model?: string): SafetySetting[] | undefined => {
  if (!settings) return undefined;
  const off = acceptsOffThreshold(model) ? HarmBlockThreshold.OFF : HarmBlockThreshold.BLOCK_NONE;
  const threshold = (value?: string) => (!value || value === "BLOCK_NONE" ? off : (value as HarmBlockThreshold));
  return [
    { category: HarmCategory.HARM_CATEGORY_HARASSMENT, threshold: threshold(settings.harassment) },
    { category: HarmCategory.HARM_CATEGORY_HATE_SPEECH, threshold: threshold(settings.hate_speech) },
    { category: HarmCategory.HARM_CATEGORY_SEXUALLY_EXPLICIT, threshold: threshold(settings.sexual) },
    { category: HarmCategory.HARM_CATEGORY_DANGEROUS_CONTENT, threshold: threshold(settings.dangerous) },
  ];
};

// Gemini 2.5 takes a thinking budget in tokens, Gemini 3 a named level;
// other models get nothing. Thinking counts against maxOutputTokens, so a
// thinking model gets the level's headroom on top of the reply's budget.
export const thinkingFor = (model: string, level?: ThinkingLevel, maxOutputTokens?: number): { thinkingConfig?: ThinkingConfig; maxOutputTokens?: number } => {
  if (!level) return { maxOutputTokens };
  const withHeadroom = maxOutputTokens ? maxOutputTokens + THINKING_HEADROOM[level] : undefined;
  if (isGemini25(model)) {
    const budget = geminiThinkingBudget(model, level);
    return { thinkingConfig: { thinkingBudget: budget }, maxOutputTokens: budget === 0 ? maxOutputTokens : withHeadroom };
  }
  if (isGemini3(model)) {
    const named = gemini3ThinkingLevel(model, level);
    return { ...(named ? { thinkingConfig: { thinkingLevel: named as GeminiThinkingLevel } } : {}), maxOutputTokens: withHeadroom };
  }
  return { maxOutputTokens };
};

// Models that rejected frequency/presence penalties this session (Gemini 2.5
// Pro and others answer 400 "Penalty is not enabled for models/..."). Once a
// model is in here the penalties are simply left off for it, instead of
// every reply failing until the user clears the setting.
const modelsWithoutPenalties = new Set<string>();

const isPenaltyUnsupportedError = (e: unknown): boolean => {
  const message = e instanceof Error ? e.message : String(e);
  return /penalty/i.test(message) && /not (?:enabled|supported)|unsupported/i.test(message);
};

const generateChat = async (opts: ChatCallOptions, config: ProviderRuntimeConfig): Promise<ChatCallResult> => {
  const ai = new GoogleGenAI({ apiKey: config.apiKey || "" });
  const baseConfig: GenerateContentConfig = {
    ...thinkingFor(opts.model, opts.thinking, opts.maxOutputTokens),
    temperature: opts.temperature,
    safetySettings: formatSafetySettings(opts.safetySettings, opts.model),
    ...(opts.stopSequences?.length ? { stopSequences: opts.stopSequences.slice(0, 5) } : {}),
  };
  if (opts.systemInstruction) baseConfig.systemInstruction = opts.systemInstruction;
  const samplers = opts.samplers;
  if (samplers?.topP != null) baseConfig.topP = samplers.topP;
  if (samplers?.topK != null) baseConfig.topK = samplers.topK;
  const wantsPenalties = Boolean(samplers?.frequencyPenalty || samplers?.presencePenalty);

  const attempt = async (withPenalties: boolean): Promise<ChatCallResult> => {
    const modelConfig: GenerateContentConfig = { ...baseConfig };
    if (withPenalties) {
      if (samplers?.frequencyPenalty) modelConfig.frequencyPenalty = samplers.frequencyPenalty;
      if (samplers?.presencePenalty) modelConfig.presencePenalty = samplers.presencePenalty;
    }

    const chat = ai.chats.create({ model: opts.model, config: modelConfig, history: toGeminiHistory(opts.history) });
    const promptParts: Part[] = [
      ...(opts.promptImages || []).map((img): Part => ({ inlineData: { mimeType: img.mimeType, data: img.data } })),
      { text: opts.prompt },
    ];

    // sendMessage's per-call config replaces (rather than merges with) the chat's
    // config, so modelConfig has to be spread back in alongside the signal.
    const stream = await chat.sendMessageStream({ message: promptParts, config: { ...modelConfig, abortSignal: opts.signal } });

    let text = "";
    let usage: GenerateContentResponseUsageMetadata | undefined;
    let blockReason: string | undefined;
    let finishReason: string | undefined;
    for await (const chunk of stream) {
      if (opts.signal?.aborted) {
        console.log("AI response generation aborted by user.");
        break;
      }
      try {
        if (chunk.text) {
          text += chunk.text;
          opts.onToken?.(text);
        }
        if (chunk.usageMetadata) usage = chunk.usageMetadata;
        blockReason = blockReasonOf(chunk as any) || blockReason;
        finishReason = (chunk as any).candidates?.[0]?.finishReason || finishReason;
      } catch (e) {
        console.warn("Could not parse Gemini stream chunk:", e);
      }
    }

    // A block mid-reply leaves a partial text, which is kept (the user can
    // continue or regenerate); a block before any text is an error, not an
    // empty character message.
    if (blockReason && !text.trim()) throw new ContentBlockedError("Gemini", blockReason);
    return { text, usage: normalizeUsage(usage), finishReason };
  };

  const sendPenalties = wantsPenalties && !modelsWithoutPenalties.has(opts.model);
  try {
    return await attempt(sendPenalties);
  } catch (e) {
    // The model refuses the request outright before generating anything, so
    // retrying once without the penalties is safe (nothing was streamed).
    if (sendPenalties && isPenaltyUnsupportedError(e)) {
      console.warn(`${opts.model} doesn't support frequency/presence penalties; sending without them.`);
      modelsWithoutPenalties.add(opts.model);
      return attempt(false);
    }
    throw e;
  }
};

const generateOnce = async (
  prompt: string,
  model: string,
  config: ProviderRuntimeConfig,
  systemInstruction?: string,
  options?: OnceCallOptions
): Promise<ChatCallResult> => {
  const ai = new GoogleGenAI({ apiKey: config.apiKey || "" });
  const { thinkingConfig } = thinkingFor(model, options?.thinking);
  const modelConfig: GenerateContentConfig = thinkingConfig ? { thinkingConfig } : {};
  if (systemInstruction) modelConfig.systemInstruction = systemInstruction;
  // Background work on a chat gets the chat's own safety settings; without
  // them Gemini applies its defaults and blocks summaries of mature scenes.
  const safetySettings = formatSafetySettings(options?.safetySettings, model);
  if (safetySettings) modelConfig.safetySettings = safetySettings;

  const result = await ai.models.generateContent({ model, contents: prompt, config: modelConfig });
  const blockReason = blockReasonOf(result as any);
  const text = result.text?.trim() || "";
  if (blockReason && !text) throw new ContentBlockedError("Gemini", blockReason);
  return { text, usage: normalizeUsage(result.usageMetadata) };
};

// Web lookup and link reading (#270, #271): Gemini searches with Google
// Search grounding and opens a page with URL context, both run by Google.
const webLookup = async (request: WebLookupRequest, model: string, config: ProviderRuntimeConfig): Promise<WebLookupResult> => {
  const ai = new GoogleGenAI({ apiKey: config.apiKey || "" });
  const result = await ai.models.generateContent({
    model,
    contents: webLookupPrompt(request),
    config: { tools: [request.kind === "search" ? { googleSearch: {} } : { urlContext: {} }], abortSignal: request.signal },
  });
  const sources = (result.candidates?.[0]?.groundingMetadata?.groundingChunks || [])
    .map((chunk) => chunk.web)
    .filter((web): web is { uri: string; title?: string } => Boolean(web?.uri))
    .map((web) => ({ url: web.uri, title: web.title }));
  return { text: cleanLookupText(result.text || ""), sources: sources.length > 0 ? sources : undefined, usage: normalizeUsage(result.usageMetadata) };
};

export const geminiAdapter: ChatProviderAdapter = {
  id: "gemini",
  capabilities: { supportsImageGen: true, requiresApiKey: true, requiresBaseUrl: false },
  generateChat,
  generateOnce,
  webLookup,
};

const generateImage = async (opts: ImageGenCallOptions, config: ProviderRuntimeConfig): Promise<ImageGenCallResult> => {
  const ai = new GoogleGenAI({ apiKey: config.apiKey || "" });

  const promptParts: Part[] = [{ text: opts.prompt }];
  if (opts.referenceCharacters && opts.referenceCharacters.length > 0) {
    // Precedes each character's reference photo(s) with a text part naming
    // them, so a multi-character (group room) request doesn't hand the model
    // one undifferentiated pile of faces - it can tell which reference is
    // whose and place them correctly when the prompt calls for several
    // characters together.
    const namedRefs = opts.referenceCharacters.filter((ref) => ref.images.length > 0);
    for (const ref of namedRefs) {
      promptParts.push({ text: `Reference photo${ref.images.length > 1 ? "s" : ""} of ${ref.name} - match ${ref.name}'s face and appearance to this:` });
      for (const img of ref.images) {
        promptParts.push({ inlineData: { mimeType: img.mimeType, data: img.data } });
      }
    }
    // A room hands over every present character's reference photos regardless
    // of who the scene actually calls for (so "us together" requests work) -
    // this guardrail keeps that from leaking bystanders into a scene meant
    // for only one or two of them.
    if (namedRefs.length > 1) {
      promptParts.push({
        text: "Multiple reference characters were provided above only so you know what each named person looks like. Only actually depict the character(s) the description at the top calls for - leave out any reference character it doesn't mention.",
      });
    }
  } else {
    for (const img of opts.referenceImages || []) {
      promptParts.push({ inlineData: { mimeType: img.mimeType, data: img.data } });
    }
  }

  const imageConfig = (opts.imageSize || opts.aspectRatio)
    ? { imageSize: opts.imageSize, aspectRatio: opts.aspectRatio }
    : undefined;

  const imageRes = await ai.models.generateContent({
    model: opts.model,
    contents: promptParts,
    config: { safetySettings: formatSafetySettings(opts.safetySettings), abortSignal: opts.signal, imageConfig },
  });

  const images: string[] = [];
  const parts = imageRes.candidates?.[0]?.content?.parts || [];
  for (const part of parts) {
    if (part.inlineData) {
      images.push(`data:${part.inlineData.mimeType};base64,${part.inlineData.data}`);
    }
  }
  return { images, usage: normalizeUsage(imageRes.usageMetadata) };
};

export const geminiImageAdapter: ImageProviderAdapter = {
  id: "gemini",
  capabilities: { requiresApiKey: true, requiresBaseUrl: false },
  generateImage,
};
