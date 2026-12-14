# Narration reference

Narration is generated **per sentence**, cached by the SHA-1 of the exact text, and read by `scene()` at record time. That gives three properties:
a reworded sentence costs one new take, a re-recording costs no audio at all, and a run never stops halfway because a service is rate-limited.
Sentence ids (`'2.1'`) live in a narration module and in the storyboard; the text is both what is spoken and what the caption shows.

```js
// narration.mjs: any number of { id: sentence } objects; chunks.mjs and omnivoice.mjs read every string value
export const tour = { '1.1': 'The board has three columns.', '1.2': 'Move a card with its arrow.' };
```

Pick the engine with `NARRATOR=say|elevenlabs|omnivoice` (or `narration.engine` in `demo.config.json`). Ask the user once which one (see SKILL.md).
Never mix two voices in one video: a cached engine **stops with an error** when a line has no audio, it never falls back to `say`.

| Engine | Where it runs | Needs | When to pick it |
|---|---|---|---|
| `say` (default) | macOS built-in | macOS only | Dry runs, quick internal videos, no setup. Voice: `NARRATION_VOICE` (`say -v '?'` lists them; `Samantha` is English). Rate: `NARRATION_RATE` (default 178 wpm). Made on the spot, cached in `demo-out/tts-say`. |
| `elevenlabs` | ElevenLabs, through a connector or any API | An ElevenLabs account (credits) | Natural voices. Audio is generated **before** recording and saved with `node tts.mjs`. |
| `omnivoice` | Local model (VoiceStudio toolkit) | Python venv, several GB of model, a reference recording | Free, no rate limit, clone a voice you own. Slow on a laptop. |

The voice must match the **language** of the text (an English `say` voice reads Indonesian badly). Set `narration.language` / `NARRATION_LANG` for the engines and the audio gate, and `locale` in the config.

## say

Nothing to prepare. `scene()` synthesizes all of a scene's sentences before its clock starts, so synthesis time never stretches the video. `say` writes 22 kHz mono AIFF; that is fine for an internal demo.
On Linux or Windows there is no `say`: use pre-generated audio with the other two engines (untested on those platforms).

## elevenlabs (connector or pre-generated files)

A node script cannot call an MCP connector, so **the agent generates the audio first, through the connector, and saves it into the cache**. Any other tool that produces an mp3 or wav works too (`node tts.mjs put "<exact line>" file.mp3`).

1. In the recording script, collect the narration in one module and call `L.requireNarration(Object.values(N))` before `startSegment`. A line without audio stops the run before a browser opens and is listed in `demo-out/tts-elevenlabs/missing.txt` (`node tts.mjs missing`).
2. Generate with the connector's speech tool. Pick the voice from the connector's own voice list, or the user's choice; never invent a voice id. Use a fast model (`eleven_flash_v2_5` was used with good results) and **one generation per call** (the connector may default to two, which doubles the cost). Use one flow/session for the whole job. Cost is about 0.5 credit per character, so check the balance first when credits are limited.
3. Wait for the generation, then **save immediately**: `node tts.mjs save "<exact line>" "<content_url>"` (one line), `node saveMany.mjs` (line / url pairs on stdin) or `node splitChunk.mjs chunkN.json "<content_url>"` (a chunk, below). Content URLs expire after roughly two hours. A `403` on download means the URL expired: ask the connector for the same generation's URL again (no cost) instead of generating again.
4. The text must be **exactly** the narration text (the file name is its hash). One changed word means one new take.
5. If credits run out mid-job, the rest of that video switches to another engine as a whole (translate the narration if the voice is another language) and you tell the user which video changed. Do not mix voices inside one video.
6. Do not generate again for lines that are already cached (`node tts.mjs path "<line>"` shows the file).

### Rate limits: chunk first, then split per sentence

Services that answer `429 too many requests` count **requests, not characters**. Sixty-eight single-sentence calls were throttled to about one call per 30 to 120 seconds for 40 minutes; a 2,400-character chunk still passed. So send few, large requests:

1. `DEMO_OUT=... node chunks.mjs ./narration.mjs 20` writes `chunkN.txt` (twenty sentences joined by `<break time="1.5s" />`) and `chunkN.json` (the ordered list). The break tag is supported by `eleven_flash_v2_5`, counts as characters, and can be changed with `TTS_BREAK`.
2. Send the text of `chunkN.txt` **verbatim** as one prompt. One chunk per call, **never in parallel**.
3. `node splitChunk.mjs chunkN.json "<content_url>"` finds the N-1 longest silences (`silencedetect -40dB d=0.5`), cuts there keeping 0.08 s on each side and saves one file per sentence into the normal cache. Result: identical to per-sentence generation, so per-sentence revisions keep working.
4. **Verify the split before recording:** "shortest break used" must be well above "longest unused" (1.63 s against 1.06 s in one real run), and each line's `s/100ch` must look like speech (about 5 to 8.5). Anything off means the cut drifted: discard that chunk and generate it again.
5. On `429`: no immediate retries, no parallel calls. Wait with growing pauses (30, 45, 90, then 180 s) using a background `sleep`, and meanwhile do other work (a dry run with `say`, fix scripts, record a video whose audio is complete). Save finished audio before its URL expires. If still blocked after about 15 minutes, ask the user (wait, record with another voice, or check the account).
6. Signed content URLs are long (thousands of tokens per generation), another reason to prefer few large chunks.
7. Record videos whose audio is complete first; do not wait for the others.

