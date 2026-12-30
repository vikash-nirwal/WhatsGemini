import React, { useState } from "react";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "src/components/molecules/dialog";
import { Button } from "src/components/atoms/button";
import { Textarea } from "src/components/atoms/textarea";
import { flagReply } from "src/features/ai/replyLog";
import { findRequestForReply } from "src/features/ai/requestLog";
import { generateAssistText } from "src/features/aiSlice";
import { patchCharacter } from "src/features/characterSlice";
import { addVoiceNote, buildFlagNotePrompt, parseVoiceNote } from "src/features/character/voiceNotes";
import { useAppDispatch } from "src/store/hooks";
import { Character } from "src/types";

// "This felt off" (#277): flag a reply with a short note. It's saved with
// what was sent for it, when that's still in memory (the prompt inspector's
// record), and exported with the helper replies in Settings › Spending.
// "Teach" (2026-12-30) also turns it into a note on how to play them
// (voiceNotes.ts), which you can change before it's kept.
const FeltOffDialog = ({ open, onOpenChange, reply, character }: { open: boolean; onOpenChange: (open: boolean) => void; reply: string; character?: Character }) => {
  const dispatch = useAppDispatch();
  const [note, setNote] = useState("");
  const [writing, setWriting] = useState(false);
  const [lesson, setLesson] = useState<string | null>(null);
  const close = () => {
    setNote("");
    setLesson(null);
    onOpenChange(false);
  };
  const flag = async () => {
    const request = findRequestForReply(reply);
    await flagReply({ reply, note, model: request?.model, systemInstruction: request?.systemInstruction, history: request?.history, prompt: request?.prompt });
  };
  const save = async () => {
    await flag();
    toast.success("Saved. Export it from Settings › Spending › Helper replies.");
    close();
  };
  const teach = async () => {
    if (!character) return;
    setWriting(true);
    try {
      await flag();
      const written = await dispatch(generateAssistText({ instruction: buildFlagNotePrompt(character, reply, note), background: true })).unwrap();
      setLesson(parseVoiceNote(written, character.voiceNotes) || "");
    } catch (err) {
      toast.error(typeof err === "string" ? err : "Couldn't write the note. You can write it yourself.");
      setLesson("");
    } finally {
      setWriting(false);
    }
  };
  const keep = async () => {
    if (!character || !lesson?.trim()) return;
    await dispatch(patchCharacter(character.id, (fresh) => ({ voiceNotes: addVoiceNote(fresh.voiceNotes, lesson) })));
    toast.success(`${character.name} will keep to it. See or remove it in the Memory tab.`);
    close();
  };
  return (
    <Dialog open={open} onOpenChange={(next) => (next ? onOpenChange(true) : close())}>
      <DialogContent className="max-w-md">
        <DialogTitle>{lesson === null ? "This felt off" : `A note on playing ${character?.name}`}</DialogTitle>
        <DialogDescription>
          {lesson === null
            ? "What was wrong with this reply? It's kept on this device with what was sent for it, so the prompts can be fixed."
            : `Goes into every prompt for ${character?.name}. Change it as you like; nothing is kept until you add it.`}
        </DialogDescription>
        {lesson === null ? (
          <Textarea
            aria-label="What felt off"
            placeholder="Out of character, forgot something, too long, wrong name…"
            value={note}
            onChange={(e) => setNote(e.target.value)}
            maxLength={500}
            rows={3}
          />
        ) : (
          <Textarea aria-label="Note" placeholder="e.g. Teases instead of comforting. Never gives speeches about feelings." value={lesson} onChange={(e) => setLesson(e.target.value)} maxLength={240} rows={3} />
        )}
        <div className="flex flex-wrap justify-end gap-2">
          <Button type="button" variant="ghost" onClick={close}>Cancel</Button>
          {lesson === null ? (
            <>
              {character && (
                <Button type="button" variant="outline" disabled={writing} onClick={() => void teach()}>{writing ? "Writing..." : `Save and teach ${character.name}`}</Button>
              )}
              <Button type="button" disabled={writing} onClick={() => void save()}>Save</Button>
            </>
          ) : (
            <Button type="button" disabled={!lesson.trim()} onClick={() => void keep()}>Add the note</Button>
          )}
        </div>
      </DialogContent>
    </Dialog>
  );
};

export default FeltOffDialog;
