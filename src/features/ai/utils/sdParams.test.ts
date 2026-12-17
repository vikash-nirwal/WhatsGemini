import { sanitizeSdParams } from "./sdParams";

describe("sanitizeSdParams", () => {
  it("keeps sensible values as they are", () => {
    expect(sanitizeSdParams({ width: 512, height: 768, steps: 25, cfg_scale: 7, sampler_name: "DPM++ 2M Karras" }))
      .toEqual({ width: 512, height: 768, steps: 25, cfg_scale: 7, sampler_name: "DPM++ 2M Karras" });
  });

  it("clamps sizes to multiples of 64 between 256 and 1536", () => {
    expect(sanitizeSdParams({ width: 4096, height: 100 })).toEqual({ width: 1536, height: 256 });
    expect(sanitizeSdParams({ width: 700, height: "830" })).toEqual({ width: 704, height: 832 });
  });

  it("clamps steps and cfg_scale", () => {
    expect(sanitizeSdParams({ steps: 150, cfg_scale: 30 })).toEqual({ steps: 40, cfg_scale: 15 });
    expect(sanitizeSdParams({ steps: 3.6, cfg_scale: 0 })).toEqual({ steps: 15, cfg_scale: 1 });
  });

  it("normalizes known samplers and drops unknown ones", () => {
    expect(sanitizeSdParams({ sampler_name: " euler A " })).toEqual({ sampler_name: "Euler a" });
    expect(sanitizeSdParams({ sampler_name: "Turbo Magic" })).toEqual({});
  });

  it("drops unknown keys, non-numbers and fractional seeds, and keeps integer seeds", () => {
    expect(sanitizeSdParams({ steps: "lots", width: null, prompt: "x", seed: 1.5 })).toEqual({});
    expect(sanitizeSdParams({ seed: 42 })).toEqual({ seed: 42 });
  });

  it("returns nothing for non-objects", () => {
    expect(sanitizeSdParams(null)).toEqual({});
    expect(sanitizeSdParams("512x768")).toEqual({});
    expect(sanitizeSdParams([512, 768])).toEqual({});
  });
});
