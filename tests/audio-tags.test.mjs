import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import crypto from 'node:crypto';

const require = createRequire(import.meta.url);
const tags = require('../electron/audio-tags.cjs');

const JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 1, 2, 3, 4, 5, 6, 0xff, 0xd9]);
const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 9, 9, 9]);
const AUDIO = crypto.randomBytes(40000);
const sha = (b) => crypto.createHash('sha256').update(b).digest('hex');

function synchsafe(n) {
  return Buffer.from([(n >> 21) & 0x7f, (n >> 14) & 0x7f, (n >> 7) & 0x7f, n & 0x7f]);
}
function frame23(id, data) {
  const size = Buffer.alloc(4);
  size.writeUInt32BE(data.length);
  return Buffer.concat([Buffer.from(id), size, Buffer.from([0, 0]), data]);
}
function frame24(id, data) {
  return Buffer.concat([Buffer.from(id), synchsafe(data.length), Buffer.from([0, 0]), data]);
}
function id3(version, frames, padding = 64) {
  const body = Buffer.concat([...frames, Buffer.alloc(padding)]);
  return Buffer.concat([Buffer.from('ID3'), Buffer.from([version, 0, 0]), synchsafe(body.length), body]);
}
function id3v1(title) {
  const b = Buffer.alloc(128);
  b.write('TAG', 0, 'latin1');
  b.write(title, 3, 'latin1');
  b[127] = 255;
  return b;
}
const latin = (s) => Buffer.concat([Buffer.from([0]), Buffer.from(s, 'latin1')]);
const utf16 = (s) => Buffer.concat([Buffer.from([1, 0xff, 0xfe]), Buffer.from(s, 'utf16le')]);
const utf8 = (s) => Buffer.concat([Buffer.from([3]), Buffer.from(s, 'utf8')]);

function tmpDir() {
  return fs.mkdtempSync(path.join(os.tmpdir(), 'kaona-tags-'));
}

// A real-looking MP3: ID3v2.3 with text, a private frame we must keep, a cover, audio, ID3v1.
function mp3v23() {
  const priv = frame23('PRIV', Buffer.from('com.apple.streaming\u0000secret-bytes', 'latin1'));
  const apic = frame23(
    'APIC',
    Buffer.concat([Buffer.from([0]), Buffer.from('image/jpeg\u0000', 'latin1'), Buffer.from([3, 0]), JPEG])
  );
  const tag = id3(3, [
    frame23('TIT2', latin('Ancien titre')),
    frame23('TPE1', utf16('Björk — Ω')),
    frame23('TALB', latin('Album')),
    frame23('TYER', latin('1997')),
    frame23('TRCK', latin('3/12')),
    frame23('TCON', latin('(17)')),
    frame23('COMM', Buffer.concat([Buffer.from([0]), Buffer.from('fra', 'latin1'), Buffer.from('\u0000Un commentaire', 'latin1')])),
    frame23('COMM', Buffer.concat([Buffer.from([0]), Buffer.from('eng', 'latin1'), Buffer.from('iTunNORM\u0000 0000', 'latin1')])),
    priv,
    apic,
  ]);
  return { bytes: Buffer.concat([tag, AUDIO, id3v1('Ancien titre')]), priv };
}

