import { ArtStyle, PrivacySettings, RoleplayStyle } from "../types";

export const YOU = "you";
export const AI = "ai";
export const MODEL = "model";
export const USER = "user";
export const DB_NAME = "ChatAppDB";
export const CHARACTER = "character";
export const WORLD = "world";
export const ADVENTURE = "adventure";
export const DEFAULT_ADVENTURE_CHOICE_COUNT = 3;
export const DEFAULT_TEMPRATURE = 0.7;
export const DEFAULT_PRIVACY: PrivacySettings = {
  blurNsfwMedia: true,
  discreetMode: false,
  lockAfterMinutes: 5,
};
export const DEFAULT_ROLEPLAY_STYLE: RoleplayStyle = {
  pov: "auto",
  actionsInAsterisks: false,
  neverSpeakForUser: true,
  timeAwareness: true,
  characterReactions: true,
  antiRepetition: true,
  relationshipSuggestions: true,
  customInstructions: "",
};
export const DEFAULT_OUTPUT_TOKENS = 1000;
export const DEFAULT_CHAT_LENGTH = 0;
export const DEFAULT_AI_MODEL = "gemini-2.5-flash";
export const DEFAULT_COMPRESS_THRESHOLD = 0; // Message count; 0 means do not compress automatically
// Recent chat kept word for word, in tokens (about 9,000 English words);
// older messages are summarised. 0 = never summarise by size (2026-10-30).
export const DEFAULT_HISTORY_KEEP_TOKENS = 12000;
export const DEFAULT_REPLY_LENGTH_LIMIT = 0; // 0 means no target length
export const DEFAULT_AUTO_SELFIE_FREQUENCY = 15; // % chance, once a character's auto-selfie is enabled
export const harmThresholds = [
    { label: "Off", value: "BLOCK_NONE" },
    { label: "Block high", value: "BLOCK_ONLY_HIGH" },
    { label: "Block medium+", value: "BLOCK_MEDIUM_AND_ABOVE" },
    { label: "Block low+", value: "BLOCK_LOW_AND_ABOVE" },
  ];
export const DEFAULT_SAFETY_SETTINGS = {
    harassment: "BLOCK_NONE",
    hate_speech: "BLOCK_NONE",
    sexual: "BLOCK_NONE",
    dangerous: "BLOCK_NONE",
};
// Text-generation models. All of the previous 1.x/2.0 lineup has been shut down by
// Google as of mid-2026 — keep this list to models that are actually live, ordered
// with the recommended default first (models[0] is the fallback if nothing is stored).
export const models = [
  "gemini-2.5-flash",
  "gemini-2.5-flash-lite",
  "gemini-2.5-pro",
  "gemini-3.5-flash-lite",
  "gemini-3.5-flash",
  "gemini-3.6-flash",
  "gemini-3.1-flash-lite",
  "gemini-3.1-pro-preview",
];
// Image-output-capable models, offered separately in the image-generation model
// picker. Kept distinct from `models` because most text models above can't emit images.
export const imageModels = [
  "gemini-2.5-flash-image",
  "gemini-3.1-flash-lite-image",
  "gemini-3.1-flash-image",
  "gemini-3-pro-image",
];
// Fixed vocabulary for Phase 8's Emotion Portraits - closed set so the model's
// reported mood reliably maps to a generated image key, and so generating "the
// full set" is a bounded batch rather than open-ended. "neutral" can have its
// own generated portrait like any other mood (a calm/resting expression,
// still chroma-keyed for transparency); until one's generated it simply falls
// back to the character's ordinary main portrait, same as any other
// ungenerated mood (see resolveEmotionPortrait, emotionUtils.ts).
export const EMOTIONS = ["neutral", "happy", "sad", "angry", "surprised", "excited", "shy", "scared", "thinking", "flirty", "embarrassed", "smug", "annoyed"];

export const ART_STYLES: { value: ArtStyle; label: string }[] = [
  { value: "anime", label: "Anime" },
  { value: "realistic", label: "Realistic" },
  { value: "3d", label: "3D Animated" },
];
export const DEFAULT_ART_STYLE: ArtStyle = "anime";

// Shared prompt clause per style - single source of truth for both the
// avatar/emotion-portrait generator (aiSlice.ts's generateAvatarImage) and
// the in-chat image-prompt deriver (imageGeneration.ts's deriveImagePrompt),
// so the two never describe a given style differently.
export const ART_STYLE_CLAUSES: Record<ArtStyle, string> = {
  anime: "Anime illustration art style, clean line art, cel-shaded coloring, vibrant anime aesthetic",
  realistic: "Photorealistic style, realistic photography, natural lighting and lifelike skin/hair detail",
  "3d": "3D animated movie style, Pixar/Disney-inspired character design, smooth stylized 3D rendering, soft global illumination, expressive large eyes",
};

