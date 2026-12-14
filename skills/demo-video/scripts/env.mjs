// Imported first by lib.mjs (and link-ffmpeg.mjs) so it runs before playwright-core reads its environment.
// Keeps the ffmpeg stand-in in a cache of its own instead of the shared Playwright cache, so linking it can never replace
// the real ffmpeg another project relies on. Set PLAYWRIGHT_BROWSERS_PATH yourself to use a different folder.
import os from 'node:os';
import path from 'node:path';

if (!process.env.PLAYWRIGHT_BROWSERS_PATH) process.env.PLAYWRIGHT_BROWSERS_PATH = path.join(os.homedir(), '.demo-video', 'browsers');
export const BROWSERS_PATH = process.env.PLAYWRIGHT_BROWSERS_PATH;
