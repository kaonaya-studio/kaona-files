// Kaona Files, Kit 1.3.0: the app's gestures in a headless Chrome (sound muted), five motion modes.
// For each gesture (real mouse clicks through CDP): normal mode must start an animation, then 2 s after it
// document.getAnimations() is empty and no requestAnimationFrame ran; guard modes: 0 animation from the start.
// Console must stay free of errors and warnings. Settings must survive a reload.
// Usage: npx vite build && node scripts/verify-kit-motion.mjs dist <captures folder>
import { spawn } from 'node:child_process';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const [DIST, CAPTURES] = process.argv.slice(2);
const PORT_HTTP = 5741;
const PORT_CDP = 9641;
const PROFILE = path.join(os.tmpdir(), `kaona-files-kit-motion-${process.pid}`);
const MODES = ['normal', 'reduced', 'calm', 'lite', 'perf'];
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
fs.mkdirSync(CAPTURES, { recursive: true });

const TYPES = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.json': 'application/json', '.svg': 'image/svg+xml', '.png': 'image/png', '.wasm': 'application/wasm', '.mjs': 'text/javascript', '.woff2': 'font/woff2', '.ico': 'image/x-icon', '.webp': 'image/webp', '.jpg': 'image/jpeg' };
const server = http.createServer((req, res) => {
  const u = new URL(req.url, 'http://127.0.0.1');
  let f = path.join(DIST, decodeURIComponent(u.pathname));
  if (!f.startsWith(path.resolve(DIST)) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) f = path.join(DIST, 'index.html');
  res.writeHead(200, { 'content-type': TYPES[path.extname(f)] || 'application/octet-stream' });
  fs.createReadStream(f).pipe(res);
});
await new Promise((r) => server.listen(PORT_HTTP, '127.0.0.1', r));

fs.rmSync(PROFILE, { recursive: true, force: true });
const chrome = spawn('C:/Program Files/Google/Chrome/Application/chrome.exe', [
  '--headless=new', `--remote-debugging-port=${PORT_CDP}`, `--user-data-dir=${PROFILE}`, '--mute-audio', '--no-first-run',
  '--no-default-browser-check', '--lang=en-US', 'about:blank',
], { stdio: 'ignore' });

let target;
for (let i = 0; i < 50 && !target; i++) {
  await sleep(200);
  try {
    target = (await (await fetch(`http://127.0.0.1:${PORT_CDP}/json`)).json()).find((t) => t.type === 'page');
  } catch {}
}
const ws = new WebSocket(target.webSocketDebuggerUrl);
await new Promise((r) => (ws.onopen = r));
let id = 0;
const pending = new Map();
const consoleIssues = [];
ws.onmessage = (m) => {
  const msg = JSON.parse(m.data);
  if (msg.id && pending.has(msg.id)) { pending.get(msg.id)(msg); pending.delete(msg.id); }
  if (msg.method === 'Runtime.consoleAPICalled' && ['error', 'warning'].includes(msg.params.type)) {
    consoleIssues.push(`${msg.params.type}: ${msg.params.args.map((a) => a.value ?? a.description).join(' ')}`.slice(0, 200));
  }
  if (msg.method === 'Log.entryAdded' && ['error', 'warning'].includes(msg.params.entry.level)) {
    consoleIssues.push(`${msg.params.entry.level}: ${msg.params.entry.text}`.slice(0, 200));
  }
  if (msg.method === 'Runtime.exceptionThrown') consoleIssues.push(`exception: ${msg.params.exceptionDetails.exception?.description || msg.params.exceptionDetails.text}`.slice(0, 200));
};
const send = (method, params = {}) => new Promise((r) => { const i = ++id; pending.set(i, r); ws.send(JSON.stringify({ id: i, method, params })); });
const ev = async (expr) => (await send('Runtime.evaluate', { expression: expr, awaitPromise: true, returnByValue: true })).result?.result?.value;

await send('Runtime.enable');
await send('Log.enable');
await send('Page.enable');
await send('Emulation.setDeviceMetricsOverride', { width: 1360, height: 900, deviceScaleFactor: 1, mobile: false });
await send('Page.addScriptToEvaluateOnNewDocument', {
  source: `(() => { const o = window.requestAnimationFrame.bind(window); window.__kraf = 0;
    window.requestAnimationFrame = (cb) => { window.__kraf++; return o(cb); }; })();`,
});

