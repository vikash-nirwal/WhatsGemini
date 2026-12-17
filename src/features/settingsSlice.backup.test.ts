import reducer, { BACKUP_FIELDS, restoreSettingsFields } from "./settingsSlice";

// Settings in backups (2026-12-17): providers, models, the picture setup,
// addresses and privacy come back from a backup; nothing else does.
describe("restoreSettingsFields", () => {
  const before = reducer(undefined, { type: "init" });

  it("puts back the listed fields", () => {
    const after = reducer(before, restoreSettingsFields({ chatProvider: "anthropic", helperModel: "claude-haiku-5-5", sdWebuiApiUrl: "http://box:7860", privacy: { blurNsfwImages: true } }));
    expect(after.chatProvider).toBe("anthropic");
    expect(after.helperModel).toBe("claude-haiku-5-5");
    expect(after.sdWebuiApiUrl).toBe("http://box:7860");
    expect(after.privacy).toEqual({ ...before.privacy, blurNsfwImages: true });
  });

  it("ignores fields it doesn't list and values of the wrong type", () => {
    const after = reducer(before, restoreSettingsFields({ temperature: 2, sdWebuiBatchSize: "lots", chatProvider: null }));
    expect(after.temperature).toBe(before.temperature);
    expect(after.sdWebuiBatchSize).toBe(before.sdWebuiBatchSize);
    expect(after.chatProvider).toBe(before.chatProvider);
    expect(BACKUP_FIELDS).not.toContain("temperature");
  });
});