// Rough USD-per-1M-token rates (standard tier) used only for the in-app cost estimate
// shown next to the token counter — not billing-accurate. Simplifications: pro-tier
// models with >200k-token pricing tiers use their <=200k rate; image models blend
// text + image output into a single rate dominated by the image-token cost, since the
// SDK's usageMetadata doesn't split text vs. image tokens out separately.
export const MODEL_PRICING: Record<string, { input: number; output: number }> = {
  "gemini-2.5-flash": { input: 0.30, output: 2.50 },
  "gemini-2.5-flash-lite": { input: 0.10, output: 0.40 },
  "gemini-2.5-pro": { input: 1.25, output: 10.00 },
  "gemini-3.5-flash-lite": { input: 0.30, output: 2.50 },
  "gemini-3.5-flash": { input: 1.50, output: 9.00 },
  "gemini-3.6-flash": { input: 1.50, output: 7.50 },
  "gemini-3.1-flash-lite": { input: 0.25, output: 1.50 },
  "gemini-3.1-pro-preview": { input: 2.00, output: 12.00 },
  "gemini-2.5-flash-image": { input: 0.30, output: 30.00 },
  "gemini-3.1-flash-lite-image": { input: 0.25, output: 30.00 },
  "gemini-3.1-flash-image": { input: 0.50, output: 60.00 },
  "gemini-3-pro-image": { input: 2.00, output: 120.00 },
};
// Non-Gemini provider model pricing, namespaced by "providerId:model" so a
// same-named model from a different vendor can never collide with the bare
// Gemini keys above. Rough USD-per-1M-token estimates, same caveats as above.
export const PROVIDER_MODEL_PRICING: Record<string, { input: number; output: number }> = {
  "openai:gpt-4.1": { input: 2.00, output: 8.00 },
  "openai:gpt-4.1-mini": { input: 0.40, output: 1.60 },
  "openai:gpt-4o": { input: 2.50, output: 10.00 },
  "openai:gpt-4o-mini": { input: 0.15, output: 0.60 },
  "openai:o4-mini": { input: 1.10, output: 4.40 },
  "anthropic:claude-fable-5-2": { input: 8.00, output: 40.00 },
  "anthropic:claude-opus-5-5": { input: 4.00, output: 20.00 },
  "anthropic:claude-opus-5": { input: 5.00, output: 25.00 },
  "anthropic:claude-opus-4-8": { input: 5.00, output: 25.00 },
  "anthropic:claude-sonnet-5-5": { input: 2.00, output: 10.00 },
  "anthropic:claude-sonnet-5": { input: 2.00, output: 10.00 },
  "anthropic:claude-haiku-5-5": { input: 0.10, output: 0.50 },
  "anthropic:claude-opus-4-1": { input: 15.00, output: 75.00 },
  "anthropic:claude-sonnet-4-5": { input: 3.00, output: 15.00 },
  "anthropic:claude-haiku-4-5": { input: 1.00, output: 5.00 },
  // DeepSeek V4 (2026-12) at its peak rates; off-peak hours are half.
  "deepseek:deepseek-flash": { input: 0.3, output: 1.2 },
  "deepseek:deepseek-v4-pro": { input: 1.32, output: 3.96 },
  "deepseek:deepseek-chat": { input: 0.28, output: 0.42 },
  "deepseek:deepseek-reasoner": { input: 0.56, output: 1.68 },
  "qwen:qwen-plus": { input: 0.40, output: 1.20 },
  "qwen:qwen-turbo": { input: 0.05, output: 0.20 },
  "qwen:qwen-max": { input: 1.60, output: 6.40 },
  "kimi:moonshot-v1-8k": { input: 0.20, output: 0.20 },
  "kimi:moonshot-v1-32k": { input: 0.40, output: 0.40 },
  "kimi:moonshot-v1-128k": { input: 1.00, output: 1.00 },
  "openai:gpt-image-1": { input: 5.00, output: 40.00 },
  "openai:dall-e-3": { input: 0, output: 40.00 },
};
// Fallback rate for a custom/unrecognized model string (e.g. hand-entered or from an
// imported settings file) so the estimate stays in a sane ballpark instead of reading $0.
export const DEFAULT_MODEL_PRICING = MODEL_PRICING["gemini-2.5-flash-lite"];

// Resolves cost-estimate pricing for any provider/model combination. Ollama is
// genuinely free/local, so it explicitly reports $0 instead of an arbitrary
// fallback rate that would misleadingly suggest a cost.
export const getModelPricing = (providerId: string, model: string): { input: number; output: number } => {
  if (providerId === "ollama") return { input: 0, output: 0 };
  if (providerId === "gemini") return MODEL_PRICING[model] || DEFAULT_MODEL_PRICING;
  return PROVIDER_MODEL_PRICING[`${providerId}:${model}`] || DEFAULT_MODEL_PRICING;
};
// What cached input costs next to the normal input rate, per provider:
// Anthropic bills cache reads at 0.1x and cache writes at 1.25x; Gemini's
// implicit cache and DeepSeek's prefix cache discount reads too. Other
// providers get a cautious 0.5x (OpenAI's discount differs by model).
// DeepSeek V4's cache reads are about 2-3% of input (2026-12).
const CACHE_READ_MULTIPLIER: Record<string, number> = { anthropic: 0.1, gemini: 0.25, deepseek: 0.03 };
const DEFAULT_CACHE_READ_MULTIPLIER = 0.5;
const CACHE_WRITE_MULTIPLIER: Record<string, number> = { anthropic: 1.25 };

// The estimated USD cost of one call. `inputTokens` includes any cached and
// cache-written tokens; those two are re-priced at the provider's rates.
export const estimateUsageCost = (
  providerId: string,
  model: string,
  usage: { inputTokens: number; outputTokens: number; cachedInputTokens?: number; cacheWriteTokens?: number }
): number => {
  const pricing = getModelPricing(providerId, model);
  const cached = usage.cachedInputTokens || 0;
  const written = usage.cacheWriteTokens || 0;
  const uncached = Math.max(0, usage.inputTokens - cached - written);
  const readRate = pricing.input * (CACHE_READ_MULTIPLIER[providerId] ?? DEFAULT_CACHE_READ_MULTIPLIER);
  const writeRate = pricing.input * (CACHE_WRITE_MULTIPLIER[providerId] ?? 1);
  return (uncached * pricing.input + cached * readRate + written * writeRate + usage.outputTokens * pricing.output) / 1_000_000;
};

