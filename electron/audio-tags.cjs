// Audio tags (batch editing): MP3 (ID3v2.3 / 2.4) and FLAC (Vorbis comments +
// pictures), without dependencies (the packaged app ships no node_modules).
//
// Rules:
// - Patch semantics: only the fields the user changed are written; every other frame, comment
//   and metadata block is copied byte for byte.
// - The audio itself is never touched: a write builds a temp file next to the original (new tag +
//   the original audio bytes), re-reads it, checks that the audio bytes hash the same, and only
//   then replaces the original. Any failure leaves the original as it was.
// - Files this code does not fully understand (ID3v2.2, unsynchronised tags, compressed or
//   encrypted frames that would need rewriting) are reported and left alone.
'use strict';

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const FIELDS = [
  'title',
  'artist',
  'album',
  'albumArtist',
  'year',
  'track',
  'disc',
  'genre',
  'composer',
  'comment',
];

const MAX_COVER_BYTES = 10 * 1024 * 1024;
// Read limits (the file says how big its tag is): far above real tags, below what would
// exhaust the memory of the main process.
const MAX_ID3_BYTES = 32 * 1024 * 1024;
const MAX_ID3_FRAMES = 10000;
const MAX_FLAC_METADATA_BYTES = 64 * 1024 * 1024;
const ID3V2_PADDING = 1024;
const FLAC_PADDING = 4096;

// ID3v1 genres 0..79 (the ones "(n)" references in TCON point to).
const ID3V1_GENRES = [
  'Blues', 'Classic Rock', 'Country', 'Dance', 'Disco', 'Funk', 'Grunge', 'Hip-Hop', 'Jazz',
  'Metal', 'New Age', 'Oldies', 'Other', 'Pop', 'R&B', 'Rap', 'Reggae', 'Rock', 'Techno',
  'Industrial', 'Alternative', 'Ska', 'Death Metal', 'Pranks', 'Soundtrack', 'Euro-Techno',
  'Ambient', 'Trip-Hop', 'Vocal', 'Jazz+Funk', 'Fusion', 'Trance', 'Classical', 'Instrumental',
  'Acid', 'House', 'Game', 'Sound Clip', 'Gospel', 'Noise', 'AlternRock', 'Bass', 'Soul', 'Punk',
  'Space', 'Meditative', 'Instrumental Pop', 'Instrumental Rock', 'Ethnic', 'Gothic', 'Darkwave',
  'Techno-Industrial', 'Electronic', 'Pop-Folk', 'Eurodance', 'Dream', 'Southern Rock', 'Comedy',
  'Cult', 'Gangsta', 'Top 40', 'Christian Rap', 'Pop/Funk', 'Jungle', 'Native American',
  'Cabaret', 'New Wave', 'Psychadelic', 'Rave', 'Showtunes', 'Trailer', 'Lo-Fi', 'Tribal',
  'Acid Punk', 'Acid Jazz', 'Polka', 'Retro', 'Musical', 'Rock & Roll', 'Hard Rock',
];

class TagError extends Error {
  constructor(code, message) {
    super(message || code);
    this.code = code;
  }
}

// ---------------------------------------------------------------- helpers

function synchsafeToInt(buf, off) {
  return ((buf[off] & 0x7f) << 21) | ((buf[off + 1] & 0x7f) << 14) | ((buf[off + 2] & 0x7f) << 7) | (buf[off + 3] & 0x7f);
}

function intToSynchsafe(n) {
  if (n > 0x0fffffff) throw new TagError('tag-too-large');
  return Buffer.from([(n >> 21) & 0x7f, (n >> 14) & 0x7f, (n >> 7) & 0x7f, n & 0x7f]);
}

function uint32BE(n) {
  const b = Buffer.alloc(4);
  b.writeUInt32BE(n >>> 0);
  return b;
}

function uint32LE(n) {
  const b = Buffer.alloc(4);
  b.writeUInt32LE(n >>> 0);
  return b;
}

function isLatin1(s) {
  for (let i = 0; i < s.length; i += 1) if (s.charCodeAt(i) > 0xff) return false;
  return true;
}

