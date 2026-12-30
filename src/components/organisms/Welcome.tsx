import React, { useState } from "react";
import { useNavigate } from "react-router-dom";
import { useAppDispatch } from "src/store/hooks";
import type { RootState } from "src/store/store";
import { addChat } from "src/features/chatSlice";
import { addCharacter } from "src/features/characterSlice";
import { SAMPLE_CHARACTERS } from "src/utils/constants";
import Logo from "src/components/atoms/Logo";
import { Button } from "src/components/atoms/button";

// Whether to greet someone new: the library has loaded, and it's empty.
// Before it has loaded nothing is known, so nobody with a library sees the
// greeting flash past.
export const selectFirstRun = (state: RootState): boolean => Boolean(state.character.loaded) && state.character.characters.length === 0;

// The first-run screen (#293): on desktop beside the empty chat list, on a
// phone or tablet inside it, since there the list is the home screen and
// covers the page behind it.
const Welcome: React.FC = () => {
  const dispatch = useAppDispatch();
  const navigate = useNavigate();
  const [creatingSample, setCreatingSample] = useState<string | null>(null);

  const handleTrySample = async (sample: (typeof SAMPLE_CHARACTERS)[number]["character"]) => {
    setCreatingSample(sample.name);
    try {
      const character = await dispatch(addCharacter(sample)).unwrap();
      const chat = await dispatch(addChat({ title: character.name, characterIds: [character.id] })).unwrap();
      if (chat?.id) navigate(`/chat/${chat.id}`);
    } catch (err) {
      console.error("Failed to create sample character:", err);
      setCreatingSample(null);
    }
  };

  return (
    <>
      <Logo size={48} className="shadow-lg shadow-primary/30 rounded-[13px] mb-1" />
      <div>
        <h2 className="text-lg font-bold text-foreground mb-1.5">Welcome to Kindred</h2>
        <p className="text-sm max-w-[400px]">
          Characters here remember you, have their own days and moods, and can send pictures and voice notes. Pick one to start, or make your own.
        </p>
      </div>
      {/* The first-run tour (#293): three kinds of character, then
          what else there is, in three short steps. */}
      <ul aria-label="Sample characters" className="grid w-full max-w-[640px] gap-2.5 sm:grid-cols-3 mt-1">
        {SAMPLE_CHARACTERS.map(({ blurb, character }) => (
          <li key={character.name}>
            <button
              type="button"
              onClick={() => void handleTrySample(character)}
              disabled={creatingSample !== null}
              className="flex h-full w-full flex-col items-start gap-1 rounded-2xl bg-card p-3.5 text-left ring-1 ring-inset ring-border transition hover:ring-primary disabled:opacity-60"
            >
              <span className="h-2 w-8 rounded-full" style={{ background: `linear-gradient(90deg, ${character.accent[0]}, ${character.accent[1]})` }} aria-hidden />
              <span className="text-[14px] font-semibold text-foreground">{creatingSample === character.name ? "Creating..." : `Chat with ${character.name}`}</span>
              <span className="text-[12.5px] text-muted-foreground">{blurb}</span>
            </button>
          </li>
        ))}
      </ul>
      <ol aria-label="How Kindred works" className="grid w-full max-w-[640px] gap-1.5 text-left text-[12.5px] sm:grid-cols-3">
        <li><span className="font-semibold text-foreground">1. Your AI.</span> Pick a provider and add its key in Settings › Text Generation; local models work too.</li>
        <li><span className="font-semibold text-foreground">2. Characters.</span> Chat one-to-one or in groups. Contact info shows what they remember and what you've planned.</li>
        <li><span className="font-semibold text-foreground">3. More to try.</span> Worlds to live in, stories and adventures to play, pictures and voices.</li>
      </ol>
      <div className="flex flex-col sm:flex-row gap-2.5">
        <Button
          variant="outline"
          onClick={() => navigate("/characters/new")}
          className="px-4 py-2.5 h-auto bg-muted hover:border-primary hover:text-primary hover:bg-muted"
        >
          Create your own
        </Button>
      </div>
    </>
  );
};

export default Welcome;
