import { aspectOf, imageDimensions } from "./imageSize";
import { clearFeedback, feedbackCounts, feedbackGuide, recordBadPicture } from "./pictureFeedback";
import { pictureCheckFailure, pictureCheckPrompt } from "./pictureCheck";
import { previewFromFrame, ProgressState } from "./progress";

// The pieces behind a ComfyUI picture's tools (2026-12-19).

const base64Of = (bytes: number[]) => btoa(String.fromCharCode(...bytes));

describe("imageDimensions", () => {
  it("reads a PNG's size from its header", () => {
    const png = [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0, 0, 0, 13, 0x49, 0x48, 0x44, 0x52, 0, 0, 3, 64, 0, 0, 4, 192, 8, 2, 0, 0, 0];
    expect(imageDimensions(base64Of(png))).toEqual({ width: 832, height: 1216 });
    expect(aspectOf(base64Of(png))).toBe("832:1216");
  });

  it("reads a JPEG's size from its first frame block", () => {
    // SOI, an APP0 block of 16 bytes, then SOF0 with height 600 and width 800.
    const app0 = [0xff, 0xe0, 0, 16, ...new Array(14).fill(0)];
    const sof0 = [0xff, 0xc0, 0, 17, 8, 2, 88, 3, 32, 3, 1, 0x22, 0, 2, 0x11, 1, 3, 0x11, 1];
    expect(imageDimensions(base64Of([0xff, 0xd8, ...app0, ...sof0]))).toEqual({ width: 800, height: 600 });
  });

  it("gives up on anything else", () => {
    expect(imageDimensions(btoa("not a picture at all"))).toBeUndefined();
  });
});

describe("Bad picture feedback", () => {
  beforeEach(() => localStorage.clear());

  it("counts reasons per workflow and turns them into advice, most frequent first", () => {
    recordBadPicture("custom:swap", ["hands"]);
    recordBadPicture("custom:swap", ["hands", "outfit"], "her hair keeps coming out blonde");
    expect(feedbackCounts("custom:swap").map((f) => [f.id, f.count])).toEqual([["hands", 2], ["outfit", 1]]);
    const guide = feedbackGuide("custom:swap");
    expect(guide).toMatch(/^The user marked earlier pictures from this workflow as bad\./);
    expect(guide.indexOf("2 pictures came out with bad hands")).toBeLessThan(guide.indexOf("A picture came out with the outfit ignored"));
    expect(guide).toContain('"her hair keeps coming out blonde"');
    expect(feedbackGuide("z-image-turbo-txt2img")).toBe("");
    clearFeedback("custom:swap");
    expect(feedbackGuide("custom:swap")).toBe("");
  });
});

describe("the automatic check", () => {
  it("asks about plain mistakes only, with the prompt", () => {
    const prompt = pictureCheckPrompt("a woman in a red dress on a balcony");
    expect(prompt).toContain('"""\na woman in a red dress on a balcony\n"""');
    expect(prompt).toContain("PASS, or FAIL:");
  });

  it("reads a failure and its reason, and takes anything else as a pass", () => {
    expect(pictureCheckFailure("FAIL: two people instead of one.")).toBe("two people instead of one");
    expect(pictureCheckFailure("**FAIL** - extra fingers")).toBe("extra fingers");
    expect(pictureCheckFailure("FAIL")).toBe("it didn't match the prompt");
    expect(pictureCheckFailure("PASS")).toBeUndefined();
    expect(pictureCheckFailure("I can't help with that picture.")).toBeUndefined();
  });
});

describe("previewFromFrame", () => {
  const frame = (event: number, rest: number[]) => {
    const head = new Uint8Array(4);
    new DataView(head.buffer).setUint32(0, event);
    return new Uint8Array([...Array.from(head), ...rest]).buffer;
  };
  const started = (): ProgressState => ({ promptId: "p1", started: new Set(["p1"]), stage: 1 });

  it("takes a bare preview once our job has started", () => {
    const buffer = frame(1, [0, 0, 0, 2, 9, 9, 9]);
    expect(previewFromFrame({ promptId: "p1", started: new Set(), stage: 1 }, buffer)).toBeUndefined();
    const preview = previewFromFrame(started(), buffer)!;
    expect(preview.mimeType).toBe("image/png");
    expect(Array.from(preview.bytes)).toEqual([9, 9, 9]);
  });

  it("takes a preview with metadata only when it names our job", () => {
    const meta = (id: string) => Array.from(JSON.stringify({ prompt_id: id, image_type: "image/jpeg" })).map((c) => c.charCodeAt(0));
    const withMeta = (id: string) => {
      const m = meta(id);
      const len = new Uint8Array(4);
      new DataView(len.buffer).setUint32(0, m.length);
      return frame(4, [...Array.from(len), ...m, 7, 7]);
    };
    expect(previewFromFrame(started(), withMeta("other"))).toBeUndefined();
    const preview = previewFromFrame(started(), withMeta("p1"))!;
    expect(preview.mimeType).toBe("image/jpeg");
    expect(Array.from(preview.bytes)).toEqual([7, 7]);
  });
});

test("the picture check compares the face only when a reference photo goes along", () => {
  expect(pictureCheckPrompt("a woman at a desk", true)).toContain("a different person from the reference");
  expect(pictureCheckPrompt("a woman at a desk")).not.toContain("reference");
});
