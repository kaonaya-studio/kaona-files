import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const C = require('../electron/convert.cjs');
const FFMPEG = C.findFfmpeg();
const skip = !FFMPEG && 'ffmpeg not installed here';
const ALL = { maxAlloc: true, maxPixels: true, formatWhitelist: true };

test('both paths are "file:" paths, so a leading dash or a "proto:" name stays a file', () => {
  const args = C.buildArgs({ input: '-evil.wav', out: 'http://x/a.mp3', kind: 'audio', presetList: ['-c:a', 'flac'], caps: ALL, threads: 2 });
  assert.equal(args[args.indexOf('-i') + 1], 'file:-evil.wav');
  assert.equal(args.at(-1), 'file:http://x/a.mp3');
  assert.ok(!args.includes('-evil.wav'));
});

test('the input is limited to local files and to the demuxers of its kind', () => {
  for (const kind of ['audio', 'video', 'image']) {
    const args = C.buildArgs({ input: '/home/user/a.x', out: '/home/user/b.y', kind, presetList: [], caps: ALL });
    assert.equal(args[args.indexOf('-protocol_whitelist') + 1], 'file');
    const list = args[args.indexOf('-format_whitelist') + 1].split(',');
    assert.deepEqual(list, C.DEMUXERS[kind]);
    for (const bad of ['concat', 'hls', 'dash', 'rtsp', 'sdp', 'tty']) assert.ok(!list.includes(bad), bad);
    assert.ok(args.indexOf('-protocol_whitelist') < args.indexOf('-i'));
    assert.ok(args.indexOf('-format_whitelist') < args.indexOf('-i'));
  }
});

test('flags the ffmpeg does not know are left out; threads are set on both sides', () => {
  const args = C.buildArgs({ input: '/a/b.wav', out: '/a/b.mp3', kind: 'audio', presetList: ['-vn'], caps: {}, threads: 3 });
  for (const f of ['-max_alloc', '-max_pixels', '-format_whitelist']) assert.ok(!args.includes(f), f);
  assert.deepEqual(args.filter((a, i) => args[i - 1] === '-threads'), ['3', '3']);
  const full = C.buildArgs({ input: '/a/b.wav', out: '/a/b.mp3', kind: 'audio', presetList: [], caps: ALL });
  assert.equal(full[full.indexOf('-max_pixels') + 1], String(C.LIMITS.maxPixels));
  assert.equal(full[full.indexOf('-max_alloc') + 1], String(C.LIMITS.maxAlloc));
});

test('parseCaps reads the flags out of the help text', () => {
  const help = '-max_alloc <bytes>  set maximum size\n  -max_pixels        <int64>  Maximum number of pixels\n  -format_whitelist  <string>  List of demuxers\n';
  assert.deepEqual(C.parseCaps(help), ALL);
  assert.deepEqual(C.parseCaps('nothing'), { maxAlloc: false, maxPixels: false, formatWhitelist: false });
});

test('parseProbe finds duration and picture size, and ignores codec tags', () => {
  const text = [
    '  Duration: 00:01:30.50, start: 0.000000, bitrate: 900 kb/s',
    '  Stream #0:0(und): Video: h264 (High) (avc1 / 0x31637661), yuv420p, 1280x720 [SAR 1:1 DAR 16:9], 800 kb/s, 25 fps',
    '  Stream #0:1(und): Audio: aac (LC), 44100 Hz, stereo',
  ].join('\n');
  assert.deepEqual(C.parseProbe(text), { duration: 90.5, pixels: 1280 * 720 });
  assert.deepEqual(C.parseProbe('garbage'), { duration: null, pixels: 0 });
});

test('size, duration and pixel ceilings refuse before ffmpeg runs', () => {
  assert.doesNotThrow(() => C.checkLimits({ bytes: 1000, duration: 60, pixels: 1920 * 1080 }));
  assert.throws(() => C.checkLimits({ bytes: C.LIMITS.maxInputBytes + 1, duration: 1, pixels: 0 }), { code: 'too-large' });
  assert.throws(() => C.checkLimits({ bytes: 1, duration: C.LIMITS.maxDurationSec + 1, pixels: 0 }), { code: 'too-long' });
  assert.throws(() => C.checkLimits({ bytes: 1, duration: 1, pixels: C.LIMITS.maxPixels + 1 }), { code: 'too-many-pixels' });
});

test('the deadline grows with the duration of the media', () => {
  assert.equal(C.runDeadlineMs(null), C.LIMITS.baseRunMs);
  assert.ok(C.runDeadlineMs(600) > C.runDeadlineMs(60));
});

test('a stuck run is stopped by the deadline and leaves no partial file', { skip }, async () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'kaona-launch-'));
  const src = path.join(base, 'tone.wav');
  execFileSync(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=1', '-y', src]);
  const out = path.join(base, 'tone.mp3');
  fs.writeFileSync(out, '');
  const args = ['-hide_banner', '-nostdin', '-y', '-re', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=60', '-c:a', 'libmp3lame', `file:${out}`];
  await assert.rejects(C.runFfmpeg(FFMPEG, src, [], out, { args, maxMs: 700, stallMs: 0 }), { code: 'timeout' });
  assert.equal(fs.existsSync(out), false);
});

test('audio, image and an odd file name still convert with the hardened command', { skip }, async () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'kaona-launch-'));
  const wav = path.join(base, '-odd proto:name.wav');
  execFileSync(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', 'sine=frequency=440:duration=1', '-y', `file:${wav}`]);
  const mp3 = await C.convertFile(wav, 'mp3', { ffmpeg: FFMPEG });
  assert.ok(fs.statSync(mp3.outPath).size > 0);
  const png = path.join(base, 'pic.png');
  execFileSync(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', 'color=c=red:s=64x48', '-frames:v', '1', '-y', png]);
  for (const preset of ['jpg', 'webp']) {
    const r = await C.convertFile(png, preset, { ffmpeg: FFMPEG }).catch((e) => e);
    if (r.code === 'ffmpeg-failed' && preset === 'webp') continue; // encoder missing in this build
    assert.ok(fs.statSync(r.outPath).size > 0, preset);
  }
});

test('video converts to audio and to an image', { skip }, async (t) => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'kaona-launch-'));
  const mp4 = path.join(base, 'clip.mp4');
  try {
    execFileSync(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', 'testsrc=size=320x240:rate=10:duration=1', '-f', 'lavfi', '-i', 'sine=frequency=330:duration=1', '-shortest', '-pix_fmt', 'yuv420p', '-y', mp4], { stdio: 'pipe' });
  } catch {
    return t.skip('this ffmpeg cannot make a test video');
  }
  const r = await C.convertFile(mp4, 'mp3', { ffmpeg: FFMPEG }).catch((e) => e);
  assert.ok(r.outPath && fs.statSync(r.outPath).size > 0, 'video to audio');
  const png = await C.convertFile(mp4, 'png', { ffmpeg: FFMPEG });
  assert.ok(fs.statSync(png.outPath).size > 0, 'video to image');
});

test('an AVIF image passes the demuxer list of images', { skip }, async (t) => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'kaona-launch-'));
  const avif = path.join(base, 'pic.avif');
  try {
    execFileSync(FFMPEG, ['-hide_banner', '-loglevel', 'error', '-f', 'lavfi', '-i', 'color=c=green:s=64x64', '-frames:v', '1', '-y', avif], { stdio: 'pipe' });
  } catch {
    return t.skip('this ffmpeg cannot encode AVIF');
  }
  const r = await C.convertFile(avif, 'png', { ffmpeg: FFMPEG });
  assert.ok(fs.statSync(r.outPath).size > 0);
});
