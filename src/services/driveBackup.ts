// Backup to Google Drive (#54). The full backup zip is encrypted in the
// browser with a passphrase only the user knows, then stored in the Drive's
// hidden app-data folder, which only this app can see. There's no server:
// Google's own sign-in popup (Google Identity Services) hands the page a
// short-lived token for that one folder, using an OAuth client ID the user
// creates once in Google Cloud.

export const LS_GOOGLE_CLIENT_ID = "google_drive_client_id";
const SCOPE = "https://www.googleapis.com/auth/drive.appdata";
const GIS_SRC = "https://accounts.google.com/gsi/client";
const DRIVE = "https://www.googleapis.com/drive/v3";
const UPLOAD = "https://www.googleapis.com/upload/drive/v3/files?uploadType=resumable";
// Older backups beyond this many are deleted after a new one is saved.
export const KEEP_BACKUPS = 5;

// ---- Encryption ----

// "WGBK1", the file marker.
const MAGIC = new Uint8Array([0x57, 0x47, 0x42, 0x4b, 0x31]);
const ITERATIONS = 250_000;

const deriveKey = async (passphrase: string, salt: Uint8Array): Promise<CryptoKey> => {
  const base = await crypto.subtle.importKey("raw", new TextEncoder().encode(passphrase), "PBKDF2", false, ["deriveKey"]);
  return crypto.subtle.deriveKey(
    { name: "PBKDF2", salt: salt as BufferSource, iterations: ITERATIONS, hash: "SHA-256" },
    base,
    { name: "AES-GCM", length: 256 },
    false,
    ["encrypt", "decrypt"]
  );
};

// The first format, sealed in one piece. Backups are no longer written this
// way, since a big one can't be held in memory twice over, but the ones
// already in Drive still open; this stays so tests can make one.
// Layout: "WGBK1", 16-byte salt, 12-byte IV, then AES-GCM ciphertext.
export const encryptBackup = async (data: ArrayBuffer, passphrase: string): Promise<Uint8Array> => {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const iv = crypto.getRandomValues(new Uint8Array(12));
  const key = await deriveKey(passphrase, salt);
  const cipher = new Uint8Array(await crypto.subtle.encrypt({ name: "AES-GCM", iv }, key, data));
  const out = new Uint8Array(MAGIC.length + salt.length + iv.length + cipher.length);
  out.set(MAGIC, 0);
  out.set(salt, MAGIC.length);
  out.set(iv, MAGIC.length + salt.length);
  out.set(cipher, MAGIC.length + salt.length + iv.length);
  return out;
};

export class WrongPassphraseError extends Error {
  constructor() {
    super("That passphrase doesn't open this backup.");
  }
}

export const decryptBackup = async (bytes: Uint8Array, passphrase: string): Promise<ArrayBuffer> => {
  const header = bytes.slice(0, MAGIC.length);
  if (header.length !== MAGIC.length || header.some((b, i) => b !== MAGIC[i])) throw new Error("This isn't a Kindred Drive backup.");
  const salt = bytes.slice(MAGIC.length, MAGIC.length + 16);
  const iv = bytes.slice(MAGIC.length + 16, MAGIC.length + 28);
  const key = await deriveKey(passphrase, salt);
  try {
    return await crypto.subtle.decrypt({ name: "AES-GCM", iv }, key, bytes.slice(MAGIC.length + 28));
  } catch {
    throw new WrongPassphraseError();
  }
};

// The chunked format: each piece is sealed on its own, so a backup of any
// size is read, sealed and kept a few MB at a time.
// Layout: "WGBK2", 16-byte salt, 8-byte nonce prefix, 4-byte chunk size,
// then the chunks, each its AES-GCM ciphertext (the chunk plus a 16-byte
// tag). A chunk's IV is the prefix and its 4-byte number, so chunks can't
// be swapped; the last one is sealed with a mark of its own, so a file cut
// short at a chunk boundary is noticed too.
const MAGIC2 = new Uint8Array([0x57, 0x47, 0x42, 0x4b, 0x32]);
const HEADER2 = MAGIC2.length + 16 + 8 + 4;
const TAG = 16;
export const CHUNK_BYTES = 4 * 1024 * 1024;
const NOT_LAST = new Uint8Array([0]);
const LAST = new Uint8Array([1]);

const chunkIv = (prefix: Uint8Array, index: number) => {
  const iv = new Uint8Array(12);
  iv.set(prefix, 0);
  new DataView(iv.buffer).setUint32(8, index);
  return iv;
};

// Blob.arrayBuffer is missing from older browsers and from the test DOM.
const readBlob = (blob: Blob): Promise<ArrayBuffer> =>
  typeof blob.arrayBuffer === "function"
    ? blob.arrayBuffer()
    : new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result as ArrayBuffer);
        reader.onerror = () => reject(reader.error);
        reader.readAsArrayBuffer(blob);
      });

