import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { runIsolated } from './helpers/isolated.mjs';

const require = createRequire(import.meta.url);
const at = require('../electron/audio-tags.cjs');

const synchsafe = (n) => Buffer.from([(n >> 21) & 0x7f, (n >> 14) & 0x7f, (n >> 7) & 0x7f, n & 0x7f]);
const frame = (id, data) => {
  const h = Buffer.alloc(10);
  h.write(id, 0, 'latin1');
  h.writeUInt32BE(data.length, 4);
  return Buffer.concat([h, data]);
};
const u32le = (n) => {
  const b = Buffer.alloc(4);
  b.writeUInt32LE(n);
  return b;
};
const u32be = (n) => {
  const b = Buffer.alloc(4);
  b.writeUInt32BE(n);
  return b;
};
const block = (type, data, last) => {
  const h = Buffer.alloc(4);
  h[0] = (last ? 0x80 : 0) | type;
  h.writeUIntBE(data.length, 1, 3);
  return Buffer.concat([h, data]);
};

// The head of a small MP3 (ID3v2.3) and of a small FLAC, built here.
const id3Body = Buffer.concat([
  frame('TIT2', Buffer.from('\0Title', 'latin1')),
  frame('TPE1', Buffer.from('\x01\xff\xfeA\0r\0t\0', 'latin1')),
  frame('COMM', Buffer.from('\0eng\0hello', 'latin1')),
  frame('APIC', Buffer.concat([Buffer.from('\0image/jpeg\0\x03\0', 'latin1'), Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3])])),
  Buffer.alloc(64),
]);
const MP3 = Buffer.concat([Buffer.from('ID3\x03\0\0', 'latin1'), synchsafe(id3Body.length), id3Body, Buffer.alloc(200, 0x55)]);
const comments = Buffer.concat([u32le(5), Buffer.from('kaona'), u32le(2), u32le(7), Buffer.from('TITLE=x'), u32le(8), Buffer.from('ARTIST=y')]);
const picture = Buffer.concat([u32be(3), u32be(10), Buffer.from('image/jpeg'), u32be(0), Buffer.alloc(16), u32be(4), Buffer.from([0xff, 0xd8, 0xff, 0xe0])]);
const FLAC = Buffer.concat([Buffer.from('fLaC'), block(0, Buffer.alloc(34)), block(4, comments), block(6, picture, true), Buffer.alloc(100, 0x33)]);

test('the two samples are read as written', () => {
  assert.equal(at.fieldsFromId3(at.parseId3v2(MP3.subarray(0, at.id3v2TagSize(MP3)))).fields.title, 'Title');
  assert.equal(at.fieldsFromFlac(at.parseFlacMetadata(FLAC)).fields.title, 'x');
});

test('fuzz: damaged MP3 and FLAC headers never hang nor crash (typed refusals or range errors only)', () => {
  let seed = 12345;
  const rnd = () => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff), seed / 0x7fffffff);
  const pick = (n) => Math.floor(rnd() * n);
  const mutate = (src) => {
    const b = Buffer.from(src);
    const kind = pick(5);
    if (kind === 0) return b.subarray(0, pick(b.length));
    for (let i = 1 + pick(8); i > 0; i -= 1) {
      const p = pick(b.length);
      if (kind === 1) b[p] ^= 1 << pick(8);
      else if (kind === 2) b[p] = [0, 0xff, 0x7f, 0x80, 1][pick(5)];
      else if (kind === 3 && p + 4 <= b.length) b.writeUInt32BE([0xffffffff, 0x7fffffff, 0, 0x80000000, 1][pick(5)], p);
      else if (p + 2 <= b.length) b.writeUInt16BE([0xffff, 0, 0x8000, 2][pick(4)], p);
    }
    return b;
  };
  const runs = {
    mp3: (m) => {
      const size = at.id3v2TagSize(m);
      if (!size) return;
      const parsed = at.parseId3v2(m.subarray(0, size));
      at.fieldsFromId3(parsed);
      at.buildId3v2(parsed, { fields: { title: 'x', comment: 'c', year: '2020' }, cover: null });
    },
    flac: (m) => {
      const parsed = at.parseFlacMetadata(m);
      at.fieldsFromFlac(parsed);
      at.buildFlacMetadata(parsed, { fields: { title: 'x', track: '1/2' }, cover: null });
    },
  };
  for (const [name, src] of [['mp3', MP3], ['flac', FLAC]]) {
    let slowest = 0;
    let read = 0;
    for (let i = 0; i < 8000; i += 1) {
      const m = mutate(src);
      const t = Date.now();
      try {
        runs[name](m);
        read += 1;
      } catch (err) {
        assert.ok(err instanceof at.TagError || err instanceof RangeError, `${name} #${i}: ${err && err.stack}`);
      }
      slowest = Math.max(slowest, Date.now() - t);
    }
    assert.ok(slowest < 500, `${name}: slowest input took ${slowest} ms`);
    assert.ok(read > 0, `${name}: some damaged inputs are still read`);
  }
});

