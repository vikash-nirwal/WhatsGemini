import { Chat, Message } from "../../types";
import { formatBytes, pickUnused, RECENT_MS, withoutPictures } from "./mediaCleanup";

const message = (id: string, images?: string[], videos?: string[]): Message => ({ id, role: "ai", txt: id, timestamp: 0, images, videos }) as Message;

describe("pickUnused", () => {
  const now = 10 * RECENT_MS;
  const entries = [
    { id: "used", size: 10, createdAt: 0 },
    { id: "old", size: 20, createdAt: 0 },
    { id: "new", size: 30, createdAt: now - 1000 },
  ];

  it("takes only pictures nothing names that aren't just stored", () => {
    expect(pickUnused(entries, new Set(["used"]), now).map((e) => e.id)).toEqual(["old"]);
  });

  it("takes a picture once it's old enough", () => {
    expect(pickUnused(entries, new Set(["used"]), now + RECENT_MS).map((e) => e.id)).toEqual(["old", "new"]);
  });
});

describe("withoutPictures", () => {
  const chat = {
    content: [message("a", ["media:x", "local:y.png"]), message("b"), message("c", undefined, ["media:v"])],
    tree: {
      nodes: {
        n1: { id: "n1", parentId: null, childrenIds: [], message: message("a", ["media:x"]) },
        n2: { id: "n2", parentId: null, childrenIds: [], message: message("b") },
      },
    },
  } as unknown as Chat;

  it("drops the pictures from messages and branches, keeping the messages", () => {
    const next = withoutPictures(chat, new Set(["media:x", "media:v"]));
    expect(next.content.map((m) => m.images)).toEqual([["local:y.png"], undefined, undefined]);
    expect(next.content[2].videos).toEqual([]);
    expect(next.content.map((m) => m.txt)).toEqual(["a", "b", "c"]);
    expect(next.tree!.nodes.n1.message.images).toEqual([]);
    // Untouched messages stay the same objects.
    expect(next.content[1]).toBe(chat.content[1]);
    expect(next.tree!.nodes.n2).toBe(chat.tree!.nodes.n2);
  });

  it("gives the same chat back when it has none of them", () => {
    expect(withoutPictures(chat, new Set(["media:nope"]))).toBe(chat);
  });
});

describe("formatBytes", () => {
  it("rounds to a readable size", () => {
    expect(formatBytes(512)).toBe("512 B");
    expect(formatBytes(48_000)).toBe("48 KB");
    expect(formatBytes(12_345_678)).toBe("12.3 MB");
    expect(formatBytes(2_500_000_000)).toBe("2.5 GB");
  });
});

test("deleting a picture moves the drafts after it down with the pictures kept (2026-12-19)", () => {
  const chat = { content: [{ txt: "", role: "assistant", images: ["a", "b", "c"], draftShots: [0, 2] } as unknown as Message] };
  expect(withoutPictures(chat, new Set(["a"])).content![0]).toMatchObject({ images: ["b", "c"], draftShots: [1] });
  expect(withoutPictures(chat, new Set(["a", "c"])).content![0].draftShots).toBeUndefined();
});
