import React, { useEffect, useState, useMemo } from "react";
import { useParams, useNavigate } from "react-router-dom";
import { useAppDispatch, useAppSelector } from "../store/hooks";
import { fetchCharacterById, patchCharacter } from "../features/characterSlice";
import { fetchChats } from "../features/chatSlice";
import { galleryNewestFirst } from "src/features/media/galleryOrder";
import { FaTimes, FaChevronLeft, FaChevronRight, FaTrash, FaCheck } from "react-icons/fa";
import { toast } from "sonner";
import { DisplayImage } from "src/components/molecules/DisplayImage";
import { NsfwBlur } from "src/components/molecules/NsfwBlur";
import { isNsfwCharacter } from "../features/character/contentRating";
import { Dialog, DialogContent, DialogTitle, DialogClose } from "src/components/molecules/dialog";
import Header from "src/components/organisms/Header";
import { CharacterAvatar } from "src/components/molecules/CharacterAvatar";
import { Button } from "src/components/atoms/button";
import { useWorldChats, useWorldCharacters } from "src/hooks/useWorld";
import { useModal } from "src/contexts/ModalContext";
import { deletePictures } from "src/features/media/mediaCleanup";

// A tile's small copy: the widest tile, at twice its size for sharp screens.
const TILE_PX = 360;

