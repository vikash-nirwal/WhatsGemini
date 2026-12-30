import { createSlice, createAsyncThunk, isDraft, original } from "@reduxjs/toolkit";
import { dbService } from "../services/dbService";
import { sweepUnusedMedia } from "./media/mediaCleanup";
import { LS_INITIAL_MESSAGES, YOU, AI } from "../utils/constants";
import { Character, Chat, Message, ConversationTree, World } from "../types";
import { buildFork } from "./chat/forkChat";
import { reconcileChat, reconcileMessages, reconcileTree } from "./chat/reconcile";
import { addChildNode, flattenPath, generateNodeId, migrateToTree, removeSummaryFromConversation, spliceSummaryIntoConversation } from "./chat/messageTree";
import { SummaryExpectation, summaryStillFits } from "./chat/backgroundCompression";
import { applyMacros, getGreetings } from "./ai/utils/macros";

// The persona name a chat speaks as (its own override, else the global active
// one) - read straight from settings state for {{user}} in seeded greetings.
// Callers fall back to "User" (SillyTavern's default) when no persona is named.
const resolvePersonaName = (getState: () => unknown, chat: Chat): string | undefined => {
  const settings = (getState() as { settings?: { personas?: { id: string; name: string }[]; activePersonaId?: string } }).settings;
  const personas = settings?.personas || [];
  const persona = personas.find((p) => p.id === (chat.personaId || settings?.activePersonaId)) || personas[0];
  return persona?.name?.trim() || undefined;
};

// Helper function for error handling
const handleDbError = (error: unknown, rejectWithValue: any) => {
  console.error("Database Error:", error);
  if (error instanceof Error) {
    return rejectWithValue(error.message);
  }
  return rejectWithValue("An error occurred while accessing the database.");
};

// Async Thunks
// Runs a chat thunk under that chat's lock (dbService.withChatLock): the
// chat is the argument itself or its `chatId`.
const lockedByChat = <A, R, T>(run: (arg: A, api: T) => Promise<R>) => (arg: A, api: T): Promise<R> => {
  const id = typeof arg === "number" ? arg : (arg as { chatId?: unknown })?.chatId;
  return typeof id === "number" ? dbService.withChatLock(id, () => run(arg, api)) : run(arg, api);
};

// `readAt` goes with the result: a chat changed on screen after this read
// keeps its newer copy (see fetchChats.fulfilled).
export const fetchChats = createAsyncThunk<Chat[], void, { fulfilledMeta: { readAt: number } }>("chat/fetchAll", async (_, { rejectWithValue, fulfillWithValue }) => {
  try {
    const readAt = Date.now();
    return fulfillWithValue(await dbService.getAllChats(), { readAt });
  } catch (error) {
    return handleDbError(error, rejectWithValue);
  }
});

// Re-reads one chat, for after a write to it: much cheaper than fetchChats,
// which reads every chat with all its messages. `readAt` works as there.
export const fetchChatById = createAsyncThunk<Chat, number, { fulfilledMeta: { readAt: number } }>("chat/fetchById", async (id, { rejectWithValue, fulfillWithValue }) => {
  try {
    const readAt = Date.now();
    return fulfillWithValue(await dbService.getChatById(id), { readAt });
  } catch (error) {
    return handleDbError(error, rejectWithValue);
  }
});

export const addChat = createAsyncThunk(
  "chat/add",
  async ({ title, characterIds, authorNote, scenario }: { title: string; characterIds?: number[]; authorNote?: string; scenario?: string }, { getState, rejectWithValue }) => {
    try {
      const timestamp = Date.now();
      // A chat lives in its characters' world (#143), or the one on screen
      // when it has none yet, and you're that world's persona there.
      const state = getState() as { character?: { characters: Character[] }; world?: { worlds: World[]; currentWorldId: number | null } };
      const first = state.character?.characters.find((c) => c.id === characterIds?.[0]);
      const worldId = first ? first.worldId : state.world?.currentWorldId ?? undefined;
      const personaId = state.world?.worlds.find((w) => w.id === worldId)?.personaId;
      const newChat = { title, timestamp, content: [], characterIds: characterIds || [], authorNote, ...(scenario ? { scenario } : {}), ...(worldId ? { worldId } : {}), ...(personaId ? { personaId } : {}) };
      const id = await dbService.addChat(newChat);
      return { id, ...newChat };
    } catch (error) {
      return handleDbError(error, rejectWithValue);
    }
  }
);

// Fork into a new chat (#86): see buildFork. Resolves to the new chat.
export const forkChat = createAsyncThunk(
  "chat/fork",
  async ({ chatId, upToMessageId, character }: { chatId: number; upToMessageId: string; character?: Character }, { rejectWithValue }) => {
    try {
      const chat = await dbService.getChatById(chatId);
      const fork = buildFork(chat, upToMessageId, character);
      if (!fork) throw new Error("That message isn't in this chat any more.");
      const id = await dbService.addChat(fork);
      return { id, ...fork } as Chat;
    } catch (error) {
      return handleDbError(error, rejectWithValue);
    }
  }
);

// Flashbacks and what-if universes (#102, #104): a chat built elsewhere
// (see buildWhatIfChat), saved as is. Resolves to the new chat.
export const addPreparedChat = createAsyncThunk("chat/addPrepared", async (chat: Omit<Chat, "id">, { rejectWithValue }) => {
  try {
    const id = await dbService.addChat(chat);
    return { id, ...chat } as Chat;
  } catch (error) {
    return handleDbError(error, rejectWithValue);
  }
});

export type AddMessageArgs = { narratorPicture?: boolean; pictureKind?: Message["pictureKind"]; viewOnce?: boolean; godMode?: boolean; at?: number; chatId: number; role: string; text: string; images?: string[], isImageRequest?: boolean, videos?: string[], isVideoRequest?: boolean, videoPrompt?: string, isImpersonated?: boolean, emotion?: string, imagePrompt?: string, imageParams?: any, speakerId?: number, isRefusal?: boolean, isNarration?: boolean, thoughts?: string, isVoiceNote?: boolean, beat?: number, choices?: Message["choices"], secretRevealed?: boolean, notes?: Message["notes"], swapped?: boolean, noGreeting?: boolean, quotedStatus?: Message["quotedStatus"], replyTo?: Message["replyTo"], forward?: Message["forward"], poll?: Message["poll"] };

