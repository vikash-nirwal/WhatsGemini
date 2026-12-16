import { webcrypto } from "crypto";
import { TextDecoder, TextEncoder } from "util";

// jsdom has no Web Crypto subtle API, and older ones no TextEncoder; Node's
// own are the same API.
Object.assign(globalThis, { TextEncoder, TextDecoder });
if (!globalThis.crypto?.subtle) Object.defineProperty(globalThis, "crypto", { value: webcrypto, configurable: true });

// eslint-disable-next-line import/first
import { decryptBackup, decryptBackupBlob, encryptBackup, encryptBackupBlob, listDriveBackups, pruneDriveBackups, uploadDriveBackup, WrongPassphraseError } from "./driveBackup";

const text = (s: string) => new TextEncoder().encode(s).buffer as ArrayBuffer;

describe("backup encryption", () => {
  it("round-trips with the right passphrase and hides the content", async () => {
    const sealed = await encryptBackup(text('{"characters":["Aria"]}'), "correct horse");
    expect(new TextDecoder().decode(sealed.slice(0, 5))).toBe("WGBK1");
    expect(new TextDecoder().decode(sealed)).not.toContain("Aria");
    const opened = await decryptBackup(sealed, "correct horse");
    expect(new TextDecoder().decode(opened)).toBe('{"characters":["Aria"]}');
  });

  it("refuses a wrong passphrase and a file that isn't a backup", async () => {
    const sealed = await encryptBackup(text("secret"), "right");
    await expect(decryptBackup(sealed, "wrong")).rejects.toBeInstanceOf(WrongPassphraseError);
    await expect(decryptBackup(new Uint8Array([1, 2, 3]), "right")).rejects.toThrow("isn't a Kindred Drive backup");
  });

  it("uses a fresh salt and IV every time", async () => {
    const a = await encryptBackup(text("same"), "p");
    const b = await encryptBackup(text("same"), "p");
    expect(Buffer.from(a).equals(Buffer.from(b))).toBe(false);
  });
});

describe("Drive files", () => {
  const files = [
    { id: "6", name: "b6", createdTime: "2026-10-06" },
    { id: "5", name: "b5", createdTime: "2026-10-05" },
    { id: "4", name: "b4", createdTime: "2026-10-04" },
    { id: "3", name: "b3", createdTime: "2026-10-03" },
    { id: "2", name: "b2", createdTime: "2026-10-02", size: "10" },
    { id: "1", name: "b1", createdTime: "2026-10-01" },
  ];
  let calls: { url: string; method: string; auth: string | null }[];

  beforeEach(() => {
    calls = [];
    (global as any).fetch = async (url: string, init: RequestInit = {}) => {
      calls.push({ url, method: init.method || "GET", auth: new Headers(init.headers).get("Authorization") });
      return { ok: true, status: 200, json: async () => ({ files }) } as any;
    };
  });

  it("lists backups in the app-data folder with the token", async () => {
    const list = await listDriveBackups("tok");
    expect(list).toHaveLength(6);
    expect(list[4].size).toBe(10);
    expect(calls[0].url).toContain("spaces=appDataFolder");
    expect(calls[0].auth).toBe("Bearer tok");
  });

  it("deletes all but the newest five", async () => {
    expect(await pruneDriveBackups("tok")).toBe(1);
    expect(calls.filter((c) => c.method === "DELETE").map((c) => c.url)).toEqual(["https://www.googleapis.com/drive/v3/files/1"]);
  });
});

// jsdom's Blob has no arrayBuffer() or text(), so read it the old way.
const bytesOf = (blob: Blob): Promise<Uint8Array> =>
  new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(new Uint8Array(reader.result as ArrayBuffer));
    reader.onerror = () => reject(reader.error);
    reader.readAsArrayBuffer(blob);
  });
const textOf = async (blob: Blob) => new TextDecoder().decode(await bytesOf(blob));
const HEADER = 33;

