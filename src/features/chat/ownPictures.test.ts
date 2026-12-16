import { extractSendPicture, pictureThisTurn, picturesFor, PICTURES_OFF } from "./ownPictures";

const always = () => 0;
const never = () => 0.999;

describe("picturesFor", () => {
  it("reads the slider, or the settings saved before it", () => {
    expect(picturesFor(undefined)).toEqual(PICTURES_OFF);
    expect(picturesFor({ pictures: { frequency: 100, theySend: true, narrator: false } })).toEqual({ frequency: 100, theySend: true, narrator: false });
    // The 2026-12-16 choices.
    expect(picturesFor({ pictures: { often: "often", theySend: false, narrator: true } as any })).toEqual({ frequency: 50, theySend: false, narrator: true });
    expect(picturesFor({ pictures: { often: "off", theySend: true, narrator: false } as any }).frequency).toBe(0);
    // The first auto-selfie switch.
    expect(picturesFor({ autoSelfie: { enabled: true, frequency: 60 } })).toEqual({ frequency: 60, theySend: true, narrator: false });
    expect(picturesFor({ autoSelfie: { enabled: false, frequency: 60 } })).toEqual(PICTURES_OFF);
  });
});

describe("pictureThisTurn", () => {
  const both = { frequency: 30, theySend: true, narrator: true };

  it("rolls at the frequency, and 100% always has one", () => {
    expect(pictureThisTurn({ ...both, frequency: 0 }, always)).toBeUndefined();
    expect(pictureThisTurn(both, () => 0.29)).toBeDefined();
    expect(pictureThisTurn(both, () => 0.3)).toBeUndefined();
    expect(pictureThisTurn({ ...both, frequency: 100, narrator: false }, never)).toBe("character");
  });

  it("goes to whoever is switched on, mostly the character when both are", () => {
    expect(pictureThisTurn({ ...both, theySend: false }, always)).toBe("narrator");
    expect(pictureThisTurn({ ...both, narrator: false }, always)).toBe("character");
    expect(pictureThisTurn({ ...both, theySend: false, narrator: false }, always)).toBeUndefined();
    const rolls = [0, 0.1];
    expect(pictureThisTurn(both, () => rolls.shift()!)).toBe("narrator");
    const rolls2 = [0, 0.9];
    expect(pictureThisTurn(both, () => rolls2.shift()!)).toBe("character");
  });
});

describe("extractSendPicture", () => {
  it("takes the tag out and reads its kind and what it shows", () => {
    expect(extractSendPicture("Look at this mess 😩 [Send picture: selfie - me covered in flour, laughing]")).toEqual({
      text: "Look at this mess 😩",
      picture: { kind: "selfie", what: "me covered in flour, laughing" },
    });
    expect(extractSendPicture("[send picture: Photo — mirror shot in my new dress]\nWell?").picture).toEqual({ kind: "photo", what: "mirror shot in my new dress" });
    expect(extractSendPicture("no picture here")).toEqual({ text: "no picture here" });
  });
});

describe("shots per picture", () => {
  it("keeps a series setting, and drops one shot as the default", () => {
    expect(picturesFor({ pictures: { frequency: 50, theySend: true, narrator: false, shots: 3 } }).shots).toBe(3);
    expect(picturesFor({ pictures: { frequency: 50, theySend: true, narrator: false, shots: 1 } }).shots).toBeUndefined();
  });
});
