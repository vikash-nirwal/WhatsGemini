import { MotionConfig } from "framer-motion";
import React, { useContext, useEffect, useState, lazy, Suspense } from "react";
import { HashRouter, Routes, Route, Navigate, useNavigate, useParams } from "react-router-dom";
import { Provider } from "react-redux";
import { AuthProvider, AuthContext } from "./contexts/AuthContext";
import { ThemeProvider } from "./contexts/ThemeContext";
import { ModalProvider } from "./contexts/ModalContext";
import { SidebarProvider, useSidebar } from "./contexts/SidebarContext";
import store from "./store/store";
import { useAppDispatch, useAppSelector } from "./store/hooks";
import { fetchChats, addChat } from "./features/chatSlice";
import { fetchCharacters, addCharacter } from "./features/characterSlice";
import { fetchWorlds } from "./features/worldSlice";
import { fetchAdventures } from "./features/adventureSlice";
import { LS_FONT_SIZE, LS_FIRST_USED_AT, SAMPLE_CHARACTERS } from "./utils/constants";

import PhoneTabBar from "./components/organisms/PhoneTabBar";
import NavRail from "src/components/organisms/NavRail";
import LastSeenTracker from "src/components/molecules/LastSeenTracker";
import GoBetween from "src/components/molecules/GoBetween";
import Sidebar from "src/components/organisms/Sidebar";
import Header from "src/components/organisms/Header";
import ServiceWorkerUpdater from "src/components/molecules/ServiceWorkerUpdater";
import BackupReminderBanner from "src/components/molecules/BackupReminderBanner";
import SpendingAlerts from "src/components/molecules/SpendingAlerts";
import WebLLMProgress from "src/components/molecules/WebLLMProgress";
import { applyReadingComfort, loadReadingComfort } from "src/features/settings/readingComfort";
import StatusPoster from "src/components/molecules/StatusPoster";
import DayLogWriter from "src/components/molecules/DayLogWriter";
import ConcernsWriter from "src/components/molecules/ConcernsWriter";
import WeatherRefresher from "src/components/molecules/WeatherRefresher";
import OffscreenTalker from "src/components/molecules/OffscreenTalker";
import WorldTalker from "src/components/molecules/WorldTalker";
import WorldEventWatcher from "src/components/molecules/WorldEventWatcher";
import LifeTicker from "src/components/molecules/LifeTicker";
import TheirGroupTalker from "src/components/molecules/TheirGroupTalker";
import AutoBackup from "src/components/molecules/AutoBackup";
import SyncRunner from "src/components/molecules/SyncRunner";
import LetterWriter from "src/components/molecules/LetterWriter";
import FirstTexter from "src/components/molecules/FirstTexter";
import ReminderRunner from "src/components/molecules/ReminderRunner";
import { dbService } from "src/services/dbService";
import MyStatusWatcher from "src/components/molecules/MyStatusWatcher";
import ProfileChanger from "src/components/molecules/ProfileChanger";
import ChannelPoster from "src/components/molecules/ChannelPoster";
import RumorMill from "src/components/molecules/RumorMill";
import Logo from "src/components/atoms/Logo";
import { TooltipProvider } from "src/components/atoms/tooltip";
import { Toaster } from "src/components/atoms/sonner";
import { Button } from "src/components/atoms/button";
import AgeGate from "src/components/organisms/AgeGate";
import AppLock from "src/components/organisms/AppLock";
import HostBridgeRoot from "src/components/molecules/HostBridgeRoot";
import HostRouterBridge from "src/components/molecules/HostRouterBridge";
import { useNotificationClicks } from "./features/notifications/useNotifications";

