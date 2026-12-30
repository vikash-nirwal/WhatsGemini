import { Chat } from "../../../types";
import { patchCharacter } from "../../characterSlice";
import { updateChatOptions } from "../../chatSlice";
import { logActivity } from "../../life/activityLog";
import { isGone } from "../../world/canon";
import { worldName, worldOf } from "../../world/currentWorld";
import { loadWorldPrefs } from "../../world/worldPrefs";
import { seasonAtHome } from "../../world/rhythm";
import { dayOf, OUTFIT_QUIET_MS, outfitChangeDue, outfitForPlans, pickOutfit } from "../outfitChanges";
import { cachedWeather } from "../realWorld";
import { GetState, PersonalDispatch, personalState } from "./state";

const lastMessageAt = (chat: Chat): number => {
  const content = chat.content || [];
  return content[content.length - 1]?.timestamp || 0;
};

// Changing clothes (2026-12-30): everyone due for it puts on something else.
// It makes no calls, so unlike the other personal jobs it includes worlds
// with Auto replies off (My world, by default), but not one that stands still
// while you're elsewhere. `at`: a catch-up turn back
// in your absence (#130), stamped with it.
export const outfitCheck = (at?: number) => async (dispatch: PersonalDispatch, getState: GetState) => {
  const now = at ?? Date.now();
  const { worlds, currentWorldId } = personalState(getState);
  for (const character of getState().character.characters) {
    if (character.keepsOutfit || !character.wardrobe?.length || isGone(character)) continue;
    const worldId = worldOf(character, worlds);
    if (worldId !== currentWorldId && loadWorldPrefs(worldId).keepLiving === false) continue;
    // The first check only starts the clock, so an outfit you picked before
    // isn't swapped the moment the app opens.
    if (character.outfitChangedAt == null) {
      await dispatch(patchCharacter(character.id, (fresh) => ({ outfitChangedAt: fresh.outfitChangedAt ?? now })));
      continue;
    }
    const chats = getState().chat.chats.filter((c) => c.characterIds?.includes(character.id));
    const plans = chats.filter((c) => c.characterIds?.length === 1 && !c.whatIf && !c.archived).flatMap((c) => c.plans || []);
    if (!outfitChangeDue(character, now, plans)) continue;
    if (chats.some((c) => now - lastMessageAt(c) < OUTFIT_QUIET_MS)) continue;

    const outfit = pickOutfit(character, now, { weather: cachedWeather(character.home, now), season: seasonAtHome(character.home, now), plans });
    const outfitForDay = outfit && outfitForPlans(character, plans, now)?.id === outfit.id ? dayOf(character, now) : undefined;
    const saved = await dispatch(patchCharacter(character.id, (fresh) =>
      // Left alone if you changed it while this check was under way.
      fresh.outfitChangedAt === character.outfitChangedAt ? { currentOutfitId: outfit?.id, outfitChangedAt: now, outfitForDay } : {}));
    if (saved.outfitChangedAt !== now) continue;
    // A chat that tracks its scene notes the clothes too, and pictures go by
    // that note, so it would keep them in the old ones.
    for (const chat of chats) {
      if (!chat.id || chat.characterIds?.length !== 1 || chat.whatIf || chat.archived || !chat.sceneTracker || !chat.sceneState?.outfit) continue;
      await dispatch(updateChatOptions({ chatId: chat.id, patch: { sceneState: { ...chat.sceneState, outfit: outfit?.description } } }));
    }
    logActivity({ at: now, kind: "outfit", text: outfit ? `${character.name} changed into ${outfit.name || "another outfit"}` : `${character.name} changed back to their usual look`, characterId: character.id, name: character.name, ...(worldId !== null ? { world: worldName(worldId, worlds) } : {}) });
  }
};