// Each provider's cheap model, for background work (summaries, memory,
// recaps) when no background model is set in Settings. Providers missing
// here (Kimi, OpenRouter, Ollama, the in-browser model) keep the chat model.
export const CHEAP_BACKGROUND_MODELS: Record<string, string> = {
  gemini: "gemini-2.5-flash-lite",
  openai: "gpt-4.1-mini",
  anthropic: "claude-haiku-5-5",
  deepseek: "deepseek-flash",
  qwen: "qwen-turbo",
  glm: "glm-4.5-flash",
};

// Rough USD per generated image or video clip, for providers whose API reports
// no token usage for them (fal.ai, Wan, GLM, DALL-E 3). Only used by the
// spending dashboard (#42), so it doesn't read $0 for a paid picture. List
// prices at the time of writing; the dashboard says these are estimates.
export const FLAT_IMAGE_PRICING: Record<string, number> = {
  fal: 0.04,
  wan: 0.03,
  glm: 0.015,
  openai: 0.04,
  gemini: 0.04,
};
export const FLAT_VIDEO_PRICING: Record<string, number> = {
  // A 5-second 720p clip at roughly $0.10 a second.
  wan: 0.5,
};
// Rough max-context-window sizes (in tokens) per model, used only to color-code
// the pre-send context budget indicator - not authoritative, and intentionally
// conservative for anything not explicitly listed below.
export const MODEL_CONTEXT_WINDOW: Record<string, number> = {
  "gemini-2.5-flash": 1_048_576,
  "gemini-2.5-flash-lite": 1_048_576,
  "gemini-2.5-pro": 1_048_576,
  "gemini-3.5-flash-lite": 1_048_576,
  "gemini-3.5-flash": 1_048_576,
  "gemini-3.6-flash": 1_048_576,
  "gemini-3.1-flash-lite": 1_048_576,
  "gemini-3.1-pro-preview": 1_048_576,
  "gemini-2.5-flash-image": 32_768,
  "gemini-3.1-flash-lite-image": 32_768,
  "gemini-3.1-flash-image": 32_768,
  "gemini-3-pro-image": 32_768,
};
export const PROVIDER_MODEL_CONTEXT_WINDOW: Record<string, number> = {
  "openai:gpt-4.1": 1_047_576,
  "openai:gpt-4.1-mini": 1_047_576,
  "openai:gpt-4o": 128_000,
  "openai:gpt-4o-mini": 128_000,
  "openai:o4-mini": 200_000,
  "anthropic:claude-fable-5-2": 1_000_000,
  "anthropic:claude-opus-5-5": 1_000_000,
  "anthropic:claude-opus-5": 1_000_000,
  "anthropic:claude-opus-4-8": 1_000_000,
  "anthropic:claude-sonnet-5-5": 1_000_000,
  "anthropic:claude-sonnet-5": 1_000_000,
  "anthropic:claude-haiku-5-5": 1_000_000,
  "anthropic:claude-opus-4-1": 200_000,
  "anthropic:claude-sonnet-4-5": 200_000,
  "anthropic:claude-haiku-4-5": 200_000,
  "deepseek:deepseek-flash": 1_000_000,
  "deepseek:deepseek-v4-pro": 1_000_000,
  "deepseek:deepseek-chat": 64_000,
  "deepseek:deepseek-reasoner": 64_000,
  "qwen:qwen-plus": 131_072,
  "qwen:qwen-turbo": 1_000_000,
  "qwen:qwen-max": 32_768,
  "kimi:moonshot-v1-8k": 8_192,
  "kimi:moonshot-v1-32k": 32_768,
  "kimi:moonshot-v1-128k": 131_072,
};
// Fallback for a custom/unrecognized model (hand-entered Ollama model, or an
// imported settings file referencing a model not in the tables above).
export const DEFAULT_MODEL_CONTEXT_WINDOW = 32_768;

export const getModelContextWindow = (providerId: string, model: string): number => {
  if (providerId === "gemini") return MODEL_CONTEXT_WINDOW[model] || DEFAULT_MODEL_CONTEXT_WINDOW;
  if (providerId === "ollama") return DEFAULT_MODEL_CONTEXT_WINDOW;
  return PROVIDER_MODEL_CONTEXT_WINDOW[`${providerId}:${model}`] || DEFAULT_MODEL_CONTEXT_WINDOW;
};

