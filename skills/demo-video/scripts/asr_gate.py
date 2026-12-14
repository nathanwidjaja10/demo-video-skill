"""Audio gate for narration: transcribe the audio with faster-whisper and compare it with the script.

An LLM cannot listen, but it can read. This gate turns "does the audio really say the script?" into a text comparison, so
wrong, missing, extra or leaked words are caught before a video is recorded around them. It does not judge voice quality,
pacing or intonation: those are for a human ear.

Why it exists: a voice-cloning engine (OmniVoice) sometimes starts a take with the LAST SENTENCE OF THE REFERENCE TEXT it
clones from, a sentence that is nowhere in the script. Loudness checks never look at words, and the same text with the same
seed gives the same take, so the leak reached finished videos. The gate fails a take that carries words of the reference's last
sentence that the line itself does not contain, or whose transcript is too far from the line. Without a reference text it
still checks similarity, which also catches mispronounced, truncated or skipped lines from any engine.

Run with a Python that has faster-whisper and numpy (WHISPER_PY, see doctor.mjs):

  asr_gate.py check LIST.json OUT.json [--ref-text FILE] [--accept FILE] [--model small] [--language en]
      LIST.json: [{"wav": "/abs/a.wav", "text": "the written line"}]
      OUT.json:  the same items plus heard, leak (leaked words), sim (0-1) and bad (true = regenerate)
  asr_gate.py trim LIST.json OUT.json --ref-text FILE [--accept FILE]
      LIST.json items also need "out"; cuts the leaked words (and the pause after them) off the front of the take using
      Whisper's word times, writes the result to "out" and checks it again. Same voice and seed; use it when fresh seeds keep leaking.
  asr_gate.py video VIDEO.mp4 OUT.json --narration TEXT.txt [--ref-text FILE] [--accept FILE]
      Last check on a finished video: transcribes its whole audio, lists every narration line (TEXT.txt, one per line) that
      was not heard, and with --ref-text the words of the reference's last sentence that the narration does not contain.
      Exit code 1 when anything is found.
  asr_gate.py selftest   (checks the comparison logic on strings, no model needed)

--accept is a JSON file {"drop": ["regex", ...]}: spellings Whisper writes for names or codes that a human accepted (a brand
heard as a different word). They are removed from both sides before comparing.
"""

import argparse
import difflib
import json
import os
import re
import subprocess
import sys

SIM_MIN = 0.85
HEAD = 12   # a leak sits at the start of the take, so only the first words of the transcript are searched for it
HEARD_MIN = 0.6   # a line of a finished video counts as heard when a window of the transcript matches it at least this well


def norm_words(text, accept):
    s = text.lower()
    for pat in (accept or {}).get('drop', []):
        s = re.sub(pat, ' ', s, flags=re.I)
    s = re.sub(r'(\w)-(\w)', r'\1\2', s)
    return re.findall(r"[a-z0-9']+", s)


def ref_tail_words(ref_text, line_words):
    """Words of the reference's last sentence (4+ letters) that the line itself does not use: the ones a leak would show."""
    if not ref_text:
        return []
    last = re.split(r'(?<=[.!?])\s+', ref_text.strip())[-1]
    return [w for w in dict.fromkeys(norm_words(last, None)) if len(w) >= 4 and w not in line_words]


def leaked_words(text, heard, ref_text, accept=None):
    """Reference words found in the transcript although the line does not contain them."""
    if not ref_text:
        return []
    lw = set(norm_words(text, accept))
    hw = norm_words(heard, accept)
    found = []
    for cand in ref_tail_words(ref_text, lw):
        # Whisper garbles a leak, so a head word that is close to the candidate counts.
        # Whisper also glues words together, so a head word that contains the candidate counts too.
        # A heard word the line itself uses is the line, not a leak.
        if any(cand in h or difflib.SequenceMatcher(None, cand, h).ratio() >= 0.8 for h in hw[:HEAD] if h not in lw):
            found.append(cand)
    # Any three reference words in a row that the line does not have in a row is a leak wherever it sits.
    rw = norm_words(ref_text, None)
    tri = {tuple(rw[i:i + 3]) for i in range(len(rw) - 2)}
    lwl = norm_words(text, accept)
    lt = {tuple(lwl[i:i + 3]) for i in range(max(0, len(lwl) - 2))}
    for i in range(len(hw) - 2):
        t = tuple(hw[i:i + 3])
        if t in tri and t not in lt:
            found.append(' '.join(t))
    return list(dict.fromkeys(found))


def check_text(text, heard, ref_text, accept=None, sim_min=SIM_MIN):
    """-> (leaked words, similarity, bad)."""
    leak = leaked_words(text, heard, ref_text, accept)
    sim = difflib.SequenceMatcher(None, norm_words(text, accept), norm_words(heard, accept)).ratio()
    return leak, sim, bool(leak) or sim < sim_min


