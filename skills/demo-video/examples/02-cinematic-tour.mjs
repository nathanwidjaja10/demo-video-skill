// Example 2: the cinematic camera. Zoom, highlight ring with a label, a chapter card, and a wait that is cut from the video.
//
//   CINE=1 node skills/demo-video/examples/02-cinematic-tour.mjs          (cine: true below does the same)
//
// What to notice:
//   - chapterNow() inside the FIRST scene: everything before the first narration line is trimmed from the video, so an
//     opening chapter card placed before scene 1 would never be seen.
//   - box() finds the real dialog box. In many apps role="dialog" is a full-screen backdrop, and focus() on it would not zoom.
//   - waitCut() wraps waits caused by the server or an animation; renderSegment removes them from the video.
//   - wide() returns to the full screen before something that positions itself in viewport coordinates (popovers, menus).
import * as L from '../scripts/lib.mjs';
import { cinematic as N } from './narration.mjs';

const { scene, smoothClick, typeInto, sleep, point, focus, wide, ringOn, box, waitCut, chapterNow, reveal, dur } = L;

L.requireNarration(Object.values(N));

const seg = await L.startSegment('cinematic-tour', { cine: true });
const { page } = seg;
await page.goto(L.BASE + '/', { waitUntil: 'domcontentloaded' });
await page.getByRole('heading', { name: 'In progress' }).waitFor();
await sleep(1200);

await scene(seg, [N['1.1'], N['1.2']], async () => {
  await chapterNow(page, '01 · THE BOARD', 'Three columns');
  await reveal(page);
  // dur() gives the length of a sentence's audio, to time camera moves inside a multi-sentence scene.
  await sleep(Math.max(0, (dur(N['1.1']) - 3.5) * 1000));
  await point(page, page.locator('section.col').first(), { label: 'To do', fill: 0.4, max: 1.4 });
  await wide(page);
});

await scene(seg, [N['2.1'], N['2.2']], async () => {
  await smoothClick(page, page.getByRole('button', { name: 'New task' }));
  const dialog = page.getByRole('dialog', { name: 'New task' });
  await dialog.waitFor();
  await wide(page);
  await focus(page, await box(page, dialog.getByText('Title', { exact: true })), { fill: 0.9, max: 1.5 });
  await ringOn(page, dialog.getByLabel('Title'), { label: 'Required' });
  await typeInto(page, dialog.getByLabel('Title'), 'Zoom in on the details');
  await point(page, dialog.getByText('Medium', { exact: true }), { zoom: false, label: 'Priority' });
  await smoothClick(page, dialog.getByText('Low', { exact: true }));
  await smoothClick(page, page.getByRole('button', { name: 'Create task' }));
  // The toast slides in and out on its own timing; that wait does not belong in the video.
  await waitCut(seg, () => page.getByText('Task created').first().waitFor({ state: 'detached', timeout: 8000 }));
  await wide(page);
});

await scene(seg, N['3.1'], async () => {
  await smoothClick(page, page.getByRole('button', { name: 'Settings' }));
  const dark = page.getByRole('switch', { name: 'Dark mode' });
  // zoom:false: a fixed-position drawer is anchored to the (transformed) body, so zooming onto it can aim wrong; a ring is enough.
  await point(page, dark, { zoom: false, label: 'Dark mode' });
  await smoothClick(page, dark);
  await sleep(900);
  await wide(page);
});

await L.endSegment(seg);
console.log('mp4:', L.renderSegment('cinematic-tour'));
process.exit(0);
