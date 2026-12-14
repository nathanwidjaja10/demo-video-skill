// OmniVoice narration (NARRATOR=omnivoice): a local text-to-speech model, so there is no credit or rate limit, only time
// (roughly 20 s to load, then tens of seconds per sentence on a laptop while cloning a reference voice).
// Every line is generated BEFORE the recording, into the file scene() looks for, by one Python process per call.
//
// VOICE CONSENT: this engine clones the voice in OMNIVOICE_REF. Only use a recording of your own voice, or of someone who gave
// you explicit permission. Do not clone voice-library voices (ElevenLabs "professional" clones included), public figures or
// colleagues without asking. Without a reference you can design a voice from a description (OMNIVOICE_INSTRUCT), but it drifts
// between lines, so it is for trying voices, not for a finished video.
//
// usage: node omnivoice.mjs ./narration.mjs        -> every line of the module that has no audio yet, then the content gate
//        node omnivoice.mjs missing                -> the lines the last run listed in tts-omnivoice/missing.txt
//        node omnivoice.mjs verify ./narration.mjs -> the content gate alone, on every line of the module that has audio
//        node omnivoice.mjs redo "<exact line>" [seed] [maxSec] -> one line again, with another seed when its voice drifted;
//                                                  maxSec caps the speech so it still fits a finished video's slot (gate reports only)
//        node omnivoice.mjs trim "<exact line>"    -> cuts leaked reference words off the front of the take (old take is backed up)
// The narration module may export any number of { id: line } objects; every string value is a line (as in chunks.mjs).
//
// Env: OMNIVOICE_PY    Python of the VoiceStudio environment (default ~/.demo-video/voicestudio/.venv/bin/python)
//      OMNIVOICE_REF   reference recording (.wav) to clone; its transcript is the .txt next to it, or OMNIVOICE_REF_TEXT
//      OMNIVOICE_INSTRUCT  voice description, only when there is no reference
//      NARRATION_LANG  language code (default en, or narration.language in the config), OMNIVOICE_SPEED (default 1.0)
//      ASR=off skips the gate (never for a final video), ASR_ROUNDS (default 6), ASR_ACCEPT=<file> (default <DEMO_OUT>/asr-accept.json)
//
// Content gate: after generating, every take is transcribed with Whisper (asr_gate.py) and compared with its line.
// A take fails when it carries words of the reference's last sentence that the line does not contain (OmniVoice sometimes says
// the end of the reference text first) or when the transcript is too far from the line. Failing lines are generated again with
// seeds no earlier round used (the same text and seed always give the same take, and the batch's own tail retries already used
// 7/11/23/31), up to ASR_ROUNDS rounds; the old take is kept in tts-omnivoice/before-regen/. Lines that still fail are listed in
// asr-unresolved.json and the run exits with code 3: listen to them, try `trim`, or accept them with asr-approved.json (a JSON
// array of lines a human judged fine by ear).
import { spawn, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { OUT, ttsPath, WHISPER_PY, cfg } from './lib.mjs';

const VOICE_ID = 'omnivoice';
const REF = process.env.OMNIVOICE_REF || '';
const REF_TEXT = process.env.OMNIVOICE_REF_TEXT || (REF ? REF.replace(/\.wav$/, '.txt') : '');
const INSTRUCT = process.env.OMNIVOICE_INSTRUCT || '';
export const VOICE = {
  language: process.env.NARRATION_LANG || cfg.narration?.language || 'en',
  speed: Number(process.env.OMNIVOICE_SPEED || cfg.narration?.speed || 1.0),
  seed: 7, ref: REF, refText: REF_TEXT,
};
const PY = process.env.OMNIVOICE_PY || path.join(os.homedir(), '.demo-video', 'voicestudio', '.venv', 'bin', 'python');
const HERE = path.dirname(fileURLToPath(import.meta.url));
const DIR = path.join(OUT, `tts-${VOICE_ID}`);
const pathB = (text) => ttsPath(text, VOICE_ID);

// A text-to-speech model reads some written forms badly (codes such as "Q3-A", "v2", abbreviations, slashes). The text it is
// given can spell them out while the caption and the cache name keep the written line. Rules come from the config:
//   "narration": { "pronunciations": [ { "pattern": "\\bAPI\\b", "replace": "A P I" }, { "pattern": "\\bv(\\d+)\\b", "replace": "version $1" } ] }
//   spoken('The v2 API.') -> 'The version 2 A P I.'
export const spoken = (text) => (cfg.narration?.pronunciations || [])
  .reduce((t, r) => t.replace(new RegExp(r.pattern, r.flags || 'g'), r.replace), text);

// Seeds that no earlier take used. The batch's own tail retries use 7/11/23/31, so a regeneration must start elsewhere.
const BATCH_SEEDS = [7, 11, 23, 31];
const FRESH_SEEDS = [101, 131, 163, 197, 229, 263, 293, 331, 367, 401, 433, 463];
const MAX_ROUNDS = Number(process.env.ASR_ROUNDS || 6);
const triedFile = path.join(DIR, 'seeds-tried.json');
const readJson = (f, d) => { try { return JSON.parse(fs.readFileSync(f, 'utf8')); } catch { return d; } };
const tried = readJson(triedFile, {});
const markTried = (text, ...seeds) => { tried[text] = [...new Set([...(tried[text] || []), ...seeds])]; };
const saveTried = () => { fs.mkdirSync(DIR, { recursive: true }); fs.writeFileSync(triedFile, JSON.stringify(tried, null, 1)); };

const [,, cmd, arg2, arg3, arg4] = process.argv;
const moduleLines = async (file) => {
  const mod = await import(pathToFileURL(path.resolve(file)).href);
  const all = Object.values(mod).filter((v) => v && typeof v === 'object').flatMap((o) => Object.values(o)).filter((v) => typeof v === 'string');
  return [...new Set(all)];
};

/** Runs omnivoice_batch.py on [{ text, seed, out, max_sec? }]; resolves to the JSON line of every finished item. */
async function runBatch(items, { seeds } = {}) {
  if (!fs.existsSync(PY)) throw new Error(`[omnivoice] No VoiceStudio Python at ${PY}: install it (references/narration.md) or set OMNIVOICE_PY`);
  // Stop rather than fall back to a designed voice: the lines would no longer sound like the chosen reference.
  if (VOICE.ref) {
    for (const f of [VOICE.ref, VOICE.refText]) if (!fs.existsSync(f)) throw new Error(`[omnivoice] Missing reference file ${f} (OMNIVOICE_REF, and its transcript as .txt or OMNIVOICE_REF_TEXT)`);
  } else if (!INSTRUCT) {
    throw new Error('[omnivoice] Set OMNIVOICE_REF to a recording you may clone, or OMNIVOICE_INSTRUCT to design a voice (it drifts between lines)');
  }
  fs.mkdirSync(DIR, { recursive: true });
  const job = path.join(DIR, `job-${Date.now()}.json`);
  const { language, speed, ref } = VOICE;
  const refJob = ref ? { ref, ref_text: fs.readFileSync(VOICE.refText, 'utf8').trim() } : { instruct: INSTRUCT };
  fs.writeFileSync(job, JSON.stringify({ language, speed, ...refJob, ...(seeds ? { seeds } : {}), items: items.map((i) => ({ ...i, text: spoken(i.text) })) }));
  const byOut = Object.fromEntries(items.map((i) => [i.out, i.text]));
  console.log(`[omnivoice] ${items.length} line(s), about ${Math.ceil((20 + items.length * 20) / 60)}-${Math.ceil((20 + items.length * 50) / 60)} min, more when endings need other seeds`);
  let done = 0;
  const results = [];
  const child = spawn(PY, [path.join(HERE, 'omnivoice_batch.py'), job], { stdio: ['ignore', 'pipe', 'pipe'] });
  let buf = '';
  child.stdout.on('data', (d) => {
    buf += d;
    for (let i; (i = buf.indexOf('\n')) >= 0; buf = buf.slice(i + 1)) {
      const line = buf.slice(0, i).trim();
      if (!line.startsWith('{')) continue;
      const r = JSON.parse(line);
      results.push(r);
      const text = byOut[r.out];
      // Seconds per 100 characters: OmniVoice sizes the audio from the text, so a value far outside 6 to 10 means a bad take.
      const rate = (r.dur / text.length * 100).toFixed(1);
      // tail: the last 20 ms against the whole line; above -25 dB after every seed means the ending still sounds cut.
      console.log(`${++done}/${items.length} ${r.dur}s (${rate}s/100ch, ${r.sec}s) seed ${r.seed} tail ${r.tail}dB${r.takes > 1 ? ` ${r.takes} takes` : ''}${r.tail > -25 ? ' CLIPPED' : ''} | ${text.slice(0, 60)}`);
    }
  });
  let err = '';
  child.stderr.on('data', (d) => { err += d; });
  const code = await new Promise((r) => child.on('close', r));
  fs.rmSync(job, { force: true });
  if (code !== 0) {
    console.error(err.split('\n').filter((l) => !/Warning|warn\(|Redirects|Flash attention/.test(l)).slice(-15).join('\n'));
    throw new Error(`[omnivoice] Generator exited with ${code} after ${done}/${items.length} line(s)`);
  }
  return results;
}

const hasWhisper = () => spawnSync(WHISPER_PY, ['-c', 'import faster_whisper'], { stdio: 'ignore' }).status === 0;

/** Whisper check of [{ wav, text }] with asr_gate.py; returns the entries with heard, leak, sim and bad. */
function gate(entries, sub = 'check') {
  if (process.env.ASR === 'off') return entries.map((e) => ({ ...e, bad: false, leak: [], sim: 1, heard: '' }));
  if (!hasWhisper()) throw new Error(`[omnivoice] ${WHISPER_PY} has no faster-whisper: install it (node doctor.mjs shows how) or set WHISPER_PY. ASR=off skips the gate, never for a final video`);
  const list = path.join(DIR, `gate-in-${Date.now()}.json`);
  const out = path.join(DIR, `gate-out-${Date.now()}.json`);
  fs.writeFileSync(list, JSON.stringify(entries));
  const accept = process.env.ASR_ACCEPT || path.join(OUT, 'asr-accept.json');
  const r = spawnSync(WHISPER_PY, [path.join(HERE, 'asr_gate.py'), sub, list, out, '--language', VOICE.language, ...(VOICE.ref ? ['--ref-text', VOICE.refText] : []), ...(fs.existsSync(accept) ? ['--accept', accept] : [])], { stdio: ['ignore', 'inherit', 'inherit'] });
  if (r.status !== 0) throw new Error(`[omnivoice] asr_gate.py ${sub} failed with ${r.status}`);
  const res = JSON.parse(fs.readFileSync(out, 'utf8'));
  fs.rmSync(list, { force: true });
  fs.rmSync(out, { force: true });
  return res;
}

/** Gate on the cached takes of `texts`; regenerates failing lines with fresh seeds when rounds > 0. Resolves to the lines still failing. */
async function settle(texts, rounds) {
  const approved = new Set(readJson(path.join(DIR, 'asr-approved.json'), []));
  const check = texts.filter((t) => !approved.has(t) && fs.existsSync(pathB(t)));
  if (!check.length) return [];
  console.log(`[omnivoice] content gate: ${check.length} line(s)${approved.size ? `, ${approved.size} approved by ear` : ''}`);
  const first = gate(check.map((text) => ({ wav: pathB(text), text })));
  const origin = Object.fromEntries(first.map((r) => [r.text, { leak: r.leak.length > 0, sim: r.sim }]));   // the take in the cache now
  let failing = first.filter((r) => r.bad);
  const best = {};   // text -> the best take of a round that carried no leak
  const backup = path.join(DIR, 'before-regen');
  for (let round = 1; round <= rounds && failing.length; round++) {
    console.log(`[omnivoice] round ${round}/${rounds}: ${failing.length} line(s) failed the gate, regenerating with new seeds`);
    const tmp = path.join(DIR, `regen-r${round}`);
    fs.mkdirSync(tmp, { recursive: true });
    const items = failing.map((f) => {
      const seed = FRESH_SEEDS.find((s) => !(tried[f.text] || []).includes(s));
      if (seed === undefined) return null;
      markTried(f.text, ...BATCH_SEEDS, seed);
      return { text: f.text, seed, out: path.join(tmp, path.basename(pathB(f.text))) };
    }).filter(Boolean);
    if (!items.length) { console.log('[omnivoice] no unused seed left'); break; }
    saveTried();
    await runBatch(items, { seeds: [] });   // [] = the item's own seed only, no tail retries that would reuse 7/11/23/31
    const res = gate(items.map((i) => ({ wav: i.out, text: i.text })));
    const next = [];
    for (const r of res) {
      const orig = pathB(r.text);
      if (!r.bad) {
        fs.mkdirSync(backup, { recursive: true });
        if (!fs.existsSync(path.join(backup, path.basename(orig)))) fs.copyFileSync(orig, path.join(backup, path.basename(orig)));
        fs.copyFileSync(r.wav, orig);
      } else {
        if (!r.leak.length && (!best[r.text] || r.sim > best[r.text].sim)) best[r.text] = { sim: r.sim, file: r.wav };
        next.push(r);
      }
    }
    // A line the round did not retry (no unused seed) stays in the list.
    failing = [...next, ...failing.filter((f) => !items.some((i) => i.text === f.text))];
  }
  saveTried();
  const unresolved = [];
  for (const f of failing) {
    const orig = pathB(f.text);
    // Never keep a leaking take when a leak-free one exists, even if it only reads a little worse; otherwise swap only for a closer one.
    if (best[f.text] && (origin[f.text].leak || best[f.text].sim > origin[f.text].sim)) {
      fs.mkdirSync(backup, { recursive: true });
      if (!fs.existsSync(path.join(backup, path.basename(orig)))) fs.copyFileSync(orig, path.join(backup, path.basename(orig)));
      fs.copyFileSync(best[f.text].file, orig);
      console.log(`[omnivoice] BEST-KEPT sim ${best[f.text].sim} (below the gate, no leak) | ${f.text.slice(0, 60)}`);
      unresolved.push({ text: f.text, heard: '', sim: best[f.text].sim, leak: [] });
    } else {
      unresolved.push({ text: f.text, heard: f.heard, sim: f.sim, leak: f.leak });
    }
  }
  return unresolved;
}

let texts;
let rounds = MAX_ROUNDS;
if (cmd === 'trim' && arg2) {
  const wav = pathB(arg2);
  if (!fs.existsSync(wav)) throw new Error(`[omnivoice] No take for that line at ${wav}`);
  fs.mkdirSync(path.join(DIR, 'before-regen'), { recursive: true });
  const kept = path.join(DIR, 'before-regen', path.basename(wav));
  if (!fs.existsSync(kept)) fs.copyFileSync(wav, kept);
  const res = gate([{ wav: kept, text: arg2, out: wav }], 'trim');
  console.log(res[0].bad ? '[omnivoice] trimmed take still fails the gate, listen to it' : '[omnivoice] trimmed take passes the gate');
  process.exit(res[0].bad ? 3 : 0);
} else if (cmd === 'verify' && arg2) {
  texts = await moduleLines(arg2);
} else {
  let items;
  if (cmd === 'missing') {
    const f = path.join(DIR, 'missing.txt');
    const lines = fs.existsSync(f) ? [...new Set(fs.readFileSync(f, 'utf8').split('\n').filter(Boolean))] : [];
    items = lines.filter((t) => !fs.existsSync(pathB(t))).map((text) => ({ text, seed: VOICE.seed }));
  } else if (cmd === 'redo' && arg2) {
    items = [{ text: arg2, seed: Number(arg3 || VOICE.seed), ...(arg4 ? { max_sec: Number(arg4) } : {}) }];
    rounds = 0;   // an explicit seed was asked for: report the gate, do not pick other seeds behind the caller's back
  } else if (cmd && cmd !== 'redo') {
    items = (await moduleLines(cmd)).filter((t) => !fs.existsSync(pathB(t))).map((text) => ({ text, seed: VOICE.seed }));
  } else {
    console.error('usage: node omnivoice.mjs <narration module> | missing | verify <module> | redo "<line>" [seed] [maxSec] | trim "<line>"');
    process.exit(1);
  }
  if (!items.length) {
    console.log('[omnivoice] Every line already has audio');
    process.exit(0);
  }
  await runBatch(items.map((i) => ({ ...i, out: pathB(i.text) })));
  for (const i of items) markTried(i.text, ...BATCH_SEEDS, i.seed);
  saveTried();
  // The recording reads the cache, so a later run must not be stopped by lines this batch has since filled in.
  fs.rmSync(path.join(DIR, 'missing.txt'), { force: true });
  texts = items.map((i) => i.text);
}

const unresolved = await settle(texts, rounds);
const report = path.join(DIR, 'asr-unresolved.json');
if (!unresolved.length) {
  fs.rmSync(report, { force: true });
  console.log('[omnivoice] content gate passed');
} else {
  fs.writeFileSync(report, JSON.stringify(unresolved, null, 1));
  console.error(`[omnivoice] ${unresolved.length} line(s) still fail the gate (${report}):`);
  for (const u of unresolved) console.error(`  sim ${u.sim}${u.leak.length ? ` LEAK ${u.leak.join(',')}` : ''} | ${u.text.slice(0, 70)}${u.heard ? `\n      heard: ${u.heard.slice(0, 90)}` : ''}`);
  console.error('[omnivoice] Next: `trim "<line>"` for a leak at the front, or let a human listen and list accepted lines in asr-approved.json');
  process.exit(3);
}
