// Recording harness for narrated web-app demos. One segment = one browser context + one recording + a list of narration cues.
//
// What it gives a recording script: a Playwright context on the system Chrome with a caption bar, a visible cursor with
// click ripples, an optional cinematic camera (zoom, highlight ring, chapter cards), narration that is timed per sentence,
// waits that are cut out of the final video, and a wall-clock correction so audio and picture stay in sync.
//
// Everything app-specific lives in demo.config.json (see templates/demo.config.example.json), never in this file:
// base URL, login, popups to dismiss, selectors to hide, storage to pre-seed, brand colours for the title card.
// Credentials are never stored: the config refers to $DEMO_USER / $DEMO_PASS (or any other env var).
import './env.mjs';
import { chromium } from 'playwright-core';
import { execFileSync } from 'node:child_process';
import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { fileURLToPath } from 'node:url';

export const ROOT = path.dirname(fileURLToPath(import.meta.url));

/** Reads demo.config.json from $DEMO_CONFIG or the current directory; {} when there is none. */
function loadConfig() {
  const file = process.env.DEMO_CONFIG || (fs.existsSync('demo.config.json') ? 'demo.config.json' : null);
  if (!file) return {};
  try {
    return JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (e) {
    throw new Error(`[demo] Cannot read config ${file}: ${e.message}`);
  }
}
export const cfg = loadConfig();

export const BASE = (process.env.DEMO_BASE_URL || cfg.baseUrl || 'http://localhost:8071').replace(/\/$/, '');
// Where recordings, narration caches and mp4 land. Keep it out of the project; copy finished videos by hand.
export const OUT = path.resolve(process.env.DEMO_OUT || cfg.outDir || 'demo-out');
fs.mkdirSync(OUT, { recursive: true });

// Python with numpy (retime.py). Python with faster-whisper (asr_gate.py) can be a different one.
const venvPy = path.join(os.homedir(), '.demo-video', 'venv', 'bin', 'python');
export const DEMO_PY = process.env.DEMO_PY || (fs.existsSync(venvPy) ? venvPy : 'python3');
export const WHISPER_PY = process.env.WHISPER_PY || DEMO_PY;

const VIEWPORT = { width: 1920, height: 1080, ...(cfg.viewport || {}) };
const BRAND = { name: '', accent: '#f5b301', onAccent: '#111827', background: ['#2a2f9e', '#151a66', '#0b1033'], ...(cfg.brand || {}) };
const gradient = (at) => `radial-gradient(ellipse at ${at},${BRAND.background[0]} 0%,${BRAND.background[1]} 45%,${BRAND.background[2]} 100%)`;
const SYNC = cfg.sync !== false && process.env.DEMO_SYNC !== 'off';

// ---------------------------------------------------------------------------------------------------------------------
// Narration engines. NARRATOR (env) or narration.engine (config) picks one; the default is the macOS `say` command.
//   say         audio is made on the spot (macOS only). Voice: NARRATION_VOICE or narration.voice, rate: NARRATION_RATE.
//   elevenlabs  audio is generated BEFORE recording (through a connector or any other tool) and saved with `node tts.mjs`.
//   omnivoice   audio is generated BEFORE recording by a local model with `node omnivoice.mjs`.
// The two cached engines read <OUT>/tts-<engine>/<sha1 of the exact line>.<ext>; a run never generates audio mid-scene, so
// it cannot hit a rate limit or spend credits halfway, and it stops instead of mixing two voices when a line has no audio.
// ---------------------------------------------------------------------------------------------------------------------
const CACHED = {
  elevenlabs: { dir: 'tts-elevenlabs', exts: ['.mp3', '.wav'], label: 'ElevenLabs' },
  omnivoice: { dir: 'tts-omnivoice', exts: ['.wav'], label: 'OmniVoice' },
};
export const NARRATORS = ['say', ...Object.keys(CACHED)];
export const NARRATOR = (process.env.NARRATOR || cfg.narration?.engine || 'say').toLowerCase();
if (!NARRATORS.includes(NARRATOR)) throw new Error(`[demo] Unknown NARRATOR ${NARRATOR}, use ${NARRATORS.join(', ')}`);
export const TTS_DIR = path.join(OUT, CACHED[NARRATOR]?.dir ?? 'tts-say');

/**
 * Where the pre-generated audio for one narration line lives. Keyed by the exact text, so one changed word needs a new take.
 * Returns the existing file when there is one (any supported extension), else the path a new take should be written to.
 */
export function ttsPath(text, narrator = NARRATOR) {
  const c = CACHED[narrator] ?? CACHED.elevenlabs;
  const base = path.join(OUT, c.dir, crypto.createHash('sha1').update(text).digest('hex').slice(0, 16));
  return c.exts.map((e) => base + e).find((f) => fs.existsSync(f)) ?? base + c.exts[0];
}

/** With a cached engine, fails before the browser opens when any line has no audio yet, and lists them in <cache>/missing.txt. */
export function requireNarration(lines) {
  if (!CACHED[NARRATOR]) return;
  const missing = lines.flat().filter((t) => !fs.existsSync(ttsPath(t)));
  if (!missing.length) return;
  fs.mkdirSync(TTS_DIR, { recursive: true });
  fs.writeFileSync(path.join(TTS_DIR, 'missing.txt'), missing.join('\n') + '\n');
  throw new Error(`[demo] ${missing.length} narration line(s) have no ${CACHED[NARRATOR].label} audio, see ${TTS_DIR}/missing.txt`);
}

export const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

// ---------------------------------------------------------------------------------------------------------------------
// Page overlay, injected into every page of the context: caption bar, cursor, click ripple, URL pill, wall-clock marker.
// ---------------------------------------------------------------------------------------------------------------------
const OVERLAY = `
(() => {
  const D = window.__DEMO || {};
  try {
    const put = (store, obj) => { for (const [k, v] of Object.entries(obj || {})) if (store.getItem(k) === null) store.setItem(k, typeof v === 'string' ? v : JSON.stringify(v)); };
    put(localStorage, (D.preseed || {}).local);
    put(sessionStorage, (D.preseed || {}).session);
    if (D.token) localStorage.setItem(D.token.key, D.token.value);
  } catch {}
  // Masks regions that must not be readable (names, emails): sessionStorage '__mask' holds a JSON list of selectors.
  const applyMask = () => {
    let list = [];
    try { list = JSON.parse(sessionStorage.getItem('__mask') || '[]'); } catch {}
    let s = document.getElementById('__demo_mask');
    const host = document.head || document.documentElement;
    if (list.length && !s && host) { s = document.createElement('style'); s.id = '__demo_mask'; host.append(s); }
    if (s) s.textContent = list.length ? list.join(',') + '{filter:blur(14px)!important}' : '';
  };
  applyMask();
  setInterval(applyMask, 100);
  const boot = () => {
    const hide = (D.hide || []).join(',');
    if (hide) {
      const st = document.createElement('style');
      st.textContent = hide + '{display:none!important}';
      (document.head || document.documentElement).append(st);
    }
    const pill = document.createElement('div');
    pill.id = '__demo_url';
    pill.style.cssText = 'position:fixed;left:8px;right:8px;top:8px;z-index:2147483646;background:rgba(15,23,42,.92);color:#e2e8f0;' +
      'font:600 12px/1.3 ui-monospace,Menlo,monospace;padding:6px 10px;border-radius:999px;text-align:center;pointer-events:none;display:none;' +
      'overflow:hidden;white-space:nowrap;text-overflow:ellipsis';
    document.documentElement.append(pill);
    setInterval(() => {
      let on = false;
      try { on = sessionStorage.getItem('__url') === '1'; } catch {}
      pill.style.display = on ? 'block' : 'none';
      if (on) pill.textContent = location.host + location.pathname + location.hash;
    }, 60);
    const mk = () => {
      if (document.getElementById('__demo_cap')) return;
      const bar = document.createElement('div');
      bar.id = '__demo_cap';
      bar.style.cssText = 'position:fixed;left:50%;bottom:18px;transform:translateX(-50%);max-width:88%;z-index:2147483646;' +
        'background:rgba(15,23,42,.88);color:#fff;font:600 17px/1.35 -apple-system,Segoe UI,sans-serif;padding:9px 18px;' +
        'border-radius:10px;text-align:center;pointer-events:none;display:none;box-shadow:0 4px 18px rgba(0,0,0,.35)';
      const dot = document.createElement('div');
      dot.id = '__demo_cursor';
      dot.style.cssText = 'position:fixed;left:-50px;top:-50px;width:18px;height:18px;margin:-9px 0 0 -9px;border-radius:50%;' +
        'background:rgba(239,68,68,.85);border:2px solid #fff;z-index:2147483647;pointer-events:none;box-shadow:0 0 6px rgba(0,0,0,.5)';
      document.documentElement.append(bar, dot);
      // The caption text lives in a ::after rule, not in textContent, so getByText('Save') never matches the caption.
      const cs = document.createElement('style');
      cs.textContent = '#__demo_cap::after{content:attr(data-t)}';
      document.documentElement.append(cs);
      const t = sessionStorage.getItem('__cap');
      if (t) { bar.setAttribute('data-t', t); bar.style.display = 'block'; }
      const pos = sessionStorage.getItem('__cur');
      if (pos) { const [x, y] = pos.split(','); dot.style.left = x + 'px'; dot.style.top = y + 'px'; }
      addEventListener('mousemove', (e) => { dot.style.left = e.clientX + 'px'; dot.style.top = e.clientY + 'px'; try { sessionStorage.setItem('__cur', e.clientX + ',' + e.clientY); } catch {} }, true);
      addEventListener('mousedown', (e) => {
        const r = document.createElement('div');
        r.style.cssText = 'position:fixed;z-index:2147483647;pointer-events:none;border-radius:50%;border:3px solid rgba(239,68,68,.9);' +
          'width:10px;height:10px;left:' + (e.clientX - 5) + 'px;top:' + (e.clientY - 5) + 'px;transition:all .45s ease-out;opacity:1';
        document.documentElement.append(r);
        requestAnimationFrame(() => { r.style.width = '46px'; r.style.height = '46px'; r.style.left = (e.clientX - 23) + 'px'; r.style.top = (e.clientY - 23) + 'px'; r.style.opacity = '0'; });
        setTimeout(() => r.remove(), 600);
      }, true);
    };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mk); else mk();
    // Wall-clock marker. The recorded video runs slower than real time (roughly 10 % on a laptop, more while the page animates),
    // so the low 32 bits of Date.now() are painted into the top 8 px of every frame (34 cells: white, black, then the bits,
    // most significant first). retime.py reads them back, resamples the video to real time and crops the strip away.
    const mkSync = () => {
      if (!D.sync || document.getElementById('__demo_sync')) return;
      const N = 34, H = 8, cw = Math.max(4, Math.floor(innerWidth / N));
      const strip = document.createElement('div');
      strip.id = '__demo_sync';
      strip.style.cssText = 'position:fixed;left:0;top:0;height:' + H + 'px;width:' + (cw * N) + 'px;z-index:2147483647;pointer-events:none;display:flex;background:#000';
      const cells = [];
      for (let i = 0; i < N; i++) { const c = document.createElement('div'); c.style.cssText = 'flex:0 0 ' + cw + 'px;height:' + H + 'px;background:#000'; strip.append(c); cells.push(c); }
      cells[0].style.background = '#fff';
      document.documentElement.append(strip);
      const tick = () => {
        const v = Date.now() % 4294967296;
        for (let i = 0; i < 32; i++) cells[2 + i].style.background = Math.floor(v / Math.pow(2, 31 - i)) % 2 ? '#fff' : '#000';
        requestAnimationFrame(tick);
      };
      tick();
    };
    if (document.readyState === 'loading') document.addEventListener('DOMContentLoaded', mkSync); else mkSync();
  };
  // An init script can run before <html> exists; touching it then throws and silently kills the whole overlay.
  if (document.documentElement) boot(); else new MutationObserver((_, o) => { if (document.documentElement) { o.disconnect(); boot(); } }).observe(document, { childList: true });
})();
`;

// Cinematic camera (cine: true or CINE=1): the page itself is the "screen". The camera is a CSS transform on <body>
// (origin 0 0), so zooming re-renders crisp text instead of upscaling video pixels. Caption, cursor and ring live on <html>,
// outside the transform, because mouse coordinates and the caption must stay in viewport space.
const CINE = `
(() => {
  if (!window.__CINE) return;
  const B = (window.__DEMO || {}).brand || {};
  const ACC = B.accent || '#f5b301';
  const ON = B.onAccent || '#111827';
  const STAGE = (window.__DEMO || {}).stage || '#0b1033';
  const P = 1800;
  const st = { cx: innerWidth / 2, cy: innerHeight / 2, s: 1, rx: 0, ry: 0 };
  const tf = (c) => 'translate(' + innerWidth / 2 + 'px,' + innerHeight / 2 + 'px) perspective(' + P + 'px) rotateX(' + c.rx + 'deg) rotateY(' + c.ry +
    'deg) scale(' + c.s + ') translate(' + (-c.cx) + 'px,' + (-c.cy) + 'px)';
  const ease = 'cubic-bezier(.65,0,.35,1)';
  const paint = (el, c, ms) => {
    if (!el) return;
    el.style.transformOrigin = '0 0';
    el.style.transition = ms ? 'transform ' + ms + 'ms ' + ease + ',clip-path ' + ms + 'ms ' + ease + ',box-shadow ' + ms + 'ms' : 'none';
    el.style.transform = tf(c);
    const card = c.s < 0.999 || c.rx || c.ry;
    el.style.clipPath = card ? 'inset(0 round 18px)' : 'inset(0 round 0px)';
    el.style.boxShadow = card ? '0 50px 140px rgba(0,0,0,.65)' : 'none';
  };
  const ident = () => ({ cx: innerWidth / 2, cy: innerHeight / 2, s: 1, rx: 0, ry: 0 });
  // Pushed right so the chapter title on the left stays readable.
  const tilt = () => ({ cx: innerWidth / 2 - innerWidth * 0.2, cy: innerHeight / 2, s: 0.66, rx: 12, ry: -20 });
  // Local (untransformed) rect of an element inside a camera-moved host.
  const local = (host, el) => {
    const r = el.getBoundingClientRect();
    const m = new DOMMatrix(getComputedStyle(host).transform === 'none' ? undefined : getComputedStyle(host).transform).inverse();
    const a = m.transformPoint(new DOMPoint(r.left, r.top));
    const b = m.transformPoint(new DOMPoint(r.right, r.bottom));
    return { x: a.x, y: a.y, w: b.x - a.x, h: b.y - a.y };
  };
  const frame = (r, { max = 1.6, fill = 0.55, s: fixed } = {}) => {
    const vw = innerWidth, vh = innerHeight;
    const s = fixed || Math.max(1, Math.min(max, (fill * vw) / Math.max(r.w, 1), (fill * vh) / Math.max(r.h, 1)));
    const clamp = (v, lo, hi) => Math.min(Math.max(v, lo), hi);
    return { s, rx: 0, ry: 0, cx: clamp(r.x + r.w / 2, vw / (2 * s), vw - vw / (2 * s)), cy: clamp(r.y + r.h / 2, vh / (2 * s), vh - vh / (2 * s)) };
  };
  let ringEl = null, ringTarget = null, ringHost = null, ringBox = null;
  const loop = () => {
    if (ringEl) {
      let r = null;
      if (ringTarget && ringTarget.isConnected) { const b = ringTarget.getBoundingClientRect(); if (b.width || b.height) r = b; }
      else if (ringBox && ringHost) {
        const m = new DOMMatrix(getComputedStyle(ringHost).transform === 'none' ? undefined : getComputedStyle(ringHost).transform);
        const a = m.transformPoint(new DOMPoint(ringBox.x, ringBox.y)), b = m.transformPoint(new DOMPoint(ringBox.x + ringBox.w, ringBox.y + ringBox.h));
        r = { left: a.x, top: a.y, width: b.x - a.x, height: b.y - a.y };
      }
      if (r) {
        const pad = 7;
        Object.assign(ringEl.style, { display: 'block', left: r.left - pad + 'px', top: r.top - pad + 'px', width: r.width + pad * 2 + 'px', height: r.height + pad * 2 + 'px' });
        const lab = ringEl.firstChild;
        if (lab) lab.style.top = r.top - pad > 46 ? '-38px' : 'calc(100% + 10px)';
      } else ringEl.style.display = 'none';
    }
    requestAnimationFrame(loop);
  };
  requestAnimationFrame(loop);
  const ring = (target, box, host, { label = '', color = ACC, dim = 0.42 } = {}) => {
    unring(true);
    ringTarget = target; ringBox = box; ringHost = host;
    const d = document.createElement('div');
    d.id = '__demo_ring';
    d.style.cssText = 'position:fixed;display:none;z-index:2147483640;pointer-events:none;border-radius:12px;border:3px solid ' + color +
      ';box-shadow:0 0 0 9999px rgba(8,12,40,' + dim + '),0 0 0 6px ' + color + '33,0 0 28px ' + color + 'aa;opacity:0;transform:scale(1.08);' +
      'transition:opacity .35s ease,transform .45s cubic-bezier(.2,.9,.3,1.3)';
    if (label) {
      const l = document.createElement('div');
      l.textContent = label;
      l.style.cssText = 'position:absolute;left:-3px;white-space:nowrap;background:' + color + ';color:' + ON + ';font:800 15px/1 -apple-system,Segoe UI,sans-serif;' +
        'padding:8px 12px;border-radius:8px;box-shadow:0 6px 18px rgba(0,0,0,.35)';
      d.append(l);
    }
    document.documentElement.append(d);
    ringEl = d;
    requestAnimationFrame(() => requestAnimationFrame(() => { d.style.opacity = '1'; d.style.transform = 'scale(1)'; }));
  };
  const unring = (now) => {
    const d = ringEl; ringEl = null; ringTarget = null; ringBox = null;
    if (!d) return;
    if (now) return d.remove();
    d.style.opacity = '0'; setTimeout(() => d.remove(), 400);
  };
  const esc = (s) => String(s).replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
  // Chapter: stage background, tilted screen and a big title while the page loads, cleared by reveal().
  const chapterEl = () => {
    let raw = null;
    try { raw = sessionStorage.getItem('__chap'); } catch {}
    if (!raw) return;
    const { kicker, title } = JSON.parse(raw);
    const d = document.createElement('div');
    d.id = '__demo_chap';
    d.style.cssText = 'position:fixed;inset:0;z-index:2147483630;pointer-events:none;display:flex;flex-direction:column;align-items:flex-start;' +
      'justify-content:center;padding:0 7%;background:radial-gradient(ellipse at 30% 50%,rgba(11,16,51,.55),rgba(11,16,51,.2) 70%);transition:opacity .8s ease';
    d.innerHTML = '<div style="font:800 15px/1 ui-monospace,Menlo,monospace;letter-spacing:.28em;color:' + ACC + ';margin-bottom:16px">' + esc(kicker) +
      '</div><div style="font:800 min(64px,8.5vw)/1.05 -apple-system,Segoe UI,sans-serif;color:#fff;max-width:70%;text-shadow:0 8px 40px rgba(0,0,0,.6)">' + esc(title) + '</div>';
    document.documentElement.append(d);
  };
  const stage = () => {
    const h = document.documentElement;
    h.style.background = STAGE;
    h.style.minHeight = '100vh';
    // A short page would otherwise show the stage colour under its own content once the body is moved as a card.
    document.body.style.minHeight = '100vh';
  };
  window.__cam = {
    set: (c, ms = 1100) => paint(document.body, Object.assign(st, c), ms),
    wide: (ms = 1000) => paint(document.body, Object.assign(st, ident()), ms),
    tilt: () => paint(document.body, Object.assign(st, tilt()), 0),
    focus: (el, o = {}) => {
      if (o.keep) o = { ...o, s: st.s };
      paint(document.body, Object.assign(st, frame(local(document.body, el), o)), o.ms ?? 1100);
    },
    inView: (el) => { const r = el.getBoundingClientRect(); return r.left >= 0 && r.top >= 0 && r.right <= innerWidth && r.bottom <= innerHeight; },
    state: () => ({ ...st }),
    ring: (el, o) => ring(el, null, null, o),
    ringBox: (host, box, o) => ring(null, box, host, o),
    unring: () => unring(false),
    chapter: (kicker, title, ms = 900) => {
      try { sessionStorage.setItem('__chap', JSON.stringify({ kicker, title })); } catch {}
      unring(true);
      chapterEl();
      const c = document.getElementById('__demo_chap');
      if (c) { c.style.opacity = '0'; requestAnimationFrame(() => requestAnimationFrame(() => { c.style.opacity = '1'; })); }
      paint(document.body, Object.assign(st, tilt()), ms);
    },
    reveal: (ms = 1500) => {
      try { sessionStorage.removeItem('__chap'); } catch {}
      const c = document.getElementById('__demo_chap');
      if (c) c.style.opacity = '0';
      setTimeout(() => c && c.remove(), 900);
      paint(document.body, Object.assign(st, ident()), ms);
    },
    still: { paint, frame, tilt, ident },
  };
  const boot = () => {
    stage();
    let chap = false;
    try { chap = !!sessionStorage.getItem('__chap'); } catch {}
    if (chap) { chapterEl(); paint(document.body, Object.assign(st, tilt()), 0); }
  };
  if (document.body) boot(); else document.addEventListener('DOMContentLoaded', boot);
})();
`;

// ---------------------------------------------------------------------------------------------------------------------
// Login. Config shape (all strings may use $ENV_VAR; $DEMO_USER and $DEMO_PASS come from the env or startSegment options):
//   { "type": "none" }
//   { "type": "api",  "endpoint": "/api/login", "method": "POST", "body": { "username": "$DEMO_USER", "password": "$DEMO_PASS" },
//     "onConflict": { "status": 409, "merge": { "force": true } },          // optional: retry with extra body fields
//     "storeToken": { "jsonPath": "token", "localStorageKey": "auth" } }    // optional: for apps that keep a token in storage
//   { "type": "form", "form": { "url": "/login", "user": "input[name=email]", "password": "input[type=password]",
//     "submit": "button[type=submit]", "waitFor": "text=Dashboard" } }
// ---------------------------------------------------------------------------------------------------------------------
function expand(value, vars) {
  if (typeof value === 'string') {
    return value.replace(/\$([A-Z_][A-Z0-9_]*)/g, (_, name) => {
      const v = Object.hasOwn(vars, name) && vars[name] !== undefined ? vars[name] : process.env[name];
      if (v === undefined) throw new Error(`[demo] login config needs $${name}: export ${name}=... (never put credentials in the config file)`);
      return v;
    });
  }
  if (Array.isArray(value)) return value.map((v) => expand(v, vars));
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, expand(v, vars)]));
  return value;
}

