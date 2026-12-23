// The scene brief (2026-12-11): what a separate picture prompt model gets in
// place of the whole chat. Only what this one picture needs: who is in it
// and how they look, where and when, what they're wearing, and the last few
// lines of the chat with the reply the picture goes with. Names are still
// in it here; the prompt writer gets it with names swapped for labels
// (hideNames.ts), the same as the scene the chat model writes.

import type { ChatMessage } from "../types";
import { askedFramingLine, FOLLOW_ASKED_FRAMING, framingFromWords } from "./pictureFraming";
import type { PictureKind, SceneState } from "../../../types";

// How many chat lines before the reply go in, and how long each may be.
// Eight since 2026-12-22 (four before): what someone changed into or where
// they went a few messages back was cut off, so the picture fell back on
// the card's usual look.
export const BRIEF_RECENT_LINES = 8;
export const BRIEF_LINE_CHARS = 400;
// In an 18+ chat a reply's explicit part was often past the cut, so the
// prompt writer drew the tamer start of it (2026-12-16); lines run longer.
export const ADULT_BRIEF_LINE_CHARS = 700;

export interface SceneBriefInput {
  name: string;
  // The character card's description of their looks and its visual tags.
  look?: string;
  sceneState?: Pick<SceneState, "location" | "time" | "outfit">;
  // The chat before the reply, oldest first; only the last few are used.
  recent: ChatMessage[];
  // The user's message this turn (empty for a character's own follow-up).
  userMessage?: string;
  // The reply that goes with the picture, and what it says the picture shows.
  reply: string;
  imageContext?: string;
  // The picture's kind (2026-12-16); a bare selfie flag means a selfie or
  // the user's view, as before.
  selfie?: boolean;
  kind?: PictureKind;
  // How the character feels in the reply ([Emotion: ...]), so the picture
  // shows the mood of the moment rather than a stock pose.
  emotion?: string;
  // Every character is a confirmed adult (allAdults): the picture may be as
  // explicit as the scene, and the brief says so.
  adult?: boolean;
  // A series of this many shots (2026-12-17): the brief asks how the moment
  // unfolds across them.
  shots?: number;
  // The move those shots show as frames (#297).
  motion?: string;
}

// What wins when the brief's parts disagree: the chat, for this moment.
export const CHAT_DECIDES = (name: string): string =>
  `The chat and the reply decide this picture: what ${name} wears now, where they are, what they're doing, their pose and expression, and how the picture is taken. Where they say something different from the usual look or the last noted scene, follow the chat. Keep ${name}'s face, hair, eyes and body as described.`;

const IMAGE_CONTEXT = /\[Image Context:\s*([^\]]+)\]/i;

const clip = (text: string, max = BRIEF_LINE_CHARS): string => {
  const flat = text.replace(/\s+/g, " ").trim();
  return flat.length > max ? `${flat.slice(0, max - 1).trimEnd()}…` : flat;
};