export const encryptBackupBlob = async (data: Blob, passphrase: string, chunkBytes = CHUNK_BYTES): Promise<Blob> => {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const prefix = crypto.getRandomValues(new Uint8Array(8));
  const key = await deriveKey(passphrase, salt);
  const header = new Uint8Array(HEADER2);
  header.set(MAGIC2, 0);
  header.set(salt, MAGIC2.length);
  header.set(prefix, MAGIC2.length + 16);
  new DataView(header.buffer).setUint32(MAGIC2.length + 24, chunkBytes);
  const parts: BlobPart[] = [header];
  // Always at least one chunk, so even an empty file has its last mark.
  const count = Math.max(1, Math.ceil(data.size / chunkBytes));
  for (let i = 0; i < count; i++) {
    const plain = await readBlob(data.slice(i * chunkBytes, (i + 1) * chunkBytes));
    const additionalData = i === count - 1 ? LAST : NOT_LAST;
    const cipher = await crypto.subtle.encrypt({ name: "AES-GCM", iv: chunkIv(prefix, i), additionalData }, key, plain);
    // A Blob per chunk moves it out of the page's memory straight away.
    parts.push(new Blob([cipher]));
  }
  return new Blob(parts, { type: "application/octet-stream" });
};

const startsWith = (bytes: Uint8Array, magic: Uint8Array) => bytes.length >= magic.length && magic.every((b, i) => bytes[i] === b);

// Opens a backup of either format into the zip it holds.
export const decryptBackupBlob = async (sealed: Blob, passphrase: string): Promise<Blob> => {
  const head = new Uint8Array(await readBlob(sealed.slice(0, HEADER2)));
  if (startsWith(head, MAGIC)) return new Blob([await decryptBackup(new Uint8Array(await readBlob(sealed)), passphrase)], { type: "application/zip" });
  if (!startsWith(head, MAGIC2) || head.length < HEADER2) throw new Error("This isn't a Kindred Drive backup.");
  const salt = head.slice(MAGIC2.length, MAGIC2.length + 16);
  const prefix = head.slice(MAGIC2.length + 16, MAGIC2.length + 24);
  const chunkBytes = new DataView(head.buffer).getUint32(MAGIC2.length + 24);
  const key = await deriveKey(passphrase, salt);
  const parts: Blob[] = [];
  const sealedChunk = chunkBytes + TAG;
  const body = sealed.size - HEADER2;
  const count = Math.max(1, Math.ceil(body / sealedChunk));
  for (let i = 0; i < count; i++) {
    const start = HEADER2 + i * sealedChunk;
    const cipher = await readBlob(sealed.slice(start, start + sealedChunk));
    const additionalData = i === count - 1 ? LAST : NOT_LAST;
    try {
      parts.push(new Blob([await crypto.subtle.decrypt({ name: "AES-GCM", iv: chunkIv(prefix, i), additionalData }, key, cipher)]));
    } catch {
      // The first chunk failing is the passphrase; a later one, the file.
      if (i === 0) throw new WrongPassphraseError();
      throw new Error("This backup is damaged or incomplete, so it can't be opened.");
    }
  }
  return new Blob(parts, { type: "application/zip" });
};

// ---- Google sign-in ----

interface TokenClient {
  requestAccessToken: (opts?: { prompt?: string }) => void;
}
declare global {
  interface Window {
    google?: { accounts?: { oauth2?: { initTokenClient: (cfg: { client_id: string; scope: string; callback: (r: { access_token?: string; error?: string; error_description?: string }) => void; error_callback?: (e: { type?: string; message?: string }) => void }) => TokenClient } } };
  }
}

const loadGis = (): Promise<void> =>
  window.google?.accounts?.oauth2
    ? Promise.resolve()
    : new Promise((resolve, reject) => {
        const script = document.createElement("script");
        script.src = GIS_SRC;
        script.async = true;
        script.onload = () => resolve();
        script.onerror = () => reject(new Error("Couldn't load Google sign-in. Check your connection."));
        document.head.appendChild(script);
      });

let cachedToken: { token: string; expires: number } | null = null;

