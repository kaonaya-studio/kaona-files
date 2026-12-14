import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { listZip, extractZip, readEntry, createZip, safeRelative } = require('../electron/zip.cjs');

function tree() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'kaona-zip-'));
  fs.mkdirSync(path.join(root, 'Album', 'Disc 1'), { recursive: true });
  fs.writeFileSync(path.join(root, 'Album', 'Disc 1', 'piste é.txt'), 'hello '.repeat(1000));
  fs.writeFileSync(path.join(root, 'Album', 'cover.bin'), crypto.randomBytes(70000));
  fs.writeFileSync(path.join(root, 'Album', 'empty.txt'), '');
  fs.writeFileSync(path.join(root, 'notes.md'), '# notes');
  return root;
}

test('create, list, read and extract round trip (UTF-8 names, folders, empty file)', async () => {
  const root = tree();
  const zipPath = path.join(root, 'out.zip');
  const res = await createZip(zipPath, [path.join(root, 'Album'), path.join(root, 'notes.md')]);
  assert.equal(res.entries, 6);
  const entries = await listZip(zipPath);
  assert.deepEqual(entries.map((e) => e.name), ['Album/', 'Album/Disc 1/', 'Album/Disc 1/piste é.txt', 'Album/cover.bin', 'Album/empty.txt', 'notes.md']);
  const text = entries.find((e) => e.name.endsWith('é.txt'));
  assert.equal(text.size, 6000);
  assert.ok(text.compressedSize < 200);
  assert.equal((await readEntry(zipPath, 'notes.md')).toString(), '# notes');

  const dest = path.join(root, 'extracted');
  const out = await extractZip(zipPath, dest);
  assert.deepEqual(out.skipped, []);
  assert.equal(out.written.length, 4);
  for (const rel of ['Album/Disc 1/piste é.txt', 'Album/cover.bin', 'Album/empty.txt', 'notes.md']) {
    assert.ok(fs.readFileSync(path.join(root, rel)).equals(fs.readFileSync(path.join(dest, rel))), rel);
  }
});

test('extraction never overwrites and can pick one folder', async () => {
  const root = tree();
  const zipPath = path.join(root, 'out.zip');
  await createZip(zipPath, [path.join(root, 'Album')]);
  const dest = path.join(root, 'x');
  fs.mkdirSync(path.join(dest, 'Album'), { recursive: true });
  fs.writeFileSync(path.join(dest, 'Album', 'cover.bin'), 'mine');
  const out = await extractZip(zipPath, dest, { names: ['Album/Disc 1/', 'Album/cover.bin'] });
  assert.equal(fs.readFileSync(path.join(dest, 'Album', 'cover.bin'), 'utf8'), 'mine');
  assert.deepEqual(out.skipped.map((s) => s.error), ['EEXIST']);
  assert.ok(fs.existsSync(path.join(dest, 'Album', 'Disc 1', 'piste é.txt')));
  assert.ok(!fs.existsSync(path.join(dest, 'Album', 'empty.txt')));
});

test('creating never overwrites an existing archive', async () => {
  const root = tree();
  fs.writeFileSync(path.join(root, 'out.zip'), 'keep');
  await assert.rejects(createZip(path.join(root, 'out.zip'), [path.join(root, 'notes.md')]), { code: 'EEXIST' });
  assert.equal(fs.readFileSync(path.join(root, 'out.zip'), 'utf8'), 'keep');
});

test('an entry that would leave the folder is refused (zip slip)', async () => {
  const root = tree();
  fs.writeFileSync(path.join(root, 'aa_evil.txt'), 'evil');
  const zipPath = path.join(root, 'evil.zip');
  await createZip(zipPath, [path.join(root, 'aa_evil.txt')]);
  const buf = fs.readFileSync(zipPath);
  let i = buf.indexOf('aa_evil.txt');
  while (i >= 0) {
    buf.write('../evil.txt', i, 'latin1');
    i = buf.indexOf('aa_evil.txt', i + 1);
  }
  fs.writeFileSync(zipPath, buf);
  const dest = path.join(root, 'safe');
  const out = await extractZip(zipPath, dest);
  assert.deepEqual(out.skipped, [{ name: '../evil.txt', error: 'unsafe-name' }]);
  assert.ok(!fs.existsSync(path.join(root, 'evil.txt')));
});

test('a corrupted entry fails its CRC check and leaves no file', async () => {
  const root = tree();
  const zipPath = path.join(root, 'out.zip');
  await createZip(zipPath, [path.join(root, 'Album', 'cover.bin')], { level: 0 });
  const buf = fs.readFileSync(zipPath);
  buf[200] ^= 0xff; // inside the stored-but-deflated data
  fs.writeFileSync(zipPath, buf);
  const dest = path.join(root, 'y');
  const out = await extractZip(zipPath, dest);
  assert.equal(out.written.length, 0);
  assert.equal(out.skipped.length, 1);
  assert.ok(!fs.existsSync(path.join(dest, 'cover.bin')));
});

test('safeRelative', () => {
  assert.equal(safeRelative('a/b.txt'), path.join('a', 'b.txt'));
  assert.equal(safeRelative('../x'), null);
  assert.equal(safeRelative('/etc/passwd'), null);
  assert.equal(safeRelative('C:/Windows/x'), null);
  assert.equal(safeRelative('a/CON.txt'), null);
  assert.equal(safeRelative('a\\..\\..\\x'), null);
  assert.equal(safeRelative('a/b:c'), null);
});

test('not a zip', async () => {
  const p = path.join(fs.mkdtempSync(path.join(os.tmpdir(), 'kaona-zip-')), 'x.zip');
  fs.writeFileSync(p, 'nope nope nope nope nope nope');
  await assert.rejects(listZip(p), { code: 'not-zip' });
});
