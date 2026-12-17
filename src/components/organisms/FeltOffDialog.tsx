import React, { useState } from "react";
import { toast } from "sonner";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "src/components/molecules/dialog";
import { Button } from "src/components/atoms/button";
import { Textarea } from "src/components/atoms/textarea";
import { flagReply } from "src/features/ai/replyLog";
import { findRequestForReply } from "src/features/ai/requestLog";

// "This felt off" (#277): flag a reply with a short note. It's saved with
// what was sent for it, when that's still in memory (the prompt inspector's
// record), and exported with the helper replies in Settings › Spending.
const FeltOffDialog = ({ open, onOpenChange, reply }: { open: boolean; onOpenChange: (open: boolean) => void; reply: string }) => {
  const [note, setNote] = useState("");
  const save = async () => {
    const request = findRequestForReply(reply);
    await flagReply({ reply, note, model: request?.model, systemInstruction: request?.systemInstruction, history: request?.history, prompt: request?.prompt });
    toast.success("Saved. Export it from Settings › Spending › Helper replies.");
    setNote("");
    onOpenChange(false);
  };
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-md">
        <DialogTitle>This felt off</DialogTitle>
        <DialogDescription>
          What was wrong with this reply? It's kept on this device with what was sent for it, so the prompts can be fixed.
        </DialogDescription>
        <Textarea
          aria-label="What felt off"
          placeholder="Out of character, forgot something, too long, wrong name…"
          value={note}
          onChange={(e) => setNote(e.target.value)}
          maxLength={500}
          rows={3}
        />
        <div className="flex justify-end gap-2">
          <Button type="button" variant="ghost" onClick={() => onOpenChange(false)}>Cancel</Button>
          <Button type="button" onClick={() => void save()}>Save</Button>
        </div>
      </DialogContent>
    </Dialog>
  );
};

export default FeltOffDialog;