def line_coverage(lines, heard_words, accept=None):
    """Walks the narration lines in order against the transcript; -> [(line, best ratio)]. A low ratio = the line was not heard."""
    pos, out = 0, []
    for line in lines:
        lw = norm_words(line, accept)
        if not lw:
            continue
        n = len(lw)
        best = (0.0, pos)
        for a in range(pos, min(len(heard_words), pos + n * 3 + 20) + 1):
            for size in {max(1, n - 2), n, n + 2}:
                r = difflib.SequenceMatcher(None, lw, heard_words[a:a + size]).ratio()
                if r > best[0]:
                    best = (r, a + size)
        out.append((line, best[0]))
        if best[0] >= HEARD_MIN:
            pos = best[1]
    return out


def load_audio(path):
    import numpy as np
    raw = subprocess.run(['ffmpeg', '-v', 'error', '-i', path, '-f', 'f32le', '-ac', '1', '-ar', '16000', '-'], capture_output=True).stdout
    return np.frombuffer(raw, dtype=np.float32)


def make_model(name):
    from faster_whisper import WhisperModel
    return WhisperModel(name, device='cpu', compute_type='int8', cpu_threads=4)


def transcribe(model, path, language, words=False):
    segs, _ = model.transcribe(load_audio(path), language=language, beam_size=5, condition_on_previous_text=False, word_timestamps=words)
    segs = list(segs)
    return segs, ' '.join(s.text.strip() for s in segs)


def cmd_check(args, ref_text, accept):
    model = make_model(args.model)
    out = []
    for it in json.load(open(args.list)):
        _, heard = transcribe(model, it['wav'], args.language)
        leak, sim, bad = check_text(it['text'], heard, ref_text, accept)
        out.append(dict(it, heard=heard, leak=leak, sim=round(sim, 3), bad=bad))
        print(('FAIL' if bad else 'ok  '), f'{sim:.2f}', ('LEAK ' + ','.join(leak) + ' ') if leak else '', '|', it['text'][:50], '|', heard[:70], flush=True)
    json.dump(out, open(args.out, 'w'), ensure_ascii=False, indent=1)


def cmd_trim(args, ref_text, accept):
    model = make_model(args.model)
    res = []
    for it in json.load(open(args.list)):
        segs, heard = transcribe(model, it['wav'], args.language, words=True)
        leak, _, _ = check_text(it['text'], heard, ref_text, accept)
        words = [w for s in segs for w in s.words]
        k = -1
        for i, w in enumerate(words[:HEAD]):
            wn = re.sub(r'[^a-z]', '', w.word.lower())
            if any(difflib.SequenceMatcher(None, l.split()[-1], wn).ratio() >= 0.8 for l in leak):
                k = i
        if k < 0 or k + 1 >= len(words):
            res.append(dict(it, cut=None, note='no leaked words at the start'))
            print('SKIP no leaked words at the start |', it['text'][:50])
            continue
        gap_start, gap_end = words[k].end, words[k + 1].start
        cut = max(gap_start, min(gap_end - 0.05, (gap_start + gap_end) / 2))
        subprocess.run(['ffmpeg', '-y', '-v', 'error', '-i', it['wav'], '-af', f'atrim=start={cut:.3f},asetpts=PTS-STARTPTS,afade=t=in:d=0.02',
                        '-c:a', 'pcm_s16le', it['out']], check=True)
        _, heard2 = transcribe(model, it['out'], args.language)
        leak2, sim, bad = check_text(it['text'], heard2, ref_text, accept)
        res.append(dict(it, cut=round(cut, 2), cutword=words[k].word, heard=heard2, leak=leak2, sim=round(sim, 3), bad=bad))
        print(('FAIL' if bad else 'ok  '), f'{sim:.2f}', 'cut', round(cut, 2), '|', it['text'][:45], '|', heard2[:70], flush=True)
    json.dump(res, open(args.out, 'w'), ensure_ascii=False, indent=1)


