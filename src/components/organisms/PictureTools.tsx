import React, { useState } from "react";
import { Button } from "src/components/atoms/button";
import { BAD_REASONS, BadReason } from "src/features/ai/comfyui/pictureFeedback";

// What you can do with a ComfyUI picture from its full view (2026-12-19):
// change it with words, upscale a draft, use it as the character's face for
// face swaps, or say what went wrong with it.
export type PictureAction =
  | { kind: "change"; messageId: string; image: string; words: string }
  | { kind: "upscale"; messageId: string; image: string }
  | { kind: "face"; messageId: string; image: string; on: boolean }
  | { kind: "bad"; messageId: string; image: string; reasons: BadReason[]; note: string; redraw: boolean };

export interface PictureToolsProps {
  messageId: string;
  image: string;
  draft: boolean;
  isFace: boolean;
  onAction: (action: PictureAction) => void;
  // Closes the full view, for the actions you then watch in the chat.
  onDone: () => void;
}

type Panel = "change" | "bad" | null;

const chip = (on: boolean) =>
  `rounded-full px-3 py-1 text-[13px] font-medium ring-1 ring-inset transition-colors ${on ? "bg-white text-black ring-white" : "bg-black/40 text-white ring-white/40 hover:bg-black/60"}`;

const PictureTools: React.FC<PictureToolsProps> = ({ messageId, image, draft, isFace, onAction, onDone }) => {
  const [panel, setPanel] = useState<Panel>(null);
  const [words, setWords] = useState("");
  const [reasons, setReasons] = useState<BadReason[]>([]);
  const [note, setNote] = useState("");
  const [redraw, setRedraw] = useState(true);

  const toggle = (r: BadReason) => setReasons((prev) => (prev.includes(r) ? prev.filter((x) => x !== r) : [...prev, r]));
  const send = (action: PictureAction, close = true) => {
    onAction(action);
    setPanel(null);
    if (close) onDone();
  };

  return (
    <div
      data-slot="picture-tools"
      className="absolute bottom-4 left-1/2 z-10 flex w-[min(92vw,640px)] -translate-x-1/2 flex-col items-center gap-2 text-white"
      onClick={(e) => e.stopPropagation()}
    >
      {panel === "change" && (
        <form
          className="flex w-full gap-2 rounded-2xl bg-black/70 p-2"
          onSubmit={(e) => {
            e.preventDefault();
            if (words.trim()) send({ kind: "change", messageId, image, words: words.trim() });
          }}
        >
          <input
            autoFocus
            aria-label="What to change"
            value={words}
            onChange={(e) => setWords(e.target.value)}
            placeholder="Make her dress red, have him smile..."
            className="min-w-0 flex-1 rounded-xl bg-white/10 px-3 py-2 text-[14px] text-white placeholder:text-white/50 outline-none focus:ring-2 focus:ring-white/40"
          />
          <Button type="submit" size="sm" disabled={!words.trim()}>Change</Button>
        </form>
      )}
      {panel === "bad" && (
        <div data-slot="bad-picture" className="flex w-full flex-col gap-2 rounded-2xl bg-black/70 p-3">
          <div className="text-[13px] text-white/80">What went wrong? The prompt writer gets advice for this workflow from your answers.</div>
          <div className="flex flex-wrap gap-1.5">
            {BAD_REASONS.map((r) => (
              <button key={r.id} type="button" aria-pressed={reasons.includes(r.id)} className={chip(reasons.includes(r.id))} onClick={() => toggle(r.id)}>
                {r.label}
              </button>
            ))}
          </div>
          <input
            aria-label="In your own words"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            placeholder="Anything else (optional)"
            className="rounded-xl bg-white/10 px-3 py-2 text-[14px] text-white placeholder:text-white/50 outline-none focus:ring-2 focus:ring-white/40"
          />
          <div className="flex items-center justify-between gap-2">
            <label className="flex items-center gap-2 text-[13px]">
              <input type="checkbox" checked={redraw} onChange={(e) => setRedraw(e.target.checked)} />
              Draw it again
            </label>
            <Button
              size="sm"
              disabled={!reasons.length && !note.trim()}
              onClick={() => send({ kind: "bad", messageId, image, reasons, note: note.trim(), redraw }, redraw)}
            >
              Send
            </Button>
          </div>
        </div>
      )}
      <div className="flex flex-wrap justify-center gap-1.5 rounded-full bg-black/60 px-2 py-1.5">
        <button type="button" className={chip(panel === "change")} onClick={() => setPanel(panel === "change" ? null : "change")}>
          Change with words
        </button>
        {draft && (
          <button type="button" className={chip(false)} onClick={() => send({ kind: "upscale", messageId, image })}>
            Upscale
          </button>
        )}
        <button
          type="button"
          aria-pressed={isFace}
          title="A face swap takes the face from the pictures marked as the face"
          className={chip(isFace)}
          onClick={() => send({ kind: "face", messageId, image, on: !isFace }, false)}
        >
          {isFace ? "Used as face" : "Use as face"}
        </button>
        <button type="button" className={chip(panel === "bad")} onClick={() => setPanel(panel === "bad" ? null : "bad")}>
          Bad picture
        </button>
      </div>
    </div>
  );
};

export default PictureTools;