const dig = (obj, dotted) => dotted.split('.').reduce((o, k) => (o == null ? o : o[k]), obj);

/** Logs the context in per config. Returns { token } for the storage seed when the config asks for it. */
async function login(context, vars) {
  const L = cfg.login || { type: 'none' };
  if (L.type === 'none' || !L.type) return {};
  if (L.type === 'api') {
    const url = BASE + L.endpoint;
    const send = (body) => context.request.fetch(url, {
      method: L.method || 'POST',
      headers: expand(L.headers || {}, vars),
      data: expand(body, vars),
    });
    let r = await send(L.body || {});
    // Some apps allow one session per account and answer 409 while another is open: retry and sign the other one out.
    if (L.onConflict && r.status() === L.onConflict.status) r = await send({ ...(L.body || {}), ...L.onConflict.merge });
    if (!r.ok()) throw new Error(`[demo] login failed with HTTP ${r.status()} at ${url}`);
    if (L.storeToken) {
      const value = dig(await r.json(), L.storeToken.jsonPath);
      if (!value) throw new Error(`[demo] login response has no ${L.storeToken.jsonPath}`);
      return { token: { key: L.storeToken.localStorageKey, value: String(value) } };
    }
    return {};
  }
  if (L.type === 'form') return { form: true };
  throw new Error(`[demo] Unknown login.type ${L.type}, use none, api or form`);
}