function decodeUtf16(buf, bigEndianDefault) {
  let b = buf;
  let be = bigEndianDefault;
  if (b.length >= 2 && b[0] === 0xff && b[1] === 0xfe) {
    be = false;
    b = b.subarray(2);
  } else if (b.length >= 2 && b[0] === 0xfe && b[1] === 0xff) {
    be = true;
    b = b.subarray(2);
  }
  const even = b.subarray(0, b.length - (b.length % 2));
  if (!be) return even.toString('utf16le');
  const swapped = Buffer.from(even);
  swapped.swap16();
  return swapped.toString('utf16le');
}

function decodeText(enc, buf) {
  switch (enc) {
    case 0:
      return buf.toString('latin1');
    case 1:
      return decodeUtf16(buf, false);
    case 2:
      return decodeUtf16(buf, true);
    case 3:
      return buf.toString('utf8');
    default:
      throw new TagError('bad-encoding');
  }
}

/** Splits a text payload on its terminator (1 or 2 NUL bytes depending on encoding). */
function splitTerminated(enc, buf) {
  const wide = enc === 1 || enc === 2;
  if (!wide) {
    const i = buf.indexOf(0);
    return i < 0 ? [buf, Buffer.alloc(0)] : [buf.subarray(0, i), buf.subarray(i + 1)];
  }
  for (let i = 0; i + 1 < buf.length; i += 2) {
    if (buf[i] === 0 && buf[i + 1] === 0) return [buf.subarray(0, i), buf.subarray(i + 2)];
  }
  return [buf, Buffer.alloc(0)];
}

function cleanText(s) {
  // Multiple values (v2.4) are NUL separated; trailing NULs are padding.
  return s
    .split('\u0000')
    .map((x) => x.trim())
    .filter(Boolean)
    .join('; ');
}

function normaliseGenre(raw) {
  // "(17)", "(17)Rock", "17" -> "Rock"
  return raw
    .split('; ')
    .map((g) => {
      const m = /^\((\d+)\)(.*)$/.exec(g);
      if (m) return m[2] || ID3V1_GENRES[Number(m[1])] || g;
      if (/^\d+$/.test(g) && ID3V1_GENRES[Number(g)]) return ID3V1_GENRES[Number(g)];
      return g;
    })
    .join('; ');
}

function sniffImageMime(data) {
  if (data.length > 3 && data[0] === 0xff && data[1] === 0xd8 && data[2] === 0xff) return 'image/jpeg';
  if (data.length > 8 && data.subarray(0, 8).equals(Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]))) return 'image/png';
  return null;
}

// ---------------------------------------------------------------- ID3v2

const ID3_FIELD_FRAMES = {
  title: 'TIT2',
  artist: 'TPE1',
  album: 'TALB',
  albumArtist: 'TPE2',
  track: 'TRCK',
  disc: 'TPOS',
  genre: 'TCON',
  composer: 'TCOM',
};

/** Size of the ID3v2 tag at the start of `head` (header + body + footer), 0 if none. */
function id3v2TagSize(head) {
  if (head.length < 10 || head.toString('latin1', 0, 3) !== 'ID3') return 0;
  const flags = head[5];
  const footer = head[3] === 4 && flags & 0x10 ? 10 : 0;
  return 10 + synchsafeToInt(head, 6) + footer;
}

/**
 * Parses an ID3v2.3 / 2.4 tag. Returns { version, frames: [{id, flags, data, raw}] }.
 * Throws TagError for what we will not rewrite safely.
 */
function parseId3v2(tag) {
  const major = tag[3];
  if (major === 2) throw new TagError('id3v22', 'ID3v2.2 tags are not supported');
  if (major !== 3 && major !== 4) throw new TagError('id3-version', `ID3v2.${major} is not supported`);
  const flags = tag[5];
  if (flags & 0x80) throw new TagError('id3-unsync', 'Unsynchronised ID3 tags are not supported');
  const bodySize = synchsafeToInt(tag, 6);
  if (bodySize > MAX_ID3_BYTES) throw new TagError('id3-too-large', 'The ID3 tag is larger than 32 MB');
  let pos = 10;
  const end = Math.min(tag.length, 10 + bodySize);
  if (flags & 0x40) {
    // Extended header: skipped (and not written back).
    const extSize = major === 4 ? synchsafeToInt(tag, pos) : tag.readUInt32BE(pos) + 4;
    pos += extSize;
  }
  const frames = [];
  while (pos + 10 <= end) {
    if (tag[pos] === 0) break; // padding
    const id = tag.toString('latin1', pos, pos + 4);
    // Anything else than a valid frame or padding (e.g. v2.2 frames under a v2.3 header):
    // refuse, rather than read it as empty and drop those bytes on the next write.
    if (!/^[A-Z0-9]{4}$/.test(id)) throw new TagError('id3-corrupt', `Unexpected ID3 frame "${id.replace(/[^\x20-\x7e]/g, '?')}"`);
    const size = major === 4 ? synchsafeToInt(tag, pos + 4) : tag.readUInt32BE(pos + 4);
    const frameFlags = tag.readUInt16BE(pos + 8);
    const dataStart = pos + 10;
    const dataEnd = dataStart + size;
    if (dataEnd > end) throw new TagError('id3-corrupt', 'ID3 frame runs past the tag');
    if (frames.length >= MAX_ID3_FRAMES) throw new TagError('id3-too-large', 'The ID3 tag has too many frames');
    frames.push({
      id,
      flags: frameFlags,
      data: tag.subarray(dataStart, dataEnd),
      raw: tag.subarray(pos, dataEnd),
    });
    pos = dataEnd;
  }
  return { version: major, frames };
}

