import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { categories, scanCleanup, runCleanup, summarizePlan, isSafeTempDir, isLocked, DAY_MS } = require('../electron/cleanup.cjs');

const NOW = Date.UTC(2026, 11, 1, 12);
const old = (p) => fs.utimesSync(p, new Date(NOW - 3 * DAY_MS), new Date(NOW - 3 * DAY_MS));

function put(file, bytes = 10, age = 'old') {
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, Buffer.alloc(bytes));
  if (age === 'old') old(file);
}

function fakeMachine() {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'kaona-clean-'));
  const L = path.join(base, 'Local');
  const temp = path.join(L, 'Temp');
  put(path.join(temp, 'old.tmp'), 100);
  put(path.join(temp, 'oldDir', 'a.log'), 50);
  old(path.join(temp, 'oldDir'));
  put(path.join(temp, 'mixedDir', 'a.log'), 50);
  put(path.join(temp, 'mixedDir', 'fresh.log'), 50, 'new'); // changed today: the folder stays
  put(path.join(temp, 'fresh.tmp'), 70, 'new');
  put(path.join(L, 'CrashDumps', 'app.dmp'), 300, 'new');
  put(path.join(L, 'Google', 'Chrome', 'User Data', 'Default', 'Cache', 'Cache_Data', 'f_0001'), 400);
  put(path.join(L, 'Google', 'Chrome', 'User Data', 'Profile 1', 'Code Cache', 'js', 'x'), 200);
  put(path.join(L, 'Google', 'Chrome', 'User Data', 'Default', 'Bookmarks'), 5); // never touched
  put(path.join(L, 'npm-cache', '_cacache', 'index-v5', 'k'), 30);
  const outside = path.join(base, 'Documents');
  put(path.join(outside, 'keep.txt'), 9);
  return { base, L, temp, outside };
}

const env = (m) => ({ platform: 'win32', tempDir: m.temp, localAppData: m.L, appData: path.join(m.base, 'Roaming') });

test('finds the fixed places only, and nothing on other systems', () => {
  const m = fakeMachine();
  const cats = categories(env(m));
  assert.deepEqual(cats.map((c) => c.id), ['temp', 'crashDumps', 'chrome', 'npm']);
  assert.equal(cats.find((c) => c.id === 'npm').defaultOn, false);
  assert.equal(cats.find((c) => c.id === 'chrome').roots.length, 2);
  assert.deepEqual(categories({ ...env(m), platform: 'darwin' }), []);
});

test('temp items are taken only when nothing inside changed for a day', async () => {
  const m = fakeMachine();
  const cats = categories(env(m));
  const { categories: found, plan } = await scanCleanup(cats, { now: NOW });
  const temp = found.find((c) => c.id === 'temp');
  assert.deepEqual(plan.get('temp').map((i) => path.basename(i.path)).sort(), ['old.tmp', 'oldDir']);
  assert.equal(temp.size, 150);
  assert.equal(found.find((c) => c.id === 'chrome').size, 600);
});

test('cleanup moves the planned items through trash() and nothing else', async () => {
  const m = fakeMachine();
  const bin = path.join(m.base, 'bin');
  fs.mkdirSync(bin);
  const trash = async (p) => fs.renameSync(p, path.join(bin, `${fs.readdirSync(bin).length}-${path.basename(p)}`));
  const cats = categories(env(m));
  const { plan } = await scanCleanup(cats, { now: NOW });
  const res = await runCleanup(cats, plan, ['temp', 'chrome', 'crashDumps'], { trash, now: () => NOW });
  assert.deepEqual(res.map((r) => [r.id, r.moved, r.failed]), [['temp', 2, 0], ['crashDumps', 1, 0], ['chrome', 2, 0]]);
  assert.ok(fs.existsSync(path.join(m.temp, 'fresh.tmp')));
  assert.ok(fs.existsSync(path.join(m.temp, 'mixedDir', 'fresh.log')));
  assert.ok(fs.existsSync(path.join(m.L, 'Google', 'Chrome', 'User Data', 'Default', 'Bookmarks')));
  assert.ok(fs.existsSync(path.join(m.L, 'npm-cache', '_cacache', 'index-v5', 'k')), 'npm was not chosen');
  assert.ok(fs.existsSync(path.join(m.outside, 'keep.txt')));
  assert.equal(fs.readdirSync(bin).length, 5);
});

test('an item that changed after the scan, or a link put in its place, is left alone', async () => {
  const m = fakeMachine();
  const cats = categories(env(m));
  const { plan } = await scanCleanup(cats, { now: NOW });
  fs.writeFileSync(path.join(m.temp, 'oldDir', 'new-since-scan.txt'), 'x'); // recent again
  fs.rmSync(path.join(m.temp, 'old.tmp'));
  fs.symlinkSync(m.outside, path.join(m.temp, 'old.tmp'), 'junction');
  const moved = [];
  const res = await runCleanup(cats, plan, ['temp'], { trash: async (p) => moved.push(p), now: () => NOW });
  assert.deepEqual(moved, []);
  assert.deepEqual([res[0].moved, res[0].failed], [0, 2]);
});

