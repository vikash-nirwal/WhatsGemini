# Kindred roadmap

What's left to build. What's built is mapped in [PROGRESS.md](PROGRESS.md); the details are in the git history. Item numbers never change; new ideas take the next free number (next: #299).

Sizes: **S** = an hour or two, **M** = about a day, **L** = several days.

## Phases (the user's plan, 2026-12-17)

From a review of what to add. Phases 1 and 2 now; the rest one phase at a time after. Check what already exists before starting an item: much of the app is built (see PROGRESS.md).

**Phase 1: make what's built work well (now)**
- **#132** below (the tuning pass). #276 and #277 are built (see PROGRESS.md); this is what's left, and it needs real replies from the user.

**Phase 2: characters feel more alive (now)**
Already built, so not items: catch-up and Simulate a day for time away (#191, #193), routines on the character's home clock (#247), typing and waits, moods that carry over (#106), jealousy and gifts in 1:1 chats.
- #279 is built (2026-12-19; see PROGRESS.md): group chats have plans, "On this day", gifts, secrets, lies and jealousy.

**Phase 3: memory and continuity** is built (2026-12-17; see PROGRESS.md). Left for later, if wanted: a check of new facts against old ones before they're saved, rather than after.

**Phase 4: pictures and voice** is built (2026-12-17; see PROGRESS.md). Found already built: the locked look and reference photos for every picture provider but GLM, whose API takes none (#283); the character answering what your photo shows (#285, built as #48); turn-taking calls (#56). Left, if wanted: paid voices counted in the spending limit.

**Phase 5: stories and 18+** is built (2026-12-17; see PROGRESS.md).

**Phase 6: cost, speed and control** is built (2026-12-17; see PROGRESS.md).

**Phase 7: safety and privacy** is built (2026-12-17; see PROGRESS.md). #290 (encryption at rest) was dropped by the user.

**Phase 8: everyday polish** is built (2026-12-17; see PROGRESS.md).

## Pictures and time from the + menu

- #296–#298 are built (2026-12-22; see PROGRESS.md). Left: tune `MOTION_DENOISE` (0.55) on the user's ComfyUI, and whether a redraw from "Regenerate" keeps a motion's steadier drawing (the picture redraw does).

## Next: 18+ stories, more

Built on #253–#256 (18+ stories, intensity, intimate beats, limits and tone down; see PROGRESS.md). The user asked for these on 2026-11-08.


## After that: tools for characters, the rest

#266–#271 are built (2026-11-10, see PROGRESS.md). What they left out:

- **#272 Tools: what's left (S), parked.** Built: a switch per character, the reminders list, facts off in worlds with their own calendar (2026-12-19). The user doesn't want web lookups or link reading (2026-12-19), so the rest waits on them: a preview card for a link you send; `search` for providers without their own lookup; reading a link through the host's bridge when embedded (#264); tool calls in the prompt inspector; a check that no names go into search queries.

## Pictures kept apart, the rest

- #273 is built (2026-12-19): chats, characters, adventures, your statuses and channel posts keep pictures in the `media` table; deleting a chat, character, adventure or message clears pictures nothing else uses; a failed save to the folder says so.

## Sync between computers, the rest

- #275 is built (2026-12-29; see PROGRESS.md). Not possible: Firefox and Safari can't open a folder from a website, so sync is Chrome and Edge only. Left, if wanted: an adventure changed on both computers keeps only the newer version; a message deleted on one computer comes back when both changed the chat.

## Open

- **#132 Real-model tuning pass (S, blocked on the user).** The user uses the app with their own key, with "Keep helper replies" on (Settings › Spending), and exports them; Claude replays them (#214) and fixes the prompts and parsers that slip. See "Untried" below for what to watch.

## Untried

Built and unit/UI-tested with mocks, never with the real thing.

- **Chat tags:** `[Send picture:]` (does the character send pictures at sensible moments, and not too often?), `[Re:]`, `[Fwd:]`, `[Contact:]`, `[Poll:]`, `[Group name:]`, `[Sticker:]`, `[Secret revealed: n]`, story tags (`[Upset:]`, `[Made up]`, `[Lie:]`, `[Lie caught: n]`, `[Rumor raised]`). Chat replies aren't in the reply log yet, so these need reading by hand.
- **Helper prompts:** first texts, dreams, rumors, statuses and the feed, channels, profile changes, letters, day logs, preoccupations, recaps, character drafts (also from a photo), changing a character with AI; all the world prompts (talk with TIE / SHARED / NEW / GOAL / PERSON lines, events, life events, newcomers, reputation, introductions, secrets, storylines, factions, plans, world turns, the catch-up story, aftermath, goal AGAINST lines). The weights behind #211 and the prompt budget's priorities are first guesses.
- **Services:** image providers with real keys (Wan from Singapore, fal.ai uploads and safety flags, OpenAI `input_fidelity`/`image[]`, ComfyUI node names, ComfyUI prompts reworded for the 18+ workflow (do they keep the scene?), SD WebUI), vision APIs, Open-Meteo and Nager.Date, Google Drive backup (needs the user's OAuth client ID), the in-browser model (needs a GPU) and the embedding download.
- **Consistent and livelier characters (2026-12-30):** does an outfit's picture copy the clothes without changing the face (fal.ai, Gemini, OpenAI)? Does the face check redraw too often? Do the 60-message check and "teach" write useful notes? Do habits and follow-through come up naturally, not every reply?
- **Embedded releases (#265):** the release Action has never run on GitHub; it needs the `KINDRED_EMBED_SIGNING_KEY` secret and a push to `main`. The bridge (#264) is tested against a stand-in host page only.
- **Sync between computers (#274):** tested with two browser profiles and a test copying files between their folders, never through Google Drive for desktop on a real Windows and Mac pair (how fast Drive brings files over, its "(1)" copies, files still downloading in streaming mode).
- **Devices:** notifications in the installed app, Android Chrome and an iPhone Home Screen app; Android background sync; voice on real phones and Windows; ambient sound on iPhone; `h-dvh` on a real iPhone.

## Ideas not built

Leftovers worth picking up alongside related work.

- **Chat:** episodes, role reversal and compare two models in group chats (1:1 only today; everything else works in groups since #279); a hold-to-record animation in texting mode and the terminal theme.
- **Background life:** everything runs only while the app is open (the service worker can't call the AI).
- **Code:** an InstantID preset for SD WebUI (paid voices are built, phase 4).
