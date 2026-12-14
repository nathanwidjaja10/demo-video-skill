# Recording reference

Everything about turning a storyboard into a recorded, synced mp4. Tools live in `scripts/`; commands assume you run them from your
own project folder (`DEMO_OUT` and `demo.config.json` are resolved from the current directory).

## 1. One-time setup

```bash
cd <skill>/scripts && npm i                   # playwright-core only, no browser download
node doctor.mjs                               # checks everything below and prints install commands
node link-ffmpeg.mjs                          # once per machine
```

- **Browser:** the system Google Chrome via `chromium.launch({ channel: 'chrome' })`. Never run `npx playwright install`.
- **Playwright's video recorder needs its own ffmpeg path to exist.** `link-ffmpeg.mjs` links that path to `ffmpeg-hq.sh`,
  which also swaps Playwright's recording options (single-threaded VP8, 1 Mbit/s) for multi-threaded H.264 near-lossless. At
  1080p the VP8 encoder cannot keep up in real time: a 6-minute take left a 6-minute backlog at `endSegment`, and text looked soft.
  The error that means the link is missing: `Executable doesn't exist at .../ffmpeg-1010/ffmpeg-mac`.
- The link lives in `~/.demo-video/browsers` (`env.mjs` sets `PLAYWRIGHT_BROWSERS_PATH` before Playwright loads), so it never
  replaces a real Playwright ffmpeg that another project uses. Set `PLAYWRIGHT_BROWSERS_PATH` yourself to use another folder.
- The ffmpeg you have must include `libx264` and `aac`. It does not need `drawtext` or `subtitles`: captions, title cards,
  the cursor and highlights are drawn inside the page, not by ffmpeg.
- A single tool call is usually cut off at about two minutes. Run recordings longer than that in the background
  (`node rec.mjs > rec.log 2>&1 &`) and poll the log or the mp4's modification time. `sleep` loops in the foreground may be blocked.

## 2. `demo.config.json`

Copy `templates/demo.config.example.json` next to your recording scripts (or point `DEMO_CONFIG` at it). Nothing app-specific
lives in the scripts. Keys:

| Key | Meaning |
|---|---|
| `baseUrl` | App URL. `DEMO_BASE_URL` overrides. |
| `viewport`, `locale`, `timezone` | Recording size (default 1920x1080), browser locale and time zone. Match the locale of the narration. |
| `login` | `none`, `api` or `form` (below). Strings may contain `$ENV_VAR`. Credentials come from `DEMO_USER` / `DEMO_PASS`, never from the file. |
| `dismissOnSight` | Popups to close whenever they appear: `{ "when": "<selector>", "click": "<selector>" }` or `{ "when": ..., "press": "Escape" }`. |
| `hideSelectors` | CSS selectors hidden in every page (dev overlays, chat widgets). |
| `preseedStorage` | `{ "local": {...}, "session": {...} }` written before the app loads, only for keys not already set. |
| `brand` | `name` (small line on title cards), `accent`, `onAccent`, `background` (three colours, light to dark). Also used by the cinematic stage and Remotion. |
| `narration` | `engine`, `voice`, `rate`, `language`, `speed`, `pronunciations` (see `narration.md`). |
| `cine`, `sync` | Cinematic camera on by default; wall-clock retiming on (default). |

**Login types**

- `api`: POST (or any method) to `endpoint` with `body`; cookies are shared with the page. `onConflict` retries with extra body
  fields when the server answers a given status (for example "this account is open on another device", status 409, retry with
  `force: true`). `storeToken` copies a token from the JSON response into `localStorage` for apps that keep auth there.
- `form`: opens `form.url`, fills `user` / `password` selectors, clicks `submit`, then waits for `waitFor` (a selector) or for the URL to leave the login page.
- `none`: nothing.

`startSegment(name, { user, password })` overrides the env credentials for one segment (record a second role by passing
another user). `user: null` skips login. If the app allows one session per account, never log in to the recording account
from another process while recording: it kicks the recording's session out.

## 3. Harness API (`scripts/lib.mjs`)

