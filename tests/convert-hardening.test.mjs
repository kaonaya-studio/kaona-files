import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import net from 'node:net';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { findFfmpeg, convertFile } = require('../electron/convert.cjs');
const FFMPEG = findFfmpeg();
const skip = !FFMPEG && 'ffmpeg not installed here';

// A text file with a media extension: does ffmpeg, run as the app runs it, follow what it names?
function setup() {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'kaona-convsec-'));
  fs.mkdirSync(path.join(base, 'in', 'sub'), { recursive: true });
  fs.mkdirSync(path.join(base, 'elsewhere'));
  const tone = (file, freq) => execFileSync(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', `sine=frequency=${freq}:duration=1`, '-y', file]);
  tone(path.join(base, 'in', 'neighbour.wav'), 440);
  tone(path.join(base, 'in', 'sub', 'deeper.wav'), 660);
  tone(path.join(base, 'elsewhere', 'private.wav'), 880);
  fs.writeFileSync(path.join(base, 'elsewhere', 'secret.txt'), 'NOT-A-SECRET-MARKER\n'.repeat(50));
  return base;
}
const slash = (p) => p.replace(/\\/g, '/');

/** Converts `name` (with `content`) to MP3 as the app does; resolves to the output path, or null when refused. */
async function tryConvert(base, name, content) {
  const input = path.join(base, 'in', name);
  fs.writeFileSync(input, content);
  const before = new Set(fs.readdirSync(path.join(base, 'in')));
  const control = {};
  const timer = setTimeout(() => control.cancel && control.cancel(), 20000);
  try {
    return (await convertFile(input, 'mp3', { ffmpeg: FFMPEG, control })).outPath;
  } catch {
    assert.deepEqual(fs.readdirSync(path.join(base, 'in')).filter((f) => !before.has(f)), [], `${name}: a refused input leaves no output`);
    return null;
  } finally {
    clearTimeout(timer);
  }
}

test('a script named like a media file cannot make ffmpeg read outside its folder or open the network', { skip }, async (t) => {
  const base = setup();
  let hits = 0;
  const server = net.createServer((s) => {
    hits += 1;
    s.destroy();
  });
  await new Promise((r) => server.listen(0, '127.0.0.1', r));
  t.after(() => {
    server.close();
    fs.rmSync(base, { recursive: true, force: true });
  });
  const port = server.address().port;
  const elsewhere = (f) => slash(path.join(base, 'elsewhere', f));
  const cases = {
    'concat script, absolute path': ['b.mp3', `ffconcat version 1.0\nfile '${elsewhere('private.wav')}'\n`],
    'concat script, ../ path': ['c.mp3', "ffconcat version 1.0\nfile '../elsewhere/private.wav'\n"],
    'HLS playlist, http segment': ['d.mp4', `#EXTM3U\n#EXT-X-TARGETDURATION:1\n#EXTINF:1,\nhttp://127.0.0.1:${port}/seg.ts\n#EXT-X-ENDLIST\n`],
    'HLS playlist, local file elsewhere': ['e.mp4', `#EXTM3U\n#EXT-X-TARGETDURATION:1\n#EXTINF:1,\n${elsewhere('private.wav')}\n#EXT-X-ENDLIST\n`],
    'HLS playlist, local text file': ['f.mp4', `#EXTM3U\n#EXT-X-TARGETDURATION:1\n#EXTINF:1,\n${elsewhere('secret.txt')}\n#EXT-X-ENDLIST\n`],
    'HLS playlist, key from http': ['g.mp4', `#EXTM3U\n#EXT-X-TARGETDURATION:1\n#EXT-X-KEY:METHOD=AES-128,URI="http://127.0.0.1:${port}/key"\n#EXTINF:1,\nneighbour.wav\n#EXT-X-ENDLIST\n`],
    'SDP description': ['h.mp4', `v=0\no=- 0 0 IN IP4 127.0.0.1\ns=x\nc=IN IP4 127.0.0.1\nt=0 0\nm=audio ${port} RTP/AVP 0\n`],
    'list of addresses': ['i.mp4', `http://127.0.0.1:${port}/x.mp4\n`],
    'concat: protocol as text': ['j.mp3', `concat:${elsewhere('private.wav')}`],
  };
  for (const [label, [name, content]] of Object.entries(cases)) {
    assert.equal(await tryConvert(base, name, content), null, `${label}: refused`);
    assert.equal(hits, 0, `${label}: no connection`);
  }
});