test('MP3 ID3v2.3 : lecture des champs, genre « (17) », UTF-16, pochette', async () => {
  const dir = tmpDir();
  try {
    const file = path.join(dir, 'a.mp3');
    fs.writeFileSync(file, mp3v23().bytes);
    const info = await tags.inspectFile(file);
    assert.equal(info.tagInfo, 'ID3v2.3');
    assert.deepEqual(info.fields, {
      title: 'Ancien titre',
      artist: 'Björk — Ω',
      album: 'Album',
      year: '1997',
      track: '3/12',
      genre: 'Rock',
      comment: 'Un commentaire',
    });
    assert.equal(info.cover.mime, 'image/jpeg');
    assert.ok(info.cover.data.equals(JPEG));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('MP3 : écrire ne change que les champs demandés, garde le reste et l\'audio', async () => {
  const dir = tmpDir();
  try {
    const file = path.join(dir, 'a.mp3');
    const { bytes, priv } = mp3v23();
    fs.writeFileSync(file, bytes);
    await tags.writeTags(file, { fields: { title: 'Nouveau titre ✓', artist: 'Ünïcode Artist', year: '2001', comment: 'Revu' } });
    const out = fs.readFileSync(file);
    const info = await tags.inspectFile(file);
    assert.equal(info.tagInfo, 'ID3v2.3'); // version kept
    assert.equal(info.fields.title, 'Nouveau titre ✓');
    assert.equal(info.fields.artist, 'Ünïcode Artist');
    assert.equal(info.fields.year, '2001');
    assert.equal(info.fields.comment, 'Revu');
    assert.equal(info.fields.album, 'Album'); // untouched
    assert.equal(info.fields.track, '3/12');
    assert.ok(info.cover.data.equals(JPEG)); // cover kept
    assert.ok(out.includes(priv), 'unknown PRIV frame copied byte for byte');
    assert.ok(out.includes(Buffer.from('iTunNORM')), 'COMM with a description kept');
    assert.equal(sha(out.subarray(info.audioStart, info.audioEnd)), sha(AUDIO));
    // ID3v1 kept in sync
    assert.equal(tags.parseId3v1(out.subarray(out.length - 128)).title, 'Nouveau titre ?');
    // No temp file left
    assert.deepEqual(fs.readdirSync(dir), ['a.mp3']);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('MP3 ID3v2.4 UTF-8 : relu, réécrit en 2.4 (TDRC), valeurs multiples', async () => {
  const dir = tmpDir();
  try {
    const file = path.join(dir, 'b.mp3');
    const tag = id3(4, [frame24('TIT2', utf8('Été')), frame24('TPE1', utf8('A\u0000B')), frame24('TDRC', utf8('2019-05-01'))]);
    fs.writeFileSync(file, Buffer.concat([tag, AUDIO]));
    let info = await tags.inspectFile(file);
    assert.equal(info.fields.title, 'Été');
    assert.equal(info.fields.artist, 'A; B');
    assert.equal(info.fields.year, '2019');
    await tags.writeTags(file, { fields: { year: '2020', album: '日本語' } });
    info = await tags.inspectFile(file);
    assert.equal(info.tagInfo, 'ID3v2.4');
    assert.equal(info.fields.year, '2020');
    assert.equal(info.fields.album, '日本語');
    assert.equal(info.fields.title, 'Été');
    assert.ok(fs.readFileSync(file).includes(Buffer.from('TDRC')));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('MP3 sans tag : un ID3v2.3 est créé ; vider un champ le retire', async () => {
  const dir = tmpDir();
  try {
    const file = path.join(dir, 'c.mp3');
    fs.writeFileSync(file, AUDIO);
    await tags.writeTags(file, { fields: { title: 'Titre', genre: 'Jazz' } });
    let info = await tags.inspectFile(file);
    assert.equal(info.tagInfo, 'ID3v2.3');
    assert.equal(info.fields.title, 'Titre');
    await tags.writeTags(file, { fields: { genre: '' } });
    info = await tags.inspectFile(file);
    assert.equal(info.fields.genre, undefined);
    assert.equal(info.fields.title, 'Titre');
    assert.equal(sha(fs.readFileSync(file).subarray(info.audioStart, info.audioEnd)), sha(AUDIO));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('MP3 : pochette remplacée (PNG) puis retirée', async () => {
  const dir = tmpDir();
  try {
    const file = path.join(dir, 'a.mp3');
    fs.writeFileSync(file, mp3v23().bytes);
    await tags.writeTags(file, { cover: { data: [...PNG] } });
    let info = await tags.inspectFile(file);
    assert.equal(info.cover.mime, 'image/png');
    assert.ok(info.cover.data.equals(PNG));
    await tags.writeTags(file, { cover: null });
    info = await tags.inspectFile(file);
    assert.equal(info.cover, null);
    assert.equal(info.fields.title, 'Ancien titre');
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('MP3 : formats non sûrs refusés, fichier intact', async () => {
  const dir = tmpDir();
  try {
    const v22 = path.join(dir, 'v22.mp3');
    fs.writeFileSync(v22, Buffer.concat([Buffer.from('ID3'), Buffer.from([2, 0, 0]), synchsafe(10), Buffer.alloc(10), AUDIO]));
    await assert.rejects(tags.inspectFile(v22), { code: 'id3v22' });
    const unsync = path.join(dir, 'unsync.mp3');
    const raw = Buffer.concat([Buffer.from('ID3'), Buffer.from([3, 0, 0x80]), synchsafe(10), Buffer.alloc(10), AUDIO]);
    fs.writeFileSync(unsync, raw);
    await assert.rejects(tags.writeTags(unsync, { fields: { title: 'x' } }), { code: 'id3-unsync' });
    assert.ok(fs.readFileSync(unsync).equals(raw));
    await assert.rejects(tags.inspectFile(path.join(dir, 'x.m4a')), { code: 'unsupported-format' });
    // Seen in a real collection: v2.2 frames ("TT2") under a v2.3 header. Must not read as empty.
    const mixed = path.join(dir, 'mixed.mp3');
    const v22frame = Buffer.concat([Buffer.from('TT2'), Buffer.from([0, 0, 5, 0]), Buffer.from('Song')]);
    const mixedRaw = Buffer.concat([id3(3, [v22frame]), AUDIO]);
    fs.writeFileSync(mixed, mixedRaw);
    await assert.rejects(tags.inspectFile(mixed), { code: 'id3-corrupt' });
    await assert.rejects(tags.writeTags(mixed, { fields: { title: 'x' } }), { code: 'id3-corrupt' });
    assert.ok(fs.readFileSync(mixed).equals(mixedRaw));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

// ---- FLAC

function flacBlock(type, data, last) {
  const h = Buffer.alloc(4);
  h[0] = (last ? 0x80 : 0) | type;
  h.writeUIntBE(data.length, 1, 3);
  return Buffer.concat([h, data]);
}
function vorbis(vendor, comments) {
  const parts = [];
  const le = (n) => {
    const b = Buffer.alloc(4);
    b.writeUInt32LE(n);
    return b;
  };
  parts.push(le(Buffer.byteLength(vendor)), Buffer.from(vendor), le(comments.length));
  for (const c of comments) parts.push(le(Buffer.byteLength(c)), Buffer.from(c));
  return Buffer.concat(parts);
}
function flacFile() {
  const streaminfo = crypto.randomBytes(34);
  const seektable = crypto.randomBytes(36);
  const app = Buffer.concat([Buffer.from('riff'), crypto.randomBytes(20)]);
  const vc = vorbis('reference libFLAC 1.4.3', [
    'TITLE=Vieux titre',
    'ARTIST=Artiste 1',
    'artist=Artiste 2',
    'ALBUM=Disque',
    'DATE=2011',
    'TRACKNUMBER=4',
    'TRACKTOTAL=10',
    'REPLAYGAIN_TRACK_GAIN=-6.5 dB',
    'MUSICBRAINZ_TRACKID=abc',
  ]);
  const pic = Buffer.concat([
    Buffer.from([0, 0, 0, 3]),
    Buffer.from([0, 0, 0, 10]),
    Buffer.from('image/jpeg'),
    Buffer.alloc(4),
    Buffer.alloc(16),
    (() => {
      const b = Buffer.alloc(4);
      b.writeUInt32BE(JPEG.length);
      return b;
    })(),
    JPEG,
  ]);
  return {
    streaminfo,
    seektable,
    app,
    bytes: Buffer.concat([
      Buffer.from('fLaC'),
      flacBlock(0, streaminfo),
      flacBlock(3, seektable),
      flacBlock(4, vc),
      flacBlock(2, app),
      flacBlock(6, pic),
      flacBlock(1, Buffer.alloc(100), true),
      AUDIO,
    ]),
  };
}

test('FLAC : lecture (valeurs multiples, piste/total, pochette)', async () => {
  const dir = tmpDir();
  try {
    const file = path.join(dir, 'a.flac');
    fs.writeFileSync(file, flacFile().bytes);
    const info = await tags.inspectFile(file);
    assert.deepEqual(info.fields, {
      title: 'Vieux titre',
      artist: 'Artiste 1; Artiste 2',
      album: 'Disque',
      year: '2011',
      track: '4/10',
    });
    assert.ok(info.cover.data.equals(JPEG));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('FLAC : écriture, blocs et commentaires inconnus gardés, audio identique', async () => {
  const dir = tmpDir();
  try {
    const file = path.join(dir, 'a.flac');
    const f = flacFile();
    fs.writeFileSync(file, f.bytes);
    await tags.writeTags(file, { fields: { title: 'Nouveau', artist: 'Un seul', track: '5/11', albumArtist: 'Various' }, cover: { data: [...PNG] } });
    const out = fs.readFileSync(file);
    const info = await tags.inspectFile(file);
    assert.equal(info.fields.title, 'Nouveau');
    assert.equal(info.fields.artist, 'Un seul');
    assert.equal(info.fields.track, '5/11');
    assert.equal(info.fields.albumArtist, 'Various');
    assert.equal(info.fields.album, 'Disque');
    assert.ok(info.cover.data.equals(PNG));
    const blocks = info.parsed.blocks;
    assert.equal(blocks[0].type, 0);
    assert.ok(blocks[0].data.equals(f.streaminfo), 'STREAMINFO first and unchanged');
    assert.ok(blocks.some((b) => b.type === 3 && b.data.equals(f.seektable)));
    assert.ok(blocks.some((b) => b.type === 2 && b.data.equals(f.app)));
    assert.equal(blocks.filter((b) => b.type === 6).length, 1);
    const vc = tags.parseVorbisComment(blocks.find((b) => b.type === 4).data);
    assert.ok(vc.comments.includes('REPLAYGAIN_TRACK_GAIN=-6.5 dB'));
    assert.ok(vc.comments.includes('MUSICBRAINZ_TRACKID=abc'));
    assert.equal(vc.vendor.toString(), 'reference libFLAC 1.4.3');
    assert.equal(sha(out.subarray(info.audioStart)), sha(AUDIO));
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});

test('pochette : seules JPEG et PNG de 10 Mo au plus', () => {
  assert.throws(() => tags.validatePatch({ cover: { data: [1, 2, 3] } }), { code: 'bad-cover' });
  assert.equal(tags.validatePatch({ cover: { data: [...JPEG] } }).cover.mime, 'image/jpeg');
  assert.deepEqual(tags.validatePatch({ fields: { title: 'x', evil: 'y' } }).fields, { title: 'x' });
});

test('fichier verrouillé ou dossier en lecture seule : l\'original reste intact', async () => {
  const dir = tmpDir();
  try {
    const file = path.join(dir, 'a.mp3');
    const { bytes } = mp3v23();
    fs.writeFileSync(file, bytes);
    // Simulate a rename failure by putting a folder where the temp file would be renamed from.
    const origRename = fs.promises.rename;
    fs.promises.rename = async () => {
      const e = new Error('EBUSY');
      e.code = 'EBUSY';
      throw e;
    };
    try {
      await assert.rejects(tags.writeTags(file, { fields: { title: 'x' } }), { code: 'EBUSY' });
    } finally {
      fs.promises.rename = origRename;
    }
    assert.ok(fs.readFileSync(file).equals(bytes));
    assert.deepEqual(fs.readdirSync(dir), ['a.mp3']);
  } finally {
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