const ChatPage = lazy(() => import("./pages/ChatPage"));
// A fresh ChatPage per chat: without the key, switching chats kept the same
// instance mounted, carrying the draft (and its impersonate/silent toggles),
// open panels, edit dialog and error over into the next chat.
const KeyedChatPage = () => {
  const { chatId } = useParams();
  return <ChatPage key={chatId} />;
};
const Login = lazy(() => import("./pages/Login"));
const CharacterPage = lazy(() => import("./pages/CharacterPage"));
const UpdatesPage = lazy(() => import("./pages/UpdatesPage"));
const StarredPage = lazy(() => import("./pages/StarredPage"));
const TimelinePage = lazy(() => import("./pages/TimelinePage"));
const WorldImportPage = lazy(() => import("./pages/WorldImportPage"));
const ChannelPage = lazy(() => import("./pages/ChannelPage"));
const CharacterEditorPage = lazy(() => import("./pages/CharacterEditorPage"));
const QuickCreatePage = lazy(() => import("./pages/QuickCreatePage"));
const CharacterGalleryPage = lazy(() => import("./pages/CharacterGalleryPage"));
const SettingsPage = lazy(() => import("./pages/SettingsPage"));
const WorldGalleryPage = lazy(() => import("./pages/WorldGalleryPage"));
const WorldEditorPage = lazy(() => import("./pages/WorldEditorPage"));
const WorldWizardPage = lazy(() => import("./pages/WorldWizardPage"));
const PeekPage = lazy(() => import("./pages/PeekPage"));
const ImagePlaygroundPage = lazy(() => import("./pages/ImagePlaygroundPage"));
const AdventureGalleryPage = lazy(() => import("./pages/AdventureGalleryPage"));
const StoryPlayGalleryPage = lazy(() => import("./pages/StoryPlayPage").then((m) => ({ default: m.StoryPlayGalleryPage })));
const NewStoryPlayPage = lazy(() => import("./pages/StoryPlayPage").then((m) => ({ default: m.NewStoryPlayPage })));
const AdventureWizardPage = lazy(() => import("./pages/AdventureWizardPage"));
const AdventurePage = lazy(() => import("./pages/AdventurePage"));
const NotFound = lazy(() => import("./pages/NotFound"));


const PageLoader = () => (
  <div className="flex items-center justify-center h-full">
    <div className="animate-spin rounded-full h-8 w-8 border-b-2 border-primary"></div>
  </div>
);

// Rendered at "/" (no chat selected). On mobile the sidebar is off-screen until
// opened via the hamburger, so this still needs its own Header - without it,
// there'd be no way to get back to the chat list on a phone.
//
// For a brand-new user (no characters yet) this doubles as the first-run
// screen, since there's nothing else to select from the sidebar - a bare
// "select a chat" message would just be a dead end.
const EmptyChatState = () => {
  const { open } = useSidebar();
  const dispatch = useAppDispatch();
  const navigate = useNavigate();
  const characters = useAppSelector((state) => state.character.characters);
  const charactersLoading = useAppSelector((state) => state.character.loading);
  const [creatingSample, setCreatingSample] = useState<string | null>(null);
  const isFirstRun = !charactersLoading && characters.length === 0;

  const handleTrySample = async (sample: (typeof SAMPLE_CHARACTERS)[number]["character"]) => {
    setCreatingSample(sample.name);
    try {
      const character = await dispatch(addCharacter(sample)).unwrap();
      const chat = await dispatch(addChat({ title: character.name, characterIds: [character.id] })).unwrap();
      if (chat?.id) navigate(`/chat/${chat.id}`);
    } catch (err) {
      console.error("Failed to create sample character:", err);
      setCreatingSample(null);
    }
  };

  return (
    <div className="flex flex-col w-full h-dvh">
      <Header title="Kindred" subtitle={isFirstRun ? "Welcome!" : "Select a chat to get started"} />
      <div className="flex-1 flex flex-col items-center justify-center gap-4 text-muted-foreground px-6 text-center">
        {isFirstRun ? (
          <>
            <Logo size={48} className="shadow-lg shadow-primary/30 rounded-[13px] mb-1" />
            <div>
              <h2 className="text-lg font-bold text-foreground mb-1.5">Welcome to Kindred</h2>
              <p className="text-sm max-w-[400px]">
                Characters here remember you, have their own days and moods, and can send pictures and voice notes. Pick one to start, or make your own.
              </p>
            </div>
            {/* The first-run tour (#293): three kinds of character, then
                what else there is, in three short steps. */}
            <ul aria-label="Sample characters" className="grid w-full max-w-[640px] gap-2.5 sm:grid-cols-3 mt-1">
              {SAMPLE_CHARACTERS.map(({ blurb, character }) => (
                <li key={character.name}>
                  <button
                    type="button"
                    onClick={() => void handleTrySample(character)}
                    disabled={creatingSample !== null}
                    className="flex h-full w-full flex-col items-start gap-1 rounded-2xl bg-card p-3.5 text-left ring-1 ring-inset ring-border transition hover:ring-primary disabled:opacity-60"
                  >
                    <span className="h-2 w-8 rounded-full" style={{ background: `linear-gradient(90deg, ${character.accent[0]}, ${character.accent[1]})` }} aria-hidden />
                    <span className="text-[14px] font-semibold text-foreground">{creatingSample === character.name ? "Creating..." : `Chat with ${character.name}`}</span>
                    <span className="text-[12.5px] text-muted-foreground">{blurb}</span>
                  </button>
                </li>
              ))}
            </ul>
            <ol aria-label="How Kindred works" className="grid w-full max-w-[640px] gap-1.5 text-left text-[12.5px] sm:grid-cols-3">
              <li><span className="font-semibold text-foreground">1. Your AI.</span> Pick a provider and add its key in Settings › Text Generation; local models work too.</li>
              <li><span className="font-semibold text-foreground">2. Characters.</span> Chat one-to-one or in groups. Contact info shows what they remember and what you've planned.</li>
              <li><span className="font-semibold text-foreground">3. More to try.</span> Worlds to live in, stories and adventures to play, pictures and voices.</li>
            </ol>
            <div className="flex flex-col sm:flex-row gap-2.5">
              <Button
                variant="outline"
                onClick={() => navigate("/characters/new")}
                className="px-4 py-2.5 h-auto bg-muted hover:border-primary hover:text-primary hover:bg-muted"
              >
                Create your own
              </Button>
            </div>
          </>
        ) : (
          <>
            <p className="text-sm">Select a chat from the sidebar to continue a conversation.</p>
            <Button
              variant="default"
              onClick={open}
              className="lg:hidden px-4 py-2.5 h-auto"
            >
              Browse chats
            </Button>
          </>
        )}
      </div>
    </div>
  );
};