## omnivoice (local, optional)

OmniVoice (`k2-fsa/OmniVoice` weights, run through the VoiceStudio toolkit) generates speech locally and can clone a reference recording. No credits and no rate limit; only time. The scripts for it were adapted from a working pipeline but were not run in this repository's verification (the model is several GB); treat it as advanced.

**Consent first.** `OMNIVOICE_REF` is cloned into every line. Only use a recording of your own voice or of someone who explicitly allowed it. Do not clone voice-library voices (including "professional voice clone" voices of other people), public figures, or colleagues who did not agree, even if the audio is something you generated yourself.

**Install (once):**

```bash
git clone https://github.com/LatentForge/VoiceStudio ~/.demo-video/voicestudio
cd ~/.demo-video/voicestudio && uv sync --python 3.13 --extra cloud --extra audio     # about 1 GB; the model (about 3 GB) downloads to the Hugging Face cache on first use
```

Check the upstream README for current instructions and the licence of the code and the model. `export OMNIVOICE_PY=...` if you installed elsewhere. The scripts set `HF_HUB_OFFLINE=1` after the first download.

**Reference voice:** `export OMNIVOICE_REF=/path/to/my-voice.wav`; its exact transcript is in the `.txt` next to it (or `OMNIVOICE_REF_TEXT`).
Pick 10 to 30 seconds of clean speech (OmniVoice suggests 3 to 10 seconds for best quality), cut at a pause, and make the transcript match the speech word for word. Clones depend on that match.
**The last sentence of the reference is the one most likely to leak into the start of a take**, so choose a clip whose last sentence is short and neutral. Do not delete or overwrite the reference during a project: without it the voice cannot be recreated and the tools deliberately stop rather than switch to a designed voice. Without a reference you can design a voice from a description (`OMNIVOICE_INSTRUCT="female, young adult, moderate pitch"`), but it drifts between lines, so only use that to audition voices.

**Generate and gate:**

```bash
node omnivoice.mjs ./narration.mjs            # every line without audio, then the audio gate (references/audio-gate.md)
node omnivoice.mjs missing                    # lines the last run listed
node omnivoice.mjs redo "<exact line>" 11     # one line again with another seed
node omnivoice.mjs trim "<exact line>"        # cut leaked reference words off the front of a take
```

- Output: 24 kHz mono WAV per line in `demo-out/tts-omnivoice/<sha1>.wav`. Every log line prints the duration and `s/100ch`; a value far outside 6 to 10 means a bad take: `redo` it.
- Time on a laptop (Apple GPU): about 20 s to load the model, then tens of seconds per line; 60 lines can take 20 to 50 minutes. Run in the background, and **run one generator at a time**: a second model copy on a 16 GB machine filled swap and made a sentence take five times longer. Pause the generator (`kill -STOP <pid>`, resume with `kill -CONT`) while recording a final take; do not pause Remotion renders (a paused frame times out).
- **Ending clipped?** Some takes run out of target length before the last syllable decays and the decoder fades it abruptly. `omnivoice_batch.py` already gives every line 10 percent + 0.35 s more target length, a 30 ms fade with 0.2 s of padding, and retries other seeds while the last 20 ms are still loud (`TAIL_DB`); the log shows `CLIPPED` when all seeds failed. Measure a new take's ending instead of trusting your ear alone.
- **Pronunciation:** the model reads codes and abbreviations badly ("v2" or "Q3-A" may come out wrong). List rewrites in the config: `"narration": { "pronunciations": [ { "pattern": "\\bv(\\d+)\\b", "replace": "version $1" } ] }`. They apply to the text sent to the model only; captions and cache names keep the written line. A cache made before a rule existed does not know it: `redo` those lines.
- Changing the voice means **re-recording**, not just remixing: every sentence changes length and scenes wait for their narration. Remixing without re-recording is safe only when each new sentence still ends before the next one starts.
- Listen to three or four consecutive sentences of the first video before generating everything.

## Writing narration that works

- One idea per sentence, plain words, 8 to 20 words. Say what the viewer sees, not what the code does.
- Spell out what a voice cannot read (codes, abbreviations, slashes) or add a pronunciation rule.
- Narration is at most about 55 percent of the target length; the rest is actions and transitions. About 150 words per minute for `say` at the default rate.
- Never narrate what is not on screen in the same scene, and never narrate anything that was not verified (see SKILL.md hard rules).
