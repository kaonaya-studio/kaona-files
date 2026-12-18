import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import {
  createAbortError,
  extractPastedFiles,
  isAbortError,
  parseTargetMb,
  searchTargetSize,
  targetMbToBytes,
  throwIfAborted,
  videoBitrateForTarget,
} from '../src/utils/targetSize.ts';

const require = createRequire(import.meta.url);
const convert = require('../electron/convert.cjs');

const MB = 1024 * 1024;

test('max size field: commas, junk and limits', () => {
  assert.equal(parseTargetMb('5'), 5);
  assert.equal(parseTargetMb(' 2,5 '), 2.5);
  assert.equal(parseTargetMb(''), 0);
  assert.equal(parseTargetMb('abc'), 0);
  assert.equal(parseTargetMb('-3'), 0);
  assert.equal(parseTargetMb('0.001'), 0.1);
  assert.equal(parseTargetMb('999999'), 2000);
  assert.equal(targetMbToBytes(5), 5 * MB);
  assert.equal(targetMbToBytes(0), 0);
  assert.equal(targetMbToBytes(Number.NaN), 0);
});

// A fake encoder: the output shrinks with quality and with the tier (lower resolution).
const fake = (sizes) => async (tier, quality) => ({ bytes: Math.round(sizes[tier] * quality), payload: { tier, quality } });

test('first quality that fits is kept when the best already fits', async () => {
  const r = await searchTargetSize({ targetBytes: 10 * MB, tiers: 3, attempt: fake([8 * MB, 4 * MB, 2 * MB]) });
  assert.equal(r.reachedTarget, true);
  assert.equal(r.tier, 0);
  assert.equal(r.quality, 0.9);
  assert.equal(r.attempts, 1);
});

test('bisection lands just under the target, in the first tier that can', async () => {
  const target = 6 * MB;
  const r = await searchTargetSize({ targetBytes: target, tiers: 3, attempt: fake([10 * MB, 5 * MB, 2 * MB]), stepsPerTier: 6 });
  assert.equal(r.reachedTarget, true);
  assert.equal(r.tier, 0);
  assert.ok(r.bytes <= target);
  assert.ok(r.bytes > target * 0.93, `too far under the target: ${r.bytes}`);
  assert.ok(r.attempts <= 9);
});

test('a lower tier is used only when the best tier cannot fit at its lowest quality', async () => {
  const r = await searchTargetSize({ targetBytes: 1 * MB, tiers: 3, attempt: fake([20 * MB, 6 * MB, 3 * MB]) });
  assert.equal(r.reachedTarget, true);
  assert.equal(r.tier, 2);
  assert.ok(r.bytes <= 1 * MB);
});

test('a target that cannot be reached is reported as missed, with the smallest output', async () => {
  const r = await searchTargetSize({ targetBytes: 100, tiers: 2, attempt: fake([10 * MB, 5 * MB]) });
  assert.equal(r.reachedTarget, false);
  assert.equal(r.tier, 1);
  assert.equal(r.quality, 0.25);
  assert.equal(r.bytes, Math.round(5 * MB * 0.25));
});

test('the attempt budget is respected', async () => {
  let calls = 0;
  const r = await searchTargetSize({
    targetBytes: 1,
    tiers: 10,
    maxAttempts: 5,
    attempt: async (tier, q) => {
      calls += 1;
      return { bytes: 1000 + tier, payload: q };
    },
  });
  assert.equal(calls, 5);
  assert.equal(r.reachedTarget, false);
});

test('cancel stops the search between two attempts', async () => {
  const ctl = new AbortController();
  let calls = 0;
  await assert.rejects(
    searchTargetSize({
      targetBytes: 1,
      tiers: 5,
      signal: ctl.signal,
      attempt: async () => {
        calls += 1;
        if (calls === 2) ctl.abort();
        return { bytes: 1000, payload: null };
      },
    }),
    (e) => isAbortError(e),
  );
  assert.equal(calls, 2);
  assert.throws(() => throwIfAborted(ctl.signal), (e) => e.name === 'AbortError');
  assert.doesNotThrow(() => throwIfAborted(null));
  assert.ok(isAbortError(createAbortError()));
  assert.ok(!isAbortError(new Error('x')));
});

