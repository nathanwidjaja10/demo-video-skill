// Links Playwright's bundled-ffmpeg path to ffmpeg-hq.sh, so recordVideo works without `npx playwright install` and records
// H.264 on all cores instead of single-threaded VP8 (which cannot keep up at 1920x1080).
//
// usage: node link-ffmpeg.mjs            link (refuses to replace a real file or a link that points elsewhere)
//        node link-ffmpeg.mjs --force    replace whatever is there
//        node link-ffmpeg.mjs --status   print the path and what it points to
//        node link-ffmpeg.mjs --unlink   remove the link again
// The cache is $PLAYWRIGHT_BROWSERS_PATH, by default ~/.demo-video/browsers (see env.mjs), never the shared Playwright cache.
import { BROWSERS_PATH } from './env.mjs';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const browsers = JSON.parse(fs.readFileSync(path.join(HERE, 'node_modules/playwright-core/browsers.json'), 'utf8'));
const rev = browsers.browsers.find((b) => b.name === 'ffmpeg').revision;
const cacheRoot = path.resolve(BROWSERS_PATH);
const exe = { darwin: 'ffmpeg-mac', linux: 'ffmpeg-linux', win32: 'ffmpeg-win64.exe' }[process.platform];
if (!exe) throw new Error(`[link-ffmpeg] Unsupported platform ${process.platform}`);
if (process.platform === 'win32') {
  console.error('[link-ffmpeg] Windows is untested: ffmpeg-hq.sh is a bash script. Use WSL, or point PLAYWRIGHT_BROWSERS_PATH at a folder with your own ffmpeg-win64.exe.');
  process.exit(2);
}
const dir = path.join(cacheRoot, `ffmpeg-${rev}`);
const target = path.join(dir, exe);
const source = path.join(HERE, 'ffmpeg-hq.sh');
const mode = process.argv[2];

const state = () => {
  try {
    const st = fs.lstatSync(target);
    return st.isSymbolicLink() ? { kind: 'link', to: fs.readlinkSync(target) } : { kind: 'file', size: st.size };
  } catch {
    return { kind: 'none' };
  }
};

if (mode === '--status') {
  console.log(target, JSON.stringify(state()));
} else if (mode === '--unlink') {
  if (state().kind === 'link') fs.unlinkSync(target);
  console.log(`[link-ffmpeg] removed ${target}`);
} else {
  const s = state();
  if (s.kind === 'link' && path.resolve(dir, s.to) === source) {
    console.log(`[link-ffmpeg] already linked: ${target}`);
  } else if (s.kind !== 'none' && mode !== '--force') {
    console.error(`[link-ffmpeg] ${target} already exists (${JSON.stringify(s)}); not touching it. Re-run with --force to replace it.`);
    process.exit(1);
  } else {
    fs.mkdirSync(dir, { recursive: true });
    fs.rmSync(target, { force: true });
    fs.symlinkSync(source, target);
    console.log(`[link-ffmpeg] ${target} -> ${source}`);
  }
}
