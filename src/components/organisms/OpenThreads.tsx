import React from "react";
import { Character, Chat } from "src/types";
import { daysUntilPlan, openPlans } from "src/features/chat/sharedPlans";
import { formatRelativeTime } from "src/utils/formatRelativeTime";

// Open threads (#280): what's unfinished between you and them, in one place
// in Contact info: plans still ahead, a fight that isn't over, letters you
// haven't read. Hidden when there's nothing open.
export const openThreadsOf = (chat: Chat | undefined, character: Character, now = Date.now()): string[] => {
  const threads: string[] = [];
  for (const plan of openPlans(chat?.plans)) {
    const days = daysUntilPlan(plan, now);
    const when = days === 0 ? "today" : days === 1 ? "tomorrow" : days !== undefined && days < 0 ? "overdue" : plan.when || plan.date;
    threads.push(`Plan: ${plan.what}${when ? ` (${when})` : ""}`);
  }
  if (chat?.conflict) threads.push(`Upset with you about ${chat.conflict.about}, since ${formatRelativeTime(chat.conflict.since)}`);
  const unread = (character.letters || []).filter((l) => !l.read && (l.chatId === undefined || l.chatId === chat?.id)).length;
  if (unread > 0) threads.push(`${unread} unread ${unread === 1 ? "letter" : "letters"}`);
  return threads;
};

const OpenThreads: React.FC<{ chat: Chat | undefined; character: Character }> = ({ chat, character }) => {
  const threads = openThreadsOf(chat, character);
  if (threads.length === 0) return null;
  return (
    <section aria-label="Open threads">
      <div className="mb-2 text-[11px] font-semibold uppercase tracking-[0.1em] text-subtle">Open threads</div>
      <ul className="flex flex-col gap-1.5">
        {threads.map((t) => (
          <li key={t} className="rounded-lg border border-border/30 bg-background px-3 py-2 text-[12.5px] text-foreground">{t}</li>
        ))}
      </ul>
    </section>
  );
};

export default OpenThreads;
