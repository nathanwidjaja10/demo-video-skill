"""OmniVoice batch generator: one model load, many narration lines.

Called by omnivoice.mjs with a job file, run with the Python of the VoiceStudio environment (OMNIVOICE_PY). Loading the model
takes several seconds, so every line of a video is generated in one process instead of one process per line.

Voice cloning: only clone a voice you have the right to use (your own, or someone who gave explicit permission). See NOTICE.md.

Job file (JSON):
  {"ref": "/abs/reference.wav", "ref_text": "what the reference says", "language": "en", "speed": 1.0,
   "items": [{"text": "...", "out": "/abs/path.wav", "seed": 7, "max_sec": 7.8}, ...]}   (max_sec optional)

With "ref" every line clones the reference recording, so the voice stays the same across lines. Without a reference
OmniVoice designs the voice from "instruct" anew for every text, and that drifts audibly between lines (lines measured about
twice as far from the chosen sample as cloned ones). "instruct" is for trying voices out, not for a whole video.

Prints one JSON object per finished line ({"out": ..., "dur": seconds, "sec": generate time, "seed": take kept,
"tail": dB, "takes": n}) so the caller can report progress while the batch runs.

Clipped endings: OmniVoice fills a target length estimated from the text,
and on some takes the last syllable is still loud when that length runs out; the default decode then fades it over
100 ms and pads 0.1 s of digital silence, which sounds like the voice was muted mid-word. In one 71-line test 23 lines ended
-5 to -20 dB below their own average, where a natural ending decays to about -66 dB. So every line gets 10 % + 0.35 s
more target length, a 30 ms fade with 0.2 s of silence, and is retried with other seeds while its last 20 ms before
the silence stay above TAIL_DB; the quietest ending is kept. A looser length alone did not fix every line and a
trailing pause mark made one worse, while another seed ended at -91.9 dB, hence the retries.

The tail check never looks at words. A take can still start with the last sentence of the reference text, so
omnivoice.mjs checks every take with asr_gate.py afterwards and regenerates failing lines with job "seeds": [] (the item's own
seed only, no retries over 7/11/23/31) and a seed that no earlier take used.
"""

import json
import os
import sys
import time

os.environ.setdefault('HF_HUB_OFFLINE', '1')

import numpy as np  # noqa: E402
import soundfile as sf  # noqa: E402
import torch  # noqa: E402

from voicestudio.models.ommivoice import OmniVoiceForConditionalGeneration, OmniVoiceProcessor  # noqa: E402

MODEL_ID = 'k2-fsa/OmniVoice'
INPUT_KEYS = ('input_ids', 'audio_mask', 'target_lengths', 'attention_mask')
SEEDS = (7, 11, 23, 31)
TAIL_DB = -25.0
LENGTH_SCALE, LENGTH_PAD = 1.10, 0.35


def tail_db(wave, sr):
    """Level of the last 20 ms before the trailing silence, relative to the whole line (dB)."""
    loud = np.where(np.abs(wave) > 1e-6)[0]
    if not len(loud):
        return 0.0
    end = loud[-1] + 1
    rms = lambda a, b: 20 * np.log10(np.sqrt(np.mean(wave[max(0, a):b] ** 2)) + 1e-9)
    return float(rms(end - int(0.02 * sr), end) - rms(0, end))


def main():
    job = json.load(open(sys.argv[1], encoding='utf-8'))
    # CUDA on a GPU machine, MPS on an Apple-silicon Mac.
    device = 'cuda' if torch.cuda.is_available() else 'mps' if torch.backends.mps.is_available() else 'cpu'
    processor = OmniVoiceProcessor.from_pretrained(MODEL_ID)
    model = OmniVoiceForConditionalGeneration.from_pretrained(MODEL_ID).to(device).eval()
    processor.audio_tokenizer.to(device)

    ref_audio, ref_sr = (None, None)
    if job.get('ref'):
        if not job.get('ref_text'):
            # Without the transcript the processor downloads Whisper large-v3-turbo (~1.6 GB) to write one.
            sys.exit('[omnivoice_batch] ref_text is required with ref')
        ref_audio, ref_sr = sf.read(job['ref'], dtype='float32')

    for item in job['items']:
        t = time.time()
        common = dict(
            text=item['text'],
            language=job.get('language', 'en'),
            instruct=None if ref_audio is not None else job['instruct'],
            reference_audio=ref_audio,
            reference_text=job.get('ref_text') if ref_audio is not None else None,
            sampling_rate=ref_sr,
        )
        # The default length comes from the speed; asking again with `duration` (which overrides speed) leaves room
        # for the last syllable to decay.
        estimate = int(processor(**common, speed=job.get('speed'))['target_lengths'][0]) / processor.frame_rate
        target = estimate * LENGTH_SCALE + LENGTH_PAD
        # max_sec caps the speech length when a replacement line must still fit the slot of an already recorded video.
        if item.get('max_sec'):
            target = min(target, float(item['max_sec']))
        inputs = processor(**common, duration=target)
        first = item.get('seed', 7)
        best = None
        # A polish pass may ask for other seeds and a stricter ending (job keys seeds, tail_db).
        seeds = job.get('seeds', SEEDS)
        for seed in (first, *[s for s in seeds if s != first]):
            # Seeded per take, so the same text and seed always give the same take.
            torch.manual_seed(seed)
            with torch.inference_mode():
                codes = model.generate(**{k: v for k, v in inputs.items() if k in INPUT_KEYS})
            # The reference also sets the loudness, so every line comes out at the level of the chosen sample.
            wave = processor.batch_decode(
                codes.cpu(), reference_audio=ref_audio, sampling_rate=ref_sr, fade_duration=0.03, pad_duration=0.2,
            )[0]
            tail = tail_db(wave, processor.sampling_rate)
            takes = 1 if best is None else best[3] + 1
            if best is None or tail < best[2]:
                best = (wave, seed, tail, takes)
            else:
                best = (*best[:3], takes)
            if tail <= job.get('tail_db', TAIL_DB):
                break
        wave, seed, tail, takes = best
        os.makedirs(os.path.dirname(item['out']), exist_ok=True)
        sf.write(item['out'], wave, processor.sampling_rate)
        print(json.dumps({
            'out': item['out'], 'dur': round(len(wave) / processor.sampling_rate, 2), 'sec': round(time.time() - t, 1),
            'seed': seed, 'tail': round(tail, 1), 'takes': takes,
        }), flush=True)

if __name__ == '__main__':
    main()
