# demo-video

A Claude Code skill that produces **narrated demo and tutorial videos of a web app**: it works out what to show (from commits, a changelog, roles or features), writes a storyboard and waits for your approval, seeds test data, records the app with Playwright (system Chrome, cinematic camera, captions, highlights), narrates every sentence, checks that the audio really says the script, fixes audio/picture drift, optionally wraps the result with a Remotion intro/outro, and delivers an H.264 mp4 with a contact-sheet check.

Version 0.1. Author: Jonathan Albertus Widjaja. MIT licensed.

> **Platform status.** macOS (Apple silicon) is the only platform this was developed and verified on. Linux and Windows are **untested**; see [Platform support](#platform-support).

## What you get

- A **storyboard-first workflow** with hard rules (approval before recording, no production data, no claims the video does not demonstrate).
- A **recording harness** (`scripts/lib.mjs`): login by API, form or none, popup dismissal, caption bar, visible cursor, cinematic zoom with highlight rings and chapter cards, waits cut out of the final video, phone segments, title cards in your brand colours.
- **Per-sentence narration**, cached by text hash, with pluggable engines: macOS `say`, ElevenLabs (through a connector or pre-generated files, with rate-limit handling), and local OmniVoice with a reference voice you own.
- A **Whisper audio gate**: transcribes narration and the final video and compares them with the script, because an agent cannot listen but can read.
- **Audio/picture sync**: Playwright recordings run about 10 percent slower than the wall clock; a clock marker in every frame lets `retime.py` resample the video to real time.
- Optional **Remotion** intro/outro wrapper with brand props.
- A tiny **demo app** (`demo-app/`) so you can try everything without your own app.

## Requirements

| Need | For | Install (macOS) |
|---|---|---|
| Node.js 18+ | everything | `brew install node` |
| Google Chrome | recording (Playwright `channel: 'chrome'`) | `brew install --cask google-chrome` |
| ffmpeg + ffprobe with libx264 and aac | recording, rendering | `brew install ffmpeg` |
| Python 3 with numpy | audio/picture retiming | `python3 -m venv ~/.demo-video/venv && ~/.demo-video/venv/bin/pip install numpy` |
| faster-whisper (optional) | audio gate | `~/.demo-video/venv/bin/pip install faster-whisper` |
| macOS `say` (built in) or a TTS service | narration | built in on macOS |
| OmniVoice / VoiceStudio (optional) | local voice cloning | see `skills/demo-video/references/narration.md` |
| Remotion (optional) | intro/outro | installed by `wrap.sh` on first use; see licence note below |

`node skills/demo-video/scripts/doctor.mjs` checks all of this and prints the install command for whatever is missing.

## Install

As a Claude Code plugin:

```
/plugin marketplace add nathanwidjaja10/demo-video-skill
/plugin install demo-video@demo-video-skill
```

Or by hand:

```bash
git clone https://github.com/nathanwidjaja10/demo-video-skill
ln -s "$PWD/demo-video-skill/skills/demo-video" ~/.claude/skills/demo-video
cd demo-video-skill/skills/demo-video/scripts && npm i
node doctor.mjs
node link-ffmpeg.mjs
```

Then ask Claude for what you want ("make a demo video of the changes since commit abc123", "record a tutorial for the admin role"). The skill takes it from there and stops at the storyboard for your approval.

## 5-minute quickstart (no API keys, no network)

```bash
git clone https://github.com/nathanwidjaja10/demo-video-skill && cd demo-video-skill
(cd skills/demo-video/scripts && npm i && node doctor.mjs && node link-ffmpeg.mjs)

python3 -m http.server 8071 --directory demo-app &          # the demo "Taskboard" app
export DEMO_CONFIG=$PWD/demo-app/demo.config.json            # base URL, popup dismissal, brand
node skills/demo-video/examples/01-quick-tour.mjs            # records and renders demo-out/quick-tour.mp4 (about a minute)
skills/demo-video/scripts/check-video.sh demo-out/quick-tour.mp4   # duration, codecs, loudness, contact sheet
```

You hear macOS `say` reading four sentences while the cursor creates a task in the demo app. `02-cinematic-tour.mjs` adds the zoom camera, labels and a cut wait; `03-desktop-and-phone.mjs` joins a desktop and a phone-sized segment.

## Configuration

Copy `skills/demo-video/templates/demo.config.example.json` to `demo.config.json` in your project (or set `DEMO_CONFIG`).

```jsonc
{
  "baseUrl": "http://localhost:8080",
  "login": { "type": "api", "endpoint": "/api/auth/login", "body": { "email": "$DEMO_USER", "password": "$DEMO_PASS" } },
  "dismissOnSight": [{ "when": "text=Welcome", "click": "button:has-text('Skip')" }],
  "hideSelectors": ["nextjs-portal"],
  "preseedStorage": { "local": { "onboarding_done": "true" } },
  "brand": { "name": "Acme", "accent": "#f59e0b", "background": ["#4f46e5", "#2b2f9e", "#0e1424"] },
  "narration": { "engine": "say", "voice": "Samantha" }
}
```

Credentials are never stored in the file: export `DEMO_USER` and `DEMO_PASS`. Every key is explained in `skills/demo-video/references/recording.md`.

## Narration engines

| Engine (`NARRATOR=`) | Runs | Cost | Setup | Status |
|---|---|---|---|---|
| `say` (default) | macOS built-in | free | none | Verified on macOS |
| `elevenlabs` | ElevenLabs service; audio generated beforehand through a connector or API, saved with `scripts/tts.mjs` | credits | an ElevenLabs account | Cache, chunking and splitting tools included; the service side was not exercised in the verification run |
| `omnivoice` | local model through the VoiceStudio toolkit | free, slow | several GB, Python venv, a reference voice **you may clone** | Adapted from a working pipeline; not run in the verification run |

## Platform support

| Platform | Status |
|---|---|
| macOS (Apple silicon) | Developed and verified end to end: doctor, recording, retiming, `say` narration, mp4 render, contact sheet |
| macOS (Intel) | Expected to work, untested |
| Linux | Untested. No `say` (use pre-generated audio); Chrome must be the real Google Chrome at `/opt/google/chrome/chrome` |
| Windows | Untested. `ffmpeg-hq.sh` is a bash script (use WSL); `link-ffmpeg.mjs` refuses to run natively |

Reports and patches for Linux and Windows are welcome.

## Resource tips

- Record final takes **alone**: a voice model, a Remotion render or other browsers running at the same time make captions late and cuts land on the wrong frames.
- A 3-minute 1080p take needs a few GB of disk while rendering; delete `.webm` and `.wall.mp4` intermediates afterwards.
- Local voice generation is slow on a laptop (tens of seconds per sentence). Start it as soon as the narration is approved. Run one generator at a time.
- Remotion renders at about 10 frames per second at 1080p; run them in the background.
- A single agent tool call is often cut off at about two minutes: run long recordings in the background and poll.

## Licence notes

- This repository: MIT (`LICENSE`). It bundles no third-party code, models or voices; see `NOTICE.md`.
- **Remotion is not MIT.** It is free for individuals and small teams and needs a company licence beyond that (https://www.remotion.pro/license). The skill asks before using it, and the default is no wrapper.
- **Voice cloning needs consent.** Only clone your own voice or one whose owner agreed. Do not clone voice-library voices or public figures.
- ElevenLabs, Chrome, ffmpeg and the model weights have their own terms.

## Repository layout

```
skills/demo-video/SKILL.md        overview, hard rules, workflow (kept short)
skills/demo-video/references/     recording, narration, audio gate, storyboard, remotion, pitfalls
skills/demo-video/scripts/        lib.mjs, doctor, narration adapters, retime, Whisper gate, Remotion project
skills/demo-video/templates/      storyboard and config templates
skills/demo-video/examples/       three runnable recording scripts
demo-app/                         a small static app to practise on
.claude-plugin/                   plugin and marketplace manifests
```

Indonesian version: [README.id.md](README.id.md).
