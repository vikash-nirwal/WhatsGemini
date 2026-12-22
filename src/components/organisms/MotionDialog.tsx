import React, { useEffect, useState } from "react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "src/components/molecules/dialog";
import { TextArea } from "src/components/molecules/form-controls";
import { Button } from "src/components/atoms/button";
import { DEFAULT_MOTION_FRAMES, MOTION_FRAMES } from "src/features/ai/utils/pictureSeries";

// Motion sequences (#297): a move, like standing up and blowing a kiss,
// drawn as frames with the next reply. Only offered where a series can be
// drawn (ComfyUI or SD WebUI).
export interface MotionChoice {
  action: string;
  frames: number;
}

export const MotionDialog: React.FC<{
  open: boolean;
  onOpenChange: (open: boolean) => void;
  // What's set already, to change it.
  current?: MotionChoice | null;
  onPick: (motion: MotionChoice) => void;
}> = ({ open, onOpenChange, current, onPick }) => {
  const [action, setAction] = useState("");
  const [frames, setFrames] = useState(DEFAULT_MOTION_FRAMES);
  useEffect(() => {
    if (!open) return;
    setAction(current?.action ?? "");
    setFrames(current?.frames ?? DEFAULT_MOTION_FRAMES);
  }, [open, current]);
  const ready = action.trim().length > 0;
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="sheet" className="px-4">
        <div className="flex min-h-0 flex-col gap-4 overflow-y-auto pb-2">
          <DialogTitle className="pt-1">Motion</DialogTitle>
          <DialogDescription>The next reply's picture becomes a move in frames, like stills from a short video: the camera and the place stay, only the pose moves.</DialogDescription>
          <form
            className="flex flex-col gap-3"
            onSubmit={(e) => {
              e.preventDefault();
              if (ready) onPick({ action: action.trim(), frames });
            }}
          >
            <TextArea
              aria-label="What happens"
              value={action}
              onChange={(e) => setAction(e.target.value)}
              placeholder="What happens, e.g. she stands up and blows a kiss toward the camera"
              className="min-h-[70px] resize-none"
              autoFocus
            />
            <div className="flex items-center gap-2">
              <span className="text-sm text-muted-foreground">Frames</span>
              <div role="radiogroup" aria-label="Frames" className="flex flex-wrap gap-1.5">
                {MOTION_FRAMES.map((n) => (
                  <button
                    key={n}
                    type="button"
                    role="radio"
                    aria-checked={frames === n}
                    onClick={() => setFrames(n)}
                    className={frames === n ? "h-9 min-w-9 rounded-full bg-primary/15 px-3 text-[13px] font-semibold text-foreground ring-1 ring-inset ring-primary" : "h-9 min-w-9 rounded-full bg-raised px-3 text-[13px] font-semibold text-foreground ring-1 ring-inset ring-border"}
                  >
                    {n}
                  </button>
                ))}
              </div>
            </div>
            <span className="text-xs text-subtle">Each frame takes a picture's drawing time. Frames start from the one before, so the person and the room hold.</span>
            <Button type="submit" disabled={!ready}>
              Draw {frames} frames with the reply
            </Button>
          </form>
        </div>
      </DialogContent>
    </Dialog>
  );
};
