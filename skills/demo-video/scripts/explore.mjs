// Opens a page and prints what a recording script can aim at: title, headings, buttons, links, form fields (with their
// accessible names) and dialogs, then saves a screenshot. Read this text first and take screenshots only when needed.
// usage: node explore.mjs </path> [screenshot-name] [user] [width] [height]
import { startSegment, sleep, OUT, BASE } from './lib.mjs';
import path from 'node:path';

const [,, url = '/', shot = 'explore', user, w, h] = process.argv;
const seg = await startSegment('explore', { ...(user ? { user } : {}), ...(w ? { width: +w, height: +h || 900, mobile: +w < 700 } : {}) });
const { page } = seg;
await page.goto(BASE + url, { waitUntil: 'domcontentloaded' });
// Not networkidle: apps that poll never go idle.
await sleep(2500);
const info = await page.evaluate(() => {
  const vis = (e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0; };
  const name = (e) => (e.getAttribute('aria-label') || e.innerText || e.getAttribute('title') || e.getAttribute('placeholder') || e.value || '').trim().replace(/\s+/g, ' ').slice(0, 60);
  const list = (sel) => [...document.querySelectorAll(sel)].filter(vis).map((e) => name(e)).filter(Boolean);
  const fields = [...document.querySelectorAll('input,select,textarea')].filter(vis).map((e) => ({
    tag: e.tagName.toLowerCase(), type: e.type, name: e.name, id: e.id,
    label: e.labels?.[0]?.innerText?.trim() || e.getAttribute('aria-label') || e.placeholder || '',
  }));
  return {
    headings: list('h1,h2,h3'),
    buttons: list('button,[role=button]'),
    links: list('a[href]'),
    fields,
    dialogs: [...document.querySelectorAll('[role=dialog],dialog')].map((e) => ({ role: e.getAttribute('role'), width: Math.round(e.getBoundingClientRect().width), name: name(e) })),
  };
});
console.log(await page.title(), page.url());
console.log(JSON.stringify(info, null, 1));
await page.screenshot({ path: path.join(OUT, `${shot}.png`) });
console.log(`screenshot: ${path.join(OUT, `${shot}.png`)}`);
await seg.context.close();
await seg.browser.close();
process.exit(0);
