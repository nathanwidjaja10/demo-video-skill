# Pitfalls

Mistakes that already happened, deduplicated and stated generally. Skim this before the first dry run; look up the symptom when something fails.

## Environment and tools

| Symptom | Cause | Prevention |
|---|---|---|
| `Executable doesn't exist at .../ffmpeg-NNNN/ffmpeg-mac` | `recordVideo` needs Playwright's own ffmpeg path | `node scripts/link-ffmpeg.mjs` (or put a real ffmpeg there) |
| 1080p recording finishes, then `endSegment` hangs for minutes and ffmpeg sits at 90 percent CPU | Playwright's VP8 encoder (`-threads 1 -b:v 1M`) cannot do 1080p in real time | The linked `ffmpeg-hq.sh` swaps in multi-threaded H.264 |
| Captions and cursor never appear in the first draft, and nobody noticed | An init script ran before `<html>` existed, threw, and the whole overlay stopped silently | The overlay waits for `documentElement` (built in). Check once that `#__demo_cap` exists before the first real take |
| `ECONNREFUSED` mid-session | The dev server died (restart, another process running an install) | Check the server right before recording; restart it in the background and wait for a 200 |
| A tool call is cut off at about two minutes, `sleep` is refused, `timeout` is missing (macOS), `sed -i` fails | Tool and OS limits | Background jobs and polling; Python for file edits; `sed -i ''` on macOS, then re-read the file before running it |
| `node recX.mjs` never exits after the mp4 exists, chained commands stall | A handle outlived the browser | End scripts with `process.exit(0)`; judge success by the mp4 and `cues.json`, not by process exit |
| Playwright MCP screenshots or snapshots appear as untracked files in the repo | A relative `filename` is written to the working directory | Always pass an absolute path in the scratch folder; check `git status` after exploring |
| `Browser is already in use` from an MCP browser | An earlier agent left its browser open | Check whether it is still active (`ps`, CPU); only if idle, close that Chrome and take over. Never kill a browser that is working |
| Disk fills up | Raw recordings and retimed copies of long takes | Delete `.webm` and `.wall.mp4` after final renders; check free space (`doctor.mjs`) |

## Locators and the DOM

| Symptom | Cause | Prevention |
|---|---|---|
| `page.goto` times out at 30 s | `waitUntil: 'networkidle'` never settles on apps that poll | `domcontentloaded`, then wait for the element the scene talks about |
| The first click after a page load does nothing | The app has not hydrated | `sleep(1200)` after the first load of a page, before the first click |
| Typing a search term leaves the list unfiltered | Filled before the data finished loading | Wait for a known item to appear first |
| `window.scrollTo` does not scroll | The app scrolls an inner container | `locator.scrollIntoViewIfNeeded()`, `el.scrollIntoView()`, `toTop(page)` |
| A click lands on the wrong thing at the bottom edge of the viewport | An element at the edge counts as visible but the click can miss | `smoothClick` centres first (built in) |
| `strict mode violation`: the locator matched the caption | Narration names the button you search for | The caption is CSS-only (built in); scope locators to their container, and prefer `getByRole('button', { name })` |
| `getByText(name).last()` clicked a toast instead of the card | A toast or banner after a save repeats the name | Scope text locators to the container after any save scene |
| A button is not found by role | Wrong kind of element (tabs, chips, links styled as buttons) | Print the button texts and roles first; use `getByText` for non-button controls |
| `locator('select').first()` picked a page filter, not the dialog's select | Several selects on the page | Find it by label, or scope to the dialog; use `selectOption`, not `click` (native popups are not recorded and can overwrite the value) |
| `^Incoming` regexp on a button never matches | The text starts with an icon | Use a substring (`hasText: 'Incoming'`) or print `innerText` |
| `getByLabel('Password')` finds two elements | The show-password button is also labelled | `locator('input[type="password"]')` |
| `focus(dialog)` does not zoom, or `boundingBox` times out on a dialog | `role="dialog"` sits on a full-screen backdrop | `box(page, locator)` frames the inner box; find the dialog by its content (`locator('[role="dialog"]', { hasText })`) |
| A role locator works in Playwright MCP but finds nothing in the recording script | MCP ships a newer Playwright with different implicit roles (table headers) | Use CSS for table cells and headers (`th`, `tr`); button, label and aria-label locators are stable |
| Delete via a trash icon works in MCP but nothing happens in the script | The app calls `confirm()`; the script's Playwright dismisses native dialogs silently | `page.on('dialog', (d) => d.accept())`. Native dialogs are not recorded, so the narration must carry that step |
| A popover opens, then the next click on the same card closes it | The previous popover is still open | Check `isVisible()` on the popover before clicking the trigger |
| A save does nothing and the script moves on | A required field was empty; the error sits under the field | Fill required fields and wait for the dialog to close; verify the data after the first real save |
| An action button is disabled until a date/time is chosen | Hidden precondition | Read the form in exploration, not only the happy-path screenshot |
| A dialog closed by itself mid-scene | A welcome tour opened and the automatic closer pressed Escape | Close popups with their own close button (`dismissOnSight.click`), Escape only as backup |
| A form field shows duplicated text ("TitleTitle") | A prefilled field plus `pressSequentially` appended | `typeInto` clears first (`fill('')`) |
| Buttons in a banner or card open unrelated popups | The last button in a banner is not "close" | Do not poke banners; filter or scroll to what you need |
| An element is not on screen although it exists | It is in a column or table region off screen to the right | Scroll sideways, or filter the page to the test data |
| A click on a star or chip saved the whole form | A sticky save bar covered the target and the click hit it | Centre the target first; list sticky bars in exploration |
| A page's timing is different on the real take | A one-off banner or loading state only appears with real data | Wait for the concrete text you need (`getByText(...).waitFor()`), not a fixed sleep |

