// The scene brief (2026-12-11): what a separate picture prompt model gets in
// place of the whole chat. Only what this one picture needs: who is in it
// and how they look, where and when, what they're wearing, and the last few
// lines of the chat with the reply the picture goes with. Names are still
// in it here; the prompt writer gets it with names swapped for labels
// (hideNames.ts), the same as the scene the chat model writes.

import type { ChatMessage } from "../types";
import type { SceneState } from "../../../types";

// How many chat lines before the reply go in, and how long each may be.
export const BRIEF_RECENT_LINES = 4;
export const BRIEF_LINE_CHARS = 400;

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
  selfie: boolean;
}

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

export const buildSceneBrief = (input: SceneBriefInput): string => {
  const { name, look, sceneState, recent, userMessage, reply, selfie } = input;
  const imageContext = input.imageContext || imageContextOf(reply);
  const lines = recent
    .map((m) => ({ who: m.role === "user" ? "The user" : name, text: clip(cleanLine(m.text)) }))
    .filter((l) => l.text)
    .slice(-BRIEF_RECENT_LINES);
  const said = userMessage ? clip(cleanLine(userMessage)) : "";
  if (said && !lines.some((l) => l.who === "The user" && l.text === said)) lines.push({ who: "The user", text: said });
  const replyText = clip(cleanLine(reply), BRIEF_LINE_CHARS * 2);

  const where = [
    sceneState?.location?.trim() && `Where: ${sceneState.location.trim()}`,
    sceneState?.time?.trim() && `When: ${sceneState.time.trim()}`,
    sceneState?.outfit?.trim() && `${name} is wearing: ${sceneState.outfit.trim()}`,
  ].filter(Boolean);

  return [
    `Who is in the picture: ${name}, and no one else.${look?.trim() ? `\nHow ${name} looks: ${clip(look, 800)}` : ""}`,
    where.length ? where.join("\n") : "",
    lines.length ? `The last lines of the chat:\n${lines.map((l) => `${l.who}: ${l.text}`).join("\n")}` : "",
    replyText ? `${name}'s reply, which the picture goes with:\n${replyText}` : "",
    imageContext ? `What the picture shows: ${imageContext}` : "",
    selfie
      ? `It's a selfie ${name} takes at arm's length.`
      : `It's seen through the user's own eyes: ${name} as the user sees them right now, not a selfie, and the user isn't in it.`,
    "Show this one moment as it is now. Anything the chat hasn't settled (the place, the light, the pose) can be chosen to fit the mood.",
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
    `(INTERNAL DIRECTIVE) ${what[0].toUpperCase()}${what.slice(1)} goes with this reply; it is made separately, so don't describe how to make it.`,
    ownIdea
      ? "Sending it is your own idea: mention it naturally, and never imply the user asked for it."
      : "Only say you're sending what they asked for if their message literally asked for it; otherwise just reply to what they said.",
    `At the very end of your reply, add [Image Context: <a short description of what the ${video ? "video" : "picture"} shows: you, how you look, what you're doing, where>] so you remember what you sent.`,
  ].join(" ");
};
