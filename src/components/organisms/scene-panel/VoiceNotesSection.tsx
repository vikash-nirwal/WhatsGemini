import React from "react";
import { FaTimes } from "react-icons/fa";
import { Button } from "src/components/atoms/button";
import { TextInput } from "src/components/molecules/form-controls";
import { patchCharacter } from "src/features/characterSlice";
import { addVoiceNote } from "src/features/character/voiceNotes";
import { useAppDispatch } from "src/store/hooks";
import { Character } from "src/types";

// Notes on playing them (2026-12-30): the ones you approved, and your own.
const VoiceNotesSection: React.FC<{ character: Character }> = ({ character }) => {
  const dispatch = useAppDispatch();
  const [draft, setDraft] = React.useState("");
  const notes = character.voiceNotes || [];
  const title = `How to play ${character.name}`;
  const add = (event: React.FormEvent) => {
    event.preventDefault();
    if (!draft.trim()) return;
    void dispatch(patchCharacter(character.id, (fresh) => ({ voiceNotes: addVoiceNote(fresh.voiceNotes, draft) })));
    setDraft("");
  };
  const remove = (note: string) =>
    void dispatch(patchCharacter(character.id, (fresh) => {
      const next = (fresh.voiceNotes || []).filter((n) => n !== note);
      return { voiceNotes: next.length > 0 ? next : undefined };
    }));
  return (
    <div>
      <span data-slot="section-title" className="mb-2 block text-[11px] tracking-[0.1em] uppercase text-subtle font-semibold">{title}</span>
      {notes.length > 0 && (
        <ul aria-label={title} className="mb-2 flex flex-col gap-1.5">
          {notes.map((note) => (
            <li key={note} className="flex items-center gap-2 px-3 py-2 rounded-lg bg-background border border-border/30 text-[12.5px] text-foreground">
              <span className="flex-1">{note}</span>
              <Button variant="ghost" size="icon" className="h-auto w-auto p-0.5 text-subtle hover:text-destructive hover:bg-transparent" aria-label={`Remove: ${note}`} onClick={() => remove(note)}>
                <FaTimes size={10} />
              </Button>
            </li>
          ))}
        </ul>
      )}
      <form onSubmit={add} className="flex items-center gap-2">
        <TextInput aria-label={`Add a note on playing ${character.name}`} value={draft} maxLength={240} onChange={(e) => setDraft(e.target.value)} placeholder="e.g. Never uses pet names" className="flex-1" />
        <Button type="submit" size="sm" variant="outline" disabled={!draft.trim()}>Add</Button>
      </form>
    </div>
  );
};

export default VoiceNotesSection;