/** Form login, done on the segment's own page after it exists. */
async function formLogin(page, vars) {
  const F = expand(cfg.login.form, vars);
  await page.goto(BASE + F.url, { waitUntil: 'domcontentloaded' });
  await page.locator(F.user).first().fill(vars.DEMO_USER);
  await page.locator(F.password).first().fill(vars.DEMO_PASS);
  await page.locator(F.submit).first().click();
  if (F.waitFor) await page.locator(F.waitFor).first().waitFor({ timeout: 20000 });
  else await page.waitForURL((u) => !u.pathname.startsWith(F.url), { timeout: 20000 });
}

/**
 * Closes any popup listed in dismissOnSight that is on screen right now. The locator handlers registered by startSegment only
 * fire during Playwright's own actionability checks; raw mouse clicks and waits do not trigger them, so scene() and
 * smoothClick() call this first. Cheap when nothing is showing.
 */
export async function dismissNow(page) {
  for (const d of cfg.dismissOnSight || []) {
    if (!(await page.locator(d.when).first().isVisible().catch(() => false))) continue;
    const btn = d.click ? page.locator(d.click).first() : null;
    // A DOM click, not locator.click(): the locator handler may close the popup while a Playwright click is being set up, and
    // that click would then wait 30 s for a button that is already gone.
    if (btn && (await btn.isVisible().catch(() => false))) await btn.evaluate((e) => e.click()).catch(() => {});
    else await page.keyboard.press(d.press || 'Escape');
    await sleep(d.settleMs ?? 400);
  }
}

