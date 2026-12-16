import { extractSendPicture, narratorPictureThisTurn, offerPictureThisTurn, picturesFor, PICTURES_OFF, repliesSincePicture } from "./ownPictures";
import type { Message } from "../../types";

const ai = (extra: Partial<Message> = {}): Message => ({ role: "ai", txt: "hi", speakerId: 1, ...extra } as Message);
const you = (extra: Partial<Message> = {}): Message => ({ role: "you", txt: "hey", ...extra } as Message);
const always = () => 0;
const never = () => 0.99;

describe("picturesFor", () => {
  it("reads the card's settings, or turns old auto-selfies into them", () => {
    expect(picturesFor(undefined)).toEqual(PICTURES_OFF);
    expect(picturesFor({ pictures: { often: "often", theySend: false, narrator: true } })).toEqual({ often: "often", theySend: false, narrator: true });
    expect(picturesFor({ autoSelfie: { enabled: true, frequency: 15 } })).toEqual({ often: "sometimes", theySend: true, narrator: false });
    expect(picturesFor({ autoSelfie: { enabled: true, frequency: 60 } }).often).toBe("often");
    expect(picturesFor({ autoSelfie: { enabled: false, frequency: 60 } })).toEqual(PICTURES_OFF);
  });
});

describe("repliesSincePicture", () => {
  it("counts the character's replies after the last picture of any kind", () => {
    expect(repliesSincePicture([ai(), you(), ai()], 1)).toBe(Number.POSITIVE_INFINITY);
    expect(repliesSincePicture([ai({ images: ["x"] }), you(), ai(), you(), ai()], 1)).toBe(2);
    expect(repliesSincePicture([you({ isNarration: true, narratorPicture: true }), ai()], 1)).toBe(1);
    expect(repliesSincePicture([ai({ images: ["x"] }), ai({ speakerId: 2 }), ai()], 1)).toBe(1);
  });
});

describe("offering a picture", () => {
  const sometimes = { often: "sometimes" as const, theySend: true, narrator: true };
  const recent = (n: number) => [ai({ images: ["x"] }), ...Array.from({ length: n }, () => ai())];

  it("waits a few replies after the last picture, then rolls", () => {
    expect(offerPictureThisTurn(sometimes, recent(5), 1, always)).toBe(false);
    expect(offerPictureThisTurn(sometimes, recent(6), 1, always)).toBe(true);
    expect(offerPictureThisTurn(sometimes, recent(6), 1, never)).toBe(false);
    expect(offerPictureThisTurn({ ...sometimes, often: "often" }, recent(3), 1, always)).toBe(true);
  });

  it("is never offered when off or when they don't send pictures", () => {
    expect(offerPictureThisTurn({ ...sometimes, often: "off" }, recent(20), 1, always)).toBe(false);
    expect(offerPictureThisTurn({ ...sometimes, theySend: false }, recent(20), 1, always)).toBe(false);
  });

  it("narrator pictures have their own switch and a longer wait", () => {
    expect(narratorPictureThisTurn(sometimes, recent(7), 1, always)).toBe(false);
    expect(narratorPictureThisTurn(sometimes, recent(8), 1, always)).toBe(true);
    expect(narratorPictureThisTurn({ ...sometimes, narrator: false }, recent(20), 1, always)).toBe(false);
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