/** Frame payload is plain (no compression / encryption / per-frame unsync / data length). */
function isPlainFrame(frame, version) {
  if (version === 3) return (frame.flags & 0x00c0) === 0;
  return (frame.flags & 0x000f) === 0;
}

function readTextFrame(frame) {
  if (frame.data.length < 1) return '';
  return cleanText(decodeText(frame.data[0], frame.data.subarray(1)));
}

function parseComm(frame) {
  const enc = frame.data[0];
  const lang = frame.data.toString('latin1', 1, 4);
  const [descBuf, textBuf] = splitTerminated(enc, frame.data.subarray(4));
  return { lang, description: decodeText(enc, descBuf), text: cleanText(decodeText(enc, textBuf)) };
}

function parseApic(frame) {
  const enc = frame.data[0];
  const mimeEnd = frame.data.indexOf(0, 1);
  if (mimeEnd < 0) return null;
  const mime = frame.data.toString('latin1', 1, mimeEnd) || 'image/jpeg';
  const type = frame.data[mimeEnd + 1];
  const [, data] = splitTerminated(enc, frame.data.subarray(mimeEnd + 2));
  return { mime: mime.includes('/') ? mime : `image/${mime.toLowerCase()}`, type, data };
}

function fieldsFromId3(parsed) {
  const fields = {};
  let cover = null;
  for (const frame of parsed.frames) {
    if (!isPlainFrame(frame, parsed.version)) continue;
    for (const [field, id] of Object.entries(ID3_FIELD_FRAMES)) {
      if (frame.id === id && fields[field] === undefined) fields[field] = readTextFrame(frame);
    }
    if ((frame.id === 'TDRC' || frame.id === 'TYER') && fields.year === undefined) {
      fields.year = readTextFrame(frame).slice(0, 4);
    }
    if (frame.id === 'COMM' && fields.comment === undefined) {
      const c = parseComm(frame);
      if (!c.description) fields.comment = c.text;
    }
    if (frame.id === 'APIC') {
      const pic = parseApic(frame);
      if (pic && (!cover || pic.type === 3)) cover = pic;
    }
  }
  if (fields.genre) fields.genre = normaliseGenre(fields.genre);
  return { fields, cover };
}

function encodeTextPayload(text, version) {
  if (version === 4) return Buffer.concat([Buffer.from([3]), Buffer.from(text, 'utf8')]);
  if (isLatin1(text)) return Buffer.concat([Buffer.from([0]), Buffer.from(text, 'latin1')]);
  return Buffer.concat([Buffer.from([1, 0xff, 0xfe]), Buffer.from(text, 'utf16le')]);
}

function buildFrame(id, data, version) {
  const size = version === 4 ? intToSynchsafe(data.length) : uint32BE(data.length);
  return Buffer.concat([Buffer.from(id, 'latin1'), size, Buffer.from([0, 0]), data]);
}

