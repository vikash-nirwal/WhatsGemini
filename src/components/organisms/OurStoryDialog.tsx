import React, { useMemo } from "react";
import { FaBookOpen, FaComments, FaFlagCheckered, FaGift, FaHeart, FaImage, FaLaughSquint, FaCalendarCheck, FaEnvelope, FaStar } from "react-icons/fa";
import { Dialog, DialogContent, DialogDescription, DialogTitle } from "src/components/molecules/dialog";
import { useAppSelector } from "src/store/hooks";
import { selectActivePersona } from "src/features/settingsSlice";
import { buildOurStory, knownFor, StoryEventKind } from "src/features/chat/ourStory";
import { STAGE_LABELS } from "src/features/character/relationshipStages";
import { Character, Chat } from "src/types";

const ICONS: Record<StoryEventKind, React.ComponentType<{ size?: number }>> = {
  first: FaComments,
  chapter: FaBookOpen,
  starred: FaStar,
  gift: FaGift,
  joke: FaLaughSquint,
  plan: FaCalendarCheck,
  letter: FaEnvelope,
  photo: FaImage,
  memory: FaHeart,
  milestone: FaFlagCheckered,
};

const day = (at: number) => new Date(at).toLocaleDateString(undefined, { year: "numeric", month: "short", day: "numeric" });

// Our story (#278): the timeline of you and a character, from Contact info.
const OurStoryDialog = ({ open, onOpenChange, chat, character }: { open: boolean; onOpenChange: (open: boolean) => void; chat: Chat; character: Character }) => {
  const persona = useAppSelector(selectActivePersona);
  const events = useMemo(() => buildOurStory(chat, character, persona?.name?.trim() || "You"), [chat, character, persona?.name]);
  const known = knownFor(events);
  const standing = [known && `Known each other: ${known}`, chat.stage && `Now: ${STAGE_LABELS[chat.stage]}`, chat.conflict && `Upset about: ${chat.conflict.about}`].filter(Boolean);
  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-h-[85dvh] max-w-lg overflow-hidden">
        <DialogTitle>Our story</DialogTitle>
        <DialogDescription>{standing.length ? standing.join(" · ") : `You and ${character.name}, so far.`}</DialogDescription>
        {events.length === 0 ? (
          <p className="py-6 text-center text-[14px] text-muted-foreground">Nothing yet. Talk for a while and it fills in.</p>
        ) : (
          <ol aria-label="Our story" className="-mx-1 flex min-h-0 flex-col gap-3 overflow-y-auto px-1 pb-1">
            {events.map((event, i) => {
              const Icon = ICONS[event.kind];
              return (
                <li key={i} className="flex gap-3">
                  <span aria-hidden className="mt-0.5 flex h-7 w-7 flex-none items-center justify-center rounded-full bg-sunken text-primary-text">
                    <Icon size={12} />
                  </span>
                  <div className="min-w-0">
                    <div className="text-[12px] font-semibold text-subtle">{day(event.at)}</div>
                    <div className="text-[14px] font-semibold text-foreground">{event.title}</div>
                    {event.detail && <div className="text-[13.5px] text-muted-foreground">{event.detail}</div>}
                  </div>
                </li>
              );
            })}
          </ol>
        )}
      </DialogContent>
    </Dialog>
  );
};

export default OurStoryDialog;