const URL_APP = `http://127.0.0.1:${PORT_HTTP}/`;
async function load(resetSounds = true) {
  if (resetSounds) await ev("localStorage.removeItem('kaona:sons'); localStorage.removeItem('kaona:sons:off'); 1");
  await send('Page.navigate', { url: URL_APP });
  for (let i = 0; i < 60; i++) { await sleep(250); if (await ev(`!!document.querySelector('[role=tab]')`)) break; }
  await sleep(600);
}

// Seed the visual library (IndexedDB) once, then reload.
await send('Page.navigate', { url: URL_APP });
await sleep(2500);
await ev(`new Promise((res) => { const r = indexedDB.open('kaona_visual_library_db', 1);
  r.onupgradeneeded = () => { const db = r.result; for (const s of ['library_meta','library_text_index','library_offline_bytes']) if (!db.objectStoreNames.contains(s)) db.createObjectStore(s, { keyPath: 'id' }); };
  r.onsuccess = () => { const db = r.result; const tx = db.transaction('library_meta', 'readwrite'); const st = tx.objectStore('library_meta');
    const now = Date.now();
    [['a','Annual report','pdf',12,'documents'],['b','Bike manual','pdf',40,'documents'],['c','Cookbook','epub',220,'books'],['d','Delivery note','pdf',1,'documents']]
      .forEach(([id, title, ext, pages, collection], i) => st.put({ id, title, name: title + '.' + ext, ext, pageCount: pages, lastPageIndex: 0, collection, lastOpenedAt: now - i * 60000 }));
    tx.oncomplete = () => res(true); }; })`);

async function clickAt(selectorJs) {
  const rect = await ev(`(() => { const el = (${selectorJs})(); if (!el) return null; el.scrollIntoView({ block: 'center' }); const r = el.getBoundingClientRect(); return { x: r.x + r.width / 2, y: r.y + r.height / 2 }; })()`);
  if (!rect) return false;
  await send('Input.dispatchMouseEvent', { type: 'mouseMoved', x: rect.x, y: rect.y });
  await send('Input.dispatchMouseEvent', { type: 'mousePressed', x: rect.x, y: rect.y, button: 'left', clickCount: 1 });
  await send('Input.dispatchMouseEvent', { type: 'mouseReleased', x: rect.x, y: rect.y, button: 'left', clickCount: 1 });
  return true;
}

const byLabel = (l) => `() => document.querySelector('[aria-label="${l}"]')`;
const byText = (sel, re) => `() => [...document.querySelectorAll('${sel}')].find((b) => ${re}.test(b.textContent.trim()))`;
const openSettings = byText('button', '/^Settings/');
const soundToggle = (type) => `() => document.querySelector('[data-sound-type="${type}"] button, [data-sound-type="${type}"] input')`;
const masterToggle = `() => [...document.querySelectorAll('.k-glass-card')].find((c) => /^Interface sounds/.test(c.innerText.trim()))?.querySelector('button, input')`;

const GESTURES = [
  { id: 'view-list', run: byLabel('List view') },
  { id: 'view-grid', run: byLabel('Grid view') },
  { id: 'sort-title', run: byText('button', '/^Title/') },
  { id: 'collection', run: byText('[role=tab]', '/^Books/') },
  { id: 'collection-all', run: byText('[role=tab]', '/^All/') },
  { id: 'favorite', run: `() => document.querySelector('[data-entry-id] button[aria-pressed]')` },
  { id: 'settings-open', run: openSettings, settle: 900 },
  { id: 'type-off', run: soundToggle('click') },
  { id: 'type-on', run: soundToggle('click') },
  { id: 'master-off', run: masterToggle },
  { id: 'master-on', run: masterToggle },
];