function buildCommFrame(text, version, lang = 'eng') {
  let enc;
  let body;
  if (version === 4) {
    enc = 3;
    body = Buffer.concat([Buffer.from([0]), Buffer.from(text, 'utf8')]);
  } else if (isLatin1(text)) {
    enc = 0;
    body = Buffer.concat([Buffer.from([0]), Buffer.from(text, 'latin1')]);
  } else {
    enc = 1;
    // empty description with BOM + 2-byte terminator, then text with BOM
    body = Buffer.concat([Buffer.from([0xff, 0xfe, 0, 0, 0xff, 0xfe]), Buffer.from(text, 'utf16le')]);
  }
  const safeLang = /^[a-zA-Z]{3}$/.test(lang) ? lang : 'eng';
  return buildFrame('COMM', Buffer.concat([Buffer.from([enc]), Buffer.from(safeLang, 'latin1'), body]), version);
}

function buildApicFrame(cover, version) {
  const data = Buffer.concat([
    Buffer.from([0]), // latin1 description
    Buffer.from(cover.mime, 'latin1'),
    Buffer.from([0, 3, 0]), // mime terminator, front cover, empty description
    cover.data,
  ]);
  return buildFrame('APIC', data, version);
}

/**
 * Applies `patch` to a parsed tag and returns the new tag bytes (header + frames + padding).
 * patch: { fields: {name: string}, cover?: {mime, data} | null }
 */
function buildId3v2(parsed, patch) {
  const version = parsed ? parsed.version : 3;
  const frames = parsed ? parsed.frames : [];
  const changed = patch.fields || {};
  const touched = new Set();
  for (const field of Object.keys(changed)) {
    if (ID3_FIELD_FRAMES[field]) touched.add(ID3_FIELD_FRAMES[field]);
    if (field === 'year') {
      touched.add('TYER');
      touched.add('TDRC');
    }
  }
  const coverChanged = Object.prototype.hasOwnProperty.call(patch, 'cover');

  const out = [];
  let commLang = 'eng';
  for (const frame of frames) {
    if (touched.has(frame.id)) {
      if (!isPlainFrame(frame, version)) throw new TagError('id3-frame-flags', `Frame ${frame.id} is compressed or encrypted`);
      continue;
    }
    if (frame.id === 'COMM' && 'comment' in changed) {
      if (!isPlainFrame(frame, version)) throw new TagError('id3-frame-flags', 'COMM is compressed or encrypted');
      const c = parseComm(frame);
      if (!c.description) {
        commLang = c.lang;
        continue; // replaced below
      }
    }
    if (frame.id === 'APIC' && coverChanged) {
      if (!isPlainFrame(frame, version)) throw new TagError('id3-frame-flags', 'APIC is compressed or encrypted');
      const pic = parseApic(frame);
      if (pic && pic.type === 3) continue;
      if (pic && patch.cover && pic.type === 0) continue; // "other" picture used as the cover
    }
    out.push(frame.raw);
  }
  for (const [field, value] of Object.entries(changed)) {
    const text = String(value ?? '').trim();
    if (!text) continue; // empty value = remove the field
    if (field === 'year') out.push(buildFrame(version === 4 ? 'TDRC' : 'TYER', encodeTextPayload(text, version), version));
    else if (field === 'comment') out.push(buildCommFrame(text, version, commLang));
    else if (ID3_FIELD_FRAMES[field]) out.push(buildFrame(ID3_FIELD_FRAMES[field], encodeTextPayload(text, version), version));
  }
  if (coverChanged && patch.cover) out.push(buildApicFrame(patch.cover, version));

  const body = Buffer.concat([...out, Buffer.alloc(ID3V2_PADDING)]);
  const header = Buffer.concat([Buffer.from('ID3', 'latin1'), Buffer.from([version, 0, 0]), intToSynchsafe(body.length)]);
  return Buffer.concat([header, body]);
}

// ---- ID3v1 trailer (kept in sync when present)

function parseId3v1(buf) {
  if (buf.length !== 128 || buf.toString('latin1', 0, 3) !== 'TAG') return null;
  const str = (a, b) => buf.toString('latin1', a, b).replace(/\u0000.*$/, '').trim();
  return { title: str(3, 33), artist: str(33, 63), album: str(63, 93), year: str(93, 97) };
}

function buildId3v1(old, fields) {
  const out = Buffer.from(old);
  const put = (text, start, len) => {
    const b = Buffer.alloc(len);
    b.write(String(text || '').replace(/[^\u0000-ÿ]/g, '?'), 'latin1');
    b.copy(out, start);
  };
  if ('title' in fields) put(fields.title, 3, 30);
  if ('artist' in fields) put(fields.artist, 33, 30);
  if ('album' in fields) put(fields.album, 63, 30);
  if ('year' in fields) put(fields.year, 93, 4);
  if ('track' in fields && out[125] === 0) {
    const n = parseInt(String(fields.track), 10);
    out[126] = Number.isFinite(n) && n > 0 && n < 256 ? n : 0;
  }
  return out;
}