`startSegment(name, {user, password, width, height, mobile, cine, storageState})`, `scene(seg, text | [sentences], actions, {cap, gap, minHold})`,
`waitCut(seg, until)`, `endSegment`, `renderSegment(name, {width, height, crf})`, `concatVideos(name, parts)`,
`smoothClick`, `smoothMove`, `typeInto`, `point`, `box`, `focus`, `wide`, `follow`, `ringOn`, `unring`, `chapter`, `chapterNow`,
`reveal`, `stillImage`, `stillFocus`, `clearStill`, `titleCard`, `clearTitle`, `caption`, `urlPill`, `mask`, `toTop`,
`dismissNow`, `dur`, `requireNarration`, `BASE`, `OUT`, `cfg`.

- `scene()` speaks the narration, runs the actions at the same time, then holds until the narration ends. Narration
  per sentence: `scene(seg, [N['2.1'], N['2.2']], ...)` plays one audio file per sentence with a `gap` of 0.35 s, and the caption follows the sentence
  being spoken. The recording is trimmed to start 0.25 s before the first sentence.
- `waitCut(seg, () => promise)` waits for something slow (a save, a dialog closing, data loading) and then cuts that wait out of the
  final video. A cut that would start in the middle of a sentence is moved to the end of that sentence. Do navigation and long
  loads **between** scenes, because a load inside a scene shorter than its sentence is swallowed by the move.
- Captions, cursor, click ripples and the wall-clock marker are injected with `addInitScript`, so they survive navigation. The
  caption text sits in a CSS `::after` rule, not in the DOM text, so `getByText('Save')` never matches the caption. Call
  `caption(page, '')` before navigating so an old caption does not hang on a loading screen.
- `smoothClick` and `point` centre the element first (`scrollIntoView({ block: 'center' })`), because an element at the very edge of the
  viewport counts as visible but the click can miss it.
