import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const zip = require('../electron/zip.cjs');
const { buildZip } = require('./helpers/mkzip.cjs');

const MB = 1024 * 1024;
const work = () => fs.mkdtempSync(path.join(os.tmpdir(), 'kaona-zipsec-'));
const write = (dir, name, entries) => {
  const p = path.join(dir, name);
  fs.writeFileSync(p, buildZip(entries));
  return p;
};
function tree(dir, base = dir, out = []) {
  if (!fs.existsSync(dir)) return out;
  for (const d of fs.readdirSync(dir, { withFileTypes: true })) {
    const p = path.join(dir, d.name);
    assert.equal(d.isSymbolicLink(), false, `no link is ever created (${p})`);
    if (d.isDirectory()) tree(p, base, out);
    else out.push(path.relative(base, p));
  }
  return out;
}

test('zip slip: no entry name writes outside the target folder', async () => {
  const names = [
    '../evil1.txt', '..\\evil2.txt', 'a/../../evil3.txt', '/abs.txt', '\\abs2.txt', 'C:/abs3.txt', 'C:\\abs4.txt', 'C:rel.txt',
    '//server/share/x.txt', '\\\\server\\share\\y.txt', 'ok/normal.txt', 'ads.txt:stream', 'ads2.txt::$DATA', 'trail./x.txt', 'trail /y.txt',
    'CON', 'con.txt', 'sub/NUL.txt', 'COM1', 'LPT9.log', 'aux', '.../x.txt', '. /x.txt', '..', '../',
    'ok/..\u2215evil.txt', 'ok/\uff0e\uff0e/evil-fullwidth.txt', 'a\u0000b.txt', 'ok/desktop.ini', 'ok/x.lnk',
    'dup.txt', 'DUP.TXT', 'dirfile', 'dirfile/inner.txt', `${'x'.repeat(300)}.txt`, '%TEMP%/env.txt', '~/home.txt', 'ok/a.txt ', ' lead.txt',
  ];
  const base = work();
  const dir = path.join(base, 'work');
  fs.mkdirSync(dir);
  const archive = write(dir, 'slip.zip', names.map((name) => ({ name, data: Buffer.from('x'), method: 0 })));
  const target = path.join(dir, 'slip');
  const res = await zip.extractZip(archive, target);
  const root = path.resolve(target) + path.sep;
  for (const w of res.written) assert.ok(path.resolve(w).startsWith(root), w);
  // The whole temp folder of this test: the archive, and files under the target only.
  const outside = tree(base).filter((f) => !f.startsWith(path.join('work', 'slip') + path.sep) && f !== path.join('work', 'slip.zip'));
  assert.deepEqual(outside, []);
  assert.ok(res.written.some((w) => w.endsWith(path.join('ok', 'normal.txt'))), 'ordinary names are still extracted');
  for (const bad of ['../evil1.txt', '/abs.txt', 'C:\\abs4.txt', '\\\\server\\share\\y.txt', 'ads.txt:stream', 'CON', 'sub/NUL.txt']) {
    assert.ok(res.skipped.some((s) => s.name === bad && s.error === 'unsafe-name'), bad);
  }
});

test('archive bomb: entries that share the same data are refused before anything is written', async () => {
  const dir = work();
  // 20 names for one megabyte of zeros (kept small: a regression must not fill the disk).
  const entries = [{ name: 'f0.bin', data: Buffer.alloc(MB), method: 8 }];
  for (let i = 1; i < 20; i += 1) entries.push({ name: `f${i}.bin`, shareWith: 0 });
  const archive = write(dir, 'bomb.zip', entries);
  assert.ok(fs.statSync(archive).size < 8192, 'a few kilobytes on disk');
  assert.equal((await zip.listZip(archive)).length, 20, 'it can still be listed');
  const target = path.join(dir, 'bomb');
  await assert.rejects(zip.extractZip(archive, target), { code: 'zip-overlap' });
  await assert.rejects(zip.planExtraction(archive), { code: 'zip-overlap' });
  assert.equal(fs.existsSync(target), false, 'not even the folder');

  // Partial overlap: the second entry starts inside the data of the first one.
  const two = buildZip([
    { name: 'a.bin', data: crypto.randomBytes(4096), method: 0 },
    { name: 'b.bin', data: Buffer.from('b'), method: 0 },
  ]);
  const cd = two.lastIndexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02]));
  two.writeUInt32LE(100, cd + 42); // central offset of the last entry
  fs.writeFileSync(path.join(dir, 'partial.zip'), two);
  await assert.rejects(zip.extractZip(path.join(dir, 'partial.zip'), path.join(dir, 'partial')), { code: 'zip-overlap' });
});