// ---------------------------------------------------------------- FLAC

const VORBIS_KEYS = {
  title: ['TITLE'],
  artist: ['ARTIST'],
  album: ['ALBUM'],
  albumArtist: ['ALBUMARTIST', 'ALBUM ARTIST'],
  year: ['DATE', 'YEAR'],
  track: ['TRACKNUMBER', 'TRACKTOTAL', 'TOTALTRACKS'],
  disc: ['DISCNUMBER', 'DISCTOTAL', 'TOTALDISCS'],
  genre: ['GENRE'],
  composer: ['COMPOSER'],
  comment: ['COMMENT', 'DESCRIPTION'],
};

/** Parses FLAC metadata from `buf` (which must contain at least all metadata blocks). */
function parseFlacMetadata(buf) {
  let start = 0;
  const id3 = id3v2TagSize(buf);
  if (id3) start = id3; // some taggers put an ID3 tag before "fLaC": kept as is
  if (buf.toString('latin1', start, start + 4) !== 'fLaC') throw new TagError('not-flac', 'Not a FLAC file');
  let pos = start + 4;
  const blocks = [];
  for (;;) {
    if (pos + 4 > buf.length) throw new TagError('need-more', 'FLAC metadata is longer than what was read');
    const header = buf[pos];
    const isLast = Boolean(header & 0x80);
    const type = header & 0x7f;
    const length = buf.readUIntBE(pos + 1, 3);
    if (pos + 4 + length > buf.length) throw new TagError('need-more', 'FLAC metadata is longer than what was read');
    blocks.push({ type, data: buf.subarray(pos + 4, pos + 4 + length) });
    pos += 4 + length;
    if (isLast) break;
    if (blocks.length > 1000) throw new TagError('flac-corrupt', 'Too many FLAC metadata blocks');
  }
  if (blocks.length === 0 || blocks[0].type !== 0) throw new TagError('flac-corrupt', 'STREAMINFO is not first');
  return { prefix: buf.subarray(0, start), blocks, audioOffset: pos };
}

function parseVorbisComment(data) {
  let pos = 0;
  const vendorLen = data.readUInt32LE(pos);
  pos += 4;
  const vendor = data.subarray(pos, pos + vendorLen);
  pos += vendorLen;
  const count = data.readUInt32LE(pos);
  pos += 4;
  const comments = [];
  for (let i = 0; i < count; i += 1) {
    const len = data.readUInt32LE(pos);
    pos += 4;
    if (pos + len > data.length) throw new TagError('flac-corrupt', 'Vorbis comment runs past its block');
    comments.push(data.toString('utf8', pos, pos + len));
    pos += len;
  }
  return { vendor, comments };
}

function buildVorbisComment(vc) {
  const parts = [uint32LE(vc.vendor.length), vc.vendor, uint32LE(vc.comments.length)];
  for (const c of vc.comments) {
    const b = Buffer.from(c, 'utf8');
    parts.push(uint32LE(b.length), b);
  }
  return Buffer.concat(parts);
}

function parseFlacPicture(data) {
  let pos = 0;
  const type = data.readUInt32BE(pos);
  pos += 4;
  const mimeLen = data.readUInt32BE(pos);
  pos += 4;
  const mime = data.toString('latin1', pos, pos + mimeLen);
  pos += mimeLen;
  const descLen = data.readUInt32BE(pos);
  pos += 4 + descLen + 16;
  const dataLen = data.readUInt32BE(pos);
  pos += 4;
  return { type, mime, data: data.subarray(pos, pos + dataLen) };
}

function buildFlacPicture(cover) {
  const mime = Buffer.from(cover.mime, 'latin1');
  return Buffer.concat([
    uint32BE(3),
    uint32BE(mime.length),
    mime,
    uint32BE(0), // description
    uint32BE(0), uint32BE(0), uint32BE(0), uint32BE(0), // width, height, depth, colours: unknown
    uint32BE(cover.data.length),
    cover.data,
  ]);
}

