import { splitIntoTexts } from "src/features/ai/utils/textingMode";
import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { useNavigate, useParams } from "react-router-dom";
import { FaAlignLeft, FaTrash, FaGlobe, FaPaperPlane, FaCheckCircle, FaUndo, FaRedo, FaImage, FaSyncAlt, FaTimes, FaPalette, FaBookOpen, FaComments, FaFont, FaShieldAlt, FaCompressArrowsAlt, FaDiceD20, FaListUl, FaBrain, FaBookmark, FaMap, FaFileDownload } from "react-icons/fa";
import { useAppDispatch, useAppSelector } from "../store/hooks";
import { deleteAdventure, addAdventureMessage, updateAdventureStatus, incrementAdventureUsage, updateAdventureMessage, updateAdventureRules, removeAdventureCompressionSummary, updateAdventureMemory, insertAdventureCompressionSummary, updateAdventureStoryScript, updateAdventureRating } from "../features/adventureSlice";
import { BEAT_CHECK_MESSAGES, beatStamp, beatStarts, buildBeatBridgePrompt, buildBeatCheckPrompt, buildNextBeatPrompt, buildStoryReminder, extractBeatTag, isFinished, holdScene, moveBeat, parseBeatCheckReply } from "../features/chat/storyScript";
import StoryScriptDialog from "src/components/organisms/StoryScriptDialog";
import { bookFileName, buildBookHtml, buildBookMarkdown } from "../features/chat/storyExport";
import { WorldMapView } from "src/components/molecules/WorldMapView";
import { latestPinIn } from "../features/world/worldMap";
import { clearStreamingReply, generateAIResponse, generateAdventureSceneImage, autoCompressAdventure, extractCharacterMemory, summarizeChapter, generateAssistText } from "../features/aiSlice";
import { applyMemoryChanges } from "../features/ai/utils/memoryExtraction";
import { adventureFactsFor, rememberFacts } from "../features/memory/sharedMoments";
import { patchCharacter } from "../features/characterSlice";
import { worldOf } from "../features/world/currentWorld";
import { logToTimeline } from "../features/world/timeline";
import { buildChatHistory, buildPostHistoryNote, contentNoteFor } from "../features/ai/utils/promptComposition";
import { trimToLatestSummary, countProtectedPrefix, latestSummaryIndex, buildSummaryMessages, formatTranscript } from "../features/ai/utils/transcript";
import { TagInput } from "src/components/molecules/form-controls/TagInput";
import { INTENSITY_OPTIONS, StoryContentFields } from "src/components/molecules/StoryContentFields";
import { SegmentedControl } from "src/components/molecules/SegmentedControl";
import { detectMinorIndicators, storyTextFields } from "../features/character/contentRating";
import { adventureContentRating, buildAdventureSystemInstruction, parseAdventureChoices, extractAdventureEmotions, streamingNarrationForDisplay, ADVENTURE_OPENING_PROMPT } from "../features/ai/utils/adventurePrompt";
import { resolveEmotionPortrait } from "../features/ai/utils/emotionUtils";
import { setEmotionPanelEnabled } from "../features/settingsSlice";
import EmotionSpritePanel from "src/components/molecules/EmotionSpritePanel";
import EmotionPopup, { EmotionPopupTrigger } from "src/components/molecules/EmotionPopup";
import { useModal } from "../contexts/ModalContext";
import { Adventure, Intensity, Message, StoryScript } from "../types";
import { YOU, AI, ART_STYLES, DEFAULT_ART_STYLE, MEMORY_EXTRACTION_INTERVAL } from "../utils/constants";
import { cn } from "../utils/cn";
import { Button } from "src/components/atoms/button";
import { Badge } from "src/components/atoms/badge";
import { Textarea } from "src/components/atoms/textarea";
import Header, { HeaderAction } from "src/components/organisms/Header";
import { CharacterAvatar } from "src/components/molecules/CharacterAvatar";
import MarkdownRenderer from "src/components/molecules/MarkdownRenderer";
import { DisplayImage } from "src/components/molecules/DisplayImage";
import { Dialog, DialogContent, DialogTitle, DialogClose } from "src/components/molecules/dialog";
import { NovelMessageItem } from "src/components/molecules/NovelMessageItem";
import { NovelChoicesView } from "src/components/molecules/NovelChoicesView";
import { StoryProgress } from "src/components/molecules/StoryProgress";
import FinishBeatDialog, { FinishBeatChoices } from "src/components/organisms/FinishBeatDialog";
import { lengthOfLimit, nextLength, STORY_LENGTHS } from "src/features/chat/storyLength";
import { NARRATIVE_CONTEXT_MESSAGES } from "src/features/ai/utils/narrativeTools";
import ToggleSwitch from "src/components/atoms/ToggleSwitch";
import { AdventureStatsPanel, CheckChip, GameChanges, SkillCheckBadge, statsSummary } from "src/components/molecules/AdventureStatsPanel";
import { applyStatChanges, currentGameState, extractStatsBlock, startingGameState } from "../features/adventure/gameState";
import { buildTypedCheckNote, extractCheckTag, parseChoiceCheck, resolveCheck, rollCheck, rollD20, withCheckNote } from "../features/adventure/skillChecks";
import SaveToLibraryButton from "src/components/molecules/SaveToLibraryButton";
import { generatedMessageFor, imageSettingsOf } from "src/features/embed/imageSettings";
import { hostBridge } from "src/features/embed/hostBridge";