const AppContent = () => {
  const { isConfigured, authChecked } = useContext(AuthContext);
  const dispatch = useAppDispatch();
  const navigate = useNavigate();
  const [error, setError] = useState<string | null>(null);
  useNotificationClicks();

  useEffect(() => {
    const fetchData = async () => {
      // Pictures still inside chats are moved to their own table before the
      // chats load (the crash of 2026-11-18), so a chat full of pictures is
      // never held in memory whole. Once done, this finds nothing to move.
      try {
        const moved = await dbService.moveInlineMedia();
        if (moved > 0) console.info(`Moved the pictures out of ${moved} chat(s).`);
        // And out of characters and adventures (#273).
        const records = await dbService.moveInlineRecordMedia();
        if (records > 0) console.info(`Moved the pictures out of ${records} character(s) and adventure(s).`);
      } catch (err) {
        console.warn("Couldn't move pictures out of chats; they still work where they are.", err);
      }
      try {
        await dispatch(fetchChats()).unwrap();
        await dispatch(fetchCharacters()).unwrap();
        await dispatch(fetchWorlds()).unwrap();
        await dispatch(fetchAdventures()).unwrap();
      } catch (err) {
        console.error("Error fetching data:", err);
        setError("Failed to load chats and characters. Please try again.");
      }
    };

    fetchData();

    // Apply font size, and the reading font, spacing and contrast (#91)
    const fontSize = localStorage.getItem(LS_FONT_SIZE) || "16px";
    document.documentElement.style.setProperty('--chat-font-size', fontSize);
    applyReadingComfort(loadReadingComfort());

    // Marks when this browser first saw an authenticated user - the backup
    // reminder falls back to this when there's no backup yet, so a fresh
    // install doesn't get nagged on day one.
    if (!localStorage.getItem(LS_FIRST_USED_AT)) {
      localStorage.setItem(LS_FIRST_USED_AT, String(Date.now()));
    }
  }, [dispatch]);

  // Global Shortcuts
  useEffect(() => {
    const handleKeyDown = async (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.shiftKey && e.key.toLowerCase() === "o") {
        e.preventDefault();
        try {
          const result = await dispatch(addChat({ title: "New Chat" })).unwrap();
          if (result && result.id) {
            navigate(`/chat/${result.id}`);
          }
        } catch (err) {
          console.error("Failed to create new chat:", err);
        }
      }
    };

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [dispatch, navigate]);

  // Wait for the stored API key to finish decrypting before deciding whether
  // to redirect - otherwise every reload would flash the login page first.
  if (!authChecked) {
    return <PageLoader />;
  }

  if (!isConfigured) {
    return <Navigate to="/login" />;
  }

  if (error) {
    return (
      <div className="flex items-center justify-center h-dvh text-red-500">
        {error}
      </div>
    );
  }

  return (
    // Framer-motion follows the system's reduce-motion setting (#148), like
    // the CSS rule in index.css.
    <MotionConfig reducedMotion="user">
    <div className="bg-background min-h-dvh text-foreground font-sans">
      <div className="flex flex-col h-dvh w-full">
        <BackupReminderBanner />
        <SpendingAlerts />
        <WebLLMProgress />
        <LastSeenTracker />
        <DayLogWriter />
        <ConcernsWriter />
        <WeatherRefresher />
        <StatusPoster />
        <OffscreenTalker />
        <WorldTalker />
        <WorldEventWatcher />
        <LifeTicker />
        <TheirGroupTalker />
        <AutoBackup />
        <SyncRunner />
        <LetterWriter />
        <FirstTexter />
        <ReminderRunner />
        <MyStatusWatcher />
        <ProfileChanger />
        <ChannelPoster />
        <RumorMill />
        <GoBetween />
        <div className="flex flex-1 overflow-hidden">
          {/* #150: the section rail on desktop, then the chat list (only in
              Chats there), then the page. */}
          <NavRail />
          <Sidebar />
          <main className="app-main flex-1 bg-background relative z-1 min-w-0">
            <Suspense fallback={<PageLoader />}>
              <Routes>
                <Route path="/chat/:chatId" element={<KeyedChatPage />} />
                <Route path="/characters" element={<CharacterPage />} />
                <Route path="/characters/new" element={<CharacterEditorPage />} />
                <Route path="/characters/quick" element={<QuickCreatePage />} />
                <Route path="/characters/:characterId/edit" element={<CharacterEditorPage />} />
                <Route path="/characters/:characterId/gallery" element={<CharacterGalleryPage />} />
                <Route path="/worlds" element={<WorldGalleryPage />} />
                <Route path="/worlds/new" element={<WorldEditorPage />} />
                <Route path="/worlds/wizard" element={<WorldWizardPage />} />
                <Route path="/worlds/import" element={<WorldImportPage />} />
                <Route path="/peek" element={<PeekPage />} />
                <Route path="/peek/:a/:b" element={<PeekPage />} />
                <Route path="/worlds/:worldId/edit" element={<WorldEditorPage />} />
                <Route path="/worlds/:worldId/timeline" element={<TimelinePage />} />
                <Route path="/stories" element={<StoryPlayGalleryPage />} />
                <Route path="/stories/new" element={<NewStoryPlayPage />} />
                <Route path="/adventures" element={<AdventureGalleryPage />} />
                <Route path="/adventures/new" element={<AdventureWizardPage />} />
                <Route path="/adventures/:adventureId" element={<AdventurePage />} />
                <Route path="/settings" element={<SettingsPage />} />
                <Route path="/settings/:section" element={<SettingsPage />} />
                <Route path="/updates" element={<UpdatesPage />} />
                <Route path="/starred" element={<StarredPage />} />
                <Route path="/images" element={<ImagePlaygroundPage />} />
                <Route path="/channels/:channelId" element={<ChannelPage />} />
                <Route path="/" element={<EmptyChatState />} />
                <Route path="*" element={<NotFound />} />
              </Routes>
            </Suspense>
          </main>
        </div>
        <PhoneTabBar />
      </div>
    </div>
    </MotionConfig>
  );
};

const App = () => (
  <Provider store={store}>
    <ServiceWorkerUpdater />
    <AuthProvider>
      <ThemeProvider>
        <TooltipProvider delayDuration={300}>
          <ModalProvider>
            <SidebarProvider>
              <AgeGate>
                <AppLock>
                  <HashRouter>
                    <HostRouterBridge />
                    <Suspense fallback={<PageLoader />}>
                      <Routes>
                        <Route path="/login" element={<Login />} />
                        <Route path="*" element={<AppContent />} />
                      </Routes>
                    </Suspense>
                  </HashRouter>
                </AppLock>
              </AgeGate>
            </SidebarProvider>
          </ModalProvider>
        </TooltipProvider>
        <Toaster position="top-right" />
        <HostBridgeRoot />
      </ThemeProvider>
    </AuthProvider>
  </Provider>
);

export default App;