def cmd_video(args, ref_text, accept):
    model = make_model(args.model)
    segs, heard = transcribe(model, args.list, args.language, words=True)
    narr = open(args.narration, encoding='utf-8').read()
    lines = [l.strip() for l in narr.splitlines() if l.strip()]
    lw = set(norm_words(narr, accept))
    cands = ref_tail_words(ref_text, lw)
    hits = []
    for s in segs:
        for w in s.words:
            wn = re.sub(r'[^a-z]', '', w.word.lower())
            if wn and wn not in lw and any(c in wn or difflib.SequenceMatcher(None, c, wn).ratio() >= 0.8 for c in cands):
                hits.append(dict(t=round(w.start, 1), word=w.word.strip(), near=s.text.strip()[:80]))
    heard_words = [re.sub(r"[^a-z0-9']", '', w.word.lower()) for s in segs for w in s.words]
    heard_words = [w for w in heard_words if w]
    cover = line_coverage(lines, heard_words, accept)
    unheard = [dict(line=l, ratio=round(r, 2)) for l, r in cover if r < HEARD_MIN]
    json.dump(dict(heard=heard, leaks=hits, unheard=unheard), open(args.out, 'w'), ensure_ascii=False, indent=1)
    for h in hits:
        print(f"LEAK at {h['t']:7.1f}s  {h['word']}  | {h['near']}")
    for u in unheard:
        print(f"NOT HEARD ({u['ratio']:.2f}) | {u['line'][:80]}")
    print(f'[asr_gate] {len(cover) - len(unheard)}/{len(cover)} narration line(s) heard, {len(hits)} leaked word(s) in {args.list}'
          + (f'; watched for: {", ".join(cands) or "nothing (the narration uses them all)"}' if ref_text else ''))
    sys.exit(1 if hits or unheard else 0)


def selftest():
    ref = 'After you sign in, the Today screen lists your classes. Tap attend and grade, then give stars. Quick fill marks everything at once.'
    line = 'Leads from the event are logged in the CRM pipeline, under Event Leads.'
    cases = [
        (line, 'Leads from the event are logged in the CRM pipeline, under Event Leads.', False),
        (line, 'Quickfill marks everything at once. Leads from the event are logged in the CRM pipeline, under Event Leads.', True),
        (line, 'Quick fill marks everything. Leads from the event are logged in the CRM pipeline, under Event Leads.', True),
        (line, 'Fill marks everything at once. Leads from the event are logged in the CRM pipeline, under Event Leads.', True),
        (line, 'Leads from the event are logged in the CRM pipeline.', False),
        (line, 'I would like to eat some fried rice at home.', True),
        ('Quick fill marks everything at once.', 'Quick fill marks everything at once.', False),
        ('Only log it once.', 'Only log it once.', False),
        ('Only log it once.', 'At once. Only log it once.', True),
    ]
    bad = 0
    for text, heard, want in cases:
        leak, sim, b = check_text(text, heard, ref)
        ok = b == want
        bad += not ok
        print('ok  ' if ok else 'WRONG', 'bad' if b else 'pass', f'{sim:.2f}', leak, '|', heard[:60])
    # Without a reference text only similarity decides.
    leak, sim, b = check_text(line, 'Leads from the event are logged.', None)
    ok = b and not leak
    bad += not ok
    print('ok  ' if ok else 'WRONG', 'no-ref truncated line fails on similarity', f'{sim:.2f}')
    # Coverage: the middle line is missing from the transcript.
    heard = norm_words('Welcome to the board. Now press save and see the card appear. That was the tour.', None)
    cov = line_coverage(['Welcome to the board.', 'Open the settings drawer and flip dark mode.', 'Now press save and see the card appear.', 'That was the tour.'], heard)
    flags = [r < HEARD_MIN for _, r in cov]
    ok = flags == [False, True, False, False]
    bad += not ok
    print('ok  ' if ok else 'WRONG', 'coverage flags', flags)
    sys.exit(1 if bad else 0)


if __name__ == '__main__':
    ap = argparse.ArgumentParser()
    ap.add_argument('cmd', choices=['check', 'trim', 'video', 'selftest'])
    ap.add_argument('list', nargs='?')
    ap.add_argument('out', nargs='?')
    ap.add_argument('--ref-text')
    ap.add_argument('--accept')
    ap.add_argument('--model', default='small')
    ap.add_argument('--language', default=os.environ.get('NARRATION_LANG', 'en'))
    ap.add_argument('--narration')
    a = ap.parse_args()
    if a.cmd == 'selftest':
        selftest()
    if not (a.list and a.out):
        sys.exit('usage: asr_gate.py check|trim|video INPUT OUT.json [--ref-text FILE] [--accept FILE] [--narration FILE]')
    ref = open(a.ref_text, encoding='utf-8').read() if a.ref_text else None
    if a.cmd == 'trim' and not ref:
        sys.exit('trim needs --ref-text: it cuts the reference words that leaked into the take')
    acc = json.load(open(a.accept)) if a.accept else None
    if a.cmd == 'video' and not a.narration:
        sys.exit('video needs --narration TEXT.txt (every line the video narrates, one per line)')
    {'check': cmd_check, 'trim': cmd_trim, 'video': cmd_video}[a.cmd](a, ref, acc)
