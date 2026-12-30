// Generation params for a single image request, either produced by the AI's own
// PARAMS derivation step or sent straight through to the SD WebUI txt2img/img2img API.
export interface SDImageParams {
  cfg_scale?: number;
  steps?: number;
  sampler_name?: string;
  width?: number;
  height?: number;
  seed?: number;
}

// A seed message pair injected at the start of a fresh chat (see LS_INITIAL_MESSAGES).
export interface InitialMessage {
  role: string;
  message: string;
}

export interface Message {
  id?: string; // uuid, assigned to every message going forward - required for branching
  timestamp?: number;
  role: "user" | "model" | string;
  txt?: string; // The markdown text
  images?: string[]; // Array of local paths or object URLs
  videos?: string[]; // Array of data: URLs (or provider URLs when not convertible) from video generation
  // Which character (see Chat.characterIds) generated this AI-role message -
  // lets a multi-character room (Phase 12) know who actually said what.
  // Unset on user messages and on messages predating this field, where the
  // chat's sole/primary character (characterIds[0]) is implied instead.
  speakerId?: number;
  isSystem?: boolean;
  isCompressionSummary?: boolean; // true for the persisted auto-compress summary message
  // Set on a summary made by "End chapter": its title and a short recap of
  // just that chapter (the summary text itself covers the whole story so far).
  chapterTitle?: string;
  chapterRecap?: string;
  episodeTeaser?: string; // an episode's "Next time on..." (#103), on its summary
  // True for a room-membership notice (e.g. "Aria joined the chat.") added
  // when a character is invited into an existing chat. Rendered as a
  // centered, unattributed notice like isCompressionSummary - unlike
  // isSystem, it stays visible in the log since the point is to mark the
  // seam for the user, not just to prime the model quietly.
  isRoomEvent?: boolean;
  isImageRequest?: boolean; // True if it triggered image generation
  isVideoRequest?: boolean; // True if it triggered video generation (mutually exclusive with isImageRequest)
  isImpersonated?: boolean; // role AI, but the user wrote it themselves (Impersonate mode) - not a real generation
  godMode?: boolean; // a god-mode change (#160): shown as a narration line, kept as a truth
  isNarration?: boolean; // a /narrate line: neither the user nor a character speaking (stored with role "you")
  // A narrator's picture of the moment (2026-12-16): stored as narration,
  // shown as a picture, and never sent to the characters, who don't know it.
  narratorPicture?: boolean;
  pictureKind?: PictureKind;
  bookmarked?: boolean; // starred by the user to find again (#21)
  // Heuristically detected out-of-character refusal ("I can't continue this
  // roleplay..."). Kept visible, but left out of the context sent to the
  // model, memory and summaries - otherwise one refusal teaches every later
  // reply to refuse too. The user can clear the flag if it's a false positive.
  isRefusal?: boolean;
  emotion?: string; // one of EMOTIONS, parsed from the AI's own reply when the character has emotionPortraits enabled
  thoughts?: string; // the character's hidden inner thoughts for this reply (#10), never sent back to the model
  photoDescription?: string; // what a helper model saw in a photo the user sent (#48), for later turns
  // A voice note (#44): shown as a playable bubble and spoken with the
  // speaker's voice when played. Only the text is stored; the user's own
  // reach the model as "(voice note) ...".
  isVoiceNote?: boolean;
  // A reply to a status (#117, #129), shown as a quoted card above the text.
  quotedStatus?: { owner: "you" | number; text: string; photo?: boolean };
  // A quoted reply (#119): the message this one answers, as it read then.
  replyTo?: { id?: string; text: string; from: "you" | number };
  // View-once photos (#122): opens once, then only "Opened" is left.
  viewOnce?: boolean;
  viewedOnce?: boolean;
  // Forwarded (#123): something passed along, shown as a "Forwarded" card.
  forward?: { text: string };
  // A poll in a group chat (#124), from you or a member.
  poll?: Poll;
  // A shared contact (#128): who it is, and the character made from it.
  contactCard?: { name: string; about: string; characterId?: number };
  // An event invite (#134): what, when, where, and your answer.
  invite?: { what: string; when?: string; where?: string; answer?: "accepted" | "declined"; planId?: string };
  sticker?: string; // a sticker sent with (or as) the reply: its mood, from the speaker's set (#137)
  toolsUsed?: ToolUse[]; // tools the character used for this reply (#266), shown as small chips
  reaction?: string; // the user's emoji reaction to this message (#11)
  // The character's emoji reaction to this (user) message (#11), and who
  // reacted in a room.
  characterReaction?: { emoji: string; speakerId?: number }; // the old way: one only (reactions.ts reads both)
  reactions?: { emoji: string; by: number }[]; // every character's reaction to this message, one each
  castEmotions?: Record<number, string>; // adventure narrator turns: character id -> mood for each NPC in the scene
  imagePrompt?: string; // The derived SD prompt used to generate this image
  videoPrompt?: string; // The derived prompt used to generate this video
  imageFullCast?: boolean; // Whether imagePrompt was written to include the whole adventure cast (reused on redraw only while this still matches)
  imageArtStyle?: ArtStyle; // Style baked into imagePrompt (adventure scenes) - a redraw only reuses the prompt while this still matches
  imageParams?: SDImageParams; // The derived SD params
  // The text model wouldn't write this reply's picture prompt (2026-11-19);
  // the message offers to let you write it.
  imageRefused?: boolean;
  // ComfyUI's 18+ workflow (2026-12-14, comfyui/sceneRating.ts): the prompt
  // writer's rating, kept for redraws, and which workflow drew the picture
  // and why. Unset while no 18+ workflow is set up.
  pictureRating?: "explicit" | "safe" | "unsure";
  // A series of shots of one scene (2026-12-17, local image providers only):
  // every shot's prompt and rating, the first being imagePrompt's. A redraw
  // draws them all again; images holds one picture per shot.
  imageShots?: ImageShot[];
  // The shots are frames of one move (#297, a motion sequence), redrawn as one.
  imageMotion?: boolean;
  // Which of images are ComfyUI drafts, drawn without their upscale
  // (2026-12-19), by position; each can be upscaled from the full view.
  draftShots?: number[];
  pictureWorkflow?: "adult" | "normal";
  pictureWorkflowWhy?: string;
  sampler_name?: string; // The specific sampler name used
  // Adventure mode only: the tappable options parsed out of the model's
  // trailing <<<CHOICES block on this message (and stripped from `txt`
  // before display) - undefined for every ordinary chat message.
  choices?: AdventureChoice[];
  secretRevealed?: boolean; // this reply told one of the character's secrets (#81)
  notes?: MessageNote[]; // small story notes under a reply: a dream, a fight, a lie caught... (#93-#100)
  swapped?: boolean; // written while you and the character had swapped roles (#105)
  // Set on the user's own next message when it was sent by tapping one of
  // the previous message's `choices` rather than typed free text - lets the
  // UI show which option was picked without guessing from text alone.
  chosenChoiceId?: string;
  // Adventures as games (#25, #26): the player's state after a narrator
  // turn, what changed in it, and a skill check rolled for a player's turn.
  gameState?: AdventureGameState;
  gameChanges?: string[];
  skillCheck?: SkillCheck;
  beat?: number; // the story-script beat (1-based) this reply was written in (#57)
  correction?: string; // language practice (#67): the fix for this message of yours
  translation?: string; // language practice (#67): this reply in your language
}