test('the byte budget is checked on declared sizes, and an entry cannot write more than it declares', async () => {
  const dir = work();
  const archive = write(dir, 'big.zip', [0, 1, 2].map((i) => ({ name: `z${i}.bin`, data: Buffer.alloc(MB), method: 8 })));
  const plan = await zip.planExtraction(archive);
  assert.deepEqual([plan.files, plan.bytes], [3, 3 * MB]);
  assert.ok(plan.packed < 16 * 1024);
  assert.deepEqual(await zip.planExtraction(archive, { names: ['z1.bin'] }).then((p) => [p.files, p.bytes]), [1, MB]);
  await assert.rejects(zip.extractZip(archive, path.join(dir, 'out'), { maxBytes: 2 * MB }), { code: 'too-large' });
  assert.equal(fs.existsSync(path.join(dir, 'out')), false);
  const ok = await zip.extractZip(archive, path.join(dir, 'out'), { maxBytes: plan.bytes });
  assert.equal(ok.written.length, 3);
  assert.equal(ok.stopped, null);

  // Declared 10 bytes, really one megabyte: cut off, and the partial file is removed.
  const lie = write(dir, 'lie.zip', [{ name: 'lie.bin', data: Buffer.alloc(MB), method: 8, declaredSize: 10 }]);
  const res = await zip.extractZip(lie, path.join(dir, 'lie'), { maxBytes: 10 });
  assert.equal(res.written.length, 0);
  assert.equal(res.skipped.length, 1);
  assert.deepEqual(tree(path.join(dir, 'lie')), []);
  await assert.rejects(zip.readEntry(lie, 'lie.bin'));
});

test('warnExtraction: a confirmation for very large, very compressed or very numerous extractions', () => {
  const GB = 1024 * MB;
  assert.equal(zip.warnExtraction({ files: 10, bytes: 50 * MB, packed: 20 * MB }), null);
  assert.equal(zip.warnExtraction({ files: 10, bytes: 100 * MB, packed: 1024 }), null, 'small results are not worth a question');
  assert.equal(zip.warnExtraction({ files: 10, bytes: 3 * GB, packed: 2 * GB }), 'size');
  assert.equal(zip.warnExtraction({ files: 1, bytes: 600 * MB, packed: MB }), 'ratio');
  assert.equal(zip.warnExtraction({ files: 60000, bytes: MB, packed: MB }), 'count');
});

test('extraction can be canceled between two files and in the middle of one', async () => {
  const dir = work();
  const archive = write(dir, 'three.zip', ['a', 'b', 'c'].map((n) => ({ name: `${n}.bin`, data: crypto.randomBytes(1024), method: 0 })));
  let asked = 0;
  // The first file goes through (asked before it and once inside it), the stop comes before the second.
  const between = await zip.extractZip(archive, path.join(dir, 'between'), { shouldStop: () => (asked += 1) > 2 });
  assert.equal(between.stopped, 'canceled');
  assert.equal(between.written.length, 1);
  assert.deepEqual(tree(path.join(dir, 'between')), ['a.bin']);

  const big = write(dir, 'big.zip', [{ name: 'big.bin', data: crypto.randomBytes(4 * MB), method: 0 }]);
  let chunks = 0;
  const middle = await zip.extractZip(big, path.join(dir, 'middle'), { shouldStop: () => (chunks += 1) > 3 });
  assert.equal(middle.stopped, 'canceled');
  assert.deepEqual(middle.written, []);
  assert.deepEqual(tree(path.join(dir, 'middle')), [], 'the file that was being written is removed');
});

