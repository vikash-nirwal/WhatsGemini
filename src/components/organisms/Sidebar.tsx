import { AwayCard } from "src/components/molecules/AwayCard";
import { DEFAULT_LIMIT, LIMITS as THEIR_LIMITS } from "src/features/chat/theirGroup";
import { WorldPulse } from "src/components/molecules/WorldPulse";
import { byLastActivity, lastActivity } from "src/features/chat/chatOrder";
import React, { useEffect, useState, useCallback, useMemo } from "react";
import { avatarOf } from "../../features/character/profileChanges";
import { motion, AnimatePresence } from "framer-motion";
import { fetchChats, deleteChat, addChat, importChat, updateChatPinned, updateChatOptions } from "../../features/chatSlice";
import { selectActivePersona } from "../../features/settingsSlice";
import { fetchCharacters } from "../../features/characterSlice";
import { Link, useNavigate, useLocation } from "react-router-dom";
import { FaFileImport, FaPlus, FaSearch, FaThumbtack, FaTimes, FaCheck, FaUsers, FaAngleDoubleLeft, FaAngleDoubleRight, FaArrowLeft, FaArchive, FaEye, FaVolumeMute, FaChevronDown } from "react-icons/fa";
import { useAppDispatch, useAppSelector } from "../../store/hooks";
import { useModal } from "../../contexts/ModalContext";
import { useSidebar } from "../../contexts/SidebarContext";
import Modal from "src/components/molecules/Modal";
import { Chat, Character } from "../../types";
import { cn } from "../../utils/cn";
import { CharacterAvatar, getInitials } from "src/components/molecules/CharacterAvatar";
import { Button } from "src/components/atoms/button";
import { Input } from "src/components/atoms/input";
import { Textarea } from "src/components/atoms/textarea";
import { SegmentedControl } from "src/components/molecules/SegmentedControl";
import { Tooltip, TooltipTrigger, TooltipContent } from "src/components/atoms/tooltip";
import Logo from "src/components/atoms/Logo";
import { useColorTheme } from "../../hooks/useColorTheme";
import { stripLeakedBase64 } from "../../features/ai/utils/apiUtils";
import { isNsfwCharacter } from "../../features/character/contentRating";
import { hasUnseenStatus } from "../../features/character/statusUpdates";
import { lastPreview, restoredChatTitle, splitArchived, unreadCount } from "../../features/chat/chatList";
import { TAB_BAR_HEIGHT, usePhoneShell } from "../../hooks/usePhoneShell";
import Welcome, { selectFirstRun } from "src/components/organisms/Welcome";
import { MdOutlineAddComment, MdOutlineDonutLarge, MdOutlineStarBorder, MdMoreHoriz } from "react-icons/md";
import { sectionOf } from "./NavRail";
import { DESKTOP_QUERY, useMediaQuery } from "../../hooks/useMediaQuery";
import { DropdownMenu, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuTrigger } from "src/components/molecules/dropdown-menu";
import { useCurrentWorld, useWorldChats, useWorldCharacters, useWorldPrefs } from "src/hooks/useWorld";
import { worldThreads } from "src/features/world/worldTalk";
import { WorldSwitcher } from "src/components/molecules/WorldSwitcher";

const formatChatTime = (timestamp?: number) => {
  if (!timestamp) return "";
  const date = new Date(timestamp);
  const isToday = date.toDateString() === new Date().toDateString();
  return isToday
    ? date.toLocaleTimeString([], { hour: "numeric", minute: "2-digit" })
    : date.toLocaleDateString([], { month: "short", day: "numeric" });
};

// The snippet row is a single-line CSS `truncate` (clipped by rendered pixel
// width, not character count), so the match has to land near the start of the
// snippet string or it gets clipped away before it's ever visible. Keep the
// leading context short; the trailing context can be long since it just gets
// truncated off harmlessly.
const SNIPPET_BEFORE = 14;
const SNIPPET_AFTER = 60;
const escapeRegExp = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");

// Highlights every case-insensitive occurrence of `query` inside `text`.
const HighlightedText = ({ text, query }: { text: string; query: string }) => {
  if (!query.trim()) return <>{text}</>;
  const parts = text.split(new RegExp(`(${escapeRegExp(query)})`, "gi"));
  return (
    <>
      {parts.map((part, i) =>
        part.toLowerCase() === query.toLowerCase() ? (
          <mark key={i} className="bg-primary/25 text-foreground rounded-sm">{part}</mark>
        ) : (
          <React.Fragment key={i}>{part}</React.Fragment>
        )
      )}
    </>
  );
};

// Finds the first message whose text contains `query` (case-insensitive) and
// returns a short window of context around the match, WhatsApp-search style.
// How many messages in the chat contain `query` (#294), shown beside the
// snippet so a chat with many matches stands out.
const countMatches = (chat: Chat, query: string): number => {
  const q = query.toLowerCase();
  let n = 0;
  for (const msg of chat.content || []) if ((msg.txt || "").toLowerCase().includes(q)) n++;
  return n;
};

const findMessageSnippet = (chat: Chat, query: string): string | undefined => {
  const q = query.toLowerCase();
  for (const msg of chat.content || []) {
    const text = stripLeakedBase64(msg.txt || "").trim();
    if (!text) continue;
    const idx = text.toLowerCase().indexOf(q);
    if (idx === -1) continue;
    const start = Math.max(0, idx - SNIPPET_BEFORE);
    const end = Math.min(text.length, idx + q.length + SNIPPET_AFTER);
    // A voice note (#44) says so, like WhatsApp's "🎤 Voice message".
    return `${msg.isVoiceNote ? "🎤 Voice message: " : ""}${start > 0 ? "…" : ""}${text.slice(start, end)}${end < text.length ? "…" : ""}`;
  }
  return undefined;
};