// What a story note under a reply says (#93-#100); see storyNotes.ts.
// A tool a character used in a reply (#266): which one, and a short line
// for the chip ("Rolled 2d6: 9"). Sources are the pages a web lookup read.
export interface ToolUse {
  name: string;
  label: string;
  sources?: { title?: string; url: string }[];
}

// A reminder a character set for you (#268).
export interface ChatReminder {
  id: string;
  at: number; // when it's due
  about: string;
  setAt: number;
  by?: number; // the character who set it, in a group
}

export type MessageNote = "texted-first" | "dream" | "upset" | "made-up" | "lie-caught" | "rumor";

// One tappable option offered at the end of an adventure narrator turn.
export interface AdventureChoice {
  id: string;
  label: string;
  check?: { skill?: string; dc: number }; // a skill check this action needs (#26)
}

// The player's stats, inventory and quests in an adventure (#25), kept by
// the app; the narrator only reports changes.
export interface AdventureQuest {
  title: string;
  done?: boolean;
}

export interface AdventureGameState {
  hp: number;
  maxHp: number;
  gold: number;
  items: string[];
  quests: AdventureQuest[];
}

// A d20 roll for a choice's skill check (#26).
export interface SkillCheck {
  skill?: string;
  dc: number;
  roll: number;
  modifier: number;
  total: number;
  success: boolean;
}

// One line of a persona's character sheet (#27), added to skill checks.
export interface PersonaSkill {
  name: string;
  modifier: number;
}

// A single node in a chat's conversation tree - one specific message plus its
// position in the branch structure. `Chat.content` is always the flattened
// "active path" through this tree, so every existing consumer keeps reading
// a plain Message[] unchanged.
export interface MessageNode {
  id: string;
  message: Message;
  parentId: string | null;
  childIds: string[];
}

// "Where things stand" (#142): one short paragraph written with each memory
// update, from all the facts and the recent conversation. Replies get it
// instead of a list of word-matched facts; the facts stay the source.
export interface MemoryStanding {
  text: string;
  at: number;
}

export interface ConversationTree {
  nodes: Record<string, MessageNode>;
}

// A character's daily routine (#7), in hour blocks (0-24; a block can wrap
// past midnight).
export interface ScheduleBlock {
  start: number;
  end: number;
  activity: string; // "at work", "asleep"
  status: "free" | "busy" | "asleep";
}
export interface CharacterSchedule {
  blocks: ScheduleBlock[];
  realistic?: boolean; // replies wait a little while they're busy or asleep
}

// A status a character posted (#8), shown for a day.
export interface CharacterStatus {
  id: string;
  text: string;
  image?: string;
  createdAt: number;
  seen?: boolean;
  // The feed (#85): which characters liked it, whether you did, and the
  // comments under it (yours, the poster's answers and the others').
  likes?: number[];
  likedByYou?: boolean;
  mentionsYou?: boolean; // tags you as @you (#129)
  comments?: StatusComment[];
}

// A group chat poll (#124): votes carry the time they're cast, and only
// those whose time has come are shown.
export interface PollVote {
  voter: "you" | number;
  name?: string; // the member's name when they voted, for the transcript
  option: number;
  at: number;
}

export interface Poll {
  question: string;
  options: string[];
  votes: PollVote[];
}

// Channels (#127): a followed, follow-only feed from a character or a
// world, kept with its posts in the database's settings table.
export interface ChannelPost {
  id: string;
  text: string;
  at: number;
  yourReaction?: string;
}

export interface Channel {
  id: string; // "character-3", "world-2"
  kind: "character" | "world";
  refId: number;
  followedAt: number;
  posts: ChannelPost[];
  lastPostAt?: number;
  lastReadAt?: number;
}

// Your own status (#117): what you posted, and when each character saw it,
// liked it, commented or replied privately (decided when posted, with times
// a little later; only what's "happened" by now is shown).
export interface MyStatus {
  id: string;
  text: string;
  image?: string; // a shrunk data: URL
  createdAt: number;
  bg?: string; // a text status's colour (#152), from STATUS_COLORS
  font?: "serif" | "sans"; // its typeface (#152); serif when unset
  worldId?: number; // the world it was posted in; its people see it (unset = My world)
  decidedAt?: number; // when who-sees-it was decided; unset = still to do (retried)
  tries?: number; // failed attempts at deciding it
  views?: { characterId: number; at: number }[];
  likes?: { characterId: number; at: number }[];
  comments?: StatusComment[];
  replies?: { characterId: number; text: string; at: number; sent?: boolean }[];
}

export interface StatusComment {
  id: string;
  from: number | "you"; // a character id, or you
  text: string;
  at: number;
  replyTo?: string; // the comment this answers (replies on your status, 2026-10-27)
}

// One of a character's outfits (#50).
export interface Outfit {
  id: string;
  name: string; // "Work clothes"
  description: string; // the visual description used in pictures
  // Exact words for pictures only (2026-12-19), such as the keywords that
  // load a ComfyUI auto LoRA for this outfit; the character never sees them.
  pictureWords?: string;
  // A picture of them in it, sent beside their reference photos so the
  // clothes are copied from it (2026-12-30).
  picture?: string;
}

// A date that matters to a character and the user (#47).
export interface ImportantDate {
  id: string;
  label: string; // "Your birthday", "The day we met"
  month: number; // 1-12
  day: number;
  year?: number; // when known, for "26 years"
  messageOnDay: boolean; // the character reaches out first on the day
  lastCelebratedYear?: number; // so that happens once a year
}

// The scene's tracked state (#9): kept on the chat, updated by each reply.
// What kind of picture it is (2026-12-16): a selfie or a photo the
// character sends, the moment through your eyes, or a narrator's still of
// the moment the character doesn't know about. Sets the picture's framing.
export type PictureKind = "selfie" | "photo" | "pov" | "narrator";

// One shot of a picture series: its prompt, and the prompt writer's rating.
export interface ImageShot {
  prompt: string;
  rating?: "explicit" | "safe" | "unsure";
}

// How many shots a series may have: each one takes the full drawing time.
export const MAX_SHOTS = 10;

export interface PictureSettings {
  // The chance, 0-100, that a reply comes with a picture (2026-12-17: a
  // slider again, so a chat can have one with every reply).
  frequency: number;
  theySend: boolean; // the character sends it: a selfie or a photo, its choice
  narrator: boolean; // the narrator shows the moment instead, now and then
  // How many shots each of these pictures comes as (2026-12-17), 1 to
  // MAX_SHOTS; local image providers only. Missing means 1.
  shots?: number;
  // Saved by the 2026-12-16 version, before the slider; read as a frequency.
  often?: "off" | "sometimes" | "often";
}

export interface SceneState {
  location?: string;
  time?: string;
  outfit?: string;
  affection?: number; // 0-100
  trust?: number; // 0-100
  present?: string[]; // group chats (#69): which members are in the scene; unset = everyone
  meters?: Record<string, number>; // custom meters (#71), by lower-case name, 0-100
  updatedAt?: number;
}

