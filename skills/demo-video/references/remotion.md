# Remotion intro/outro (optional)

Remotion only **wraps a finished mp4**: an animated intro card, the recording with its own narration untouched, a thin chapter progress bar, and an outro card, with 0.5 s fades at the joins.
Playwright still records the app and the cinematic camera still lives in the page (Remotion cannot drive your app). Skip Remotion when a title card from `titleCard()` is enough.

## Licence: ask before using it

Remotion is source-available, not MIT. At the time of writing it is **free for individuals and small teams** (the free tier covers companies of up to three people) and requires a paid **company license** beyond that.
Read the current terms at https://www.remotion.pro/license (and `node_modules/remotion/LICENSE.md` after install) and make sure the user's use is covered. Ask the user once before wrapping:
"Wrap the video with a Remotion intro/outro? It needs a company license if your team is larger than the free tier." Default: do not wrap. This repository bundles no Remotion code from Remotion Ltd: `scripts/remotion/` is a small project that depends on the npm packages; see `NOTICE.md`.

## Use

```bash
cd <skill>/scripts/remotion && npm i            # once; wrap.sh also does it on first use (a few hundred MB)
cp props.example.json my-props.json              # edit kicker, title, subtitle, chapters, outro points, footer, brand
./wrap.sh demo-out/video.mp4 my-props.json demo-out/video-wrapped.mp4 --frames=0-89     # 3 s test render first
./wrap.sh demo-out/video.mp4 my-props.json demo-out/video-wrapped.mp4                    # full render, in the background
```

- `src` and `durationSec` are filled in by `wrap.sh`. `brand` falls back to `brand` in `demo.config.json` (`name`, `accent`, `background`: three colours); `brand.logoFile` (PNG/SVG) is copied in and shown on the cards, otherwise a monogram of the brand name is drawn.
- `chapters[].at` (seconds) draws progress ticks. Take them from `<segment>.timeline.json` (`renderSegment` writes the start of every sentence after cuts): use the `start` of a chapter's first sentence, minus about 2.0 s for chapters opened with `chapterNow` (the card is shown before the narration), or about 1.4 s for `chapter` + `goto`. The first chapter is `0.2`.
- `introSec` / `outroSec` default to 4 and 5 seconds; use 3 and 4 for videos around two minutes. **Total length = recording + intro + outro - 1 s** (two 0.5 s fades): compute it from the mp4 before rendering.
- Renders with the system Chrome (`DEMO_CHROME` overrides), so no browser download. For one still frame: `npx remotion still DemoWrap out/x.png --frame=90 --props=out/props.json --browser-executable="<chrome>"`; for a few frames: `npx remotion render DemoWrap out/f --frames=110,400 --image-format=jpeg ...`. Check intro, a join and the outro before a full render.
- Output is H.264 + AAC at the recording's resolution (1920x1080). Re-encode for size if needed: `ffmpeg -i wrapped.mp4 -c:v libx264 -preset slow -crf 23 -pix_fmt yuv420p -movflags +faststart -c:a aac -b:a 128k final.mp4`.
- Do not duplicate title cards: a video that is going to be wrapped should not also open with `titleCard()`.

## Performance and resources

- About 10 frames per second at 1080p on a laptop: a 4-minute video takes about 12 minutes. Always run full renders in the background.
- **One render at a time, and never while recording a final take.** A busy CPU makes frames hit Remotion's `delayRender` timeout (about 28 s) and the render fails. Do not pause (`kill -STOP`) a Remotion render for the same reason.
- `wrap.sh` copies the input to `public/video.mp4` inside the Remotion folder, so two parallel runs overwrite each other. For parallel work use one copy of the folder per video (copy `src`, `*.json`, `remotion.config.ts`, `wrap.sh`; symlink `node_modules`), and still limit CPU.
- Remotion Studio uses port 3000 by default, which often collides with a dev server: `npx remotion studio --port 3100 --no-open`.
- For changes to the look, use Remotion's own docs and skills (`remotion-best-practices`, transitions, embedding videos) if they are installed.
