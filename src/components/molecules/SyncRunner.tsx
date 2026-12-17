import { useEffect } from "react";
import { toast } from "sonner";
import { useAppDispatch } from "src/store/hooks";
import store from "src/store/store";
import { fetchChats } from "src/features/chatSlice";
import { fetchCharacters } from "src/features/characterSlice";
import { fetchWorlds } from "src/features/worldSlice";
import { fetchAdventures } from "src/features/adventureSlice";
import { loadChannels } from "src/features/channelSlice";
import { loadMyStatuses } from "src/features/myStatusSlice";
import { restoreSettingsFields, setActivePersonaId, setChatProvider, setImageProvider, setJobModel, setPersonas, setSelectedModel, setTemperature, SYNCED_SETTINGS } from "src/features/settingsSlice";
import { resumeSync, startSync, syncStatus } from "src/features/sync/syncService";

// Sync between computers (#274) while the app is open: starts it on
// opening, and reloads whatever another computer changed.
const SyncRunner = () => {
  const dispatch = useAppDispatch();

  useEffect(() => {
    void startSync({
      prefs: {
        read: () => {
          const settings = store.getState().settings;
          const { personas, activePersonaId } = settings;
          return { personas, activePersonaId, settings: Object.fromEntries(SYNCED_SETTINGS.map((f) => [f, settings[f]])) };
        },
        apply: (prefs) => {
          if (Array.isArray(prefs.personas) && prefs.personas.length) dispatch(setPersonas(prefs.personas));
          if (prefs.activePersonaId) dispatch(setActivePersonaId(prefs.activePersonaId));
          // The model setup from the other computer (#275), when it sent one.
          const s = prefs.settings;
          if (s && typeof s === "object") {
            if (typeof s.chatProvider === "string") dispatch(setChatProvider(s.chatProvider));
            if (typeof s.selectedModel === "string" && s.selectedModel) dispatch(setSelectedModel(s.selectedModel));
            if (typeof s.temperature === "number") dispatch(setTemperature(s.temperature));
            if (typeof s.imageProvider === "string") dispatch(setImageProvider(s.imageProvider));
            // Each job's choice as sent, so one put back to the background
            // model there is put back here too.
            if (s.jobModels && typeof s.jobModels === "object") {
              const jobs = s.jobModels as Record<string, string>;
              for (const job of ["memory", "summaries", "helpers"] as const) dispatch(setJobModel({ job, model: jobs[job] === "chat" ? "chat" : "background" }));
            }
            dispatch(restoreSettingsFields(Object.fromEntries(Object.entries(s).filter(([k]) => (SYNCED_SETTINGS as readonly string[]).includes(k) && k !== "jobModels"))));
          }
        },
      },
      onApplied: (keys) => {
        const has = (prefix: string) => Array.from(keys).some((k) => k.startsWith(prefix));
        if (has("chats:")) dispatch(fetchChats());
        if (has("characters:")) dispatch(fetchCharacters());
        if (has("worlds:")) dispatch(fetchWorlds());
        if (has("adventures:")) dispatch(fetchAdventures());
        if (has("settings:channels")) dispatch(loadChannels());
        if (has("settings:my_statuses")) dispatch(loadMyStatuses());
      },
    }).then(() => {
      // The browser asks again for the folder after a reload, from a click.
      if (syncStatus().phase === "needs-permission") {
        toast("Sync is paused", {
          description: "Allow the sync folder again to keep this computer in step.",
          duration: 20000,
          action: { label: "Allow", onClick: () => void resumeSync() },
        });
      }
    });
  }, [dispatch]);

  return null;
};

export default SyncRunner;