describe("backup encryption in chunks", () => {
  const plain = "Aria and Bram, chapter one. ".repeat(4); // 112 bytes, so 12 chunks of 10

  it("round-trips a file of many chunks and hides the content", async () => {
    const sealed = await encryptBackupBlob(new Blob([plain]), "correct horse", 10);
    const bytes = await bytesOf(sealed);
    expect(new TextDecoder().decode(bytes.slice(0, 5))).toBe("WGBK2");
    expect(bytes.length).toBe(HEADER + 112 + 12 * 16);
    expect(new TextDecoder().decode(bytes)).not.toContain("Aria");
    expect(await textOf(await decryptBackupBlob(sealed, "correct horse"))).toBe(plain);
  });

  it("round-trips a file that fills its last chunk exactly, and an empty one", async () => {
    const forty = "x".repeat(40);
    expect(await textOf(await decryptBackupBlob(await encryptBackupBlob(new Blob([forty]), "p", 10), "p"))).toBe(forty);
    expect(await textOf(await decryptBackupBlob(await encryptBackupBlob(new Blob([]), "p", 10), "p"))).toBe("");
  });

  it("refuses a wrong passphrase", async () => {
    const sealed = await encryptBackupBlob(new Blob([plain]), "right", 10);
    await expect(decryptBackupBlob(sealed, "wrong")).rejects.toBeInstanceOf(WrongPassphraseError);
  });

  it("notices a file cut short at a chunk boundary, or with chunks swapped", async () => {
    const bytes = await bytesOf(await encryptBackupBlob(new Blob([plain]), "p", 10));
    const cut = bytes.slice(0, HEADER + 3 * 26);
    await expect(decryptBackupBlob(new Blob([cut as BlobPart]), "p")).rejects.toThrow("damaged or incomplete");
    const swapped = bytes.slice();
    swapped.set(bytes.slice(HEADER + 26, HEADER + 52), HEADER + 52);
    swapped.set(bytes.slice(HEADER + 52, HEADER + 78), HEADER + 26);
    await expect(decryptBackupBlob(new Blob([swapped as BlobPart]), "p")).rejects.toThrow("damaged or incomplete");
  });

  it("still opens a backup in the first, one-piece format", async () => {
    const old = await encryptBackup(text("an old backup"), "p");
    expect(await textOf(await decryptBackupBlob(new Blob([old as BlobPart]), "p"))).toBe("an old backup");
    await expect(decryptBackupBlob(new Blob([old as BlobPart]), "q")).rejects.toBeInstanceOf(WrongPassphraseError);
    await expect(decryptBackupBlob(new Blob(["not a backup at all, really"]), "p")).rejects.toThrow("isn't a Kindred Drive backup");
  });
});

describe("uploading in pieces", () => {
  it("starts a resumable upload and sends the file a piece at a time", async () => {
    const puts: { range: string; body: string }[] = [];
    let start: { url: string; headers: Headers; body: string } | null = null;
    (global as any).fetch = async (url: string, init: RequestInit = {}) => {
      if (init.method === "POST") {
        start = { url, headers: new Headers(init.headers), body: String(init.body) };
        return { ok: true, status: 200, headers: new Headers({ Location: "https://upload.test/session" }), json: async () => ({}) } as any;
      }
      const range = new Headers(init.headers).get("Content-Range")!;
      puts.push({ range, body: await textOf(init.body as Blob) });
      const done = range.endsWith("-24/25");
      return { ok: done, status: done ? 200 : 308, headers: new Headers(), json: async () => ({ id: "f9", name: "b.wgbk" }) } as any;
    };
    const file = new Blob(["abcdefghijklmnopqrstuvwxy"]);
    const saved = await uploadDriveBackup("tok", file, "b.wgbk", 10);
    expect(saved.id).toBe("f9");
    expect(start!.url).toContain("uploadType=resumable");
    expect(start!.headers.get("Authorization")).toBe("Bearer tok");
    expect(start!.headers.get("X-Upload-Content-Length")).toBe("25");
    expect(JSON.parse(start!.body).parents).toEqual(["appDataFolder"]);
    expect(puts).toEqual([
      { range: "bytes 0-9/25", body: "abcdefghij" },
      { range: "bytes 10-19/25", body: "klmnopqrst" },
      { range: "bytes 20-24/25", body: "uvwxy" },
    ]);
  });

  it("stops with Drive's answer when a piece is refused", async () => {
    (global as any).fetch = async (_url: string, init: RequestInit = {}) =>
      init.method === "POST"
        ? ({ ok: true, status: 200, headers: new Headers({ Location: "https://upload.test/session" }) } as any)
        : ({ ok: false, status: 403, statusText: "Forbidden", headers: new Headers() } as any);
    await expect(uploadDriveBackup("tok", new Blob(["abc"]), "b.wgbk", 10)).rejects.toThrow("Google Drive said 403 Forbidden while uploading.");
  });
});