/**
 * Starts a segment: browser context with video, logged in per demo.config.json. `user` / `password` override $DEMO_USER /
 * $DEMO_PASS for this segment (`user: null` skips login). `cine` turns on the camera (zoom, ring, chapters).
 * `storageState` (from `seg.context.storageState()` of an earlier segment) reuses that segment's session.
 * A phone segment records at its CSS size: Playwright pads screencast frames to recordVideo.size rather than scaling
 * them, so a 2x size would leave the page in the top-left quarter. renderSegment scales the phone video up afterwards.
 */
export async function startSegment(name, {
  user, password, width = VIEWPORT.width, height = VIEWPORT.height, mobile = false,
  cine = process.env.CINE === '1' || cfg.cine === true, storageState,
} = {}) {
  const browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--hide-scrollbars'] });
  const dir = path.join(OUT, name);
  fs.rmSync(dir, { recursive: true, force: true });
  fs.mkdirSync(dir, { recursive: true });
  const phoneUA = 'Mozilla/5.0 (iPhone; CPU iPhone OS 17_5 like Mac OS X) AppleWebKit/605.1.15 (KHTML, like Gecko) Version/17.5 Mobile/15E148 Safari/604.1';
  const context = await browser.newContext({
    viewport: { width, height },
    recordVideo: { dir, size: { width, height } },
    locale: cfg.locale || 'en-US',
    ...(cfg.timezone ? { timezoneId: cfg.timezone } : {}),
    ...(mobile ? { isMobile: true, hasTouch: true, deviceScaleFactor: 1, userAgent: phoneUA } : {}),
    ...(storageState ? { storageState } : {}),
  });
  // Left undefined when not set, so expand() can say which variable is missing instead of sending an empty credential.
  const vars = { DEMO_USER: user ?? process.env.DEMO_USER, DEMO_PASS: password ?? process.env.DEMO_PASS };
  const useLogin = user !== null && !storageState;
  const session = useLogin ? await login(context, vars) : {};
  const demo = {
    brand: BRAND,
    stage: gradient('70% 20%'),
    hide: cfg.hideSelectors || [],
    preseed: cfg.preseedStorage || {},
    sync: SYNC,
    ...(session.token ? { token: session.token } : {}),
  };
  await context.addInitScript(`window.__DEMO = ${JSON.stringify(demo)};`);
  await context.addInitScript(OVERLAY);
  if (cine) {
    await context.addInitScript('window.__CINE = 1;');
    await context.addInitScript(CINE);
  }
  const page = await context.newPage();
  // Popups that can open at any moment (a welcome tour, a cookie notice) are closed whenever they show, not only on the first page.
  // Prefer the popup's own close button over Escape: Escape also closes whatever dialog the scene has open.
  for (const d of cfg.dismissOnSight || []) {
    await page.addLocatorHandler(page.locator(d.when), async () => {
      const btn = d.click ? page.locator(d.click).first() : null;
      if (btn && (await btn.isVisible().catch(() => false))) await btn.evaluate((e) => e.click()).catch(() => {});
      else await page.keyboard.press(d.press || 'Escape');
      await sleep(d.settleMs ?? 400);
    });
  }
  if (useLogin && session.form) await formLogin(page, vars);
  return { name, browser, context, page, dir, t0: Date.now(), cues: [], cuts: [], width, height, cine };
}

