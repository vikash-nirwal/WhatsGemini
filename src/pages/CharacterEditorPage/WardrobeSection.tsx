import React from "react";
import { FaChevronRight, FaImage, FaMagic, FaPlus, FaTrash } from "react-icons/fa";
import { TextArea, TextInput } from "src/components/molecules/form-controls";
import { Button } from "src/components/atoms/button";
import ToggleSwitch from "src/components/atoms/ToggleSwitch";
import { cn } from "src/utils/cn";
import { Outfit } from "src/types";
import { loadAutoLoras } from "src/features/ai/comfyui/autoLoras";
import { DisplayImage } from "src/components/molecules/DisplayImage";
import { generateAssistText, generateAvatarImage } from "src/features/aiSlice";
import { portraitLook } from "src/features/ai/utils/appearanceLock";
import { dataUrlToBlob, savePortraitBlob } from "src/features/ai/utils/portraitUtils";
import { buildOutfitDetailPrompt, buildOutfitsPrompt, cleanOutfitDescription, OutfitWriterContext, parseOutfitsReply } from "src/features/character/outfitWriter";
import { useAppDispatch } from "src/store/hooks";

interface WardrobeSectionProps {
  name: string;
  // Who they are, for the outfits the AI writes.
  writer: OutfitWriterContext;
  // What a picture of an outfit is drawn from: their look, photos and settings.
  drawing: Omit<Parameters<typeof generateAvatarImage>[0], "name">;
  outfits: Outfit[];
  currentId?: string;
  keeps: boolean; // they only change when you pick
  onKeepsChange: (keeps: boolean) => void;
  onChange: (outfits: Outfit[], currentId?: string) => void;
}

const newOutfitId = () => `outfit-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`;

