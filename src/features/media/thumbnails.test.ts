import { thumbnailUrl, whenNearScreen } from "./thumbnails";

describe("thumbnailUrl", () => {
  it("shows the original where the browser can't make a small copy", async () => {
    // jsdom has no createImageBitmap.
    expect(await thumbnailUrl("a", new Blob(["x"]), 320)).toBeNull();
  });

  it("makes each picture's copy once per size", () => {
    const blob = new Blob(["x"]);
    expect(thumbnailUrl("b", blob, 320)).toBe(thumbnailUrl("b", blob, 320));
    expect(thumbnailUrl("b", blob, 320)).not.toBe(thumbnailUrl("b", blob, 640));
  });
});

describe("whenNearScreen", () => {
  it("loads at once where the browser can't tell what's on screen", () => {
    // jsdom has no IntersectionObserver.
    const wake = jest.fn();
    whenNearScreen(document.createElement("div"), wake);
    expect(wake).toHaveBeenCalledTimes(1);
  });
});
