import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { validateName, planRename, executeSteps } = require('../electron/library-rename.cjs');

function tmpDir(files) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kaona-rename-'));
  for (const [name, content] of Object.entries(files)) fs.writeFileSync(path.join(dir, name), content);
  return dir;
}

const listing = (dir) => new Map([[dir, fs.readdirSync(dir)]]);
const op = (dir, from, to, isDirectory = false) => ({ from: path.join(dir, from), to: path.join(dir, to), isDirectory });

test('validateName refuses instead of fixing', () => {
  assert.equal(validateName('Song.mp3'), null);
  assert.equal(validateName('AC/DC.mp3'), 'bad-char');
  assert.equal(validateName('a:b.mp3'), 'bad-char');
  assert.equal(validateName('a\u0001.mp3'), 'bad-char');
  assert.equal(validateName('name.'), 'trailing');
  assert.equal(validateName('name '), 'trailing');
  assert.equal(validateName(' name'), 'trailing');
  assert.equal(validateName('CON'), 'reserved');
  assert.equal(validateName('nul.txt'), 'reserved');
  assert.equal(validateName('com1.mp3'), 'reserved');
  assert.equal(validateName('console.txt'), null);
  assert.equal(validateName(''), 'empty');
  assert.equal(validateName('..'), 'empty');
  assert.equal(validateName('x'.repeat(256)), 'too-long');
});

test('plain renames run in one step each', async () => {
  const dir = tmpDir({ 'a.mp3': 'A', 'b.mp3': 'B' });
  const plan = planRename([op(dir, 'a.mp3', '01 a.mp3'), op(dir, 'b.mp3', '02 b.mp3')], listing(dir));
  assert.deepEqual(plan.conflicts, []);
  assert.equal(plan.steps.length, 2);
  const res = await executeSteps(plan.steps);
  assert.equal(res.ok, true);
  assert.equal(res.done, 2);
  assert.deepEqual(fs.readdirSync(dir).sort(), ['01 a.mp3', '02 b.mp3']);
  assert.equal(fs.readFileSync(path.join(dir, '01 a.mp3'), 'utf8'), 'A');
});

test('a swap goes through a temp name and keeps contents', async () => {
  const dir = tmpDir({ 'a.mp3': 'A', 'b.mp3': 'B' });
  const plan = planRename([op(dir, 'a.mp3', 'b.mp3'), op(dir, 'b.mp3', 'a.mp3')], listing(dir));
  assert.deepEqual(plan.conflicts, []);
  assert.equal(plan.steps.length, 3);
  assert.equal(plan.steps.filter((s) => s.temp).length, 1);
  const res = await executeSteps(plan.steps);
  assert.equal(res.ok, true);
  assert.equal(fs.readFileSync(path.join(dir, 'a.mp3'), 'utf8'), 'B');
  assert.equal(fs.readFileSync(path.join(dir, 'b.mp3'), 'utf8'), 'A');
  assert.deepEqual(fs.readdirSync(dir).sort(), ['a.mp3', 'b.mp3']);
});

test('a chain is ordered without temp names', async () => {
  const dir = tmpDir({ '1.txt': 'one', '2.txt': 'two' });
  // 1 -> 2 needs 2 to move first (2 -> 3).
  const plan = planRename([op(dir, '1.txt', '2.txt'), op(dir, '2.txt', '3.txt')], listing(dir));
  assert.deepEqual(plan.conflicts, []);
  assert.deepEqual(plan.steps.map((s) => path.basename(s.to)), ['3.txt', '2.txt']);
  const res = await executeSteps(plan.steps);
  assert.equal(res.ok, true);
  assert.equal(fs.readFileSync(path.join(dir, '2.txt'), 'utf8'), 'one');
  assert.equal(fs.readFileSync(path.join(dir, '3.txt'), 'utf8'), 'two');
});

test('a case-only rename works on a case-insensitive file system', async () => {
  const dir = tmpDir({ 'song.mp3': 'S' });
  const plan = planRename([op(dir, 'song.mp3', 'Song.MP3')], listing(dir), { caseInsensitive: true });
  assert.deepEqual(plan.conflicts, []);
  const res = await executeSteps(plan.steps);
  assert.equal(res.ok, true);
  assert.deepEqual(fs.readdirSync(dir), ['Song.MP3']);
});