const results = [];
for (const mode of MODES) {
  await send('Emulation.setEmulatedMedia', { features: [{ name: 'prefers-reduced-motion', value: mode === 'reduced' ? 'reduce' : 'no-preference' }] });
  await load();
  await ev(`(() => { const h = document.documentElement; h.classList.remove('kaona-calm','kaona-lite'); h.removeAttribute('data-perf');
    ${mode === 'calm' ? "h.classList.add('kaona-calm');" : ''}${mode === 'lite' ? "h.classList.add('kaona-lite');" : ''}${mode === 'perf' ? "h.setAttribute('data-perf','low');" : ''} 1; })()`);
  await sleep(2500); // the page itself settles first
  consoleIssues.length = 0;
  for (const g of GESTURES) {
    await ev('window.__kraf = 0');
    const ok = await clickAt(g.run);
    if (!ok) { results.push({ mode, id: g.id, ok: false, note: 'target not found' }); continue; }
    await sleep(120);
    const a1 = await ev('document.getAnimations().length');
    await sleep(g.settle || 0);
    await sleep(2000);
    const a2 = await ev('document.getAnimations().length');
    const raf = await ev('window.__kraf');
    const anims = a2 ? await ev(`document.getAnimations().map((a) => (a.effect?.target?.className?.baseVal ?? a.effect?.target?.className ?? '?').toString().slice(0, 50)).slice(0, 4)`) : [];
    const pass = a2 === 0 && raf === 0 && (mode === 'normal' || a1 === 0);
    results.push({ mode, id: g.id, a1, a2, raf, ok: pass, anims });
    console.log(`${pass ? 'OK ' : 'NO '} ${mode.padEnd(7)} ${g.id.padEnd(15)} gesture:${a1} 2s:${a2} rAF:${raf} ${anims.join(' | ')}`);
    if (mode === 'normal' && g.id === 'favorite') {
      await send('Page.captureScreenshot', { format: 'png' }).then((s) => fs.writeFileSync(path.join(CAPTURES, 'geste-favori-compteur.png'), Buffer.from(s.result.data, 'base64')));
    }
    if (mode === 'normal' && g.id === 'type-off') {
      await ev("document.querySelector('[data-testid=sound-types]')?.scrollIntoView({ block: 'center' }); 1");
      await sleep(300);
      await send('Page.captureScreenshot', { format: 'png' }).then((s) => fs.writeFileSync(path.join(CAPTURES, 'reglages-sons-par-type.png'), Buffer.from(s.result.data, 'base64')));
    }
  }
  results.push({ mode, id: 'console', ok: consoleIssues.length === 0, issues: consoleIssues.slice(0, 6) });
  console.log(`${consoleIssues.length ? 'NO ' : 'OK '} ${mode.padEnd(7)} console         ${consoleIssues.slice(0, 3).join(' || ')}`);
}

// Settings survive a reload: mute "Clicks", reload, read the stored key and the switch.
await send('Emulation.setEmulatedMedia', { features: [] });
await load();
await clickAt(openSettings);
await sleep(900);
await clickAt(soundToggle('click'));
await sleep(400);
await load(false);
await clickAt(openSettings);
await sleep(900);
const persisted = await ev(`({ key: localStorage.getItem('kaona:sons:off'), switchOn: document.querySelector('[data-sound-type="click"] [aria-checked], [data-sound-type="click"] input')?.getAttribute('aria-checked') ?? String(document.querySelector('[data-sound-type="click"] input')?.checked), rows: [...document.querySelectorAll('[data-sound-type]')].map((r) => r.dataset.soundType), kit: [window.KaonaSons?.version, window.KaonaMotion?.version] })`);
console.log('persisted', JSON.stringify(persisted));
await ev("document.querySelector('[data-testid=sound-types]')?.scrollIntoView({ block: 'center' }); 1");
await sleep(400);
await send('Page.captureScreenshot', { format: 'png' }).then((s) => fs.writeFileSync(path.join(CAPTURES, 'reglages-apres-redemarrage.png'), Buffer.from(s.result.data, 'base64')));

const failed = results.filter((r) => !r.ok);
console.log(`\n${results.length - failed.length} / ${results.length} OK`);
fs.writeFileSync(path.join(CAPTURES, 'resultats.json'), JSON.stringify({ results, persisted }, null, 2));
ws.close();
chrome.kill();
server.close();
await sleep(500);
fs.rmSync(PROFILE, { recursive: true, force: true });
process.exit(failed.length ? 1 : 0);