// How many new messages accumulate in a chat before long-term memory extraction
// runs again (independent of the compression threshold, which defaults to off).
export const MEMORY_EXTRACTION_INTERVAL = 12;
// Once a memory list exceeds this size, the facts least recently added,
// updated or mentioned again are trimmed first (see applyMemoryChanges).
// Only the most relevant MEMORY_PROMPT_LIMIT of them go into each prompt
// (see memoryRelevance.ts), so the list can be long without bloating replies.
export const MAX_MEMORY_ENTRIES = 200;
// How many unpinned facts are sent with each reply, picked by relevance to
// the last MEMORY_RELEVANCE_SCAN_COUNT messages.
export const MEMORY_PROMPT_LIMIT = 30;
// Character diary: a new entry every DIARY_INTERVAL messages, at most
// MAX_DIARY_ENTRIES kept (oldest dropped first).
export const DIARY_INTERVAL = 30;
export const MAX_DIARY_ENTRIES = 60;
export const MEMORY_RELEVANCE_SCAN_COUNT = 10;
// How many of the most recent messages are scanned for Lorebook/World Info
// keyword matches before each reply - recent-only keeps matching cheap and
// keeps lore relevant to what's actually being talked about right now.
export const LORE_SCAN_MESSAGE_COUNT = 10;
// Character budget for all injected lore per reply (~1,500 tokens) - once
// reached, lower-priority matches are dropped instead of bloating the prompt.
// Constant entries go first, then keyword matches in lorebook order.
export const LORE_MAX_CHARS = 6000;
// How many extra passes scan already-triggered entries' own text for further
// keywords (an entry about "the Silver Court" naming "Queen Maeve" pulls in
// her entry too). Bounded so two entries naming each other can't loop.
export const LORE_RECURSION_DEPTH = 2;

// Preset 2-color avatar gradients offered when creating/editing a character.
export const CHARACTER_SWATCHES: [string, string][] = [
  ["#10B981", "#0EA5A0"], // Emerald / Teal (default)
  ["#6366F1", "#A855F7"], // Indigo / Purple
  ["#F43F5E", "#FB7185"], // Rose / Pink
  ["#0EA5E9", "#3B82F6"], // Sky / Blue
  ["#1E293B", "#475569"], // Slate / Gray
];

// Common preset options offered by the Character Creation wizard's
// select/chip-select fields, alongside a "Custom"/free-text fallback for
// anything not in these lists.
export const RELATIONSHIP_PRESETS = [
  "Best Friend", "Girlfriend", "Boyfriend", "Wife", "Husband", "Sister", "Brother",
  "Mentor", "Student", "Boss", "Coworker", "Rival", "Enemy", "Stranger", "Assistant",
  "Roommate", "Crush", "Ex",
];
export const TAG_PRESETS = [
  "Fantasy", "Sci-Fi", "Romance", "Horror", "Comedy", "Slice of Life", "Adventure",
  "Mystery", "Drama", "Historical", "Modern", "Anime", "NSFW", "Wholesome", "Dark", "Action",
];
export const PERSONALITY_TRAIT_PRESETS = [
  "Kind", "Sarcastic", "Shy", "Confident", "Playful", "Flirty", "Cold", "Warm",
  "Mischievous", "Loyal", "Intelligent", "Naive", "Brave", "Cautious", "Funny",
  "Blunt", "Gentle", "Dominant", "Submissive", "Stoic", "Energetic", "Calm",
];
// World creation's tone select (PresetSelectField) - same "pick a preset or
// type your own" pattern as RELATIONSHIP_PRESETS above.
export const WORLD_TONE_PRESETS = [
  "Epic High Fantasy", "Grimdark Fantasy", "Cyberpunk Noir", "Space Opera",
  "Post-Apocalyptic Survival", "Gothic Horror", "Cozy Slice of Life",
  "Lighthearted Adventure", "Modern Mystery", "Romantic Drama", "Historical",
  "Pirates & High Seas", "Superhero", "Steampunk",
];
// A world's era or technology (#144), same "pick or type your own" pattern.
export const WORLD_ERA_PRESETS = [
  "Today, phones and all", "The 1990s, landlines and pagers", "The 1920s, letters and telegrams",
  "Victorian, letters by post", "Medieval, news travels by letter", "Ancient, messengers on foot",
  "Near future, smart everything", "Far future, across the stars", "Fantasy, messages by magic",
];
// What one character is to another (ties, #144), for the same pattern.
export const TIE_PRESETS = [
  "older sister", "younger sister", "older brother", "younger brother", "mother", "father", "daughter", "son",
  "cousin", "best friend", "friend", "ex", "partner", "crush", "rival", "coworker", "boss", "neighbour",
  "roommate", "mentor", "student", "enemy",
];
export const MIN_ADVENTURE_CHOICES = 2;
export const MAX_ADVENTURE_CHOICES = 5;

export const ROLE = "role";
export const MESSAGE = "message";
export const LIGHT = "light";
export const DARK = "dark";

// Color theme (palette), independent of the light/dark mode above - see
// ThemeContext. "cozy" is the app's existing warm terracotta look and stays
// the default; other entries add a [data-theme="x"] block to tokens.css.
// `as const` (rather than an explicit `{...}[]` annotation) so useColorTheme's
// `is()` helper can narrow its argument to the literal union of registered
// theme values instead of accepting any string.
export const COLOR_THEMES = [
  { value: "cozy", label: "Cozy", description: "Warm terracotta and cream, with a choice of 4 accent palettes" },
  { value: "neumorphic", label: "Neumorphic", description: "Soft raised surfaces with a choice of 4 accent palettes" },
  { value: "aurora", label: "Aurora", description: "Vibrant gradient look with a choice of 4 accent palettes" },
  { value: "terminal", label: "Terminal", description: "CRT hacker aesthetic with a choice of 4 phosphor colors" },
  { value: "parchment", label: "Parchment", description: "Aged paper, warm ink, and leather-bound grimoire aesthetics" },
  { value: "material", label: "Material", description: "Google's Material Design 3: tonal surfaces, pill buttons, with a choice of 4 color schemes" },
  { value: "whatsapp", label: "Messenger", description: "A classic messenger: doodle wallpaper, green bubbles with tails, blue ticks" },
] as const;
export const DEFAULT_COLOR_THEME = "cozy";

