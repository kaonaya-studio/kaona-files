import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { targetsFor, findFfmpeg, locateFfmpeg, isFfmpegName, bundledFfmpegNotice, freeOutputPath, convertFile, parseTime, PRESETS, presetArgs, parseEncoders, readEncoders } = require('../electron/convert.cjs');
const FFMPEG = findFfmpeg();
// ffprobe next to ffmpeg, else from PATH (the bundled ffmpeg comes without ffprobe).
const besideProbe = FFMPEG && FFMPEG.replace(/ffmpeg(\.exe)?$/i, (m) => m.replace('ffmpeg', 'ffprobe'));
const FFPROBE = besideProbe && fs.existsSync(besideProbe) ? besideProbe : 'ffprobe';

test('targets by input type', () => {
  assert.deepEqual(targetsFor('FLAC'), ['mp3', 'flac', 'wav', 'm4a', 'opus']);
  assert.ok(targetsFor('mkv').includes('mp4'));
  assert.deepEqual(targetsFor('heic'), ['png', 'jpg', 'webp']);
  assert.deepEqual(targetsFor('pdf'), []);
  for (const id of Object.values({ a: 'mp3', b: 'mp4', c: 'webp' })) assert.ok(PRESETS[id]);
});

test('an LGPL ffmpeg (no libx264) makes MP4 with h264_mf, and hides what it cannot encode', () => {
  const lgpl = parseEncoders([' V....D h264_mf  H264 via MediaFoundation (codec h264)', ' A....D aac   AAC', ' A....D libmp3lame  MP3', ' V....D png  PNG', ''].join('\r\n'));
  assert.deepEqual([...lgpl], ['h264_mf', 'aac', 'libmp3lame', 'png']);
  assert.equal(presetArgs('mp4', lgpl)[1], 'h264_mf');
  assert.equal(presetArgs('mp4', new Set(['libx264', 'h264_mf', 'aac']))[1], 'libx264');
  assert.equal(presetArgs('opus', lgpl), null);
  assert.deepEqual(targetsFor('mkv', lgpl), ['mp4', 'mp3', 'm4a', 'png']);
  assert.deepEqual(targetsFor('flac', new Set()), []);
});

test('free output names never reuse an existing file', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kaona-conv-'));
  const input = path.join(dir, 'song.flac');
  fs.writeFileSync(input, 'x');
  assert.equal(await freeOutputPath(input, 'mp3'), path.join(dir, 'song.mp3'));
  fs.writeFileSync(path.join(dir, 'song.mp3'), 'mine');
  assert.equal(await freeOutputPath(input, 'mp3'), path.join(dir, 'song (2).mp3'));
  assert.equal(await freeOutputPath(input, 'flac'), path.join(dir, 'song (2).flac'));
  assert.equal(parseTime('00:01:02.50'), 62.5);
});

test('findFfmpeg returns null when nothing is there', () => {
  assert.equal(findFfmpeg({ envPath: '' }), null);
});

test('converts audio and images with ffmpeg, never touching an existing file', { skip: !FFMPEG && 'ffmpeg not installed here' }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kaona-conv-'));
  const { execFileSync } = await import('node:child_process');
  const wav = path.join(dir, 'tone.wav');
  execFileSync(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=2', '-metadata', 'title=Tone A', wav]);
  fs.writeFileSync(path.join(dir, 'tone.mp3'), 'keep me');
  let last = 0;
  const { outPath } = await convertFile(wav, 'mp3', { ffmpeg: FFMPEG, onProgress: (p) => (last = p) });
  assert.equal(outPath, path.join(dir, 'tone (2).mp3'));
  assert.equal(fs.readFileSync(path.join(dir, 'tone.mp3'), 'utf8'), 'keep me');
  assert.ok(fs.statSync(outPath).size > 1000);
  assert.ok(last > 0.5);
  const probe = execFileSync(FFPROBE, ['-v', 'error', '-show_entries', 'format_tags=title:stream=codec_name', '-of', 'default=nw=1', outPath]).toString();
  assert.match(probe, /codec_name=mp3/);
  assert.match(probe, /TAG:title=Tone A/);

  const png = path.join(dir, 'pic.png');
  execFileSync(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', 'color=c=red:s=64x48', '-frames:v', '1', png]);
  const webp = await convertFile(png, 'webp', { ffmpeg: FFMPEG });
  assert.equal(path.extname(webp.outPath), '.webp');
  assert.equal(fs.readFileSync(webp.outPath).toString('latin1', 8, 12), 'WEBP');
});

test('a broken input fails and leaves no partial file', { skip: !FFMPEG && 'ffmpeg not installed here' }, async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kaona-conv-'));
  const bad = path.join(dir, 'broken.flac');
  fs.writeFileSync(bad, 'this is not audio');
  await assert.rejects(convertFile(bad, 'mp3', { ffmpeg: FFMPEG }), { code: 'ffmpeg-failed' });
  assert.deepEqual(fs.readdirSync(dir), ['broken.flac']);
});

