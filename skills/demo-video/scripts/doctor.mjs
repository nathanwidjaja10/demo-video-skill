// Checks that this machine can record, narrate and render demo videos, and prints exactly what is missing and how to install it.
// usage: node doctor.mjs            human-readable report, exit code 1 when something REQUIRED is missing
//        node doctor.mjs --json     the same as JSON (for an agent)
// Required: node >= 18, playwright-core, system Chrome, ffmpeg + ffprobe with libx264 and aac, the Playwright ffmpeg link, python3 with numpy
// (the retiming step; without it a video still renders, but audio drifts ahead of the picture by about 10 %).
// Optional: a narration engine (macOS say is built in), faster-whisper for the audio gate, OmniVoice, Remotion dependencies.
import './env.mjs';
import { execFileSync, spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const plat = process.platform;
const asJson = process.argv.includes('--json');
const results = [];
const add = (name, status, detail, fix) => results.push({ name, status, detail, fix });   // status: ok | missing | optional | warn

const run = (cmd, args) => {
  const r = spawnSync(cmd, args, { encoding: 'utf8' });
  return r.error ? null : { code: r.status, out: (r.stdout || '') + (r.stderr || '') };
};
const which = (cmd) => {
  const r = run(plat === 'win32' ? 'where' : 'which', [cmd]);
  return r && r.code === 0 ? r.out.split('\n')[0].trim() : null;
};
const install = { mac: (p) => `brew install ${p}`, linux: (p) => `sudo apt install ${p}`, win: (p) => `winget install ${p}` };
const pm = (formula, apt = formula, winget = formula) => (plat === 'darwin' ? install.mac(formula) : plat === 'win32' ? install.win(winget) : install.linux(apt));

// Node
const major = Number(process.versions.node.split('.')[0]);
add('node >= 18', major >= 18 ? 'ok' : 'missing', `v${process.versions.node}`, 'Install Node 18 or newer from https://nodejs.org');

// playwright-core
const pwDir = path.join(HERE, 'node_modules', 'playwright-core');
add('playwright-core', fs.existsSync(pwDir) ? 'ok' : 'missing', fs.existsSync(pwDir) ? 'installed' : 'not installed', `cd ${HERE} && npm i`);

// System Chrome (Playwright channel "chrome")
const chromePaths = {
  darwin: ['/Applications/Google Chrome.app/Contents/MacOS/Google Chrome'],
  linux: ['/opt/google/chrome/chrome'],
  win32: ['C:\\Program Files\\Google\\Chrome\\Application\\chrome.exe', 'C:\\Program Files (x86)\\Google\\Chrome\\Application\\chrome.exe'],
}[plat] || [];
const chrome = chromePaths.find((p) => fs.existsSync(p));
add('system Google Chrome', chrome ? 'ok' : 'missing', chrome || 'not found', plat === 'darwin' ? 'brew install --cask google-chrome  (or download from google.com/chrome)' : 'Install Google Chrome (not just Chromium): https://www.google.com/chrome');

// ffmpeg / ffprobe
const ffmpeg = which('ffmpeg');
const ffprobe = which('ffprobe');
add('ffmpeg', ffmpeg ? 'ok' : 'missing', ffmpeg || 'not found', pm('ffmpeg'));
add('ffprobe', ffprobe ? 'ok' : 'missing', ffprobe || 'not found (ships with ffmpeg)', pm('ffmpeg'));
if (ffmpeg) {
  const enc = run('ffmpeg', ['-hide_banner', '-encoders'])?.out || '';
  const x264 = /\blibx264\b/.test(enc);
  const aac = /\baac\b/.test(enc);
  add('ffmpeg has libx264 + aac', x264 && aac ? 'ok' : 'missing', `libx264 ${x264 ? 'yes' : 'NO'}, aac ${aac ? 'yes' : 'NO'}`, 'Use a full ffmpeg build (Homebrew, apt and gyan.dev builds include libx264).');
  const filters = run('ffmpeg', ['-hide_banner', '-filters'])?.out || '';
  add('ffmpeg drawtext/subtitles filters', /\bdrawtext\b/.test(filters) ? 'ok' : 'optional',
    /\bdrawtext\b/.test(filters) ? 'present' : 'absent: fine, captions and title cards are drawn inside the page, not by ffmpeg', '');
}

// Playwright ffmpeg link
if (fs.existsSync(pwDir)) {
  const r = run('node', [path.join(HERE, 'link-ffmpeg.mjs'), '--status']);
  const m = r?.out.match(/^(\S+) (\{.*\})/m);
  let linked = false;
  let detail = 'could not read link status';
  if (m) {
    const st = JSON.parse(m[2]);
    linked = st.kind === 'link' && st.to.endsWith('ffmpeg-hq.sh');
    detail = linked ? `${m[1]} -> ffmpeg-hq.sh` : `${m[1]} is ${st.kind}${st.to ? ` (-> ${st.to})` : ''}`;
  }
  add('Playwright ffmpeg link', linked ? 'ok' : 'missing', detail, `node ${path.join(HERE, 'link-ffmpeg.mjs')}`);
}

// say (macOS narration)
if (plat === 'darwin') {
  const say = which('say');
  if (say) {
    const voices = run('say', ['-v', '?'])?.out || '';
    const n = voices.split('\n').filter(Boolean).length;
    add('say (default narration engine)', 'ok', `${n} voices${/^Samantha\s/m.test(voices) ? ', Samantha present' : ''}`, '');
  } else add('say (default narration engine)', 'missing', 'not found', 'say ships with macOS; or use NARRATOR=elevenlabs / omnivoice with pre-generated audio');
} else {
  add('say (default narration engine)', 'optional', `not available on ${plat}: use NARRATOR=elevenlabs or omnivoice (pre-generated audio)`, '');
}

// Python + numpy (retime) and faster-whisper (audio gate)
const venvPy = path.join(os.homedir(), '.demo-video', 'venv', 'bin', 'python');
const demoPy = process.env.DEMO_PY || (fs.existsSync(venvPy) ? venvPy : 'python3');
const whisperPy = process.env.WHISPER_PY || demoPy;
const pyv = run(demoPy, ['--version']);
add('python3', pyv && pyv.code === 0 ? 'ok' : 'missing', pyv ? `${demoPy}: ${pyv.out.trim()}` : `${demoPy} not found`, pm('python'));
if (pyv && pyv.code === 0) {
  const np = run(demoPy, ['-c', 'import numpy; print(numpy.__version__)']);
  add('python numpy (retiming)', np && np.code === 0 ? 'ok' : 'missing', np && np.code === 0 ? `numpy ${np.out.trim()}` : 'not installed',
    'python3 -m venv ~/.demo-video/venv && ~/.demo-video/venv/bin/pip install numpy faster-whisper   (the tools find that venv automatically)');
  const fw = run(whisperPy, ['-c', 'import faster_whisper; print(faster_whisper.__version__)']);
  add('faster-whisper (audio gate)', fw && fw.code === 0 ? 'ok' : 'optional', fw && fw.code === 0 ? `faster-whisper ${fw.out.trim()}` : 'not installed: the audio gate cannot run',
    '~/.demo-video/venv/bin/pip install faster-whisper   (the first run downloads a Whisper model, about 0.5 GB for "small")');
}

// OmniVoice (optional)
const ovPy = process.env.OMNIVOICE_PY || path.join(os.homedir(), '.demo-video', 'voicestudio', '.venv', 'bin', 'python');
if (fs.existsSync(ovPy)) {
  const ov = run(ovPy, ['-c', 'import voicestudio']);
  add('OmniVoice (VoiceStudio venv)', ov && ov.code === 0 ? 'ok' : 'optional', ov && ov.code === 0 ? ovPy : `${ovPy} cannot import voicestudio`, 'See references/narration.md, "OmniVoice".');
  add('OmniVoice reference voice', process.env.OMNIVOICE_REF && fs.existsSync(process.env.OMNIVOICE_REF) ? 'ok' : 'optional',
    process.env.OMNIVOICE_REF || 'OMNIVOICE_REF not set', 'export OMNIVOICE_REF=/path/to/your-voice.wav  (only a voice you may clone; transcript in the .txt next to it)');
} else {
  add('OmniVoice (local voice cloning)', 'optional', 'not installed (only needed for NARRATOR=omnivoice)', 'See references/narration.md, "OmniVoice".');
}

// Remotion (optional)
const rm = path.join(HERE, 'remotion', 'node_modules', 'remotion');
add('Remotion dependencies (intro/outro)', fs.existsSync(rm) ? 'ok' : 'optional', fs.existsSync(rm) ? 'installed' : 'not installed (wrap.sh installs them on first use)',
  `cd ${path.join(HERE, 'remotion')} && npm i   (license: see NOTICE.md; free for individuals and small teams only)`);

// Disk and memory
const outDir = path.resolve(process.env.DEMO_OUT || 'demo-out');
fs.mkdirSync(outDir, { recursive: true });
const df = plat === 'win32' ? null : run('df', ['-k', outDir]);
const freeGb = df ? Number(df.out.trim().split('\n').pop().split(/\s+/)[3]) / 1048576 : null;
if (freeGb !== null && Number.isFinite(freeGb)) {
  add('free disk for recordings', freeGb >= 10 ? 'ok' : freeGb >= 2 ? 'warn' : 'missing', `${freeGb.toFixed(1)} GB free at ${outDir}`, 'A 3-minute 1080p take needs a few GB while rendering (raw recording + retimed copy). Free some space or set DEMO_OUT elsewhere.');
}
const ramGb = os.totalmem() / 2 ** 30;
add('memory', ramGb >= 8 ? 'ok' : 'warn', `${ramGb.toFixed(0)} GB`, 'Under 8 GB: run one heavy process at a time (a recording, a local voice model or a Remotion render, never together).');

// Config
const cfgFile = process.env.DEMO_CONFIG || (fs.existsSync('demo.config.json') ? 'demo.config.json' : null);
add('demo.config.json', cfgFile ? 'ok' : 'optional', cfgFile ? path.resolve(cfgFile) : 'none found: defaults are used (base URL http://localhost:8071, no login)', `cp ${path.join(HERE, '..', 'templates', 'demo.config.example.json')} demo.config.json`);

if (asJson) {
  console.log(JSON.stringify(results, null, 1));
} else {
  const tag = { ok: '[ ok ]', missing: '[MISSING]', optional: '[ opt ]', warn: '[warn]' };
  console.log(`demo-video doctor (${plat} ${os.arch()}, node ${process.versions.node})\n`);
  for (const r of results) {
    console.log(`${tag[r.status].padEnd(10)} ${r.name.padEnd(36)} ${r.detail}`);
    if (r.status !== 'ok' && r.fix) console.log(`${' '.repeat(11)}-> ${r.fix}`);
  }
  const missing = results.filter((r) => r.status === 'missing');
  console.log(`\n${missing.length ? `${missing.length} required item(s) missing.` : 'Everything required is in place.'}`);
  if (plat !== 'darwin') console.log('Note: macOS is the tested platform. Linux and Windows are untested (see README, Platform support).');
}
process.exit(results.some((r) => r.status === 'missing') ? 1 : 0);
