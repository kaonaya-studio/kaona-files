import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import zlib from 'node:zlib';
import { createRequire } from 'node:module';
import { assertLinear, repeat } from './helpers/timing.mjs';

const require = createRequire(import.meta.url);
const pm = require('../electron/photo-metadata.cjs');

// Every position below is FAKE (the Eiffel Tower), as in tests/fixtures/photos.
const LAT = '48.858370';
const LON = '2.294481';

function jpegWithXmp(xml, encoding = 'latin1') {
  const payload = Buffer.concat([Buffer.from('http://ns.adobe.com/xap/1.0/\0', 'latin1'), Buffer.from(xml, encoding)]);
  const head = Buffer.alloc(4);
  head[0] = 0xff;
  head[1] = 0xe1;
  head.writeUInt16BE(payload.length + 2, 2);
  return Buffer.concat([Buffer.from([0xff, 0xd8]), head, payload, Buffer.from([0xff, 0xd9])]);
}

function webpWithXmp(xmp) {
  const chunk = (type, data) => {
    const h = Buffer.alloc(8);
    h.write(type, 0, 'latin1');
    h.writeUInt32LE(data.length, 4);
    return Buffer.concat([h, data, Buffer.alloc(data.length % 2)]);
  };
  const body = Buffer.concat([Buffer.from('WEBP', 'latin1'), chunk('VP8 ', Buffer.alloc(10)), chunk('XMP ', xmp)]);
  const h = Buffer.alloc(8);
  h.write('RIFF', 0, 'latin1');
  h.writeUInt32LE(body.length, 4);
  return Buffer.concat([h, body]);
}

const packet = (description) =>
  `<x:xmpmeta xmlns:x="adobe:ns:meta/"><rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#">${description}</rdf:RDF></x:xmpmeta>`;

/** Cleans in "location" mode and checks the result with an oracle of its own: the raw bytes. */
function cleanLocation(buf, format, secrets) {
  const before = pm.inspectBuffer(buf, format);
  assert.equal(before.hasLocation, true, 'the location is seen');
  const { out, changed } = pm.cleanBuffer(buf, format, 'location');
  assert.equal(changed, true);
  const after = pm.verify(buf, out, format, 'location');
  assert.equal(after.hasLocation, false);
  const text = out.toString('latin1');
  for (const s of secrets) assert.ok(!text.includes(s), `"${s}" is no longer in the file`);
  return out;
}

test('DJI drone position (drone-dji namespace, attribute form) is found and removed', () => {
  const xmp = packet(
    `<rdf:Description xmlns:drone-dji="http://www.dji.com/drone-dji/1.0/" drone-dji:GpsLatitude="${LAT}" drone-dji:GpsLongitude="${LON}" ` +
      'drone-dji:AbsoluteAltitude="+135.42" drone-dji:RelativeAltitude="+35.07" drone-dji:GimbalYawDegree="-12.3"/>'
  );
  const out = cleanLocation(jpegWithXmp(xmp), 'jpeg', [LAT, LON, '+135.42', '+35.07']);
  assert.ok(out.toString('latin1').includes('-12.3'), 'what is not a position stays');
});

test('DJI firmware that writes "GpsLongtitude", and the element form', () => {
  const xmp = packet(
    '<rdf:Description xmlns:drone-dji="http://www.dji.com/drone-dji/1.0/">' +
      `<drone-dji:GpsLatitude>${LAT}</drone-dji:GpsLatitude><drone-dji:GpsLongtitude>${LON}</drone-dji:GpsLongtitude>` +
      '</rdf:Description>'
  );
  cleanLocation(jpegWithXmp(xmp), 'jpeg', [LAT, LON]);
});

test('a standard property under another prefix is the same property', () => {
  const xmp = packet(
    '<rdf:Description xmlns:e="http://ns.adobe.com/exif/1.0/" xmlns:ps="http://ns.adobe.com/photoshop/1.0/" ' +
      'xmlns:core="http://iptc.org/std/Iptc4xmpCore/1.0/xmlns/" e:GPSLatitude="48,51.5N" e:GPSLongitude="2,17.6E" ps:City="Paris" ps:Headline="Vacances">' +
      '<core:Location>Champ de Mars</core:Location></rdf:Description>'
  );
  const out = cleanLocation(jpegWithXmp(xmp), 'jpeg', ['48,51.5N', '2,17.6E', 'Paris', 'Champ de Mars']);
  assert.ok(out.toString('latin1').includes('Vacances'));
});