// `saved` goes with the result: the chat as written, for addMessage.fulfilled.
export const addMessage = createAsyncThunk<Message[], AddMessageArgs, { fulfilledMeta: { saved: Chat } }>(
  "chat/addMessage",
  lockedByChat(async ({ chatId, role, text, images, isImageRequest, videos, isVideoRequest, videoPrompt, isImpersonated, emotion, imagePrompt, imageParams, speakerId, isRefusal, isNarration, thoughts, isVoiceNote, beat, choices, secretRevealed, notes, swapped, noGreeting, quotedStatus, replyTo, forward, poll, at, godMode, viewOnce, narratorPicture, pictureKind }: AddMessageArgs, { dispatch, getState, rejectWithValue, fulfillWithValue }) => {
    try {
      const chat = await dbService.getChatById(chatId);

      // If it's the first message, prepopulate with the primary character's
      // own greeting (if it has one) instead of the generic global initial
      // messages. For a room with several characters, only the first one
      // (characterIds[0]) greets - Phase 12's room creation flow decides
      // who that is. Skipped for an impersonated opener: the user is
      // dictating the character's own opening line themselves, so an
      // auto-inserted greeting ahead of it would just be a second,
      // unwanted "first" message.
      if (chat.content.length === 0 && !isImpersonated) {
        const primaryCharacterId = chat.characterIds?.[0];
        const character = primaryCharacterId ? await dbService.getCharacterById(primaryCharacterId).catch(() => undefined) : undefined;
        const greetings = getGreetings(character);
        // `noGreeting`: a character texting first (#93) opens the chat with
        // that text, not their roleplay greeting.
        if (character && greetings.length > 0 && !noGreeting) {
          // Unlike the generic seed messages below, this is a real visible greeting
          // (not a hidden priming message), so it's left unflagged as `isSystem`.
          // Whichever greeting was picked in the empty-state preview wins;
          // {{char}}/{{user}} are resolved now since the text is stored as-is.
          const greeting = greetings[Math.min(chat.greetingIndex || 0, greetings.length - 1)];
          const txt = applyMacros(greeting, { char: character.name, user: resolvePersonaName(getState, chat) || "User" });
          chat.content.push({ role: AI, txt, speakerId: character.id, id: generateNodeId(), timestamp: Date.now() });
        } else {
          const savedMessages = JSON.parse(localStorage.getItem(LS_INITIAL_MESSAGES) || "[]") as any[];
          savedMessages.forEach((msg) => {
            if (msg.role && msg.message) {
              chat.content.push({ role: msg.role, txt: msg.message, isSystem: true, id: generateNodeId(), timestamp: Date.now() });
            }
          });
        }
      }

      const newMessage: Message = { role, txt: text, images, isImageRequest, videos, isVideoRequest, videoPrompt, isImpersonated, emotion, imagePrompt, imageParams, speakerId, isRefusal, isNarration: isNarration || undefined, thoughts, isVoiceNote: isVoiceNote || undefined, beat, choices, secretRevealed: secretRevealed || undefined, notes: notes && notes.length > 0 ? notes : undefined, swapped: swapped || undefined, quotedStatus, replyTo, forward, poll, godMode: godMode || undefined, viewOnce: viewOnce || undefined, narratorPicture: narratorPicture || undefined, pictureKind, id: generateNodeId(), timestamp: at ?? Date.now() };

      // A real reply from the user - or the user speaking as the character via
      // Impersonate mode - both mean the user is actively here, so any pending
      // auto-follow-up streak is over.
      if ((role === YOU || isImpersonated) && chat.autoReply) {
        chat.autoReply = { ...chat.autoReply, followupCount: 0 };
      }

      if (chat.tree) {
        // Tree-aware chat (has been branched at least once): extend from the active leaf.
        const { tree, nodeId } = addChildNode(chat.tree, chat.activeLeafId || null, newMessage);
        chat.tree = tree;
        chat.activeLeafId = nodeId;
        chat.content = flattenPath(tree, nodeId);
      } else {
        chat.content.push(newMessage);
      }

      await dbService.updateChat(chat);
      // The saved chat goes on screen as it is (see addMessage.fulfilled), so
      // no other chat needs re-reading. This also marks the chat as changed,
      // and a refresh that read it before the write would otherwise keep a
      // copy on screen without the message.
      return fulfillWithValue(chat.content, { saved: chat });
    } catch (error) {
      return handleDbError(error, rejectWithValue);
    }
  })
);

export const deleteChat = createAsyncThunk("chat/delete", async (chatId: number, { rejectWithValue }) => {
  try {
    await dbService.deleteChat(chatId);
    // Its pictures go too, once nothing else shows them.
    sweepUnusedMedia();
    return chatId;
  } catch (error) {
    return handleDbError(error, rejectWithValue);
  }
});

// Wholesale content replacement for a chat with no branch tree (e.g. the
// leaked-base64 cleanup). Discards any tree, so never use it on a branched
// chat - compression goes through insertCompressionSummary instead.
export const updateMessages = createAsyncThunk(
  "chat/updateMessages",
  lockedByChat(async ({ chatId, newMessages }: { chatId: number; newMessages: Message[] }, { rejectWithValue }) => {
    try {
      const chat = await dbService.getChatById(chatId);
      chat.content = newMessages;
      chat.tree = undefined;
      chat.activeLeafId = undefined;
      await dbService.updateChat(chat);
      return { chatId, newMessages };
    } catch (error) {
      return handleDbError(error, rejectWithValue);
    }
  })
);

// Structured update used by branching regenerate/edit/switch-branch - keeps
// Chat.content and Chat.tree in sync in a single write.
export const updateChatTree = createAsyncThunk(
  "chat/updateChatTree",
  lockedByChat(async (
    { chatId, content, tree, activeLeafId }: { chatId: number; content: Message[]; tree: ConversationTree; activeLeafId: string | null },
    { rejectWithValue }
  ) => {
    try {
      const chat = await dbService.getChatById(chatId);
      chat.content = content;
      chat.tree = tree;
      chat.activeLeafId = activeLeafId;
      await dbService.updateChat(chat);
      return { chatId, content, tree, activeLeafId };
    } catch (error) {
      return handleDbError(error, rejectWithValue);
    }
  })
);

// Changes the chat's tree as saved now, inside the chat's lock, rather than a
// copy read before a reply was written: a regenerated or edited reply takes
// its time, and anything saved meanwhile (a summary from the background
// compression, a reaction) used to be overwritten by the older copy.
export const changeSavedTree = createAsyncThunk(
  "chat/changeSavedTree",
  lockedByChat(async (
    { chatId, change }: { chatId: number; change: (saved: { tree: ConversationTree; activeLeafId: string | null }) => { tree: ConversationTree; activeLeafId: string | null } },
    { rejectWithValue }
  ) => {
    try {
      const chat = await dbService.getChatById(chatId);
      const saved = chat.tree ? { tree: chat.tree, activeLeafId: chat.activeLeafId ?? null } : migrateToTree(chat.content);
      const { tree, activeLeafId } = change(saved);
      chat.tree = tree;
      chat.activeLeafId = activeLeafId;
      chat.content = flattenPath(tree, activeLeafId);
      await dbService.updateChat(chat);
      return { chatId, content: chat.content, tree, activeLeafId };
    } catch (error) {
      return handleDbError(error, rejectWithValue);
    }
  })
);

