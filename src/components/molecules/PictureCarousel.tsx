import React, { useEffect, useRef, useState } from "react";
import { FaChevronLeft, FaChevronRight } from "react-icons/fa";
import { DisplayImage } from "src/components/molecules/DisplayImage";
import { NsfwBlur } from "src/components/molecules/NsfwBlur";
import { cn } from "src/utils/cn";

// A message's pictures in a card of their own, apart from its text
// (2026-12-17, the user's ask): one picture as it is, several as a swipeable
// carousel the way Instagram shows a post - one at a time, a count in the
// corner, dots under it, arrows on hover with a mouse.

// Shown at most 320 px wide; the copy is twice that for sharp screens.
const SLIDE_PX = 720;

interface PictureCarouselProps {
  images: string[];
  alt: string;
  onOpen: (src: string) => void;
  blurred?: boolean;
  resetKey?: number;
  className?: string;
}

export const PictureCarousel: React.FC<PictureCarouselProps> = ({ images, alt, onOpen, blurred = false, resetKey, className }) => {
  const track = useRef<HTMLDivElement>(null);
  const [index, setIndex] = useState(0);
  const count = images.length;

  // A picture added to the series while it's drawn keeps the one you're on.
  useEffect(() => {
    if (index > count - 1) setIndex(Math.max(0, count - 1));
  }, [count, index]);

  if (!count) return null;

  if (count === 1) {
    return (
      <div data-slot="message-pictures" className={cn("w-fit max-w-full", className)}>
        <NsfwBlur active={blurred} resetKey={resetKey} className="w-fit max-w-full rounded-2xl">
          <DisplayImage
            srcContext={images[0]}
            alt={alt}
            thumbnail={SLIDE_PX}
            onClick={() => onOpen(images[0])}
            className="block w-auto max-w-[min(100%,320px)] max-h-[400px] rounded-2xl object-cover shadow-bubble cursor-zoom-in"
          />
        </NsfwBlur>
      </div>
    );
  }

  const goTo = (i: number) => {
    const el = track.current;
    if (!el) return;
    const next = Math.max(0, Math.min(count - 1, i));
    el.scrollTo({ left: next * el.clientWidth, behavior: "smooth" });
    setIndex(next);
  };
  const onScroll = () => {
    const el = track.current;
    if (el && el.clientWidth) setIndex(Math.round(el.scrollLeft / el.clientWidth));
  };
  const arrow = "absolute top-1/2 z-10 grid h-8 w-8 -translate-y-1/2 place-items-center rounded-full bg-white/85 text-black shadow-md transition-opacity hover:bg-white disabled:pointer-events-none disabled:opacity-0 opacity-0 group-hover/carousel:opacity-100 focus-visible:opacity-100 [@media(hover:none)]:hidden";

  return (
    <div
      data-slot="message-pictures"
      role="group"
      aria-roledescription="carousel"
      aria-label={`${count} pictures`}
      className={cn("w-[min(100%,320px)]", className)}
      onKeyDown={(e) => {
        if (e.key === "ArrowLeft") goTo(index - 1);
        if (e.key === "ArrowRight") goTo(index + 1);
      }}
    >
      <div className="group/carousel relative overflow-hidden rounded-2xl bg-muted shadow-bubble">
        <div
          ref={track}
          onScroll={onScroll}
          className="flex aspect-[4/5] snap-x snap-mandatory overflow-x-auto overscroll-x-contain [scrollbar-width:none] [&::-webkit-scrollbar]:hidden"
        >
          {images.map((src, i) => (
            <div key={`${i}-${src.slice(0, 64)}`} className="relative h-full w-full flex-none snap-center snap-always" aria-label={`Picture ${i + 1} of ${count}`} role="group">
              <NsfwBlur active={blurred} resetKey={resetKey} className="h-full w-full">
                <DisplayImage
                  srcContext={src}
                  alt={alt}
                  thumbnail={SLIDE_PX}
                  onClick={() => onOpen(src)}
                  className="h-full w-full object-cover cursor-zoom-in"
                />
              </NsfwBlur>
            </div>
          ))}
        </div>
        <span data-slot="picture-count" className="pointer-events-none absolute right-2.5 top-2.5 z-10 rounded-full bg-black/60 px-2 py-0.5 font-sans text-[11px] font-semibold text-white">
          {index + 1}/{count}
        </span>
        <button type="button" aria-label="Previous picture" disabled={index === 0} onClick={() => goTo(index - 1)} className={cn(arrow, "left-2")}>
          <FaChevronLeft size={12} />
        </button>
        <button type="button" aria-label="Next picture" disabled={index === count - 1} onClick={() => goTo(index + 1)} className={cn(arrow, "right-2")}>
          <FaChevronRight size={12} />
        </button>
      </div>
      <div className="mt-1.5 flex justify-center gap-1" aria-hidden>
        {images.map((_, i) => (
          <span key={i} className={cn("h-1.5 w-1.5 rounded-full transition-colors", i === index ? "bg-primary" : "bg-foreground/25")} />
        ))}
      </div>
    </div>
  );
};