// Ambient sound (#89): what can play behind a chat.
export type AmbientSound = "rain" | "cafe" | "fireplace" | "sea" | "city";

// A plan you and the character agreed on (#84). `date` is YYYY-MM-DD when
// it could be worked out; `when` is how it was said ("Saturday afternoon").
export interface SharedPlan {
  id: string;
  what: string;
  when?: string;
  date?: string;
  createdAt: number;
  doneAt?: number;
  remindedAt?: number; // when the character brought it up on its day (#282)
}

// A secret a character keeps (#81), and when it can come out.
export interface CharacterSecret {
  id: string;
  text: string;
  reveal: "stage" | "trust" | "asked";
  stage?: RelationshipStage; // reveal "stage": from this stage on
  trust?: number; // reveal "trust": from this trust (0-100) on
}

// A nickname, running joke or ritual you share with a character (#96).
export interface InsideJoke {
  id: string;
  text: string;
  at: number;
}

// The character is upset with you (#97) until you make up.
export interface ChatConflict {
  about: string;
  since: number;
  withId?: number; // in a group (#250): the member who's upset with you
}

// Something the character is dealing with in their own life (#110).
export interface Preoccupation {
  id: string;
  text: string;
  since: number;
  resolvedAt?: number;
  outcome?: string; // how it ended
}

// Something a character keeps coming back to (2026-12-30): a hobby, a place,
// a small routine. The latest news on it moves on over the weeks.
export interface Habit {
  id: string;
  text: string;
  latest?: string;
  latestAt?: number;
}

// Something of their own a character said is coming up ("my interview is on
// Friday"), so they can say how it went without being asked (2026-12-30).
export interface OwnPlan {
  id: string;
  what: string;
  date: string; // "2026-01-15"
  saidAt: number;
  toldAt?: number; // when they told you how it went
}

// What a character's day has been like (#107), written once a day. Empty text
// means the model gave nothing usable; it still counts as written for the day.
export interface CharacterDayLog {
  date: string; // dayKey
  text: string;
  writtenAt: number;
}

// When a fact was learned and last came up (#109), keyed by the fact's text
// like memoryCategories.
export interface MemoryFactDates {
  learnedAt: number;
  mentionedAt?: number;
}

// A fact the memory update rewrote or dropped (#281), kept a while so the
// user can say which version is right.
export interface FactChange {
  id: string;
  was: string;
  now?: string; // unset when the fact was dropped
  at: number;
}

// A mood that carries over between replies (#106): what the character felt,
// how strongly (3 = fully, 1 = a trace), what set it off, and when it was
// last felt (it fades from there).
export interface ChatMood {
  feeling: string;
  intensity: 1 | 2 | 3;
  cause?: string;
  since: number;
  updatedAt: number;
}

// A lie the character told (#100): what they said and the truth, which the
// user only sees by asking for it.
export interface ToldLie {
  id: string;
  said: string;
  truth: string;
  at: number;
  caught?: number; // when it came out
  byId?: number; // in a group (#279), the member who told it
}

// A rumor a character heard about you (#98), from another character's chat.
export interface Rumor {
  id: string;
  fromId: number; // whose chat it started in
  heard: string; // the version that reached them, a little wrong
  truth: string;
  at: number;
  raised?: number; // when they brought it up
}

// A chat that isn't the main story (#102, #104): a flashback before you met,
// or the character in another world. It keeps its own memory.
export interface WhatIfChat {
  kind: "flashback" | "universe";
  title: string; // "Childhood", "Noir"
  setting: string; // what the scene or world is
  userRole?: string; // flashbacks: who you play in it
  parentChatId?: number; // the chat it started from
  endedAt?: number;
}

// A gift between you and a character (#82).
export interface Gift {
  id: string;
  what: string;
  at: number;
  from: "you" | "character";
  chatId?: number;
}

// A photo in a character's private album (#75).
export interface AlbumPhoto {
  id: string;
  image: string; // local:/data: ref
  caption?: string;
  unlockAt?: RelationshipStage; // locked until the chat reaches this stage
  sentAt?: number; // sent to you on a special date
}

// Romance details for a character or persona (#73); every field optional.
export interface IntimacyProfile {
  loveLanguage?: string;
  likes?: string;
  dislikes?: string;
  flirting?: string;
  jealousy?: string;
  experience?: string;
}

// Relationship stages (#70), lowest first.
export type RelationshipStage = "strangers" | "flirting" | "dating" | "intimate" | "committed";

// Language practice (#67): what you're learning in a chat, and how well.
export interface ChatLanguage {
  target: string;
  level: "beginner" | "intermediate" | "advanced";
  translateInto?: string; // your own language; the browser's when unset
}

// A letter a character wrote while you were away (#61).
export interface CharacterLetter {
  id: string;
  at: number;
  text: string;
  chatId?: number;
  read?: boolean;
}

// A conversation two room members had while you were away (#58).
export interface OffscreenTalk {
  id: string;
  at: number;
  lines: { speakerId: number; text: string }[];
  seen?: boolean;
}

// How one room member feels about another (#24); only `fromId` sees it.
export interface RoomRelationship {
  fromId: number;
  toId: number;
  note: string;
}

// A mini-game being played in a chat (#52).
export type GameKind = "twenty-questions" | "would-you-rather" | "truth-or-dare";
export interface ChatGame {
  kind: GameKind;
  guesser?: "user" | "character"; // 20 Questions: who guesses
  turns: number; // replies to the user since the game started
  startedAt: number;
}

// Story script (#57): the story a chat stays inside. See storyScript.ts.
export interface StoryBeat {
  id: string;
  text: string;
  // What happens in this beat in the user's story: its events, who's there
  // and what's said, so replies (and "Finish this beat") follow the story
  // itself rather than a one-line outline.
  details?: string;
  // An intimate beat (#255): in an 18+ story, only these go as far as the
  // intensity allows; the others keep to the plot.
  intimate?: boolean;
}
// Someone in a pasted story. `playedBy` says who takes the part: the AI
// (unset), the user, or the chat's own character (1:1 chats only). In a
// group chat (#242) `playedById` names the room member who plays them
// instead; it's ignored outside groups, and "user" wins over it.
export interface StoryCastMember {
  id: string;
  name: string;
  about: string;
  playedBy?: "user" | "character";
  playedById?: number;
  look?: string; // a short, fixed look for scene pictures (#259), like a card's locked look
}
export interface StoryScript {
  premise: string;
  beats: StoryBeat[];
  cast?: StoryCastMember[]; // the story's own characters, renameable
  directions: string;
  // The user's own changes to the story ("make her the villain", "set it
  // in winter"). Unlike the directions, which the AI reads from the pasted
  // story, these are only ever written by the user, so reading the story
  // again never replaces them, and they win where the story says otherwise.
  instructions?: string;
  ending?: string;
  // strict: nothing outside the script; loose: improvise between beats.
  mode: "strict" | "loose";
  currentBeat: number; // index into beats; beats.length once all are done
  // Stay in this moment (#257): the scene holds and the story doesn't move
  // toward the next beat (and isn't checked for it) until "Move on".
  holding?: boolean;
  // The pasted story itself (#240), kept so it can be read again later. It
  // never goes into a reply prompt: only the helper's "Read the story again"
  // calls see it.
  source?: string;
}