// "Undo compression": takes a summary pair back out (removeSummaryFromConversation).
export const removeCompressionSummary = createAsyncThunk(
  "chat/removeCompressionSummary",
  lockedByChat(async ({ chatId, summaryId }: { chatId: number; summaryId: string }, { rejectWithValue }) => {
    try {
      const chat = await dbService.getChatById(chatId);
      const result = removeSummaryFromConversation(chat, summaryId);
      if (!result) throw new Error("That summary isn't in this chat any more.");
      chat.tree = result.tree;
      chat.activeLeafId = result.activeLeafId;
      chat.content = result.content;
      await dbService.updateChat(chat);
      return { chatId, ...result };
    } catch (error) {
      return handleDbError(error, rejectWithValue);
    }
  })
);

// Splices a compression summary pair into the chat right after the last
// message it covers, without deleting anything: the summarized messages and
// every branch stay in the tree, and the prompt starts from the newest
// summary (trimToLatestSummary). See spliceSummaryIntoConversation.
// `expect` (the background summary, backgroundCompression.ts): what the chat
// looked like when the summary was worked out. When it no longer fits the
// chat as saved, nothing is written and the result says `skipped`.
export const insertCompressionSummary = createAsyncThunk(
  "chat/insertCompressionSummary",
  lockedByChat(async (
    { chatId, afterMessageId, afterIndex, summaryMessages, expect }: { chatId: number; afterMessageId?: string; afterIndex: number; summaryMessages: Message[]; expect?: SummaryExpectation },
    { rejectWithValue }
  ) => {
    try {
      const chat = await dbService.getChatById(chatId);
      if (expect && !summaryStillFits(chat.content, expect)) return { chatId, skipped: true as const };
      const spliced = spliceSummaryIntoConversation(chat, afterMessageId, afterIndex, summaryMessages);
      if (!spliced) throw new Error("Couldn't find where to place the summary.");
      chat.tree = spliced.tree;
      chat.activeLeafId = spliced.activeLeafId;
      chat.content = spliced.content;
      await dbService.updateChat(chat);
      return { chatId, ...spliced };
    } catch (error) {
      return handleDbError(error, rejectWithValue);
    }
  })
);

// Patches fields on one message (e.g. renaming a chapter) in both the
// flattened content and, if present, its tree node, without moving it.
export const updateChatMessage = createAsyncThunk(
  "chat/updateChatMessage",
  // `patch` may be worked out from the message as saved (reactions: two
  // members reacting at once each keep theirs), inside the chat's lock.
  lockedByChat(async ({ chatId, messageId, patch }: { chatId: number; messageId: string; patch: Partial<Message> | ((saved: Message) => Partial<Message>) }, { rejectWithValue }) => {
    try {
      const chat = await dbService.getChatById(chatId);
      const node = chat.tree?.nodes[messageId];
      const saved = node?.message || chat.content.find((m) => m.id === messageId);
      if (!saved) return { chatId, content: chat.content, tree: chat.tree };
      const change = typeof patch === "function" ? patch(saved) : patch;
      chat.content = chat.content.map((m) => (m.id === messageId ? { ...m, ...change } : m));
      if (chat.tree && node) {
        chat.tree = { nodes: { ...chat.tree.nodes, [messageId]: { ...node, message: { ...node.message, ...change } } } };
      }
      await dbService.updateChat(chat);
      return { chatId, content: chat.content, tree: chat.tree };
    } catch (error) {
      return handleDbError(error, rejectWithValue);
    }
  })
);

// Updates simple per-chat switches, leaving content and tree untouched.
export const updateChatOptions = createAsyncThunk(
  "chat/updateChatOptions",
  async ({ chatId, patch }: { chatId: number; patch: Partial<Pick<Chat, "arrivals" | "replySuggestions" | "textingMode" | "pictureWorkflow" | "worldId" | "backdrop" | "relationshipSuggestions" | "relationshipCheckedAt" | "relationshipSuggestion" | "sceneTracker" | "sceneState" | "recap" | "storyScript" | "game" | "gameScore" | "reminders" | "turnMode" | "narrator" | "roomRelationships" | "innerThoughts" | "offscreenTalk" | "offscreenTalks" | "arcCheckedAt" | "arcSuggestion" | "driftCheckedAt" | "driftSuggestion" | "language" | "coWriting" | "stage" | "stageCheckedAt" | "stageSuggestion" | "meters" | "boldness" | "choiceMoments" | "moodTint" | "plans" | "planTracking" | "revealedSecrets" | "ambient" | "insideJokes" | "jokeTracking" | "jokesCheckedAt" | "conflicts" | "conflict" | "jealousy" | "lies" | "toldLies" | "whatIf" | "pendingHook" | "roleSwap" | "moodCarry" | "mood" | "callbackAt" | "readAt" | "muted" | "archived" | "title" | "leftOnReadUntil" | "disappearing" | "blocked" | "timePassed" | "godTruths" | "groupPlan" | "theirs">> }, { rejectWithValue }) => {
    try {
      await dbService.patchChat(chatId, patch);
      return { chatId, patch };
    } catch (error) {
      return handleDbError(error, rejectWithValue);
    }
  }
);

// Updates just a chat's auto-follow-up settings (enabled/cooldown/max/count),
// leaving content and tree untouched.
export const updateChatAutoReply = createAsyncThunk(
  "chat/updateChatAutoReply",
  lockedByChat(async ({ chatId, autoReply }: { chatId: number; autoReply: Chat["autoReply"] }, { rejectWithValue }) => {
    try {
      const chat = await dbService.getChatById(chatId);
      chat.autoReply = autoReply;
      await dbService.updateChat(chat);
      return { chatId, autoReply };
    } catch (error) {
      return handleDbError(error, rejectWithValue);
    }
  })
);

// Updates just a chat's pinned flag, leaving content and tree untouched.
export const updateChatPinned = createAsyncThunk(
  "chat/updateChatPinned",
  lockedByChat(async ({ chatId, pinned }: { chatId: number; pinned: boolean }, { rejectWithValue }) => {
    try {
      const chat = await dbService.getChatById(chatId);
      chat.pinned = pinned;
      await dbService.updateChat(chat);
      return { chatId, pinned };
    } catch (error) {
      return handleDbError(error, rejectWithValue);
    }
  })
);

// Updates just a chat's author's note (Scene panel), leaving content and tree untouched.
export const updateChatAuthorNote = createAsyncThunk(
  "chat/updateChatAuthorNote",
  lockedByChat(async ({ chatId, authorNote }: { chatId: number; authorNote: Chat["authorNote"] }, { rejectWithValue }) => {
    try {
      const chat = await dbService.getChatById(chatId);
      chat.authorNote = authorNote;
      await dbService.updateChat(chat);
      return { chatId, authorNote };
    } catch (error) {
      return handleDbError(error, rejectWithValue);
    }
  })
);