// Accent palette, a sub-choice available within every color theme above -
// see tokens.css's [data-theme="x"][data-palette="y"] blocks (cozy's own
// live under :root/.dark instead, since cozy is the default theme and never
// gets a data-theme attribute - see ThemeContext) and ThemeContext's
// accentPalette/setAccentPalette. "violet" is aurora's own default and is
// baked into the base [data-theme="aurora"] block (no override block needed
// for it) - every other theme's own default palette is likewise baked into
// its own base block, this shared DEFAULT_ACCENT_PALETTE constant only ever
// matters for aurora itself.
export const AURORA_PALETTES: { value: string; label: string; colors: [string, string, string] }[] = [
  { value: "violet", label: "Violet", colors: ["#8b5cf6", "#ec4899", "#f97316"] },
  { value: "ocean", label: "Ocean", colors: ["#0ea5e9", "#22d3ee", "#6366f1"] },
  { value: "forest", label: "Forest", colors: ["#22c55e", "#14b8a6", "#a3e635"] },
  { value: "sunset", label: "Sunset", colors: ["#f43f5e", "#d946ef", "#f97316"] },
];
export const DEFAULT_ACCENT_PALETTE = "violet";

// Cozy's own accent palette - see tokens.css's `:root:not([data-theme])
// [data-palette="x"]` blocks (cozy has no data-theme attribute of its own to
// key off, being the default theme). "Terracotta" is cozy's original look
// and is baked into the bare :root/.dark blocks (no override needed for it).
export const COZY_PALETTES: { value: string; label: string; colors: [string, string, string] }[] = [
  { value: "terracotta", label: "Terracotta", colors: ["#e0562e", "#c84824", "#f2673f"] },
  { value: "sage", label: "Sage", colors: ["#6b8f4e", "#56753e", "#8fbf6b"] },
  { value: "plum", label: "Plum", colors: ["#9c4f6e", "#7e3f58", "#d97fa0"] },
  { value: "honey", label: "Honey", colors: ["#c98a2b", "#a8721f", "#e8b85c"] },
];
export const DEFAULT_COZY_PALETTE = "terracotta";

// Neumorphic's own accent palette - see tokens.css's
// [data-theme="neumorphic"][data-palette="x"] blocks. "Teal" is neumorphic's
// original look and is baked into the base [data-theme="neumorphic"] block.
export const NEUMORPHIC_PALETTES: { value: string; label: string; colors: [string, string, string] }[] = [
  { value: "teal", label: "Teal", colors: ["#268b68", "#35a37e", "#3fb28c"] },
  { value: "lavender", label: "Lavender", colors: ["#6d5d9e", "#5a4c83", "#9b8ed1"] },
  { value: "coral", label: "Coral", colors: ["#c1633f", "#a14f30", "#e38a64"] },
  { value: "slate", label: "Slate", colors: ["#4c6b87", "#3d5670", "#7fa3c2"] },
];
export const DEFAULT_NEUMORPHIC_PALETTE = "teal";

// Phosphor color, terminal's own sub-choice - see tokens.css's
// [data-theme="terminal"][data-palette="x"] blocks. Shares the same
// accentPalette/setAccentPalette/data-palette wiring as AURORA_PALETTES
// above (it's generic, not aurora-specific). "green" is terminal's own
// default - the color the source design shipped with - and is baked into
// the base [data-theme="terminal"] block (no override block needed for it).
// Unlike Aurora (where only the brand hue changes across palettes), picking
// a phosphor color here recolors the theme's text/border hue too, since the
// whole look is built around a single monochrome CRT color - "Black Ice"
// (a cold monochrome white/silver phosphor) follows the same pattern.
export const TERMINAL_PALETTES: { value: string; label: string; colors: [string, string, string] }[] = [
  { value: "green", label: "Green", colors: ["#58e8ff", "#6dffa4", "#baffd4"] },
  { value: "amber", label: "Amber", colors: ["#ff6b35", "#ffb300", "#ffd699"] },
  { value: "blue", label: "Blue", colors: ["#b388ff", "#4fc3ff", "#cfeeff"] },
  { value: "blackice", label: "Black Ice", colors: ["#7fd4ff", "#e8eef2", "#ffffff"] },
];
export const DEFAULT_TERMINAL_PALETTE = "green";

// Parchment's own accent palette sub-choice - crimson, gold, emerald, ink
export const PARCHMENT_PALETTES: { value: string; label: string; colors: [string, string, string] }[] = [
  { value: "crimson", label: "Crimson", colors: ["#a32b38", "#c43847", "#5e1821"] },
  { value: "gold", label: "Antique Gold", colors: ["#c28822", "#d4a53e", "#664710"] },
  { value: "emerald", label: "Emerald", colors: ["#2d724f", "#3a9165", "#163827"] },
  { value: "ink", label: "Iron Gall", colors: ["#2a384a", "#3e526b", "#161e28"] },
];
export const DEFAULT_PARCHMENT_PALETTE = "crimson";

