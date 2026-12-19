import React, { useEffect, useState } from "react";
import { ImageProgress, imageProgress, watchImageProgress } from "src/features/ai/imageProgress";
import { useAppSelector } from "src/store/hooks";

// The bar above the message box while a reply's picture is drawn
// (2026-11-19). ComfyUI says where the picture is in its queue and which
// step its sampler is on; other image services only say they're drawing, so
// the bar just moves. ComfyUI also sends previews of the picture as it
// forms (2026-12-19), shown beside the bar, blurred in an 18+ chat while
// 18+ pictures are blurred.
const ImageProgressBar: React.FC<{ chatId: number | null | undefined; nsfw?: boolean }> = ({ chatId, nsfw = false }) => {
  const [progress, setProgress] = useState<ImageProgress | null>(imageProgress());
  const blur = useAppSelector((state) => state.settings.privacy.blurNsfwMedia) && nsfw;
  useEffect(() => watchImageProgress(setProgress), []);
  if (!progress || progress.chatId !== chatId) return null;

  const { queueAhead, step, steps, stage, preview } = progress;
  const known = Boolean(steps && step != null);
  const percent = known ? Math.min(100, Math.round(((step || 0) / (steps || 1)) * 100)) : undefined;
  const label = queueAhead
    ? `Waiting in ComfyUI's queue (${queueAhead} ahead)`
    : known
      ? `Drawing the picture${stage && stage > 1 ? `, stage ${stage}` : ""}: step ${step} of ${steps}`
      : "Drawing the picture...";

  return (
    <div data-slot="image-progress" className="mb-2 flex items-center gap-3 rounded-[10px] bg-surface px-3 py-2 shadow-popover ring-1 ring-inset ring-border">
      {preview && (
        <img
          src={preview}
          alt="Drawing so far"
          data-slot="image-preview"
          className={`h-14 w-14 flex-none rounded-md object-cover ${blur ? "blur-md" : ""}`}
        />
      )}
      <div className="min-w-0 flex-1">
      <div className="mb-1.5 text-[12.5px] text-muted-foreground" aria-live="polite">{label}</div>
      <div
        role="progressbar"
        aria-label="Picture progress"
        aria-valuemin={0}
        aria-valuemax={100}
        aria-valuenow={percent}
        className="h-1.5 w-full overflow-hidden rounded-full bg-secondary"
      >
        {percent != null ? (
          <div className="h-full rounded-full bg-primary transition-[width] duration-300" style={{ width: `${percent}%` }} />
        ) : (
          <div className="h-full w-1/3 animate-pulse rounded-full bg-primary/70" />
        )}
      </div>
      </div>
    </div>
  );
};

export default ImageProgressBar;