const Sidebar = () => {
  const dispatch = useAppDispatch();
  const navigate = useNavigate();
  const location = useLocation();
  const { showConfirm } = useModal();
  const { isOpen, close, collapsed, toggleCollapsed } = useSidebar();
  const { is } = useColorTheme();
  const neumorphic = is("neumorphic");
  const terminal = is("terminal");
  // The phone-style shell (#114): on "/" the chat list is the home screen,
  // full width above the tab bar, with WhatsApp's title row and a new-chat
  // button in the corner; statuses move to the Updates tab.
  const shell = usePhoneShell();
  const home = shell && location.pathname === "/";
  const firstRun = useAppSelector(selectFirstRun);
  // #150: the rail does the collapsed sidebar's job everywhere but the
  // terminal theme, which keeps its own collapsible sidebar; and on desktop
  // the list only shows in the Chats section.
  const railCollapsed = collapsed && terminal;
  const outsideChats = !terminal && sectionOf(location.pathname) !== "chats";
  // Outside Chats on desktop the list isn't shown at all, so it isn't
  // rendered either (a hidden copy would still be found by screen readers'
  // find and by tests).
  const desktop = useMediaQuery(DESKTOP_QUERY);
  const listHidden = outsideChats && desktop;

  const activeChatId = useMemo(() => {
    const match = location.pathname.match(/^\/chat\/(\d+)/);
    return match ? Number(match[1]) : null;
  }, [location.pathname]);

  const chats = useWorldChats();
  const pendingFollowups = useAppSelector((state) => state.chat.pendingFollowups);
  const characters = useAppSelector((state) => state.character.characters);
  // The new-chat picker offers only people in the world on screen (#143).
  const worldCharacters = useWorldCharacters();
  const { worlds, currentWorldId, name: worldTitle } = useCurrentWorld();
  const [worldPrefs] = useWorldPrefs(currentWorldId);
  const peekThreads = useMemo(() => (worldPrefs.peek ? worldThreads(characters, worlds, currentWorldId).length : 0), [worldPrefs.peek, characters, worlds, currentWorldId]);
  const showNsfwCharacters = useAppSelector((state) => state.settings.showNsfwCharacters);
  const activePersona = useAppSelector(selectActivePersona);
  const personaName = activePersona?.name?.trim();
  const [isNewChatModalOpen, setIsNewChatModalOpen] = useState(false);
  const [search, setSearch] = useState("");
  const [characterSearch, setCharacterSearch] = useState("");
  // Room Creator (Phase 12) - lives inside the same "New chat" modal rather
  // than a separate flow, since picking who to talk to is the one thing
  // both a 1:1 chat and a group room start with.
  const [newChatMode, setNewChatMode] = useState<"single" | "group">("single");
  const [selectedCharacterIds, setSelectedCharacterIds] = useState<number[]>([]);
  const [roomName, setRoomName] = useState("");
  const [roomScenario, setRoomScenario] = useState("");
  // A group of theirs (#202): you're not in it; they talk up to this many messages a time.
  const [theirsOnly, setTheirsOnly] = useState(false);
  const [theirLimit, setTheirLimit] = useState(DEFAULT_LIMIT);
  const [creatingRoom, setCreatingRoom] = useState(false);

  const resetNewChatModal = () => {
    setCharacterSearch("");
    setNewChatMode("single");
    setSelectedCharacterIds([]);
    setRoomName("");
    setRoomScenario("");
    setTheirsOnly(false);
    setTheirLimit(DEFAULT_LIMIT);
  };

  const toggleCharacterSelection = (id: number) => {
    setSelectedCharacterIds((prev) => (prev.includes(id) ? prev.filter((cid) => cid !== id) : [...prev, id]));
  };

  useEffect(() => {
    dispatch(fetchChats());
    dispatch(fetchCharacters());
  }, [dispatch]);

  // The drawer's own links close it, but navigation can also come from
  // back/forward, a link elsewhere on the page or a keyboard shortcut - and
  // the open drawer would then cover the new page. The key alone isn't
  // enough: history entries made outside the router (a plain hash change)
  // all share the key "default", so the path is watched too.
  useEffect(() => {
    close();
  }, [location.pathname, location.search, location.key, close]);

  const handleDeleteChat = useCallback(async (chatId: number) => {
    const confirmed = await showConfirm("Delete Chat", "Are you sure you want to delete this chat?");
    if (confirmed) {
      dispatch(deleteChat(chatId));
      // Home only when the chat being deleted is the one that's open.
      if (location.pathname === `/chat/${chatId}`) navigate("/");
      close();
    }
  }, [dispatch, navigate, showConfirm, close, location.pathname]);

  const handleTogglePin = useCallback((chatId: number, pinned: boolean) => {
    dispatch(updateChatPinned({ chatId, pinned: !pinned }));
  }, [dispatch]);
  // A WhatsApp chat list (#115): mute and archive from a row's menu.
  const handleToggleMute = useCallback((chatId: number, muted: boolean) => {
    dispatch(updateChatOptions({ chatId, patch: { muted: !muted || undefined } }));
  }, [dispatch]);
  // Unarchiving takes a free name if a chat in this world's list has taken
  // its own meanwhile (restoredChatTitle).
  const handleToggleArchive = useCallback((chatId: number, archived: boolean) => {
    const chat = chats.find((c) => c.id === chatId);
    const title = archived && chat ? restoredChatTitle(chat, chats) : undefined;
    dispatch(updateChatOptions({ chatId, patch: { archived: !archived || undefined, ...(title && title !== chat?.title ? { title } : {}) } }));
  }, [dispatch, chats]);
  const [showArchived, setShowArchived] = useState(false);

  const handleCharacterClick = useCallback(async (characterId: number, characterName: string) => {
    // The character's own 1:1 chat specifically - not just any room they
    // happen to be a member of - so this always resumes/creates the same
    // one-on-one conversation a tap on their card has always opened.
    // An archived chat is put away: starting a chat with them begins a new one.
    const existingChat = chats.find((chat: Chat) => chat.characterIds?.length === 1 && chat.characterIds[0] === characterId && !chat.archived);
    if (existingChat) {
      navigate(`/chat/${existingChat.id}`);
    } else {
      const result = await dispatch(addChat({ title: characterName, characterIds: [characterId] }));
      if (result.payload && (result.payload as Chat).id) {
        navigate(`/chat/${(result.payload as Chat).id}`);
      }
    }
    close();
  }, [chats, dispatch, navigate, close]);

  const handleCreateRoom = async () => {
    if (selectedCharacterIds.length < 2 || creatingRoom) return;
    setCreatingRoom(true);
    try {
      const selectedChars = selectedCharacterIds
        .map((id) => characters.find((c) => c.id === id))
        .filter((c): c is Character => Boolean(c));
      const title = roomName.trim() || selectedChars.map((c) => c.name).join(", ");
      const result = await dispatch(addChat({
        title,
        characterIds: selectedCharacterIds,
        // The group's scene, shared by every member (in the system prompt).
        scenario: roomScenario.trim() || undefined,
      }));
      if (result.payload && (result.payload as Chat).id) {
        if (theirsOnly) await dispatch(updateChatOptions({ chatId: (result.payload as Chat).id, patch: { theirs: { limit: theirLimit } } }));
        navigate(`/chat/${(result.payload as Chat).id}`);
      }
      setIsNewChatModalOpen(false);
      resetNewChatModal();
      close();
    } finally {
      setCreatingRoom(false);
    }
  };

  const fileInputRef = React.useRef<HTMLInputElement>(null);

  const handleImportClick = () => {
    fileInputRef.current?.click();
  };

  const handleFileChange = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    if (!file) return;

    const reader = new FileReader();
    reader.onload = async (e) => {
      try {
        const chatData = JSON.parse(e.target?.result as string);
        const result = await dispatch(importChat(chatData)).unwrap();
        if (result && result.id) {
          navigate(`/chat/${result.id}`);
          close();
        }
      } catch (error) {
        console.error("Failed to import chat:", error);
        alert("Failed to import chat. Invalid file.");
      }
    };
    reader.readAsText(file);
    event.target.value = '';
  };

  const filteredChats = useMemo(() => {
    const q = search.trim();
    if (!q) return chats.map((chat) => ({ chat, snippet: undefined as string | undefined, matches: undefined as number | undefined }));

    const lowerQ = q.toLowerCase();
    const results: { chat: Chat; snippet: string | undefined; matches: number | undefined }[] = [];
    for (const chat of chats) {
      // Any member's name counts as a match, not just the primary one - a
      // group room should be findable by any of its participants.
      const memberNames = (chat.characterIds || []).map((id) => characters.find((c) => c.id === id)?.name).filter(Boolean) as string[];
      const titleMatches = chat.title.toLowerCase().includes(lowerQ) || memberNames.some((name) => name.toLowerCase().includes(lowerQ));
      const snippet = titleMatches ? undefined : findMessageSnippet(chat, q);
      if (titleMatches || snippet) {
        results.push({ chat, snippet, matches: snippet ? countMatches(chat, q) : undefined });
      }
    }
    return results;
  }, [chats, characters, search]);

  const { shown: listedItems, archived: archivedItems } = useMemo(() => splitArchived(filteredChats, Boolean(search.trim())), [filteredChats, search]);
  const viewingArchived = showArchived && archivedItems.length > 0 && !search.trim();
  // WhatsApp's filter chips on the home screen (#114): all, unread, groups.
  const [listFilter, setListFilter] = useState<"all" | "unread" | "groups">("all");
  const filterOn = !terminal && !viewingArchived ? listFilter : "all";
  // Latest conversation first, as in a messaging app (pinned ones stay above).
  const visibleItems = byLastActivity((viewingArchived ? archivedItems : listedItems).filter((i) =>
    filterOn === "unread" ? unreadCount(i.chat) > 0 : filterOn === "groups" ? (i.chat.characterIds?.length || 0) > 1 : true
  ));
  const pinnedItems = useMemo(() => visibleItems.filter((i) => i.chat.pinned), [visibleItems]);
  const unpinnedItems = useMemo(() => visibleItems.filter((i) => !i.chat.pinned), [visibleItems]);
  const archivedUnread = archivedItems.filter((i) => unreadCount(i.chat) > 0).length;

  // The new-chat picker honors the gallery's "Show NSFW" switch; the chat
  // list above still resolves every chat's character regardless.
  const filteredCharacters = useMemo(() => {
    const visible = showNsfwCharacters ? worldCharacters : worldCharacters.filter((c: Character) => !isNsfwCharacter(c));
    const q = characterSearch.trim().toLowerCase();
    if (!q) return visible;
    return visible.filter((c: Character) =>
      c.name.toLowerCase().includes(q) || (c.description || "").toLowerCase().includes(q)
    );
  }, [worldCharacters, characterSearch, showNsfwCharacters]);

  return (
    <>
      {/* Sidebar - docked from lg (1024px) up, an off-canvas drawer below
          that. Docking it from md (768px) left a tablet's chat header so
          little room that the title shrank to "A.." under a row of icons. */}
      {!listHidden && <aside
        className={cn(
          "fixed z-50 top-0 left-0 w-[300px] h-full flex flex-col transition-[transform,width] duration-200 transform lg:relative lg:translate-x-0",
          // #150: the canvas's chat list column - the surface colour, 340 px
          // beside the rail. Neumorphic sits flush with the page; terminal
          // keeps its own 300 px sidebar.
          neumorphic ? "bg-background" : "bg-surface border-r border-border",
          !terminal && "lg:w-[340px]",
          railCollapsed && "lg:w-[76px]",
          isOpen ? "translate-x-0" : "-translate-x-full",
          home && "!fixed !inset-x-0 !top-0 !w-full !h-auto !translate-x-0 z-30 border-r-0"
        )}
        style={home ? { bottom: TAB_BAR_HEIGHT } : undefined}
        aria-label="Sidebar"
        data-home={home ? "true" : undefined}
      >
        {home && (
          <div className="h-[60px] px-4 flex items-center gap-1 flex-shrink-0" data-slot="home-title">
            {/* The world switcher stands in the title row (#143). */}
            <h1 className="sr-only">Kindred</h1>
            <div className="flex-1 min-w-0"><WorldSwitcher variant="title" /></div>
            <Link to="/starred" title="Starred messages" aria-label="Starred messages" className="flex h-10 w-10 items-center justify-center rounded-full text-muted-foreground hover:bg-raised">
              <MdOutlineStarBorder size={22} />
            </Link>
            <Button onClick={handleImportClick} variant="ghost" size="icon" title="Import chat" aria-label="Import chat" className="h-10 w-10 rounded-full text-muted-foreground">
              <FaFileImport size={16} />
            </Button>
            {/* Settings live behind your avatar on phones (#150). */}
            <Link to="/settings/profile" aria-label="Your profile" title="Your profile and settings" className="ml-1 rounded-full">
              <CharacterAvatar name={personaName || "You"} imageSrc={activePersona?.avatar} size={32} />
            </Link>
          </div>
        )}

        {terminal ? (
          <>
            {/* Logo header - h-[60px] to match Header.tsx so the border-b seam lines up */}
            <div className={cn("h-[60px] px-4 flex items-center gap-3 border-b border-border/40 flex-shrink-0", railCollapsed && "lg:px-2.5")}>
              <Logo size={34} className="shadow-[0_6px_18px_rgb(var(--primary)/0.35)] rounded-full flex-shrink-0" />
              <div className={cn("leading-tight flex-1 min-w-0", railCollapsed && "lg:hidden")}>
                <div className="font-bold text-[12px] text-foreground truncate">kindred@local</div>
                <div className="text-[10px] text-muted-foreground truncate lowercase"># session: {personaName || "guest"}</div>
              </div>
              {/* Desktop-only collapse toggle - mobile relies on the
                  overlay/Header hamburger instead, so this never shows there. */}
              <Tooltip>
                <TooltipTrigger asChild>
                  <Button
                    onClick={toggleCollapsed}
                    variant="ghost"
                    size="icon"
                    aria-label={collapsed ? "Expand sidebar" : "Collapse sidebar"}
                    className="hidden lg:inline-flex h-auto w-auto p-1.5 rounded-lg text-subtle hover:text-foreground flex-shrink-0"
                  >
                    {collapsed ? <FaAngleDoubleRight size={13} /> : <FaAngleDoubleLeft size={13} />}
                  </Button>
                </TooltipTrigger>
                <TooltipContent side="right">{collapsed ? "Expand sidebar" : "Collapse sidebar"}</TooltipContent>
              </Tooltip>
            </div>
            <div className={cn("px-4 pt-4 pb-2.5 flex gap-2 flex-shrink-0", railCollapsed && "lg:px-2.5 lg:justify-center")}>
              <Button
                onClick={() => setIsNewChatModalOpen(true)}
                variant="outline"
                title="New chat"
                aria-label="New chat"
                className={cn("flex-1 h-auto py-[9px] text-[12px] border-border-bright text-foreground normal-case", railCollapsed && "lg:flex-none lg:px-[9px]")}
              >
                {railCollapsed ? "[+]" : "[+] new_chat.sh"}
              </Button>
              <Button onClick={handleImportClick} variant="outline" title="Import chat" aria-label="Import chat" className={cn("h-auto py-[9px] px-3 text-[12px] flex-shrink-0", railCollapsed && "lg:hidden")}>
                import
              </Button>
            </div>
          </>
        ) : !home && (
          // #150: the canvas's "Chats" header - new chat, and a menu for the
          // rarer things that used to crowd the top of the sidebar.
          <div className="flex items-center gap-1 pl-5 pr-3 pt-4 pb-2 flex-shrink-0" data-slot="list-title">
            <h2 className="flex-1 text-[20px] font-bold leading-[26px] tracking-tight text-foreground">Chats</h2>
            <Button onClick={() => setIsNewChatModalOpen(true)} variant="ghost" size="icon" title="New chat" aria-label="New chat" className="h-10 w-10 rounded-[10px] text-muted-foreground hover:bg-raised hover:text-foreground">
              <MdOutlineAddComment size={20} />
            </Button>
            <DropdownMenu>
              <DropdownMenuTrigger asChild>
                <Button variant="ghost" size="icon" title="More" aria-label="More chat list options" className="h-10 w-10 rounded-[10px] text-muted-foreground hover:bg-raised hover:text-foreground">
                  <MdMoreHoriz size={22} />
                </Button>
              </DropdownMenuTrigger>
              <DropdownMenuContent align="end" className="w-56">
                <DropdownMenuItem onSelect={() => { navigate("/starred"); close(); }} className="gap-3"><MdOutlineStarBorder size={17} /> Starred messages</DropdownMenuItem>
                <DropdownMenuItem onSelect={() => { navigate("/updates"); close(); }} className="gap-3"><MdOutlineDonutLarge size={16} /> Updates</DropdownMenuItem>
                <DropdownMenuSeparator />
                <DropdownMenuItem onSelect={handleImportClick} className="gap-3"><FaFileImport size={14} /> Import chat</DropdownMenuItem>
              </DropdownMenuContent>
            </DropdownMenu>
          </div>
        )}
        <input
          type="file"
          ref={fileInputRef}
          onChange={handleFileChange}
          accept=".json"
          style={{ display: "none" }}
        />

        {/* Search - dropped from the collapsed rail; expand to search again */}
        <div className={cn("flex-shrink-0", terminal ? "px-4 pb-3.5" : "px-4 pt-1 pb-3", railCollapsed && "lg:hidden")}>
          {terminal ? (
            <div className="flex items-center gap-2 border border-border px-2.5 text-[12px] focus-within:border-ring">
              <span className="text-muted-foreground flex-none">grep&gt;</span>
              <input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="search chats..."
                aria-label="Search chats and messages"
                className="flex-1 min-w-0 bg-transparent outline-none py-[7px] text-foreground placeholder:text-subtle"
              />
            </div>
          ) : (
            <div className="relative">
              <FaSearch size={13} className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-subtle" />
              <Input
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search chats and messages"
                aria-label="Search chats and messages"
                className="h-10 pl-9 text-[14px] rounded-[10px] bg-sunken border-0 shadow-none"
              />
            </div>
          )}
        </div>

        {!terminal && !search.trim() && !viewingArchived && (
          <div role="group" aria-label="Filter chats" className="px-4 pb-3 flex gap-1.5 flex-shrink-0">
            {(["all", "unread", "groups"] as const).map((f) => {
              const unreadChats = listedItems.filter((i) => unreadCount(i.chat) > 0).length;
              return (
                <button
                  key={f}
                  type="button"
                  aria-pressed={listFilter === f}
                  onClick={() => setListFilter(f)}
                  data-hit
                  className={cn("h-[30px] px-3.5 rounded-full text-[13px] font-semibold transition-colors", listFilter === f ? "bg-primary/[0.14] text-foreground ring-1 ring-inset ring-primary/40" : "bg-raised text-muted-foreground ring-1 ring-inset ring-border hover:text-foreground")}
                >
                  {f === "all" ? "All" : f === "unread" ? <>Unread{unreadChats > 0 && <span aria-hidden> · {unreadChats}</span>}</> : "Groups"}
                </button>
              );
            })}
          </div>
        )}

        {/* Chat list */}
        <div className={cn("flex-1 overflow-y-auto pb-2.5", terminal ? "px-2" : "px-2", railCollapsed && "lg:px-1.5")}>
          {/* Someone new, where this list is the home screen (#293); room is
              left under it for the new-chat button. */}
          {home && firstRun && !search.trim() && (
            <div className="flex flex-col items-center gap-4 px-4 pt-6 pb-24 text-center text-muted-foreground"><Welcome /></div>
          )}
          {!terminal && !search.trim() && !viewingArchived && <AwayCard />}
          {!terminal && !search.trim() && !viewingArchived && !railCollapsed && <WorldPulse onNavigate={close} />}
          {/* Peek (#145): their own texts, when it's on for this world. */}
          {!search.trim() && !viewingArchived && peekThreads > 0 && (
            <Link to="/peek" onClick={close} className={cn("w-full flex items-center gap-3 px-3 py-2 text-[14px] text-foreground hover:bg-raised rounded-xl", railCollapsed && "lg:hidden")} aria-label={`Peek, ${peekThreads} ${peekThreads === 1 ? "thread" : "threads"}`}>
              <FaEye size={14} className="text-subtle w-12" />
              <span className="flex-1 text-left font-semibold">Peek</span>
              <span className="text-[12px] text-subtle">{peekThreads}</span>
            </Link>
          )}
          {/* Archived chats (#115): one row at the top opens them. */}
          {!search.trim() && archivedItems.length > 0 && (
            viewingArchived ? (
              <button type="button" onClick={() => setShowArchived(false)} className={cn("w-full flex items-center gap-3 px-3 py-2.5 text-[14px] font-semibold text-foreground hover:bg-raised rounded-xl", railCollapsed && "lg:hidden")} aria-label="Back to chats">
                <FaArrowLeft size={12} className="text-subtle" />
                Archived
              </button>
            ) : (
              <button type="button" onClick={() => setShowArchived(true)} className={cn("w-full flex items-center gap-3 px-3 py-2 text-[14px] text-foreground hover:bg-raised rounded-xl", railCollapsed && "lg:hidden")} aria-label={`Archived, ${archivedItems.length} ${archivedItems.length === 1 ? "chat" : "chats"}`}>
                <FaArchive size={14} className="text-subtle w-12" />
                <span className="flex-1 text-left font-semibold">Archived</span>
                <span className={cn("text-[12px]", archivedUnread > 0 ? "font-semibold text-primary-text" : "text-subtle")}>{archivedUnread > 0 ? archivedUnread : archivedItems.length}</span>
              </button>
            )
          )}
          {search.trim() && filteredChats.length === 0 ? (
            <p className={cn("text-center text-subtle text-[12.5px] px-3 py-6", railCollapsed && "lg:hidden")}>No chats or messages match "{search.trim()}".</p>
          ) : terminal ? (
            <>
              {pinnedItems.length > 0 && (
                <>
                  <div className={cn("px-3 pt-2 pb-1.5", railCollapsed && "lg:hidden")}>
                    <span className="normal-case tracking-normal font-normal text-[10px] text-muted-foreground"># pinned</span>
                  </div>
                  <ChatList items={pinnedItems} characters={characters} onDeleteChat={handleDeleteChat} onTogglePin={handleTogglePin} onToggleMute={handleToggleMute} onToggleArchive={handleToggleArchive} onNavigate={close} query={search.trim()} activeChatId={activeChatId} pendingFollowups={pendingFollowups} collapsed={railCollapsed} />
                </>
              )}
              {unpinnedItems.length > 0 && (
                <>
                  <div className={cn("px-3 pt-2 pb-1.5", railCollapsed && "lg:hidden")}>
                    <span className="normal-case tracking-normal font-normal text-[10px] text-muted-foreground"># ls ~/chats -lt</span>
                  </div>
                  <ChatList items={unpinnedItems} characters={characters} onDeleteChat={handleDeleteChat} onTogglePin={handleTogglePin} onToggleMute={handleToggleMute} onToggleArchive={handleToggleArchive} onNavigate={close} query={search.trim()} activeChatId={activeChatId} pendingFollowups={pendingFollowups} collapsed={railCollapsed} />
                </>
              )}
            </>
          ) : (
            // One list, pinned chats first (each marked with a pin), as on
            // the canvas - no section headings.
            <ChatList items={[...pinnedItems, ...unpinnedItems]} characters={characters} onDeleteChat={handleDeleteChat} onTogglePin={handleTogglePin} onToggleMute={handleToggleMute} onToggleArchive={handleToggleArchive} onNavigate={close} query={search.trim()} activeChatId={activeChatId} pendingFollowups={pendingFollowups} collapsed={false} />
          )}
        </div>

        {home ? (
          <Button
            onClick={() => setIsNewChatModalOpen(true)}
            title="New chat"
            aria-label="New chat"
            data-slot="new-chat-fab"
            className="absolute right-4 bottom-4 h-14 w-14 rounded-2xl p-0 shadow-popover"
          >
            <MdOutlineAddComment size={24} />
          </Button>
        ) : terminal ? (
          <Link
            to="/settings/profile"
            onClick={close}
            title={railCollapsed ? `whoami: ${personaName || "guest"}` : undefined}
            className={cn(
              "flex-shrink-0 mx-4 mb-4 mt-2 flex items-center gap-2.5 p-2.5 border border-border hover:border-border-bright transition-colors",
              railCollapsed && "lg:mx-2.5 lg:justify-center lg:px-2.5"
            )}
          >
            <CharacterAvatar
              name={personaName}
              imageSrc={activePersona?.avatar}
              size={24}
              className="rounded-none border border-border-bright text-[10px] font-extrabold"
            />
            <div className={cn("flex-1 min-w-0 leading-tight", railCollapsed && "lg:hidden")}>
              <div className="text-[11px] font-bold text-foreground truncate lowercase">whoami: {personaName || "guest"}</div>
              <div className="text-[10px] text-muted-foreground truncate mt-0.5"># {activePersona?.bio?.trim() || "set up your name and bio"}</div>
            </div>
          </Link>
        ) : null}
      </aside>}

      {/* Mobile Overlay */}
      <AnimatePresence>
        {isOpen && (
          <motion.div
            className="fixed inset-0 bg-black z-40 lg:hidden"
            onClick={close}
            initial={{ opacity: 0 }}
            animate={{ opacity: 0.5 }}
            exit={{ opacity: 0 }}
            transition={{ duration: 0.2 }}
          />
        )}
      </AnimatePresence>

      {/* New Chat Modal - also the Room Creator (Phase 12), toggled into
          "group" mode below rather than a separate flow */}
      <Modal
        isOpen={isNewChatModalOpen}
        onClose={() => {
          setIsNewChatModalOpen(false);
          resetNewChatModal();
        }}
        title={newChatMode === "group" ? "New group" : "New chat"}
        subtitle={newChatMode === "group" ? `${selectedCharacterIds.length} of up to 6 selected` : "Who do you want to talk to?"}
      >
        {worldCharacters.length === 0 ? (
          <div className="text-center py-4">
            <p className="text-muted-foreground mb-3">No characters available yet.</p>
            <Button
              onClick={() => {
                setIsNewChatModalOpen(false);
                navigate("/characters/quick");
              }}
              variant="default"
              size="sm"
            >
              <FaPlus size={11} />
              <span>Create a character</span>
            </Button>
          </div>
        ) : (
          <div className="flex flex-col gap-2">
            {worldCharacters.length > 1 && (
              <SegmentedControl
                value={newChatMode}
                onChange={(v) => {
                  setNewChatMode(v as "single" | "group");
                  setSelectedCharacterIds([]);
                }}
                options={[
                  { value: "single", label: "Chat" },
                  { value: "group", label: <span className="inline-flex items-center gap-1.5"><FaUsers size={11} /> Group</span> },
                ]}
                className="w-full [&>*]:flex-1"
              />
            )}
            <div className="relative">
              <FaSearch size={12} className="pointer-events-none absolute left-4 top-1/2 -translate-y-1/2 text-subtle" />
              <Input
                value={characterSearch}
                onChange={(e) => setCharacterSearch(e.target.value)}
                placeholder="Search characters"
                aria-label="Search your cast"
                className="h-11 rounded-full bg-raised pl-9 text-[14px] shadow-none"
                autoFocus
              />
            </div>
            {/* Who's picked for the group, each removable (#155). */}
            {newChatMode === "group" && selectedCharacterIds.length > 0 && (
              <div className="flex gap-3.5 overflow-x-auto py-1">
                {worldCharacters.filter((c) => selectedCharacterIds.includes(c.id)).map((c) => (
                  <div key={c.id} className="relative flex flex-none flex-col items-center gap-1">
                    <CharacterAvatar name={c.name} accent={c.accent} imageSrc={avatarOf(c)} size={52} />
                    <span className="max-w-[60px] truncate text-[12px] text-foreground">{c.name}</span>
                    <button type="button" aria-label={`Remove ${c.name}`} onClick={() => toggleCharacterSelection(c.id)} className="absolute -right-1 -top-0.5 grid h-[22px] w-[22px] place-items-center rounded-full bg-subtle text-background ring-2 ring-popover"><FaTimes size={9} /></button>
                  </div>
                ))}
              </div>
            )}
            {filteredCharacters.length === 0 ? (
              <p className="text-muted-foreground text-center py-4 text-sm">No characters match "{characterSearch.trim()}".</p>
            ) : (
              <div className="flex max-h-[320px] flex-col overflow-y-auto">
                <span className="px-3 pb-1 pt-2 text-[11.5px] font-bold uppercase tracking-[0.06em] text-subtle">In {worldTitle}</span>
                {filteredCharacters.map((char: Character) => {
                  const isSelected = selectedCharacterIds.includes(char.id);
                  return (
                    <button
                      key={char.id}
                      type="button"
                      onClick={() => {
                        if (newChatMode === "group") {
                          toggleCharacterSelection(char.id);
                          return;
                        }
                        setIsNewChatModalOpen(false);
                        resetNewChatModal();
                        handleCharacterClick(char.id, char.name);
                      }}
                      aria-pressed={newChatMode === "group" ? isSelected : undefined}
                      className="flex min-h-16 w-full items-center gap-3 rounded-xl px-3 py-2 text-left hover:bg-raised"
                    >
                      <CharacterAvatar name={char.name} accent={char.accent} imageSrc={avatarOf(char)} size={48} />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-[15px] font-semibold text-foreground">{char.name}</span>
                        <span className="block truncate text-[12.5px] text-subtle">{[char.relationship, char.description].filter(Boolean).join(" · ")}</span>
                      </span>
                      {newChatMode === "group" && (
                        <span className={cn("grid h-6 w-6 flex-none place-items-center rounded-full", isSelected ? "bg-primary text-primary-foreground" : "ring-2 ring-inset ring-border-strong")}>
                          {isSelected && <FaCheck size={10} />}
                        </span>
                      )}
                    </button>
                  );
                })}
                <button type="button" onClick={() => { setIsNewChatModalOpen(false); navigate("/characters/quick"); }} className="flex min-h-16 w-full items-center gap-3 rounded-xl px-3 py-2 text-left hover:bg-raised">
                  <span className="grid h-12 w-12 flex-none place-items-center rounded-full bg-primary/15 text-primary-text"><FaPlus size={15} /></span>
                  <span className="min-w-0 flex-1">
                    <span className="block text-[15px] font-semibold text-foreground">New character</span>
                    <span className="block text-[12.5px] text-subtle">{newChatMode === "group" ? "Create someone to add" : "Describe them in a line"}</span>
                  </span>
                </button>
              </div>
            )}

            {newChatMode === "group" && selectedCharacterIds.length >= 2 && (
              <div className="flex flex-col gap-2.5 pt-3 mt-1 border-t border-border/40">
                <Input
                  value={roomName}
                  onChange={(e) => setRoomName(e.target.value)}
                  placeholder={worldCharacters.filter((c) => selectedCharacterIds.includes(c.id)).map((c) => c.name).join(", ")}
                  aria-label="Room name"
                  className="text-[13px] bg-background border-border/10 shadow-none"
                />
                <Textarea
                  value={roomScenario}
                  onChange={(e) => setRoomScenario(e.target.value)}
                  placeholder="Scenario / scene setting (optional) - shared context every character in the room will see"
                  aria-label="Room scenario"
                  className="min-h-[64px] text-[13px] bg-background border-border/10 shadow-none resize-none"
                />
                <label className="flex items-center justify-between gap-3 text-[13px] text-foreground">
                  <span>Just them: you're not in it, you read along</span>
                  <input type="checkbox" checked={theirsOnly} onChange={(e) => setTheirsOnly(e.target.checked)} aria-label="Just them, you're not in it" />
                </label>
                {theirsOnly && (
                  <label className="flex items-center justify-between gap-3 text-[13px] text-muted-foreground">
                    <span>Messages each time they talk</span>
                    <select value={theirLimit} onChange={(e) => setTheirLimit(Number(e.target.value))} aria-label="Messages each time they talk" className="h-8 rounded-md border border-input bg-background px-2 text-foreground">
                      {THEIR_LIMITS.map((n) => <option key={n} value={n}>{n}</option>)}
                    </select>
                  </label>
                )}
                <Button
                  onClick={handleCreateRoom}
                  disabled={creatingRoom}
                  variant="default"
                  className="h-auto py-2.5 text-[13.5px] font-semibold"
                >
                  <FaUsers size={12} />
                  {creatingRoom ? "Creating..." : `Create Room (${selectedCharacterIds.length})`}
                </Button>
              </div>
            )}
            {newChatMode === "group" && selectedCharacterIds.length === 1 && (
              <p className="text-xs text-subtle text-center pt-1">Pick at least one more character to start a group chat.</p>
            )}
          </div>
        )}
      </Modal>
    </>
  );
};

