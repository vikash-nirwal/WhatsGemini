import React, { useState } from "react";
import { FaMagic } from "react-icons/fa";
import { Button } from "src/components/atoms/button";
import { Textarea } from "src/components/atoms/textarea";
import { useAppDispatch, useAppSelector } from "src/store/hooks";
import { generateAssistText } from "src/features/aiSlice";
import { selectActivePersona } from "src/features/settingsSlice";
import { buildCharacterEditPrompt, EDIT_LABELS, EditCard, EditChange, editPatch, parseCharacterEdit } from "src/features/character/aiEdit";
import { Character } from "src/types";

interface ReviewRow extends EditChange {
  keep: boolean;
}

// Changing a character with AI (2026-12-13): a box for what to change, then
// each field the AI changed, before (struck through) and after (editable),
// with a tick to keep it. Nothing reaches the character until "apply"; the
// caller decides what applying means (the editor's form, or a save).
export const CharacterAiEdit = ({
  name, card, worldId, applyLabel, onApply, onCancel,
}: {
  name: string;
  card: EditCard; // who they are now, as the caller has it (the editor's unsaved form, or the saved character)
  worldId?: number; // their world, so the model gets its brief
  applyLabel: string;
  onApply: (patch: Partial<Character>, kept: EditChange[]) => void | Promise<void>;
  onCancel?: () => void; // a close button, where the box can be closed
}) => {
  const dispatch = useAppDispatch();
  const persona = useAppSelector(selectActivePersona);
  const [instruction, setInstruction] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [review, setReview] = useState<ReviewRow[] | null>(null);

  const ask = async () => {
    if (!instruction.trim() || busy) return;
    setBusy(true);
    setError(null);
    try {
      // The background model when one is set, like the other one-off edits.
      const reply = await dispatch(generateAssistText({ instruction: buildCharacterEditPrompt({ card, instruction, userName: persona?.name }), background: true, worldId, purpose: "character-edit" })).unwrap();
      const changes = parseCharacterEdit(reply, card);
      if (!changes.length) {
        setReview(null);
        setError("Nothing came back changed. Try again, or say more about what to change.");
      } else setReview(changes.map((c) => ({ ...c, keep: true })));
    } catch (err) {
      setError(err instanceof Error ? err.message : typeof err === "string" ? err : `Couldn't change ${name}. Try again.`);
    } finally {
      setBusy(false);
    }
  };

  const kept = review?.filter((r) => r.keep && (r.field !== "name" || r.after.trim())) || [];
  const apply = async () => {
    if (!kept.length) return;
    try {
      await onApply(editPatch(kept), kept.map(({ keep, ...c }) => c));
      setReview(null);
      setInstruction("");
    } catch (err) {
      setError(err instanceof Error ? err.message : "Couldn't save the change. Try again.");
    }
  };
  const update = (i: number, change: Partial<ReviewRow>) => setReview((rows) => rows && rows.map((r, j) => (j === i ? { ...r, ...change } : r)));

  return (
    <div className="flex flex-col gap-2.5" role="group" aria-label={`Change ${name} with AI`}>
      <label className="flex flex-col gap-1.5">
        <span className="text-[12.5px] font-semibold text-subtle">What should change about {name || "them"}?</span>
        <Textarea
          aria-label={`What to change about ${name || "them"}`}
          value={instruction}
          onChange={(e) => setInstruction(e.target.value)}
          onKeyDown={(e) => { if (e.key === "Enter" && (e.metaKey || e.ctrlKey)) { e.preventDefault(); void ask(); } }}
          placeholder="e.g. make her more sarcastic, or: he's a nurse now, not a student"
          rows={2}
          disabled={busy}
        />
      </label>
      <div className="flex flex-wrap gap-2">
        <Button type="button" size="sm" disabled={!instruction.trim() || busy} onClick={() => void ask()}>
          <FaMagic size={11} /> {busy ? "Changing..." : review ? "Try again" : "Change"}
        </Button>
        {onCancel && !review && (
          <Button type="button" variant="ghost" size="sm" disabled={busy} onClick={onCancel}>Close</Button>
        )}
      </div>
      {error && <p role="alert" className="text-[12.5px] text-destructive">{error}</p>}
      {review && (
        <div className="flex flex-col gap-2.5 rounded-xl bg-surface p-3 ring-1 ring-inset ring-border">
          <p className="text-[12.5px] text-muted-foreground">Check each change. Untick what you don't want, or edit the new text.</p>
          <ul aria-label={`Changes to ${name}`} className="flex flex-col gap-3">
            {review.map((r, i) => (
              <li key={r.field} className="flex flex-col gap-1">
                <label className="flex items-center gap-2 text-[12.5px] font-semibold text-foreground">
                  <input type="checkbox" checked={r.keep} onChange={(e) => update(i, { keep: e.target.checked })} aria-label={`Keep the change to ${EDIT_LABELS[r.field]}`} />
                  {EDIT_LABELS[r.field]}
                </label>
                {r.before ? (
                  <span data-slot="edit-before" className="whitespace-pre-wrap text-[12.5px] text-muted-foreground line-through decoration-border-strong">{r.before}</span>
                ) : (
                  <span className="text-[12px] italic text-subtle">Empty before</span>
                )}
                <textarea
                  aria-label={`New ${EDIT_LABELS[r.field]}`}
                  value={r.after}
                  disabled={!r.keep}
                  onChange={(e) => update(i, { after: e.target.value })}
                  rows={Math.min(8, Math.max(2, Math.ceil(r.after.length / 70) + (r.after.match(/\n/g)?.length || 0)))}
                  className="w-full resize-y rounded-lg bg-raised px-2.5 py-1.5 text-[13px] text-foreground ring-1 ring-inset ring-border disabled:opacity-50"
                />
              </li>
            ))}
          </ul>
          <div className="flex flex-wrap gap-2">
            <Button type="button" size="sm" disabled={!kept.length} onClick={() => void apply()}>{applyLabel}</Button>
            <Button type="button" variant="ghost" size="sm" onClick={() => setReview(null)}>Discard</Button>
          </div>
        </div>
      )}
    </div>
  );
};

export default CharacterAiEdit;
