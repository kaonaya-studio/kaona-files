import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const pm = require('../electron/photo-metadata.cjs');

// Fixtures carry a FAKE location (see tests/fixtures/photos/make_fixtures.py).
const FIX = new URL('./fixtures/photos/', import.meta.url);
const load = (name) => fs.readFileSync(new URL(name, FIX));
const FILES = ['gps.jpg', 'gps-mpo.jpg', 'gps.png', 'gps.webp', 'gps.heic'];

for (const name of FILES) {
  const format = pm.formatOf(name);

  test(`${name}: location is found`, () => {
    const r = pm.inspectBuffer(load(name), format);
    assert.equal(r.hasLocation, true);
    assert.equal(r.gps, true);
  });

  test(`${name}: "location" mode removes it and keeps the rest`, () => {
    const input = load(name);
    const { out, changed } = pm.cleanBuffer(input, format, 'location');
    assert.equal(changed, true);
    const after = pm.verify(input, out, format, 'location');
    assert.equal(after.hasLocation, false);
    assert.equal(after.gps, false);
    assert.equal(after.orientation, 6);
    assert.equal(after.camera, 'FakeCam Model X');
    assert.equal(after.dateTaken, '2026:11:30 11:59:58');
    // Free-text comments ("shot at Testville") are not location fields: kept in this mode.
    assert.equal(out.includes(Buffer.from('Testville')), name === 'gps.png' || name === 'gps.jpg');
    if (format !== 'png') assert.equal(out.length, input.length);
    if (name === 'gps.jpg') {
      assert.equal(after.iptc, true); // the title stays
      assert.ok(out.includes(Buffer.from('xmp:Rating="4"')));
    }
  });

  test(`${name}: "all" mode keeps only orientation and date`, () => {
    const input = load(name);
    const { out } = pm.cleanBuffer(input, format, 'all', { keepDate: true });
    const after = pm.verify(input, out, format, 'all');
    assert.equal(after.hasLocation, false);
    assert.equal(after.camera, '');
    assert.equal(after.xmp, false);
    assert.equal(after.comment, false);
    assert.equal(after.orientation, 6);
    assert.equal(after.dateTaken, '2026:11:30 11:59:58');
    assert.ok(!out.includes(Buffer.from('Testville')));
    assert.ok(!out.includes(Buffer.from('FakeCam')));
    const noDate = pm.cleanBuffer(input, format, 'all', { keepDate: false });
    assert.equal(pm.verify(input, noDate.out, format, 'all').dateTaken, '');
  });

  test(`${name}: a cleaned file that touched image bytes is rejected`, () => {
    const input = load(name);
    const { out } = pm.cleanBuffer(input, format, 'location');
    const tampered = Buffer.from(out);
    // Flip a byte of image data.
    const marker = { webp: 'VP8L', heic: 'fake-hevc-data' }[format];
    const i = marker ? tampered.indexOf(Buffer.from(marker)) + 12 : format === 'png' ? tampered.length - 20 : tampered.length - 8;
    tampered[i] ^= 0xff;
    assert.throws(() => pm.verify(input, tampered, format, 'location'), (e) => /^verify-|png-corrupt/.test(e.code));
  });
}

test('a JPEG followed by a video (motion photo) is refused, never cut silently', () => {
  assert.throws(() => pm.inspectBuffer(load('trailer.jpg'), 'jpeg'), { code: 'motion-photo' });
  assert.throws(() => pm.cleanBuffer(load('trailer.jpg'), 'jpeg', 'location'), { code: 'motion-photo' });
});

test('vendor data after the image (Pixel debug, Samsung SEF) is reported and cut off', () => {
  const photo = load('gps.jpg');
  const input = Buffer.concat([photo, Buffer.from('aecDebug<binary vendor data>Image_UTC_Data1700000000SEFT')]);
  const before = pm.inspectBuffer(input, 'jpeg');
  assert.equal(before.trailer, true);
  for (const mode of ['location', 'all']) {
    const { out } = pm.cleanBuffer(input, 'jpeg', mode, { keepDate: true });
    assert.equal(out.length, photo.length);
    const after = pm.verify(input, out, 'jpeg', mode);
    assert.equal(after.trailer, false);
    assert.equal(after.hasLocation, false);
  }
});