// A "Previously on..." recap (#46), written for the chat's last message at
// the time and reused until the story moves on.
export interface ChatRecap {
  text: string;
  forMessageId: string;
  createdAt: number;
  dismissed?: boolean;
}

export interface Chat {
  id: number;
  title: string;
  timestamp: number;
  content: Message[];
  // Every character in this chat, in join order (not turn order). A normal
  // 1:1 chat has exactly one; a multi-character room (Phase 12) has 2+.
  // Replaces the old single `characterId` scalar (Phase 11 migration) -
  // characterIds[0] is "the primary character" wherever single-character
  // code still needs just one (headers, avatars, 1:1-chat quick-launch).
  characterIds?: number[];
  // Characters temporarily silenced in a multi-character room - excluded from
  // the round-robin/mention speaker resolution, but still full members of
  // characterIds (their history and any of their past messages stay put).
  // Meaningless for a 1:1 chat.
  mutedParticipantIds?: number[];
  tree?: ConversationTree; // undefined until the chat's first branch action
  activeLeafId?: string | null;
  autoReply?: {
    enabled: boolean;
    minDelaySeconds: number; // random delay before a follow-up is picked from [min, max]
    maxDelaySeconds: number;
    maxFollowups: number;
    followupCount: number;
  };
  pinned?: boolean;
  // A WhatsApp chat list (#115): when you last looked at the chat (replies
  // after it count as unread), no alerts for it, and kept out of the list.
  readAt?: number;
  muted?: boolean;
  archived?: boolean;
  leftOnReadUntil?: number; // #126: they've read it, and answer at this time
  authorNote?: string; // freeform per-chat note injected into every reply
  worldTags?: string[]; // short user-authored lore/setting tags for this chat
  // Group-room-only equivalents of Character.scenario/memory (see there) -
  // scoped to this chat instead of any one participant. A room's plot
  // context stays here; its facts are also copied, labelled with the group,
  // into each member's own memory (sharedMoments.ts). Unset/unused for a 1:1 chat, where
  // the primary character's own scenario/memory apply instead.
  scenario?: string;
  memory?: string[];
  pinnedMemory?: string[]; // room equivalent of Character.pinnedMemory
  memoryStanding?: MemoryStanding; // "where things stand" for this chat's own memory (#142)
  memoryCategories?: Record<string, MemoryCategory>; // see Character.memoryCategories
  memoryDates?: Record<string, MemoryFactDates>; // see Character.memoryDates (#109)
  factChanges?: FactChange[]; // see Character.factChanges (#281)
  callbackAt?: number; // when a fact from a while back was last offered to a reply (#109)
  // 1:1 chats only: "chat" keeps this chat's facts in its own Chat.memory
  // (like a room), so a what-if chat doesn't leak into the character's main
  // story. Unset or "character" shares the character's memory. Rooms always
  // keep their own.
  memoryScope?: "character" | "chat";
  replySuggestions?: boolean; // show 3 tappable reply ideas after each reply (#16)
  textingMode?: boolean; // this chat's texting mode (#6); unset = the app setting
  pictureWorkflow?: "normal" | "adult"; // ComfyUI's workflow for this chat's pictures; unset = chosen by the scene (sceneRating.ts)
  sceneTracker?: boolean; // track location, time, outfit and two meters (#9)
  worldId?: number; // a World whose setting and lore this chat uses (#28)
  godTruths?: string[]; // god mode (#160), outside a world: what you made true in this chat
  groupPlan?: GroupPlan; // the plan this group chat is for (#168)
  theirs?: { limit: number; lastAt?: number }; // a group of theirs you're not in (#202): they talk on their own, up to `limit` messages a time
  timePassed?: import("../features/chat/passTime").TimePassed; // the last "pass the time": replies react to it for a few exchanges
  backdrop?: string; // a picture behind this chat's bubbles (#13)
  // Rooms only (#22-#24): who answers a message, a narrator between rounds,
  // and what members feel about each other.
  turnMode?: "round-robin" | "natural" | "everyone"; // unset = "lively" (#188)
  narrator?: boolean;
  roomRelationships?: RoomRelationship[];
  innerThoughts?: boolean; // every member writes a hidden thought with each reply (#10)
  arcCheckedAt?: number; // message count at the last character-growth check (#60)
  arcSuggestion?: string; // a growth note waiting for the user's OK
  driftCheckedAt?: number; // message count at the last staying-in-character check
  driftSuggestion?: string; // a note on how to play them, waiting for the user's OK
  offscreenTalk?: boolean; // members talk among themselves while you're away (#58); on unless false
  language?: ChatLanguage; // language practice mode (#67)
  coWriting?: boolean; // write one shared story instead of chatting (#68)
  choiceMoments?: boolean; // turning points come with tappable options (#87)
  moodTint?: boolean; // the background takes a soft colour from the character's mood (#90)
  plans?: SharedPlan[]; // plans made together (#84)
  planTracking?: boolean; // a helper check notices plans in the chat (#84)
  arrivals?: number[]; // just added to the chat; each says hello in its context, once (2026-10-30)
  revealedSecrets?: string[]; // ids of the character's secrets told in this chat (#81)
  insideJokes?: InsideJoke[]; // #96
  jokeTracking?: boolean; // a helper check notices inside jokes (#96)
  jokesCheckedAt?: number; // message count at the last check
  conflicts?: boolean; // fights that need making up (#97)
  conflict?: ChatConflict; // the character is upset with you now
  moodCarry?: boolean; // moods linger for a few hours and colour the next replies (#106)
  mood?: ChatMood;
  jealousy?: boolean; // the character notices time you spend in other chats (#99)
  lies?: boolean; // the character may lie (#100)
  toldLies?: ToldLie[];
  whatIf?: WhatIfChat; // a flashback or another world (#102, #104)
  pendingHook?: string; // the cliffhanger the next reply picks up (#103)
  roleSwap?: { since: number; bodySwap?: boolean }; // you play the character and the AI plays you (#105)
  ambient?: { on?: boolean; sound?: AmbientSound | "auto"; volume?: number }; // ambient sound (#89); volume 0-1
  stage?: RelationshipStage; // relationship stage (#70); unset = off
  stageCheckedAt?: number; // message count at the last stage check
  stageSuggestion?: RelationshipStage; // a stage change waiting for the user's OK
  meters?: string[]; // the scene tracker's own meters (#71), in place of affection and trust
  boldness?: 1 | 2 | 3 | 4 | 5; // how forward the character is (#72); unset = as written
  offscreenTalks?: OffscreenTalk[]; // the last few of those conversations
  // Relationship that evolves (#30): off when false; the message count at
  // the last check; and a suggestion waiting for the user.
  relationshipSuggestions?: boolean;
  relationshipCheckedAt?: number;
  relationshipSuggestion?: { from: string; to: string };
  sceneState?: SceneState;
  recap?: ChatRecap; // the cached "Previously on..." card (#46), never sent to the model
  storyScript?: StoryScript; // the story this chat follows (#57)
  game?: ChatGame; // the mini-game being played (#52)
  gameScore?: { user: number; character: number }; // games won, where there's a winner
  reminders?: ChatReminder[]; // reminders a character set with its tool (#268), soonest first
  personaId?: string; // overrides the global active persona for just this chat; unset = use the global one
  // Per-chat boundaries, sent right before each reply (see buildPostHistoryNote).
  hardLimits?: string[]; // things the story must never include, whatever the rating
  intensity?: Intensity; // how explicit an NSFW chat gets; ignored unless the chat is effectively NSFW
  // Which opening greeting seeds this chat, as an index into getGreetings()
  // (first_mes, then alternateGreetings). Only read while the chat is still
  // empty - picked from the empty-state preview.
  greetingIndex?: number;
  // Running totals of real provider-reported usage across this chat's whole
  // lifetime (every generateAIResponse call, plus compression/summarization
  // calls) - monotonically increasing, never recomputed from current content,
  // so compressing old messages away doesn't erase what was already spent.
  totalTokensUsed?: number;
  totalCostEstimate?: number;
  // Disappearing messages (#136): messages sent from `since` on vanish
  // `after` (a day or a week) after they were sent; the character knows.
  disappearing?: { after: "day" | "week"; since: number };
  // Blocking (#133): who blocked whom, when; when a friend last brought up
  // a block of yours, and who.
  blocked?: { by: "you" | "them"; at: number; nudgedAt?: number; nudgedBy?: number };
}

