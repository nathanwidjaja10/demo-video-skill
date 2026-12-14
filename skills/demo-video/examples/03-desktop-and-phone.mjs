// Example 3: two segments (desktop, then a phone-sized window) joined into one video with concatVideos().
//
//   node skills/demo-video/examples/03-desktop-and-phone.mjs          ->  $DEMO_OUT/desktop-and-phone.mp4
//
// A phone segment records at its CSS size (390x844). Recording at 2x does not help: Playwright pads frames to the video size
// instead of scaling them. renderSegment() scales the phone video up to the output height and pads the sides with the brand
// colour. urlPill() shows the page address like a browser bar, since a headless recording has none.
import * as L from '../scripts/lib.mjs';
import { phone as N } from './narration.mjs';

const { scene, smoothClick, sleep } = L;

L.requireNarration(Object.values(N));

// Segment A: desktop, with a title card that is cleared before the first action.
const a = await L.startSegment('dp-desktop');
await a.page.goto(L.BASE + '/', { waitUntil: 'domcontentloaded' });
await a.page.getByRole('heading', { name: 'In progress' }).waitFor();
await sleep(1200);
await scene(a, N['1.1'], async () => {
  await L.titleCard(a.page, 'Taskboard on every screen', 'One board, desktop and phone');
  await sleep(2600);
  await L.clearTitle(a.page);
});
await L.endSegment(a);
const partA = L.renderSegment('dp-desktop');

// Segment B: the same app in a 390x844 phone window.
const b = await L.startSegment('dp-phone', { width: 390, height: 844, mobile: true });
await b.page.goto(L.BASE + '/', { waitUntil: 'domcontentloaded' });
await b.page.getByRole('heading', { name: 'To do' }).waitFor();
await sleep(1200);
await L.urlPill(b.page, true);
await scene(b, N['2.1'], async () => {
  await smoothClick(b.page, b.page.getByRole('button', { name: 'New task' }));
  await b.page.getByRole('dialog', { name: 'New task' }).waitFor();
  await sleep(800);
  await smoothClick(b.page, b.page.getByRole('button', { name: 'Cancel' }));
});
await L.endSegment(b);
const partB = L.renderSegment('dp-phone');

console.log('mp4:', L.concatVideos('desktop-and-phone', [partA, partB]));
process.exit(0);