// One row's menu (#115, #150): pin, mute, archive and delete. With a mouse
// it opens from a chevron that shows on hover; on a touch screen the row is
// long-pressed instead, with no permanent chevron, as on the canvas.
const RowMenu = ({ chat, open, onOpenChange, onTogglePin, onToggleMute, onToggleArchive, onDeleteChat, className }: { chat: Chat; open: boolean; onOpenChange: (open: boolean) => void; onTogglePin: (id: number, pinned: boolean) => void; onToggleMute: (id: number, muted: boolean) => void; onToggleArchive: (id: number, archived: boolean) => void; onDeleteChat: (id: number) => void; className?: string }) => (
  <DropdownMenu open={open} onOpenChange={onOpenChange}>
    <DropdownMenuTrigger asChild>
      <Button
        // Inside the row's link: neither open the chat nor close the drawer.
        onClick={(e) => { e.preventDefault(); e.stopPropagation(); }}
        variant="ghost"
        size="icon"
        className={className}
        title="Chat options"
        aria-label={`Chat options for ${chat.title}`}
      >
        <FaChevronDown size={11} />
      </Button>
    </DropdownMenuTrigger>
    <DropdownMenuContent align="end" onClick={(e) => e.stopPropagation()}>
      <DropdownMenuItem onSelect={() => onTogglePin(chat.id, Boolean(chat.pinned))}>{chat.pinned ? "Unpin chat" : "Pin chat"}</DropdownMenuItem>
      <DropdownMenuItem onSelect={() => onToggleMute(chat.id, Boolean(chat.muted))}>{chat.muted ? "Unmute" : "Mute"}</DropdownMenuItem>
      <DropdownMenuItem onSelect={() => onToggleArchive(chat.id, Boolean(chat.archived))}>{chat.archived ? "Unarchive chat" : "Archive chat"}</DropdownMenuItem>
      <DropdownMenuSeparator />
      <DropdownMenuItem onSelect={() => onDeleteChat(chat.id)} className="text-destructive focus:text-destructive">Delete chat</DropdownMenuItem>
    </DropdownMenuContent>
  </DropdownMenu>
);

