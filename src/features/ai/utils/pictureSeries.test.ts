import { seedForShot, shotsFor } from "./pictureSeries";

describe("shotsFor", () => {
  it("gives a series on ComfyUI and SD WebUI, at most ten shots", () => {
    expect(shotsFor("comfyui", 3)).toBe(3);
    expect(shotsFor("sdwebui", 10)).toBe(10);
    expect(shotsFor("sdwebui", 25)).toBe(10);
  });
  it("gives one picture anywhere else, or when none was asked for", () => {
    expect(shotsFor("fal", 3)).toBe(1);
    expect(shotsFor("gemini", 4)).toBe(1);
    expect(shotsFor("comfyui")).toBe(1);
  });
});

describe("seedForShot", () => {
  it("gives each picture its own seed, and a motion's frames one", () => {
    expect([0, 1, 2].map((i) => seedForShot(100, i, false))).toEqual([100, 101, 102]);
    expect([0, 1, 2].map((i) => seedForShot(100, i, true))).toEqual([100, 100, 100]);
  });
});
