// Example 1: the smallest useful recording. One segment, four scenes, plain (non-cinematic) mode.
//
// Run the demo app and this script from the repository root:
//   python3 -m http.server 8071 --directory demo-app &
//   export DEMO_CONFIG=$PWD/demo-app/demo.config.json
//   node skills/demo-video/examples/01-quick-tour.mjs         ->  $DEMO_OUT/quick-tour.mp4  (default ./demo-out)
//
// Pattern to copy for your own app:
//   1. requireNarration() first, so a missing audio line stops the run BEFORE a browser opens.
//   2. One startSegment() per video (or per role / device). It logs in per demo.config.json.
//   3. scene(seg, sentences, actions): the narration and the actions run together; the scene lasts as long as the longer one.
//   4. Navigate between scenes (not inside one) and clear the caption first, so an old caption never sits on a loading page.
//   5. endSegment(), renderSegment(), then process.exit(0): a lingering browser handle can keep node alive after the mp4 exists.
import * as L from '../scripts/lib.mjs';
import { quickTour as N } from './narration.mjs';

const { scene, smoothClick, typeInto, sleep } = L;

L.requireNarration(Object.values(N));

const seg = await L.startSegment('quick-tour');
const { page } = seg;

// Not "networkidle": apps that poll never go idle. Wait for the element the first scene talks about instead.
await page.goto(L.BASE + '/', { waitUntil: 'domcontentloaded' });
await page.getByRole('heading', { name: 'In progress' }).waitFor();
await sleep(1200);   // let the app hydrate; a click before that can do nothing

await scene(seg, N['1.1'], async () => {
  // Sweep the cursor across the three columns while the sentence is spoken.
  for (const name of ['To do', 'In progress', 'Done']) {
    await L.point(page, page.getByRole('heading', { name }));
    await sleep(150);
  }
});

await scene(seg, N['2.1'], async () => {
  await smoothClick(page, page.getByRole('button', { name: 'New task' }));
  const dialog = page.getByRole('dialog', { name: 'New task' });
  await dialog.waitFor();
  await typeInto(page, dialog.getByLabel('Title'), 'Record the demo');
  await smoothClick(page, dialog.getByText('High', { exact: true }));
});

await scene(seg, N['3.1'], async () => {
  await smoothClick(page, page.getByRole('button', { name: 'Create task' }));
  await page.getByText('Task created').first().waitFor();
});

await scene(seg, N['4.1'], async () => {
  await smoothClick(page, page.getByRole('button', { name: /Move "Review pricing page copy"/ }));
  await sleep(600);
});

await L.endSegment(seg);
console.log('mp4:', L.renderSegment('quick-tour'));
process.exit(0);
