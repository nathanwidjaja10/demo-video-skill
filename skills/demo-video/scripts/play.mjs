// Runs a small "steps" file against the live app, for testing locators and timing without recording a whole video.
// usage: node play.mjs steps.mjs [user|none] [width] [height]
// steps.mjs default-exports async ({ seg, page, ...lib }) => { ... }; every export of lib.mjs is passed in.
import path from 'node:path';
import { pathToFileURL } from 'node:url';
import * as lib from './lib.mjs';

const [,, stepsFile, user, w, h] = process.argv;
if (!stepsFile) { console.error('usage: node play.mjs steps.mjs [user|none] [width] [height]'); process.exit(1); }
const seg = await lib.startSegment('play', {
  ...(user === 'none' ? { user: null } : user ? { user } : {}),
  ...(w ? { width: +w, height: +h || 900, mobile: +w < 700 } : {}),
});
try {
  const mod = await import(pathToFileURL(path.resolve(stepsFile)).href);
  await mod.default({ seg, page: seg.page, ...lib });
} catch (e) {
  console.log('ERR', e.message.split('\n').slice(0, 6).join('\n'));
  await seg.page.screenshot({ path: path.join(lib.OUT, 'play-err.png') });
}
await seg.context.close();
await seg.browser.close();
process.exit(0);