// "Wardrobe" (#50): a few named outfits. The one being worn is added to the
// locked look, so pictures change clothes without changing the face.
const WardrobeSection: React.FC<WardrobeSectionProps> = ({ name, writer, drawing, outfits, currentId, keeps, onKeepsChange, onChange }) => {
  const who = name.trim() || "The character";
  const dispatch = useAppDispatch();
  const [idea, setIdea] = React.useState("");
  const [writing, setWriting] = React.useState<string | null>(null); // "new", or the outfit being detailed
  const [writeError, setWriteError] = React.useState<string | null>(null);
  const [before, setBefore] = React.useState<{ id: string; description: string } | null>(null); // for Undo
  // The wardrobe as it is when the AI answers, which may not be how it was
  // when it was asked.
  const latest = React.useRef({ outfits, currentId, onChange });
  latest.current = { outfits, currentId, onChange };

  const write = async (what: string, instruction: string, save: (reply: string) => void) => {
    setWriteError(null);
    setWriting(what);
    try {
      save(await dispatch(generateAssistText({ instruction, background: true })).unwrap());
    } catch (err: any) {
      setWriteError(typeof err === "string" ? err : err?.message || "Couldn't write the outfit.");
    } finally {
      setWriting(null);
    }
  };

  const suggest = () =>
    write("new", buildOutfitsPrompt(writer, outfits, idea), (reply) => {
      const made = parseOutfitsReply(reply).map((o) => ({ ...o, id: newOutfitId() }));
      const now = latest.current;
      now.onChange([...now.outfits, ...made], now.currentId);
      setIdea("");
    });

  // A picture of them in the outfit, kept as its reference.
  const [drawingId, setDrawingId] = React.useState<string | null>(null);
  const uploadFor = React.useRef<string | null>(null);
  const fileInput = React.useRef<HTMLInputElement>(null);
  const setPicture = (id: string, picture: string | undefined) => {
    const now = latest.current;
    now.onChange(now.outfits.map((o) => (o.id === id ? { ...o, picture } : o)), now.currentId);
  };
  const draw = async (outfit: Outfit) => {
    setWriteError(null);
    setDrawingId(outfit.id);
    try {
      const look = portraitLook({ name: who, visualTags: drawing.visualTags, appearance: drawing.appearance, wardrobe: [outfit], currentOutfitId: outfit.id });
      const { images } = await dispatch(generateAvatarImage({ ...drawing, ...look, name: who, fullLength: true })).unwrap();
      if (!images[0]) throw new Error("No image was returned.");
      setPicture(outfit.id, await savePortraitBlob(await dataUrlToBlob(images[0]), "outfit"));
    } catch (err: any) {
      setWriteError(typeof err === "string" ? err : err?.message || "Couldn't draw the outfit. Check your image provider in Settings.");
    } finally {
      setDrawingId(null);
    }
  };
  const upload = async (event: React.ChangeEvent<HTMLInputElement>) => {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file || !uploadFor.current) return;
    try {
      setPicture(uploadFor.current, await savePortraitBlob(file, "outfit"));
    } catch (err: any) {
      setWriteError(err?.message || "Couldn't add that picture. Try another one.");
    }
  };

  const addDetail = (outfit: Outfit) =>
    write(outfit.id, buildOutfitDetailPrompt(writer, outfit), (reply) => {
      const description = cleanOutfitDescription(reply);
      if (!description) throw new Error("The AI returned nothing. Try again, or write it yourself.");
      const now = latest.current;
      now.onChange(now.outfits.map((o) => (o.id === outfit.id ? { ...o, description } : o)), now.currentId);
      setBefore({ id: outfit.id, description: outfit.description });
    });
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
              <TextArea aria-label="What it looks like" value={o.description} disabled={writing === o.id} onChange={(e) => update(i, { description: e.target.value })} placeholder="e.g. charcoal blazer, white shirt, silver pendant" className="resize-none" />
              <div className="flex flex-wrap items-center gap-1">
                <Button type="button" variant="ghost" size="sm" onClick={() => addDetail(o)} disabled={writing !== null || !(o.name.trim() || o.description.trim())} className="h-auto px-2 py-1 text-xs">
                  <FaMagic size={11} /> {writing === o.id ? "Writing..." : "Add detail with AI"}
                </Button>
                {before?.id === o.id && writing !== o.id && (
                  <Button type="button" variant="ghost" size="sm" onClick={() => { update(i, { description: before.description }); setBefore(null); }} className="h-auto px-2 py-1 text-xs">
                    Undo
                  </Button>
                )}
              </div>
              <div className="flex items-center gap-3">
                {o.picture && (
                  <DisplayImage srcContext={o.picture} alt={`${o.name || "Outfit"}, the reference picture`} className="h-24 w-[72px] flex-shrink-0 rounded-lg border border-border object-cover" />
                )}
                <div className="flex flex-wrap items-center gap-1">
                  <Button type="button" variant="ghost" size="sm" onClick={() => void draw(o)} disabled={drawingId !== null || !o.description.trim()} className="h-auto px-2 py-1 text-xs">
                    <FaImage size={11} /> {drawingId === o.id ? "Drawing..." : o.picture ? "Draw again" : "Draw it"}
                  </Button>
                  <Button type="button" variant="ghost" size="sm" onClick={() => { uploadFor.current = o.id; fileInput.current?.click(); }} className="h-auto px-2 py-1 text-xs">
                    Upload a picture
                  </Button>
                  {o.picture && (
                    <Button type="button" variant="ghost" size="sm" onClick={() => setPicture(o.id, undefined)} className="h-auto px-2 py-1 text-xs">
                      Remove picture
                    </Button>
                  )}
                </div>
              </div>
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
              {who} changes clothes on their own every few days, to suit their day and the weather where they live, never in the middle of a conversation. Outfits named for an occasion, like swimwear or a party dress, come out for a plan you two have made, or when you pick them.
            </p>
            <ToggleSwitch checked={!keeps} onChange={(on) => onKeepsChange(!on)} label={<span className="sr-only">{who} changes clothes on their own</span>} />
          </div>
        )}
        {keywords.length > 0 && (
          <datalist id="outfit-picture-words">
            {keywords.map((k) => <option key={k} value={k} />)}
          </datalist>
        )}
        <div className="flex flex-col gap-2 rounded-lg border border-dashed border-border p-3">
          <p className="text-xs text-muted-foreground">
            Let AI write a few that suit {name.trim() || "them"}, with every colour, material and cut spelled out: the more exact an outfit is, the more alike it looks from picture to picture.
          </p>
          <div className="flex flex-col gap-2 sm:flex-row sm:items-center">
            <TextInput aria-label="What kind of outfits" value={idea} onChange={(e) => setIdea(e.target.value)} placeholder="Optional, e.g. winter clothes" className="flex-1" />
            <Button type="button" variant="outline" size="sm" onClick={suggest} disabled={writing !== null}>
              <FaMagic size={11} /> {writing === "new" ? "Writing..." : "Suggest outfits"}
            </Button>
          </div>
        </div>
        <input ref={fileInput} type="file" accept="image/*" className="hidden" aria-label="Outfit picture" onChange={(e) => void upload(e)} />
        {outfits.length > 0 && (
          <p className="text-xs text-muted-foreground">
            An outfit's picture goes along as a reference, so the clothes are copied from it. Draw it again if you change the words. ComfyUI and SD WebUI go by the words alone.
          </p>
        )}
        {writeError && <p role="alert" className="text-xs text-destructive">{writeError}</p>}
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