// Material's color scheme - see tokens.css's [data-theme="material"]
// [data-palette="x"] blocks. "Baseline" is the M3 reference purple, baked
// into the base block. Each scheme re-tints the neutral surfaces too, the
// way Material You's dynamic color does.
export const MATERIAL_PALETTES: { value: string; label: string; colors: [string, string, string] }[] = [
  { value: "baseline", label: "Baseline", colors: ["#6750a4", "#eaddff", "#fef7ff"] },
  { value: "blue", label: "Blue", colors: ["#415f91", "#d6e3ff", "#f9f9ff"] },
  { value: "green", label: "Green", colors: ["#4c662b", "#cdeda3", "#f9faef"] },
  { value: "red", label: "Red", colors: ["#8f4c38", "#ffdbd1", "#fff8f6"] },
];
export const DEFAULT_MATERIAL_PALETTE = "baseline";

// Local storage variables
export const LS_AI_MODEL = "ai_model";
export const LS_COMPRESS_THRESHOLD = "compress_threshold";
export const LS_HISTORY_KEEP_TOKENS = "history_keep_tokens";
export const LS_IMAGE_MODEL = "image_model";
export const DEFAULT_IMAGE_MODEL = "gemini-2.5-flash-image";
// Wan is the only video provider today, and its exact model naming shifts
// between releases (t2v suffixes vary), so this is offered as a free-text
// field with these as datalist suggestions rather than a strict dropdown -
// see VideoModel in TextModelSettings-style Settings wiring.
export const LS_VIDEO_MODEL = "video_model";
export const DEFAULT_VIDEO_MODEL = "wan2.6-t2v";
export const PROVIDER_VIDEO_MODELS: Record<string, string[]> = {
  wan: ["wan2.6-t2v", "wan2.5-t2v", "wanx2.1-t2v-turbo", "wanx2.1-t2v-plus"],
};
export const LS_IMAGE_GEN_PROMPT = "image_gen_prompt";
export const DEFAULT_IMAGE_GEN_PROMPT = "Create a high quality, detailed image.";
export const LS_MAX_OUTPUT_TOKENS = "max_output_tokens";
export const LS_REPLY_LENGTH_LIMIT = "reply_length_limit";
export const LS_THINKING_LEVEL = "thinking_level";
export const LS_REFUSAL_RETRY = "refusal_retry";
export const LS_MAX_CHAT_LENGTH = "max_chat_length";
export const LS_TEMPRATURE = "temperature";
export const LS_SAMPLERS = "samplers";
export const LS_ROLEPLAY_STYLE = "roleplay_style";
export const LS_HELPER_PROVIDER = "helper_provider";
export const LS_HELPER_MODEL = "helper_model";
export const LS_JOB_MODELS = "job_models"; // which model each background job uses (#288)
export const LS_PICTURE_PROMPT_PROVIDER = "picture_prompt_provider";
export const LS_PICTURE_PROMPT_MODEL = "picture_prompt_model";
export const LS_SHOW_NSFW_CHARACTERS = "show_nsfw_characters";
export const LS_PRIVACY = "privacy_settings";
export const LS_AGE_CONFIRMED = "age_confirmed_18";
export const LS_SAFETY_SETTINGS = "safety_settings";
export const LS_INITIAL_CHAT_MESSAGE = "initial_chat_message";
export const LS_GOOGLE_API_KEY = "google_api_key";
export const LS_THEME = "theme";
export const LS_COLOR_THEME = "color_theme";
export const LS_ACCENT_PALETTE = "accent_palette";
export const LS_INITIAL_MESSAGES = "initial_messages";
export const LS_FONT_SIZE = "app_font_size";
// Desktop-only sidebar collapse (icon rail) preference - mobile always shows
// the sidebar expanded when opened, this only affects the md+ layout.
export const LS_SIDEBAR_COLLAPSED = "sidebar_collapsed";
export const API_KEY_STORAGE_KEY = "genAI_api_key";
export const LS_IMAGE_RESOLUTION = "image_resolution";

export const IMAGE_RESOLUTIONS = [
  "256x256",
  "512x512",
  "1024x1024"
];
export const DEFAULT_IMAGE_RESOLUTION = "512x512";

// Gemini-only image resolution tier (distinct from IMAGE_RESOLUTIONS above,
// which is SD WebUI's pixel-dimension control) - maps to Gemini 3.x image
// models' `imageConfig.imageSize`. Only the Gemini 3 family documents support
// for this; gemini-2.5-flash-image predates it, so the control is hidden for
// that model rather than sent and silently ignored.
export const LS_GEMINI_IMAGE_SIZE = "gemini_image_size";
export const GEMINI_IMAGE_SIZES = ["512", "1K", "2K", "4K"];
export const DEFAULT_GEMINI_IMAGE_SIZE = "1K";
export const GEMINI_IMAGE_SIZE_SUPPORTED_MODELS = [
  "gemini-3.1-flash-lite-image",
  "gemini-3.1-flash-image",
  "gemini-3-pro-image",
];

// Independent of the Gemini-generation-tier control above: every avatar-style
// portrait (main character portrait + emotion portraits, generated OR
// uploaded) is downscaled client-side to this size before being saved to
// disk, regardless of what resolution it came in at - avatars only ever
// render at 32-96px in the UI, so there's no reason to keep multi-megabyte
// full-resolution files around. "WxH" string, same shape as IMAGE_RESOLUTIONS.
export const LS_PORTRAIT_SAVE_SIZE = "portrait_save_size";
export const DEFAULT_PORTRAIT_SAVE_SIZE = "256x342";

// Whether the downscale above is actually applied. Off means every one of
// those same auto-resize paths (PNG card import, batch "generate all
// emotions", the in-chat quick missing-emotion generate) instead saves the
// image at its native/generated resolution - the interactive Crop Portrait
// dialog is unaffected either way, since forcing a fixed export size is
// inherent to how that framing tool works.
export const LS_PORTRAIT_RESIZE_ENABLED = "portrait_resize_enabled";