export const getDriveToken = async (clientId: string): Promise<string> => {
  if (cachedToken && cachedToken.expires > Date.now() + 60_000) return cachedToken.token;
  await loadGis();
  const oauth2 = window.google?.accounts?.oauth2;
  if (!oauth2) throw new Error("Google sign-in didn't load.");
  return new Promise((resolve, reject) => {
    const client = oauth2.initTokenClient({
      client_id: clientId,
      scope: SCOPE,
      callback: (r) => {
        if (!r.access_token) return reject(new Error(r.error_description || r.error || "Google sign-in was cancelled."));
        // Tokens last about an hour; keep it for this page's session only.
        cachedToken = { token: r.access_token, expires: Date.now() + 55 * 60_000 };
        resolve(r.access_token);
      },
      error_callback: (e) => reject(new Error(e.type === "popup_closed" ? "Google sign-in was closed." : e.message || "Google sign-in failed.")),
    });
    client.requestAccessToken();
  });
};

// For the daily backup while the app is open (#198): the token from this
// visit's sign-in, if it's still good - never a new sign-in, which would
// need you there - and the passphrase you used this visit, in memory only.
export const cachedDriveToken = (): string | undefined => (cachedToken && cachedToken.expires > Date.now() + 60_000 ? cachedToken.token : undefined);
let sessionPassphrase: string | undefined;
export const rememberPassphrase = (passphrase: string | undefined) => {
  sessionPassphrase = passphrase;
};
export const rememberedPassphrase = () => sessionPassphrase;

export const forgetDriveToken = () => {
  cachedToken = null;
};

// ---- Drive files ----

export interface DriveBackup {
  id: string;
  name: string;
  size?: number;
  createdTime: string;
}

const driveFetch = async (token: string, url: string, init: RequestInit = {}): Promise<Response> => {
  const res = await fetch(url, { ...init, headers: { ...(init.headers || {}), Authorization: `Bearer ${token}` } });
  if (res.status === 401) forgetDriveToken();
  if (!res.ok) throw new Error(`Google Drive said ${res.status}${res.statusText ? ` ${res.statusText}` : ""}.`);
  return res;
};

export const listDriveBackups = async (token: string): Promise<DriveBackup[]> => {
  const params = new URLSearchParams({ spaces: "appDataFolder", fields: "files(id,name,size,createdTime)", orderBy: "createdTime desc", pageSize: "50" });
  const res = await driveFetch(token, `${DRIVE}/files?${params}`);
  const data = await res.json();
  return (data.files || []).map((f: any) => ({ id: f.id, name: f.name, size: f.size ? Number(f.size) : undefined, createdTime: f.createdTime }));
};

// Drive's resumable upload: one request names the file and returns an
// upload address, then the file goes up in pieces, so a big backup is
// never sent, or held, as one request. Pieces must be a multiple of 256 KB.
export const UPLOAD_PIECE_BYTES = 8 * 1024 * 1024;

export const uploadDriveBackup = async (token: string, file: Blob, name: string, pieceBytes = UPLOAD_PIECE_BYTES): Promise<DriveBackup> => {
  const start = await driveFetch(token, `${UPLOAD}&fields=id,name,size,createdTime`, {
    method: "POST",
    headers: {
      "Content-Type": "application/json; charset=UTF-8",
      "X-Upload-Content-Type": "application/octet-stream",
      "X-Upload-Content-Length": String(file.size),
    },
    body: JSON.stringify({ name, parents: ["appDataFolder"], mimeType: "application/octet-stream" }),
  });
  const session = start.headers.get("Location");
  if (!session) throw new Error("Google Drive didn't start the upload.");
  for (let from = 0; ; from += pieceBytes) {
    const to = Math.min(from + pieceBytes, file.size);
    const res = await fetch(session, {
      method: "PUT",
      headers: { Authorization: `Bearer ${token}`, "Content-Range": `bytes ${from}-${to - 1}/${file.size}` },
      body: file.slice(from, to),
    });
    // 308 means "got it, send the next piece"; the last piece gets the file.
    if (res.status === 308 && to < file.size) continue;
    if (res.status === 401) forgetDriveToken();
    if (!res.ok) throw new Error(`Google Drive said ${res.status}${res.statusText ? ` ${res.statusText}` : ""} while uploading.`);
    return res.json();
  }
};

// Kept as a Blob, which the browser can hold outside the page's memory.
export const downloadDriveBackup = async (token: string, id: string): Promise<Blob> => {
  const res = await driveFetch(token, `${DRIVE}/files/${encodeURIComponent(id)}?alt=media`);
  return res.blob();
};

export const deleteDriveBackup = async (token: string, id: string): Promise<void> => {
  await driveFetch(token, `${DRIVE}/files/${encodeURIComponent(id)}`, { method: "DELETE" });
};

// Keeps the newest few; failures here don't fail the backup itself.
export const pruneDriveBackups = async (token: string, keep = KEEP_BACKUPS): Promise<number> => {
  const backups = await listDriveBackups(token);
  const old = backups.slice(keep);
  for (const b of old) await deleteDriveBackup(token, b.id).catch(() => undefined);
  return old.length;
};