test('a browser that is open is skipped as a whole', async () => {
  const m = fakeMachine();
  const cats = categories(env(m)).map((c) => (c.id === 'chrome' ? { ...c, busy: () => true } : c));
  const { categories: found, plan } = await scanCleanup(cats, { now: NOW });
  assert.equal(found.find((c) => c.id === 'chrome').busy, true);
  const moved = [];
  const res = await runCleanup(cats, plan, ['chrome'], { trash: async (p) => moved.push(p) });
  assert.equal(res[0].skipped, 'busy');
  assert.deepEqual(moved, []);
});

test('isLocked is false for a free file', () => {
  const m = fakeMachine();
  const f = path.join(m.base, 'lockfile');
  fs.writeFileSync(f, '');
  assert.equal(isLocked(f), false);
});

test('the 15 languages have every "Free up space" string', async () => {
  const { CLEANUP_STRINGS, CLEANUP_STRING_KEYS } = await import('../src/i18n/cleanupStrings.ts');
  assert.equal(Object.keys(CLEANUP_STRINGS).length, 15);
  for (const [lang, dict] of Object.entries(CLEANUP_STRINGS)) {
    assert.deepEqual(CLEANUP_STRING_KEYS.filter((k) => !dict[k]), [], lang);
  }
  const ids = ['temp', 'crashDumps', 'errorReports', 'chrome', 'edge', 'brave', 'vivaldi', 'firefox', 'npm', 'pip', 'yarn'];
  for (const id of ids) assert.ok(CLEANUP_STRING_KEYS.includes(id), id);
});

test('an item bigger than the Recycle Bin can hold is left out', async () => {
  const m = fakeMachine();
  const cats = categories(env(m));
  const { categories: found, plan } = await scanCleanup(cats, { now: NOW, maxItemBytes: 300 });
  const chrome = found.find((c) => c.id === 'chrome');
  assert.deepEqual([chrome.items, chrome.tooBig, chrome.size], [1, 1, 200]);
  assert.equal(found.find((c) => c.id === 'crashDumps').items, 1, 'exactly the limit is still taken');
  assert.ok(plan.get('chrome').every((i) => i.size <= 300));
});

// --- TEMP is only an environment variable: it must look like a temp folder.

test('a TEMP that is not a temp folder is never offered', async () => {
  const m = fakeMachine();
  // TEMP pointed at a folder of documents (a work drive, a RAM disk, or the profile when TEMP is not set).
  put(path.join(m.outside, 'these.docx'), 20);
  put(path.join(m.outside, 'Projet client', 'devis.pdf'), 20);
  old(path.join(m.outside, 'Projet client'));
  fs.rmSync(m.temp, { recursive: true });
  const cats = categories({ ...env(m), tempDir: m.outside });
  assert.ok(!cats.some((c) => c.id === 'temp'), 'no temp category at all');
  const { plan } = await scanCleanup(cats, { now: NOW });
  const moved = [];
  await runCleanup(cats, plan, cats.map((c) => c.id), { trash: async (p) => moved.push(p), now: () => NOW });
  assert.ok(moved.every((p) => !p.startsWith(m.outside)), 'nothing of the documents folder goes to the bin');
});

test('isSafeTempDir: name, drive root, and folders it must not hold', () => {
  const root = path.parse(os.tmpdir()).root;
  const home = path.join(root, 'Users', 'kaona');
  const keepOut = [home, path.join(home, 'Documents'), path.join(home, 'AppData', 'Roaming', 'Kaona Files')];
  const ok = (p) => isSafeTempDir(p, keepOut);
  assert.equal(ok(path.join(home, 'AppData', 'Local', 'Temp')), true);
  assert.equal(ok(path.join(home, 'AppData', 'Local', 'Temp', '2')), true, 'numbered session folder');
  assert.equal(ok(path.join(root, 'TMP')), true);
  assert.equal(ok(root), false, 'the root of a drive');
  assert.equal(ok(home), false, 'the profile (Windows answers it when TEMP is not set)');
  assert.equal(ok(path.join(home, 'Documents')), false);
  assert.equal(ok(path.join(root, 'Work')), false, 'not named like a temp folder');
  assert.equal(ok(path.join(root, 'Work', '2')), false);
  assert.equal(ok('Temp'), false, 'relative');
  assert.equal(ok(undefined), false);
  // A folder named Temp that holds the profile is not a temp folder either.
  assert.equal(isSafeTempDir(path.join(root, 'Temp'), [path.join(root, 'temp', 'Users', 'kaona')]), false);
});

test('the confirmation can name the folders and a few items', async () => {
  const m = fakeMachine();
  const cats = categories(env(m));
  const { plan } = await scanCleanup(cats, { now: NOW });
  const lines = summarizePlan(plan, ['temp', 'chrome'], { names: 1 });
  const temp = lines.find((l) => l.dir === m.temp);
  assert.equal(temp.count, 2);
  assert.equal(temp.names.length, 1);
  const caches = lines.filter((l) => l.dir !== m.temp);
  assert.equal(caches.length, 2);
  assert.ok(caches.every((l) => l.count === 1 && l.names.length === 0 && /Cache$/.test(l.dir)));
});