function vorbisValues(comments, key) {
  const prefix = `${key}=`;
  return comments
    .filter((c) => c.slice(0, prefix.length).toUpperCase() === prefix)
    .map((c) => c.slice(prefix.length).trim())
    .filter(Boolean);
}

function fieldsFromFlac(parsed) {
  const fields = {};
  let cover = null;
  for (const block of parsed.blocks) {
    if (block.type === 4) {
      const { comments } = parseVorbisComment(block.data);
      const first = (keys) => {
        for (const k of keys) {
          const v = vorbisValues(comments, k);
          if (v.length) return v.join('; ');
        }
        return undefined;
      };
      for (const field of ['title', 'artist', 'album', 'albumArtist', 'genre', 'composer', 'comment']) {
        const v = first(VORBIS_KEYS[field]);
        if (v !== undefined) fields[field] = v;
      }
      const date = first(['DATE', 'YEAR']);
      if (date) fields.year = date.slice(0, 4);
      const withTotal = (numKey, totalKeys) => {
        const n = first([numKey]);
        if (!n) return undefined;
        if (n.includes('/')) return n;
        const total = first(totalKeys);
        return total ? `${n}/${total}` : n;
      };
      const track = withTotal('TRACKNUMBER', ['TRACKTOTAL', 'TOTALTRACKS']);
      if (track) fields.track = track;
      const disc = withTotal('DISCNUMBER', ['DISCTOTAL', 'TOTALDISCS']);
      if (disc) fields.disc = disc;
    } else if (block.type === 6) {
      const pic = parseFlacPicture(block.data);
      if (!cover || pic.type === 3) cover = pic;
    }
  }
  return { fields, cover };
}

function flacBlockHeader(type, length, isLast) {
  if (length > 0xffffff) throw new TagError('flac-block-too-large', 'A FLAC metadata block is limited to 16 MB');
  const h = Buffer.alloc(4);
  h[0] = (isLast ? 0x80 : 0) | type;
  h.writeUIntBE(length, 1, 3);
  return h;
}

/** Returns the new metadata bytes (prefix + "fLaC" + blocks + padding). */
function buildFlacMetadata(parsed, patch) {
  const changed = patch.fields || {};
  const coverChanged = Object.prototype.hasOwnProperty.call(patch, 'cover');
  const blocks = [];
  let hadComments = false;
  for (const block of parsed.blocks) {
    if (block.type === 1) continue; // padding: rebuilt at the end
    if (block.type === 4) {
      hadComments = true;
      blocks.push({ type: 4, data: buildVorbisComment(applyVorbisPatch(parseVorbisComment(block.data), changed)) });
      continue;
    }
    if (block.type === 6 && coverChanged) {
      const pic = parseFlacPicture(block.data);
      if (pic.type === 3 || (patch.cover && pic.type === 0)) continue;
    }
    blocks.push(block);
  }
  if (!hadComments && Object.keys(changed).length > 0) {
    const vc = applyVorbisPatch({ vendor: Buffer.from('Kaona Files', 'utf8'), comments: [] }, changed);
    blocks.splice(1, 0, { type: 4, data: buildVorbisComment(vc) });
  }
  if (coverChanged && patch.cover) blocks.push({ type: 6, data: buildFlacPicture(patch.cover) });
  blocks.push({ type: 1, data: Buffer.alloc(FLAC_PADDING) });

  const parts = [parsed.prefix, Buffer.from('fLaC', 'latin1')];
  blocks.forEach((b, i) => {
    parts.push(flacBlockHeader(b.type, b.data.length, i === blocks.length - 1), b.data);
  });
  return Buffer.concat(parts);
}

function applyVorbisPatch(vc, changed) {
  let comments = [...vc.comments];
  const drop = (keys) => {
    const set = new Set(keys.map((k) => k.toUpperCase()));
    comments = comments.filter((c) => {
      const eq = c.indexOf('=');
      return eq < 0 || !set.has(c.slice(0, eq).toUpperCase());
    });
  };
  for (const [field, raw] of Object.entries(changed)) {
    const keys = VORBIS_KEYS[field];
    if (!keys) continue;
    drop(keys);
    const value = String(raw ?? '').trim();
    if (!value) continue;
    if (field === 'track' || field === 'disc') {
      const [n, total] = value.split('/').map((s) => s.trim());
      const numKey = field === 'track' ? 'TRACKNUMBER' : 'DISCNUMBER';
      const totalKey = field === 'track' ? 'TRACKTOTAL' : 'DISCTOTAL';
      if (n) comments.push(`${numKey}=${n}`);
      if (total) comments.push(`${totalKey}=${total}`);
    } else {
      comments.push(`${keys[0]}=${value}`);
    }
  }
  return { vendor: vc.vendor, comments };
}

