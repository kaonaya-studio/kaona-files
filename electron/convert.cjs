'use strict';

// File converter (XnConvert / format factory style) driven by ffmpeg, without a shell:
// arguments are built here from a fixed list of presets, never from text typed in the page.
// ffmpeg: the one the user chose, then the bundled one, then PATH. Outputs go next to the input,
// under a free name taken exclusively before ffmpeg starts (nothing is ever overwritten).

const fs = require('fs');
const path = require('path');
const os = require('os');
const crypto = require('crypto');
const { spawn } = require('child_process');

// Each preset lists the encoders it can use, best first. The bundled ffmpeg is an LGPL build
// (no libx264), so MP4 falls back to h264_mf, the H.264 encoder of Windows (Media Foundation).
const PRESETS = {
  // audio
  mp3: { kind: 'audio', ext: 'mp3', variants: [{ encoder: 'libmp3lame', args: ['-vn', '-c:a', 'libmp3lame', '-q:a', '2'] }] },
  flac: { kind: 'audio', ext: 'flac', variants: [{ encoder: 'flac', args: ['-vn', '-c:a', 'flac'] }] },
  wav: { kind: 'audio', ext: 'wav', variants: [{ encoder: 'pcm_s16le', args: ['-vn', '-c:a', 'pcm_s16le'] }] },
  m4a: { kind: 'audio', ext: 'm4a', variants: [{ encoder: 'aac', args: ['-vn', '-c:a', 'aac', '-b:a', '192k'] }] },
  opus: { kind: 'audio', ext: 'opus', variants: [{ encoder: 'libopus', args: ['-vn', '-c:a', 'libopus', '-b:a', '160k'] }] },
  // video
  mp4: {
    kind: 'video',
    ext: 'mp4',
    variants: [
      { encoder: 'libx264', args: ['-c:v', 'libx264', '-crf', '21', '-preset', 'medium', '-pix_fmt', 'yuv420p'] },
      { encoder: 'h264_mf', args: ['-c:v', 'h264_mf', '-rate_control', 'quality', '-quality', '75', '-pix_fmt', 'nv12'] },
    ],
    tail: ['-c:a', 'aac', '-b:a', '160k', '-movflags', '+faststart'],
  },
  // images (first frame)
  png: { kind: 'image', ext: 'png', variants: [{ encoder: 'png', args: ['-frames:v', '1', '-update', '1'] }] },
  jpg: { kind: 'image', ext: 'jpg', variants: [{ encoder: 'mjpeg', args: ['-frames:v', '1', '-update', '1', '-q:v', '2'] }] },
  webp: { kind: 'image', ext: 'webp', variants: [{ encoder: 'libwebp', args: ['-frames:v', '1', '-update', '1', '-c:v', 'libwebp', '-quality', '88'] }] },
};

/** The ffmpeg arguments of a preset with the encoders this ffmpeg has (null: every encoder). */
function presetArgs(presetId, encoders = null) {
  const preset = PRESETS[presetId];
  if (!preset) return null;
  const variant = preset.variants.find((v) => !encoders || encoders.has(v.encoder));
  return variant ? [...variant.args, ...(preset.tail || [])] : null;
}

/** Presets this ffmpeg can produce. */
function availablePresets(encoders = null) {
  return Object.keys(PRESETS).filter((id) => presetArgs(id, encoders));
}

/** Parses `ffmpeg -encoders`: lines like " V....D libx264   libx264 H.264 …". */
function parseEncoders(text) {
  const set = new Set();
  for (const line of String(text).split(/\r?\n/)) {
    const m = /^\s[VAS][A-Z.]{5}\s+(\S+)/.exec(line);
    if (m && m[1] !== '=') set.add(m[1]);
  }
  return set;
}