// Picture notes and attached data don't help the prompt writer.
const cleanLine = (text: string): string =>
  text
    .replace(/\[Image Context:[^\]]*\]/gi, "")
    .replace(/\[Warning:[^\]]*\]/gi, "")
    .replace(/data:[^\s)"]+/g, "")
    .trim();

export const imageContextOf = (reply: string): string | undefined => reply.match(IMAGE_CONTEXT)?.[1].trim() || undefined;

// Who is behind the picture, and so how it's framed.
const BRIEF_FRAMING: Record<PictureKind, (name: string) => string> = {
  selfie: (name) => `It's a selfie ${name} takes at arm's length and sends.`,
  photo: (name) => `It's a photo of ${name} that ${name} sends, not a selfie: a mirror shot, one a friend took or on a timer, whichever fits.`,
  pov: (name) => `It's seen through the user's own eyes: ${name} as the user sees them right now, not a selfie, and the user isn't in it.`,
  narrator: (name) =>
    `Nobody is taking a photo, and ${name} doesn't know about this picture: it's the narrator showing the moment, like a film still. If the chat has the user there with ${name} in person, show it through the user's own eyes (the user not shown); if they're apart, show ${name} where they are, unposed and not looking at the camera.`,
};

export const buildSceneBrief = (input: SceneBriefInput): string => {
  const { name, look, sceneState, recent, userMessage, reply, emotion, adult, shots = 1, motion } = input;
  const max = adult ? ADULT_BRIEF_LINE_CHARS : BRIEF_LINE_CHARS;
  const kind: PictureKind = input.kind ?? (input.selfie ? "selfie" : "pov");
  const imageContext = input.imageContext || imageContextOf(reply);
  const lines = recent
    .map((m) => ({ who: m.role === "user" ? "The user" : name, text: clip(cleanLine(m.text), max) }))
    .filter((l) => l.text)
    .slice(-BRIEF_RECENT_LINES);
  const said = userMessage ? clip(cleanLine(userMessage), max) : "";
  if (said && !lines.some((l) => l.who === "The user" && l.text === said)) lines.push({ who: "The user", text: said });
  const replyText = clip(cleanLine(reply), max * 2);

  const where = [
    sceneState?.location?.trim() && `Where: ${sceneState.location.trim()}`,
    sceneState?.time?.trim() && `When: ${sceneState.time.trim()}`,
    sceneState?.outfit?.trim() && `${name} is wearing: ${sceneState.outfit.trim()}${adult ? " (unless the reply shows them in less, or nothing)" : ""}`,
  ].filter(Boolean);
  // The card's look and the tracked scene are background (2026-12-22, the
  // user's report: pictures that didn't follow the conversation): stated as
  // facts, they beat what the chat had just said about clothes or place.

  return [
    `Who is in the picture: ${name}, and no one else.${look?.trim() ? `\nHow ${name} usually looks: ${clip(look, 800)}` : ""}`,
    where.length ? `Last noted in the scene (the chat may have moved on since):\n${where.join("\n")}` : "",
    lines.length ? `The last lines of the chat:\n${lines.map((l) => `${l.who}: ${l.text}`).join("\n")}` : "",
    replyText ? `${name}'s reply, which the picture goes with:\n${replyText}` : "",
    imageContext ? `What the picture shows: ${imageContext}` : "",
    emotion?.trim() ? `How ${name} feels right now: ${emotion.trim()}. Let the face, pose and light show it.` : "",
    BRIEF_FRAMING[kind](name),
    FOLLOW_ASKED_FRAMING,
    askedFramingLine(framingFromWords(`${userMessage || ""} ${imageContext || ""}`)),
    CHAT_DECIDES(name),
    "Show this one moment as it is now: how they look and what they want to get across. Anything the chat hasn't settled (the place, the light, the pose) can be chosen to fit the mood.",
    shots > 1 ? (motion ? `The picture is a motion sequence of ${shots} frames, a split second apart, of one move: ${motion.trim()}. Say where the move starts and how the body goes through it to the end; the camera, place and light stay as they are.` : `There are ${shots} different pictures of this scene, not one picture ${shots} times. Each shows ${name} doing something of its own that fits the chat and the reply, with its own pose, expression and side of what ${name} feels. What was asked for holds in all of them unless different things were asked for.`) : "",
    adult ? "This is an adult chat between consenting adults. If the moment is nude or sexual, the picture shows it as plainly as the reply does: what is bare, what they're doing and how, not a softer or covered-up version, taken the way the chat asks for (a mirror selfie, from behind, the pose it describes). If it isn't, keep it that way." : "",
  ]
    .filter(Boolean)
    .join("\n\n");
};

// What the chat model is told when a picture goes with its reply and another
// model writes the picture's prompt: the reply as usual, a mention of the
// picture only when it fits, and the [Image Context] note for later turns.
export const pictureReplyNote = (ownIdea: boolean, selfie: boolean, video = false): string => {
  const what = video ? "a short video" : selfie ? "a selfie" : "a picture of you as the user sees you right now";
  return [
    `${what[0].toUpperCase()}${what.slice(1)} goes with this reply; it is made separately, so don't describe how to make it.`,
    ownIdea
      ? "Sending it is your own idea: mention it naturally, and never imply the user asked for it."
      : "Only say you're sending what they asked for if their message literally asked for it; otherwise just reply to what they said.",
    `At the very end of your reply, add [Image Context: <a short description of what the ${video ? "video" : "picture"} shows: you, how you look, what you're doing, where>] so you remember what you sent.`,
  ].join(" ");
};