// Updates just a chat's world tags (Scene panel), leaving content and tree untouched.
export const updateChatWorldTags = createAsyncThunk(
  "chat/updateChatWorldTags",
  lockedByChat(async ({ chatId, worldTags }: { chatId: number; worldTags: Chat["worldTags"] }, { rejectWithValue }) => {
    try {
      const chat = await dbService.getChatById(chatId);
      chat.worldTags = worldTags;
      await dbService.updateChat(chat);
      return { chatId, worldTags };
    } catch (error) {
      return handleDbError(error, rejectWithValue);
    }
  })
);

// Updates which of a room's participants are muted (Phase 12's Participants
// panel) - leaves content and tree untouched. Meaningless for a 1:1 chat.
export const updateChatMutedParticipants = createAsyncThunk(
  "chat/updateChatMutedParticipants",
  lockedByChat(async ({ chatId, mutedParticipantIds }: { chatId: number; mutedParticipantIds: Chat["mutedParticipantIds"] }, { rejectWithValue }) => {
    try {
      const chat = await dbService.getChatById(chatId);
      chat.mutedParticipantIds = mutedParticipantIds;
      await dbService.updateChat(chat);
      return { chatId, mutedParticipantIds };
    } catch (error) {
      return handleDbError(error, rejectWithValue);
    }
  })
);

// Invites a character into an already-multi-character room, adding another
// member in place. NOT used for turning a 1:1 chat into its first room - see
// branchChatWithParticipant below for that; this only ever runs when the
// chat already has 2+ members, so there's no single-character identity here
// to protect. Drops a visible "{Name} joined the chat." notice, plus that
// character's own `first_mes` greeting when they have one - mirrors how a
// brand-new chat already seeds itself from `first_mes` in `addMessage`
// above, so joining mid-conversation feels the same as starting fresh with
// them.
// Group events (#124): a centred notice at the end of the active branch.
const pushRoomEvent = (chat: Chat, txt: string) => {
  const message: Message = { role: AI, txt, isRoomEvent: true, id: generateNodeId(), timestamp: Date.now() };
  if (chat.tree) {
    const { tree, nodeId } = addChildNode(chat.tree, chat.activeLeafId || null, message);
    chat.tree = tree;
    chat.activeLeafId = nodeId;
    chat.content = flattenPath(tree, nodeId);
  } else {
    chat.content.push(message);
  }
};

// A notice in a chat, like "Aria changed their profile photo" (#125).
export const addChatNotice = createAsyncThunk(
  "chat/addChatNotice",
  lockedByChat(async ({ chatId, text }: { chatId: number; text: string }, { rejectWithValue }) => {
    try {
      const chat = await dbService.getChatById(chatId);
      pushRoomEvent(chat, text);
      await dbService.updateChat(chat);
      return { chatId, content: chat.content, tree: chat.tree, activeLeafId: chat.activeLeafId };
    } catch (error) {
      return handleDbError(error, rejectWithValue);
    }
  })
);

// Disappearing messages (#136): on (a day or a week) or off, with a notice.
export const setDisappearing = createAsyncThunk(
  "chat/setDisappearing",
  lockedByChat(async ({ chatId, after, notice }: { chatId: number; after: "day" | "week" | null; notice: string }, { rejectWithValue }) => {
    try {
      const chat = await dbService.getChatById(chatId);
      chat.disappearing = after ? { after, since: Date.now() } : undefined;
      pushRoomEvent(chat, notice);
      await dbService.updateChat(chat);
      return { chatId, content: chat.content, tree: chat.tree, activeLeafId: chat.activeLeafId, disappearing: chat.disappearing };
    } catch (error) {
      return handleDbError(error, rejectWithValue);
    }
  })
);

// Blocking (#133): set or clear it, with a notice in the chat.
export const setBlocked = createAsyncThunk(
  "chat/setBlocked",
  lockedByChat(async ({ chatId, blocked, notice }: { chatId: number; blocked: Chat["blocked"] | null; notice: string }, { rejectWithValue }) => {
    try {
      const chat = await dbService.getChatById(chatId);
      chat.blocked = blocked || undefined;
      pushRoomEvent(chat, notice);
      await dbService.updateChat(chat);
      return { chatId, content: chat.content, tree: chat.tree, activeLeafId: chat.activeLeafId, blocked: chat.blocked };
    } catch (error) {
      return handleDbError(error, rejectWithValue);
    }
  })
);

// Renames a group chat, by you or by a member, with its notice (#124).
export const renameGroupChat = createAsyncThunk(
  "chat/renameGroupChat",
  lockedByChat(async ({ chatId, title, by }: { chatId: number; title: string; by: string }, { rejectWithValue }) => {
    try {
      const chat = await dbService.getChatById(chatId);
      const clean = title.trim().slice(0, 60);
      if (clean && clean !== chat.title) {
        chat.title = clean;
        pushRoomEvent(chat, `${by} changed the group name to "${clean}"`);
        await dbService.updateChat(chat);
      }
      return { chatId, title: chat.title, content: chat.content, tree: chat.tree, activeLeafId: chat.activeLeafId };
    } catch (error) {
      return handleDbError(error, rejectWithValue);
    }
  })
);

export const addChatParticipant = createAsyncThunk(
  "chat/addChatParticipant",
  async ({ chatId, characterId }: { chatId: number; characterId: number }, { dispatch, getState, rejectWithValue }) => {
    try {
      const chat = await dbService.getChatById(chatId);
      if (chat.characterIds?.includes(characterId)) {
        return { chatId, characterIds: chat.characterIds, content: chat.content, tree: chat.tree, activeLeafId: chat.activeLeafId };
      }
      chat.characterIds = [...(chat.characterIds || []), characterId];

      const character = await dbService.getCharacterById(characterId).catch(() => undefined);

      const pushMessage = (message: Message) => {
        if (chat.tree) {
          const { tree, nodeId } = addChildNode(chat.tree, chat.activeLeafId || null, message);
          chat.tree = tree;
          chat.activeLeafId = nodeId;
          chat.content = flattenPath(tree, nodeId);
        } else {
          chat.content.push(message);
        }
      };

      pushMessage({
        role: AI,
        txt: `You added ${character?.name || "someone"}`, // WhatsApp's wording (#124)
        isRoomEvent: true,
        id: generateNodeId(),
        timestamp: Date.now(),
      });

      // The newcomer speaks in the chat's context, not a fixed greeting.
      chat.arrivals = [...(chat.arrivals || []), characterId];

      await dbService.updateChat(chat);
      dispatch(fetchChats());
      return { chatId, characterIds: chat.characterIds, content: chat.content, tree: chat.tree, activeLeafId: chat.activeLeafId };
    } catch (error) {
      return handleDbError(error, rejectWithValue);
    }
  }
);

