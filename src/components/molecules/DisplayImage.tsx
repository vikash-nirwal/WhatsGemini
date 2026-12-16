import React, { useEffect, useRef, useState } from 'react';
import { dbService } from '../../services/dbService';
import { isMediaRef } from '../../features/media/mediaRefs';
import { thumbnailUrl, whenNearScreen } from '../../features/media/thumbnails';

interface DisplayImageProps extends React.ImgHTMLAttributes<HTMLImageElement> {
  srcContext: string | undefined;
  // Rendered instead of the default "Failed to load image" placeholder when
  // there's no image or it fails to load - lets small/decorative usages
  // (e.g. an avatar circle) fall back to something that fits their shape
  // instead of unreadable tiny text.
  renderError?: React.ReactNode;
  // For a picture in a long grid: load it only once it's scrolled near.
  lazy?: boolean;
  // Show a small copy, about this many pixels on its shorter side, rather
  // than the whole picture (a gallery tile).
  thumbnail?: number;
}

// Where the picture's bytes are, when it's one the app keeps: in the save
// folder, the stored pictures, or inside the text as a data: URL. Anything
// else (a web address) is shown as it is.
const readPicture = async (src: string): Promise<Blob | null | undefined> => {
  if (src.startsWith('local:')) {
    // With no save folder set it can't be read now; it waits as before.
    const dirHandle = await dbService.getSetting("image_save_directory");
    if (!dirHandle) return undefined;
    return (await dirHandle.getFileHandle(src.substring(6))).getFile();
  }
  // Kept apart from its chat (features/media/mediaRefs.ts).
  if (isMediaRef(src)) return dbService.getMediaBlob(src);
  // The browser decodes a data: URL itself, away from the page; decoding it
  // here a character at a time held the page up for every big picture.
  if (src.startsWith('data:image')) return (await fetch(src)).blob();
  return null;
};

export const DisplayImage: React.FC<DisplayImageProps> = ({ srcContext, className, alt, renderError, lazy = false, thumbnail, ...props }) => {
  const [objectUrl, setObjectUrl] = useState<string | null>(null);
  const [error, setError] = useState<boolean>(false);
  // A picture in a long grid waits until it's scrolled near (thumbnails.ts).
  const [near, setNear] = useState(!lazy);
  const placeholder = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (near || !placeholder.current) return;
    return whenNearScreen(placeholder.current, () => setNear(true));
  }, [near]);

  useEffect(() => {
    if (!near || !srcContext) return;
    let ownUrl: string | null = null;
    let isMounted = true;
    setError(false);

    readPicture(srcContext)
      .then(async (blob) => {
        if (!isMounted || blob === undefined) return;
        if (!blob) return setObjectUrl(srcContext); // a web address, as it is
        // A small copy for a tile, kept for the visit; the original otherwise.
        const small = thumbnail ? await thumbnailUrl(srcContext, blob, thumbnail) : null;
        if (!isMounted) return;
        if (small) return setObjectUrl(small);
        ownUrl = URL.createObjectURL(blob);
        setObjectUrl(ownUrl);
      })
      .catch((err) => {
        console.error("Failed to load a picture", err);
        if (!isMounted) return;
        // A data: URL the browser won't fetch still shows as it is.
        if (srcContext.startsWith('data:')) setObjectUrl(srcContext);
        else setError(true);
      });

    return () => {
      isMounted = false;
      if (ownUrl) URL.revokeObjectURL(ownUrl);
    };
  }, [srcContext, near, thumbnail]);

  if (error || !srcContext) {
    if (renderError) return <>{renderError}</>;
    return <div className={`bg-muted flex items-center justify-center text-muted-foreground text-xs p-2 rounded ${className}`}>Failed to load image</div>;
  }

  return objectUrl ? (
    <img src={objectUrl} alt={alt || "Image"} className={className} decoding="async" {...props} />
  ) : (
    <div ref={placeholder} className={`animate-pulse bg-muted rounded ${className}`} />
  );
};
