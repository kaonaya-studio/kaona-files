import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { findDuplicates, hashFile } = require('../electron/duplicates.cjs');

function tree() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'kaona-dup-'));
  const big = Buffer.alloc(200 * 1024, 7);
  const bigOther = Buffer.from(big);
  bigOther[150 * 1024] = 8; // same size, same first 64 KB, different further on
  const files = {
    'a/photo.jpg': big,
    'b/photo (copy).jpg': big,
    'c/deep/photo.jpg': big,
    'c/almost.jpg': bigOther,
    'notes.txt': 'hello',
    'a/notes-copy.txt': 'hello',
    'other.txt': 'hellp',
    'empty1.txt': '',
    'empty2.txt': '',
    'node_modules/x/notes.txt': 'hello',
  };
  for (const [f, data] of Object.entries(files)) {
    fs.mkdirSync(path.join(root, path.dirname(f)), { recursive: true });
    fs.writeFileSync(path.join(root, f), data);
  }
  return root;
}

test('finds exact duplicates, ignores near copies, empty files and node_modules', async () => {
  const root = tree();
  const res = await findDuplicates(root);
  assert.equal(res.groups.length, 2);
  const [photos, notes] = res.groups; // sorted by wasted space
  assert.deepEqual(photos.files.map((f) => path.relative(root, f.path)).sort(), [
    path.join('a', 'photo.jpg'),
    path.join('b', 'photo (copy).jpg'),
    path.join('c', 'deep', 'photo.jpg'),
  ]);
  assert.equal(photos.wasted, 2 * 200 * 1024);
  assert.deepEqual(notes.files.map((f) => path.basename(f.path)).sort(), ['notes-copy.txt', 'notes.txt']);
  assert.equal(res.wasted, 2 * 200 * 1024 + 5);
  assert.equal(photos.hash, await hashFile(path.join(root, 'a', 'photo.jpg')));
});

test('hard links to the same file are not duplicates', async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'kaona-dup-'));
  fs.writeFileSync(path.join(root, 'one.bin'), 'same bytes');
  try {
    fs.linkSync(path.join(root, 'one.bin'), path.join(root, 'two.bin'));
  } catch {
    t.skip('hard links not available here');
    return;
  }
  const res = await findDuplicates(root);
  assert.equal(res.groups.length, 0);
});

test('can be stopped', async () => {
  const res = await findDuplicates(tree(), { shouldStop: () => true });
  assert.equal(res, null);
});