test('MPF secondary images are cleaned too', () => {
  const input = load('gps-mpo.jpg');
  assert.equal(pm.inspectBuffer(input, 'jpeg').secondaryImages, 1);
  const { out } = pm.cleanBuffer(input, 'jpeg', 'location');
  // GPS date string appears once per image in the original, never after.
  const needle = Buffer.from('2026:11:30\0');
  const count = (b) => {
    let n = 0;
    for (let i = b.indexOf(needle); i >= 0; i = b.indexOf(needle, i + 1)) n += 1;
    return n;
  };
  assert.equal(count(input), 2);
  assert.equal(count(out), 0);
});

test('a file whose content does not match its extension is refused', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kaona-meta-'));
  const p = path.join(dir, 'fake.jpg');
  fs.writeFileSync(p, load('gps.png'));
  await assert.rejects(pm.inspectFile(p), { code: 'format-mismatch' });
});

test('XMP location in element, attribute and rdf:Alt forms', () => {
  const xmp =
    '<rdf:Description exif:GPSLatitude="1,2N"><photoshop:City>Paris</photoshop:City>' +
    '<Iptc4xmpExt:City><rdf:Alt><rdf:li xml:lang="x-default">Lyon</rdf:li></rdf:Alt></Iptc4xmpExt:City>' +
    '<exif:GPSAltitude/></rdf:Description>';
  const ranges = pm.xmpLocationRanges(xmp);
  const blanked = ranges.reduce((s, r) => s.slice(0, r.start) + ' '.repeat(r.end - r.start) + s.slice(r.end), xmp);
  assert.equal(blanked.length, xmp.length);
  assert.ok(!/Paris|Lyon|1,2N/.test(blanked));
  assert.deepEqual(pm.xmpLocationRanges(blanked), []);
});

test('cleanFile: copy never overwrites, replace keeps the date, image bytes checked', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kaona-meta-'));
  const src = path.join(dir, 'photo.jpg');
  fs.writeFileSync(src, load('gps.jpg'));
  const old = new Date('2020-05-06T07:08:09Z');
  fs.utimesSync(src, old, old);

  const copy = await pm.cleanFile(src, 'location', { kind: 'copy', name: 'photo (clean).jpg' });
  assert.equal(copy.changed, true);
  assert.equal(pm.inspectBuffer(fs.readFileSync(copy.outPath), 'jpeg').hasLocation, false);
  assert.equal(pm.inspectBuffer(fs.readFileSync(src), 'jpeg').hasLocation, true); // original untouched
  assert.equal(fs.statSync(copy.outPath).mtime.getTime(), old.getTime());

  fs.writeFileSync(path.join(dir, 'taken.jpg'), 'keep me');
  await assert.rejects(pm.cleanFile(src, 'location', { kind: 'copy', name: 'taken.jpg' }), { code: 'exists' });
  assert.equal(fs.readFileSync(path.join(dir, 'taken.jpg'), 'utf8'), 'keep me');

  const rep = await pm.cleanFile(src, 'all', { kind: 'replace' }, { keepDate: true });
  assert.equal(rep.outPath, src);
  assert.equal(pm.inspectBuffer(fs.readFileSync(src), 'jpeg').camera, '');
  assert.equal(fs.statSync(src).mtime.getTime(), old.getTime());
  assert.deepEqual(fs.readdirSync(dir).filter((f) => f.endsWith('.kaona-tmp')), []);

  const again = await pm.cleanFile(src, 'all', { kind: 'replace' }, { keepDate: true });
  assert.equal(again.changed, false);
});
