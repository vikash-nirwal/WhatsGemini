// A series of shots of one scene (2026-12-17, the user's ask: several
// pictures of a moment, in continuation). The prompt writer writes them all
// at once (seriesRule, imagePromptGuide.ts) and ChatPage draws them one by
// one with the same seed (drawPictureFor).

import { MAX_SHOTS } from "../../../types";
// Series of shots are for local image providers only (the user's ask): each
// shot takes the full drawing time, which a paid service would charge for.
export const LOCAL_IMAGE_PROVIDERS = ["comfyui", "sdwebui"];
export const shotsFor = (imageProviderId: string, requested?: number): number =>
  LOCAL_IMAGE_PROVIDERS.includes(imageProviderId) && requested && requested > 1 ? Math.min(Math.round(requested), MAX_SHOTS) : 1;