// ---------------------------------------------------------------- files

function formatOf(filePath) {
  const ext = path.extname(filePath).toLowerCase();
  if (ext === '.mp3') return 'mp3';
  if (ext === '.flac') return 'flac';
  return null;
}

async function readRange(fh, position, length) {
  const buf = Buffer.alloc(length);
  const { bytesRead } = await fh.read(buf, 0, length, position);
  return buf.subarray(0, bytesRead);
}

/** Reads the head of the file: the whole ID3v2 tag, or every FLAC metadata block. */
async function readHead(fh, format, fileSize) {
  let head = await readRange(fh, 0, Math.min(fileSize, 64 * 1024));
  if (format === 'mp3') {
    const size = id3v2TagSize(head);
    if (size > MAX_ID3_BYTES + 20) throw new TagError('id3-too-large', 'The ID3 tag is larger than 32 MB');
    if (size > head.length) head = await readRange(fh, 0, Math.min(fileSize, size));
    return head;
  }
  // FLAC: grow until all blocks are in (pictures can be several MB), up to a limit.
  for (let want = head.length; ; ) {
    try {
      parseFlacMetadata(head);
      return head;
    } catch (err) {
      if (err.code !== 'need-more' || head.length >= fileSize) throw err;
      if (head.length >= MAX_FLAC_METADATA_BYTES) throw new TagError('flac-too-large', 'The FLAC metadata is larger than 64 MB');
      want = Math.min(fileSize, MAX_FLAC_METADATA_BYTES, Math.max(want * 4, 1024 * 1024));
      head = await readRange(fh, 0, want);
    }
  }
}

/** Describes the file: format, fields, cover, and where the untouched audio bytes are. */
async function inspectFile(filePath, formatOverride) {
  const format = formatOverride || formatOf(filePath);
  if (!format) throw new TagError('unsupported-format', 'Only MP3 and FLAC can be tagged for now');
  const fh = await fs.promises.open(filePath, 'r');
  try {
    const { size } = await fh.stat();
    const head = await readHead(fh, format, size);
    if (format === 'mp3') {
      const tagSize = id3v2TagSize(head);
      const parsed = tagSize ? parseId3v2(head.subarray(0, tagSize)) : null;
      const tail = size >= 128 ? await readRange(fh, size - 128, 128) : Buffer.alloc(0);
      const v1 = parseId3v1(tail);
      const { fields, cover } = parsed ? fieldsFromId3(parsed) : { fields: {}, cover: null };
      if (v1) {
        for (const k of ['title', 'artist', 'album', 'year']) if (!fields[k] && v1[k]) fields[k] = v1[k];
      }
      return {
        format,
        size,
        fields,
        cover,
        tagInfo: parsed ? `ID3v2.${parsed.version}` : v1 ? 'ID3v1' : '',
        parsed,
        audioStart: tagSize,
        audioEnd: v1 ? size - 128 : size,
        id3v1: v1 ? tail : null,
      };
    }
    const parsed = parseFlacMetadata(head);
    const { fields, cover } = fieldsFromFlac(parsed);
    return { format, size, fields, cover, tagInfo: 'FLAC', parsed, audioStart: parsed.audioOffset, audioEnd: size };
  } finally {
    await fh.close();
  }
}

function hashRange(filePath, start, end) {
  return new Promise((resolve, reject) => {
    const hash = crypto.createHash('sha256');
    if (end <= start) {
      resolve(hash.digest('hex'));
      return;
    }
    fs.createReadStream(filePath, { start, end: end - 1 })
      .on('data', (chunk) => hash.update(chunk))
      .on('error', reject)
      .on('end', () => resolve(hash.digest('hex')));
  });
}

function copyRange(src, start, end, out) {
  return new Promise((resolve, reject) => {
    if (end <= start) {
      resolve();
      return;
    }
    const rs = fs.createReadStream(src, { start, end: end - 1 });
    rs.on('error', reject);
    rs.on('end', resolve);
    rs.pipe(out, { end: false });
  });
}

