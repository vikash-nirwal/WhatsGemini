import { shotsFor } from "./pictureSeries";

describe("shotsFor", () => {
  it("gives a series on ComfyUI and SD WebUI, at most four shots", () => {
    expect(shotsFor("comfyui", 3)).toBe(3);
    expect(shotsFor("sdwebui", 9)).toBe(4);
  });
  it("gives one picture anywhere else, or when none was asked for", () => {
    expect(shotsFor("fal", 3)).toBe(1);
    expect(shotsFor("gemini", 4)).toBe(1);
    expect(shotsFor("comfyui")).toBe(1);
  });
});