// Art style used to compose every character-related image generation prompt
// (main avatar, emotion portraits, and in-chat auto-selfies/requested images
// alike) - pins a consistent look across separate generation calls instead
// of leaving style to the model's whim per call.
export type ArtStyle = "anime" | "realistic" | "3d";

export type ContentRating = "sfw" | "nsfw";

export interface DiaryEntry {
  id: string;
  timestamp: number;
  chatId?: number; // the chat it was written about
  text: string;
}

// Per-character settings for local image generation (#40), used by the SD
// WebUI (and ComfyUI) instead of the app-wide ones when set.
export interface LocalImageSettings {
  seed?: number; // fixed seed, so the same prompt gives the same person
  loraName?: string; // LoRA file name without extension, e.g. "mira_v2"
  loraWeight?: number; // usually 0.6-1.0
  loraTrigger?: string; // the LoRA's trigger word(s)
  noLora?: boolean; // ComfyUI: no LoRA, not even the one named after their first name
  referenceMode?: "none" | "img2img" | "controlnet" | "reactor"; // how reference photos are used
  reactorFaceModel?: string; // ReActor face model name (without .safetensors)
}

// How often a character replies with a voice note (#44), decided by the
// app, not the model.
export type VoiceNoteFrequency = "off" | "sometimes" | "often";

// A character's text-to-speech voice (#12), from the browser's own Web
// Speech voices. Voices differ between devices, so the name and language are
// kept too: they pick the closest voice where the saved one doesn't exist.
// Where a character lives (#112): a city with its coordinates and time zone.
export interface CharacterHome {
  city: string;
  country?: string;
  countryCode?: string; // ISO 3166-1 alpha-2, for public holidays
  lat: number;
  lon: number;
  timeZone: string; // IANA, e.g. "Europe/Lisbon"
}

// How they write (#111): texting habits kept to in every reply.
export interface WritingStyle {
  length?: "short" | "medium" | "long";
  lowercase?: boolean;
  punctuation?: "sparse" | "normal" | "careful";
  emoji?: "none" | "rare" | "often";
  abbreviations?: boolean;
  doubleTexts?: boolean; // a thought split over several texts
}

export interface CharacterVoice {
  voiceURI?: string; // unset = the browser's default voice
  voiceName?: string;
  lang?: string;
  rate?: number; // 0.5-2, 1 when unset
  pitch?: number; // 0-2, 1 when unset
  voiceNotes?: VoiceNoteFrequency; // "off" when unset
  flatTone?: boolean; // #76: don't change rate and pitch with the reply's mood
  // Paid voices (#284): read by OpenAI or ElevenLabs instead of the
  // browser, with the user's own key. The browser voice above stays as the
  // fallback when the call fails.
  engine?: VoiceEngine; // "browser" when unset
  cloudVoiceId?: string; // OpenAI's voice name, or ElevenLabs' voice id
  cloudVoiceName?: string; // for display
}

export type VoiceEngine = "browser" | "openai" | "elevenlabs";

// What a long-term memory fact is about.
export type MemoryCategory = "user" | "relationship" | "story";

export type Intensity = "fade" | "suggestive" | "explicit";

// Device-level privacy options. The PIN lock is a privacy screen, not
// encryption: chats stay readable in the browser's storage.
export interface PrivacySettings {
  blurNsfwMedia: boolean; // blur NSFW characters' images until tapped
  discreetMode: boolean; // hide NSFW chats' previews in the chat list
  pinHash?: string; // PBKDF2 hash of the lock PIN; unset = no lock
  pinSalt?: string;
  lockAfterMinutes: number; // re-lock after the app has been in the background this long
}

