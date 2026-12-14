// Saves several takes at once. stdin: pairs of lines, "<exact narration line>" then "<audio url>", repeated.
// usage: node saveMany.mjs < pairs.txt
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const TTS = path.join(path.dirname(fileURLToPath(import.meta.url)), 'tts.mjs');
const rows = fs.readFileSync(0, 'utf8').split('\n').map((s) => s.trim()).filter(Boolean);
for (let i = 0; i < rows.length; i += 2) {
  console.log(execFileSync('node', [TTS, 'save', rows[i], rows[i + 1]]).toString().trim(), '|', rows[i].slice(0, 40));
}
