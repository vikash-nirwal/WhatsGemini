import { buildStopSequences } from "./stopSequences";

describe("buildStopSequences", () => {
  it("stops on a new line in your name, then the others'", () => {
    expect(buildStopSequences("Aria", "Sam", ["Ben", "Cleo"])).toEqual(["\nSam:", "\nBen:", "\nCleo:"]);
  });

  it("falls back to User: when you have no name", () => {
    expect(buildStopSequences("Aria", undefined)).toEqual(["\nUser:"]);
  });

  it("never stops on the speaker's own name, and lists each name once", () => {
    expect(buildStopSequences("Aria", "Sam", ["aria", "Sam", "Ben"])).toEqual(["\nSam:", "\nBen:"]);
  });

  it("keeps to four, the most every provider takes", () => {
    expect(buildStopSequences("A", "B", ["C", "D", "E", "F"])).toHaveLength(4);
  });
});