export interface Character {
  id: number;
  name: string;
  description: string;
  prompt: string;
  scenario?: string; // current setting/plot context injected into the system prompt
  first_mes?: string; // greeting used to seed a brand-new chat, instead of the generic global initial messages
  alternateGreetings?: string[]; // extra opening scenes (card spec `alternate_greetings`), pickable instead of first_mes
  // Card spec `post_history_instructions`: sent after the conversation history,
  // right before the model writes, where instructions carry the most weight.
  postHistoryInstructions?: string;
  creatorNotes?: string; // card spec `creator_notes`: notes for the human, never sent to the model
  mes_example?: string; // freeform example exchanges, given to the model purely as a style/format reference
  relationship?: string;
  appearance?: string;
  // Locked look for pictures (#34): a fixed, comma-separated list of visual
  // traits that goes into every image prompt word for word.
  visualTags?: string;
  localImageSettings?: LocalImageSettings; // #40, local generation only
  innerThoughts?: boolean; // #10: also write hidden thoughts with each reply
  growth?: string[]; // accepted notes on how they've changed (#60)
  voiceNotes?: string[]; // how to play them, from replies you flagged and drift checks (2026-12-30)
  smallHabits?: boolean; // hobbies and small routines that move on over the weeks
  habits?: Habit[];
  habitsWrittenAt?: number;
  followsUp?: boolean; // tells you how the things they said were coming up went
  ownPlans?: OwnPlan[];
  // How your relationship label changed (#138), oldest first: what it was,
  // and when it changed.
  relationshipHistory?: { from: string; to: string; at: number }[];
  writesLetters?: boolean; // writes you a letter after a few days away (#61)
  intimacy?: IntimacyProfile; // romance details, sent only when the scene is romantic (#73)
  knowsAbout?: number[]; // other characters whose bond with you this one knows of (#74)
  met?: number[]; // people in their world they've met, with no tie yet (#236)
  album?: AlbumPhoto[]; // private album (#75)
  gifts?: Gift[]; // given both ways, oldest first (#82)
  secrets?: CharacterSecret[]; // #81
  letters?: CharacterLetter[];
  textsFirst?: boolean; // sends a short text first after a few quiet hours (#93)
  firstTexts?: number[]; // when they did, the last few
  firstTextLimit?: number; // how many texts first in a row without an answer, 1-5 (1 when unset)
  dreams?: boolean; // now and then tells you a dream they had (#94)
  lastDreamAt?: number;
  badDays?: boolean; // some days they're off (#95)
  dayLogs?: boolean; // one account of their day, written once a day, for every prompt (#107)
  dayLog?: CharacterDayLog; // today's (or the last one written)
  textingSlips?: 1 | 2; // texting imperfections (#108): a few or plenty; unset = clean
  preoccupations?: boolean; // has things of their own going on, written weekly (#110)
  concerns?: Preoccupation[]; // open ones and the last few finished
  concernsWrittenAt?: number;
  hangout?: string; // the map pin of their usual spot in their world (#165)
  keptSecrets?: KeptSecret[]; // what they hide from people in their world (#170)
  lifeEvents?: { text: string; at: number }[]; // things that happened in their life over story time (#164), newest last
  knownSummary?: string; // older things they knew or heard, folded into one line (#207)
  goal?: { text: string; setAt: number; progress?: string; against?: number }; // what they want this week (#208); against: whose goal it works against (#221)
  dayMood?: { date: string; mood: string }; // today's mood picked by hand; mood "" = a good day
  spreadsRumors?: boolean; // what you tell them can get around (#98)
  rumors?: Rumor[]; // rumors they heard about you
  pastEvents?: string[]; // their past, from flashbacks (#102)
  importantDates?: ImportantDate[]; // #47
  schedule?: CharacterSchedule; // #7
  postsStatuses?: boolean; // #8: posts a status now and then
  statusPhotos?: boolean; // #118: every other status comes with a photo
  viewOncePhotos?: boolean; // #122: about half the photos they send are view-once
  // Profile changes (#125): their About line and a changed profile photo
  // (the avatar; appearanceImages stay the references for their look).
  about?: string;
  profilePhoto?: string;
  profileChanges?: boolean;
  profileChangedAt?: number;
  profileChangeCount?: number;
  leavesOnRead?: 1 | 2 | 3; // #126: sometimes, often or always reads and answers later
  statuses?: CharacterStatus[];
  wardrobe?: Outfit[]; // #50
  currentOutfitId?: string; // the outfit being worn now (#50); none = the locked look's own
  outfitChangedAt?: number; // when they last changed clothes, by themselves or because you picked
  outfitForDay?: string; // dressed up for a plan on this date of theirs; changed out of after it
  keepsOutfit?: boolean; // they only change when you pick; otherwise every few days by themselves
  voice?: CharacterVoice; // #12/#44: how they sound when read aloud, and how often they send voice notes
  writingStyle?: WritingStyle; // how they write (#111)
  home?: CharacterHome; // where they live (#112): local time, weather and holidays
  appearanceImages?: string[];
  artStyle?: ArtStyle;
  avatar?: string;
  gallery?: string[];
  // Pictures marked "Use as face" (2026-12-19): a ComfyUI face swap takes
  // the face from these instead of the reference photos, averaging them.
  faceImages?: string[];
  accent?: [string, string]; // two-color avatar gradient, e.g. ["#10B981", "#0EA5A0"]
  tags?: string[]; // discoverability tags, e.g. ["Fantasy", "Sci-Fi", "NSFW"]
  // Whether explicit content is allowed with this character. "nsfw" only takes
  // effect once adultsConfirmed is set and no minor indicators are found in
  // the card text (see effectiveContentRating); unset = no content rule sent.
  contentRating?: ContentRating;
  adultsConfirmed?: boolean; // author confirmed every character in the card is 18+
  memory?: string[]; // durable facts about the user/relationship, extracted over time
  memoryStanding?: MemoryStanding; // "where things stand" (#142), from the facts and the latest conversation
  stickers?: { id: string; mood: string; image: string }[]; // their sticker set (#137)
  pinnedMemory?: string[]; // facts the user pinned: always injected, never evicted by the MAX_MEMORY_ENTRIES cap
  // What each fact (memory or pinned, keyed by its text) is about - for
  // grouping in the Scene panel. Facts with no entry show as "Other".
  memoryCategories?: Record<string, MemoryCategory>;
  memoryDates?: Record<string, MemoryFactDates>; // when each fact was learned and last came up (#109)
  factChanges?: FactChange[]; // facts the last memory updates rewrote or dropped, to review (#281)
  misremembers?: boolean; // now and then gets a small detail wrong and corrects themselves (#109)
  autoSelfie?: {
    enabled: boolean;
    frequency: number; // 1-100, % chance each of the character's own replies spontaneously includes a selfie
  };
  // Pictures on their own (2026-12-16), in place of autoSelfie: how often
  // the character is reminded it may send a picture (it decides whether one
  // fits), and whether the narrator now and then shows the moment. A card
  // with only autoSelfie reads as theySend (ownPictures.ts picturesFor).
  pictures?: PictureSettings;
  // Per-emotion portraits (see EMOTIONS in utils/constants.ts) shown in place
  // of the initials avatar as the AI's reported mood shifts, "neutral"
  // included. Keys are a subset of EMOTIONS plus any of this character's own
  // customEmotions; any mood (neutral included) with no entry here falls back
  // to appearanceImages[0] instead.
  emotionPortraits?: {
    enabled: boolean;
    images: Record<string, string>;
    customEmotions?: string[]; // extra single-word moods this character can report, beyond the fixed EMOTIONS list
  };
  loreEntries?: LoreEntry[]; // keyword-triggered world info, injected into the system prompt only when relevant
  // Character diary (#5): when on, the character writes a short first-person
  // entry every DIARY_INTERVAL messages in chats that share its memory; the
  // latest entry goes back into its prompt.
  diaryEnabled?: boolean;
  diary?: DiaryEntry[]; // oldest first, capped at MAX_DIARY_ENTRIES
  personalityTraits?: string[]; // quick-pick trait chips, folded into the system prompt alongside the main `prompt` field
  // Per-character model (#32): this character's replies use these instead of
  // the app-wide text model settings. Every field is optional and unset falls
  // back to the app setting; see resolveTurnModel in modelResolution.ts.
  // Worlds (#143): the world this character lives in (unset = "My world"),
  // and, for a character who joined from another world, the id of the one
  // they were copied from. A copy is its own character from then on: edits
  // and deletions never reach the others.
  worldId?: number;
  cardOf?: number;
  // Kept when its world was deleted (2026-10-31): that world's name. With
  // its original in the same world, it shows inside the original's card as
  // a variant instead of as a card of its own (`isVariant`).
  variantFrom?: string;
  // How they're tied to others in their world (#144): "your older brother",
  // "your rival at the shipyard". Set by the world wizard; per world.
  ties?: { withId: number; tie: string; story?: string }[]; // story: how they know each other (#237)
  bonds?: import("../features/world/bonds").Bond[]; // how close and how tense with each person they know (#211)
  mood?: import("../features/world/bonds").Mood; // their own mood, fading back to even (#211)
  youPoints?: import("../features/world/points").Points; // their traits toward you, 0-10, with the world's Points on (#234)
  talks?: WorldTalk[]; // their own conversations with others in their world (#145), kept on the lower id of the two
  imagePresetId?: string; // an image preset (imagePresets.ts) for this character's pictures, in place of Settings' (2026-10-30)
  // Tools this character can't use (#272), on top of Settings › Tools: a
  // switch per character in "What they can do". Unset = all that are on.
  toolsOff?: import("../features/tools/toolSettings").ToolGroup[];
  modelOverride?: {
    provider?: string; // chat provider id (a CHAT_PROVIDERS key)
    model?: string;
    temperature?: number;
    samplers?: SamplerSettings; // merged over the app's samplers key by key
  };
}