const encoderCache = new Map();
/** The encoders of an ffmpeg binary, asked once per path and fingerprint. */
function readEncoders(ffmpeg, fingerprint = '') {
  if (!ffmpeg) return Promise.resolve(new Set());
  const key = `${ffmpeg}\n${fingerprint}`;
  if (!encoderCache.has(key)) {
    encoderCache.set(
      key,
      new Promise((resolve) => {
        let out = '';
        let child;
        try {
          child = spawn(ffmpeg, ['-hide_banner', '-encoders'], { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'], shell: false });
        } catch {
          return resolve(new Set());
        }
        child.stdout.on('data', (c) => (out += c.toString()));
        child.on('error', () => resolve(new Set()));
        child.on('close', () => resolve(parseEncoders(out)));
      }),
    );
  }
  return encoderCache.get(key);
}

/** SHA-256 of a program, read as a stream. */
async function hashProgram(file) {
  const hash = crypto.createHash('sha256');
  for await (const chunk of fs.createReadStream(file)) hash.update(chunk);
  return hash.digest('hex');
}

/**
 * The remembered "other ffmpeg" ({ path, sha256 } in `choiceFile`). `changed` is true when the
 * program is no longer the one chosen, or was chosen before fingerprints were kept: it is then
 * not run until the user picks it again. A program that is gone is simply reported as chosen.
 * Only ffmpeg(.exe) itself is fingerprinted, not the libraries that may sit next to it.
 */
async function checkFfmpegChoice(choiceFile) {
  const none = { path: null, changed: false, sha256: '' };
  let saved;
  try {
    saved = JSON.parse(await fs.promises.readFile(choiceFile, 'utf8'));
  } catch {
    return none;
  }
  const chosen = saved && saved.path;
  if (!isFfmpegName(chosen)) return none;
  if (!isFile(chosen)) return { path: chosen, changed: false, sha256: '' };
  const sha256 = await hashProgram(chosen).catch(() => null);
  const changed = !sha256 || sha256 !== saved.sha256;
  return { path: chosen, changed, sha256: changed ? '' : sha256 };
}

const INPUT_KIND = {
  audio: new Set(['mp3', 'flac', 'wav', 'm4a', 'aac', 'ogg', 'opus', 'wma', 'aiff', 'aif', 'alac']),
  video: new Set(['mp4', 'mov', 'mkv', 'avi', 'webm', 'wmv', 'm4v', 'mpg', 'mpeg', 'ts', 'vob', '3gp']),
  image: new Set(['png', 'jpg', 'jpeg', 'webp', 'bmp', 'gif', 'tif', 'tiff', 'heic', 'heif', 'avif']),
};

/** Which output presets make sense for an input extension. */
function targetsFor(ext, encoders = null) {
  const e = String(ext).toLowerCase();
  let list = [];
  if (INPUT_KIND.audio.has(e)) list = ['mp3', 'flac', 'wav', 'm4a', 'opus'];
  else if (INPUT_KIND.video.has(e)) list = ['mp4', 'mp3', 'm4a', 'wav', 'png', 'jpg'];
  else if (INPUT_KIND.image.has(e)) list = ['png', 'jpg', 'webp'];
  return list.filter((id) => presetArgs(id, encoders));
}

const FFMPEG_EXE = process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg';

function isFile(p) {
  try {
    return fs.statSync(p).isFile();
  } catch {
    return false;
  }
}

/** A network or device path (\\server\share, //server/share, \\?\…, \\.\…). */
function isNetworkPath(p) {
  return /^[\\/]{2}/.test(String(p));
}

/**
 * Only a program named ffmpeg(.exe), on a local disk, may be chosen as "another ffmpeg": a
 * program on a share can be swapped by whoever controls the share, and it runs as soon as
 * the Convert window opens.
 */
function isFfmpegName(p) {
  return typeof p === 'string' && path.isAbsolute(p) && !isNetworkPath(p) && /^ffmpeg(\.exe)?$/i.test(path.basename(p));
}

/** Folders where the bundled LGPL ffmpeg lives (packaged app, then source tree). */
function bundledFfmpegDirs({ resourcesPath, appPath } = {}) {
  const dirs = [];
  if (resourcesPath) dirs.push(path.join(resourcesPath, 'ffmpeg'));
  if (appPath) dirs.push(path.join(appPath, 'vendor', 'ffmpeg'));
  return dirs;
}

/**
 * Which ffmpeg to run, and where it comes from: the one the user chose (custom) first, so the
 * bundled LGPL library can always be replaced without touching the read-only MSIX package;
 * then the bundled one; then PATH. Returns { path, source: 'custom'|'bundled'|'system' } or null.
 */
function locateFfmpeg({ custom, resourcesPath, appPath, envPath = process.env.PATH || '' } = {}) {
  if (isFfmpegName(custom) && isFile(custom)) return { path: custom, source: 'custom' };
  for (const dir of bundledFfmpegDirs({ resourcesPath, appPath })) {
    const p = path.join(dir, FFMPEG_EXE);
    if (isFile(p)) return { path: p, source: 'bundled' };
  }
  for (const raw of envPath.split(path.delimiter)) {
    const dir = raw.replace(/^"|"$/g, '');
    // A relative entry ("." or "bin") would depend on the current folder, a network one on
    // the share: neither is a place to take a program from.
    if (!dir || !path.isAbsolute(dir) || isNetworkPath(dir)) continue;
    const p = path.join(dir, FFMPEG_EXE);
    if (isFile(p)) return { path: p, source: 'system' };
  }
  return null;
}

function findFfmpeg(opts = {}) {
  const found = locateFfmpeg(opts);
  return found ? found.path : null;
}

/** LICENSE.txt / SOURCE.txt of the bundled ffmpeg, whatever ffmpeg is in use. */
function bundledFfmpegNotice(opts = {}) {
  for (const dir of bundledFfmpegDirs(opts)) {
    const license = path.join(dir, 'LICENSE.txt');
    if (isFile(license)) {
      const source = path.join(dir, 'SOURCE.txt');
      return { license, source: isFile(source) ? source : null };
    }
  }
  return null;
}

/** A free output path next to the input: "name.ext", then "name (2).ext"… */
async function freeOutputPath(input, ext) {
  const dir = path.dirname(input);
  const stem = path.basename(input, path.extname(input));
  for (let i = 1; i < 1000; i += 1) {
    const candidate = path.join(dir, `${stem}${i === 1 ? '' : ` (${i})`}.${ext}`);
    if (path.resolve(candidate) === path.resolve(input)) continue;
    try {
      await fs.promises.lstat(candidate);
    } catch {
      return candidate;
    }
  }
  return null;
}

function parseTime(s) {
  const m = /(\d+):(\d+):(\d+(?:\.\d+)?)/.exec(s);
  return m ? Number(m[1]) * 3600 + Number(m[2]) * 60 + Number(m[3]) : null;
}

const coded = (code) => Object.assign(new Error(code), { code });

/**
 * True when ffmpeg would read `input` as a concat script ("ffconcat version 1.0" at the start,
 * or right after an ID3v2 tag, which ffmpeg skips when it guesses the format). Such a script,
 * whatever its extension, makes ffmpeg read the files it names next to it.
 */
async function isConcatScript(input) {
  const MAGIC = 'ffconcat version';
  const fh = await fs.promises.open(input, 'r');
  try {
    const head = Buffer.alloc(32);
    const { bytesRead } = await fh.read(head, 0, head.length, 0);
    if (head.toString('latin1', 0, Math.min(bytesRead, MAGIC.length)) === MAGIC) return true;
    if (bytesRead >= 10 && head.toString('latin1', 0, 3) === 'ID3') {
      const size = ((head[6] & 0x7f) << 21) | ((head[7] & 0x7f) << 14) | ((head[8] & 0x7f) << 7) | (head[9] & 0x7f);
      const after = Buffer.alloc(MAGIC.length);
      const at = 10 + size + (head[5] & 0x10 ? 10 : 0);
      const r = await fh.read(after, 0, after.length, at);
      if (r.bytesRead === MAGIC.length && after.toString('latin1') === MAGIC) return true;
      // Without the footer flag ffmpeg skips 10 + size; check that spot too.
      const r2 = await fh.read(after, 0, after.length, 10 + size);
      if (r2.bytesRead === MAGIC.length && after.toString('latin1') === MAGIC) return true;
    }
    return false;
  } finally {
    await fh.close();
  }
}

// Ceilings checked before ffmpeg writes anything.
const LIMITS = {
  maxInputBytes: 8 * 1024 ** 3,
  maxDurationSec: 24 * 3600,
  maxPixels: 120e6,
  maxAlloc: 2 * 1024 ** 3,
  // The run may last this long plus this many times the duration of the media.
  baseRunMs: 120000,
  runFactor: 8,
};

// Demuxers an input may use, per kind of media (names as `ffmpeg -demuxers` prints them).
// Anything else (concat, hls, playlists, scripts…) is never probed.
const DEMUXERS = {
  audio: ['mp3', 'flac', 'wav', 'ogg', 'aac', 'mov', 'asf', 'aiff', 'matroska', 'webm', 'caf', 'w64', 'ac3', 'eac3', 'ape', 'wv', 'amr', 'mpegts', 'avi'],
  video: ['mov', 'matroska', 'webm', 'avi', 'asf', 'mpeg', 'mpegts', 'mpegvideo', 'flv', 'ogg', 'mp3', 'aac', 'wav', 'ac3', 'eac3'],
  image: ['image2', 'image2pipe', 'png_pipe', 'apng', 'jpeg_pipe', 'webp_pipe', 'bmp_pipe', 'gif', 'tiff_pipe', 'avif_pipe', 'mov'],
};

/** Local-file form of a path: "file:" keeps a leading "-" or a "proto:" in a name from being parsed. */
function fileArg(p) {
  return `file:${p}`;
}

/** Threads given to ffmpeg: half the cores, between 1 and 4. */
function threadCount() {
  const n = (os.cpus() || []).length || 2;
  return Math.max(1, Math.min(4, Math.floor(n / 2)));
}

/** Which of the optional limit flags this ffmpeg knows (asked once per binary). */
const capsCache = new Map();
function readCaps(ffmpeg) {
  if (!capsCache.has(ffmpeg)) {
    capsCache.set(
      ffmpeg,
      new Promise((resolve) => {
        let out = '';
        let child;
        try {
          child = spawn(ffmpeg, ['-hide_banner', '-h', 'full'], { windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'], shell: false });
        } catch {
          return resolve({ maxAlloc: false, maxPixels: false, formatWhitelist: false });
        }
        child.stdout.on('data', (c) => (out += c.toString()));
        child.on('error', () => resolve({ maxAlloc: false, maxPixels: false, formatWhitelist: false }));
        child.on('close', () => resolve(parseCaps(out)));
      }),
    );
  }
  return capsCache.get(ffmpeg);
}

/** Reads the help text of ffmpeg for the flags used to bound a run. */
function parseCaps(text) {
  const t = String(text);
  return {
    maxAlloc: /^-max_alloc\s/m.test(t),
    maxPixels: /^\s+-max_pixels\s/m.test(t),
    formatWhitelist: /^\s+-format_whitelist\s/m.test(t),
  };
}

/**
 * The full ffmpeg command line. The input is a local file only (protocol and demuxer lists), both
 * paths are "file:" paths, and the run is bounded in memory, pixels and threads.
 */
function buildArgs({ input, out, kind, presetList, caps = {}, threads = 2 }) {
  const args = ['-hide_banner', '-nostdin', '-y'];
  if (caps.maxAlloc) args.push('-max_alloc', String(LIMITS.maxAlloc));
  args.push('-protocol_whitelist', 'file');
  if (caps.formatWhitelist && DEMUXERS[kind]) args.push('-format_whitelist', DEMUXERS[kind].join(','));
  if (caps.maxPixels) args.push('-max_pixels', String(LIMITS.maxPixels));
  args.push('-threads', String(threads), '-i', fileArg(input), '-map_metadata', '0', ...presetList, '-threads', String(threads), fileArg(out));
  return args;
}

/**
 * Size, duration and picture size of an input, read from what ffmpeg prints when given an input
 * and no output ("At least one output file must be specified"). Nothing is decoded.
 */
function parseProbe(text) {
  const t = String(text);
  const d = /Duration:\s*(\d+:\d+:\d+(?:\.\d+)?)/.exec(t);
  let pixels = 0;
  for (const m of t.matchAll(/Stream #[^\n]*Video:[^\n]*?[ ,\[](\d{2,6})x(\d{2,6})[ ,\[\n]/g)) pixels = Math.max(pixels, Number(m[1]) * Number(m[2]));
  return { duration: d ? parseTime(d[1]) : null, pixels };
}

function probeInput(ffmpeg, input, kind, caps) {
  return new Promise((resolve) => {
    const args = ['-hide_banner', '-nostdin', '-protocol_whitelist', 'file'];
    if (caps.formatWhitelist && DEMUXERS[kind]) args.push('-format_whitelist', DEMUXERS[kind].join(','));
    args.push('-i', fileArg(input));
    let err = '';
    let child;
    try {
      child = spawn(ffmpeg, args, { windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'], shell: false });
    } catch {
      return resolve({ duration: null, pixels: 0 });
    }
    lowerPriority(child);
    const timer = setTimeout(() => child.kill(), 30000);
    child.stderr.on('data', (c) => {
      if (err.length < 200000) err += c.toString();
    });
    child.on('error', () => {
      clearTimeout(timer);
      resolve({ duration: null, pixels: 0 });
    });
    child.on('close', () => {
      clearTimeout(timer);
      resolve(parseProbe(err));
    });
  });
}

function lowerPriority(child) {
  try {
    if (child.pid) os.setPriority(child.pid, os.constants.priority.PRIORITY_BELOW_NORMAL);
  } catch {
    // priority is a courtesy, not a requirement
  }
}

/** The kind of media (audio, video, image) an input extension stands for, or null. */
function kindOf(input) {
  const e = path.extname(input).slice(1).toLowerCase();
  return Object.keys(INPUT_KIND).find((k) => INPUT_KIND[k].has(e)) || null;
}

/** Throws a coded error when an input is over one of the ceilings. */
function checkLimits({ bytes, duration, pixels }) {
  if (bytes > LIMITS.maxInputBytes) throw coded('too-large');
  if (duration && duration > LIMITS.maxDurationSec) throw coded('too-long');
  if (pixels > LIMITS.maxPixels) throw coded('too-many-pixels');
}

/** Longest a run may last for a media of `duration` seconds (null: unknown). */
function runDeadlineMs(duration) {
  return LIMITS.baseRunMs + (duration || 0) * 1000 * LIMITS.runFactor;
}

/**
 * Converts one file. Returns { outPath }. opts: { ffmpeg, encoders, onProgress(0..1), control: { cancel } }.
 * On failure or cancel, a partial output is removed.
 */
async function convertFile(input, presetId, { ffmpeg, encoders = null, onProgress, control } = {}) {
  const preset = PRESETS[presetId];
  if (!preset) throw coded('bad-preset');
  const presetList = presetArgs(presetId, encoders);
  if (!presetList) throw coded('no-encoder');
  if (!ffmpeg) throw coded('no-ffmpeg');
  const kind = kindOf(input);
  if (!kind) throw coded('unsupported-input');
  if (await isConcatScript(input)) throw coded('unsupported-input');
  const caps = await readCaps(ffmpeg);
  const st = await fs.promises.stat(input);
  const probe = await probeInput(ffmpeg, input, kind, caps);
  checkLimits({ bytes: st.size, duration: probe.duration, pixels: probe.pixels });
  const out = await freeOutputPath(input, preset.ext);
  if (!out) throw coded('exists');
  // The output name is taken exclusively first ('wx'): ffmpeg then writes over this empty file
  // only, and a failure removes a file this call created, never someone else's.
  try {
    await (await fs.promises.open(out, 'wx')).close();
  } catch (err) {
    throw Object.assign(err, { code: err.code === 'EEXIST' ? 'exists' : err.code });
  }
  const args = buildArgs({ input, out, kind, presetList, caps, threads: threadCount() });
  return runFfmpeg(ffmpeg, input, presetList, out, { onProgress, control, args, maxMs: runDeadlineMs(probe.duration) });
}

// ffmpeg processes alive right now: stopped together when the app quits.
const activeChildren = new Set();
/** A conversion that prints nothing for this long is considered stuck and is stopped. */
const STALL_MS = 120000;

/** Stops every running ffmpeg. Their partial outputs are removed by each run's close handler. */
function stopAll() {
  for (const child of activeChildren) {
    try {
      child.kill();
    } catch {
      // already gone
    }
  }
}

function runFfmpeg(ffmpeg, input, presetList, out, { onProgress, control, stallMs = STALL_MS, maxMs = 0, args = null }) {
  return new Promise((resolve, reject) => {
    const argv = args || buildArgs({ input, out, kind: kindOf(input), presetList });
    const child = spawn(ffmpeg, argv, { windowsHide: true, stdio: ['ignore', 'ignore', 'pipe'], shell: false });
    lowerPriority(child);
    let duration = null;
    let tail = '';
    activeChildren.add(child);
    let stopped = null; // 'canceled' | 'stalled' | 'timeout' once we ended the process ourselves
    const deadline = maxMs > 0 ? setTimeout(() => stop('timeout'), maxMs) : null;
    const stop = (why) => {
      if (stopped) return;
      stopped = why;
      child.kill();
    };
    let watchdog = null;
    const arm = () => {
      clearTimeout(watchdog);
      if (stallMs > 0) watchdog = setTimeout(() => stop('stalled'), stallMs);
    };
    arm();
    if (control) control.cancel = () => stop('canceled');
    child.stderr.on('data', (chunk) => {
      arm();
      const text = chunk.toString();
      tail = (tail + text).slice(-4000);
      if (duration === null) {
        const d = /Duration:\s*(\d+:\d+:\d+(?:\.\d+)?)/.exec(tail);
        if (d) duration = parseTime(d[1]);
      }
      const t = /time=\s*(\d+:\d+:\d+(?:\.\d+)?)/.exec(text);
      if (t && duration && onProgress) onProgress(Math.min(1, parseTime(t[1]) / duration));
    });
    child.on('error', (err) => {
      clearTimeout(watchdog);
      clearTimeout(deadline);
      activeChildren.delete(child);
      reject(Object.assign(err, { code: err.code || 'spawn-failed' }));
    });
    child.on('close', async (code) => {
      clearTimeout(watchdog);
      clearTimeout(deadline);
      activeChildren.delete(child);
      if (code === 0 && !stopped) {
        try {
          const st = await fs.promises.stat(out);
          if (st.size > 0) return resolve({ outPath: out });
        } catch {
          // falls through
        }
      }
      await fs.promises.rm(out, { force: true }).catch(() => {});
      const last = tail.trim().split('\n').pop() || '';
      const reason = stopped === 'stalled' || stopped === 'timeout' ? stopped : stopped || code === null ? 'canceled' : 'ffmpeg-failed';
      reject(Object.assign(new Error(last.slice(0, 200)), { code: reason }));
    });
  });
}

module.exports = { hashProgram, checkFfmpegChoice, PRESETS, presetArgs, availablePresets, parseEncoders, readEncoders, targetsFor, findFfmpeg, locateFfmpeg, isFfmpegName, isNetworkPath, isConcatScript, bundledFfmpegNotice, freeOutputPath, convertFile, parseTime, stopAll, runFfmpeg, buildArgs, parseCaps, parseProbe, checkLimits, runDeadlineMs, fileArg, kindOf, LIMITS, DEMUXERS };