const CharacterGalleryPage = () => {
  const { characterId } = useParams();
  const navigate = useNavigate();
  const dispatch = useAppDispatch();

  const characterIdNum = characterId ? Number(characterId) : null;

  const characters = useWorldCharacters();
  const character = characters.find(c => c.id === characterIdNum);
  const loading = useAppSelector((state) => state.character.loading);
  const blurNsfwMedia = useAppSelector((state) => state.settings.privacy.blurNsfwMedia);
  const chats = useWorldChats();

  const [selectedImage, setSelectedImage] = useState<string | null>(null);
  // Show or blur every picture at once (2026-12-16); a picture you showed
  // on its own blurs again when its fullscreen view closes.
  const [showAll, setShowAll] = useState(false);
  const [reblurKey, setReblurKey] = useState(0);
  const closeViewer = () => {
    setSelectedImage(null);
    setReblurKey((k) => k + 1);
  };
  // Deleting pictures (2026-12-17): one from the fullscreen view, or several
  // picked in Select mode.
  const { showConfirm } = useModal();
  const [selecting, setSelecting] = useState(false);
  const [picked, setPicked] = useState<Set<string>>(new Set());
  const [deleting, setDeleting] = useState(false);
  const stopSelecting = () => {
    setSelecting(false);
    setPicked(new Set());
  };
  const togglePicked = (src: string) =>
    setPicked((prev) => {
      const next = new Set(prev);
      if (next.has(src)) next.delete(src);
      else next.add(src);
      return next;
    });
  const removePictures = async (srcs: string[]): Promise<boolean> => {
    if (!srcs.length || deleting) return false;
    const what = srcs.length === 1 ? "this picture" : `these ${srcs.length} pictures`;
    const ok = await showConfirm("Delete pictures", `Delete ${what}? ${srcs.length === 1 ? "It's" : "They're"} removed from this gallery and from every chat that shows ${srcs.length === 1 ? "it" : "them"}; the messages stay. This can't be undone.`);
    if (!ok) return false;
    setDeleting(true);
    try {
      await deletePictures(srcs);
      toast.success(srcs.length === 1 ? "Picture deleted." : `${srcs.length} pictures deleted.`);
      if (characterIdNum) dispatch(fetchCharacterById(characterIdNum));
      dispatch(fetchChats());
      return true;
    } catch (err: any) {
      toast.error(err?.message || "Couldn't delete the pictures.");
      return false;
    } finally {
      setDeleting(false);
    }
  };

  useEffect(() => {
    if (characterIdNum) {
      dispatch(fetchCharacterById(characterIdNum));
      dispatch(fetchChats());
    }
  }, [dispatch, characterIdNum]);

  const goBackInfo = () => {
    navigate(-1);
  };

  const blurred = Boolean(blurNsfwMedia && character && isNsfwCharacter(character));

  const images = useMemo(() => {
    if (!character) return [];

    // Saved gallery pictures and those from this character's chats,
    // newest first (see galleryNewestFirst).
    const messages = chats
      .filter(chat => chat.characterIds?.includes(characterIdNum as number))
      .flatMap(chat => chat.content);
    return galleryNewestFirst(character.gallery || [], messages);
  }, [character, chats, characterIdNum]);

  const currentIndex = selectedImage ? images.indexOf(selectedImage) : -1;
  const hasPrev = currentIndex > 0;
  const hasNext = currentIndex !== -1 && currentIndex < images.length - 1;

  const handlePrev = React.useCallback((e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    if (hasPrev) setSelectedImage(images[currentIndex - 1]);
  }, [hasPrev, images, currentIndex]);

  const handleNext = React.useCallback((e?: React.MouseEvent) => {
    if (e) e.stopPropagation();
    if (hasNext) setSelectedImage(images[currentIndex + 1]);
  }, [hasNext, images, currentIndex]);

  useEffect(() => {
    // Radix Dialog already handles Escape; only arrow-key nav needs a listener here.
    const handleKeyDown = (e: KeyboardEvent) => {
      if (!selectedImage) return;
      if (e.key === 'ArrowLeft') {
        handlePrev();
      } else if (e.key === 'ArrowRight') {
        handleNext();
      }
    };

    if (selectedImage) {
      window.addEventListener("keydown", handleKeyDown);
    }
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [selectedImage, handlePrev, handleNext]);

  if (loading && !character) {
    return <div className="flex h-dvh items-center justify-center text-muted-foreground">Loading gallery...</div>;
  }

  if (!character) {
    return (
      <div className="flex flex-col h-dvh items-center justify-center text-foreground">
        <h2 className="text-2xl font-medium mb-4">Character not found</h2>
        <Button variant="link" onClick={() => navigate('/characters')} className="h-auto p-0 text-primary">Return to Characters</Button>
      </div>
    );
  }

  return (
    <div className="w-full h-dvh flex flex-col relative">
      <Header
        title={`${character.name}'s Gallery`}
        avatar={<CharacterAvatar name={character.name} accent={character.accent} imageSrc={character.appearanceImages?.[0]} size={34} />}
        onBack={goBackInfo}
      />
      {/* Fullscreen Image Viewer */}
      <Dialog open={selectedImage !== null} onOpenChange={(open) => !open && closeViewer()}>
        <DialogContent size="full" onClick={(e) => { if (e.target === e.currentTarget) closeViewer(); }}>
          <DialogTitle asChild>
            <span className="sr-only">{character.name}'s gallery image</span>
          </DialogTitle>
          <DialogClose asChild>
            <Button
              variant="ghost"
              size="icon"
              className="absolute top-4 right-4 h-auto w-auto p-2 text-white hover:text-white bg-black/50 hover:bg-black/80 rounded-full z-10"
            >
              <FaTimes size={24} />
            </Button>
          </DialogClose>

          <Button
            variant="ghost"
            size="icon"
            aria-label="Delete this picture"
            title="Delete this picture"
            disabled={deleting}
            className="absolute top-4 left-4 h-auto w-auto p-2.5 text-white hover:text-white bg-black/50 hover:bg-destructive rounded-full z-10"
            onClick={async (e) => {
              e.stopPropagation();
              if (selectedImage && (await removePictures([selectedImage]))) closeViewer();
            }}
          >
            <FaTrash size={18} />
          </Button>

          {/* A face swap takes the face from the pictures marked here
              (2026-12-19), averaging them; ComfyUI only. */}
          {selectedImage && character && (
            <Button
              variant="ghost"
              size="sm"
              aria-pressed={Boolean(character.faceImages?.includes(selectedImage))}
              title="A ComfyUI face swap takes the face from the pictures marked as the face"
              className="absolute bottom-4 left-1/2 -translate-x-1/2 z-10 rounded-full bg-black/60 px-4 text-white hover:bg-black/80 hover:text-white"
              onClick={(e) => {
                e.stopPropagation();
                const on = !character.faceImages?.includes(selectedImage);
                void dispatch(patchCharacter(character.id, (fresh) => {
                  const faces = (fresh.faceImages || []).filter((f) => f !== selectedImage);
                  const next = on ? [...faces, selectedImage].slice(-6) : faces;
                  return { faceImages: next.length ? next : undefined };
                }));
              }}
            >
              {character.faceImages?.includes(selectedImage) ? <><FaCheck className="mr-1.5" /> Used as face</> : "Use as face"}
            </Button>
          )}

          {hasPrev && (
            <Button
              variant="ghost"
              size="icon"
              className="absolute left-4 md:left-8 h-auto w-auto p-3 text-white hover:text-white bg-black/50 hover:bg-black/80 rounded-full z-10"
              onClick={handlePrev}
              title="Previous (Left Arrow)"
            >
              <FaChevronLeft size={24} />
            </Button>
          )}

          {selectedImage && (
            <DisplayImage
              srcContext={selectedImage}
              alt="Fullscreen generated"
              className="max-w-[90vw] max-h-[90vh] object-contain rounded shadow-2xl"
            />
          )}

          {hasNext && (
            <Button
              variant="ghost"
              size="icon"
              className="absolute right-4 md:right-8 h-auto w-auto p-3 text-white hover:text-white bg-black/50 hover:bg-black/80 rounded-full z-10"
              onClick={handleNext}
              title="Next (Right Arrow)"
            >
              <FaChevronRight size={24} />
            </Button>
          )}
        </DialogContent>
      </Dialog>

      <div className="flex-1 overflow-auto p-4 md:p-8">
      <div className="w-full max-w-5xl mx-auto bg-transparent">
        <div className="mb-6">
          <h1 className="text-xl font-semibold tracking-tight text-foreground">
            {character.name}'s Gallery
          </h1>
          <p className="text-sm text-muted-foreground mt-1">Images generated in conversation with {character.name}.</p>
          {images.length > 0 && (
            <div className="mt-3 flex flex-wrap items-center gap-2">
              {blurred && (
                <Button variant="outline" size="sm" onClick={() => setShowAll((v) => !v)} aria-pressed={showAll}>
                  {showAll ? "Blur all" : "Show all"}
                </Button>
              )}
              {selecting ? (
                <>
                  <span className="text-sm text-muted-foreground" aria-live="polite">{picked.size} selected</span>
                  <Button variant="outline" size="sm" onClick={() => setPicked(picked.size === images.length ? new Set() : new Set(images))}>
                    {picked.size === images.length ? "Select none" : "Select all"}
                  </Button>
                  <Button
                    variant="destructive"
                    size="sm"
                    disabled={!picked.size || deleting}
                    onClick={async () => {
                      if (await removePictures(Array.from(picked))) stopSelecting();
                    }}
                  >
                    <FaTrash /> Delete
                  </Button>
                  <Button variant="ghost" size="sm" onClick={stopSelecting}>Cancel</Button>
                </>
              ) : (
                <Button variant="outline" size="sm" onClick={() => setSelecting(true)}>Select</Button>
              )}
            </div>
          )}
        </div>

        {/* Gallery Grid */}
        {images.length === 0 ? (
          <div className="text-center mt-20 text-muted-foreground">
            <p>No images in gallery yet.</p>
            <p className="text-sm mt-2">Images generated by this character will appear here automatically.</p>
          </div>
        ) : (
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4 pb-20">
            {images.map((src, idx) => (
              <div
                key={src}
                role={selecting ? "checkbox" : undefined}
                aria-checked={selecting ? picked.has(src) : undefined}
                aria-label={selecting ? `Picture ${idx + 1}` : undefined}
                className={`relative aspect-square w-full rounded-lg overflow-hidden bg-muted border shadow-sm cursor-pointer hover:opacity-90 transition-opacity ${selecting && picked.has(src) ? "border-primary ring-2 ring-primary" : "border-border"}`}
                onClick={() => (selecting ? togglePicked(src) : setSelectedImage(src))}
              >
                {/* While selecting, a tap picks the picture rather than unblurring it. */}
                {selecting && <span className="absolute inset-0 z-[5]" aria-hidden />}
                {selecting && (
                  <span className={`absolute right-2 top-2 z-10 grid h-6 w-6 place-items-center rounded-full border-2 ${picked.has(src) ? "border-primary bg-primary text-primary-foreground" : "border-white bg-black/40"}`} aria-hidden>
                    {picked.has(src) && <FaCheck size={10} />}
                  </span>
                )}
                <NsfwBlur active={blurred} revealAll={showAll} resetKey={reblurKey} className="w-full h-full">
                  {/* Small copies, loaded as they're scrolled near: a big gallery drawn
                      whole at full size stopped the page answering. */}
                  <DisplayImage lazy thumbnail={TILE_PX} srcContext={src} alt={`${character.name} generated image ${idx + 1}`} className="w-full h-full object-cover" />
                </NsfwBlur>
              </div>
            ))}
          </div>
        )}
      </div>
      </div>
    </div>
  );
};

export default CharacterGalleryPage;