// Invites a character into a 1:1 chat by branching into a brand-new group
// chat, instead of mutating the original - the source chat is left byte-for-
// byte untouched (own history, own primary character's own Character.memory/
// scenario keep accruing exactly as if nothing happened) and keeps running
// as its own independent 1:1 conversation. The new room gets a copy of the
// conversation so far, starts its own empty group-scoped memory/scenario
// (Chat.memory/Chat.scenario - never any participant's Character.memory/
// scenario), and drops the same "{Name} joined"/first_mes greeting
// addChatParticipant would, just onto the new chat instead of the old one.
export const branchChatWithParticipant = createAsyncThunk(
  "chat/branchChatWithParticipant",
  async ({ chatId, characterId }: { chatId: number; characterId: number }, { dispatch, getState, rejectWithValue }) => {
    try {
      const original = await dbService.getChatById(chatId);
      if (original.characterIds?.includes(characterId)) {
        return rejectWithValue("That character is already in this chat.");
      }

      const character = await dbService.getCharacterById(characterId).catch(() => undefined);

      // The group carries on the same conversation, so it keeps the chat's
      // settings - its world above all: without it the group counted as My
      // world, and opening it switched you there (the user's report,
      // 2026-10-30). What belongs to the 1:1 alone (its memory, read and
      // pinned state, pending waits and suggestions) starts fresh.
      const {
        id: _id, title: _title, timestamp: _timestamp, content: _content, tree: _tree, activeLeafId: _leaf, characterIds: _ids,
        memory: _memory, pinnedMemory: _pinnedMemory, memoryStanding: _standing, memoryCategories: _categories, memoryDates: _dates,
        pinned: _pinned, readAt: _readAt, archived: _archived, leftOnReadUntil: _leftOnRead, callbackAt: _callback,
        replySuggestions: _suggestions, arcCheckedAt: _arcChecked, arcSuggestion: _arcSuggestion, driftCheckedAt: _driftChecked, driftSuggestion: _driftSuggestion, offscreenTalk: _offscreen, arrivals: _arrivals,
        ...settings
      } = original;
      const branched: Omit<Chat, "id"> = {
        ...settings,
        title: character?.name ? `${original.title} + ${character.name}` : original.title,
        timestamp: Date.now(),
        content: [...original.content],
        characterIds: [...(original.characterIds || []), characterId],
        mutedParticipantIds: original.mutedParticipantIds ? [...original.mutedParticipantIds] : undefined,
        tree: original.tree ? { nodes: { ...original.tree.nodes } } : undefined,
        activeLeafId: original.activeLeafId ?? null,
        worldTags: original.worldTags ? [...original.worldTags] : undefined,
        memory: [],
        arrivals: [characterId],
      };

      const pushMessage = (message: Message) => {
        if (branched.tree) {
          const { tree, nodeId } = addChildNode(branched.tree, branched.activeLeafId || null, message);
          branched.tree = tree;
          branched.activeLeafId = nodeId;
          branched.content = flattenPath(tree, nodeId);
        } else {
          branched.content.push(message);
        }
      };

      pushMessage({
        role: AI,
        txt: `You added ${character?.name || "someone"}`, // WhatsApp's wording (#124)
        isRoomEvent: true,
        id: generateNodeId(),
        timestamp: Date.now(),
      });

      // No fixed greeting: the newcomer speaks once the chat opens, with the
      // conversation in front of them (Chat.arrivals, ChatPage).

      const id = await dbService.addChat(branched);
      const newChat = { id, ...branched } as Chat;
      dispatch(fetchChats());
      return newChat;
    } catch (error) {
      return handleDbError(error, rejectWithValue);
    }
  }
);

// Saves a chat's boundaries (see Chat.hardLimits / Chat.intensity).
export const updateChatBoundaries = createAsyncThunk(
  "chat/updateChatBoundaries",
  lockedByChat(async ({ chatId, hardLimits, intensity }: { chatId: number; hardLimits?: Chat["hardLimits"]; intensity?: Chat["intensity"] }, { rejectWithValue }) => {
    try {
      const chat = await dbService.getChatById(chatId);
      chat.hardLimits = hardLimits && hardLimits.length > 0 ? hardLimits : undefined;
      chat.intensity = intensity;
      await dbService.updateChat(chat);
      return { chatId, hardLimits: chat.hardLimits, intensity: chat.intensity };
    } catch (error) {
      return handleDbError(error, rejectWithValue);
    }
  })
);

// Picks which of the primary character's greetings (see getGreetings) a
// still-empty chat will open with; read by addMessage when it seeds the chat.
export const updateChatGreeting = createAsyncThunk(
  "chat/updateChatGreeting",
  lockedByChat(async ({ chatId, greetingIndex }: { chatId: number; greetingIndex: number }, { rejectWithValue }) => {
    try {
      const chat = await dbService.getChatById(chatId);
      chat.greetingIndex = greetingIndex;
      await dbService.updateChat(chat);
      return { chatId, greetingIndex };
    } catch (error) {
      return handleDbError(error, rejectWithValue);
    }
  })
);

// Updates just a room's own group-scoped memory (Scene panel, and the
// auto-extraction interval when the chat is a room) - see Chat.memory.
// Meaningless for a 1:1 chat, which reads/writes the character's own
// Character.memory instead and never touches this field.
export const updateChatMemory = createAsyncThunk(
  "chat/updateChatMemory",
  lockedByChat(async (
    { chatId, memory, pinnedMemory, memoryCategories, memoryDates, memoryStanding, factChanges }: { chatId: number; memory: Chat["memory"]; pinnedMemory?: Chat["pinnedMemory"]; memoryCategories?: Chat["memoryCategories"] | null; memoryDates?: Chat["memoryDates"] | null; memoryStanding?: Chat["memoryStanding"]; factChanges?: Chat["factChanges"] | null },
    { rejectWithValue }
  ) => {
    try {
      const chat = await dbService.getChatById(chatId);
      chat.memory = memory;
      if (pinnedMemory !== undefined) chat.pinnedMemory = pinnedMemory;
      // undefined leaves the categories alone; null clears them.
      if (memoryCategories !== undefined) chat.memoryCategories = memoryCategories || undefined;
      if (memoryDates !== undefined) chat.memoryDates = memoryDates || undefined;
      if (memoryStanding) chat.memoryStanding = memoryStanding;
      if (factChanges !== undefined) chat.factChanges = factChanges || undefined;
      await dbService.updateChat(chat);
      return { chatId, memory, pinnedMemory: chat.pinnedMemory, memoryCategories: chat.memoryCategories, memoryDates: chat.memoryDates, memoryStanding: chat.memoryStanding, factChanges: chat.factChanges };
    } catch (error) {
      return handleDbError(error, rejectWithValue);
    }
  })
);