## Timing, waits and duration

| Symptom | Cause | Prevention |
|---|---|---|
| Final video is twice the estimate | The estimate counted narration only | Budget: narration is about 55 percent of the length. Compute the final length from the mp4 before an expensive render. Calibrate on one video first |
| The same script gives 2:02 once and 3:32 another time | A slow server during saves was recorded | Wrap every save, load and "check result" wait in `waitCut` |
| A scene is 2 to 3 times longer than its sentence | Every click zooms fully, long pauses | Ring + click for passing mentions, `point` zoom only for the one thing being explained, pauses of 300 to 900 ms. Compare sentence starts in `timeline.json` with audio lengths |
| The chapter card hangs for 10 seconds under the previous caption | `goto` happened outside `waitCut`, so the load was recorded behind the card | `caption('')`, `chapter(...)`, then `waitCut(seg, async () => { goto; waitFor })` |
| A loading spinner is on screen for a whole sentence despite `waitCut` | The cut starts mid-sentence and is moved to the sentence end; a load shorter than the rest of the sentence disappears | Do page changes and starts **between** two `scene()` calls, not inside one |
| The first chapter title never appears | Everything before the first narration line is trimmed | Play the opening chapter inside the first scene (`chapterNow`) |
| Audio ahead of picture, more towards the end | Recorder is 9 to 17 percent slower than the wall clock | Built-in retiming; calibrate with `sync-calibrate.mjs` |
| Caption late by ten seconds, wrong trim, a video of 5:48 for one minute of narration | CPU saturated by a voice model, a render or old dry runs, so frames lagged and cut points fell on wrong frames | Dry runs under load only test locators. Final takes run alone: pause local generators, no Remotion, kill old node/ffmpeg runs |
| A cached value reads stale for a few seconds (counters, subscription numbers, "locked" banners) | Computed after the first render or loaded after a dialog opens | Wait for the final text before pointing at it |
| A list shows the old data after a save | A poll refreshes it later | Reload before showing it, and put the lag in the report as a finding |

## Data and process