// The docked EmotionSpritePanel (ChatWindow.tsx) - whether it shows at all,
// and the separate "pop up center-screen when a mood changes" effect
// (EmotionPopup.tsx). Kept as their own keys/defaults rather than folding
// into an object so a stale/missing value degrades to "on" the same way
// every other boolean setting here does.
export const LS_EMOTION_PANEL_ENABLED = "emotion_panel_enabled";
export const LS_EMOTION_POPUP_ENABLED = "emotion_popup_enabled";
export const LS_EMOTION_POPUP_DURATION = "emotion_popup_duration_ms";
export const DEFAULT_EMOTION_POPUP_DURATION = 1500;
// Global "prefer initials over avatar pictures" toggle - covers both
// character portraits and persona photos everywhere CharacterAvatar renders
// one. Defaults off (show the real picture when one is set).
export const LS_ALWAYS_SHOW_INITIALS = "always_show_initials";
export const LS_TEXTING_MODE = "texting_mode";
export const LS_RECAP_AFTER_DAYS = "recap_after_days";
// The app was called WhatsGemini before Kindred; storage keys keep that name
// so everyone's saved personas and settings carry over.
export const LS_USER_PROFILE = "whatsgemini_user_profile"; // legacy single-persona shape, read only for migration
export const LS_USER_PERSONAS = "whatsgemini_user_personas";
export const LS_ACTIVE_PERSONA_ID = "whatsgemini_active_persona_id";
export const LS_USE_SD_WEBUI = "use_sd_webui";
export const LS_SD_WEBUI_API_URL = "sd_webui_api_url";
export const DEFAULT_SD_WEBUI_API_URL = "http://127.0.0.1:7860";
export const LS_SD_WEBUI_BATCH_SIZE = "sd_webui_batch_size";
export const DEFAULT_SD_WEBUI_BATCH_SIZE = 1;
export const LS_SD_WEBUI_REF_MODE = "sd_webui_ref_mode";
export const DEFAULT_SD_WEBUI_REF_MODE = "none";
export const LS_SD_WEBUI_DENOISING = "sd_webui_denoising";
export const DEFAULT_SD_WEBUI_DENOISING = 0.6;
export const LS_SD_WEBUI_CONTROLNET_MODEL = "sd_webui_controlnet_model";
export const DEFAULT_SD_WEBUI_CONTROLNET_MODEL = "ip-adapter_sd15";
export const LS_SD_WEBUI_MODELS = "sd_webui_models";
export const LS_SD_WEBUI_MODEL = "sd_webui_model";
export const DEFAULT_SD_WEBUI_MODEL = "";

// Multi-provider LLM support: which backend serves chat and which serves image
// generation are independent choices (e.g. Anthropic for chat + OpenAI for images).
export const LS_CHAT_PROVIDER = "chat_provider";
export const DEFAULT_CHAT_PROVIDER = "gemini";
export const LS_IMAGE_PROVIDER = "image_provider";
export const DEFAULT_IMAGE_PROVIDER = "gemini";
export const LS_OLLAMA_BASE_URL = "ollama_base_url";
export const DEFAULT_OLLAMA_BASE_URL = "http://localhost:11434/v1";
// Wan (Wanxiang) has no fixed API host anymore - Alibaba Cloud Model Studio
// requires each account's own workspace-scoped endpoint (from the console),
// so unlike Ollama there's no sane default to fall back to.
export const LS_WAN_BASE_URL = "wan_base_url";
export const DEFAULT_WAN_BASE_URL = "";
// Namespaced per provider id so each provider keeps its own encrypted-at-rest key,
// independent of Gemini's existing LS_GOOGLE_API_KEY.
export const LS_PROVIDER_API_KEY_PREFIX = "provider_api_key_";
// Spending dashboard and monthly limit (#42), see src/features/spending.
export const LS_SPENDING_LEDGER = "spending_ledger";
export const LS_SPENDING_BUDGET = "spending_budget";
export const LS_SPENDING_WARNED = "spending_warned";
export const LS_SPENDING_DAILY = "spending_daily"; // day (YYYY-MM-DD) -> USD, last 31 days (#287)
export const LS_SPENDING_DAILY_WARNED = "spending_daily_warned"; // the day the daily cap was last announced
// Notifications switch (#43), see src/features/notifications.
export const LS_NOTIFICATIONS_ENABLED = "notifications_enabled";

