import { galleryNewestFirst } from "./galleryOrder";
import { Message } from "src/types";

const msg = (timestamp: number, images: string[]): Message => ({ id: `m${timestamp}`, role: "ai", txt: "", timestamp, images } as Message);

describe("galleryNewestFirst", () => {
  it("puts the last saved gallery picture first", () => {
    expect(galleryNewestFirst(["a", "b", "c"], [])).toEqual(["c", "b", "a"]);
  });

  it("interleaves chat pictures with gallery pictures by time", () => {
    const messages = [msg(100, ["a"]), msg(200, ["x"]), msg(300, ["b"])];
    expect(galleryNewestFirst(["a", "b"], messages)).toEqual(["b", "x", "a"]);
  });

  it("dates an unseen gallery picture by the one saved before it", () => {
    const messages = [msg(100, ["a"]), msg(200, ["x"])];
    // "u" was saved right after "a", so it's older than chat picture "x".
    expect(galleryNewestFirst(["a", "u"], messages)).toEqual(["x", "u", "a"]);
  });

  it("lists each picture once", () => {
    expect(galleryNewestFirst(["a", "a"], [msg(1, ["a"]), msg(2, ["a"])])).toEqual(["a"]);
  });

  it("keeps a series from one message newest first", () => {
    expect(galleryNewestFirst([], [msg(5, ["s1", "s2", "s3"])])).toEqual(["s3", "s2", "s1"]);
  });
});