export const now = (seg) => (Date.now() - seg.t0) / 1000;

/**
 * Waits for `until` (a save landing, a dialog closing, data being seeded) and cuts that wait out of the rendered video, so a
 * slow server does not stretch the video. renderSegment() moves a cut that would start while a narration line is still
 * playing to the end of that line, so no sentence is clipped. Do navigation and long loads BETWEEN scenes, not inside one.
 *
 * @example await waitCut(seg, () => page.getByText('Saving').waitFor({ state: 'detached' }));
 */
export async function waitCut(seg, until, { pad = 0.3 } = {}) {
  const from = now(seg) + pad;
  await until().catch(() => {});
  seg.cuts.push([from, now(seg) - 0.2]);
}

/**
 * Marks the inner box around `locator` for focus(): its first ancestor at least `minW` px wide, or the last one below a
 * full-screen backdrop. Some apps put role="dialog" on the backdrop itself, so focus(dialog) would not zoom at all.
 * Call it at full screen (after wide()), since sizes are read from the page.
 *
 * @example await focus(page, await box(page, dialog.getByText('New task')), { fill: 0.9, max: 1.7 });
 */
export async function box(page, locator, minW = 99999) {
  await locator.first().evaluate((el, minW) => {
    document.querySelectorAll('[data-demo-box]').forEach((e) => e.removeAttribute('data-demo-box'));
    let e = el;
    while (e.parentElement && e.offsetWidth < minW && e.parentElement.offsetWidth < innerWidth * 0.75) e = e.parentElement;
    e.setAttribute('data-demo-box', '1');
  }, minW);
  return page.locator('[data-demo-box]');
}

/** Sets (or clears, with '') the caption bar. Call caption(page, '') before navigating so an old caption does not sit on a loading screen. */
export async function caption(page, text) {
  await page.evaluate((t) => {
    try { sessionStorage.setItem('__cap', t || ''); } catch {}
    const bar = document.getElementById('__demo_cap');
    if (bar) { bar.setAttribute('data-t', t || ''); bar.style.display = t ? 'block' : 'none'; }
  }, text).catch(() => {});
}

/** Rate for `say` in words per minute. */
const sayRate = () => String(process.env.NARRATION_RATE || cfg.narration?.rate || 178);

/** The macOS voice to use: NARRATION_VOICE, narration.voice, else Samantha when installed, else the system voice. */
function sayVoice() {
  const want = process.env.NARRATION_VOICE || cfg.narration?.voice;
  if (want) return want;
  try {
    const list = execFileSync('say', ['-v', '?']).toString();
    return /^Samantha\s/m.test(list) ? 'Samantha' : null;
  } catch {
    return null;
  }
}

/** The audio file for one narration line: the cached take (elevenlabs, omnivoice) or a fresh `say` take. */
function audioFor(seg, text) {
  if (CACHED[NARRATOR]) {
    // Stop instead of falling back to `say`: one video would then mix two voices and maybe two languages.
    const file = ttsPath(text);
    if (!fs.existsSync(file)) {
      fs.mkdirSync(TTS_DIR, { recursive: true });
      fs.appendFileSync(path.join(TTS_DIR, 'missing.txt'), text + '\n');
      throw new Error(`[demo] No ${CACHED[NARRATOR].label} audio for: ${text}`);
    }
    return file;
  }
  if (process.platform !== 'darwin') {
    throw new Error('[demo] The say engine needs macOS. Use NARRATOR=elevenlabs or omnivoice with pre-generated audio (references/narration.md).');
  }
  // Cached by text, voice and rate, so a dry run and the final run speak the same take and repeated lines cost nothing.
  const voice = sayVoice();
  const key = crypto.createHash('sha1').update(`${voice}|${sayRate()}|${text}`).digest('hex').slice(0, 16);
  const file = path.join(OUT, 'tts-say', `${key}.aiff`);
  if (!fs.existsSync(file)) {
    fs.mkdirSync(path.dirname(file), { recursive: true });
    execFileSync('say', [...(voice ? ['-v', voice] : []), '-r', sayRate(), '-o', file, text]);
  }
  return file;
}

