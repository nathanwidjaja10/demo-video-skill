# Audio gate: check that the audio really says the script

An agent cannot listen to audio, but it can read. The gate transcribes every take (and the final video) with faster-whisper and compares the transcript with the script.
It catches wrong, missing, extra, leaked and truncated words. It does **not** judge voice quality, pacing, intonation or an ending that is cut off: a human ear decides those.
Never report "the audio is fine" before the gate has passed, and never claim more than the gate checks.

## Why it exists

A voice-cloning engine started about a third of its takes with the last sentence of its own reference text, a sentence that appeared nowhere in the script (a line about an unrelated feature, spoken before the real narration). Nothing checked words, so it reached finished videos, and a human heard it.
Two further facts make a naive retry useless: the same text and seed always give the same take, and a batch's own retries reuse the same few seeds, so two regeneration rounds in a row can return identical audio. Only a seed that was never used gives a different take.

## Install (once)

```bash
python3 -m venv ~/.demo-video/venv
~/.demo-video/venv/bin/pip install faster-whisper numpy      # the tools find this venv automatically; or set WHISPER_PY / DEMO_PY
```

The first run downloads a Whisper model (`small`, about 0.5 GB; pass `--model tiny` for a quick check, `medium` for hard audio). It runs on CPU with int8.
`node scripts/doctor.mjs` reports whether faster-whisper is importable. `python3 scripts/asr_gate.py selftest` checks the comparison logic without a model.

## Commands (`scripts/asr_gate.py`)

```bash
# 1. Per take: LIST.json = [{"wav": "/abs/a.wav", "text": "the written line"}]
asr_gate.py check LIST.json OUT.json [--ref-text ref.txt] [--accept asr-accept.json] [--model small] [--language en]
# 2. Cut leaked reference words off the front of a take (needs "out" in each item), then check again
asr_gate.py trim LIST.json OUT.json --ref-text ref.txt
# 3. The finished video: transcribes its whole audio, lists narration lines that were not heard, and leaked reference words
asr_gate.py video final.mp4 OUT.json --narration lines.txt [--ref-text ref.txt]
```

- A take **fails** when its transcript is less than 0.85 similar to the line (word level), or it carries words of the reference's last sentence that the line does not contain (at the start, or any three reference words in a row). Without `--ref-text` only similarity is used, which still catches truncated, skipped or garbled lines from any engine.
- `video` walks the narration lines (`lines.txt`, one per line, all of the video's sentences) in order against the transcript and prints `NOT HEARD (ratio)` for each line it cannot find (match below 0.6), plus `LEAK at <time>` for reference words. Exit code 1 when anything is found.
- With `omnivoice.mjs` the gate runs automatically after generation: failing lines are regenerated with seeds no earlier round used (up to `ASR_ROUNDS`, default 6), the old take is kept in `tts-omnivoice/before-regen/`, and lines that still fail are written to `asr-unresolved.json` with exit code 3. **Do not record before this is resolved.**
- For `say` and `elevenlabs` audio, run `check` on the cached files once before the first dry run (build the LIST from the narration module and `ttsPath`), and `video` on every final mp4.

## Accepted spellings and approved lines

- Whisper writes names and codes in its own spelling (a brand heard as another word, "Q3" as "cue three"). When a human accepts that, add the pattern to `demo-out/asr-accept.json`:
  `{"drop": ["\\b(acmee|acme)\\b", "\\bcue ?three\\b"]}`. Patterns are removed from **both** sides before comparing. Do not lower the threshold to make such lines pass.
- A line that stays below the threshold but sounds right to a human goes into `demo-out/tts-<engine>/asr-approved.json` (an array of line texts); the gate skips those lines.
- For a line that will not pass, send the human **the audio, the sentence and the options from the earlier rounds** (`before-regen/`) and let them choose. Do not claim "passed" from your own analysis.

## Limits

- Whisper `small` mishears English product terms and proper names, so such lines can stay below 0.85 although they sound correct. That is a reason to bring them to a human, not to lower the threshold.
- Words the line itself uses ("once" in the line, "at once" in the reference) are not counted as leaks, even when similar.
- It checks words, not endings. A voice engine's loudness-based ending check (`TAIL_DB`) handles clipped endings; a human handles the rest.
- Old videos recorded before the gate existed are not checked unless asked. Do not claim they are clean.
