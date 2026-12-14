// Cuts one generated chunk back into one file per narration line.
// usage: node splitChunk.mjs chunk1.json "<audio url>"     (omit the url when <DEMO_OUT>/chunk1.mp3 is already there)
// Downloads the chunk, finds the N-1 longest silences (the break tags between lines) and cuts there, so each line gets its
// own cached file exactly as if it had been generated alone; scene() and per-line revisions keep working.
// Verify the printed numbers before recording: "shortest break used" must be well above "longest unused", and every
// s/100ch value must look like speech (about 5 to 8.5). A deviating number means the cut drifted: discard the chunk and generate it again.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { OUT, ttsPath } from './lib.mjs';

const [,, listFile, url] = process.argv;
if (!listFile) { console.error('usage: node splitChunk.mjs chunk1.json "<audio url>"'); process.exit(1); }
const DIR = path.join(OUT, 'tts-elevenlabs');
const lines = JSON.parse(fs.readFileSync(listFile, 'utf8'));
const src = path.join(OUT, path.basename(listFile, '.json') + '.mp3');
if (url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`[split] Download failed ${res.status}`);
  fs.writeFileSync(src, Buffer.from(await res.arrayBuffer()));
}
const total = Number(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', src]).toString());
const log = spawnSync('ffmpeg', ['-hide_banner', '-i', src, '-af', 'silencedetect=noise=-40dB:d=0.5', '-f', 'null', '-'], { encoding: 'utf8' }).stderr;
const starts = [...log.matchAll(/silence_start: ([\d.]+)/g)].map((m) => +m[1]);
const ends = [...log.matchAll(/silence_end: ([\d.]+)/g)].map((m) => +m[1]);
const silences = starts.map((s, i) => ({ s, e: ends[i] ?? total })).filter((x) => x.s > 0.05 && x.e < total - 0.05);
const byLength = [...silences].sort((a, b) => (b.e - b.s) - (a.e - a.s));
const cuts = byLength.slice(0, lines.length - 1).sort((a, b) => a.s - b.s);
if (cuts.length !== lines.length - 1) throw new Error(`[split] Found ${cuts.length} breaks for ${lines.length} lines`);
const unused = byLength[lines.length - 1];
console.log('shortest break used', Math.min(...cuts.map((c) => c.e - c.s)).toFixed(2), 's; longest unused', unused ? (unused.e - unused.s).toFixed(2) : '-', 's');
fs.mkdirSync(DIR, { recursive: true });
lines.forEach((text, i) => {
  // Keep 0.08 s of the break on each side so no word is clipped.
  const from = i === 0 ? 0 : Math.max(0, cuts[i - 1].e - 0.08);
  const to = i === lines.length - 1 ? total : cuts[i].s + 0.08;
  execFileSync('ffmpeg', ['-y', '-hide_banner', '-loglevel', 'error', '-i', src, '-ss', from.toFixed(3), '-to', to.toFixed(3), '-c:a', 'libmp3lame', '-q:a', '3', ttsPath(text, 'elevenlabs').replace(/\.[^.]+$/, '.mp3')]);
  const rate = (to - from) / text.length * 100;
  console.log(`${String(i + 1).padStart(2)} ${(to - from).toFixed(2)}s ${rate.toFixed(1)}s/100ch | ${text.slice(0, 50)}`);
});