// Switches a 1:1 chat between sharing its character's memory and keeping
// its own. The first switch to "chat" starts the chat's memory as a copy of
// the character's (passed in as `seed`), so it still knows the backstory.
export const updateChatMemoryScope = createAsyncThunk(
  "chat/updateChatMemoryScope",
  lockedByChat(async (
    { chatId, memoryScope, seed }: { chatId: number; memoryScope: "character" | "chat"; seed?: Pick<Chat, "memory" | "pinnedMemory" | "memoryCategories" | "memoryDates"> },
    { rejectWithValue }
  ) => {
    try {
      const chat = await dbService.getChatById(chatId);
      chat.memoryScope = memoryScope === "chat" ? "chat" : undefined;
      const isEmpty = !(chat.memory?.length || chat.pinnedMemory?.length);
      if (memoryScope === "chat" && isEmpty && seed) {
        chat.memory = seed.memory ? [...seed.memory] : undefined;
        chat.pinnedMemory = seed.pinnedMemory ? [...seed.pinnedMemory] : undefined;
        chat.memoryCategories = seed.memoryCategories ? { ...seed.memoryCategories } : undefined;
        chat.memoryDates = seed.memoryDates ? { ...seed.memoryDates } : undefined;
      }
      await dbService.updateChat(chat);
      return { chatId, memoryScope: chat.memoryScope, memory: chat.memory, pinnedMemory: chat.pinnedMemory, memoryCategories: chat.memoryCategories, memoryDates: chat.memoryDates };
    } catch (error) {
      return handleDbError(error, rejectWithValue);
    }
  })
);

// Updates just a room's own group-scoped scenario (Scene panel) - see
// Chat.scenario. Meaningless for a 1:1 chat, which uses the character's own
// Character.scenario instead and never touches this field.
export const updateChatScenario = createAsyncThunk(
  "chat/updateChatScenario",
  lockedByChat(async ({ chatId, scenario }: { chatId: number; scenario: Chat["scenario"] }, { rejectWithValue }) => {
    try {
      const chat = await dbService.getChatById(chatId);
      chat.scenario = scenario;
      await dbService.updateChat(chat);
      return { chatId, scenario };
    } catch (error) {
      return handleDbError(error, rejectWithValue);
    }
  })
);

// Removes a member from a room outright (distinct from muting, which just
// sidelines them from the round-robin while keeping their history and
// membership intact). Leaves past content/tree untouched - only future
// turns stop including them.
export const removeChatParticipant = createAsyncThunk(
  "chat/removeChatParticipant",
  lockedByChat(async ({ chatId, characterId }: { chatId: number; characterId: number }, { rejectWithValue }) => {
    try {
      const chat = await dbService.getChatById(chatId);
      chat.characterIds = (chat.characterIds || []).filter((id) => id !== characterId);
      chat.mutedParticipantIds = (chat.mutedParticipantIds || []).filter((id) => id !== characterId);
      // A group event (#124): "You removed Kai".
      const character = await dbService.getCharacterById(characterId).catch(() => undefined);
      pushRoomEvent(chat, `You removed ${character?.name || "someone"}`);
      await dbService.updateChat(chat);
      return { chatId, characterIds: chat.characterIds, mutedParticipantIds: chat.mutedParticipantIds, content: chat.content, tree: chat.tree, activeLeafId: chat.activeLeafId };
    } catch (error) {
      return handleDbError(error, rejectWithValue);
    }
  })
);

// Overrides which user persona this chat uses, independent of the global
// active persona (Settings > Personas). `personaId: undefined` clears the
// override so the chat falls back to whichever persona is globally active.
export const updateChatPersona = createAsyncThunk(
  "chat/updateChatPersona",
  lockedByChat(async ({ chatId, personaId }: { chatId: number; personaId?: string }, { rejectWithValue }) => {
    try {
      const chat = await dbService.getChatById(chatId);
      chat.personaId = personaId;
      await dbService.updateChat(chat);
      return { chatId, personaId };
    } catch (error) {
      return handleDbError(error, rejectWithValue);
    }
  })
);

// Adds to (never replaces) a chat's running usage totals - called after every
// real provider call (a normal reply, or a compression/summarization call),
// so the total reflects everything ever spent on this chat even after older
// messages get folded away by compression.
export const incrementChatUsage = createAsyncThunk(
  "chat/incrementChatUsage",
  lockedByChat(async ({ chatId, tokens, cost }: { chatId: number; tokens: number; cost: number }, { rejectWithValue }) => {
    try {
      if (!tokens && !cost) return null;
      const chat = await dbService.getChatById(chatId);
      const totalTokensUsed = (chat.totalTokensUsed || 0) + tokens;
      const totalCostEstimate = (chat.totalCostEstimate || 0) + cost;
      chat.totalTokensUsed = totalTokensUsed;
      chat.totalCostEstimate = totalCostEstimate;
      await dbService.updateChat(chat);
      return { chatId, totalTokensUsed, totalCostEstimate };
    } catch (error) {
      return handleDbError(error, rejectWithValue);
    }
  })
);

export const importChat = createAsyncThunk("chat/import", async (chatData: any, { rejectWithValue }) => {
  try {
    const isArray = Array.isArray(chatData);
    const content = isArray ? chatData : (chatData.content || chatData.messages);
    const title = !isArray && chatData.title ? chatData.title : "Imported Chat";
    // Accepts a pre-migration export (`characterId` scalar) alongside the
    // current `characterIds` array shape, so an old exported chat JSON file
    // sitting on someone's disk still imports correctly.
    const characterIds = !isArray && Array.isArray(chatData.characterIds)
      ? chatData.characterIds
      : (!isArray && chatData.characterId ? [chatData.characterId] : []);
    const timestamp = !isArray && chatData.timestamp ? chatData.timestamp : Date.now();

    if (!content || !Array.isArray(content)) {
      throw new Error("Invalid chat data format.");
    }

    const authorNote = !isArray && chatData.authorNote ? chatData.authorNote : undefined;
    const worldTags = !isArray && Array.isArray(chatData.worldTags) ? chatData.worldTags : undefined;

    const newChat = {
      title,
      content,
      characterIds,
      timestamp,
      authorNote,
      worldTags,
    };

    const id = await dbService.addChat(newChat);
    return { ...newChat, id };
  } catch (error) {
    return handleDbError(error, rejectWithValue);
  }
});

interface ChatState {
  chats: Chat[];
  loading: boolean;
  error: string | null;
  // Ephemeral, not persisted: chatId -> the timestamp its next autonomous
  // follow-up is due to fire. Only ever set for the chat currently open in
  // this tab (see ChatPage's scheduling effect), but keyed by chatId in
  // Redux rather than component state so the Sidebar can render a "Typing..."
  // badge on that chat's row without needing its own timer.
  pendingFollowups: Record<number, number>;
  // When each chat was last changed here (2026-10-27): a refresh that read
  // the database before then would put back an older copy - the reply you
  // just got, gone from the screen while the typing dots stayed.
  changedAt: Record<number, number>;
}