| Symptom | Cause | Prevention |
|---|---|---|
| Re-recording fails because the data already changed | The script was not idempotent | Reset at the top, or use new names/dates per take; split long one-way flows into parts A and B and re-record only the failed part (cut the good part from the failed take with `renderSegment` times from `cues.json`, then `concatVideos`) |
| Test data vanished mid-recording | Someone ran a bulk delete/import, or a database was restored from a snapshot | Check the dev server log for recent deletes before a final take; re-seed and tell the user; record part B only if part A succeeded |
| Login fails or the session is thrown out mid-take | One session per account: another process (even a data check over the API) logged in as the same user | Never log in as the recording account elsewhere while recording; check data through a different account or the database |
| Exploration was done as another user and the flow behaves differently | Permissions or data differ per role | Explore with the exact recording account |
| The app changed after the storyboard was approved (a screen removed, a button renamed) | Work in progress on the branch | `git status`/`git diff` for the screens involved before scripting; compare in-app help with the storyboard; update narration and tell the user |
| A flow cannot be completed with the intended account | An app bug (a filter hides a needed option) | Prove it with a probe that reads the page's own API responses (`page.on('response')`), report it as a finding with a reproduction, and **do not fix the app code** without approval. Note that `fetch` inside `page.evaluate` may return real data, not a sandboxed view |
| A banner such as "new version available" is in the video | The branch moved on while recording | Note `git rev-parse HEAD` before and after; re-record if it changed; look at the top strip of every video |
| A date-based screen differs on another day | Dates computed relative to now | Compute the dates in the script with the same rule as the app, and have narration mention weekdays, not dates |
| A task asks for a time that depends on when it started | Generated at start | Read it from the on-screen text with a regexp and compute the answer |
| Several recordings run in parallel and fight over data | They change the same rows | One recording per piece of changed data. Audio generation, renders and seeding can run in parallel; exploring and recording the same account cannot |
| One browser context per page lost a tutorial or mission state | A second login created a new session | Share `storageState` between segments when state is tied to the session |
| A phone segment shows "signed in on another device" | The app counts a phone and a desktop separately; headless "mobile" still sends a desktop user agent | Mobile segments use a phone user agent (built in); log in again with `force` when the app offers it (`login.onConflict`) |
| Phone segment fills a quarter of the frame | Recorded at 2x size | Record at CSS size; `renderSegment` scales up |
| `concat` fails with "SAR do not match" | Segments of different sizes | `setsar=1` in the render filter (built in) |

## Audio

| Symptom | Cause | Prevention |
|---|---|---|
| `No ... audio for: <line>` or `requireNarration` fails | Narration text changed after the audio was made, or an audio URL was never saved | `node tts.mjs missing`; generate only those lines; save with `tts.mjs` |
| `Download failed 403` | A content URL expired (about two hours) | Ask the generator for the same generation's URL again; do not regenerate |
| `429` from a text-to-speech service again and again | One call per sentence, or parallel calls | Chunk of about 20 sentences with break tags, cut with `splitChunk.mjs`; no parallel calls; back off (see narration.md) |
| A chunk's per-sentence cut looks wrong | A break was not the longest silence | Check "shortest used" against "longest unused" and the `s/100ch` values; regenerate that chunk |
| A sentence from the reference voice's text is spoken at the start of takes | Cloning engines leak the reference's last sentence | The audio gate; choose a neutral, short last sentence for the reference; use new seeds each round |
| The audio gate reports the same take after regeneration | Same text and seed give the same take | Use a seed that was never used for that line |
| Sentence ends sound cut off | The generator's target length ran out before the last syllable decayed | Longer target length, shorter fade, retry other seeds (built into `omnivoice_batch.py`); measure the ending level |
| Codes or abbreviations are read wrongly | The voice reads them as plain text | A pronunciation rule in `demo.config.json`; the caption keeps the written text |
| Two local generator processes make everything 5 times slower | Two models in memory, swap full | One generator at a time; the second waits for the first's marker file, not for `pgrep` (another session can start a new batch) |
| A remote GPU waits idle after its job finished and costs money | The waiting loop's `pgrep` matched the loop's own command | Run the job in the foreground or check with `ps aux \| grep "[p]ython job"`; pull results and stop the machine at once. Start a remote machine once for all pending narration, not once per video |
| Remote GPU job runs on CPU for minutes | The CUDA build of torch did not match the driver, or the script chose the wrong device | Check `torch.cuda.is_available()` and `nvidia-smi` within the first minute |
| Copying many files from a remote machine is slow | One scp per file | Pack into one archive (FLAC, then convert) and copy once; macOS `tar` needs `COPYFILE_DISABLE=1` to avoid `._*` files that Python packages import as modules |
| Final mp4 still has a leaked or missing line although each take passed | A short leak passed the per-take similarity | Run `asr_gate.py video` on every final mp4 |
