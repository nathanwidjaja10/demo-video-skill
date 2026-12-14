// Splits the narration lines that still have no audio into chunks, for text-to-speech services that rate-limit by request count.
// usage: node chunks.mjs ./narration.mjs [size=20]
// Writes, per chunk, the prompt (lines joined by a break tag, chunkN.txt) and the ordered line list that splitChunk.mjs
// cuts the audio back into (chunkN.json), into the current directory. The narration module may export any number of
// { id: line } objects; every string value is a line.
// Why: a service that answers 429 "too many requests" counts calls, not characters (a 2,400-character chunk still passes),
// so three calls of twenty lines beat sixty calls of one. See references/narration.md.
import fs from 'node:fs';
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import { ttsPath } from './lib.mjs';

const [,, modPath = './narration.mjs', sizeArg = '20'] = process.argv;
// The break tag is part of the prompt, so it must be one the model understands; the default is the ElevenLabs one.
const BREAK = process.env.TTS_BREAK || '<break time="1.5s" />';
const mod = await import(pathToFileURL(path.resolve(modPath)).href);
const all = Object.values(mod).filter((v) => v && typeof v === 'object').flatMap((o) => Object.values(o)).filter((v) => typeof v === 'string');
const missing = [...new Set(all)].filter((t) => !fs.existsSync(ttsPath(t, 'elevenlabs')));
const size = Number(sizeArg);
const sizes = [];
for (let left = missing.length; left > 0; left -= size) sizes.push(Math.min(size, left));
// Fold a short tail into the previous chunk: fewer generate calls, and the rate limit counts calls.
if (sizes.length > 1 && sizes[sizes.length - 1] < size / 2) sizes[sizes.length - 2] += sizes.pop();
let i = 0;
sizes.forEach((n, k) => {
  const lines = missing.slice(i, i + n); i += n;
  fs.writeFileSync(`chunk${k + 1}.json`, JSON.stringify(lines, null, 1));
  fs.writeFileSync(`chunk${k + 1}.txt`, lines.join(` ${BREAK} `));
  console.log(`chunk${k + 1}: ${lines.length} lines, ${fs.readFileSync(`chunk${k + 1}.txt`, 'utf8').length} chars`);
});
if (!sizes.length) console.log('Every line already has audio');
