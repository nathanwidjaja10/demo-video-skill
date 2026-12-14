// Cache for pre-generated narration (NARRATOR=elevenlabs). Audio made by a connector, an API or any other tool is saved here
// under the name scene() looks for: <DEMO_OUT>/tts-elevenlabs/<sha1 of the exact line>.<ext>. A connector's content_url
// usually expires after about two hours, so save each take right after it is generated.
//
// usage: node tts.mjs save "<exact narration line>" "<audio url>"     download a take into the cache
//        node tts.mjs put  "<exact narration line>" <audio file>      copy a local .mp3 or .wav into the cache
//        node tts.mjs path "<exact narration line>"                   where that line's audio is (or will be) stored
//        node tts.mjs missing                                         lines the last run asked for but had no audio
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';
import { OUT, ttsPath } from './lib.mjs';

const DIR = path.join(OUT, 'tts-elevenlabs');
const [,, cmd, text, arg] = process.argv;
const seconds = (file) => execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file]).toString().trim();

if (cmd === 'save' && text && arg) {
  const res = await fetch(arg);
  if (!res.ok) throw new Error(`[tts] Download failed ${res.status}; the url may have expired, ask the generator for a fresh one instead of generating again`);
  const file = ttsPath(text, 'elevenlabs');
  fs.mkdirSync(DIR, { recursive: true });
  fs.writeFileSync(file, Buffer.from(await res.arrayBuffer()));
  console.log(`${file} ${seconds(file)}s`);
} else if (cmd === 'put' && text && arg) {
  const ext = path.extname(arg).toLowerCase();
  if (!['.mp3', '.wav'].includes(ext)) throw new Error('[tts] put takes a .mp3 or .wav file');
  const file = ttsPath(text, 'elevenlabs').replace(/\.[^.]+$/, ext);
  fs.mkdirSync(DIR, { recursive: true });
  fs.copyFileSync(arg, file);
  console.log(`${file} ${seconds(file)}s`);
} else if (cmd === 'path' && text) {
  console.log(ttsPath(text, 'elevenlabs'));
} else if (cmd === 'missing') {
  const f = path.join(DIR, 'missing.txt');
  console.log(fs.existsSync(f) ? fs.readFileSync(f, 'utf8') : '');
} else {
  console.error('usage: node tts.mjs save "<line>" "<url>" | put "<line>" <file> | path "<line>" | missing');
  process.exit(1);
}