function validatePatch(patch) {
  const clean = { fields: {} };
  for (const [k, v] of Object.entries((patch && patch.fields) || {})) {
    if (!FIELDS.includes(k)) continue;
    clean.fields[k] = String(v ?? '').slice(0, 2000);
  }
  if (patch && Object.prototype.hasOwnProperty.call(patch, 'cover')) {
    if (patch.cover === null) clean.cover = null;
    else {
      const data = Buffer.from(patch.cover.data || []);
      const mime = sniffImageMime(data);
      if (!mime) throw new TagError('bad-cover', 'The cover must be a JPEG or PNG image');
      if (data.length > MAX_COVER_BYTES) throw new TagError('bad-cover', 'The cover is larger than 10 MB');
      clean.cover = { mime, data };
    }
  }
  return clean;
}

/**
 * Writes `patch` into `filePath`. Builds a temp file in the same folder, checks the audio bytes
 * are identical, then replaces the original. Returns the new description of the file.
 */
async function writeTags(filePath, rawPatch) {
  const patch = validatePatch(rawPatch);
  if (Object.keys(patch.fields).length === 0 && !Object.prototype.hasOwnProperty.call(patch, 'cover')) {
    return inspectFile(filePath);
  }
  const before = await inspectFile(filePath);
  let head;
  if (before.format === 'mp3') head = buildId3v2(before.parsed, patch);
  else head = buildFlacMetadata(before.parsed, patch);
  const trailer = before.id3v1 ? buildId3v1(before.id3v1, patch.fields) : null;

  const dir = path.dirname(filePath);
  const tmp = path.join(dir, `.${path.basename(filePath)}.${process.pid}-${Date.now()}.kaona-tmp`);
  try {
    await new Promise((resolve, reject) => {
      const out = fs.createWriteStream(tmp, { flags: 'wx' });
      out.on('error', reject);
      out.write(head, (err) => {
        if (err) return reject(err);
        copyRange(filePath, before.audioStart, before.audioEnd, out)
          .then(() => {
            if (trailer) out.write(trailer);
            out.end(resolve);
          })
          .catch(reject);
      });
    });
    const after = await inspectFile(tmp, before.format);
    const [h1, h2] = await Promise.all([
      hashRange(filePath, before.audioStart, before.audioEnd),
      hashRange(tmp, after.audioStart, after.audioEnd),
    ]);
    if (h1 !== h2) throw new TagError('verify-failed', 'Audio bytes changed: nothing was written');
    for (const [k, v] of Object.entries(patch.fields)) {
      const want = String(v).trim();
      const got = k === 'year' ? (after.fields.year || '') : (after.fields[k] || '');
      if (k === 'genre' ? normaliseGenre(want) !== got && want !== got : (k === 'year' ? want.slice(0, 4) : want) !== got) {
        throw new TagError('verify-failed', `The new ${k} did not read back`);
      }
    }
    await fs.promises.rename(tmp, filePath);
    return after;
  } catch (err) {
    await fs.promises.rm(tmp, { force: true }).catch(() => {});
    throw err;
  }
}

/**
 * The cover as a data: URL for the page, only when it is a JPEG or PNG (recognised from its
 * bytes, never from the type the file declares) within the size accepted when writing.
 */
function coverDataUrl(cover) {
  if (!cover || !cover.data || !cover.data.length || cover.data.length > MAX_COVER_BYTES) return undefined;
  const data = Buffer.from(cover.data);
  const mime = sniffImageMime(data);
  return mime ? `data:${mime};base64,${data.toString('base64')}` : undefined;
}

/** Plain JSON description for the page (no buffers). */
function describe(info, withCover = false) {
  return {
    format: info.format,
    size: info.size,
    tagInfo: info.tagInfo,
    fields: info.fields,
    hasCover: Boolean(info.cover && info.cover.data && info.cover.data.length),
    cover: withCover ? coverDataUrl(info.cover) : undefined,
  };
}

module.exports = {
  FIELDS,
  TagError,
  formatOf,
  id3v2TagSize,
  parseId3v2,
  buildId3v2,
  fieldsFromId3,
  parseFlacMetadata,
  buildFlacMetadata,
  fieldsFromFlac,
  parseVorbisComment,
  parseId3v1,
  buildId3v1,
  normaliseGenre,
  sniffImageMime,
  validatePatch,
  inspectFile,
  writeTags,
  describe,
  hashRange,
};
