# Storyboard: <video title>

Status: DRAFT, waiting for approval. Nothing is recorded until this is approved.

- **Audience:** <who watches, what they already know>
- **Goal:** <what they can do after watching>
- **Source:** <commits / changelog entries / ticket links this video covers>
- **App and build:** <base URL, version or commit the recording runs against>
- **Account used:** <role or test user; credentials come from env, never written here>
- **Narration:** <engine, voice, language>, about <N> words, target length <mm:ss> (narration is at most about 55 % of the final length)
- **Resolution:** 1920x1080

## Scenes

| ID | Screen and action | Narration (exact words; also the caption) | Est. s |
|---|---|---|---|
| 1.1 | <what is on screen, what the cursor does> | <one sentence> | 5 |
| 1.2 | | | |
| 2.1 | | | |

Rules for the narration column: one idea per sentence, plain words, no unexplained codes or abbreviations, and only what
is visible in the same scene. The ids are stable: audio is generated and cached per sentence, so a reworded sentence costs
one new take, not a whole new video.

## Test data

<what must exist before recording, how it is seeded, how it is reset between takes. Say which data is created by the
recording itself (one-way actions need fresh data per take).>

## Not shown on purpose

<things the video must not claim or show: features that cannot be demonstrated (camera, email delivery, native print dialogs),
unverified roles, deleted data, anything private>

## Risks and open questions

<slow pages, time-dependent screens, popups, features changed since the commit, decisions needed from the owner>

## Estimate

Narration <s> + actions and transitions <s> (about the same again) + intro/outro <s> = about <mm:ss>.
