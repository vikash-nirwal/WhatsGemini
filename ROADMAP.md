# Kindred roadmap

What's left to build. What's built is mapped in [PROGRESS.md](PROGRESS.md); the details are in the git history. Item numbers never change; new ideas take the next free number (next: #296).

Sizes: **S** = an hour or two, **M** = about a day, **L** = several days.

## Phases (the user's plan, 2026-12-17)

From a review of what to add. Phases 1 and 2 now; the rest one phase at a time after. Check what already exists before starting an item: much of the app is built (see PROGRESS.md).

**Phase 1: make what's built work well (now)**
- **#132** below (the tuning pass). #276 and #277 are built (see PROGRESS.md); this is what's left, and it needs real replies from the user.

**Phase 2: characters feel more alive (now)**
Already built, so not items: catch-up and Simulate a day for time away (#191, #193), routines on the character's home clock (#247), typing and waits, moods that carry over (#106), jealousy and gifts in 1:1 chats.
- **#279 Group chats catch up: what's left (M).** Plans, "On this day" and gifts work in groups (2026-12-17). Left: secrets, lies and jealousy, which belong to one character, so a group needs rules for who knows what (a secret told to one member, a lie the others may catch).

**Phase 3: memory and continuity**
- **#280 What they know about you (S).** One page per character: memory, diary, relationship and open threads, editable.
- **#281 Memory that doesn't contradict itself (S).** New facts checked against old ones; a clash is shown with a choice of which is right.
- **#282 Promises with dates (S).** Plans and promises get a due date and come up when it arrives.

**Phase 4: pictures and voice**
- **#283 The same face every time (M).** A locked reference look per character used by every picture provider; with #259.
- **#284 Better voices (M).** Optional paid voices (ElevenLabs, OpenAI) and a turn-taking voice-call mode.
- **#285 Reacting to your photos (S).** The character answers what a photo you send shows.

**Phase 5: stories and 18+**
- #257–#260 below, then **#286 A start screen for stories (S)**: genre, tone, length and limits, then a generated opening and cast.

**Phase 6: cost, speed and control**
- **#287 Cost per chat and per day (S)**, with a daily cap that warns or moves to the cheap model.
- **#288 One screen for models per job (S)**: reply, picture prompt, memory, summaries.
- **#289 Context bar (S)**: how full the prompt is and what fills it.

**Phase 7: safety and privacy**
- **#290 Encryption at rest (M)** with the PIN.
- **#291 Scheduled Drive backups and reminders (S).**
- #273 below (pictures out of character records).

**Phase 8: everyday polish**
- #275 below, **#292 a conflict view for sync (S)**, **#293 a first-run tour with sample characters (S)**, **#294 search across all chats (S)**, **#295 housekeeping (S)**: the failing statusUpdates test, the SettingsPage lint warning, the e2e lint rule.

## Next: 18+ stories, more

Built on #253–#256 (18+ stories, intensity, intimate beats, limits and tone down; see PROGRESS.md). The user asked for these on 2026-11-08.

- **#257 Stay in this moment (S).** A toggle in the story's menu and progress panel: the narrator holds the current scene and doesn't move toward the next beat (the reminder and `storyChoicesRule` say so), and the beat check is skipped; "Move on" turns it off.
- **#258 Paths Ahead with a tempo (S).** In an NSFW story with intensity above fade, the choices cover leaning in, slowing down or pulling back, and the plot (`storyChoicesRule`), so there's always a way to steer an intimate scene, not only forward.
- **#259 Pictures for 18+ stories (M).** A story confirmed adult (#253) counts for "Off for 18+" in `imageSafetyFor`, so its scene pictures work as a chat's do; a short look per story person (`StoryCastMember.look`, editable in `StoryCastEditor`) goes into scene prompts so people look the same from picture to picture. No names to image models, as everywhere (`hideNames`).
- **#260 Privacy for 18+ stories (S).** NSFW stories follow "show NSFW characters" and blur on the Stories page (`StoryPlayGalleryPage`), discreet mode hides their titles and premises, and "Export as a book" can use a plain title.

## After that: tools for characters, the rest

#266–#271 are built (2026-11-10, see PROGRESS.md). What they left out:

- **#272 Tools: what's left (M).** A switch per character ("What they can do" in the editor) on top of the ones in Settings › Tools; reminders listed and cancellable from the chat menu (`Chat.reminders` is only visible as the chip on the message that set one); a preview card for a link you send; `search` for providers without their own lookup (needs a search service that allows calls from a browser: which one is the user's call); reading a link through the host's bridge when embedded (#264, a new message type); tool calls in the prompt inspector (`requestLog.ts`); facts switched off in worlds with their own story time; a check that no names go into search queries.

## Pictures kept apart, the rest

- **#273 Stored pictures: what's left (M).** Chats keep pictures and videos in the `media` table since 2026-11-18 (`features/media/mediaRefs.ts`). Still inside their records: characters' pictures (avatars, appearance photos, mood portraits, albums, stickers; 105 MB in the user's library, all held in memory), adventures' scene pictures, statuses and channel posts. Nothing removes a stored picture when its message or chat is deleted (a picture may be shared by a forwarded copy, so it needs a sweep over every record, not a delete per message). A generated picture the save folder couldn't take is only logged; it could say so.

## Sync between computers, the rest

- **#275 Sync: what's left (M).** #274 syncs the library, personas and world prefs; each computer keeps its own API keys and the rest of Settings (model, temperature, image setup), which could sync as one more watched record (applying them needs `applyImportedSettings` out of SettingsPage). A chat changed on both computers between syncs keeps the losing version as a copy ("(other version)"); merging the two by message id would avoid the copy. Other records just keep the newer one. Nothing removes a stored picture's file from the sync folder when it's no longer used (as #273 for the database). Firefox and Safari can't open a folder from a website, so sync is Chrome and Edge only.

## Open

- **#132 Real-model tuning pass (S, blocked on the user).** The user uses the app with their own key, with "Keep helper replies" on (Settings › Spending), and exports them; Claude replays them (#214) and fixes the prompts and parsers that slip. See "Untried" below for what to watch.

## Untried

Built and unit/UI-tested with mocks, never with the real thing.

- **Chat tags:** `[Send picture:]` (does the character send pictures at sensible moments, and not too often?), `[Re:]`, `[Fwd:]`, `[Contact:]`, `[Poll:]`, `[Group name:]`, `[Sticker:]`, `[Secret revealed: n]`, story tags (`[Upset:]`, `[Made up]`, `[Lie:]`, `[Lie caught: n]`, `[Rumor raised]`). Chat replies aren't in the reply log yet, so these need reading by hand.
- **Helper prompts:** first texts, dreams, rumors, statuses and the feed, channels, profile changes, letters, day logs, preoccupations, recaps, character drafts (also from a photo), changing a character with AI; all the world prompts (talk with TIE / SHARED / NEW / GOAL / PERSON lines, events, life events, newcomers, reputation, introductions, secrets, storylines, factions, plans, world turns, the catch-up story, aftermath, goal AGAINST lines). The weights behind #211 and the prompt budget's priorities are first guesses.
- **Services:** image providers with real keys (Wan from Singapore, fal.ai uploads and safety flags, OpenAI `input_fidelity`/`image[]`, ComfyUI node names, ComfyUI prompts reworded for the 18+ workflow (do they keep the scene?), SD WebUI), vision APIs, Open-Meteo and Nager.Date, Google Drive backup (needs the user's OAuth client ID), the in-browser model (needs a GPU) and the embedding download.
- **Embedded releases (#265):** the release Action has never run on GitHub; it needs the `KINDRED_EMBED_SIGNING_KEY` secret and a push to `main`. The bridge (#264) is tested against a stand-in host page only.
- **Sync between computers (#274):** tested with two browser profiles and a test copying files between their folders, never through Google Drive for desktop on a real Windows and Mac pair (how fast Drive brings files over, its "(1)" copies, files still downloading in streaming mode).
- **Devices:** notifications in the installed app, Android Chrome and an iPhone Home Screen app; Android background sync; voice on real phones and Windows; ambient sound on iPhone; `h-dvh` on a real iPhone.

## Ideas not built

Leftovers worth picking up alongside related work.

- **Chat:** gifts, plans, secrets, "On this day", lies, jealousy, episodes, role reversal and compare two models in group chats (1:1 only today; fights and inside jokes are #250); a hold-to-record animation in texting mode and the terminal theme.
- **Background life:** everything runs only while the app is open (the service worker can't call the AI).
- **Code:** an InstantID preset for SD WebUI; paid TTS (after voice is back on the table).