test('a full disk stops the extraction instead of failing entry after entry', async (t) => {
  const dir = work();
  const archive = write(dir, 'three.zip', ['a', 'b', 'c', 'd'].map((n) => ({ name: `${n}.bin`, data: Buffer.from(n), method: 0 })));
  const open = fs.promises.open;
  let exclusive = 0;
  t.after(() => {
    fs.promises.open = open;
  });
  fs.promises.open = async (p, flags, ...rest) => {
    if (flags === 'wx' && (exclusive += 1) === 2) throw Object.assign(new Error('no space left on device'), { code: 'ENOSPC' });
    return open(p, flags, ...rest);
  };
  const res = await zip.extractZip(archive, path.join(dir, 'full'));
  assert.equal(res.stopped, 'no-space');
  assert.equal(res.written.length, 1);
  assert.deepEqual(res.skipped, [{ name: 'b.bin', error: 'ENOSPC' }]);
  assert.equal(exclusive, 2, 'the entries after the failure are not attempted');
});

test('a long list of entries is read quickly', async () => {
  const dir = work();
  const archive = write(dir, 'many.zip', Array.from({ length: 20000 }, (_, i) => ({ name: `d/${i}`, data: Buffer.alloc(0), method: 0 })));
  const t = Date.now();
  assert.equal((await zip.listZip(archive)).length, 20000);
  assert.ok(Date.now() - t < 3000);
  await zip.planExtraction(archive); // the overlap check too
  assert.ok(Date.now() - t < 5000);
});

