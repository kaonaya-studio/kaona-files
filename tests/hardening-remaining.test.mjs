// Remaining hardening points: what may be moved to the Recycle Bin, what a native
// confirmation shows, "Free up space" in the Store package, and the licence
// files that travel with ffmpeg in the Windows builds (LGPL v3).
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { FFMPEG_LICENSE_FILES, checkFfmpegBundle, ffmpegToShip } from '../scripts/ffmpeg-bundle.mjs';

const require = createRequire(import.meta.url);
const { indexDuplicates, duplicateSelection, usageSelection } = require('../electron/trash-plan.cjs');
const { folderSummary, resolveAll } = require('../electron/confirm-detail.cjs');
const { scanUsage, KEEP_FILE_BYTES } = require('../electron/disk-usage.cjs');
const { isAvailable } = require('../electron/cleanup.cjs');

const group = (...paths) => ({ size: 1, files: paths.map((p) => ({ path: p })) });

test('duplicates: only files of the last scan can be named, never the kept one', () => {
  const first = indexDuplicates([group('/a/1', '/b/1'), group('/a/2', '/b/2')]);
  const [one, two] = first.groups;
  const [a1, b1] = one.files.map((f) => f.id);
  const [a2, b2] = two.files.map((f) => f.id);
  assert.deepEqual(duplicateSelection(first.byId, [{ keep: a1, remove: [b1] }]), [{ keep: '/a/1', remove: ['/b/1'] }]);
  for (const bad of [
    [{ keep: a1, remove: ['/etc/passwd'] }],
    [{ keep: '/a/1', remove: [b1] }],
    [{ keep: a1, remove: [a1] }],
    [{ keep: a1, remove: [b2] }],
    [{ keep: a1, remove: [b1] }, { keep: b1, remove: [a1] }],
    [{ keep: a2, remove: [] }],
    [null],
  ]) {
    assert.equal(duplicateSelection(first.byId, bad), null, JSON.stringify(bad));
  }
  // Identifiers of an older scan are unknown to the new one.
  const second = indexDuplicates([group('/c/1', '/d/1')]);
  assert.equal(duplicateSelection(second.byId, [{ keep: a1, remove: [b1] }]), null);
  assert.equal(duplicateSelection(null, []), null);
});

test('disk map: node identifiers of the current scan, files only', async (t) => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'kf-usage-'));
  t.after(() => fs.rmSync(root, { recursive: true, force: true }));
  fs.mkdirSync(path.join(root, 'sub'));
  const big = path.join(root, 'sub', 'big.bin');
  fs.writeFileSync(big, Buffer.alloc(KEEP_FILE_BYTES));
  const tree = await scanUsage(root);
  const [file] = tree.largest(1);
  assert.deepEqual(usageSelection(tree, 3, 3, [file.id, file.id]), [{ id: file.id, path: file.path }]);
  const folder = tree.nodes.find((n) => n.dir && n.name === 'sub').id;
  for (const bad of [[folder], [0], [-1], [9999], [big], ['length']]) assert.equal(usageSelection(tree, 3, 3, bad), null, String(bad));
  assert.equal(usageSelection(tree, 4, 3, [file.id]), null, 'another scan');
  assert.equal(usageSelection(null, 3, 3, [file.id]), null);
});

test('a confirmation names every folder, with how many files in each', () => {
  const a = path.join(path.sep, 'photos');
  const b = path.join(path.sep, 'work');
  const paths = [...Array.from({ length: 20 }, (_, i) => path.join(a, `p${i}.jpg`)), path.join(b, 'secret.jpg')];
  const [first, second] = folderSummary(paths).split('\n');
  assert.equal(first, `${a} — 20 (p0.jpg, p1.jpg, p2.jpg, …)`);
  assert.equal(second, `${b} — 1 (secret.jpg)`, 'a lone file far down the list is still shown');
  assert.equal(folderSummary(paths, { names: 0 }), `${a} — 20\n${b} — 1`);
  const many = Array.from({ length: 15 }, (_, i) => path.join(path.sep, `d${i}`, 'x'));
  const lines = folderSummary(many).split('\n');
  assert.equal(lines.length, 13);
  assert.equal(lines.at(-1), '… +3 ▸ (+3)');
});

test('what the page asks for is resolved before the dialog', async () => {
  const resolve = async (p) => (p === 'link' ? '/real/target' : p === 'boom' ? Promise.reject(new Error('x')) : null);
  const { allowed, refused } = await resolveAll([{ path: 'link' }, { path: 'boom' }, { path: 'no' }], resolve, (i) => i.path);
  assert.deepEqual(allowed, [{ item: { path: 'link' }, resolved: '/real/target' }]);
  assert.equal(refused.length, 2);
});

test('"Free up space" is not offered in the Store package', () => {
  assert.equal(isAvailable({ windowsStore: true }), false);
  assert.equal(isAvailable({}), true);
});

test('Windows builds refuse ffmpeg without its licence files, and a forgotten ffmpeg', (t) => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kf-bundle-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  assert.throws(() => ffmpegToShip(dir, []), /ffmpeg\.exe/);
  assert.equal(ffmpegToShip(dir, ['--without-ffmpeg']), false);
  fs.writeFileSync(path.join(dir, 'ffmpeg.exe'), 'x');
  for (const name of FFMPEG_LICENSE_FILES) fs.writeFileSync(path.join(dir, name), 'x');
  assert.equal(ffmpegToShip(dir, []), true);
  for (const name of FFMPEG_LICENSE_FILES) {
    fs.writeFileSync(path.join(dir, name), '');
    assert.throws(() => checkFfmpegBundle(dir), new RegExp(name.replace('.', '\\.')), name);
    fs.writeFileSync(path.join(dir, name), 'x');
  }
  // The committed texts are the ones fetch-ffmpeg.mjs copies there.
  for (const name of ['COPYING.LGPLv3', 'COPYING.GPLv3', 'THIRD-PARTY-NOTICES.txt']) {
    assert.ok(fs.statSync(new URL(`../licenses/ffmpeg/${name}`, import.meta.url)).size > 1000, name);
  }
  for (const script of ['build-windows-installer.mjs', 'build-msix.mjs']) {
    assert.match(fs.readFileSync(new URL(`../scripts/${script}`, import.meta.url), 'utf8'), /ffmpegToShip\(/, script);
  }
});