// A single Lorebook / World Info entry - a chunk of lore that's only injected
// into the system prompt when one of its keywords actually appears in the
// recent conversation, instead of bloating every reply's context up front.
export interface LoreEntry {
  id: string;
  keywords: string[];
  content: string;
  enabled?: boolean; // defaults to true when unset
  constant?: boolean; // always injected, keywords or not (card spec `constant`)
  // Advanced trigger settings (#29). Every one is optional and unset means
  // the plain behavior above, so older lorebooks match exactly as before.
  // See matchLoreEntries in loreUtils.ts for how they combine.
  priority?: number; // higher is kept first when the lore budget forces a cut; 0 when unset
  selective?: boolean; // also require `secondaryKeywords` (card spec `selective`)
  secondaryKeywords?: string[]; // checked only when `selective` is on (card spec `secondary_keys`)
  secondaryLogic?: "andAny" | "andAll" | "notAny" | "notAll"; // how secondary keywords combine; "andAny" when unset (SillyTavern `selectiveLogic`)
  sticky?: number; // stays active for this many messages after it triggers
  scanDepth?: number; // how many recent messages to scan; LORE_SCAN_MESSAGE_COUNT when unset
  probability?: number; // 0-100 chance of firing once triggered; 100 when unset
}

// Two characters in a world texting each other on their own (#145).
export interface WorldTalk {
  id: string;
  withId: number; // the other character; the talk is stored on the lower id of the two
  at: number;
  lines: { speakerId: number; text: string }[];
  medium?: "letters" | "in person"; // how they talked (#216); unset = texts
  place?: string; // where, in person
}

// One user persona - "Myself", "Elven Mage", etc. The active one (see
// SettingsState.activePersonaId) is what characters see and address by
// default; a chat can override it via Chat.personaId.
export interface UserProfile {
  id: string;
  name: string;
  bio: string;
  appearance?: string; // physical description, given to image-capable models
  backstory?: string; // background/history a character might reference
  about?: string; // a WhatsApp-style About line (#116); characters know it
  avatar?: string; // this persona's own display picture - a local:/data: ref, same shape as Character.appearanceImages entries
  // Extra photos of this persona, same shape/purpose as Character.appearanceImages -
  // given to image-capable models as named reference photos so a scene depicting
  // the user (e.g. "a selfie of us together") keeps their face consistent too.
  appearanceImages?: string[];
  skills?: PersonaSkill[]; // character sheet for adventure skill checks (#27)
  intimacy?: IntimacyProfile; // what you like in romance (#73)
}

// Optional sampling knobs beyond temperature. Unset means "don't send it" -
// the provider's own default applies. Not every provider/model accepts every
// knob (Anthropic has no penalties; some Gemini models reject them), so each
// adapter only forwards what its API supports.
export interface SamplerSettings {
  topP?: number;
  topK?: number;
  frequencyPenalty?: number;
  presencePenalty?: number;
}

export type RoleplayPov = "auto" | "first" | "second" | "third";

// App-wide roleplay rules folded into every chat character's system prompt,
// so users don't have to repeat them in each character's own prompt.
export interface RoleplayStyle {
  pov: RoleplayPov;
  actionsInAsterisks: boolean;
  neverSpeakForUser: boolean;
  // Tells the model the real current date/time and how long since the last
  // message, so it can react to the user having been away.
  timeAwareness: boolean;
  // Characters may react to the user's messages with an emoji (#11).
  characterReactions?: boolean;
  // Warn the model off phrases its recent replies keep reusing (#19); on
  // unless set to false.
  antiRepetition?: boolean;
  // Every 20 messages, suggest an updated relationship label (#30); on
  // unless set to false.
  relationshipSuggestions?: boolean;
  // Every 40 messages, suggest a note on how the character has grown (#60);
  // on unless set to false.
  arcSuggestions?: boolean;
  driftChecks?: boolean; // suggest a note when they drift from their card; on unless false
  customInstructions: string;
}

// The four Gemini harm categories, without fal's switch.
export type HarmCategoryKey = "harassment" | "hate_speech" | "sexual" | "dangerous";

export interface AISafetySettings {
  harassment: string;
  hate_speech: string;
  sexual: string;
  dangerous: string;
  // fal.ai's own checker on generated images. Missing means on. "adults"
  // turns it off only for pictures where everyone is an 18+ character
  // (imageSafetyFor); false turns it off for every picture.
  falSafetyChecker?: boolean | "adults";
}

// A reusable setting/universe a story can be played out in - the Adventure
// equivalent of a Character, but describing a place instead of a person.
// Saved independently so several Adventures can be set in the same world
// without copy-pasting its premise/lore into each one.
export interface World {
  id: number;
  name: string;
  premise: string; // short pitch/summary of the setting, always in scope
  settingDetails?: string; // longer freeform description - history, rules, factions, etc.
  tone?: string; // freeform, e.g. "Grimdark fantasy" - not an enum, matching Character.tags' freedom
  loreEntries?: LoreEntry[]; // reuses the same keyword-triggered world info mechanism as Character.loreEntries
  coverImage?: string; // local:/data: ref, same shape as Character.avatar
  tags?: string[]; // discoverability tags, mirrors Character.tags
  map?: WorldMap; // a picture of the world with its places pinned (#66)
  personaId?: string; // who you are in this world (#143); unset = your active persona
  era?: string; // era or technology (#144), e.g. "Medieval: news travels by letter"
  talkBy?: "texts" | "letters"; // how people here talk when apart (#216); unset = from the era
  godTruths?: string[]; // god mode (#160): what you made true; every chat and life here carries it
  announcements?: WorldAnnouncement[]; // god mode for the whole world (2026-10-28): news everyone hears and takes their own way
  storyTime?: StoryTime; // the world's own calendar (#147); unset = your clock
  events?: WorldEvent[]; // world events (#162), newest last
  lastEventCheckAt?: number; // when the world last considered an event of its own
  lastLifeAt?: number; // when someone here last had a life event (#164)
  reputation?: { text: string; at: number }; // how people here see you (#166)
  lastIntroAt?: number; // when someone here last introduced you to someone (#167)
  lastSecretAt?: number; // when someone here last started keeping a secret (#170)
  lastHangoutsAt?: number; // when residents were last given usual spots (#177)
  youAt?: { pinId: string; at: number }; // where you are in this world (#183)
  lastRunInAt?: number; // when someone last ran into you there (#183)
  arc?: WorldArc; // a storyline across the world (#169)
  factions?: Faction[]; // families and factions (#171)
  lastNewcomerAt?: number; // when the world last suggested a newcomer (#164)
  newcomer?: { name: string; idea: string; tieWith?: string; tie?: string; at: number }; // someone who just arrived, waiting for you to welcome them
  lastTurnAt?: number; // when the world last had a world turn (#212)
  lastMeetingAt?: number; // when two strangers here last met (#236)
  catchUp?: { text: string; from: number; to: number }; // the story of your last absence (#213)
  extras?: { name: string; about: string; tiedTo?: number; at: number }[]; // people around who aren't characters (#218)
  placeStates?: { pinId: string; text: string; until: number }[]; // how a place is for a while, after an event (#219)
  canon?: string[]; // lasting facts nothing may contradict (#219, #220)
  traditions?: { id: string; title: string; text: string; month: number; day: number; days: number; lastYear?: number }[]; // yearly events, on the world's calendar (#222)
  language?: string; // the language everyone here speaks and writes in (2026-10-30); unset = the chat's own
  replyLengthLimit?: number; // reply length target for chats here, in characters (2026-10-30); unset = Settings' own
  hemisphere?: "north" | "south"; // whose seasons the real calendar gives (#243); unset = northern
}