const durationOf = (file) => Number(execFileSync('ffprobe', ['-v', 'error', '-show_entries', 'format=duration', '-of', 'csv=p=0', file]).toString().trim());

/**
 * Narrates `text` while `actions` runs; the scene ends when both are done.
 * `text` may be an array of sentences: each has its own audio file (so a revised sentence is regenerated alone), they play
 * back to back with `gap` seconds between, and the caption follows the sentence being spoken. `cap` overrides the caption.
 */
export async function scene(seg, text, actions, { minHold = 0.6, cap, gap = 0.35 } = {}) {
  const lines = Array.isArray(text) ? text : [text];
  // Make (or look up) every audio file before the clock starts: a `say` take takes a second or two to synthesize, and that
  // time must not be counted as part of the scene.
  const files = lines.map((line) => audioFor(seg, line));
  const start = now(seg);
  let offset = 0;
  const timers = [];
  for (const [i, line] of lines.entries()) {
    const wav = files[i];
    const dur = durationOf(wav);
    seg.cues.push({ start: start + offset, wav, dur, text: line });
    if (offset === 0) await caption(seg.page, cap ?? line);
    else if (cap === undefined) timers.push(setTimeout(() => caption(seg.page, line), offset * 1000));
    offset += dur + gap;
  }
  const total = offset - gap;
  const t = Date.now();
  try {
    await dismissNow(seg.page);
    if (actions) await actions();
  } catch (e) {
    timers.forEach(clearTimeout);
    await seg.page.screenshot({ path: path.join(OUT, `${seg.name}-fail.png`) }).catch(() => {});
    throw e;
  }
  const left = total + minHold - (Date.now() - t) / 1000;
  if (left > 0) await sleep(left * 1000);
}

/** True when the page was opened with the cinematic camera. */
const isCine = (page) => page.evaluate(() => !!window.__cam).catch(() => false);

/**
 * Moves the cursor onto an element and leaves it there, for pointing at something without clicking.
 * With the camera on it also zooms toward the element and rings it (dimming the rest), the way a tutorial editor would:
 * `zoom:false` keeps the current framing, `ring:false` skips the highlight, `label` adds a chip.
 */
export async function point(page, locator, { steps = 18, zoom = true, ring = true, label = '', max = 1.6, fill = 0.55, color } = {}) {
  await centre(locator).catch(() => {});
  await sleep(150);
  if (await isCine(page)) {
    if (zoom) await focus(page, locator, { max, fill });
    else await follow(page, locator);
    if (ring) await ringOn(page, locator, { label, color });
  }
  await smoothMove(page, locator, { steps });
}

/** Zooms the camera so the element fills about `fill` of the screen (never past `max`), then waits for the move. */
export async function focus(page, locator, { max = 1.6, fill = 0.55, ms = 1100, s } = {}) {
  if (!(await isCine(page))) return;
  await locator.evaluate((el, o) => window.__cam.focus(el, o), { max, fill, ms, s }, { timeout: 30000 }).catch(() => {});
  await sleep(ms + 80);
}

/** Pans at the current zoom only when the element is off screen, so a click target is always reachable. */
export async function follow(page, locator, { ms = 800 } = {}) {
  if (!(await isCine(page))) return;
  const moved = await locator.evaluate((el, ms) => {
    if (window.__cam.inView(el)) return false;
    window.__cam.focus(el, { keep: true, ms });
    return true;
  }, ms, { timeout: 30000 }).catch(() => false);
  if (moved) await sleep(ms + 80);
}

/** Back to the full screen. */
export async function wide(page, { ms = 1000 } = {}) {
  if (!(await isCine(page))) return;
  await page.evaluate((ms) => { window.__cam.unring(); window.__cam.wide(ms); }, ms).catch(() => {});
  await sleep(ms + 80);
}

/** Highlights an element with an accent ring that follows it, dims the rest, and shows an optional label chip. */
export async function ringOn(page, locator, { label = '', color } = {}) {
  if (!(await isCine(page))) return;
  await locator.evaluate((el, o) => window.__cam.ring(el, o), { label, color }, { timeout: 30000 }).catch(() => {});
  await sleep(250);
}
export async function unring(page) {
  await page.evaluate(() => window.__cam?.unring()).catch(() => {});
}

/** Call before page.goto: the next page loads as a tilted screen on the stage background under a chapter title. */
export async function chapter(page, kicker, title) {
  await page.evaluate((v) => { try { sessionStorage.setItem('__chap', v); } catch {} }, JSON.stringify({ kicker, title })).catch(() => {});
}

/**
 * Same chapter look without a navigation: the current screen tilts back under the title. Follow with reveal().
 * Everything before the first narration line is cut from the video, so an opening chapter belongs INSIDE the first scene.
 */
export async function chapterNow(page, kicker, title, { ms = 900, hold = 1400 } = {}) {
  if (!(await isCine(page))) return;
  await page.evaluate(({ kicker, title, ms }) => window.__cam.chapter(kicker, title, ms), { kicker, title, ms }).catch(() => {});
  await sleep(ms + hold);
}

/** Seconds of narration audio for one line, to time camera moves inside a multi-sentence scene. */
export function dur(text) {
  return durationOf(audioFor({ name: 'dur', cues: [] }, text));
}

/** Flattens the tilted screen to full screen and fades the chapter title. */
export async function reveal(page, { ms = 1500 } = {}) {
  if (!(await isCine(page))) return;
  await page.evaluate((ms) => window.__cam.reveal(ms), ms).catch(() => {});
  await sleep(ms + 80);
}

/**
 * Shows a still image (for example a screen from another role or a pre-made screenshot) over the recording, with a corner
 * label. With the camera on it floats as a tilted card on the stage background and settles flat; stillFocus() then zooms
 * into a region of it.
 */