// The tag says how big it is. The check runs in its own process, with a small heap,
// so a regression cannot take the test runner down.
test('an ID3 tag made of millions of empty frames does not exhaust the memory', () => {
  const script = `
    const at = require(require('path').join(REPO, 'electron/audio-tags.cjs'));
    const n = Math.floor((32 * 1024 * 1024) / 10);
    const body = Buffer.alloc(n * 10);
    for (let i = 0; i < n; i += 1) body.write('TXXX', i * 10, 'latin1');
    const ss = (v) => Buffer.from([(v >> 21) & 0x7f, (v >> 14) & 0x7f, (v >> 7) & 0x7f, v & 0x7f]);
    const tag = Buffer.concat([Buffer.from('ID3\\x03\\0\\0', 'latin1'), ss(body.length), body]);
    const before = process.memoryUsage().heapUsed;
    let kept;
    try { kept = at.parseId3v2(tag); at.fieldsFromId3(kept); } catch (e) { if (!(e instanceof at.TagError)) throw e; }
    console.log(Math.round((process.memoryUsage().heapUsed - before) / 1e6));
  `;
  const r = runIsolated(script, { timeout: 60000, nodeArgs: ['--max-old-space-size=512'] });
  assert.equal(r.timedOut, false);
  assert.equal(r.status, 0, r.err.slice(-300));
  assert.ok(Number(r.out) < 64, `heap grew by ${r.out} MB for a 32 MB tag`);
});
test('an MP3 whose ID3 tag announces more than 32 MB is refused before it is read', async () => {
  const fs = await import('node:fs');
  const os = await import('node:os');
  const path = await import('node:path');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kaona-tagsec-'));
  const file = path.join(dir, 'huge.mp3');
  fs.writeFileSync(file, Buffer.concat([Buffer.from('ID3\x03\0\0', 'latin1'), synchsafe(200 * 1024 * 1024), Buffer.alloc(4096)]));
  await assert.rejects(at.inspectFile(file), (err) => err instanceof at.TagError && err.code === 'id3-too-large');
  fs.rmSync(dir, { recursive: true, force: true });
});

test('a cover goes to the page only as a JPEG or PNG recognised from its bytes, within 10 MB', () => {
  const jpeg = Buffer.concat([Buffer.from([0xff, 0xd8, 0xff, 0xe0]), Buffer.alloc(16)]);
  const png = Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), Buffer.alloc(16)]);
  const cover = (mime, data) => at.describe({ format: 'mp3', size: 1, fields: {}, cover: { mime, data } }, true);
  assert.match(cover('image/png', jpeg).cover, /^data:image\/jpeg;base64,/, 'the bytes decide, not the declared type');
  assert.match(cover('image/jpeg', png).cover, /^data:image\/png;base64,/);
  assert.equal(cover('image/svg+xml', Buffer.from('<svg onload="x()"/>')).cover, undefined);
  assert.equal(cover('text/html', Buffer.from('<b>x</b>')).cover, undefined);
  const big = Buffer.concat([jpeg, Buffer.alloc(10 * 1024 * 1024)]);
  const tooBig = cover('image/jpeg', big);
  assert.equal(tooBig.cover, undefined);
  assert.equal(tooBig.hasCover, true, 'the file still says it has a cover');
  // The samples above still give their cover.
  assert.match(at.describe({ cover: at.fieldsFromId3(at.parseId3v2(MP3.subarray(0, at.id3v2TagSize(MP3)))).cover }, true).cover, /^data:image\/jpeg;/);
});