const initialState: ChatState = {
  chats: [],
  loading: false,
  error: null,
  pendingFollowups: {},
  changedAt: {},
};

// The value a draft started from: what memoized components last rendered.
const baseOf = <T,>(value: T): T => (isDraft(value) ? (original(value) as T) : value);

// Puts a chat's new messages and tree in place, keeping every unchanged
// message and tree node as the same object, so memoized message rows only
// re-render for what actually changed.
const setChatTree = (chat: Chat, content: Message[], tree: ConversationTree | undefined) => {
  const base = baseOf(chat);
  chat.content = reconcileMessages(base.content, content);
  chat.tree = reconcileTree(base.tree, tree);
};

const chatSlice = createSlice({
  name: "chat",
  initialState,
  reducers: {
    setPendingFollowupAt: (state, action: { payload: { chatId: number; dueAt: number | null } }) => {
      const { chatId, dueAt } = action.payload;
      if (dueAt === null) {
        delete state.pendingFollowups[chatId];
      } else {
        state.pendingFollowups[chatId] = dueAt;
      }
    },
  },
  extraReducers: (builder) => {
    builder
      .addCase(fetchChats.pending, (state) => {
        state.loading = true;
        state.error = null;
      })
      .addCase(fetchChats.fulfilled, (state, action) => {
        state.loading = false;
        const readAt = (action.meta as { readAt?: number }).readAt ?? 0;
        state.chats = action.payload.map((chat) => {
          const local = state.chats.find((c) => c.id === chat.id);
          // The same millisecond counts as after: a save often marks the
          // chat in the very millisecond its own refresh starts reading.
          if (local && chat.id != null && (state.changedAt[chat.id] || 0) >= readAt) return local;
          // A re-read hands back all-new objects; an unchanged chat or
          // message keeps the one already on screen.
          return reconcileChat(local && baseOf(local), chat);
        });
      })
      .addCase(fetchChats.rejected, (state, action) => {
        state.loading = false;
        state.error = action.payload as string;
      })
      // The chat as just saved, message included (2026-10-28: a god-mode
      // change, which no reply follows, could stay off screen).
      .addCase(addMessage.fulfilled, (state, action) => {
        const saved = (action.meta as { saved?: Chat }).saved;
        const i = saved ? state.chats.findIndex((c) => c.id === saved.id) : -1;
        if (saved && i >= 0) state.chats[i] = reconcileChat(baseOf(state.chats[i]), saved);
        else if (saved) state.chats.push(saved);
      })
      // A re-read of one chat, unless it changed on screen since the read.
      .addCase(fetchChatById.fulfilled, (state, action) => {
        const chat = action.payload;
        if (!chat || chat.id == null) return;
        const i = state.chats.findIndex((c) => c.id === chat.id);
        if (i < 0) { state.chats.push(chat); return; }
        if ((state.changedAt[chat.id] || 0) >= action.meta.readAt) return;
        state.chats[i] = reconcileChat(baseOf(state.chats[i]), chat);
      })
      .addCase(fetchChatById.rejected, (state, action) => {
        state.error = action.payload as string;
      })
      .addCase(addChat.fulfilled, (state, action) => {
        state.chats.push(action.payload as Chat);
      })
      .addCase(forkChat.fulfilled, (state, action) => {
        state.chats.push(action.payload);
      })
      .addCase(addPreparedChat.fulfilled, (state, action) => {
        state.chats.push(action.payload);
      })
      .addCase(addChat.rejected, (state, action) => {
        state.error = action.payload as string;
      })
      .addCase(deleteChat.fulfilled, (state, action) => {
        state.chats = state.chats.filter((chat) => chat.id !== action.payload);
      })
      .addCase(deleteChat.rejected, (state, action) => {
        state.error = action.payload as string;
      })
      .addCase(updateMessages.fulfilled, (state, action) => {
        const chat = state.chats.find((c) => c.id === action.payload.chatId);
        if (chat) {
          setChatTree(chat, action.payload.newMessages, undefined);
          chat.activeLeafId = undefined;
        }
      })
      .addCase(changeSavedTree.fulfilled, (state, action) => {
        const chat = state.chats.find((c) => c.id === action.payload.chatId);
        if (chat) {
          setChatTree(chat, action.payload.content, action.payload.tree);
          chat.activeLeafId = action.payload.activeLeafId;
        }
      })
      .addCase(updateChatTree.fulfilled, (state, action) => {
        const chat = state.chats.find((c) => c.id === action.payload.chatId);
        if (chat) {
          setChatTree(chat, action.payload.content, action.payload.tree);
          chat.activeLeafId = action.payload.activeLeafId;
        }
      })
      .addCase(updateChatOptions.fulfilled, (state, action) => {
        const chat = state.chats.find((c) => c.id === action.payload.chatId);
        if (chat) Object.assign(chat, action.payload.patch);
      })
      .addCase(updateChatMessage.fulfilled, (state, action) => {
        const chat = state.chats.find((c) => c.id === action.payload.chatId);
        if (chat) {
          setChatTree(chat, action.payload.content, action.payload.tree);
        }
      })
      .addCase(removeCompressionSummary.fulfilled, (state, action) => {
        const chat = state.chats.find((c) => c.id === action.payload.chatId);
        if (chat) {
          setChatTree(chat, action.payload.content, action.payload.tree);
          chat.activeLeafId = action.payload.activeLeafId;
        }
      })
      .addCase(insertCompressionSummary.fulfilled, (state, action) => {
        if ("skipped" in action.payload) return;
        const chat = state.chats.find((c) => c.id === action.payload.chatId);
        if (chat) {
          setChatTree(chat, action.payload.content, action.payload.tree);
          chat.activeLeafId = action.payload.activeLeafId;
        }
      })
      .addCase(updateChatTree.rejected, (state, action) => {
        state.error = action.payload as string;
      })
      .addCase(updateChatAutoReply.fulfilled, (state, action) => {
        const chat = state.chats.find((c) => c.id === action.payload.chatId);
        if (chat) {
          chat.autoReply = action.payload.autoReply;
        }
      })
      .addCase(updateChatAutoReply.rejected, (state, action) => {
        state.error = action.payload as string;
      })
      .addCase(updateChatPinned.fulfilled, (state, action) => {
        const chat = state.chats.find((c) => c.id === action.payload.chatId);
        if (chat) {
          chat.pinned = action.payload.pinned;
        }
      })
      .addCase(updateChatPinned.rejected, (state, action) => {
        state.error = action.payload as string;
      })
      .addCase(updateChatAuthorNote.fulfilled, (state, action) => {
        const chat = state.chats.find((c) => c.id === action.payload.chatId);
        if (chat) {
          chat.authorNote = action.payload.authorNote;
        }
      })
      .addCase(updateChatAuthorNote.rejected, (state, action) => {
        state.error = action.payload as string;
      })
      .addCase(updateChatWorldTags.fulfilled, (state, action) => {
        const chat = state.chats.find((c) => c.id === action.payload.chatId);
        if (chat) {
          chat.worldTags = action.payload.worldTags;
        }
      })
      .addCase(updateChatWorldTags.rejected, (state, action) => {
        state.error = action.payload as string;
      })
      .addCase(updateChatMutedParticipants.fulfilled, (state, action) => {
        const chat = state.chats.find((c) => c.id === action.payload.chatId);
        if (chat) {
          chat.mutedParticipantIds = action.payload.mutedParticipantIds;
        }
      })
      .addCase(updateChatMutedParticipants.rejected, (state, action) => {
        state.error = action.payload as string;
      })
      .addCase(addChatNotice.fulfilled, (state, action) => {
        const chat = state.chats.find((c) => c.id === action.payload.chatId);
        if (chat) {
          setChatTree(chat, action.payload.content, action.payload.tree);
          chat.activeLeafId = action.payload.activeLeafId;
        }
      })
      .addCase(setBlocked.fulfilled, (state, action) => {
        const chat = state.chats.find((c) => c.id === action.payload.chatId);
        if (chat) {
          setChatTree(chat, action.payload.content, action.payload.tree);
          chat.activeLeafId = action.payload.activeLeafId;
          chat.blocked = action.payload.blocked;
        }
      })
      .addCase(setDisappearing.fulfilled, (state, action) => {
        const chat = state.chats.find((c) => c.id === action.payload.chatId);
        if (chat) {
          setChatTree(chat, action.payload.content, action.payload.tree);
          chat.activeLeafId = action.payload.activeLeafId;
          chat.disappearing = action.payload.disappearing;
        }
      })
      .addCase(renameGroupChat.fulfilled, (state, action) => {
        const chat = state.chats.find((c) => c.id === action.payload.chatId);
        if (chat) {
          chat.title = action.payload.title;
          setChatTree(chat, action.payload.content, action.payload.tree);
          chat.activeLeafId = action.payload.activeLeafId;
        }
      })
      .addCase(addChatParticipant.fulfilled, (state, action) => {
        const chat = state.chats.find((c) => c.id === action.payload.chatId);
        if (chat) {
          chat.characterIds = action.payload.characterIds;
          setChatTree(chat, action.payload.content, action.payload.tree);
          chat.activeLeafId = action.payload.activeLeafId;
        }
      })
      .addCase(addChatParticipant.rejected, (state, action) => {
        state.error = action.payload as string;
      })
      .addCase(branchChatWithParticipant.fulfilled, (state, action) => {
        state.chats.push(action.payload as Chat);
      })
      .addCase(branchChatWithParticipant.rejected, (state, action) => {
        state.error = action.payload as string;
      })
      .addCase(updateChatMemory.fulfilled, (state, action) => {
        const chat = state.chats.find((c) => c.id === action.payload.chatId);
        if (chat) {
          chat.memory = action.payload.memory;
          chat.pinnedMemory = action.payload.pinnedMemory;
          chat.memoryCategories = action.payload.memoryCategories;
          chat.memoryDates = action.payload.memoryDates;
          chat.memoryStanding = action.payload.memoryStanding;
          chat.factChanges = action.payload.factChanges;
        }
      })
      .addCase(updateChatMemoryScope.fulfilled, (state, action) => {
        const chat = state.chats.find((c) => c.id === action.payload.chatId);
        if (chat) {
          chat.memoryScope = action.payload.memoryScope;
          chat.memory = action.payload.memory;
          chat.pinnedMemory = action.payload.pinnedMemory;
          chat.memoryCategories = action.payload.memoryCategories;
          chat.memoryDates = action.payload.memoryDates;
        }
      })
      .addCase(updateChatBoundaries.fulfilled, (state, action) => {
        const chat = state.chats.find((c) => c.id === action.payload.chatId);
        if (chat) {
          chat.hardLimits = action.payload.hardLimits;
          chat.intensity = action.payload.intensity;
        }
      })
      .addCase(updateChatGreeting.fulfilled, (state, action) => {
        const chat = state.chats.find((c) => c.id === action.payload.chatId);
        if (chat) chat.greetingIndex = action.payload.greetingIndex;
      })
      .addCase(updateChatMemory.rejected, (state, action) => {
        state.error = action.payload as string;
      })
      .addCase(updateChatScenario.fulfilled, (state, action) => {
        const chat = state.chats.find((c) => c.id === action.payload.chatId);
        if (chat) {
          chat.scenario = action.payload.scenario;
        }
      })
      .addCase(updateChatScenario.rejected, (state, action) => {
        state.error = action.payload as string;
      })
      .addCase(removeChatParticipant.fulfilled, (state, action) => {
        const chat = state.chats.find((c) => c.id === action.payload.chatId);
        if (chat) {
          chat.characterIds = action.payload.characterIds;
          chat.mutedParticipantIds = action.payload.mutedParticipantIds;
          setChatTree(chat, action.payload.content, action.payload.tree);
          chat.activeLeafId = action.payload.activeLeafId;
        }
      })
      .addCase(removeChatParticipant.rejected, (state, action) => {
        state.error = action.payload as string;
      })
      .addCase(updateChatPersona.fulfilled, (state, action) => {
        const chat = state.chats.find((c) => c.id === action.payload.chatId);
        if (chat) {
          chat.personaId = action.payload.personaId;
        }
      })
      .addCase(updateChatPersona.rejected, (state, action) => {
        state.error = action.payload as string;
      })
      .addCase(incrementChatUsage.fulfilled, (state, action) => {
        if (!action.payload) return;
        const chat = state.chats.find((c) => c.id === action.payload!.chatId);
        if (chat) {
          chat.totalTokensUsed = action.payload!.totalTokensUsed;
          chat.totalCostEstimate = action.payload!.totalCostEstimate;
        }
      })
      .addCase(incrementChatUsage.rejected, (state, action) => {
        state.error = action.payload as string;
      })
      .addCase(updateMessages.rejected, (state, action) => {
        state.error = action.payload as string;
      })
      .addCase(importChat.fulfilled, (state, action) => {
        state.chats.push(action.payload as Chat);
      })
      .addCase(importChat.rejected, (state, action) => {
        state.error = action.payload as string;
      })
      // Every change to one chat, for the refresh above.
      .addMatcher(
        (action): action is { type: string; meta: { arg: unknown }; payload: unknown } => action.type.startsWith("chat/") && action.type.endsWith("/fulfilled") && !action.type.startsWith("chat/fetch"),
        (state, action) => {
          const arg = action.meta?.arg;
          const id = typeof arg === "number" ? arg : (arg as { chatId?: unknown } | undefined)?.chatId;
          if (typeof id === "number") state.changedAt[id] = Date.now();
        }
      );
  },
});

export const { setPendingFollowupAt } = chatSlice.actions;
export default chatSlice.reducer;