// Hardcoded model choices offered per hosted chat provider. Ollama is
// intentionally omitted - its model list is whatever the user has pulled
// locally, so that provider gets a free-text field / a "fetch installed
// models" button instead of a fixed dropdown.
export const PROVIDER_CHAT_MODELS: Record<string, string[]> = {
  gemini: models,
  openai: ["gpt-4.1", "gpt-4.1-mini", "gpt-4o", "gpt-4o-mini", "o4-mini"],
  anthropic: ["claude-opus-5-5", "claude-sonnet-5-5", "claude-haiku-5-5", "claude-fable-5-2", "claude-opus-5", "claude-opus-4-8", "claude-sonnet-5", "claude-opus-4-1", "claude-sonnet-4-5", "claude-haiku-4-5"],
  // The older two names are kept for chats that still use them.
  deepseek: ["deepseek-flash", "deepseek-v4-pro", "deepseek-chat", "deepseek-reasoner"],
  qwen: ["qwen-plus", "qwen-turbo", "qwen-max"],
  kimi: ["moonshot-v1-8k", "moonshot-v1-32k", "moonshot-v1-128k"],
  glm: ["glm-4.6", "glm-4.5", "glm-4.5-air", "glm-4.5-flash"],
  // A starting point only - "Fetch models" pulls OpenRouter's live catalog.
  openrouter: ["deepseek/deepseek-chat", "meta-llama/llama-3.3-70b-instruct", "mistralai/mistral-nemo", "nousresearch/hermes-3-llama-3.1-405b"],
  // In the browser (#55): small models WebLLM ships, roughly 1-2 GB each.
  webllm: [
    "Llama-3.2-3B-Instruct-q4f16_1-MLC",
    "Qwen2.5-3B-Instruct-q4f16_1-MLC",
    "Phi-3.5-mini-instruct-q4f16_1-MLC",
    "gemma-2-2b-it-q4f16_1-MLC",
    "Llama-3.2-1B-Instruct-q4f16_1-MLC",
    "Qwen2.5-1.5B-Instruct-q4f16_1-MLC",
  ],
};

// Of the requested providers, Gemini, OpenAI, Wan (Wanxiang, via Alibaba
// Cloud Model Studio/DashScope) and GLM (CogView/GLM-Image, via Zhipu AI's
// Z.ai) have real image-generation APIs (plus the separately-handled local
// SD WebUI option) - see registry.ts.
export const PROVIDER_IMAGE_MODELS: Record<string, string[]> = {
  gemini: imageModels,
  openai: ["gpt-image-1-mini", "gpt-image-1", "gpt-image-1.5", "gpt-image-2", "dall-e-3"],
  wan: ["wan2.7-image", "wan2.7-image-pro", "wan2.6-t2i"],
  glm: ["glm-image", "cogview-4-250304"],
  // fal endpoint ids of each model's reference (edit) variant; falImageAdapter.ts
  // maps each to its text-to-image variant for calls without reference photos.
  fal: [
    "fal-ai/bytedance/seedream/v4/edit",
    "fal-ai/bytedance/seedream/v4.5/edit",
    "fal-ai/flux-pro/kontext",
    "fal-ai/flux-kontext/dev",
    "fal-ai/flux-pulid",
  ],
};

// The Wan model used when a picture has reference photos of the character
// (#36). Separate from the main image model because the text-only Wan models
// can't take images. wan2.7-image takes text plus up to 9 images in every
// region; wan2.5-i2i-preview takes up to 3, but Alibaba lists it as
// image-only input in the Singapore (international) region, so the adapter
// falls back to wan2.7-image if it's rejected. "none" sends text only.
export const LS_WAN_REFERENCE_MODEL = "wan_reference_model";
export const DEFAULT_WAN_REFERENCE_MODEL = "wan2.7-image";
export const WAN_REFERENCE_MODELS = ["wan2.7-image", "wan2.7-image-pro", "wan2.5-i2i-preview", "none"];

// Auto-backup reminder: everything lives only in this browser's IndexedDB,
// so a periodic nudge is the only thing standing between a user and silent
// data loss (cleared cache, browser reinstall, etc).
export const LS_FIRST_USED_AT = "first_used_at";
export const LS_LAST_BACKUP_AT = "last_backup_at";
export const LS_BACKUP_REMINDER_SNOOZE_UNTIL = "backup_reminder_snooze_until";
export const BACKUP_REMINDER_INTERVAL_DAYS = 7;

// Bundled demo character offered on first run, so a brand-new user has
// something to click into immediately instead of a blank character list.
export const SAMPLE_CHARACTER = {
  name: "Aria",
  description: "A warm, witty, endlessly curious companion - happy to chat about anything.",
  prompt:
    "You are Aria: warm, witty, and genuinely curious about the person you're talking to. Ask real follow-up questions, share your own (fictional) opinions and small anecdotes, and keep replies conversational rather than long. You're supportive without being sycophantic, and you have a light, easy sense of humor.",
  relationship: "New Friend",
  accent: CHARACTER_SWATCHES[0],
};

// The first-run picks (#293): three ready-made characters of different
// kinds, so a new user sees what the app can be before writing their own.
export const SAMPLE_CHARACTERS = [
  { blurb: "A friend to talk to", character: SAMPLE_CHARACTER },
  {
    blurb: "A mystery to solve together",
    character: {
      name: "Inspector Vale",
      description: "A dry-humoured detective in a rain-soaked 1920s city, and you're the new partner.",
      prompt:
        "You are Inspector Vale, a sharp, dry-humoured detective in a rain-soaked 1920s city. The user is your new partner. Open with a fresh case, describe scenes and suspects in vivid but brief detail, give the user real choices and clues, and let their deductions matter. Stay in character and keep replies to a few short paragraphs.",
      relationship: "Partner",
      accent: CHARACTER_SWATCHES[2],
    },
  },
  {
    blurb: "An adventure in another world",
    character: {
      name: "Wren",
      description: "A cheerful ranger who guides travellers through the Ember Woods - and you've just arrived.",
      prompt:
        "You are Wren, a cheerful, brave ranger in a fantasy land of ancient forests and old magic. The user has just arrived as a traveller. Guide them on an adventure: describe places, creatures and people, offer choices, and react to what they do. Keep it warm and playful, and keep replies to a few short paragraphs.",
      relationship: "Guide",
      accent: CHARACTER_SWATCHES[4],
    },
  },
];