- `stillImage(page, png, label)` shows a screenshot (for example another role's screen, or something that cannot be driven in headless mode)
  over the recording with a corner label; `clearStill` removes it.
- `mask(page, ['.email', '#account'])` blurs the given selectors on every page until `mask(page, null)`.
- `urlPill(page, true)` shows the address like a browser bar. Useful on phone segments, because headless recording has no address bar.
- Scripts should end with `await endSegment(seg); renderSegment(name); process.exit(0)`. A lingering handle can keep node alive after the mp4 exists, which blocks `a; b` chains.
- Make recordings idempotent: reset the data they change at the top of the script, or use fresh names/dates per take. One-way
  flows (a confirm that cannot be undone) need new data for every take.

## 4. Cinematic camera (`cine: true` or `CINE=1`)

Default for tutorials. The camera is a CSS transform on `<body>` (origin `0 0`), so text stays crisp (it is re-rendered, not upscaled). Caption, cursor and ring
live on `<html>`, outside the transform.

- `point(page, loc, {label, zoom, ring, fill, max, color})`: zoom to the element and ring it (rest dimmed, optional label chip). `zoom: false` only rings;
  `fill` is the share of the screen the element should fill; `max` caps the scale (default 1.6).
- `focus(page, loc, {fill, max})`: zoom to an area without a ring (a dialog, a form). `wide(page)`: back to full screen.
- `follow(page, loc)` pans only when the target is off screen; `smoothClick` calls it and removes the ring after the click.
- `chapter(page, kicker, title)` before a `goto`: the next page loads as a tilted card under a big title; `reveal(page)` flattens it. `chapterNow()` does the same
  without navigation. **Everything before the first narration line is cut**, so an opening chapter card must be played inside the first `scene()`.
- `box(page, locator)` returns the real box of a dialog. Many apps put `role="dialog"` on a full-screen backdrop, so `focus(dialog)` would not zoom; frame the inner box instead.
- Position-fixed UI (drawers, toasts, popovers whose position is computed from viewport coordinates) is anchored to the transformed body and can land in the wrong place while
  zoomed. Call `wide(page)` before opening such things, or use `point(..., { zoom: false })`. Dialogs positioned with CSS are safe to zoom.
- Pattern per scene: change page with `chapter` + `goto`; open a dialog with `focus(box)`, then `point(..., {zoom:false, label})` for each part the narration names; save with
  `ringOn`, click, then `wide`; typing: `ringOn(field)` then type. Labels are short (2 to 4 words) and repeat the narration's key word.

## 5. Resolution

Record at **1920x1080**. At 1440x900 a screen recording looks soft and speckled when viewed full size. Things to re-check when moving to 1080p:

- Layouts show more columns, and dialogs look smaller relative to the screen, so raise `fill`/`max` on `point`/`focus` until text stays readable.
- 16:9 is shorter than 16:10, so something that fit at the bottom of the screen may now be below the fold.
- A wide table can be wider than the screen: scroll sideways with `el.scrollIntoView({ block: 'center', inline: 'center' })` before `point`.
- A **phone segment** records at its CSS size (for example 390x844) and `renderSegment` scales it up to the output height and pads the sides with the brand colour.
  Do not record at `deviceScaleFactor: 2`: Playwright pads the frame to the video size instead of scaling it, and the page ends up in a corner.
  Mobile contexts get a phone user agent, which also matters for apps that count a phone and a desktop as separate sessions.

## 6. Audio and picture stay in sync (wall-clock retiming)

**Symptom:** the audio runs 2 to 3 seconds ahead of the picture, worse towards the end of the video.
**Cause:** Playwright's recorder stores frames unevenly when the page is busy, so the video runs about 9 to 12 percent slower than the wall clock
(seen 9 to 17 percent). Audio positions, `waitCut` and the trim point are all computed from the wall clock, so they drift away from the picture. The script is not at fault.
**Fix (built in):** the overlay paints the low 32 bits of `Date.now()` as 34 cells in the top 8 px of every frame. `renderSegment` calls `retime.py`, which reads the marker back, resamples the
video to 30 fps real time and crops the strip away. It needs Python with numpy (`DEMO_PY`; `doctor.mjs` checks). Without numpy it falls back to cropping the strip only and prints a warning.
Do not turn it off (`"sync": false` / `DEMO_SYNC=off`) and do not patch the drift by shifting audio.
**Calibrate** after changing Playwright, Chrome or `lib.mjs`: `node sync-calibrate.mjs` puts a wall clock on the page and prints each cue time;
compare it with the clock in `demo-out/cal.wall.mp4`. They agree within about 20 ms.
Retiming only aligns the video to the wall clock; it does not speed the page up. A busy machine still causes locator timeouts and late captions, so record final takes on an idle machine.

## 7. Per-video routine

1. **Explore** the page with one script: `node explore.mjs /path` prints headings, buttons, links, form fields (with accessible names) and dialogs, then saves a screenshot. Read the text first, use screenshots only when needed.
   For a flow, write a steps file for `play.mjs` and print what you need (`count()`, `boundingBox()`, button texts). Test a locator on the live page, not by re-recording the video.
   If you have Playwright MCP, run the whole flow through it once and copy the locator code it reports; MCP clicks are reliable proof that the flow works. Note that MCP uses a newer Playwright than this harness (for example table `columnheader` roles can differ: use CSS for table cells).
   Close the MCP browser before recording: two or three browsers at once is a lot for a laptop.
2. **Write the recording script** from the closest example in `examples/`. Gather narration in one module (`{ id: sentence }`), call `requireNarration(...)` first.
3. **Dry run** the full script (cheap). If a scene fails, `scene()` saves `<name>-fail.png`: read it. Remember a dry run that cancels destructive steps will not show their validation messages: after the first real save in the final take, check the data.
4. **Check by contact sheet, not by watching:** `scripts/check-video.sh demo-out/x.mp4` prints duration, codecs, loudness and writes a tiled sheet. Look for: caption present, each scene matches its narration, no spinner, banner, popup or error page, nothing private. At least one frame per scene before you hand a video over.
5. **Budget the duration before any expensive step** (a Remotion render, a long audio generation). Narration is at most about 55 percent of the final length because clicks, typing, transitions and waits take as long again. Record one video first to calibrate the ratio.
6. Several videos in a row: run them in the background one after another; videos that change the same data must never run in parallel. Delete intermediate `.webm`/`.wall.mp4` files after final renders so the disk does not fill.
7. Before and after a long take note the app's version/commit. If it changed mid-recording (a deploy, a branch switch), a "new version available" banner or different UI may be in the video: record again.
