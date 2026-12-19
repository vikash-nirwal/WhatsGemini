// A picture's width and height read from its own header (2026-12-19), so a
// picture changed with words keeps its shape without being drawn on a page
// first. PNG keeps them at a fixed place; JPEG in its first "start of frame"
// block; WebP in its VP8/VP8L/VP8X chunk. Anything else gives undefined.

const bytesOf = (base64: string, count: number): Uint8Array => {
  // Only the start is needed, and base64 decodes in blocks of 4 characters.
  const chars = Math.min(base64.length, Math.ceil(count / 3) * 4);
  const binary = atob(base64.slice(0, chars - (chars % 4)));
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) out[i] = binary.charCodeAt(i);
  return out;
};

export const imageDimensions = (base64: string): { width: number; height: number } | undefined => {
  let b: Uint8Array;
  try {
    b = bytesOf(base64, 64 * 1024);
  } catch {
    return undefined;
  }
  const u16 = (i: number) => (b[i] << 8) | b[i + 1];
  const u32 = (i: number) => ((b[i] << 24) | (b[i + 1] << 16) | (b[i + 2] << 8) | b[i + 3]) >>> 0;
  // PNG: the IHDR chunk comes first.
  if (b[0] === 0x89 && b[1] === 0x50 && b[2] === 0x4e && b[3] === 0x47 && b.length >= 24) {
    return { width: u32(16), height: u32(20) };
  }
  // JPEG: walk the blocks to the first start of frame (C0-CF, but not the
  // C4, C8 and CC ones, which aren't frames).
  if (b[0] === 0xff && b[1] === 0xd8) {
    let i = 2;
    while (i + 9 < b.length) {
      if (b[i] !== 0xff) return undefined;
      const marker = b[i + 1];
      const length = u16(i + 2);
      if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
        return { height: u16(i + 5), width: u16(i + 7) };
      }
      i += 2 + length;
    }
    return undefined;
  }
  // WebP: "RIFF....WEBP" and then the image chunk.
  if (b.length >= 30 && String.fromCharCode(b[0], b[1], b[2], b[3]) === "RIFF" && String.fromCharCode(b[8], b[9], b[10], b[11]) === "WEBP") {
    const chunk = String.fromCharCode(b[12], b[13], b[14], b[15]);
    if (chunk === "VP8X") return { width: 1 + (b[24] | (b[25] << 8) | (b[26] << 16)), height: 1 + (b[27] | (b[28] << 8) | (b[29] << 16)) };
    if (chunk === "VP8 ") return { width: (b[26] | (b[27] << 8)) & 0x3fff, height: (b[28] | (b[29] << 8)) & 0x3fff };
    if (chunk === "VP8L") {
      const bits = b[21] | (b[22] << 8) | (b[23] << 16) | (b[24] << 24);
      return { width: (bits & 0x3fff) + 1, height: ((bits >> 14) & 0x3fff) + 1 };
    }
  }
  return undefined;
};

// The shape as "width:height", what sizeForAspectRatio reads.
export const aspectOf = (base64: string): string | undefined => {
  const size = imageDimensions(base64);
  return size && size.width > 0 && size.height > 0 ? `${size.width}:${size.height}` : undefined;
};