const ChatList = ({ items, characters, onDeleteChat, onTogglePin, onToggleMute, onToggleArchive, onNavigate, query, activeChatId, pendingFollowups, collapsed }: { items: { chat: Chat; snippet?: string; matches?: number }[], characters: Character[], onDeleteChat: (id: number) => void, onTogglePin: (id: number, pinned: boolean) => void, onToggleMute: (id: number, muted: boolean) => void, onToggleArchive: (id: number, archived: boolean) => void, onNavigate: () => void, query: string, activeChatId: number | null, pendingFollowups: Record<number, number>, collapsed: boolean }) => {
  const { is } = useColorTheme();
  const neumorphic = is("neumorphic");
  const terminal = is("terminal");
  const privacy = useAppSelector((state) => state.settings.privacy);
  const [menuFor, setMenuFor] = useState<number | null>(null);
  return (
    <div className="flex-1 flex flex-col gap-0.5">
      {items.map(({ chat, snippet, matches }) => {
        // The row's avatar/subtitle show the primary (first) member - a
        // group room's own participant strip (Phase 12) is where the rest
        // of the cast actually shows up.
        const character = characters.find((c) => c.id === chat.characterIds?.[0]);
        const isActive = chat.id === activeChatId;
        const members = (chat.characterIds || []).map((id) => characters.find((c) => c.id === id)).filter((c): c is Character => Boolean(c));
        const isNsfwChat = members.some(isNsfwCharacter);
        // Discreet mode drops the NSFW chat's preview line; blur mode drops
        // its portrait back to initials (too small to usefully tap-reveal).
        const hidePreview = privacy.discreetMode && isNsfwChat && !snippet;
        const avatarSrc = privacy.blurNsfwMedia && isNsfwChat ? undefined : avatarOf(character);
        // "Typing..." only ever applies to the chat currently open in this tab
        // (autonomous follow-ups aren't scheduled for closed chats), while
        // "Waiting for you" is derived straight from the persisted follow-up
        // streak, so it shows correctly for any chat in the list.
        const isFollowupTyping = Boolean(pendingFollowups[chat.id]);
        const isWaitingForUser = Boolean(
          chat.autoReply?.enabled && chat.autoReply.followupCount >= chat.autoReply.maxFollowups
        );
        // A WhatsApp chat list (#115): unread replies (none for the chat
        // you're in), the last message's preview, with ticks on yours.
        const unread = isActive ? 0 : unreadCount(chat);
        const preview = hidePreview ? undefined : lastPreview(chat);
        const previewSpeaker = preview && !preview.fromYou && members.length > 1 ? members.find((m) => m.id === preview.speakerId)?.name : undefined;

        return (
          <Link
            to={`/chat/${chat.id}`}
            // A message match opens the chat with that search running (#294).
            state={snippet && query ? { search: query.trim() } : undefined}
            key={chat.id}
            onClick={onNavigate}
            // A long-press (the browser's context menu on touch) opens the
            // row's menu; a mouse right-click keeps the browser's own.
            onContextMenu={(e) => {
              if (terminal || !window.matchMedia?.("(hover: none)").matches) return;
              e.preventDefault();
              setMenuFor(chat.id);
            }}
            title={collapsed ? chat.title : undefined}
            className={cn(
              "relative flex items-center cursor-pointer group transition",
              terminal
                ? cn("gap-2.5 p-2 rounded-lg", isActive ? "bg-primary text-primary-foreground" : "text-foreground hover:bg-primary/10")
                : // #150: the canvas's row - 48 px avatar, 12 px corners; the
                  // open chat is raised with a hairline, others raise on hover.
                  cn("gap-3 px-3 py-2.5 rounded-xl", isActive ? (neumorphic ? "surface-sunken" : "bg-raised ring-1 ring-inset ring-border") : "hover:bg-raised"),
              collapsed && "lg:justify-center lg:px-0"
            )}
          >
            {terminal ? (
              <span className="w-[26px] flex-none font-extrabold text-[11px]">{getInitials(character?.name || chat.title)}</span>
            ) : (
              <span className={cn("rounded-full flex-shrink-0", members.length <= 1 && character && hasUnseenStatus(character, Date.now()) && "ring-2 ring-primary ring-offset-2 ring-offset-surface")}>
                <CharacterAvatar name={members.length > 1 ? chat.title : character?.name || chat.title} accent={character?.accent} imageSrc={members.length > 1 ? undefined : avatarSrc} size={48} />
              </span>
            )}
            <div className={cn("flex-1 flex flex-col overflow-hidden min-w-0", collapsed && "lg:hidden")}>
              <div className="flex items-center gap-1.5">
                <span className={cn("flex-1 min-w-0 truncate", terminal ? "text-[12px] font-bold" : "text-[15px] font-semibold leading-5 text-foreground")}>
                  <HighlightedText text={chat.title} query={query} />
                  {terminal && ".log"}
                </span>
                {isFollowupTyping ? (
                  <span className={cn("text-[10.5px] font-medium px-1.5 py-0.5 rounded-full bg-primary/10 text-primary flex-shrink-0", terminal && "bg-transparent text-inherit text-[10px] px-0")}>
                    {terminal ? "typing..." : "Typing..."}
                  </span>
                ) : isWaitingForUser ? (
                  <span className={cn("text-[10.5px] font-medium px-1.5 py-0.5 rounded-full bg-muted text-muted-foreground flex-shrink-0", terminal && "bg-transparent text-inherit opacity-75 text-[10px] px-0")}>
                    {terminal ? "waiting" : "Waiting for you"}
                  </span>
                ) : (
                  <span className={cn("flex-shrink-0", terminal ? "text-[10px] opacity-75" : unread > 0 ? "text-[12px] font-semibold text-primary-text" : "text-[12px] text-subtle")}>{formatChatTime(lastActivity(chat))}</span>
                )}
              </div>
              <div className="flex items-center gap-1.5 min-w-0">
                {snippet ? (
                  <span className={cn("flex-1 min-w-0 truncate", terminal ? "text-[11px] opacity-75" : "text-[13.5px] leading-[19px] text-muted-foreground")}>
                    {terminal && "# "}
                    <HighlightedText text={snippet} query={query} />
                  </span>
                ) : null}
                {snippet && matches && matches > 1 ? (
                  <span className="flex-shrink-0 text-[11.5px] text-subtle tabular-nums" aria-label={`${matches} matching messages`}>{matches}</span>
                ) : null}
                {snippet ? null : chat.blocked?.by === "you" ? (
                  // You blocked them (#133).
                  <span className="flex-1 min-w-0 truncate text-[13.5px] leading-[19px] text-subtle" data-slot="chat-preview">You blocked {chat.title} · open to unblock</span>
                ) : preview ? (
                  <span className={cn("flex-1 min-w-0 truncate", terminal ? "text-[11px] opacity-75" : cn("text-[13.5px] leading-[19px]", unread > 0 ? "text-foreground" : "text-muted-foreground"))} data-slot="chat-preview">
                    {terminal && "# "}
                    {preview.fromYou && <span aria-label="You:" className="mr-1 tracking-[-0.2em] text-subtle" data-slot="ticks" data-state="delivered">✓✓</span>}
                    {previewSpeaker && <span className="font-medium">{previewSpeaker}: </span>}
                    {preview.text}
                  </span>
                ) : character?.description && !hidePreview ? (
                  <span className={cn("flex-1 min-w-0 truncate", terminal ? "text-[11px] opacity-75" : "text-[13.5px] leading-[19px] text-muted-foreground")}>
                    {terminal && "# "}
                    {character.description}
                  </span>
                ) : <span className="flex-1" />}
                {chat.blocked?.by === "you" && <span className="flex-shrink-0 rounded-md bg-destructive/10 px-1.5 py-0.5 text-[11px] font-semibold text-destructive">Blocked</span>}
                {chat.muted && <FaVolumeMute size={11} className="flex-shrink-0 text-subtle" aria-label="Muted" />}
                {chat.pinned && !terminal && <FaThumbtack size={10} className="flex-shrink-0 text-subtle" aria-label="Pinned" />}
                {unread > 0 && (
                  <span
                    data-slot="unread-badge"
                    aria-label={`${unread} unread`}
                    className={cn("min-w-[20px] h-5 px-1.5 rounded-full flex-shrink-0 flex items-center justify-center text-[12px] font-bold", chat.muted ? "bg-sunken text-muted-foreground ring-1 ring-inset ring-border" : "bg-primary text-primary-foreground")}
                  >
                    {unread}
                  </span>
                )}
              </div>
            </div>
            <RowMenu
              chat={chat}
              open={menuFor === chat.id}
              onOpenChange={(open) => setMenuFor(open ? chat.id : null)}
              onTogglePin={onTogglePin}
              onToggleMute={onToggleMute}
              onToggleArchive={onToggleArchive}
              onDeleteChat={onDeleteChat}
              className={cn(
                "h-auto w-auto p-1.5 rounded-lg flex-shrink-0 text-ink-faint hover:text-foreground hover:bg-primary/10 opacity-0 group-hover:opacity-100 focus-visible:opacity-100 data-[state=open]:opacity-100",
                // Touch: no chevron (long-press instead); terminal keeps it.
                terminal ? "[@media(hover:none)]:opacity-100" : "[@media(hover:none)]:absolute [@media(hover:none)]:right-3 [@media(hover:none)]:top-1/2 [@media(hover:none)]:opacity-0 [@media(hover:none)]:pointer-events-none",
                terminal && isActive && "text-primary-foreground/80 hover:text-primary-foreground",
                collapsed && "lg:hidden"
              )}
            />
          </Link>
        );
      })}
    </div>
  );
};

export default Sidebar;
