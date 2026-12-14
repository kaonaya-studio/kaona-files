import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { squarify } from '../src/utils/treemap.ts';

const require = createRequire(import.meta.url);
const { scanUsage, KEEP_FILE_BYTES } = require('../electron/disk-usage.cjs');

test('folder sizes add up, big files are kept, small ones are bucketed', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'kaona-du-'));
  fs.mkdirSync(path.join(root, 'Videos', 'Holidays'), { recursive: true });
  fs.mkdirSync(path.join(root, 'Docs'));
  fs.writeFileSync(path.join(root, 'Videos', 'Holidays', 'clip.mp4'), Buffer.alloc(3 * KEEP_FILE_BYTES));
  fs.writeFileSync(path.join(root, 'Videos', 'big.mov'), Buffer.alloc(2 * KEEP_FILE_BYTES));
  for (let i = 0; i < 5; i += 1) fs.writeFileSync(path.join(root, 'Docs', `n${i}.txt`), 'x'.repeat(100));
  fs.writeFileSync(path.join(root, 'top.txt'), 'abc');

  const tree = await scanUsage(root);
  const lvl = tree.level(0);
  assert.equal(lvl.node.size, 5 * KEEP_FILE_BYTES + 503);
  assert.equal(lvl.node.files, 8);
  assert.equal(lvl.node.dirs, 3);
  assert.deepEqual(lvl.children.map((c) => (c.small ? '(small)' : c.name)), ['Videos', 'Docs', '(small)']);
  const videos = tree.level(lvl.children[0].id);
  assert.equal(videos.node.size, 5 * KEEP_FILE_BYTES);
  assert.deepEqual(videos.children.map((c) => c.name), ['Holidays', 'big.mov']);
  assert.deepEqual(videos.crumbs.map((c) => c.name).slice(1), ['Videos']);
  const docs = tree.level(lvl.children[1].id);
  assert.equal(docs.children.length, 1);
  assert.equal(docs.children[0].small, true);
  assert.equal(docs.children[0].files, 5);
  const largest = tree.largest(10);
  assert.deepEqual(largest.map((f) => path.basename(f.path)), ['clip.mp4', 'big.mov']);
  assert.equal(largest[0].path, path.join(root, 'Videos', 'Holidays', 'clip.mp4'));
});

test('stopping returns null', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'kaona-du-'));
  assert.equal(await scanUsage(root, { shouldStop: () => true }), null);
});

test('squarified treemap fills the rectangle without overlap', () => {
  const values = [600, 300, 200, 100, 60, 0, 40];
  const rects = squarify(values, 0, 0, 400, 300);
  assert.equal(rects.length, 6); // the zero is skipped
  const area = rects.reduce((a, r) => a + r.w * r.h, 0);
  assert.ok(Math.abs(area - 400 * 300) < 1e-6);
  for (const r of rects) {
    assert.ok(r.x >= -1e-9 && r.y >= -1e-9 && r.x + r.w <= 400 + 1e-6 && r.y + r.h <= 300 + 1e-6);
    const expected = (values[r.index] / 1300) * 400 * 300;
    assert.ok(Math.abs(r.w * r.h - expected) < 1e-6);
  }
  for (let i = 0; i < rects.length; i += 1)
    for (let j = i + 1; j < rects.length; j += 1) {
      const a = rects[i];
      const b = rects[j];
      const overlap = Math.max(0, Math.min(a.x + a.w, b.x + b.w) - Math.max(a.x, b.x)) * Math.max(0, Math.min(a.y + a.h, b.y + b.h) - Math.max(a.y, b.y));
      assert.ok(overlap < 1e-6);
    }
  // Squarified: no block thinner than 1:6 here.
  assert.ok(rects.every((r) => Math.max(r.w / r.h, r.h / r.w) < 6));
  assert.deepEqual(squarify([], 0, 0, 10, 10), []);
});
