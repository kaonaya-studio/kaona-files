'use strict';

// Removes the location (or all metadata) from photos found in the Library, before sharing.
// No dependencies (the packaged app ships without node_modules); only Node's zlib.
//
// Rule this module follows: a privacy tool must never report "clean" while location remains.
// Anything it does not fully understand is refused, not passed.
//
// JPEG, WebP and HEIC are edited in place at the same length: metadata payloads are blanked
// or rewritten, nothing moves, so offsets (MPF secondary images, HEIC item locations) stay
// valid. PNG has no offsets: metadata chunks are dropped or rewritten with a new CRC.
// After editing, the output is parsed again and must show no location, and every byte that
// differs must sit inside a metadata payload of the original.

const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const MAX_BYTES = 300 * 1024 * 1024;
// Bounds on crafted files.
const MAX_MPF_IMAGES = 64;
const MAX_COMPRESSED_PNG_CHUNKS = 16;

class MetaError extends Error {
  constructor(code, message) {
    super(message || code);
    this.code = code;
  }
}
const fail = (code, message) => {
  throw new MetaError(code, message);
};

function formatOf(filePath) {
  const ext = path.extname(filePath).toLowerCase();
  if (ext === '.jpg' || ext === '.jpeg' || ext === '.jpe') return 'jpeg';
  if (ext === '.png') return 'png';
  if (ext === '.webp') return 'webp';
  if (ext === '.heic' || ext === '.heif') return 'heic';
  return null;
}

function sniff(buf) {
  if (buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff) return 'jpeg';
  if (buf.length >= 8 && buf.readUInt32BE(0) === 0x89504e47 && buf.readUInt32BE(4) === 0x0d0a1a0a) return 'png';
  if (buf.length >= 12 && buf.toString('latin1', 0, 4) === 'RIFF' && buf.toString('latin1', 8, 12) === 'WEBP') return 'webp';
  if (buf.length >= 12 && buf.toString('latin1', 4, 8) === 'ftyp') {
    const brands = buf.toString('latin1', 8, Math.min(buf.length, 64));
    if (/heic|heix|heim|heis|hevc|hevx|mif1|msf1|avif/.test(brands)) return 'heic';
  }
  return null;
}

// ---------------------------------------------------------------------------
// TIFF (EXIF)
// ---------------------------------------------------------------------------
const TYPE_SIZE = { 1: 1, 2: 1, 3: 2, 4: 4, 5: 8, 6: 1, 7: 1, 8: 2, 9: 4, 10: 8, 11: 4, 12: 8, 13: 4, 16: 8, 17: 8, 18: 8 };
const TAG_ORIENTATION = 0x0112;
const TAG_DATETIME = 0x0132;
const TAG_EXIF_IFD = 0x8769;
const TAG_GPS_IFD = 0x8825;
const TAG_DATETIME_ORIGINAL = 0x9003;
const TAG_OFFSET_TIME_ORIGINAL = 0x9011;
const TAG_MAKE = 0x010f;
const TAG_MODEL = 0x0110;

function tiffReader(t) {
  if (t.length < 8) fail('exif-corrupt');
  const order = t.toString('latin1', 0, 2);
  if (order !== 'II' && order !== 'MM') fail('exif-corrupt');
  const le = order === 'II';
  const check = (o, n) => {
    if (o < 0 || o + n > t.length) fail('exif-corrupt');
  };
  const u16 = (o) => (check(o, 2), le ? t.readUInt16LE(o) : t.readUInt16BE(o));
  const u32 = (o) => (check(o, 4), le ? t.readUInt32LE(o) : t.readUInt32BE(o));
  if (u16(2) !== 42) fail('exif-corrupt');
  return { t, le, u16, u32, check };
}

/** Reads one IFD: entries with the absolute position of their value. */
function readIfd(r, off) {
  r.check(off, 2);
  const count = r.u16(off);
  r.check(off + 2, count * 12 + 4);
  const entries = [];
  for (let i = 0; i < count; i += 1) {
    const pos = off + 2 + i * 12;
    const tag = r.u16(pos);
    const type = r.u16(pos + 2);
    const n = r.u32(pos + 4);
    const unit = TYPE_SIZE[type];
    const size = unit ? unit * n : null;
    let valuePos = pos + 8;
    if (size !== null && size > 4) {
      valuePos = r.u32(pos + 8);
      r.check(valuePos, size);
    }
    entries.push({ tag, type, count: n, size, valuePos, inline: size !== null && size <= 4, pos });
  }
  return { off, count, entries, end: off + 2 + count * 12 + 4, next: r.u32(off + 2 + count * 12) };
}

function asciiValue(r, e) {
  if (!e || e.type !== 2 || e.size === null) return '';
  return r.t.toString('latin1', e.valuePos, e.valuePos + e.size).replace(/\0[\s\S]*$/, '').trim();
}

function shortValue(r, e) {
  if (!e || e.type !== 3 || e.count < 1) return null;
  return r.u16(e.valuePos);
}

/** IFD0, IFD1 (thumbnail) and the sub-IFDs that matter here. */
function walkTiff(t) {
  const r = tiffReader(t);
  const ifd0 = readIfd(r, r.u32(4));
  const ifds = [ifd0];
  if (ifd0.next) {
    try {
      ifds.push(readIfd(r, ifd0.next));
    } catch {
      // A broken thumbnail IFD is ignored for reading; it is wiped in "all" mode.
    }
  }
  const find = (ifd, tag) => ifd.entries.find((e) => e.tag === tag);
  const gpsIfds = [];
  for (const ifd of ifds) {
    const p = find(ifd, TAG_GPS_IFD);
    if (p && p.inline) gpsIfds.push({ pointer: p, ifd: readIfd(r, r.u32(p.valuePos)) });
  }
  let exifIfd = null;
  const ep = find(ifd0, TAG_EXIF_IFD);
  if (ep && ep.inline) exifIfd = readIfd(r, r.u32(ep.valuePos));
  return { r, ifd0, ifds, gpsIfds, exifIfd, find };
}

function inspectTiff(t) {
  const w = walkTiff(t);
  const { r, ifd0, exifIfd, find } = w;
  return {
    gps: w.gpsIfds.some((g) => g.ifd.count > 0),
    orientation: shortValue(r, find(ifd0, TAG_ORIENTATION)) || 1,
    camera: [asciiValue(r, find(ifd0, TAG_MAKE)), asciiValue(r, find(ifd0, TAG_MODEL))].filter(Boolean).join(' '),
    dateTaken: (exifIfd && asciiValue(r, find(exifIfd, TAG_DATETIME_ORIGINAL))) || asciiValue(r, find(ifd0, TAG_DATETIME)),
  };
}