// A secret one character keeps from another (#170). You may hear it as
// gossip, and decide whether to tell the person it's kept from.
export interface KeptSecret {
  id: string;
  fromId: number; // who it's kept from
  text: string;
  at: number;
  heardFrom?: number; // who told you; set once you know it
  toldAt?: number; // when you told them
  outAt?: number; // when it came out on its own (#184)
  how?: "confessed" | "slipped" | "found out";
}

// A family or faction in a world (#171): people who stick together, with
// a group chat of their own.
export interface Faction {
  id: string;
  name: string;
  kind: "family" | "faction";
  memberIds: number[];
  about?: string; // what they stand for, or what the family is like
  chatId?: number;
}

// A storyline across a world (#169): a few beats that unfold over story
// time through chats, statuses, news and talk, with you in it.
export interface WorldArc {
  title: string;
  beats: string[];
  step: number; // the beat under way
  startedAt: number;
  stepAt: number; // when the current beat began
  doneAt?: number;
}

// A plan several characters join (#168), with its own group chat. When it
// has happened, each of them remembers how it went.
export interface GroupPlan {
  title: string;
  when?: string;
  memberIds: number[];
  at: number;
  date?: string; // the day it's on, YYYY-MM-DD (#184): reminders and an outcome if it passes
  remindedAt?: number; // the day-before reminder went out
  outcome?: string; // how it went, once it happened
  doneAt?: number;
}

// Something happening to everyone in a world (#162): a festival, a storm, a
// scandal. While it lasts it's in every chat, status, post and talk there.
// An announcement to a whole world (announcements.ts): what was declared,
// and how each person there took it (character id -> their take).
export interface WorldAnnouncement {
  id: string;
  text: string;
  at: number;
  takes?: Record<number, string>;
}

export interface WorldEvent {
  id: string;
  title: string;
  text: string;
  at: number;
  endsAt: number;
  byYou?: boolean; // you started it
  aftermathAt?: number; // when its consequences were written (#219)
}

// A world's calendar (#147). `day` counts days from the start of `year`'s
// first month, as of `anchorAt`; when `moves`, a real day adds a story day.
export interface StoryTime {
  yearLabel?: string; // "Year", "Age of Ash"
  year: number;
  months: string[];
  daysPerMonth: number;
  day: number;
  anchorAt: number;
  moves: boolean;
  start?: { year: number; day: number }; // the date it was set to, for Reset (#158)
}

// A place pinned on a World's map; x and y are percent of the picture.
export interface MapPin {
  id: string;
  name: string;
  x: number;
  y: number;
  factionId?: string; // the family or faction whose place it is (#246)
}

export interface WorldMap {
  image: string; // local:/data: ref, like coverImage
  pins: MapPin[];
}

export type AdventureStatus = "active" | "completed";

// Per-adventure knobs for how the narrator plays it out, separate from the
// premise/cast so the creation wizard's "tone & rules" step has somewhere to
// write without overloading `premise`.
export interface AdventureRules {
  choiceCount?: number; // how many tappable options the narrator should offer each turn; a sensible default applies when unset
  replyLengthLimit?: number; // same budget concept as Character/Chat replies
  // Things this story must never include, whatever the cast's rating - the
  // adventure equivalent of Chat.hardLimits, sent right before each reply.
  hardLimits?: string[];
  // Scene illustrations: when on, every narrator turn also gets a generated
  // picture of the scene (players can still illustrate any turn by hand when off).
  autoIllustrate?: boolean;
  artStyle?: ArtStyle; // look for scene illustrations; DEFAULT_ART_STYLE applies when unset
  trackStats?: boolean; // HP, gold, items and quests kept by the app (#25)
  startingHp?: number; // max and starting HP; 10 when unset
  startingGold?: number;
  startingItems?: string[];
  skillChecks?: boolean; // risky choices carry a check the app rolls (#26)
  memoryOff?: boolean; // long-term story memory is on unless this is set
  intensity?: Intensity; // how explicit intimate scenes get (#254); ignored unless the story is effectively NSFW
  // Things in the story to soften or skip (#256), so a strict story doesn't
  // reproduce them faithfully; unlike hard limits, they may still be there.
  toneDown?: string[];
}

// A roleplay adventure/story session - deliberately its own entity rather
// than a Chat: an adventure has exactly one narrator voice (never a
// multi-character room), always plays out in a World, and every turn carries
// tappable choices alongside free text. It still reuses Message/
// ConversationTree wholesale, so branching/regenerate work unchanged.
export interface Adventure {
  id: number;
  title: string;
  timestamp: number;
  worldId?: number; // World this adventure is set in; unset = freeform/worldless adventure
  characterIds: number[]; // existing Characters pulled in as NPCs, voiced by the single narrator - never independent speakers
  personaId?: string; // which UserProfile the player is playing as; unset = use the global active persona
  premise?: string; // the opening premise from the creation wizard, on top of the World's own premise
  rules?: AdventureRules;
  status: AdventureStatus;
  content: Message[]; // flattened active path, same shape as Chat.content
  tree?: ConversationTree;
  activeLeafId?: string | null;
  totalTokensUsed?: number;
  totalCostEstimate?: number;
  // Facts established in the story, pulled out every few turns like a
  // chat's memory, so a long adventure stays consistent.
  memory?: string[];
  memoryStanding?: MemoryStanding; // where the story stands (#142)
  storyScript?: StoryScript; // the user's own story for the narrator to follow (#57)
  // Story play: a pasted story played as one of its own characters, with no
  // Character made. The part the player takes is the cast member with
  // playedBy "user" in storyScript.cast; none means they join as themselves.
  storyPlay?: boolean;
  // An 18+ story (#253), for stories with no Character cast to take a rating
  // from. "nsfw" only takes effect with adultsConfirmed and a clean minor scan
  // of the story's text (effectiveStoryRating).
  contentRating?: ContentRating;
  adultsConfirmed?: boolean;
}