test('the desktop bridge passes the budget and the cancel switch to the extraction', () => {
  const main = fs.readFileSync(new URL('../electron/main.cjs', import.meta.url), 'utf8');
  const handler = main.slice(main.indexOf("ipcMain.handle('kaona:zip-extract'"), main.indexOf("ipcMain.handle('kaona:zip-open-entry'"));
  assert.match(handler, /planExtraction\(/);
  assert.match(handler, /statfs\(/);
  assert.match(handler, /maxBytes: plan\.bytes/);
  assert.match(handler, /shouldStop: \(\) => generation !== zipGeneration/);
  assert.match(main, /ipcMain\.handle\('kaona:zip-cancel'/);
  const preload = fs.readFileSync(new URL('../electron/preload.cjs', import.meta.url), 'utf8');
  assert.match(preload, /zipCancel: \(\) => ipcRenderer\.invoke\('kaona:zip-cancel'\)/);
});

test('the 15 languages have every ZIP string', async () => {
  const mod = await import('../src/i18n/zipStrings.ts');
  const tables = Object.values(mod).find((v) => v && typeof v === 'object' && v.en && v.fr);
  assert.ok(tables, 'the table of languages is exported');
  assert.equal(Object.keys(tables).length, 15);
  for (const [lang, dict] of Object.entries(tables)) {
    for (const key of Object.keys(tables.en)) assert.ok(dict[key], `${lang}.${key}`);
  }
  assert.equal(mod.zipErrorKey('zip-overlap'), 'suspicious');
  assert.equal(mod.zipErrorKey('no-space'), 'noSpace');
});

test('rewriteZip refuses an entry whose compressed size exceeds the file, before allocating it', async () => {
  const dir = work();
  // 1 GB announced by a 100-byte archive: refused at once, and no copy is left behind.
  const src = write(dir, 'liar.epub', [{ name: 'mimetype', data: Buffer.from('application/epub+zip'), method: 0 }, { name: 'big.bin', data: Buffer.from('x'), method: 0, declaredCompressed: 1024 * MB }]);
  const dest = path.join(dir, 'out.epub');
  const t = Date.now();
  await assert.rejects(zip.rewriteZip(src, dest, { first: 'mimetype' }), { code: 'zip-corrupt' });
  assert.ok(Date.now() - t < 2000);
  assert.equal(fs.existsSync(dest), false);
});

test('rewriteZip bounds the inflated size of "mimetype", and still stores a real one', async () => {
  const dir = work();
  const bomb = write(dir, 'bomb.epub', [{ name: 'a.txt', data: Buffer.from('a'), method: 8 }, { name: 'mimetype', data: Buffer.alloc(8 * MB, 0x61), method: 8 }]);
  await assert.rejects(zip.rewriteZip(bomb, path.join(dir, 'bomb-out.epub'), { first: 'mimetype' }), { code: 'zip-corrupt' });
  assert.equal(fs.existsSync(path.join(dir, 'bomb-out.epub')), false);
  const ok = write(dir, 'ok.epub', [{ name: 'a.txt', data: Buffer.from('a'), method: 8 }, { name: 'mimetype', data: Buffer.from('application/epub+zip'), method: 8 }]);
  await zip.rewriteZip(ok, path.join(dir, 'ok-out.epub'), { first: 'mimetype' });
  const entries = await zip.listZip(path.join(dir, 'ok-out.epub'));
  assert.equal(entries[0].name, 'mimetype');
  assert.equal(entries[0].method, 0);
  assert.equal((await zip.readEntry(path.join(dir, 'ok-out.epub'), 'mimetype')).toString(), 'application/epub+zip');
});

test('safeRelative refuses COM¹, CONIN$ and CONOUT$, like renaming does', () => {
  const { validateName } = require('../electron/library-rename.cjs');
  for (const name of ['COM¹', 'com².txt', 'LPT³', 'CONIN$', 'conout$.log', 'CON', 'nul.txt']) {
    assert.equal(zip.safeRelative(name), null, name);
    assert.equal(zip.safeRelative(`sub/${name}`), null, `sub/${name}`);
    assert.equal(validateName(name), 'reserved', name);
  }
  for (const name of ['console.txt', 'conin.txt', 'com10.txt', 'COM.txt', 'lpt.md']) assert.notEqual(zip.safeRelative(name), null, name);
});

test('extraction never goes through a link or junction put in place of the target folder', async () => {
  const base = work();
  const elsewhere = path.join(base, 'elsewhere');
  fs.mkdirSync(elsewhere);
  const archive = write(base, 'a.zip', [{ name: 'x.txt', data: Buffer.from('x'), method: 0 }]);
  const target = path.join(base, 'a');
  fs.symlinkSync(elsewhere, target, process.platform === 'win32' ? 'junction' : 'dir');
  await assert.rejects(zip.extractZip(archive, target), { code: 'unsafe-target' });
  assert.deepEqual(fs.readdirSync(elsewhere), []);
  // A real folder already there is still accepted (and nothing in it is overwritten).
  const real = path.join(base, 'real');
  fs.mkdirSync(real);
  assert.equal((await zip.extractZip(archive, real)).written.length, 1);
  // A missing target is created.
  assert.equal((await zip.extractZip(archive, path.join(base, 'fresh'))).written.length, 1);
});

test('documents opened from an archive leave no temp copy behind', async () => {
  // The handler builds the document from memory (no file path, nothing written)…
  const libraryFs = require('../electron/library-fs.cjs');
  const payload = libraryFs.documentPayload('note.txt', Buffer.from('secret'), /\.txt$/i);
  assert.equal(payload.filePath, '');
  assert.equal(payload.textContent, 'secret');
  const main = fs.readFileSync(new URL('../electron/main.cjs', import.meta.url), 'utf8');
  assert.ok(!main.includes("'kaona-zip-'"), 'no temp folder is created any more');
  // …and the copies left by earlier versions are removed at startup.
  const temp = work();
  const left = path.join(temp, 'kaona-zip-Ab12Cd');
  fs.mkdirSync(left);
  fs.writeFileSync(path.join(left, 'contract.pdf'), 'x');
  const other = path.join(temp, 'kaona-zip-notours-folder');
  fs.mkdirSync(other);
  const nested = path.join(temp, 'kaona-zip-Zz99Zz');
  fs.mkdirSync(path.join(nested, 'sub'), { recursive: true });
  fs.writeFileSync(path.join(nested, 'sub', 'keep.txt'), 'x');
  const target = path.join(temp, 'elsewhere');
  fs.mkdirSync(target);
  fs.writeFileSync(path.join(target, 'keep.txt'), 'x');
  fs.symlinkSync(target, path.join(temp, 'kaona-zip-LiNk01'), process.platform === 'win32' ? 'junction' : 'dir');
  assert.equal(await zip.sweepTempCopies(temp), 1);
  assert.ok(!fs.existsSync(left));
  assert.ok(fs.existsSync(other));
  assert.ok(fs.existsSync(path.join(nested, 'sub', 'keep.txt')), 'no recursion');
  assert.ok(fs.existsSync(path.join(target, 'keep.txt')), 'a link is not followed');
});