/** Empties every GPS IFD in place: its values are zeroed, then its entry table. */
function stripGpsTiff(t) {
  const w = walkTiff(t);
  for (const g of w.gpsIfds) {
    for (const e of g.ifd.entries) {
      if (e.size === null) fail('exif-corrupt', 'unknown GPS value type');
      if (!e.inline) t.fill(0, e.valuePos, e.valuePos + e.size);
    }
    // Count 0 and next 0: the pointer stays valid and leads to an empty IFD.
    t.fill(0, g.ifd.off, g.ifd.end);
  }
}

/** Rewrites the TIFF in place as a minimal one (orientation, optionally the dates), zero padded. */
function minimalTiff(t, { keepDate }) {
  const w = walkTiff(t);
  const { r, ifd0, exifIfd, find } = w;
  const orientation = shortValue(r, find(ifd0, TAG_ORIENTATION));
  const dt = keepDate ? asciiValue(r, find(ifd0, TAG_DATETIME)) : '';
  const dto = keepDate && exifIfd ? asciiValue(r, find(exifIfd, TAG_DATETIME_ORIGINAL)) : '';
  const oto = keepDate && exifIfd ? asciiValue(r, find(exifIfd, TAG_OFFSET_TIME_ORIGINAL)) : '';

  const ifd0Entries = [];
  if (orientation) ifd0Entries.push({ tag: TAG_ORIENTATION, type: 3, value: orientation });
  if (dt) ifd0Entries.push({ tag: TAG_DATETIME, type: 2, value: dt });
  const exifEntries = [];
  if (dto) exifEntries.push({ tag: TAG_DATETIME_ORIGINAL, type: 2, value: dto });
  if (oto) exifEntries.push({ tag: TAG_OFFSET_TIME_ORIGINAL, type: 2, value: oto });
  if (exifEntries.length) ifd0Entries.push({ tag: TAG_EXIF_IFD, type: 4, value: 0 });

  const ifdSize = (n) => 2 + n * 12 + 4;
  const ifd0Off = 8;
  const exifOff = ifd0Off + ifdSize(ifd0Entries.length);
  let dataOff = exifOff + (exifEntries.length ? ifdSize(exifEntries.length) : 0);
  const out = Buffer.alloc(t.length);
  const le = r.le;
  const w16 = (o, v) => (le ? out.writeUInt16LE(v, o) : out.writeUInt16BE(v, o));
  const w32 = (o, v) => (le ? out.writeUInt32LE(v >>> 0, o) : out.writeUInt32BE(v >>> 0, o));
  const need = (o) => {
    if (o > out.length) fail('exif-too-small');
  };
  out.write(le ? 'II' : 'MM', 0, 'latin1');
  w16(2, 42);
  w32(4, ifd0Off);
  const writeIfd = (off, entries) => {
    need(off + ifdSize(entries.length));
    w16(off, entries.length);
    entries
      .sort((a, b) => a.tag - b.tag)
      .forEach((e, i) => {
        const p = off + 2 + i * 12;
        w16(p, e.tag);
        w16(p + 2, e.type);
        if (e.type === 3) {
          w32(p + 4, 1);
          w16(p + 8, e.value);
        } else if (e.type === 4) {
          w32(p + 4, 1);
          w32(p + 8, e.tag === TAG_EXIF_IFD ? exifOff : e.value);
        } else {
          const bytes = Buffer.from(`${e.value}\0`, 'latin1');
          w32(p + 4, bytes.length);
          if (bytes.length <= 4) bytes.copy(out, p + 8);
          else {
            need(dataOff + bytes.length);
            bytes.copy(out, dataOff);
            w32(p + 8, dataOff);
            dataOff += bytes.length + (bytes.length % 2);
          }
        }
      });
    w32(off + 2 + entries.length * 12, 0);
  };
  writeIfd(ifd0Off, ifd0Entries);
  if (exifEntries.length) writeIfd(exifOff, exifEntries);
  out.copy(t);
}

// ---------------------------------------------------------------------------
// XMP and IPTC
// ---------------------------------------------------------------------------
// Location properties are recognised by namespace, not by prefix: a prefix is only a local alias
// (xmlns:e="http://ns.adobe.com/exif/1.0/" makes e:GPSLatitude the same property as
// exif:GPSLatitude). The usual prefixes are kept for packets whose declaration sits elsewhere.
const XMP_NS_KIND = new Map([
  ['http://ns.adobe.com/exif/1.0/', 'exif'],
  ['http://cipa.jp/exif/1.0/', 'exif'],
  ['http://ns.adobe.com/photoshop/1.0/', 'photoshop'],
  ['http://iptc.org/std/Iptc4xmpCore/1.0/xmlns/', 'iptcCore'],
  ['http://iptc.org/std/Iptc4xmpExt/2008-02-29/', 'iptcExt'],
]);
const XMP_PREFIX_KIND = [
  ['exif', 'exif'],
  ['exifEX', 'exif'],
  ['photoshop', 'photoshop'],
  ['Iptc4xmpCore', 'iptcCore'],
  ['Iptc4xmpExt', 'iptcExt'],
];
const XMP_KIND_NAMES = {
  exif: /^GPS/,
  photoshop: /^(?:City|State|Country)$/,
  iptcCore: /^(?:Location|CountryCode)$/,
  iptcExt: /^(?:City|CountryName|CountryCode|ProvinceState|Sublocation|WorldRegion|LocationName|LocationId|GPS\w+)$/,
};
// Any other vocabulary: a property whose own name says it is a position counts, whatever its
// namespace (drone-dji:GpsLatitude, drone-dji:GpsLongtitude [sic], drone-dji:AbsoluteAltitude…).
const XMP_ANY_LOCATION = /gps|latitude|longt?itude|altitude/i;

