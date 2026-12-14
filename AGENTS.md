# Instructions for AI agents

This repository is a Claude Code skill (`demo-video`) for producing narrated demo videos of web apps. Read `skills/demo-video/SKILL.md` first: it holds the hard rules (storyboard approval before recording, no production data, no code changes to the app under demo, verify audio with the Whisper gate, voice-cloning consent).

## "Install this repo"

1. Clone it: `git clone https://github.com/nathanwidjaja10/demo-video-skill`.
2. Install the scripts' only dependency: `cd demo-video-skill/skills/demo-video/scripts && npm i` (playwright-core, no browser download).
3. Run the doctor and follow what it prints: `node doctor.mjs` (add `--json` for machine-readable output). Install missing required items (Chrome, ffmpeg with libx264, python3 with numpy) only with the user's agreement; optional items (faster-whisper, OmniVoice, Remotion) only if the user wants those features.
4. Link the Playwright ffmpeg path once: `node link-ffmpeg.mjs` (it never overwrites a real file; it lives in `~/.demo-video/browsers`, not in the shared Playwright cache).
5. Make the skill visible to Claude Code, either
   - as a plugin: `/plugin marketplace add nathanwidjaja10/demo-video-skill` then `/plugin install demo-video@demo-video-skill`, or
   - by linking the folder: `ln -s "$PWD/skills/demo-video" ~/.claude/skills/demo-video`.

## Using it

- Work in the user's project folder, not inside this repository. `demo.config.json` and `demo-out/` are read from and written to the current directory.
- Copy `skills/demo-video/templates/demo.config.example.json` to `demo.config.json` and fill it in. Credentials are passed through `DEMO_USER` / `DEMO_PASS`; never write them to a file.
- To try the tools without the user's app: `python3 -m http.server 8071 --directory demo-app &`, `export DEMO_CONFIG=$PWD/demo-app/demo.config.json`, then `node skills/demo-video/examples/01-quick-tour.mjs`.
- Open `references/` files on demand (recording, narration, audio-gate, storyboard, remotion, pitfalls) instead of reading them all.
- macOS is the only verified platform. On Linux or Windows say so and expect to adapt.

## Do not

- Do not run recordings or generators in parallel; one heavy process at a time.
- Do not commit or push unless the user asks. Keep `demo-out/`, `node_modules/` and `demo.config.json` out of git (`.gitignore` already does).
- Do not add third-party code, models, voices or credentials to the repository (`NOTICE.md` lists what is only referenced).
