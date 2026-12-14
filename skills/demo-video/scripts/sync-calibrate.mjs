// Calibration of the real-time retiming (lib.mjs overlay marker + retime.py): puts a wall clock on the page and prints the
// time of each cue; compare it with the clock visible in <DEMO_OUT>/cal.wall.mp4. They should agree within about 20 ms.
// Run it once after changing Playwright, Chrome or lib.mjs. Needs no narration and no login.
// usage: node sync-calibrate.mjs [path]      (default: the app's start page)
import * as L from './lib.mjs';
import path from 'node:path';

const { sleep } = L;
const start = process.argv[2] || '/';
const seg = await L.startSegment('cal', { user: null, cine: true });
const { page } = seg;
await page.goto(L.BASE + start, { waitUntil: 'domcontentloaded' });
const stamp = () => page.evaluate((t0) => {
  let d = document.getElementById('__clk');
  if (!d) {
    d = document.createElement('div');
    d.id = '__clk';
    d.style.cssText = 'position:fixed;left:20px;top:20px;z-index:2147483647;font:700 90px monospace;background:#000;color:#0f0;padding:8px';
    document.documentElement.append(d);
  }
  const tick = () => { d.textContent = ((Date.now() - t0) / 1000).toFixed(2); requestAnimationFrame(tick); };
  if (!window.__clkOn) { window.__clkOn = 1; tick(); }
}, seg.t0);
await stamp();
for (let i = 0; i < 8; i++) {
  await L.caption(page, `cue ${i} at ${L.now(seg).toFixed(2)}`);
  seg.cues.push({ start: L.now(seg), wav: '', dur: 1, text: `cue ${i}` });
  await sleep(2500);
  // Navigating mid-run exercises the retiming across a page load.
  if (i === 2 || i === 4) { await page.goto(L.BASE + start, { waitUntil: 'domcontentloaded' }); await stamp(); }
}
console.log('cues', seg.cues.map((c) => c.start.toFixed(2)).join(' '));
await L.endSegment(seg);
const meta = JSON.parse((await import('node:fs')).readFileSync(path.join(L.OUT, 'cal.cues.json'), 'utf8'));
L.retimeSegment('cal', meta);
console.log(`Compare the cue times above with the clock in ${path.join(L.OUT, 'cal.wall.mp4')}`);
process.exit(0);
