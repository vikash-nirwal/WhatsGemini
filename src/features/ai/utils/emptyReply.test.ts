import { describeEmptyReply } from "./emptyReply";

describe("describeEmptyReply", () => {
  it("points at the token budget for every provider's out-of-tokens reason", () => {
    for (const reason of ["MAX_TOKENS", "length", "max_tokens"]) {
      expect(describeEmptyReply(reason)).toMatch(/Max output tokens/);
      expect(describeEmptyReply(reason)).toContain(reason);
    }
  });

  it("names any other reason without the token hint", () => {
    const message = describeEmptyReply("OTHER");
    expect(message).toContain("OTHER");
    expect(message).not.toMatch(/Max output tokens/);
  });

  it("still reads sensibly with no reason at all", () => {
    expect(describeEmptyReply()).toBe("The model returned an empty reply. Try regenerating, or switch models.");
  });
});