test('video bitrate: target spread over the duration, audio and margin taken out', () => {
  // 10 MB over 100 s: 0.92 * 83.9 Mbit / 100 s = ~772 kbit/s total, minus 96 kbit/s audio
  const bps = videoBitrateForTarget(10 * MB, 100);
  assert.ok(bps > 650_000 && bps < 700_000, String(bps));
  assert.equal(videoBitrateForTarget(10 * MB, 0), 0);
  assert.equal(videoBitrateForTarget(0, 100), 0);
  assert.equal(videoBitrateForTarget(1 * MB, 3600), 120_000); // floor
});

const fakeItem = (kind, type) => ({ kind, type, getAsFile: () => new File(['x'.repeat(10)], 'image.png', { type }) });

test('paste: files, screenshots, duplicates and limits', () => {
  const now = new Date('2026-12-14T10:11:12Z');
  const pdf = new File(['%PDF-1.7 x'], 'cv.pdf', { type: 'application/pdf', lastModified: 1 });
  const photo = new File(['abc'], 'photo.jpg', { type: 'image/jpeg', lastModified: 2 });
  const empty = new File([], 'empty.txt', { type: 'text/plain' });
  const { files, skipped } = extractPastedFiles(
    { files: [pdf, photo, empty], items: [{ kind: 'file', type: 'application/pdf', getAsFile: () => pdf }, { kind: 'string', type: 'text/plain', getAsFile: () => null }, fakeItem('file', 'image/png')] },
    { now },
  );
  assert.deepEqual(files.map((f) => f.name), ['cv.pdf', 'photo.jpg', 'Clipboard-20261214101112.png']);
  assert.equal(skipped, 1);
  assert.equal(extractPastedFiles(null).files.length, 0);
  assert.equal(extractPastedFiles({ files: [] }).files.length, 0);
});

test('paste: size and count caps, text is never read', () => {
  const big = new File(['x'.repeat(20)], 'big.pdf', { type: 'application/pdf' });
  const a = new File(['a'], 'a.png', { type: 'image/png' });
  const b = new File(['b'], 'b.png', { type: 'image/png' });
  const r = extractPastedFiles({ files: [big, a, b] }, { maxBytes: 10, maxFiles: 1 });
  assert.deepEqual(r.files.map((f) => f.name), ['a.png']);
  assert.equal(r.skipped, 2);
  // a pasted path is only text: there are no files, so nothing is opened
  assert.equal(extractPastedFiles({ files: [], items: [{ kind: 'string', type: 'text/plain', getAsFile: () => null }] }).files.length, 0);
});

test('ffmpeg: the app stops every conversion when it quits', () => {
  assert.equal(typeof convert.stopAll, 'function');
  const main = fs.readFileSync(new URL('../electron/main.cjs', import.meta.url), 'utf8');
  const quit = main.slice(main.indexOf("app.on('before-quit'"));
  assert.match(quit.slice(0, 300), /convertLib\.stopAll\(\)/);
});

const FFMPEG = convert.findFfmpeg();

test('ffmpeg: cancelling removes the partial output', { skip: !FFMPEG }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kaona-cancel-'));
  try {
    // 3 min of 16-bit stereo silence (~30 MB WAV)
    const rate = 44100;
    const bytes = rate * 4 * 180;
    const head = Buffer.alloc(44);
    head.write('RIFF', 0); head.writeUInt32LE(36 + bytes, 4); head.write('WAVEfmt ', 8);
    head.writeUInt32LE(16, 16); head.writeUInt16LE(1, 20); head.writeUInt16LE(2, 22);
    head.writeUInt32LE(rate, 24); head.writeUInt32LE(rate * 4, 28); head.writeUInt16LE(4, 32); head.writeUInt16LE(16, 34);
    head.write('data', 36); head.writeUInt32LE(bytes, 40);
    const input = path.join(dir, 'long.wav');
    fs.writeFileSync(input, Buffer.concat([head, Buffer.alloc(bytes)]));
    const control = {};
    const run = convert.convertFile(input, 'flac', { ffmpeg: FFMPEG, control });
    const deadline = Date.now() + 5000;
    while (!control.cancel && Date.now() < deadline) await new Promise((r) => setTimeout(r, 5));
    assert.ok(control.cancel, 'the conversion should have started');
    control.cancel();
    await assert.rejects(run, (e) => e.code === 'canceled');
    assert.deepEqual(fs.readdirSync(dir), ['long.wav']);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