test('a packet without any position is left byte for byte', () => {
  const xmp = packet(
    '<rdf:Description xmlns:GPano="http://ns.google.com/photos/1.0/panorama/" xmlns:xmp="http://ns.adobe.com/xap/1.0/" ' +
      'GPano:PoseHeadingDegrees="12.5" xmp:CreateDate="2026-11-30T10:20:30" xmp:CreatorTool="Kaona"/>'
  );
  const buf = jpegWithXmp(xmp);
  assert.equal(pm.inspectBuffer(buf, 'jpeg').hasLocation, false);
  assert.equal(pm.cleanBuffer(buf, 'jpeg', 'location').changed, false);
});

test('a UTF-16 packet is never reported clean: refused in "location" mode, emptied in "all" mode', () => {
  const xmp = packet(`<rdf:Description xmlns:exif="http://ns.adobe.com/exif/1.0/" exif:GPSLatitude="${LAT}" exif:GPSLongitude="${LON}"/>`);
  for (const encoding of ['utf16le']) {
    const buf = webpWithXmp(Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from(xmp, encoding)]));
    assert.equal(pm.inspectBuffer(buf, 'webp').hasLocation, true);
    assert.throws(() => pm.cleanBuffer(buf, 'webp', 'location'), { code: 'xmp-unsupported' });
    const { out } = pm.cleanBuffer(buf, 'webp', 'all');
    pm.verify(buf, out, 'webp', 'all');
    assert.ok(!out.includes(Buffer.from(LAT, encoding)));
  }
});

test('extended XMP that names a position is refused in "location" mode', () => {
  // Second APP1 with the "extension" signature: its values cannot be blanked chunk by chunk.
  const ext = Buffer.concat([
    Buffer.from('http://ns.adobe.com/xmp/extension/\0', 'latin1'),
    Buffer.from('0123456789ABCDEF0123456789ABCDEF', 'latin1'),
    Buffer.alloc(8),
    Buffer.from(`<rdf:Description drone-dji:GpsLatitude="${LAT}"/>`, 'latin1'),
  ]);
  const head = Buffer.alloc(4);
  head[0] = 0xff;
  head[1] = 0xe1;
  head.writeUInt16BE(ext.length + 2, 2);
  const buf = Buffer.concat([Buffer.from([0xff, 0xd8]), head, ext, Buffer.from([0xff, 0xd9])]);
  assert.equal(pm.inspectBuffer(buf, 'jpeg').hasLocation, true);
  assert.throws(() => pm.cleanBuffer(buf, 'jpeg', 'location'), { code: 'xmp-extended' });
});

test('hostile XMP costs one pass, not a quadratic one', () => {
  const inspect = (xmp) => pm.inspectBuffer(webpWithXmp(Buffer.from(xmp, 'latin1')), 'webp');
  const cases = {
    'unclosed <?xpacket': (n) => repeat('<?xpacket', n),
    'closed <?xpacket?>': (n) => repeat('<?xpacket?>', n),
    'unclosed <x:xmpmeta': (n) => repeat('<x:xmpmeta', n),
    'colon chain of GPS names': (n) => `${repeat('exif:GPSa:', n)}>`,
    'GPS names without value': (n) => repeat('exif:GPSLatitude ', n),
    'one long name': (n) => `${'a'.repeat(n)}:GpsLatitude="1"`,
    'unclosed GPS elements': (n) => repeat('<exif:GPSLatitude>', n),
    'unclosed namespace declarations': (n) => repeat('xmlns:a="', n),
    'colons only': (n) => ':'.repeat(n),
    'whitespace after a name': (n) => `exif:GPSLatitude${' '.repeat(n)}x`,
  };
  for (const [label, make] of Object.entries(cases)) assertLinear(label, make, inspect);
});

