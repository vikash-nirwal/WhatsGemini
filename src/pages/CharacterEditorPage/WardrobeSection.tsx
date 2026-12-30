import React from "react";
import { FaChevronRight, FaPlus, FaTrash } from "react-icons/fa";
import { TextInput } from "src/components/molecules/form-controls";
import { Button } from "src/components/atoms/button";
import ToggleSwitch from "src/components/atoms/ToggleSwitch";
import { cn } from "src/utils/cn";
import { Outfit } from "src/types";
import { loadAutoLoras } from "src/features/ai/comfyui/autoLoras";

interface WardrobeSectionProps {
  name: string;
  outfits: Outfit[];
  currentId?: string;
  keeps: boolean; // they only change when you pick
  onKeepsChange: (keeps: boolean) => void;
  onChange: (outfits: Outfit[], currentId?: string) => void;
}

const newOutfitId = () => `outfit-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;

// "Wardrobe" (#50): a few named outfits. The one being worn is added to the
// locked look, so pictures change clothes without changing the face.
const WardrobeSection: React.FC<WardrobeSectionProps> = ({ name, outfits, currentId, keeps, onKeepsChange, onChange }) => {
  const who = name.trim() || "The character";
  const update = (index: number, patch: Partial<Outfit>) => onChange(outfits.map((o, i) => (i === index ? { ...o, ...patch } : o)), currentId);
  const current = outfits.find((o) => o.id === currentId);
  // The keywords that load your ComfyUI auto LoRAs (autoLoras.ts), offered
  // as you type an outfit's picture words.
  const keywords = React.useMemo(() => Array.from(new Set(loadAutoLoras().flatMap((l) => l.keywords))).slice(0, 300), []);
  return (
    <details className="group">
      <summary className="flex cursor-pointer list-none items-center gap-2 text-sm font-medium text-foreground [&::-webkit-details-marker]:hidden">
        <FaChevronRight aria-hidden size={10} className="text-muted-foreground transition-transform group-open:rotate-90" />
        Wardrobe
        <span className="text-xs font-normal text-muted-foreground">{current ? `wearing ${current.name || "an outfit"}` : outfits.length > 0 ? `${outfits.length} outfit${outfits.length === 1 ? "" : "s"}` : "none"}</span>
      </summary>

      <div className="mt-4 flex flex-col gap-3">
        <p className="text-xs text-muted-foreground">
          Outfits to switch between. The one being worn goes into every picture after the locked look, and the character knows what they have on. Switch it any time from a chat's Scene panel. Picture words go into pictures exactly as written, never to the character: put a keyword there that loads one of your ComfyUI auto LoRAs, and that outfit brings its LoRA.
        </p>
        {outfits.map((o, i) => {
          const wearing = o.id === currentId;
          return (
            <div key={o.id} role="group" aria-label={o.name || `Outfit ${i + 1}`} className={cn("flex flex-col gap-2 rounded-lg border p-3", wearing ? "border-primary/60" : "border-border")}>
              <div className="flex items-center gap-2">
                <TextInput aria-label="Outfit name" value={o.name} onChange={(e) => update(i, { name: e.target.value })} placeholder="e.g. Work clothes" className="flex-1" />
                <Button
                  type="button"
                  variant={wearing ? "default" : "outline"}
                  size="sm"
                  aria-pressed={wearing}
                  onClick={() => onChange(outfits, wearing ? undefined : o.id)}
                >
                  {wearing ? "Wearing" : "Wear"}
                </Button>
                <Button
                  type="button"
                  variant="ghost"
                  size="icon"
                  className="h-9 w-9 text-muted-foreground hover:text-destructive"
                  onClick={() => onChange(outfits.filter((_, j) => j !== i), wearing ? undefined : currentId)}
                  aria-label={`Remove ${o.name || "outfit"}`}
                >
                  <FaTrash size={11} />
                </Button>
              </div>
              <TextInput aria-label="What it looks like" value={o.description} onChange={(e) => update(i, { description: e.target.value })} placeholder="e.g. charcoal blazer, white shirt, silver pendant" />
              <TextInput
                aria-label="Picture words"
                list={keywords.length ? "outfit-picture-words" : undefined}
                value={o.pictureWords || ""}
                onChange={(e) => update(i, { pictureWords: e.target.value })}
                placeholder={keywords.length ? "Picture words, e.g. a keyword that loads one of your LoRAs" : "Picture words for the image model only (optional)"}
              />
            </div>
          );
        })}
        {outfits.length > 0 && (
          <div className="flex items-center justify-between gap-3">
            <p className="text-xs text-muted-foreground">
              {who} changes clothes on their own every few days, never in the middle of a conversation. Outfits named for an occasion, like swimwear, gym clothes or pyjamas, are only put on by you.
            </p>
            <ToggleSwitch checked={!keeps} onChange={(on) => onKeepsChange(!on)} label={<span className="sr-only">{who} changes clothes on their own</span>} />
          </div>
        )}
        {keywords.length > 0 && (
          <datalist id="outfit-picture-words">
            {keywords.map((k) => <option key={k} value={k} />)}
          </datalist>
        )}
        <div>
          <Button type="button" variant="outline" size="sm" onClick={() => onChange([...outfits, { id: newOutfitId(), name: "", description: "" }], currentId)}>
            <FaPlus size={10} /> Add an outfit
          </Button>
        </div>
      </div>
    </details>
  );
};

export default WardrobeSection;