const AdventurePage = () => {
  const dispatch = useAppDispatch();
  const navigate = useNavigate();
  const { showConfirm } = useModal();
  const { adventureId } = useParams();
  const adventures = useAppSelector((state) => state.adventure.adventures);
  const worlds = useAppSelector((state) => state.world.worlds);
  const characters = useAppSelector((state) => state.character.characters);
  const personas = useAppSelector((state) => state.settings.personas);
  const globalActivePersonaId = useAppSelector((state) => state.settings.activePersonaId);

  const adventure = adventures.find((a) => a.id === Number(adventureId));
  const world = worlds.find((w) => w.id === adventure?.worldId);
  const cast = useMemo(() => characters.filter((c) => adventure?.characterIds.includes(c.id)), [characters, adventure?.characterIds]);
  // Cast members who live in the world the story is set in: it happened to
  // them, so they remember it and the world hears of it. A freeform story
  // with no world is a what-if and stays in the story.
  const castAtHome = useMemo(() => {
    const home = adventure ? worldOf(adventure, worlds) : null;
    return home === null ? [] : cast.filter((c) => worldOf(c, worlds) === home);
  }, [cast, worlds, adventure]);
  // Which persona this adventure actually speaks as: its own override if set,
  // otherwise whichever persona is globally active - same rule ChatPage uses.
  const persona = personas.find((p) => p.id === (adventure?.personaId || globalActivePersonaId)) || personas[0];
  // Story play: the player goes by the story character they took, and the
  // story lives in its own section (Stories), where Back goes.
  const playerName = (adventure?.storyPlay ? adventure.storyScript?.cast?.find((c) => c.playedBy === "user")?.name : undefined) || persona?.name?.trim() || undefined;
  const backTo = adventure?.storyPlay ? "/stories" : "/adventures";

  // Texting mode (#141), the app's setting: the chat view splits the
  // narrator's turns into texts, like a chat's replies.
  const textingMode = useAppSelector((state) => state.settings.textingMode);
  const discreetMode = useAppSelector((state) => state.settings.privacy.discreetMode);
  // View mode: novel (storybook) vs chat (bubbles)
  const [viewMode, setViewMode] = useState<"chat" | "novel">(() => {
    try {
      return (localStorage.getItem("whatsgemini_adventure_view_mode") as "chat" | "novel") || "novel";
    } catch {
      return "novel";
    }
  });

  // Reader typography preferences
  const [fontFamily, setFontFamily] = useState<"serif" | "sans">(() => {
    try {
      return (localStorage.getItem("whatsgemini_adventure_font_family") as "serif" | "sans") || "serif";
    } catch {
      return "serif";
    }
  });

  const [fontSize, setFontSize] = useState<"sm" | "base" | "lg" | "xl">(() => {
    try {
      return (localStorage.getItem("whatsgemini_adventure_font_size") as "sm" | "base" | "lg" | "xl") || "base";
    } catch {
      return "base";
    }
  });

  const handleToggleViewMode = useCallback(() => {
    setViewMode((prev) => {
      const next = prev === "novel" ? "chat" : "novel";
      try {
        localStorage.setItem("whatsgemini_adventure_view_mode", next);
      } catch (e) {
        console.error(e);
      }
      return next;
    });
  }, []);

  const handleToggleFontFamily = useCallback(() => {
    setFontFamily((prev) => {
      const next = prev === "serif" ? "sans" : "serif";
      try {
        localStorage.setItem("whatsgemini_adventure_font_family", next);
      } catch (e) {
        console.error(e);
      }
      return next;
    });
  }, []);

  const handleCycleFontSize = useCallback(() => {
    setFontSize((prev) => {
      const sizes: ("sm" | "base" | "lg" | "xl")[] = ["sm", "base", "lg", "xl"];
      const nextIndex = (sizes.indexOf(prev) + 1) % sizes.length;
      const next = sizes[nextIndex];
      try {
        localStorage.setItem("whatsgemini_adventure_font_size", next);
      } catch (e) {
        console.error(e);
      }
      return next;
    });
  }, []);

  const [inputText, setInputText] = useState("");
  const [generating, setGenerating] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const openingTriggeredRef = useRef(false);
  const endRef = useRef<HTMLDivElement>(null);
  // Message ids currently being illustrated, and per-message failures - kept
  // per message so illustrating one turn never blocks playing the next.
  const [illustratingIds, setIllustratingIds] = useState<string[]>([]);
  const [illustrationErrors, setIllustrationErrors] = useState<Record<string, string>>({});
  const [fullscreenImage, setFullscreenImage] = useState<string | null>(null);
  const fullscreenMsg = hostBridge.active ? generatedMessageFor(adventure?.content, fullscreenImage, YOU) : undefined;
  // Composer toggle: illustrate the narrator's reply to the next action,
  // focused on what the player asked to see.
  const [imageRequested, setImageRequested] = useState(false);
  const [boundariesOpen, setBoundariesOpen] = useState(false);
  const [statsOpen, setStatsOpen] = useState(false);
  const [memoryOpen, setMemoryOpen] = useState(false);
  const [storyOpen, setStoryOpen] = useState(false);
  const [mapOpen, setMapOpen] = useState(false);
  const [endingChapter, setEndingChapter] = useState(false);
  const [finishBeatOpen, setFinishBeatOpen] = useState(false);
  // The story script as it is now, for a beat check that finishes after the
  // script was moved or edited.
  const latestScript = useRef(adventure?.storyScript);
  latestScript.current = adventure?.storyScript;
  const roleplayStyle = useAppSelector((state) => state.settings.roleplayStyle);
  // Streams the narrator's reply in, tagged so only this adventure shows it.
  const streamKey = adventure ? `adventure-${adventure.id}` : undefined;
  const streamingReply = useAppSelector((state) => state.ai.streamingReply);
  const streamingText = streamingReply && streamingReply.key === streamKey ? streamingNarrationForDisplay(streamingReply.text) : "";

  const illustrateMessage = useCallback(
    async (msg: Message, { regenerate = false, requestedFocus, includeFullCast = false }: { regenerate?: boolean; requestedFocus?: string; includeFullCast?: boolean } = {}) => {
      if (!adventure || !msg.id || !msg.txt) return;
      const messageId = msg.id;
      const artStyle = adventure.rules?.artStyle || DEFAULT_ART_STYLE;
      setIllustratingIds((ids) => [...ids, messageId]);
      setIllustrationErrors((errs) => {
        const next = { ...errs };
        delete next[messageId];
        return next;
      });
      try {
        const result = await dispatch(
          generateAdventureSceneImage({
            narration: msg.txt!,
            world,
            cast,
            persona,
            artStyle,
            castEmotions: msg.castEmotions,
            requestedFocus,
            includeFullCast,
            // An 18+ story (#259): its pictures follow "Off for 18+", and its
            // own people keep their looks.
            adults: adventureContentRating(cast, adventure) === "nsfw" || undefined,
            storyCast: adventure.storyScript?.cast,
            // The saved prompt has its style and casting written into it, so
            // it's only reusable if neither has changed since.
            existingImagePrompt:
              regenerate && (msg.imageArtStyle || DEFAULT_ART_STYLE) === artStyle && !!msg.imageFullCast === includeFullCast ? msg.imagePrompt : undefined,
          })
        ).unwrap();
        await dispatch(updateAdventureMessage({ adventureId: adventure.id, messageId, patch: { images: result.images, imagePrompt: result.imagePrompt, imageArtStyle: artStyle, imageFullCast: includeFullCast } }));
        if (result.tokens || result.cost) {
          dispatch(incrementAdventureUsage({ adventureId: adventure.id, tokens: result.tokens, cost: result.cost }));
        }
      } catch (err: any) {
        setIllustrationErrors((errs) => ({ ...errs, [messageId]: typeof err === "string" ? err : "Failed to illustrate the scene." }));
      } finally {
        setIllustratingIds((ids) => ids.filter((id) => id !== messageId));
      }
    },
    [adventure, world, cast, persona, dispatch]
  );

  // Long-term story memory: every MEMORY_EXTRACTION_INTERVAL messages the
  // helper model pulls durable facts out of the recent turns, the way a
  // chat's memory works. Counted from the last extraction this session, like
  // ChatPage's maybeExtractMemory. Best-effort: a failure never interrupts play.
  const memoryBaselineRef = useRef<number | null>(null);
  const maybeExtractMemory = useCallback(
    async (content: Message[]) => {
      if (!adventure || adventure.rules?.memoryOff) return;
      const count = content.length;
      let baseline = memoryBaselineRef.current ?? Math.floor((count - 1) / MEMORY_EXTRACTION_INTERVAL) * MEMORY_EXTRACTION_INTERVAL;
      if (count < baseline) baseline = count;
      memoryBaselineRef.current = baseline;
      if (count - baseline < MEMORY_EXTRACTION_INTERVAL) return;
      memoryBaselineRef.current = count;
      try {
        const existing = adventure.memory || [];
        const recent = trimToLatestSummary(content).slice(-Math.min(count - baseline, MEMORY_EXTRACTION_INTERVAL * 2));
        const changes = await dispatch(extractCharacterMemory({
          recentMessages: recent,
          memory: existing,
          pinnedMemory: [],
          names: { userName: playerName, charName: "Narrator" },
        })).unwrap();
        // Where the story stands (#142) comes with every update.
        if (changes.added.length + changes.updated.length + changes.forgotten.length + changes.reinforced.length > 0 || changes.standing) {
          await dispatch(updateAdventureMemory({ adventureId: adventure.id, memory: applyMemoryChanges(existing, changes, []), memoryStanding: changes.standing ? { text: changes.standing, at: Date.now() } : undefined }));
        }
        // The cast remember their part (sharedMoments.ts), when the story
        // is set in the world they live in; a story elsewhere is a what-if.
        const now = Date.now();
        for (const c of changes.added.length ? castAtHome : []) {
          const facts = adventureFactsFor(adventure.title, changes.added, c.name);
          if (facts.length) await dispatch(patchCharacter(c.id, (fresh) => rememberFacts(fresh, facts, Object.fromEntries(facts.map((f) => [f, "story" as const])), now)));
        }
      } catch (err) {
        console.warn("Adventure memory extraction failed (non-fatal):", err);
      }
    },
    [adventure, dispatch, castAtHome, playerName]
  );

  // The narrator often forgets [Beat done], so a turn without it gets the
  // helper's check, as in chats: that's what moves the story on by itself.
  const checkBeatReached = useCallback(
    async (content: Message[], script: StoryScript) => {
      // A held moment (#257) isn't checked: the story stays put until "Move on".
      if (!adventure || script.beats.length === 0 || isFinished(script) || script.holding) return;
      try {
        const recent = trimToLatestSummary(content).filter((m) => !m.isSystem).slice(-BEAT_CHECK_MESSAGES);
        const reply = await dispatch(generateAssistText({ instruction: buildBeatCheckPrompt(script, formatTranscript(recent, { userName: playerName, charName: "Narrator" })), background: true, purpose: "beat-check" })).unwrap();
        if (!parseBeatCheckReply(reply)) return;
        const latest = latestScript.current;
        if (!latest || latest.currentBeat !== script.currentBeat || latest.beats[script.currentBeat]?.id !== script.beats[script.currentBeat].id) return;
        await dispatch(updateAdventureStoryScript({ adventureId: adventure.id, storyScript: moveBeat(latest, 1) }));
      } catch (err) {
        console.warn("Story beat check failed (non-fatal):", err);
      }
    },
    [adventure, dispatch, playerName]
  );

  const current = adventure;
  const generateNarratorReply = useCallback(
    async (prompt: string, contextMessages: Message[], imageRequestFocus?: string, fresh?: Adventure): Promise<{ check?: { skill?: string; dc: number } }> => {
      // `fresh`: the adventure as it is right now, when this render's copy is
      // already behind (the next beat opening itself (#239) runs right after
      // the script moved on, before the page has re-rendered).
      const adventure = fresh || current;
      if (!adventure) return {};
      // Turns an earlier compression already summarized stay in the story but
      // aren't sent: the narrator sees the newest summary onward.
      const sentMessages = trimToLatestSummary(contextMessages);
      // A rolled check (#26) is part of the player's turn as the narrator
      // reads it; this turn's own action goes in exactly as the prompt has
      // it (with its roll or dice note), so it isn't sent twice.
      const lastIndex = sentMessages.length - 1;
      const history = buildChatHistory(sentMessages.map((m, i) =>
        i === lastIndex && m.role === YOU ? { ...m, txt: prompt } : m.skillCheck ? { ...m, txt: withCheckNote(m.txt || "", m.skillCheck) } : m
      ));
      const systemInstruction = buildAdventureSystemInstruction(adventure, world, cast, persona, sentMessages, { roleplayStyle });
      // Hard limits go after the history, where models weigh them most -
      // same as a chat's boundaries.
      // So does where the story script is (#57), which otherwise drifts.
      // And the intensity and what to tone down (#254, #256).
      const adult = adventureContentRating(cast, adventure) === "nsfw";
      const postHistoryNote = buildPostHistoryNote(undefined, undefined, persona, {
        hardLimits: adventure.rules?.hardLimits,
        toneDown: adventure.rules?.toneDown,
        intensity: adventure.rules?.intensity,
        nsfwActive: adult,
        storyNote: buildStoryReminder(adventure.storyScript, { adult }),
      });
      const result = await dispatch(generateAIResponse({ prompt, history, systemInstruction, postHistoryNote, streamKey, protectedCount: countProtectedPrefix(sentMessages), keepChoices: true })).unwrap();
      // Emotions first: the tag can land on either side of the choices block.
      const { text: withoutEmotions, castEmotions } = extractAdventureEmotions(result.text, cast);
      // A typed action's check, when the narrator decided it needed one.
      const { text: withoutCheck, check } = extractCheckTag(withoutEmotions);
      // Stats (#25): the app applies what the narrator says changed.
      const { text: withoutStats, lines } = extractStatsBlock(withoutCheck);
      const applied = adventure.rules?.trackStats && lines ? applyStatChanges(currentGameState(contextMessages, startingGameState(adventure.rules)), lines) : undefined;
      const changed = applied && applied.changes.length > 0 ? applied : undefined;
      const { text: withBeatTag, choices: rawChoices } = parseAdventureChoices(withoutStats);
      // The story script (#57): the narrator marks a finished beat.
      const { text, beatDone } = extractBeatTag(withBeatTag);
      const choices = rawChoices.map(parseChoiceCheck);
      const content = await dispatch(addAdventureMessage({ adventureId: adventure.id, message: { role: AI, txt: text, choices, castEmotions, gameState: changed?.state, gameChanges: changed?.changes, ...beatStamp(adventure.storyScript) } })).unwrap();
      // The streamed narration was held on screen until now (see generateAIResponse).
      if (streamKey) dispatch(clearStreamingReply(streamKey));
      if (beatDone && adventure.storyScript && !adventure.storyScript.holding) dispatch(updateAdventureStoryScript({ adventureId: adventure.id, storyScript: moveBeat(adventure.storyScript, 1) }));
      else if (adventure.storyScript) void checkBeatReached(content, adventure.storyScript);
      maybeExtractMemory(content);
      if (result.tokenCount || result.costEstimate) {
        dispatch(incrementAdventureUsage({ adventureId: adventure.id, tokens: result.tokenCount, cost: result.costEstimate }));
      }
      // Fired without awaiting so the choices unlock right away; the picture
      // fills in above the narration when it's ready. A turn the player
      // explicitly asked a picture for is illustrated even with auto off, and
      // shows the whole cast; auto-illustrations only draw who the narration names.
      if (adventure.rules?.autoIllustrate || imageRequestFocus) {
        const narratorMessage = content[content.length - 1];
        if (narratorMessage) illustrateMessage(narratorMessage, { requestedFocus: imageRequestFocus, includeFullCast: !!imageRequestFocus });
      }
      return { check };
    },
    [current, world, cast, persona, dispatch, illustrateMessage, roleplayStyle, streamKey, maybeExtractMemory, checkBeatReached]
  );

  const runOpeningTurn = useCallback(async () => {
    if (!adventure) return;
    setError(null);
    setGenerating(true);
    try {
      await generateNarratorReply(ADVENTURE_OPENING_PROMPT, []);
    } catch (err: any) {
      setError(typeof err === "string" ? err : "Failed to begin the adventure. Check your API key in Settings.");
    } finally {
      setGenerating(false);
    }
  }, [adventure, generateNarratorReply]);

  const handleSend = useCallback(
    async (text: string, chosenChoiceId?: string) => {
      if (!text.trim() || !adventure || generating) return;
      // One-shot, like the chat composer's image toggle.
      const isImageRequest = imageRequested;
      setImageRequested(false);
      setError(null);
      setGenerating(true);
      setInputText("");
      // A choice with a skill check (#26) is rolled here, before the narrator writes.
      const last = adventure.content[adventure.content.length - 1];
      const choice = chosenChoiceId && last?.role === AI ? last.choices?.find((c) => c.id === chosenChoiceId) : undefined;
      const skillCheck = adventure.rules?.skillChecks && choice?.check ? rollCheck(choice.check, persona) : undefined;
      // A typed action: the d20 is rolled now and the narrator says whether it counts.
      const typedRoll = adventure.rules?.skillChecks && !chosenChoiceId ? rollD20() : undefined;
      try {
        const added = await dispatch(addAdventureMessage({ adventureId: adventure.id, message: { role: YOU, txt: text, chosenChoiceId, isImageRequest: isImageRequest || undefined, skillCheck } })).unwrap();
        // Same automatic compression chats get, so a long adventure keeps its
        // plot instead of the history cap silently trimming the start.
        const compressed = await dispatch(autoCompressAdventure({
          adventureId: adventure.id,
          messages: added,
          names: { userName: playerName, charName: "Narrator" },
        })).unwrap();
        if (compressed.error) setError(`Couldn't summarize older turns: ${compressed.error}`);
        if (compressed.tokens || compressed.cost) {
          dispatch(incrementAdventureUsage({ adventureId: adventure.id, tokens: compressed.tokens, cost: compressed.cost }));
        }
        const prompt = typedRoll !== undefined ? `${text}\n\n${buildTypedCheckNote(typedRoll, persona)}` : withCheckNote(text, skillCheck);
        const { check } = await generateNarratorReply(prompt, compressed.messages, isImageRequest ? text : undefined);
        const playerTurn = added[added.length - 1];
        if (typedRoll !== undefined && check && playerTurn?.id) {
          await dispatch(updateAdventureMessage({ adventureId: adventure.id, messageId: playerTurn.id, patch: { skillCheck: resolveCheck(typedRoll, check, persona) } }));
        }
      } catch (err: any) {
        setError(typeof err === "string" ? err : "Failed to continue the adventure. Check your API key in Settings.");
      } finally {
        setGenerating(false);
      }
    },
    [adventure, generating, imageRequested, dispatch, generateNarratorReply, persona, playerName]
  );

  // A brand-new adventure has no opening scene yet - trigger it once,
  // automatically, the first time this page sees an empty adventure. The ref
  // (not just the content-length check) stops a failed attempt from retrying
  // in a loop; the empty-state "Begin adventure" button covers manual retry.
  useEffect(() => {
    if (adventure && adventure.content.length === 0 && !openingTriggeredRef.current) {
      openingTriggeredRef.current = true;
      runOpeningTurn();
    }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [adventure?.id, adventure?.content.length]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [adventure?.content.length, generating]);

  // Each cast member's mood as of their most recent narrator turn that
  // reported one - drives the cast bar avatars and the docked portraits.
  const currentEmotions = useMemo(() => {
    const moods: Record<number, string> = {};
    for (const msg of adventure?.content || []) {
      if (msg.role === AI && msg.castEmotions) Object.assign(moods, msg.castEmotions);
    }
    return moods;
  }, [adventure?.content]);

  // Same rule as ChatWindow's docked sprites: only real, generated emotion
  // portraits (chroma-keyed to transparency) - never the opaque main avatar.
  const emotionPanelEnabled = useAppSelector((state) => state.settings.emotionPanelEnabled);
  const emotionPopupEnabled = useAppSelector((state) => state.settings.emotionPopupEnabled);
  const emotionPopupDuration = useAppSelector((state) => state.settings.emotionPopupDuration);
  const dockedSprites = useMemo(
    () =>
      cast.flatMap((c) => {
        const emotion = currentEmotions[c.id];
        const imageSrc = c.emotionPortraits?.enabled && emotion ? c.emotionPortraits.images[emotion] : undefined;
        return imageSrc ? [{ imageSrc, characterName: c.name, emotion, characterId: c.id }] : [];
      }),
    [cast, currentEmotions]
  );

  // Pop a portrait up when a character's mood changes - the first pass only
  // records starting moods so opening an adventure doesn't fire a burst.
  const prevEmotionsRef = useRef<Map<number, string>>(new Map());
  const popupSeqRef = useRef(0);
  const [popupTrigger, setPopupTrigger] = useState<EmotionPopupTrigger | null>(null);
  useEffect(() => {
    for (const sprite of dockedSprites) {
      const prevEmotion = prevEmotionsRef.current.get(sprite.characterId);
      if (emotionPopupEnabled && prevEmotion !== undefined && prevEmotion !== sprite.emotion) {
        popupSeqRef.current += 1;
        setPopupTrigger({ ...sprite, key: popupSeqRef.current });
      }
      prevEmotionsRef.current.set(sprite.characterId, sprite.emotion);
    }
  }, [dockedSprites, emotionPopupEnabled]);

  if (!adventure) {
    return (
      <div className="w-full h-dvh flex flex-col">
        <Header title="Adventure" onBack={() => navigate("/adventures")} />
        <div className="flex-1 flex items-center justify-center text-muted-foreground text-sm">Adventure not found.</div>
      </div>
    );
  }

  const handleDelete = async () => {
    const confirmed = await showConfirm("Delete adventure", `Delete "${adventure.title}"? This can't be undone.`);
    if (confirmed) {
      await dispatch(deleteAdventure(adventure.id));
      navigate(backTo);
    }
  };

  // Undo compression: the narrator reads the summarized turns again.
  const handleUndoSummary = async (msg: Message) => {
    if (!msg.id) return;
    const confirmed = await showConfirm("Undo compression", "Remove this summary? The turns it covered go back into what the narrator reads. Your story stays as it is.");
    if (!confirmed) return;
    try {
      await dispatch(removeAdventureCompressionSummary({ adventureId: adventure.id, summaryId: msg.id })).unwrap();
    } catch (err: any) {
      setError(typeof err === "string" ? err : "Couldn't undo the summary.");
    }
  };

  const memoryOn = !adventure.rules?.memoryOff;
  const script = adventure.storyScript;
  const beatStartIndexes = script ? beatStarts(adventure.content) : new Set<number>();

  // "End chapter": the turns since the last summary become a titled chapter
  // with a recap, like a chat's. Nothing is deleted, and it can be undone.
  const chapterStart = latestSummaryIndex(adventure.content) >= 0 ? latestSummaryIndex(adventure.content) + 2 : 0;
  const canEndChapter = adventure.content.length - chapterStart >= 2;
  // Closes a chapter over `content` (the adventure's turns, maybe newer than
  // this render's); `title` names it, as "Finish this beat" does.
  const closeChapter = async (content: Message[], title?: string) => {
    const latest = latestSummaryIndex(content);
    const covered = content.slice(latest >= 0 ? latest + 2 : 0);
    if (covered.length === 0) return content;
    const last = content[content.length - 1];
    const chapterNumber = content.filter((m) => m.chapterTitle).length + 1;
    const chapter = await dispatch(summarizeChapter({ messages: covered, names: { userName: playerName, charName: "Narrator" } })).unwrap();
    if (chapter.tokens || chapter.cost) dispatch(incrementAdventureUsage({ adventureId: adventure.id, tokens: chapter.tokens, cost: chapter.cost }));
    const spliced = await dispatch(insertAdventureCompressionSummary({
      adventureId: adventure.id,
      afterMessageId: last.id,
      afterIndex: content.length - 1,
      summaryMessages: buildSummaryMessages(chapter.summary, last.timestamp, { title: title || chapter.title || `Chapter ${chapterNumber}`, recap: chapter.recap }),
    })).unwrap();
    return spliced.content;
  };
  const handleEndChapter = async () => {
    if (!canEndChapter || endingChapter) return;
    setError(null);
    setEndingChapter(true);
    try {
      await closeChapter(adventure.content);
    } catch (err: any) {
      setError(typeof err === "string" ? err : "Couldn't end the chapter. Check your model settings and try again.");
    } finally {
      setEndingChapter(false);
    }
  };

  // "Finish this beat": the narrator writes what's left of the current beat
  // from the story, in the length and leaning the reader picks
  // (FinishBeatDialog); once added, the beat can become a chapter named
  // after it and the story moves to the next beat.
  const storyRating = adventureContentRating(cast, adventure);
  const writeBeat = async ({ length, focus, direction }: FinishBeatChoices): Promise<string> => {
    if (!script || isFinished(script)) throw new Error("This story has no beat left to finish.");
    const recent = trimToLatestSummary(adventure.content).filter((m) => !m.isSystem).slice(-NARRATIVE_CONTEXT_MESSAGES);
    const reply = await dispatch(generateAssistText({
      instruction: buildBeatBridgePrompt(script, formatTranscript(recent, { userName: playerName, charName: "Narrator" }), {
        secondPerson: true,
        playerName,
        length,
        focus,
        direction,
        adult: storyRating === "nsfw",
        content: contentNoteFor(storyRating, adventure.rules?.intensity),
        toneDown: adventure.rules?.toneDown,
      }),
      purpose: "finish-beat",
    })).unwrap();
    const text = reply.trim();
    if (!text) throw new Error("The AI wrote nothing for this beat. Try again.");
    return text;
  };
  const addBeat = async (text: string, { chapter }: { chapter: boolean }) => {
    if (!script || isFinished(script)) return;
    const added = await dispatch(addAdventureMessage({ adventureId: adventure.id, message: { role: AI, txt: text, ...beatStamp(script) } })).unwrap();
    const content = chapter ? await closeChapter(added, script.beats[script.currentBeat].text) : added;
    const moved = moveBeat(latestScript.current || script, 1);
    await dispatch(updateAdventureStoryScript({ adventureId: adventure.id, storyScript: moved }));
    // The next beat opens itself (#239): the narrator goes on at once from
    // the passage (and the chapter summary, if one was made), so the player
    // has fresh choices. Not awaited, so the dialog closes and the page
    // shows the narrator writing, as after any other turn.
    void openNextBeat({ ...adventure, content, storyScript: moved });
  };
  const openNextBeat = async (fresh: Adventure) => {
    setError(null);
    setGenerating(true);
    try {
      await generateNarratorReply(buildNextBeatPrompt(fresh.storyScript!), fresh.content, undefined, fresh);
    } catch (err: any) {
      setError(typeof err === "string" ? err : "Couldn't continue the story. Check your model settings and try again.");
    } finally {
      setGenerating(false);
    }
  };

  // "Export as a book" (#241): the story so far as Markdown or one HTML
  // page, downloaded like a chat's "Export as story".
  // In discreet mode an 18+ story (#260) exports under a plain title.
  const handleExportBook = (format: "md" | "html") => {
    const plainTitle = discreetMode && adventure.contentRating === "nsfw" && adventure.adultsConfirmed ? "A story" : adventure.title;
    const input = { title: plainTitle, premise: script?.premise || adventure.premise, playerName: playerName || "You", script, messages: adventure.content };
    const blob = format === "md" ? new Blob([buildBookMarkdown(input)], { type: "text/markdown" }) : new Blob([buildBookHtml(input)], { type: "text/html" });
    const url = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = url;
    a.download = bookFileName(plainTitle, format);
    a.click();
    URL.revokeObjectURL(url);
  };

  const isCompleted = adventure.status === "completed";
  const lastMessage = adventure.content[adventure.content.length - 1];
  const activeChoices = !generating && !isCompleted && lastMessage?.role === AI ? lastMessage.choices : undefined;

  const autoIllustrate = !!adventure.rules?.autoIllustrate;
  const trackStats = !!adventure.rules?.trackStats;
  const skillChecks = !!adventure.rules?.skillChecks;
  const gameState = currentGameState(adventure.content, startingGameState(adventure.rules));
  const latestSummaryAt = latestSummaryIndex(adventure.content);
  const hardLimits = adventure.rules?.hardLimits || [];
  const setRules = (patch: Partial<NonNullable<Adventure["rules"]>>) => dispatch(updateAdventureRules({ adventureId: adventure.id, rules: { ...adventure.rules, ...patch } }));

  const viewModeAction: HeaderAction = {
    icon: viewMode === "novel" ? FaComments : FaBookOpen,
    label: viewMode === "novel" ? "Switch to Chat View" : "Switch to Novel View",
    shortLabel: viewMode === "novel" ? "chat view" : "novel view",
    active: viewMode === "novel",
    primary: true,
    onClick: handleToggleViewMode,
  };

  const headerActions: HeaderAction[] = [
    {
      icon: FaImage,
      label: autoIllustrate ? "Auto-illustrate scenes: on" : "Auto-illustrate scenes: off",
      active: autoIllustrate,
      primary: true,
      onClick: () => dispatch(updateAdventureRules({ adventureId: adventure.id, rules: { ...adventure.rules, autoIllustrate: !autoIllustrate } })),
    },
    {
      icon: FaListUl,
      label: trackStats ? "Stats, inventory and quests: on" : "Stats, inventory and quests: off",
      active: trackStats,
      onClick: () => dispatch(updateAdventureRules({ adventureId: adventure.id, rules: { ...adventure.rules, trackStats: !trackStats || undefined } })),
    },
    {
      icon: FaDiceD20,
      label: skillChecks ? "Skill checks: on" : "Skill checks: off",
      active: skillChecks,
      onClick: () => dispatch(updateAdventureRules({ adventureId: adventure.id, rules: { ...adventure.rules, skillChecks: !skillChecks || undefined } })),
    },
    ...(world?.map ? [{ icon: FaMap, label: "World map", onClick: () => setMapOpen(true) }] : []),
    // How much the narrator writes at a time: long is immersive, short is
    // quick to read. Tapping it goes Short, Medium, Long and round again.
    {
      icon: FaAlignLeft,
      label: `Reply length: ${(() => {
        const preset = lengthOfLimit(adventure.rules?.replyLengthLimit);
        return preset ? STORY_LENGTHS[preset].label : adventure.rules?.replyLengthLimit ? `${adventure.rules.replyLengthLimit} characters` : "no limit";
      })()}`,
      onClick: () => dispatch(updateAdventureRules({ adventureId: adventure.id, rules: { ...adventure.rules, replyLengthLimit: STORY_LENGTHS[nextLength(adventure.rules?.replyLengthLimit)].chars } })),
    },
    {
      icon: FaBookOpen,
      label: !script ? "Story script" : script.beats.length === 0 ? "Story script: on" : isFinished(script) ? "Story script: all beats done" : `Story script: beat ${script.currentBeat + 1} of ${script.beats.length}`,
      active: Boolean(script),
      onClick: () => setStoryOpen(true),
    },
    {
      icon: FaBrain,
      label: memoryOn ? `Story memory: on (${(adventure.memory || []).length} facts)` : "Story memory: off",
      active: memoryOn,
      onClick: () => setMemoryOpen(true),
    },
    ...(canEndChapter ? [{ icon: FaBookmark, label: endingChapter ? "Ending chapter..." : "End chapter", onClick: handleEndChapter, disabled: endingChapter || generating }] : []),
    {
      icon: isCompleted ? FaUndo : FaCheckCircle,
      label: isCompleted ? "Reopen adventure" : "Mark completed",
      onClick: () => {
        void dispatch(updateAdventureStatus({ adventureId: adventure.id, status: isCompleted ? "active" : "completed" }));
        // Finishing a story is something that happened in its world: the
        // cast who live there know it first-hand, others may hear of it.
        if (!isCompleted && castAtHome.length) {
          const how = adventure.memoryStanding?.text?.replace(/\s+/g, " ").trim().slice(0, 240);
          void logToTimeline(worldOf(adventure, worlds), { kind: "you", text: `You and ${castAtHome.map((c) => c.name).join(", ")} finished "${adventure.title}"${how ? `: ${how}` : ""}`, characterIds: castAtHome.map((c) => c.id), audience: "private" }, world?.storyTime);
        }
      },
    },
    {
      icon: FaShieldAlt,
      label: hardLimits.length > 0 ? `Boundaries: ${hardLimits.length} hard limit${hardLimits.length === 1 ? "" : "s"}` : "Boundaries",
      active: hardLimits.length > 0,
      onClick: () => setBoundariesOpen(true),
    },
    ...(adventure.content.length > 0
      ? [
          { icon: FaFileDownload, label: "Export as a book (Markdown)", onClick: () => handleExportBook("md") },
          { icon: FaFileDownload, label: "Export as a book (web page)", onClick: () => handleExportBook("html") },
        ]
      : []),
    { icon: FaTrash, label: "Delete adventure", onClick: handleDelete, danger: true },
  ];
  // Changing the style mid-story only affects illustrations drawn from here
  // on; existing pictures keep their look until redrawn.
  const artStyle = adventure.rules?.artStyle || DEFAULT_ART_STYLE;
  const artStyleActions: HeaderAction[] = ART_STYLES.map((style) => ({
    icon: FaPalette,
    label: `Art style: ${style.label}`,
    shortLabel: style.label.toLowerCase(),
    active: style.value === artStyle,
    onClick: () => dispatch(updateAdventureRules({ adventureId: adventure.id, rules: { ...adventure.rules, artStyle: style.value } })),
  }));

  const readerActions: HeaderAction[] = viewMode === "novel" ? [
    {
      icon: FaFont,
      label: `Font: ${fontFamily === "serif" ? "Serif (Classic)" : "Sans (Modern)"}`,
      shortLabel: fontFamily,
      onClick: handleToggleFontFamily,
    },
    {
      icon: FaFont,
      label: `Text size: ${fontSize.toUpperCase()}`,
      shortLabel: fontSize,
      onClick: handleCycleFontSize,
    },
  ] : [];

  return (
    <div className="w-full h-dvh flex flex-col">
      <Header
        title={adventure.title}
        subtitle={adventure.storyPlay ? (playerName ? `Playing ${playerName}` : "Story") : world ? world.name : "Freeform"}
        onBack={() => navigate(backTo)}
        actionGroups={[
          [viewModeAction, ...headerActions],
          artStyleActions,
          ...(readerActions.length > 0 ? [readerActions] : []),
        ]}
      />

      {(world || cast.length > 0 || trackStats) && (
        <div className="flex items-center gap-3 px-4 md:px-8 py-2.5 border-b border-border/40 flex-wrap flex-shrink-0">
          {world && (
            <Badge variant="outline" className="border-primary/20 bg-primary/10 font-medium text-primary text-[11px]">
              <FaGlobe size={9} className="mr-1" /> {world.name}
            </Badge>
          )}
          {cast.length > 0 && (
            <div className="flex items-center gap-1.5">
              {cast.map((c) => (
                <span key={c.id} title={currentEmotions[c.id] ? `${c.name} · ${currentEmotions[c.id]}` : c.name}>
                  <CharacterAvatar name={c.name} accent={c.accent} imageSrc={resolveEmotionPortrait(c, currentEmotions[c.id])} size={22} />
                </span>
              ))}
              <span className="text-[11px] text-muted-foreground">
                {cast.map((c, i) => (
                  <React.Fragment key={c.id}>
                    {i > 0 && ", "}
                    {c.name}
                    {currentEmotions[c.id] && <span className="text-subtle capitalize"> ({currentEmotions[c.id]})</span>}
                  </React.Fragment>
                ))}
              </span>
            </div>
          )}
          {trackStats && (
            <button
              type="button"
              onClick={() => setStatsOpen(true)}
              className="md:hidden ml-auto inline-flex items-center gap-1.5 rounded-full border border-border/60 bg-muted/40 px-2.5 py-0.5 text-[11px] text-foreground"
              aria-label="Show stats, inventory and quests"
            >
              <FaListUl size={9} /> {statsSummary(gameState)}
            </button>
          )}
          {isCompleted && <Badge variant="secondary" className="text-[10px] ml-auto">Completed</Badge>}
        </div>
      )}

      <div className="flex-1 min-h-0 flex overflow-hidden">
        <div className="flex-1 min-w-0 overflow-y-auto px-4 md:px-8 py-6">
          <div className="w-full max-w-[760px] mx-auto flex flex-col gap-5">
            {adventure.content.length === 0 && !generating && !error && (
              <p className="text-sm text-muted-foreground text-center py-8">Setting the scene...</p>
            )}
            {adventure.content.length === 0 && error && (
              <div className="flex flex-col items-center gap-3 py-8">
                <p className="text-sm text-destructive text-center">{error}</p>
                <Button onClick={runOpeningTurn} variant="default">Begin adventure</Button>
              </div>
            )}
            {adventure.content.map((msg, i) => {
              // The hidden acknowledgement half of a summary pair.
              if (msg.isSystem) return null;
              if (msg.isCompressionSummary) {
                return (
                  <details key={msg.id || i} className="rounded-xl border border-border/50 bg-muted/40 px-4 py-3 text-xs text-muted-foreground">
                    <summary className="cursor-pointer select-none font-semibold flex items-center gap-2">
                      {msg.chapterTitle ? (
                        <><FaBookmark size={10} /> Chapter {adventure.content.slice(0, i + 1).filter((m) => m.chapterTitle).length}: {msg.chapterTitle}</>
                      ) : (
                        <><FaCompressArrowsAlt size={11} /> Story so far (summarized - earlier turns above are no longer sent to the narrator)</>
                      )}
                    </summary>
                    {msg.chapterRecap && <p className="mt-2 text-left text-foreground/90">{msg.chapterRecap}</p>}
                    <div className="mt-2 text-left">
                      <MarkdownRenderer msgText={msg.txt || ""} isUser={false} />
                    </div>
                    <button type="button" onClick={() => handleUndoSummary(msg)} className="mt-2 font-medium text-subtle hover:text-foreground hover:underline">
                      {msg.chapterTitle ? "Undo this chapter" : "Undo compression"}
                    </button>
                  </details>
                );
              }
              const summarized = i < latestSummaryAt;
              // Where a story-script beat starts (#57).
              const beatDivider = beatStartIndexes.has(i) && script ? (
                <div role="separator" aria-label={`Beat ${msg.beat}`} className="flex items-center gap-3 text-[11px] text-subtle">
                  <span className="h-px flex-1 bg-border/60" />
                  <span className="max-w-[70%] truncate"><span className="font-semibold uppercase tracking-[0.08em]">Beat {msg.beat}</span> · {script.beats[(msg.beat || 1) - 1]?.text}</span>
                  <span className="h-px flex-1 bg-border/60" />
                </div>
              ) : null;
              if (viewMode === "novel") {
                const isFirstAi = msg.role === AI && adventure.content.findIndex((m) => m.role === AI) === i;
                return (
                  <div key={msg.id || i} className={cn(summarized && "opacity-60")}>
                  {beatDivider}
                  <NovelMessageItem
                    msg={msg}
                    index={i}
                    cast={cast}
                    illustrating={!!msg.id && illustratingIds.includes(msg.id)}
                    onIllustrate={() => {
                      const prev = adventure.content[i - 1];
                      illustrateMessage(msg, {
                        regenerate: !!msg.images?.length,
                        requestedFocus: prev?.role === YOU && prev.isImageRequest ? prev.txt : undefined,
                        includeFullCast: true,
                      });
                    }}
                    onImageClick={(imgSrc) => setFullscreenImage(imgSrc)}
                    illustrationError={msg.id ? illustrationErrors[msg.id] : undefined}
                    isFirstNarratorTurn={isFirstAi}
                    fontFamily={fontFamily}
                    fontSize={fontSize}
                  />
                  </div>
                );
              }

              return (
                <React.Fragment key={msg.id || i}>
                {beatDivider}
                <div className={cn("flex", msg.role === YOU ? "justify-end" : "justify-start", summarized && "opacity-60")}>
                  {msg.role === YOU ? (
                    <div className="max-w-[80%] flex flex-col items-end gap-1">
                      <div className="rounded-2xl bg-primary text-primary-foreground px-4 py-2.5">
                        <MarkdownRenderer msgText={msg.txt || ""} isUser={true} />
                      </div>
                      {msg.skillCheck && <SkillCheckBadge check={msg.skillCheck} />}
                    </div>
                  ) : (
                    <div className="w-full flex flex-col gap-3">
                      {msg.id && illustratingIds.includes(msg.id) ? (
                        <div className="w-full aspect-video rounded-xl bg-muted animate-pulse flex items-center justify-center gap-2 text-xs text-muted-foreground">
                          <FaImage size={12} /> Illustrating the scene...
                        </div>
                      ) : (
                        msg.images?.map((imgSrc, idx) => (
                          <DisplayImage
                            key={idx}
                            srcContext={imgSrc}
                            alt="Scene illustration"
                            onClick={() => setFullscreenImage(imgSrc)}
                            className="w-full rounded-xl shadow-sm cursor-zoom-in hover:opacity-95 transition-opacity"
                          />
                        ))
                      )}
                      {/* Texting mode (#141): the narrator's turn as separate texts. */}
                      {textingMode && splitIntoTexts(msg.txt || "").length > 1 ? (
                        <div className="flex flex-col items-start gap-1" data-slot="adventure-texts">
                          {splitIntoTexts(msg.txt || "").map((part, k) => (
                            <div key={k} className="max-w-[86%] rounded-bubble bg-bubble-in px-3 py-2 text-bubble-in-text shadow-bubble">
                              <MarkdownRenderer msgText={part} isUser={false} />
                            </div>
                          ))}
                        </div>
                      ) : (
                        <MarkdownRenderer msgText={msg.txt || ""} isUser={false} />
                      )}
                      {msg.gameChanges && <GameChanges changes={msg.gameChanges} />}
                      {msg.castEmotions && (
                        <div className="flex flex-wrap items-center gap-2">
                          {cast
                            .filter((c) => msg.castEmotions![c.id])
                            .map((c) => (
                              <span key={c.id} className="inline-flex items-center gap-1.5 rounded-full border border-border/40 bg-muted/40 pl-0.5 pr-2.5 py-0.5 text-[11px]">
                                <CharacterAvatar name={c.name} accent={c.accent} imageSrc={resolveEmotionPortrait(c, msg.castEmotions![c.id])} size={20} />
                                <span className="font-medium text-foreground">{c.name}</span>
                                <span className="text-subtle capitalize">{msg.castEmotions![c.id]}</span>
                              </span>
                            ))}
                        </div>
                      )}
                      {msg.id && !illustratingIds.includes(msg.id) && (
                        <div className="flex items-center gap-3">
                          <button
                            type="button"
                            onClick={() => {
                              // Keep the player's picture request in focus on redraws too.
                              const prev = adventure.content[i - 1];
                              illustrateMessage(msg, {
                                regenerate: !!msg.images?.length,
                                requestedFocus: prev?.role === YOU && prev.isImageRequest ? prev.txt : undefined,
                                includeFullCast: true,
                              });
                            }}
                            className="inline-flex items-center gap-1.5 text-xs font-medium text-muted-foreground hover:text-primary transition-colors"
                          >
                            {msg.images?.length ? <><FaSyncAlt size={10} /> Redraw scene</> : <><FaImage size={11} /> Illustrate scene</>}
                          </button>
                          {illustrationErrors[msg.id] && <span className="text-xs text-destructive">{illustrationErrors[msg.id]}</span>}
                        </div>
                      )}
                    </div>
                  )}
                </div>
                </React.Fragment>
              );
            })}
            {generating && streamingText && (
              <div className="w-full">
                <MarkdownRenderer msgText={streamingText} isUser={false} />
              </div>
            )}
            {generating && !streamingText && (
              <div className="flex items-center gap-1.5 text-muted-foreground text-sm">
                <span className="w-1.5 h-1.5 rounded-full bg-current animate-bounce [animation-delay:-0.3s]" />
                <span className="w-1.5 h-1.5 rounded-full bg-current animate-bounce [animation-delay:-0.15s]" />
                <span className="w-1.5 h-1.5 rounded-full bg-current animate-bounce" />
              </div>
            )}
            {error && adventure.content.length > 0 && (
              <p className="text-xs text-destructive">{error}</p>
            )}
            {script && adventure.content.length > 0 && !isCompleted && (
              <StoryProgress script={script} onMove={(step) => dispatch(updateAdventureStoryScript({ adventureId: adventure.id, storyScript: moveBeat(script, step) }))} onHold={(holding) => dispatch(updateAdventureStoryScript({ adventureId: adventure.id, storyScript: holdScene(script, holding) }))} onEdit={() => setStoryOpen(true)} onFinish={generating ? undefined : () => setFinishBeatOpen(true)} />
            )}
            <div ref={endRef} />
          </div>
        </div>
        {trackStats && (
          <aside className="hidden md:block w-60 flex-shrink-0 border-l border-border/40 overflow-y-auto px-4 py-5">
            <AdventureStatsPanel state={gameState} />
          </aside>
        )}
        {emotionPanelEnabled && dockedSprites.length > 0 && (
          <EmotionSpritePanel sprites={dockedSprites} onClose={() => dispatch(setEmotionPanelEnabled(false))} />
        )}
      </div>
      <EmotionPopup trigger={popupTrigger} durationMs={emotionPopupDuration} />
      {world?.map && (
        <Dialog open={mapOpen} onOpenChange={setMapOpen}>
          <DialogContent className="max-w-3xl">
            <DialogTitle>{world.name}</DialogTitle>
            <WorldMapView map={world.map} hereId={latestPinIn(adventure.content.filter((m) => m.role === AI).map((m) => m.txt || ""), world.map.pins)?.id} />
          </DialogContent>
        </Dialog>
      )}
      {script && !isFinished(script) && (
        <FinishBeatDialog adult={storyRating === "nsfw"} open={finishBeatOpen} onOpenChange={setFinishBeatOpen} beatText={script.beats[script.currentBeat]?.text || ""} onWrite={writeBeat} onAdd={addBeat} />
      )}
      <StoryScriptDialog adult={storyRating === "nsfw"} open={storyOpen} onOpenChange={setStoryOpen} script={adventure.storyScript} onSave={(next) => dispatch(updateAdventureStoryScript({ adventureId: adventure.id, storyScript: next }))} />
      <Dialog open={memoryOpen} onOpenChange={setMemoryOpen}>
        <DialogContent className="max-w-md">
          <DialogTitle>Story memory</DialogTitle>
          <p className="text-sm text-muted-foreground">
            Every few turns, facts the story has established are saved here, and the narrator is reminded of the relevant ones so a long adventure stays consistent.
          </p>
          <label className="flex items-center justify-between gap-3 text-sm text-foreground">
            Remember story facts
            <ToggleSwitch
              checked={memoryOn}
              onChange={(on) => dispatch(updateAdventureRules({ adventureId: adventure.id, rules: { ...adventure.rules, memoryOff: on ? undefined : true } }))}
              label={<span className="sr-only">Remember story facts</span>}
            />
          </label>
          {(adventure.memory || []).length === 0 ? (
            <p className="text-sm text-subtle">Nothing remembered yet.</p>
          ) : (
            <ul aria-label="Remembered facts" className="flex flex-col gap-1.5 max-h-[50vh] overflow-y-auto">
              {(adventure.memory || []).map((fact, i) => (
                <li key={i} className="flex items-start gap-2 text-[13px] text-foreground">
                  <span className="flex-1">{fact}</span>
                  <Button
                    variant="ghost"
                    size="icon"
                    className="h-6 w-6 flex-shrink-0 text-subtle hover:text-destructive"
                    aria-label={`Forget: ${fact}`}
                    onClick={() => dispatch(updateAdventureMemory({ adventureId: adventure.id, memory: (adventure.memory || []).filter((_, j) => j !== i) }))}
                  >
                    <FaTimes size={10} />
                  </Button>
                </li>
              ))}
            </ul>
          )}
          <div className="flex justify-end">
            <DialogClose asChild>
              <Button variant="outline" size="sm">Done</Button>
            </DialogClose>
          </div>
        </DialogContent>
      </Dialog>
      <Dialog open={statsOpen} onOpenChange={setStatsOpen}>
        <DialogContent className="max-w-sm">
          <DialogTitle>Stats</DialogTitle>
          <AdventureStatsPanel state={gameState} />
        </DialogContent>
      </Dialog>
      <Dialog open={boundariesOpen} onOpenChange={setBoundariesOpen}>
        <DialogContent className="max-w-md">
          <DialogTitle>Boundaries</DialogTitle>
          {cast.length > 0 ? (
            <>
              <p className="text-sm text-muted-foreground">
                Hard limits: things this story must never include, whatever the cast's content rating. Tone down: things to soften or skip. Both are sent to the narrator right before every reply.
              </p>
              <TagInput aria-label="Add a hard limit" value={hardLimits} onChange={(next) => setRules({ hardLimits: next.length > 0 ? next : undefined })} placeholder="Add a limit and press Enter" />
              <TagInput aria-label="Add something to tone down" value={adventure.rules?.toneDown || []} onChange={(next) => setRules({ toneDown: next.length > 0 ? next : undefined })} placeholder="Add something to tone down" />
              {storyRating === "nsfw" && (
                <div className="flex flex-col gap-1.5">
                  <span className="text-[11.5px] text-muted-foreground">Intensity of intimate scenes</span>
                  <SegmentedControl aria-label="Intensity" value={adventure.rules?.intensity || ""} onChange={(v) => setRules({ intensity: (v || undefined) as Intensity | undefined })} options={INTENSITY_OPTIONS} />
                </div>
              )}
            </>
          ) : (
            // A story with no Character cast takes its rating from here (#253).
            <StoryContentFields
              adult={adventure.contentRating === "nsfw"}
              onAdult={(on) => dispatch(updateAdventureRating({ adventureId: adventure.id, contentRating: on ? "nsfw" : undefined, adultsConfirmed: on || undefined }))}
              minorIndicators={adventure.contentRating === "nsfw" ? detectMinorIndicators(storyTextFields(adventure)) : []}
              intensity={adventure.rules?.intensity}
              onIntensity={(intensity) => setRules({ intensity })}
              hardLimits={hardLimits}
              onHardLimits={(next) => setRules({ hardLimits: next.length > 0 ? next : undefined })}
              toneDown={adventure.rules?.toneDown || []}
              onToneDown={(next) => setRules({ toneDown: next.length > 0 ? next : undefined })}
            />
          )}
          <div className="flex justify-end">
            <DialogClose asChild>
              <Button variant="outline" size="sm">Done</Button>
            </DialogClose>
          </div>
        </DialogContent>
      </Dialog>

      {isCompleted ? (
        <div className="flex-shrink-0 px-4 md:px-8 py-4 border-t border-border/40 flex items-center justify-center gap-3 text-sm text-muted-foreground">
          This adventure is marked completed.
          <Button onClick={() => dispatch(updateAdventureStatus({ adventureId: adventure.id, status: "active" }))} variant="outline" size="sm">
            <FaRedo size={10} /> Resume
          </Button>
        </div>
      ) : viewMode === "novel" ? (
        <NovelChoicesView
          choices={activeChoices}
          showChecks={skillChecks}
          onSelectChoice={(label, choiceId) => handleSend(label, choiceId)}
          inputText={inputText}
          setInputText={setInputText}
          onSend={(text) => handleSend(text)}
          generating={generating}
          imageRequested={imageRequested}
          setImageRequested={setImageRequested}
          disabled={adventure.content.length === 0}
          fontFamily={fontFamily}
        />
      ) : (
        <div className="flex-shrink-0 border-t border-border/40">
          {activeChoices && activeChoices.length > 0 && (
            // #156: one choice per row, tall enough to tap, as on the canvas.
            <div className="mx-auto flex w-full max-w-[720px] flex-col gap-2 px-4 pt-3 md:px-8">
              {activeChoices.map((choice) => (
                <Button key={choice.id} onClick={() => handleSend(choice.label, choice.id)} disabled={generating} variant="outline" className="h-auto min-h-11 w-full justify-start gap-2 whitespace-normal rounded-card px-3.5 py-2.5 text-left text-[14px] font-medium">
                  {choice.label}
                  {choice.check && skillChecks && <CheckChip check={choice.check} />}
                </Button>
              ))}
            </div>
          )}
          {imageRequested && (
            <div className="mx-4 md:mx-8 mt-3 flex items-center gap-2.5 px-3 py-2 bg-primary/10 border border-primary rounded-lg">
              <span className="text-primary flex-shrink-0 flex"><FaImage size={13} /></span>
              <span className="flex-1 text-[12.5px] text-foreground font-medium">
                Picture requested — your next action's scene will be illustrated with the whole cast, focused on what you ask to see.
              </span>
              <Button
                onClick={() => setImageRequested(false)}
                variant="ghost"
                size="icon"
                className="h-6 w-6 rounded-md text-muted-foreground hover:bg-accent hover:text-foreground flex-shrink-0"
                aria-label="Cancel picture request"
              >
                <FaTimes size={11} />
              </Button>
            </div>
          )}
          <div className="flex gap-2 px-4 md:px-8 py-3.5">
            <Button
              onClick={() => setImageRequested((v) => !v)}
              disabled={generating || adventure.content.length === 0}
              variant="ghost"
              title="Request a picture with your next action"
              aria-label="Request a picture with your next action"
              aria-pressed={imageRequested}
              className={cn(
                "h-auto flex-shrink-0 self-end aspect-square rounded-lg",
                imageRequested ? "bg-primary/[0.14] text-primary hover:bg-primary/[0.2]" : "text-muted-foreground hover:bg-secondary hover:text-foreground"
              )}
            >
              <FaImage size={15} />
            </Button>
            <Textarea
              value={inputText}
              onChange={(e) => setInputText(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === "Enter" && !e.shiftKey) {
                  e.preventDefault();
                  handleSend(inputText);
                }
              }}
              placeholder="What do you do?"
              disabled={generating || adventure.content.length === 0}
              className="resize-none min-h-[44px] max-h-[160px]"
            />
            <Button
              onClick={() => handleSend(inputText)}
              disabled={generating || !inputText.trim() || adventure.content.length === 0}
              size="icon"
              className="h-auto flex-shrink-0 self-end aspect-square"
              aria-label="Send"
            >
              <FaPaperPlane size={13} />
            </Button>
          </div>
        </div>
      )}

      <Dialog open={fullscreenImage !== null} onOpenChange={(open) => !open && setFullscreenImage(null)}>
        <DialogContent size="full">
          <DialogTitle asChild>
            <span className="sr-only">Scene illustration</span>
          </DialogTitle>
          <DialogClose asChild>
            <Button
              variant="ghost"
              size="icon"
              className="absolute top-4 right-4 h-auto w-auto p-3 rounded-full text-white/70 hover:bg-black/80 hover:text-white bg-black/50 z-10"
              title="Close"
            >
              <FaTimes size={20} />
            </Button>
          </DialogClose>
          {fullscreenImage && (
            <DisplayImage srcContext={fullscreenImage} alt="Scene illustration" className="max-w-[95vw] max-h-[90vh] object-contain rounded-lg shadow-2xl" />
          )}
          {/* Inside a host app (#264): the scene picture to the host's library. */}
          {fullscreenImage && fullscreenMsg && (
            <div className="absolute bottom-4 left-1/2 -translate-x-1/2 z-10 rounded-full bg-black/60 px-4 py-2 [&_[data-slot=save-to-library]]:text-white">
              <SaveToLibraryButton src={fullscreenImage} prompt={fullscreenMsg.imagePrompt || ""} settings={imageSettingsOf(fullscreenMsg)} />
            </div>
          )}
        </DialogContent>
      </Dialog>
    </div>
  );
};

export default AdventurePage;