test('fuzz: mutated photos never hang nor crash (typed refusals or range errors only)', () => {
  const dir = new URL('./fixtures/photos/', import.meta.url);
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
  const allowed = new Set(['ERR_OUT_OF_RANGE', 'ERR_BUFFER_OUT_OF_BOUNDS']);
  for (const name of ['gps.jpg', 'gps-mpo.jpg', 'gps.png', 'gps.webp', 'gps.heic', 'trailer.jpg']) {
    const src = fs.readFileSync(new URL(name, dir));
    const format = pm.formatOf(name);
    for (let i = 0; i < 1500; i += 1) {
      const m = mutate(src);
      const mode = i % 2 ? 'all' : 'location';
      const t = Date.now();
      try {
        pm.inspectBuffer(m, format);
        const { out } = pm.cleanBuffer(m, format, mode, { keepDate: true });
        pm.verify(m, out, format, mode);
      } catch (err) {
        assert.ok(err instanceof pm.MetaError || allowed.has(err.code), `${name} #${i}: ${err.stack}`);
      }
      assert.ok(Date.now() - t < 1000, `${name} #${i} took too long`);
    }
  }
});

// Slow but linear parsers on crafted files.
function pngWith(chunks) {
  const chunk = (type, data) => {
    const len = Buffer.alloc(4);
    len.writeUInt32BE(data.length);
    return Buffer.concat([len, Buffer.from(type, 'latin1'), data, Buffer.alloc(4)]);
  };
  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  return Buffer.concat([sig, ...chunks.map(([t, d]) => chunk(t, d)), chunk('IEND', Buffer.alloc(0))]);
}

test('PNG: many compressed text chunks are refused early', () => {
  const body = zlib.deflateSync(Buffer.from('comment'));
  const ztxt = ['zTXt', Buffer.concat([Buffer.from('Comment\0\0', 'latin1'), body])];
  const itxt = ['iTXt', Buffer.concat([Buffer.from('Comment\0\x01\0\0\0', 'latin1'), body])];
  assert.doesNotThrow(() => pm.inspectBuffer(pngWith(Array(16).fill(ztxt)), 'png'));
  for (const kind of [ztxt, itxt]) {
    assert.throws(() => pm.inspectBuffer(pngWith(Array(17).fill(kind)), 'png'), { code: 'png-corrupt' });
  }
});

test('HEIC: an iloc box whose extents have no size is refused', () => {
  const box = (type, ...parts) => {
    const data = Buffer.concat(parts);
    const head = Buffer.alloc(8);
    head.writeUInt32BE(data.length + 8);
    head.write(type, 4, 'latin1');
    return Buffer.concat([head, data]);
  };
  // version 0, every field size 0, one item (id 1) with 65535 extents that take no byte.
  const iloc = box('iloc', Buffer.from([0, 0, 0, 0, 0, 0, 0, 1, 0, 1, 0, 0, 0xff, 0xff]));
  const iinf = box('iinf', Buffer.from([0, 0, 0, 0, 0, 0]));
  const file = Buffer.concat([box('ftyp', Buffer.from('heic\0\0\0\0', 'latin1')), box('meta', Buffer.alloc(4), iinf, iloc)]);
  assert.throws(() => pm._internal.heicBlocks(file), { code: 'heic-corrupt' });
});

test('JPEG: MPF entries pointing at the same image are read once', () => {
  const entries = (offsets) => {
    const tiff = Buffer.alloc(26 + offsets.length * 16);
    tiff.write('MM', 0, 'latin1');
    tiff.writeUInt16BE(42, 2);
    tiff.writeUInt32BE(8, 4);
    tiff.writeUInt16BE(1, 8); // one tag: MP entries
    tiff.writeUInt16BE(0xb002, 10);
    tiff.writeUInt16BE(7, 12);
    tiff.writeUInt32BE(offsets.length * 16, 14);
    tiff.writeUInt32BE(26, 18);
    offsets.forEach((off, i) => {
      tiff.writeUInt32BE(4, 26 + i * 16 + 4);
      tiff.writeUInt32BE(off, 26 + i * 16 + 8);
    });
    const payload = Buffer.concat([Buffer.from('MPF\0', 'latin1'), tiff]);
    const head = Buffer.from([0xff, 0xe2, 0, 0]);
    head.writeUInt16BE(payload.length + 2, 2);
    return Buffer.concat([Buffer.from([0xff, 0xd8]), head, payload, Buffer.from([0xff, 0xd9])]);
  };
  // Refused from the index alone: the offsets point nowhere, no image is parsed.
  assert.throws(() => pm.inspectBuffer(entries([9999, 9999]), 'jpeg'), { code: 'jpeg-corrupt', message: /listed twice/ });
  assert.throws(() => pm.inspectBuffer(entries(Array.from({ length: 65 }, (_, i) => 9999 + i)), 'jpeg'), { message: /too many MPF/ });
});