export async function stillImage(page, file, label) {
  const data = fs.readFileSync(file).toString('base64');
  await page.evaluate(({ data, label, stage, accent, onAccent }) => {
    document.getElementById('__demo_still')?.remove();
    const cine = !!window.__cam;
    const d = document.createElement('div');
    d.id = '__demo_still';
    d.style.cssText = 'pointer-events:none;position:fixed;inset:0;z-index:2147483635;display:flex;align-items:center;justify-content:center;background:' + (cine ? stage : '#0f172a');
    const tag = document.createElement('div');
    tag.textContent = label;
    tag.style.cssText = 'position:absolute;top:18px;right:18px;background:' + accent + ';color:' + onAccent + ';font:800 16px/1 -apple-system,sans-serif;padding:10px 16px;border-radius:999px;box-shadow:0 4px 14px rgba(0,0,0,.4)';
    d.innerHTML = '<div id="__demo_still_card" style="position:absolute;left:0;top:0;width:100vw;height:100vh;background:#fff">' +
      '<img src="data:image/png;base64,' + data + '" style="width:100%;height:100%;object-fit:contain;display:block"></div>';
    d.append(tag);
    document.documentElement.append(d);
    if (cine) {
      const card = document.getElementById('__demo_still_card');
      const S = window.__cam.still;
      S.paint(card, S.tilt(), 0);
      requestAnimationFrame(() => requestAnimationFrame(() => S.paint(card, { ...S.ident(), s: 0.86 }, 1500)));
    }
  }, { data, label, stage: gradient('70% 20%'), accent: BRAND.accent, onAccent: BRAND.onAccent });
  await sleep(1600);
}

/** Zooms the still card onto a region given in screenshot pixels (`shotWidth` wide, 1920 by default) and rings it. */
export async function stillFocus(page, box, { label = '', max = 1.7, fill = 0.6, ms = 1100, shotWidth = 1920 } = {}) {
  await page.evaluate(({ box, label, max, fill, ms, shotWidth }) => {
    const card = document.getElementById('__demo_still_card');
    if (!card || !window.__cam) return;
    const k = innerWidth / shotWidth;
    const r = { x: box.x * k, y: box.y * k, w: box.w * k, h: box.h * k };
    const S = window.__cam.still;
    S.paint(card, S.frame(r, { max, fill }), ms);
    window.__cam.ringBox(card, r, { label });
  }, { box, label, max, fill, ms, shotWidth });
  await sleep(ms + 80);
}

export async function clearStill(page) {
  await page.evaluate(() => { window.__cam?.unring(); document.getElementById('__demo_still')?.remove(); }).catch(() => {});
}

const centre = (locator) => locator.evaluate((el) => el.scrollIntoView({ block: 'center', inline: 'nearest' }), null, { timeout: 30000 });

/** Moves the cursor to the element like a hand would, then clicks. Centres the element first: one at the very edge counts as visible but the click can miss. */
export async function smoothClick(page, locator, { steps = 18, pause = 250 } = {}) {
  await dismissNow(page);
  await centre(locator).catch(() => {});
  await sleep(150);
  await follow(page, locator);
  const b = await locator.boundingBox();
  if (!b) throw new Error('no box for click');
  const x = b.x + b.width / 2;
  const y = b.y + b.height / 2;
  await page.mouse.move(x, y, { steps });
  await sleep(pause);
  await page.mouse.click(x, y);
  // The ring has done its job once the target is clicked; left on, it would track a button hidden behind a dialog.
  await unring(page);
  await sleep(pause);
}

export async function smoothMove(page, locator, { steps = 18 } = {}) {
  const b = await locator.boundingBox();
  if (!b) return;
  await page.mouse.move(b.x + b.width / 2, b.y + b.height / 2, { steps });
}

/**
 * Types into a field a character at a time (visible typing). Clears the field first: a form that pre-fills from saved
 * data would otherwise get the new text appended to the old.
 */
export async function typeInto(page, locator, text, { delay = 45 } = {}) {
  await smoothClick(page, locator);
  await locator.fill('');
  await locator.pressSequentially(text, { delay });
}

/** Full-screen title card in the brand colours (brand.name is the small line on top). Remove it with clearTitle(). */
export async function titleCard(page, title, sub = '') {
  await page.evaluate(({ title, sub, brand, stage }) => {
    document.getElementById('__demo_title')?.remove();
    const esc = (s) => String(s).replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' }[c]));
    const d = document.createElement('div');
    d.id = '__demo_title';
    d.style.cssText = 'pointer-events:none;position:fixed;inset:0;z-index:2147483638;background:' + stage + ';' +
      'color:#fff;display:flex;flex-direction:column;align-items:center;justify-content:center;gap:16px;font-family:-apple-system,Segoe UI,sans-serif;text-align:center;padding:24px;overflow:hidden';
    const up = (i) => 'opacity:0;transform:translateY(18px);animation:__demoUp .9s cubic-bezier(.2,.8,.2,1) ' + (0.25 + i * 0.35) + 's forwards';
    d.innerHTML = '<style>@keyframes __demoUp{to{opacity:1;transform:none}}@keyframes __demoPush{from{transform:scale(1)}to{transform:scale(1.06)}}</style>' +
      '<div style="display:flex;flex-direction:column;align-items:center;gap:16px;animation:__demoPush 9s linear forwards">' +
      (brand.name ? '<div style="font:800 15px/1 ui-monospace,Menlo,monospace;letter-spacing:.32em;text-transform:uppercase;color:' + brand.accent + ';' + up(0) + '">' + esc(brand.name) + '</div>' : '') +
      '<div style="font-size:48px;font-weight:800;max-width:80%;line-height:1.1;' + up(1) + '">' + esc(title) + '</div>' +
      '<div style="width:64px;height:4px;border-radius:2px;background:' + brand.accent + ';' + up(2) + '"></div>' +
      '<div style="font-size:21px;opacity:.85;max-width:80%;' + up(2) + '">' + esc(sub) + '</div></div>';
    document.documentElement.append(d);
  }, { title, sub, brand: BRAND, stage: gradient('50% 40%') });
}
export async function clearTitle(page, { ms = 700 } = {}) {
  await page.evaluate((ms) => {
    const d = document.getElementById('__demo_title');
    if (!d) return;
    d.style.transition = 'opacity ' + ms + 'ms ease';
    d.style.opacity = '0';
    setTimeout(() => d.remove(), ms + 50);
  }, ms).catch(() => {});
  await sleep(ms);
}

/** Closes the segment and returns the path of the raw recording. Writes <name>.cues.json next to it for renderSegment. */
export async function endSegment(seg) {
  const video = seg.page.video();
  await caption(seg.page, '');
  await seg.context.close();
  const file = await video.path();
  await seg.browser.close();
  const final = path.join(OUT, `${seg.name}.webm`);
  fs.copyFileSync(file, final);
  fs.writeFileSync(path.join(OUT, `${seg.name}.cues.json`), JSON.stringify({ cues: seg.cues, cuts: seg.cuts || [], width: seg.width, height: seg.height, t0: seg.t0, sync: SYNC }, null, 1));
  return final;
}