test('an untouched file blocks the whole batch', () => {
  const dir = tmpDir({ 'a.mp3': 'A', 'b.mp3': 'B', 'keep.mp3': 'K' });
  const plan = planRename([op(dir, 'a.mp3', 'x.mp3'), op(dir, 'b.mp3', 'KEEP.mp3')], listing(dir), { caseInsensitive: true });
  assert.deepEqual(plan.steps, []);
  assert.deepEqual(plan.conflicts, [{ index: 1, error: 'exists' }]);
});

test('two items on the same name conflict, ignoring case', () => {
  const dir = tmpDir({ 'a.mp3': 'A', 'b.mp3': 'B' });
  const plan = planRename([op(dir, 'a.mp3', 'same.mp3'), op(dir, 'b.mp3', 'SAME.mp3')], listing(dir), { caseInsensitive: true });
  assert.deepEqual(plan.steps, []);
  assert.deepEqual(plan.conflicts.map((c) => c.index).sort(), [0, 1]);
});

test('the extension must stay (only its case may change)', () => {
  const dir = tmpDir({ 'a.txt': 'A', 'b.txt': 'B' });
  const plan = planRename([op(dir, 'a.txt', 'a.exe'), op(dir, 'b.txt', 'b.TXT')], listing(dir));
  assert.deepEqual(plan.conflicts, [{ index: 0, error: 'extension' }]);
});

test('folders may change their whole name, but not with something inside them', () => {
  const dir = tmpDir({});
  fs.mkdirSync(path.join(dir, 'Album'));
  fs.writeFileSync(path.join(dir, 'Album', 't.mp3'), 'T');
  const ok = planRename([op(dir, 'Album', 'Album (2024).v2', true)], listing(dir));
  assert.deepEqual(ok.conflicts, []);
  const nested = planRename(
    [op(dir, 'Album', 'Disc', true), { from: path.join(dir, 'Album', 't.mp3'), to: path.join(dir, 'Album', 'u.mp3'), isDirectory: false }],
    new Map([[dir, ['Album']], [path.join(dir, 'Album'), ['t.mp3']]])
  );
  assert.deepEqual(nested.conflicts, [{ index: 1, error: 'nested' }]);
});

test('a target moved to another folder is refused', () => {
  const dir = tmpDir({ 'a.mp3': 'A' });
  const plan = planRename([{ from: path.join(dir, 'a.mp3'), to: path.join(dir, 'sub', 'a.mp3'), isDirectory: false }], listing(dir));
  assert.deepEqual(plan.conflicts, [{ index: 0, error: 'other-folder' }]);
});

test('a target that appears after planning stops the batch and undoes it', async () => {
  const dir = tmpDir({ 'a.mp3': 'A', 'b.mp3': 'B' });
  const plan = planRename([op(dir, 'a.mp3', 'x.mp3'), op(dir, 'b.mp3', 'y.mp3')], listing(dir));
  // Someone else creates y.mp3 between planning and running.
  fs.writeFileSync(path.join(dir, 'y.mp3'), 'OTHER');
  const res = await executeSteps(plan.steps);
  assert.equal(res.ok, false);
  assert.equal(res.error, 'EEXIST');
  assert.deepEqual(res.rollbackFailed, []);
  assert.deepEqual(fs.readdirSync(dir).sort(), ['a.mp3', 'b.mp3', 'y.mp3']);
  assert.equal(fs.readFileSync(path.join(dir, 'y.mp3'), 'utf8'), 'OTHER');
});

test('UNC paths plan like local ones (no file system access needed)', () => {
  const dir = '\\\\server\\data\\Music';
  const p = path.win32;
  if (process.platform !== 'win32') return;
  const plan = planRename(
    [{ from: p.join(dir, 'a.mp3'), to: p.join(dir, 'b.mp3'), isDirectory: false }],
    new Map([[dir, ['a.mp3']]])
  );
  assert.deepEqual(plan.conflicts, []);
  assert.equal(plan.steps.length, 1);
});
