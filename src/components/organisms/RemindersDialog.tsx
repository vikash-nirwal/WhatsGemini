import React from "react";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "src/components/molecules/dialog";
import { Button } from "src/components/atoms/button";
import { useAppDispatch, useAppSelector } from "src/store/hooks";
import { updateChatOptions } from "src/features/chatSlice";
import { describeWhen } from "src/features/tools/reminders";
import type { Chat } from "src/types";

// Reminders set in this chat (#272), soonest first, each with a Cancel.
// Before, one was only visible as the chip on the message that set it.
const RemindersDialog: React.FC<{ chat: Chat; open: boolean; onOpenChange: (open: boolean) => void }> = ({ chat, open, onOpenChange }) => {
  const dispatch = useAppDispatch();
  const characters = useAppSelector((s) => s.character.characters);
  const reminders = chat.reminders || [];
  const now = Date.now();
  const cancel = (id: string) => void dispatch(updateChatOptions({ chatId: chat.id, patch: { reminders: reminders.filter((r) => r.id !== id) } }));
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent size="sheet" className="px-4">
        <DialogTitle className="pt-1">Reminders</DialogTitle>
        <DialogDescription>What you'll be texted about in this chat, while the app is open.</DialogDescription>
        {reminders.length === 0 ? (
          <p className="text-sm text-muted-foreground">No reminders set.</p>
        ) : (
          <ul aria-label="Reminders" className="flex flex-col gap-2">
            {reminders.map((r) => {
              const by = characters.find((c) => c.id === r.by)?.name;
              return (
                <li key={r.id} className="flex items-center gap-3 rounded-xl bg-raised px-3 py-2">
                  <span className="min-w-0 flex-1">
                    <span className="block text-sm text-foreground">{r.about}</span>
                    <span className="block text-xs text-subtle">
                      {r.at <= now ? "due now" : describeWhen(r.at, now)} · {new Date(r.at).toLocaleString(undefined, { weekday: "short", hour: "numeric", minute: "2-digit" })}
                      {by ? ` · set by ${by}` : ""}
                    </span>
                  </span>
                  <Button type="button" size="sm" variant="outline" onClick={() => cancel(r.id)} aria-label={`Cancel reminder: ${r.about}`}>
                    Cancel
                  </Button>
                </li>
              );
            })}
          </ul>
        )}
      </DialogContent>
    </Dialog>
  );
};

export default RemindersDialog;
