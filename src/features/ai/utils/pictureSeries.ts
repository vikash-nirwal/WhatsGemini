// A series of shots of one scene (2026-12-17, the user's ask: several
// pictures of a moment, in continuation). The prompt writer writes them all
// at once (seriesRule, imagePromptGuide.ts) and ChatPage draws them one by
// one (drawPictureFor), each on its own seed so they differ; a motion
// sequence's frames share one.

import { MAX_SHOTS } from "../../../types";
// Series of shots are for local image providers only (the user's ask): each
// shot takes the full drawing time, which a paid service would charge for.
export const LOCAL_IMAGE_PROVIDERS = ["comfyui", "sdwebui"];
export const shotsFor = (imageProviderId: string, requested?: number): number =>
  LOCAL_IMAGE_PROVIDERS.includes(imageProviderId) && requested && requested > 1 ? Math.min(Math.round(requested), MAX_SHOTS) : 1;

// Pictures this turn (#296): the counts the composer's "+" menu offers for
// the next reply, null being the usual number. Sent with the message as
// SendPictureOptions, they win over `Character.pictures.shots` and
// "/image N" for that one turn.
export const PICTURE_COUNTS: (number | null)[] = [null, 1, 2, 3, 4, 6, 8, 10].filter((n) => n === null || n <= MAX_SHOTS);
export interface SendPictureOptions {
  shots?: number;
  // A motion sequence (#297): what the move is; `shots` is its frames.
  motion?: string;
}

// Motion sequences (#297): how many frames the "+" menu's Motion offers.
export const MOTION_FRAMES = [4, 5, 6, 8, 10].filter((n) => n <= MAX_SHOTS);
export const DEFAULT_MOTION_FRAMES = 6;

// The seed for picture `i` of several (2026-12-23): one seed for all of them
// gave the same composition again and again. A motion's frames keep one, so
// only the pose moves. A seed you set yourself is counted up from, so your
// pictures can still be drawn the same way again.
export const seedForShot = (base: number, i: number, motion: boolean): number => (motion ? base : base + i);