/** prefix -> Set of kinds, from the xmlns declarations of the packet plus the usual prefixes. */
function xmpPrefixKinds(text) {
  const kinds = new Map();
  const add = (prefix, kind) => {
    if (!kinds.has(prefix)) kinds.set(prefix, new Set());
    kinds.get(prefix).add(kind);
  };
  for (const [prefix, kind] of XMP_PREFIX_KIND) add(prefix, kind);
  const re = /xmlns:([\w.-]+)\s*=\s*(["'])([^"']*)\2/g;
  let m;
  while ((m = re.exec(text))) {
    const kind = XMP_NS_KIND.get(m[3].trim());
    if (kind) add(m[1], kind);
  }
  return kinds;
}

// Name characters of a qualified name. The text is latin1 (one char per byte), so the bytes of a
// non-ASCII letter count too.
const isXmpNameCode = (c) =>
  (c >= 97 && c <= 122) || (c >= 65 && c <= 90) || (c >= 48 && c <= 57) || c === 95 || c === 45 || c === 46 || c >= 128;

function isXmpLocationName(prefix, local, kinds) {
  if (prefix === 'xmlns' || prefix === 'xml') return false;
  const own = kinds.get(prefix);
  if (own) for (const kind of own) if (XMP_KIND_NAMES[kind].test(local)) return true;
  return XMP_ANY_LOCATION.test(local);
}

/**
 * The next "prefix:name" at or after `from` that is a location property: { index, name }, or
 * null. One pass over the text (no regular expression that could backtrack on a hostile packet).
 */
function nextXmpLocationName(text, from, kinds) {
  let floor = from;
  let colon = text.indexOf(':', from);
  while (colon >= 0) {
    let s = colon;
    while (s > floor && isXmpNameCode(text.charCodeAt(s - 1))) s -= 1;
    let e = colon + 1;
    while (e < text.length && isXmpNameCode(text.charCodeAt(e))) e += 1;
    if (s < colon && e > colon + 1 && isXmpLocationName(text.slice(s, colon), text.slice(colon + 1, e), kinds)) {
      return { index: s, name: text.slice(s, e) };
    }
    // A name never reaches back over a colon already looked at.
    floor = colon + 1;
    colon = text.indexOf(':', e > colon + 1 ? e : colon + 1);
  }
  return null;
}

// UTF-16 or UTF-32 packet read as latin1: "<" and a letter with NUL bytes between them.
const XMP_WIDE = /<\0{1,3}[?/A-Za-z]\0|\0<\0{1,3}[?/A-Za-z]/;
const xmpIsWide = (text) => XMP_WIDE.test(text);
const xmpNarrow = (text) => text.replace(/\0/g, '');

/** True when the text names a location property (extended XMP chunks, wide packets). */
function xmpMentionsLocation(text) {
  const t = xmpIsWide(text) ? xmpNarrow(text) : text;
  return nextXmpLocationName(t, 0, xmpPrefixKinds(t)) !== null;
}

const XMP_ATTR_VALUE = /\s*=\s*(["'])/y;
const XMP_BARE_NAME = /[\w:]*\s*[>/]/y;

/**
 * Finds the value ranges of location properties in an XMP text (latin1, one char per byte).
 * Returns [{ start, end }] of text to blank; throws when a property has a form it cannot read.
 */
function xmpLocationRanges(text) {
  if (xmpIsWide(text)) {
    // Values of a UTF-16 packet cannot be blanked in place by this reader.
    if (xmpMentionsLocation(text)) fail('xmp-unsupported');
    return [];
  }
  const ranges = [];
  const kinds = xmpPrefixKinds(text);
  let from = 0;
  for (;;) {
    const found = nextXmpLocationName(text, from, kinds);
    if (!found) break;
    const at = found.index;
    const name = found.name;
    const after = at + name.length;
    from = after;
    const before = text[at - 1];
    if (before === '<') {
      // Element form: <name ...>value</name>, or <name .../>.
      const close = text.indexOf('>', after);
      if (close < 0) fail('xmp-corrupt');
      if (text[close - 1] === '/') continue;
      const endTag = text.indexOf(`</${name}`, close);
      if (endTag < 0) fail('xmp-corrupt');
      // Blank every text node inside (values may sit in rdf:Alt / rdf:Seq / rdf:li).
      let i = close + 1;
      while (i < endTag) {
        const lt = text.indexOf('<', i);
        const stop = lt < 0 || lt > endTag ? endTag : lt;
        if (stop > i) ranges.push({ start: i, end: stop });
        if (stop === endTag) break;
        const gt = text.indexOf('>', stop);
        if (gt < 0 || gt > endTag) fail('xmp-corrupt');
        i = gt + 1;
      }
      from = endTag + 2 + name.length;
    } else if (before === '/') {
      continue; // closing tag already handled
    } else {
      // Attribute form: name="value".
      XMP_ATTR_VALUE.lastIndex = after;
      const eq = XMP_ATTR_VALUE.exec(text);
      if (!eq) {
        // Name mentioned in another way (e.g. in a namespace or a structure): only fine if blank.
        XMP_BARE_NAME.lastIndex = after;
        if (!XMP_BARE_NAME.test(text)) fail('xmp-unsupported');
        from = XMP_BARE_NAME.lastIndex;
        continue;
      }
      const start = XMP_ATTR_VALUE.lastIndex;
      const end = text.indexOf(eq[1], start);
      if (end < 0) fail('xmp-corrupt');
      ranges.push({ start, end });
      from = end + 1;
    }
  }
  return ranges.filter((x) => /\S/.test(text.slice(x.start, x.end)));
}

function blankRanges(buf, base, ranges) {
  for (const x of ranges) buf.fill(0x20, base + x.start, base + x.end);
}

const MINIMAL_XMP =
  '<?xpacket begin="﻿" id="W5M0MpCehiHzreSzNTczkc9d"?><x:xmpmeta xmlns:x="adobe:ns:meta/"/>';
const XMP_TRAILER = '<?xpacket end="w"?>';

/** Replaces an XMP packet in place by an empty one padded with spaces (or spaces only if too small). */
function minimalXmp(buf, start, end) {
  const head = Buffer.from(MINIMAL_XMP, 'utf8');
  const tail = Buffer.from(XMP_TRAILER, 'latin1');
  const len = end - start;
  if (len < head.length + tail.length) {
    buf.fill(0x20, start, end);
    return;
  }
  buf.fill(0x20, start, end);
  head.copy(buf, start);
  tail.copy(buf, end - tail.length);
}

const IPTC_LOCATION = new Set([26, 27, 90, 92, 95, 100, 101]);

/** Walks Photoshop image resources (APP13). Calls visit(id, dataStart, dataEnd). */
function walkPhotoshop(buf, start, end, visit) {
  let p = start;
  while (p + 12 <= end) {
    if (buf.toString('latin1', p, p + 4) !== '8BIM') {
      if (buf.slice(p, end).every((b) => b === 0)) return;
      fail('iptc-corrupt');
    }
    const id = buf.readUInt16BE(p + 4);
    const nameLen = buf[p + 6];
    let q = p + 6 + 1 + nameLen;
    if ((1 + nameLen) % 2) q += 1;
    if (q + 4 > end) fail('iptc-corrupt');
    const size = buf.readUInt32BE(q);
    const dataStart = q + 4;
    const dataEnd = dataStart + size;
    if (dataEnd > end) fail('iptc-corrupt');
    visit(id, dataStart, dataEnd);
    p = dataEnd + (size % 2);
  }
}

/** Walks IPTC IIM datasets. Calls visit(record, dataset, dataStart, dataEnd). */
function walkIim(buf, start, end, visit) {
  let p = start;
  while (p < end) {
    if (buf[p] === 0) break; // padding
    if (buf[p] !== 0x1c || p + 5 > end) fail('iptc-corrupt');
    const record = buf[p + 1];
    const dataset = buf[p + 2];
    const len = buf.readUInt16BE(p + 3);
    if (len & 0x8000) fail('iptc-unsupported');
    const ds = p + 5;
    if (ds + len > end) fail('iptc-corrupt');
    visit(record, dataset, ds, ds + len);
    p = ds + len;
  }
}

// ---------------------------------------------------------------------------
// Blocks: every format is turned into a list of metadata blocks of the original buffer.
// kind: exif (TIFF), xmp, xmp-ext, photoshop, comment, app (other APPn), mpf
// ---------------------------------------------------------------------------
/** Parses one JPEG from `start`; returns its segments and the position after its EOI. */
function parseJpeg(buf, start) {
  if (buf[start] !== 0xff || buf[start + 1] !== 0xd8) fail('jpeg-corrupt');
  const segments = [];
  let p = start + 2;
  for (;;) {
    if (p + 1 >= buf.length) fail('jpeg-corrupt', 'no end of image');
    if (buf[p] !== 0xff) fail('jpeg-corrupt');
    while (buf[p + 1] === 0xff) p += 1; // fill bytes
    const marker = buf[p + 1];
    if (marker === 0xd9) return { segments, eoi: p + 2 };
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      p += 2;
      continue;
    }
    if (p + 4 > buf.length) fail('jpeg-corrupt');
    const len = buf.readUInt16BE(p + 2);
    const dataStart = p + 4;
    const dataEnd = p + 2 + len;
    if (len < 2 || dataEnd > buf.length) fail('jpeg-corrupt');
    segments.push({ marker, pos: p, dataStart, dataEnd });
    p = dataEnd;
    if (marker === 0xda) {
      // Entropy-coded data up to the next real marker.
      while (p + 1 < buf.length) {
        if (buf[p] === 0xff) {
          const n = buf[p + 1];
          if (n === 0x00 || (n >= 0xd0 && n <= 0xd7)) {
            p += 2;
            continue;
          }
          if (n === 0xff) {
            p += 1;
            continue;
          }
          break;
        }
        p += 1;
      }
    }
  }
}

const sigAt = (buf, s, sig) => buf.length >= s + sig.length && buf.toString('latin1', s, s + sig.length) === sig;

function jpegBlocks(buf, start, blocks, depth = 0) {
  const { segments, eoi } = parseJpeg(buf, start);
  let mpf = null;
  for (const seg of segments) {
    const { marker, dataStart: s, dataEnd: e } = seg;
    if (marker === 0xe1 && sigAt(buf, s, 'Exif\0')) {
      blocks.push({ kind: 'exif', start: s + 6, end: e });
    } else if (marker === 0xe1 && sigAt(buf, s, 'http://ns.adobe.com/xap/1.0/\0')) {
      blocks.push({ kind: 'xmp', start: s + 29, end: e });
    } else if (marker === 0xe1 && sigAt(buf, s, 'http://ns.adobe.com/xmp/extension/\0')) {
      blocks.push({ kind: 'xmp-ext', start: s + 35 + 40, end: e });
    } else if (marker === 0xed && sigAt(buf, s, 'Photoshop 3.0\0')) {
      blocks.push({ kind: 'photoshop', start: s + 14, end: e });
    } else if (marker === 0xfe) {
      blocks.push({ kind: 'comment', start: s, end: e });
    } else if (marker === 0xe2 && sigAt(buf, s, 'MPF\0')) {
      mpf = { tiffStart: s + 4, end: e };
    } else if (marker >= 0xe1 && marker <= 0xef) {
      const keep =
        (marker === 0xe2 && sigAt(buf, s, 'ICC_PROFILE\0')) || (marker === 0xee && sigAt(buf, s, 'Adobe'));
      if (!keep) blocks.push({ kind: 'app', start: s, end: e });
    }
  }
  const images = [];
  if (mpf && depth === 0) {
    // MP entries (tag 0xB002): 16 bytes each, offsets relative to the MPF TIFF header.
    const t = buf.subarray(mpf.tiffStart, mpf.end);
    const r = tiffReader(t);
    const ifd = readIfd(r, r.u32(4));
    const entry = ifd.entries.find((x) => x.tag === 0xb002);
    if (!entry || entry.size === null) fail('jpeg-corrupt', 'MPF without entries');
    // The whole index is checked before any image it names is parsed: a real file has
    // a handful of images, each one listed once.
    const listed = [];
    const offsets = new Set();
    for (let i = 0; i + 16 <= entry.size; i += 16) {
      const size = r.u32(entry.valuePos + i + 4);
      const off = r.u32(entry.valuePos + i + 8);
      if (off === 0) continue; // the primary image
      if (offsets.has(off)) fail('jpeg-corrupt', 'MPF image listed twice');
      offsets.add(off);
      if (listed.push({ size, off }) > MAX_MPF_IMAGES) fail('jpeg-corrupt', 'too many MPF images');
    }
    for (const { size, off } of listed) {
      const at = mpf.tiffStart + off;
      if (at + size > buf.length || at < eoi) fail('jpeg-corrupt', 'MPF image out of range');
      const sub = jpegBlocks(buf, at, blocks, depth + 1);
      images.push({ start: at, end: sub.eoi });
    }
  }
  return { eoi, images };
}

function jpegAllBlocks(buf) {
  const blocks = [];
  const { eoi, images } = jpegBlocks(buf, 0, blocks);
  // Bytes after the primary image must be secondary images, padding or a vendor trailer.
  // Whole JPEGs appended without an MPF index (Google Ultra HDR gain maps) are secondary
  // images too, and are cleaned like the first one.
  //
  // Vendor data after the last image (Pixel "aecDebug", Samsung SEF…) is not image data and
  // is cut off when cleaning (`trailerStart`); a motion-photo video is refused instead, so a
  // video is never dropped silently. Unknown data between two indexed images is refused.
  const covered = images.sort((a, b) => a.start - b.start);
  let p = eoi;
  let secondary = images.length;
  let trailerStart = null;
  const appended = (from, to, last) => {
    let q = from;
    for (;;) {
      const runStart = q; // end of the previous image: padding and trailer are cut from here
      while (q < to && (buf[q] === 0 || (buf[q] === 0xff && buf[q + 1] !== 0xd8))) q += 1;
      if (q >= to) return;
      let sub = null;
      if (buf[q] === 0xff && buf[q + 1] === 0xd8 && buf[q + 2] === 0xff) {
        const mark = blocks.length;
        try {
          sub = jpegBlocks(buf, q, blocks, 1);
          if (sub.eoi > to) sub = null;
        } catch {
          sub = null;
        }
        if (!sub) blocks.length = mark;
      }
      if (!sub) {
        if (!last) fail('trailer');
        if (buf.indexOf('ftyp', q, 'latin1') >= 0) fail('motion-photo');
        trailerStart = runStart;
        return;
      }
      secondary += 1;
      q = sub.eoi;
    }
  };
  for (const im of covered) {
    if (im.start < p) fail('jpeg-corrupt', 'overlapping images');
    appended(p, im.start, false);
    p = im.end;
  }
  appended(p, buf.length, true);
  return { blocks, secondary, trailerStart };
}

function isPadding(buf, start, end) {
  for (let i = start; i < end; i += 1) if (buf[i] !== 0 && buf[i] !== 0xff) return false;
  return true;
}

function pngChunks(buf) {
  if (sniff(buf) !== 'png') fail('png-corrupt');
  const chunks = [];
  let p = 8;
  let compressed = 0;
  while (p < buf.length) {
    if (p + 12 > buf.length) fail('png-corrupt');
    const len = buf.readUInt32BE(p);
    const type = buf.toString('latin1', p + 4, p + 8);
    const end = p + 12 + len;
    if (end > buf.length) fail('png-corrupt');
    chunks.push({ type, pos: p, dataStart: p + 8, dataEnd: p + 8 + len, end });
    // Each compressed text chunk can expand to 64 MB: counted before any is inflated.
    if (type === 'zTXt' || (type === 'iTXt' && isCompressedItxt(buf.subarray(p + 8, p + 8 + len)))) {
      compressed += 1;
      if (compressed > MAX_COMPRESSED_PNG_CHUNKS) fail('png-corrupt', 'too many compressed text chunks');
    }
    p = end;
    if (type === 'IEND') break;
  }
  if (!chunks.length || chunks[chunks.length - 1].type !== 'IEND') fail('png-corrupt');
  if (p < buf.length && !isPadding(buf, p, buf.length)) fail('trailer');
  return chunks;
}

/** iTXt: keyword, NUL, then the compression flag. */
function isCompressedItxt(data) {
  const nul = data.indexOf(0);
  return nul >= 0 && data[nul + 1] === 1;
}

function pngTextInfo(buf, c) {
  const data = buf.subarray(c.dataStart, c.dataEnd);
  const nul = data.indexOf(0);
  const keyword = nul >= 0 ? data.toString('latin1', 0, nul) : '';
  let text = '';
  let compressed = false;
  if (c.type === 'tEXt') text = data.toString('latin1', nul + 1);
  else if (c.type === 'zTXt') {
    compressed = true;
    text = inflate(data.subarray(nul + 2)).toString('latin1');
  } else if (c.type === 'iTXt') {
    compressed = data[nul + 1] === 1;
    let q = nul + 3;
    const lang = data.indexOf(0, q);
    const tkey = data.indexOf(0, lang + 1);
    if (lang < 0 || tkey < 0) fail('png-corrupt');
    q = tkey + 1;
    const body = data.subarray(q);
    text = (compressed ? inflate(body) : body).toString('latin1');
    return { keyword, text, compressed, textStart: c.dataStart + q };
  }
  return { keyword, text, compressed, textStart: c.type === 'tEXt' ? c.dataStart + nul + 1 : -1 };
}

function inflate(b) {
  try {
    return zlib.inflateSync(b, { maxOutputLength: 64 * 1024 * 1024 });
  } catch {
    fail('png-corrupt');
  }
}

const CRC_TABLE = (() => {
  const t = new Uint32Array(256);
  for (let n = 0; n < 256; n += 1) {
    let c = n;
    for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
    t[n] = c >>> 0;
  }
  return t;
})();
function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) c = CRC_TABLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

function webpChunks(buf) {
  if (sniff(buf) !== 'webp') fail('webp-corrupt');
  const riffEnd = 8 + buf.readUInt32LE(4);
  if (riffEnd > buf.length) fail('webp-corrupt');
  const chunks = [];
  let p = 12;
  while (p + 8 <= riffEnd) {
    const type = buf.toString('latin1', p, p + 4);
    const size = buf.readUInt32LE(p + 4);
    const dataEnd = p + 8 + size;
    if (dataEnd > riffEnd) fail('webp-corrupt');
    chunks.push({ type, dataStart: p + 8, dataEnd });
    p = dataEnd + (size % 2);
  }
  if (!isPadding(buf, riffEnd, buf.length)) fail('trailer');
  return chunks;
}

// --- HEIC (ISO BMFF) ---
function boxes(buf, start, end) {
  const out = [];
  let p = start;
  while (p + 8 <= end) {
    let size = buf.readUInt32BE(p);
    const type = buf.toString('latin1', p + 4, p + 8);
    let header = 8;
    if (size === 1) {
      if (p + 16 > end) fail('heic-corrupt');
      size = Number(buf.readBigUInt64BE(p + 8));
      header = 16;
    } else if (size === 0) size = end - p;
    if (size < header || p + size > end) fail('heic-corrupt');
    out.push({ type, start: p, dataStart: p + header, end: p + size });
    p += size;
  }
  return out;
}

function readUIntN(buf, p, n) {
  if (n === 0) return 0;
  if (n === 4) return buf.readUInt32BE(p);
  if (n === 8) {
    const v = buf.readBigUInt64BE(p);
    if (v > BigInt(Number.MAX_SAFE_INTEGER)) fail('heic-corrupt');
    return Number(v);
  }
  fail('heic-unsupported');
}

function heicBlocks(buf) {
  const top = boxes(buf, 0, buf.length);
  const meta = top.find((b) => b.type === 'meta');
  if (!meta) fail('heic-corrupt');
  const kids = boxes(buf, meta.dataStart + 4, meta.end);
  const iinf = kids.find((b) => b.type === 'iinf');
  const iloc = kids.find((b) => b.type === 'iloc');
  const idat = kids.find((b) => b.type === 'idat');
  if (!iinf || !iloc) fail('heic-corrupt');

  const items = new Map();
  const iinfVersion = buf[iinf.dataStart];
  const infeStart = iinf.dataStart + 4 + (iinfVersion === 0 ? 2 : 4);
  for (const infe of boxes(buf, infeStart, iinf.end)) {
    if (infe.type !== 'infe') continue;
    const v = buf[infe.dataStart];
    if (v < 2) continue;
    let p = infe.dataStart + 4;
    const id = v === 2 ? buf.readUInt16BE(p) : buf.readUInt32BE(p);
    p += (v === 2 ? 2 : 4) + 2;
    const type = buf.toString('latin1', p, p + 4);
    p += 4;
    const nameEnd = buf.indexOf(0, p);
    let contentType = '';
    if (type === 'mime' && nameEnd >= 0 && nameEnd < infe.end) {
      const ctEnd = buf.indexOf(0, nameEnd + 1);
      contentType = buf.toString('latin1', nameEnd + 1, ctEnd < 0 || ctEnd > infe.end ? infe.end : ctEnd);
    }
    items.set(id, { type, contentType });
  }

  // iloc
  let p = iloc.dataStart;
  const v = buf[p];
  p += 4;
  const offsetSize = buf[p] >> 4;
  const lengthSize = buf[p] & 15;
  const baseOffsetSize = buf[p + 1] >> 4;
  const indexSize = v === 1 || v === 2 ? buf[p + 1] & 15 : 0;
  p += 2;
  const itemCount = v < 2 ? buf.readUInt16BE(p) : buf.readUInt32BE(p);
  p += v < 2 ? 2 : 4;
  const blocks = [];
  for (let i = 0; i < itemCount; i += 1) {
    const id = v < 2 ? buf.readUInt16BE(p) : buf.readUInt32BE(p);
    p += v < 2 ? 2 : 4;
    let method = 0;
    if (v === 1 || v === 2) {
      method = buf.readUInt16BE(p) & 15;
      p += 2;
    }
    p += 2; // data_reference_index
    const base = readUIntN(buf, p, baseOffsetSize);
    p += baseOffsetSize;
    const extentCount = buf.readUInt16BE(p);
    p += 2;
    // Extents without a length cannot be several: with zero-size fields, 65 535 of them would
    // cost no byte in the file.
    if (extentCount > 1 && lengthSize === 0) fail('heic-corrupt', 'extents without a size');
    const extents = [];
    for (let k = 0; k < extentCount; k += 1) {
      p += indexSize;
      const off = readUIntN(buf, p, offsetSize);
      p += offsetSize;
      const len = readUIntN(buf, p, lengthSize);
      p += lengthSize;
      extents.push({ off, len });
    }
    if (p > iloc.end) fail('heic-corrupt');
    const item = items.get(id);
    if (!item) continue;
    const kind =
      item.type === 'Exif' ? 'heic-exif' : item.type === 'mime' && /rdf\+xml/i.test(item.contentType) ? 'xmp' : null;
    if (!kind) continue;
    if (method === 2) fail('heic-unsupported');
    const origin = method === 1 ? (idat ? idat.dataStart : fail('heic-corrupt')) : 0;
    const ranges = extents.map((x) => {
      const s = origin + base + x.off;
      const e = x.len === 0 ? (method === 1 ? idat.end : buf.length) : s + x.len;
      if (e > buf.length) fail('heic-corrupt');
      return { start: s, end: e };
    });
    blocks.push({ kind, ranges });
  }
  return blocks;
}

// A block whose bytes may be split across extents (HEIC) is edited through a gathered copy.
function gather(buf, ranges) {
  return Buffer.concat(ranges.map((x) => buf.subarray(x.start, x.end)));
}
function scatter(buf, ranges, data) {
  let q = 0;
  for (const x of ranges) {
    data.copy(buf, x.start, q, q + (x.end - x.start));
    q += x.end - x.start;
  }
}

function heicTiff(data) {
  if (data.length < 4) fail('heic-corrupt');
  const off = 4 + data.readUInt32BE(0);
  if (off >= data.length) fail('heic-corrupt');
  return data.subarray(off);
}

// ---------------------------------------------------------------------------
// Inspect / clean
// ---------------------------------------------------------------------------
function emptyReport(format) {
  return {
    format,
    gps: false,
    xmp: false,
    xmpLocation: false,
    iptc: false,
    iptcLocation: false,
    comment: false,
    other: false,
    camera: '',
    dateTaken: '',
    orientation: 1,
    secondaryImages: 0,
    trailer: false,
  };
}

function mergeTiff(report, t) {
  const info = inspectTiff(t);
  report.gps = report.gps || info.gps;
  if (!report.camera) report.camera = info.camera;
  if (!report.dateTaken) report.dateTaken = info.dateTaken;
  if (report.orientation === 1) report.orientation = info.orientation;
}

/**
 * True when an XMP text holds something beyond its wrapper: the <?xpacket …?> instructions and
 * one empty <x:xmpmeta …/>. Read with indexOf only: a packet made of unclosed "<?xpacket" must
 * not cost more than one pass.
 */
function xmpHasContent(text) {
  let i = 0;
  let metaSeen = false;
  // Position of the first ">" at or after `i`, looked up again only once `i` has passed it.
  let gt = -2;
  const nextGt = (pos) => {
    if (gt !== -1 && gt < pos) gt = text.indexOf('>', pos);
    return gt;
  };
  // Same for the next "<x:xmpmeta": a search that found nothing is not run again.
  let metaAt = -2;
  const nextMeta = (pos) => {
    if (metaSeen) return -1;
    if (metaAt !== -1 && metaAt < pos) metaAt = text.indexOf('<x:xmpmeta', pos);
    return metaAt;
  };
  for (;;) {
    const pi = text.indexOf('<?xpacket', i);
    const meta = nextMeta(i);
    const next = pi >= 0 && (meta < 0 || pi < meta) ? pi : meta;
    if (next < 0) break;
    if (/\S/.test(text.slice(i, next))) return true;
    const close = nextGt(next);
    // A wrapper ends at its first ">": "?>" for the instruction, "/>" for the empty element.
    const isWrapper = close >= 0 && text[close - 1] === (next === pi ? '?' : '/') && close - next >= (next === pi ? 10 : 11);
    if (!isWrapper) return true;
    if (next !== pi) metaSeen = true;
    i = close + 1;
  }
  return /\S/.test(text.slice(i));
}

function mergeXmp(report, text) {
  if (xmpHasContent(text)) report.xmp = true;
  // A UTF-16 packet is reported (and refused by "location" cleaning) rather than read as clean.
  if (xmpIsWide(text) ? xmpMentionsLocation(text) : xmpLocationRanges(text).length) report.xmpLocation = true;
}

function mergePhotoshop(report, buf, start, end) {
  walkPhotoshop(buf, start, end, (id, s, e) => {
    if (id === 0x0404) {
      walkIim(buf, s, e, (record, dataset, ds, de) => {
        if (record === 2 && dataset !== 0 && /\S/.test(buf.toString('latin1', ds, de))) {
          report.iptc = true;
          if (IPTC_LOCATION.has(dataset)) report.iptcLocation = true;
        }
      });
    } else if (id === 0x0422 || id === 0x0423) {
      if (e - s >= 8 && !buf.subarray(s, e).every((b) => b === 0)) mergeTiff(report, buf.subarray(s, e));
    } else if (id === 0x0424) {
      mergeXmp(report, buf.toString('latin1', s, e));
    }
  });
}

/** What the file holds. Throws MetaError when it cannot be read with certainty. */
function inspectBuffer(buf, format) {
  const report = emptyReport(format);
  if (format === 'jpeg') {
    const { blocks, secondary, trailerStart } = jpegAllBlocks(buf);
    report.secondaryImages = secondary;
    report.trailer = trailerStart !== null;
    for (const b of blocks) {
      if (b.kind === 'exif') mergeTiff(report, buf.subarray(b.start, b.end));
      else if (b.kind === 'xmp') mergeXmp(report, buf.toString('latin1', b.start, b.end));
      else if (b.kind === 'xmp-ext') {
        const text = buf.toString('latin1', b.start, b.end);
        if (/\S/.test(text)) report.xmp = true;
        if (xmpMentionsLocation(text)) report.xmpLocation = true;
      } else if (b.kind === 'photoshop') mergePhotoshop(report, buf, b.start, b.end);
      else if (b.kind === 'comment') report.comment = report.comment || /[^\0\s]/.test(buf.toString('latin1', b.start, b.end));
      else if (b.kind === 'app') report.other = report.other || !buf.subarray(b.start, b.end).every((x) => x === 0);
    }
  } else if (format === 'png') {
    for (const c of pngChunks(buf)) {
      if (c.type === 'eXIf') mergeTiff(report, buf.subarray(c.dataStart, c.dataEnd));
      else if (c.type === 'tEXt' || c.type === 'zTXt' || c.type === 'iTXt') {
        const info = pngTextInfo(buf, c);
        if (info.keyword === 'XML:com.adobe.xmp') mergeXmp(report, info.text);
        else if (/^Raw profile type (exif|APP1)$/i.test(info.keyword)) {
          report.gps = true; // hex-encoded EXIF copy: not read here, always treated as location
        } else report.comment = true;
      } else if (c.type === 'tIME' || c.type === 'caBX') report.other = true;
    }
  } else if (format === 'webp') {
    for (const c of webpChunks(buf)) {
      if (c.type === 'EXIF') mergeTiff(report, webpTiff(buf, c));
      else if (c.type === 'XMP ') mergeXmp(report, buf.toString('latin1', c.dataStart, c.dataEnd));
    }
  } else if (format === 'heic') {
    for (const b of heicBlocks(buf)) {
      const data = gather(buf, b.ranges);
      if (b.kind === 'heic-exif') mergeTiff(report, heicTiff(data));
      else mergeXmp(report, data.toString('latin1'));
    }
  } else fail('unsupported-format');
  report.hasLocation = report.gps || report.xmpLocation || report.iptcLocation;
  return report;
}

function webpTiff(buf, c) {
  const s = sigAt(buf, c.dataStart, 'Exif\0\0') ? c.dataStart + 6 : c.dataStart;
  return buf.subarray(s, c.dataEnd);
}

function cleanXmpRegion(buf, start, end, mode) {
  if (mode === 'all') minimalXmp(buf, start, end);
  else blankRanges(buf, start, xmpLocationRanges(buf.toString('latin1', start, end)));
}

function cleanTiffRegion(t, mode, opts) {
  if (mode === 'all') minimalTiff(t, opts);
  else stripGpsTiff(t);
}

function cleanPhotoshop(buf, start, end, mode, opts) {
  walkPhotoshop(buf, start, end, (id, s, e) => {
    if (id === 0x0404) {
      walkIim(buf, s, e, (record, dataset, ds, de) => {
        if (record !== 2 || dataset === 0) return;
        if (mode === 'all' || IPTC_LOCATION.has(dataset)) buf.fill(0x20, ds, de);
      });
    } else if (id === 0x0422 || id === 0x0423) {
      if (e - s >= 8 && !buf.subarray(s, e).every((b) => b === 0)) cleanTiffRegion(buf.subarray(s, e), mode, opts);
    } else if (id === 0x0424) {
      cleanXmpRegion(buf, s, e, mode);
    } else if (mode === 'all' && (id === 0x040c || id === 0x0409 || id === 0x041e)) {
      buf.fill(0, s, e); // thumbnails and URL list
    }
  });
}

/**
 * Returns { out, changed } for mode 'location' or 'all'. `opts.keepDate` keeps the date taken in 'all'.
 * Never touches image data; see verify().
 */
function cleanBuffer(input, format, mode, opts = {}) {
  if (mode !== 'location' && mode !== 'all') fail('bad-mode');
  if (format === 'png') return cleanPng(input, mode, opts);
  let buf = Buffer.from(input); // same length, edited in place
  if (format === 'jpeg') {
    const { blocks, trailerStart } = jpegAllBlocks(buf);
    for (const b of blocks) {
      if (b.kind === 'exif') cleanTiffRegion(buf.subarray(b.start, b.end), mode, opts);
      else if (b.kind === 'xmp') cleanXmpRegion(buf, b.start, b.end, mode);
      else if (b.kind === 'xmp-ext') {
        const text = buf.toString('latin1', b.start, b.end);
        if (mode === 'all') buf.fill(0x20, b.start, b.end);
        else if (xmpMentionsLocation(text)) fail('xmp-extended');
      } else if (b.kind === 'photoshop') cleanPhotoshop(buf, b.start, b.end, mode, opts);
      else if (mode === 'all' && b.kind === 'comment') buf.fill(0x20, b.start, b.end);
      else if (mode === 'all' && b.kind === 'app') buf.fill(0, b.start, b.end);
    }
    // Vendor data after the last image is cut off (see jpegAllBlocks).
    if (trailerStart !== null) buf = Buffer.from(buf.subarray(0, trailerStart));
  } else if (format === 'webp') {
    for (const c of webpChunks(buf)) {
      if (c.type === 'EXIF') cleanTiffRegion(webpTiff(buf, c), mode, opts);
      else if (c.type === 'XMP ') cleanXmpRegion(buf, c.dataStart, c.dataEnd, mode);
    }
  } else if (format === 'heic') {
    for (const b of heicBlocks(buf)) {
      const data = gather(buf, b.ranges);
      if (b.kind === 'heic-exif') cleanTiffRegion(heicTiff(data), mode, opts);
      else cleanXmpRegion(data, 0, data.length, mode);
      scatter(buf, b.ranges, data);
    }
  } else fail('unsupported-format');
  return { out: buf, changed: !buf.equals(input) };
}

const PNG_DROP_ALL = new Set(['tEXt', 'zTXt', 'iTXt', 'tIME', 'caBX']);

function cleanPng(input, mode, opts) {
  const parts = [input.subarray(0, 8)];
  for (const c of pngChunks(input)) {
    const raw = input.subarray(c.pos, c.end);
    if (c.type === 'eXIf') {
      const chunk = Buffer.from(raw);
      cleanTiffRegion(chunk.subarray(8, chunk.length - 4), mode, opts);
      chunk.writeUInt32BE(crc32(chunk.subarray(4, chunk.length - 4)), chunk.length - 4);
      parts.push(chunk);
    } else if (c.type === 'tEXt' || c.type === 'zTXt' || c.type === 'iTXt') {
      if (mode === 'all') continue;
      const info = pngTextInfo(input, c);
      if (/^Raw profile type (exif|APP1)$/i.test(info.keyword)) continue;
      if (info.keyword === 'XML:com.adobe.xmp' && xmpLocationRanges(info.text).length) {
        if (info.compressed) continue; // cannot blank in place: dropped
        const chunk = Buffer.from(raw);
        const base = info.textStart - c.pos;
        blankRanges(chunk, base, xmpLocationRanges(info.text));
        chunk.writeUInt32BE(crc32(chunk.subarray(4, chunk.length - 4)), chunk.length - 4);
        parts.push(chunk);
        continue;
      }
      parts.push(raw);
    } else if (mode === 'all' && PNG_DROP_ALL.has(c.type)) {
      continue;
    } else parts.push(raw);
  }
  const out = Buffer.concat(parts);
  return { out, changed: !out.equals(input) };
}

/** Byte ranges of the original that cleaning may change (same-length formats). */
function editableRanges(buf, format) {
  if (format === 'jpeg') return jpegAllBlocks(buf).blocks.map((b) => ({ start: b.start, end: b.end }));
  if (format === 'webp')
    return webpChunks(buf)
      .filter((c) => c.type === 'EXIF' || c.type === 'XMP ')
      .map((c) => ({ start: c.dataStart, end: c.dataEnd }));
  if (format === 'heic') return heicBlocks(buf).flatMap((b) => b.ranges);
  return [];
}

const PNG_METADATA = new Set(['eXIf', 'tEXt', 'zTXt', 'iTXt', 'tIME', 'caBX']);

/**
 * Checks a cleaned buffer against its original: same image bytes, and no location left
 * (no metadata at all beyond orientation/date in 'all' mode). Throws MetaError('verify-…').
 */
function verify(original, cleaned, format, mode) {
  if (format === 'png') {
    const keep = (buf) =>
      pngChunks(buf)
        .filter((c) => !PNG_METADATA.has(c.type))
        .map((c) => buf.subarray(c.pos, c.end));
    const a = keep(original);
    const b = keep(cleaned);
    if (a.length !== b.length || a.some((x, i) => !x.equals(b[i]))) fail('verify-image');
  } else {
    const cut = format === 'jpeg' ? jpegAllBlocks(original).trailerStart : null;
    const expected = cut === null ? original.length : cut;
    if (cleaned.length !== expected) fail('verify-image');
    const ranges = editableRanges(original, format).sort((x, y) => x.start - y.start);
    let r = 0;
    for (let i = 0; i < expected; i += 1) {
      if (original[i] === cleaned[i]) continue;
      while (r < ranges.length && ranges[r].end <= i) r += 1;
      if (r >= ranges.length || i < ranges[r].start) fail('verify-image');
    }
  }
  const after = inspectBuffer(cleaned, format);
  if (after.hasLocation || after.trailer) fail('verify-location');
  if (mode === 'all' && (after.xmp || after.iptc || after.comment || after.camera)) fail('verify-metadata');
  return after;
}

/** Reads and inspects a file on disk. */
async function inspectFile(filePath) {
  const format = formatOf(filePath);
  if (!format) fail('unsupported-format');
  const stat = await fs.promises.stat(filePath);
  if (stat.size > MAX_BYTES) fail('too-large');
  const buf = await fs.promises.readFile(filePath);
  if (sniff(buf) !== format) fail('format-mismatch');
  return inspectBuffer(buf, format);
}

/**
 * Cleans one file. output: { kind: 'copy', name } (new file next to it, never overwrites)
 * or { kind: 'replace' } (temp file, checked, then renamed over the original).
 * The modification date of the original is kept. Returns { report, outPath, changed }.
 */
async function cleanFile(filePath, mode, output, opts = {}) {
  const format = formatOf(filePath);
  if (!format) fail('unsupported-format');
  const stat = await fs.promises.stat(filePath);
  if (stat.size > MAX_BYTES) fail('too-large');
  const original = await fs.promises.readFile(filePath);
  if (sniff(original) !== format) fail('format-mismatch');
  const { out, changed } = cleanBuffer(original, format, mode, opts);
  const report = verify(original, out, format, mode);
  if (opts.checkImage) await opts.checkImage(out, format, original);
  const dir = path.dirname(filePath);
  if (output.kind === 'replace' && !changed) return { report, outPath: filePath, changed: false };
  // A copy is created exclusively ('wx': an existing file is never overwritten); a replacement
  // goes through a temp file renamed over the original once it reads back identical.
  const target = output.kind === 'copy' ? path.join(dir, output.name) : filePath;
  const writePath =
    output.kind === 'copy' ? target : path.join(dir, `.${path.basename(filePath)}.${process.pid}-${Date.now()}.kaona-tmp`);
  let created = false;
  try {
    await fs.promises.writeFile(writePath, out, { flag: 'wx' });
    created = true;
    const back = await fs.promises.readFile(writePath);
    if (!back.equals(out)) fail('write-mismatch');
    await fs.promises.utimes(writePath, stat.atime, stat.mtime);
    if (writePath !== target) await fs.promises.rename(writePath, target);
  } catch (err) {
    if (created) await fs.promises.rm(writePath, { force: true }).catch(() => {});
    if (err && err.code === 'EEXIST') throw new MetaError('exists');
    throw err;
  }
  return { report, outPath: target, changed: true };
}

module.exports = {
  MetaError,
  formatOf,
  sniff,
  inspectBuffer,
  cleanBuffer,
  verify,
  inspectFile,
  cleanFile,
  crc32,
  xmpLocationRanges,
  // for tests
  _internal: { stripGpsTiff, minimalTiff, inspectTiff, parseJpeg, jpegAllBlocks, heicBlocks, pngChunks, webpChunks },
};