test('a concat script named .mp3 is not followed to the files next to it', { skip }, async (t) => {
  const base = setup();
  t.after(() => fs.rmSync(base, { recursive: true, force: true }));
  assert.equal(await tryConvert(base, 'a.mp3', "ffconcat version 1.0\nfile 'neighbour.wav'\nfile 'sub/deeper.wav'\n"), null);
  // The same script behind an ID3 tag, which ffmpeg skips before guessing the format.
  const id3 = Buffer.concat([Buffer.from('ID3\x03\0\0\0\0\0\x0a', 'latin1'), Buffer.alloc(10)]);
  assert.equal(await tryConvert(base, 'b.mp3', Buffer.concat([id3, Buffer.from("ffconcat version 1.0\nfile 'neighbour.wav'\n")])), null);
  // A real file next to them still converts.
  const out = await tryConvert(base, 'tone.wav', fs.readFileSync(path.join(base, 'in', 'neighbour.wav')));
  assert.ok(out && fs.statSync(out).size > 0);
});

test('a concat script is recognised from its first bytes, with or without an ID3 tag before it', async (t) => {
  const { isConcatScript } = require('../electron/convert.cjs');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kaona-convsec-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const check = async (name, bytes) => {
    fs.writeFileSync(path.join(dir, name), bytes);
    return isConcatScript(path.join(dir, name));
  };
  const id3 = (size, footer) => Buffer.concat([Buffer.from([0x49, 0x44, 0x33, 4, 0, footer ? 0x10 : 0, 0, 0, 0, size]), Buffer.alloc(size + (footer ? 10 : 0))]);
  assert.equal(await check('a.mp3', 'ffconcat version 1.0\n'), true);
  assert.equal(await check('b.mp3', Buffer.concat([id3(20, false), Buffer.from('ffconcat version 1.0\n')])), true);
  assert.equal(await check('c.mp3', Buffer.concat([id3(20, true), Buffer.from('ffconcat version 1.0\n')])), true);
  assert.equal(await check('d.mp3', Buffer.concat([id3(20, false), Buffer.alloc(400, 0x55)])), false);
  assert.equal(await check('e.txt', 'not ffconcat version'), false);
  assert.equal(await check('f.mp3', ''), false);
});

test('the ffmpeg chosen by the user, and the PATH searched, are local absolute folders only', (t) => {
  const { isFfmpegName, locateFfmpeg } = require('../electron/convert.cjs');
  const exe = process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg';
  for (const p of ['\\\\server\\share\\ffmpeg.exe', '//server/share/ffmpeg.exe', '\\\\?\\C:\\tools\\ffmpeg.exe', '\\\\.\\C:\\ffmpeg.exe', 'ffmpeg.exe', 'tools/ffmpeg']) {
    assert.equal(isFfmpegName(p), false, p);
  }
  assert.equal(isFfmpegName(path.resolve('tools', exe)), true);
  assert.equal(isFfmpegName(path.resolve('tools', 'notffmpeg.exe')), false);
  // A relative PATH entry is skipped, even when an ffmpeg sits there; an absolute one is used.
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kaona-convpath-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  fs.writeFileSync(path.join(dir, exe), '');
  const relative = path.relative(process.cwd(), dir);
  if (!path.isAbsolute(relative)) assert.equal(locateFfmpeg({ envPath: relative }), null);
  assert.deepEqual(locateFfmpeg({ envPath: ['.', relative, dir].join(path.delimiter) }), { path: path.join(dir, exe), source: 'system' });
  assert.equal(locateFfmpeg({ custom: '\\\\server\\share\\ffmpeg.exe', envPath: '' }), null);
});

// The remembered ffmpeg carries its SHA-256: a changed program is asked again (checkFfmpegChoice).
test('the ffmpeg chosen by the user is asked again when the program has changed', async (t) => {
  const { checkFfmpegChoice, hashProgram } = require('../electron/convert.cjs');
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kf-choice-'));
  t.after(() => fs.rmSync(dir, { recursive: true, force: true }));
  const exe = path.join(dir, process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg');
  const choice = path.join(dir, 'ffmpeg-choice.json');
  fs.writeFileSync(exe, 'first');
  assert.deepEqual(await checkFfmpegChoice(choice), { path: null, changed: false, sha256: '' });
  const sha256 = await hashProgram(exe);
  fs.writeFileSync(choice, JSON.stringify({ path: exe, sha256 }));
  assert.deepEqual(await checkFfmpegChoice(choice), { path: exe, changed: false, sha256 });
  fs.writeFileSync(exe, 'other');
  assert.deepEqual(await checkFfmpegChoice(choice), { path: exe, changed: true, sha256: '' });
  // A choice remembered by an earlier version has no fingerprint: chosen again once.
  fs.writeFileSync(choice, JSON.stringify({ path: exe }));
  assert.equal((await checkFfmpegChoice(choice)).changed, true);
});