test('MP4 through h264_mf, as with the bundled LGPL ffmpeg', { skip: !FFMPEG && 'ffmpeg not installed here' }, async (t) => {
  const encoders = await readEncoders(FFMPEG);
  if (!encoders.has('h264_mf')) return t.skip('this ffmpeg has no h264_mf');
  const lgplLike = new Set([...encoders].filter((e) => e !== 'libx264'));
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kaona-conv-'));
  const { execFileSync } = await import('node:child_process');
  const src = path.join(dir, 'clip.mkv');
  execFileSync(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', 'testsrc2=s=320x240:d=2', '-f', 'lavfi', '-i', 'sine=d=2', '-shortest', src]);
  const { outPath } = await convertFile(src, 'mp4', { ffmpeg: FFMPEG, encoders: lgplLike });
  const probe = execFileSync(FFPROBE, ['-v', 'error', '-show_entries', 'stream=codec_name,pix_fmt', '-of', 'csv=p=0', outPath]).toString();
  assert.match(probe, /h264,yuv420p/);
  assert.match(probe, /aac/);
});

test('the ffmpeg chosen by the user comes before the bundled one, then PATH', () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'kaona-ffloc-'));
  const exe = process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg';
  const res = path.join(root, 'resources');
  const sys = path.join(root, 'bin');
  const mine = path.join(root, 'mine');
  for (const d of [path.join(res, 'ffmpeg'), sys, mine]) fs.mkdirSync(d, { recursive: true });
  for (const d of [path.join(res, 'ffmpeg'), sys, mine]) fs.writeFileSync(path.join(d, exe), 'x');
  fs.writeFileSync(path.join(res, 'ffmpeg', 'LICENSE.txt'), 'LGPL');
  fs.writeFileSync(path.join(res, 'ffmpeg', 'SOURCE.txt'), 'src');
  const custom = path.join(mine, exe);
  const base = { resourcesPath: res, envPath: sys };

  assert.deepEqual(locateFfmpeg({ ...base, custom }), { path: custom, source: 'custom' });
  assert.deepEqual(locateFfmpeg(base), { path: path.join(res, 'ffmpeg', exe), source: 'bundled' });
  assert.deepEqual(locateFfmpeg({ envPath: sys }), { path: path.join(sys, exe), source: 'system' });
  // A chosen ffmpeg that has gone missing, or any other program, is skipped.
  assert.equal(locateFfmpeg({ ...base, custom: path.join(root, 'gone', exe) }).source, 'bundled');
  fs.writeFileSync(path.join(mine, 'calc.exe'), 'x');
  assert.equal(locateFfmpeg({ ...base, custom: path.join(mine, 'calc.exe') }).source, 'bundled');
  assert.equal(findFfmpeg({ ...base, custom }), custom);
  assert.equal(locateFfmpeg({ envPath: '' }), null);

  // The licence notice of the bundled ffmpeg stays reachable even when another ffmpeg is used.
  assert.deepEqual(bundledFfmpegNotice({ resourcesPath: res }), { license: path.join(res, 'ffmpeg', 'LICENSE.txt'), source: path.join(res, 'ffmpeg', 'SOURCE.txt') });
  assert.equal(bundledFfmpegNotice({ resourcesPath: sys }), null);
});

test('only an absolute path to a program named ffmpeg can be chosen', () => {
  assert.ok(isFfmpegName(path.resolve('/tools/ffmpeg.exe')));
  assert.ok(isFfmpegName(path.resolve('/usr/bin/ffmpeg')));
  assert.ok(isFfmpegName(path.resolve('/tools/FFMPEG.EXE')));
  assert.ok(!isFfmpegName('ffmpeg.exe'));
  assert.ok(!isFfmpegName(path.resolve('/tools/ffprobe.exe')));
  assert.ok(!isFfmpegName(path.resolve('/tools/ffmpeg.exe.bat')));
  assert.ok(!isFfmpegName(null));
});