const STRIP = 8;

/**
 * Resamples a recording to real time with the clock marker painted by the overlay, crops the strip away and writes
 * `<name>.wall.mp4` at the recording's own size, 30 fps, where time 0 is the segment's t0. Returns its path, or null when
 * retime.py cannot run (no Python with numpy): renderSegment then falls back to cropping the strip only.
 */
export function retimeSegment(name, meta) {
  const out = path.join(OUT, `${name}.wall.mp4`);
  try {
    execFileSync(DEMO_PY, [path.join(ROOT, 'retime.py'), path.join(OUT, `${name}.webm`), String(meta.t0), String(meta.width), String(meta.height), out], { stdio: ['ignore', 'inherit', 'inherit'] });
    return out;
  } catch {
    console.warn(`[demo] retime failed with ${DEMO_PY} (needs numpy). Falling back to the raw recording: audio can run ahead of the picture by about 10 %. Set DEMO_PY or run doctor.mjs.`);
    return null;
  }
}

/**
 * Mixes a segment's recording and narration cues into one mp4 (1920x1080 by default, 30 fps, H.264 + AAC), with the waits
 * recorded by waitCut() removed. Also writes `<name>.timeline.json`: each line's start on the final video, for the chapter
 * marks (`at`) of the Remotion wrap. Phone-sized segments are scaled to fit and padded.
 */
export function renderSegment(name, { width = VIEWPORT.width, height = VIEWPORT.height, crf = 23 } = {}) {
  const meta = JSON.parse(fs.readFileSync(path.join(OUT, `${name}.cues.json`), 'utf8'));
  const raw = path.join(OUT, `${name}.webm`);
  let src = raw;
  let stripVf = '';
  if (meta.sync) {
    src = retimeSegment(name, meta);
    if (!src) { src = raw; stripVf = `crop=${meta.width}:${meta.height - STRIP}:0:${STRIP},scale=${meta.width}:${meta.height},`; }
  }
  const trim = Math.max(0, (meta.cues[0]?.start ?? 0) - 0.25);
  const cuts = (meta.cuts || []).map(([a, b]) => {
    const playing = meta.cues.filter((c) => c.start < a).reduce((m, c) => Math.max(m, c.start + c.dur), 0);
    return [Math.max(a, playing + 0.2) - trim, b - trim];
  }).filter(([a, b]) => a > 0 && b - a > 0.5).sort((x, y) => x[0] - y[0]);
  const shift = (t) => t - cuts.filter(([, b]) => b <= t).reduce((n, [a, b]) => n + (b - a), 0);
  const keep = [];
  let from = 0;
  for (const [a, b] of cuts) { keep.push([from, a]); from = b; }
  keep.push([from, null]);
  const pieces = keep.map(([a, b], i) => `[0:v]${stripVf}trim=start=${a.toFixed(3)}${b === null ? '' : `:end=${b.toFixed(3)}`},setpts=PTS-STARTPTS[k${i}]`);
  const head = keep.length > 1 ? `${pieces.join(';')};${keep.map((_, i) => `[k${i}]`).join('')}concat=n=${keep.length}:v=1:a=0,` : `[0:v]${stripVf}`;
  const pad = String(BRAND.background[2]).replace('#', '0x');
  // setsar=1 so segments of different sizes can be joined with concat without "SAR do not match".
  const vf = `${head}scale=${width}:${height}:force_original_aspect_ratio=decrease,pad=${width}:${height}:(ow-iw)/2:(oh-ih)/2:color=${pad},setsar=1,fps=30,format=yuv420p[v]`;
  const inputs = ['-ss', String(trim), '-i', src];
  meta.cues.forEach((c) => inputs.push('-i', c.wav));
  const filters = meta.cues.map((c, i) => {
    const ms = Math.round(shift(c.start - trim) * 1000);
    return `[${i + 1}:a]adelay=${ms}|${ms},volume=1.0[a${i}]`;
  });
  const labels = meta.cues.map((_, i) => `[a${i}]`);
  const fc = [vf, ...filters, `${labels.join('')}amix=inputs=${labels.length}:normalize=0,apad[aout]`].join(';');
  const out = path.join(OUT, `${name}.mp4`);
  execFileSync('ffmpeg', ['-y', '-hide_banner', '-loglevel', 'error', ...inputs, '-filter_complex', fc, '-map', '[v]', '-map', '[aout]',
    '-c:v', 'libx264', '-preset', 'medium', '-crf', String(crf), '-c:a', 'aac', '-b:a', '128k', '-movflags', '+faststart', '-shortest', out]);
  fs.writeFileSync(path.join(OUT, `${name}.timeline.json`), JSON.stringify(meta.cues.map((c) => ({ start: +shift(c.start - trim).toFixed(2), text: c.text })), null, 1));
  return out;
}

/** Scrolls whatever scrolls (many apps use an inner container, so window.scrollTo alone does nothing) back to the top. */
export async function toTop(page) {
  await page.evaluate(() => {
    document.querySelectorAll('*').forEach((e) => { if (e.scrollTop > 0) e.scrollTo({ top: 0, behavior: 'smooth' }); });
    window.scrollTo({ top: 0, behavior: 'smooth' });
  });
}

/** Blurs the given selectors (or nothing, with null) on every page of the context, for data that must not be readable. */
export async function mask(page, selectors) {
  await page.evaluate((v) => { try { sessionStorage.setItem('__mask', JSON.stringify(v || [])); } catch {} }, selectors).catch(() => {});
}

/** Shows the page address in a small pill at the top, like a browser address bar (a headless recording has none). */
export async function urlPill(page, on) {
  await page.evaluate((v) => { try { sessionStorage.setItem('__url', v ? '1' : '0'); } catch {} }, on).catch(() => {});
}

/** Joins finished segment mp4 files into one mp4 (they must share audio and video parameters, which renderSegment guarantees). */
export function concatVideos(name, parts) {
  const args = ['-y', '-hide_banner', '-loglevel', 'error'];
  parts.forEach((p) => args.push('-i', p));
  const n = parts.length;
  const fc = parts.map((_, i) => `[${i}:v][${i}:a]`).join('') + `concat=n=${n}:v=1:a=1[v][a]`;
  const out = path.join(OUT, `${name}.mp4`);
  execFileSync('ffmpeg', [...args, '-filter_complex', fc, '-map', '[v]', '-map', '[a]', '-c:v', 'libx264', '-preset', 'medium', '-crf', '23', '-c:a', 'aac', '-b:a', '128k', '-movflags', '+faststart', out]);
  return out;
}
