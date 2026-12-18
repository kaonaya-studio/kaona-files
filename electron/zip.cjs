'use strict';

// ZIP archives without dependencies (Node's zlib): read the list of entries without
// extracting, extract some or all, and create an archive from files and folders.
// ZIP64 is read and written (archives and files over 4 GB, more than 65,535 entries).
// Safety: an entry whose name would leave the target folder (absolute path, "..", drive
// letter, device name) is refused; extraction never overwrites a file; every extracted
// file's CRC-32 is checked. Encrypted entries are listed but not extracted.
// Against archive bombs: an archive where two entries share the same bytes is refused, the
// caller gives a byte budget checked against the declared sizes before anything is written (an
// entry can never write more than it declares), and extraction stops at the first "disk full".

const fs = require('fs');
const path = require('path');
const zlib = require('zlib');
const { pipeline } = require('stream/promises');
const { Transform } = require('stream');

class ZipError extends Error {
  constructor(code, message) {
    super(message || code);
    this.code = code;
  }
}
const fail = (code, message) => {
  throw new ZipError(code, message);
};

const crc32 =
  typeof zlib.crc32 === 'function'
    ? (buf, prev = 0) => zlib.crc32(buf, prev)
    : (() => {
        const table = new Uint32Array(256);
        for (let n = 0; n < 256; n += 1) {
          let c = n;
          for (let k = 0; k < 8; k += 1) c = c & 1 ? 0xedb88320 ^ (c >>> 1) : c >>> 1;
          table[n] = c >>> 0;
        }
        return (buf, prev = 0) => {
          let c = (prev ^ 0xffffffff) >>> 0;
          for (let i = 0; i < buf.length; i += 1) c = table[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
          return (c ^ 0xffffffff) >>> 0;
        };
      })();

const SIG_LOCAL = 0x04034b50;
const SIG_CENTRAL = 0x02014b50;
const SIG_EOCD = 0x06054b50;
const SIG_EOCD64 = 0x06064b50;
const SIG_EOCD64_LOC = 0x07064b50;
const U32 = 0xffffffff;
const U16 = 0xffff;

async function readAt(fd, position, length) {
  const buf = Buffer.alloc(length);
  const { bytesRead } = await fd.read(buf, 0, length, position);
  return buf.subarray(0, bytesRead);
}

function dosDateToMs(date, time) {
  const y = ((date >> 9) & 0x7f) + 1980;
  const mo = ((date >> 5) & 0x0f) - 1;
  const d = date & 0x1f;
  const h = (time >> 11) & 0x1f;
  const mi = (time >> 5) & 0x3f;
  const s = (time & 0x1f) * 2;
  return new Date(y, mo, d || 1, h, mi, s).getTime();
}

function msToDos(ms) {
  const d = new Date(ms);
  const y = Math.max(1980, Math.min(2107, d.getFullYear()));
  return {
    date: ((y - 1980) << 9) | ((d.getMonth() + 1) << 5) | d.getDate(),
    time: (d.getHours() << 11) | (d.getMinutes() << 5) | Math.floor(d.getSeconds() / 2),
  };
}

/** Lists the entries of a ZIP file: [{ name, dir, size, compressedSize, method, encrypted, mtimeMs, crc, offset }]. */
async function listZip(filePath) {
  const fd = await fs.promises.open(filePath, 'r');
  try {
    const { size } = await fd.stat();
    if (size < 22) fail('not-zip');
    const tailLen = Math.min(size, 22 + 65535);
    const tail = await readAt(fd, size - tailLen, tailLen);
    let e = -1;
    for (let i = tail.length - 22; i >= 0; i -= 1) {
      if (tail.readUInt32LE(i) === SIG_EOCD) {
        e = i;
        break;
      }
    }
    if (e < 0) fail('not-zip');
    let count = tail.readUInt16LE(e + 10);
    let cdSize = tail.readUInt32LE(e + 12);
    let cdOffset = tail.readUInt32LE(e + 16);
    if (count === U16 || cdSize === U32 || cdOffset === U32) {
      // ZIP64 end of central directory, through its locator just before the EOCD.
      const locPos = size - tailLen + e - 20;
      if (locPos < 0) fail('zip-corrupt');
      const loc = await readAt(fd, locPos, 20);
      if (loc.readUInt32LE(0) !== SIG_EOCD64_LOC) fail('zip-corrupt');
      const eocd64 = await readAt(fd, Number(loc.readBigUInt64LE(8)), 56);
      if (eocd64.readUInt32LE(0) !== SIG_EOCD64) fail('zip-corrupt');
      count = Number(eocd64.readBigUInt64LE(32));
      cdSize = Number(eocd64.readBigUInt64LE(40));
      cdOffset = Number(eocd64.readBigUInt64LE(48));
    }
    if (cdOffset + cdSize > size || count > 2_000_000) fail('zip-corrupt');
    const cd = await readAt(fd, cdOffset, cdSize);
    const entries = [];
    let p = 0;
    for (let i = 0; i < count; i += 1) {
      if (p + 46 > cd.length || cd.readUInt32LE(p) !== SIG_CENTRAL) fail('zip-corrupt');
      const flags = cd.readUInt16LE(p + 8);
      const method = cd.readUInt16LE(p + 10);
      const time = cd.readUInt16LE(p + 12);
      const date = cd.readUInt16LE(p + 14);
      const crc = cd.readUInt32LE(p + 16);
      let compressedSize = cd.readUInt32LE(p + 20);
      let uncompressedSize = cd.readUInt32LE(p + 24);
      const nameLen = cd.readUInt16LE(p + 28);
      const extraLen = cd.readUInt16LE(p + 30);
      const commentLen = cd.readUInt16LE(p + 32);
      let offset = cd.readUInt32LE(p + 42);
      const nameBuf = cd.subarray(p + 46, p + 46 + nameLen);
      const name = flags & 0x800 ? nameBuf.toString('utf8') : decodeCp437(nameBuf);
      let x = p + 46 + nameLen;
      const xEnd = x + extraLen;
      while (x + 4 <= xEnd) {
        const id = cd.readUInt16LE(x);
        const len = cd.readUInt16LE(x + 2);
        if (id === 0x0001) {
          let q = x + 4;
          if (uncompressedSize === U32) (uncompressedSize = Number(cd.readBigUInt64LE(q))), (q += 8);
          if (compressedSize === U32) (compressedSize = Number(cd.readBigUInt64LE(q))), (q += 8);
          if (offset === U32) offset = Number(cd.readBigUInt64LE(q));
        }
        x += 4 + len;
      }
      entries.push({
        name,
        dir: name.endsWith('/') || name.endsWith('\\'),
        size: uncompressedSize,
        compressedSize,
        method,
        encrypted: Boolean(flags & 1),
        mtimeMs: dosDateToMs(date, time),
        crc,
        offset,
      });
      p = xEnd + commentLen;
    }
    return entries;
  } finally {
    await fd.close();
  }
}

// Code page 437 for old archives without the UTF-8 flag (only the upper half differs).
const CP437 =
  'ÇüéâäàåçêëèïîìÄÅÉæÆôöòûùÿÖÜ¢£¥₧ƒáíóúñÑªº¿⌐¬½¼¡«»░▒▓│┤╡╢╖╕╣║╗╝╜╛┐└┴┬├─┼╞╟╚╔╩╦╠═╬╧╨╤╥╙╘╒╓╫╪┘┌█▄▌▐▀αßΓπΣσµτΦΘΩδ∞φε∩≡±≥≤⌠⌡÷≈°∙·√ⁿ²■ ';
function decodeCp437(buf) {
  let s = '';
  for (const b of buf) s += b < 128 ? String.fromCharCode(b) : CP437[b - 128];
  return s;
}

const BAD_SEGMENT = /[<>:"|?*\u0000-\u001F]/;
// The same device names as renaming (COM¹, CONIN$, CONOUT$ included).
const { RESERVED } = require('./library-rename.cjs');

/** Safe relative path for an entry, or null when it would leave the target folder. */
function safeRelative(name) {
  const parts = String(name).replace(/\\/g, '/').split('/').filter((s) => s !== '' && s !== '.');
  if (!parts.length) return null;
  if (/^[a-zA-Z]:/.test(parts[0]) || String(name).startsWith('/') || String(name).startsWith('\\')) return null;
  for (const s of parts) {
    if (s === '..' || BAD_SEGMENT.test(s) || RESERVED.test(s) || /[. ]$/.test(s)) return null;
  }
  return parts.join(path.sep);
}

/**
 * Refuses an archive where two entries share bytes. A bomb names the same compressed block many
 * times: a few kilobytes then unpack to terabytes. Each entry takes at least its 30-byte local
 * header and its compressed data; a well-formed archive never has two of them overlap.
 */
function assertNoOverlap(entries) {
  const spans = entries.map((e) => [e.offset, e.offset + 30 + e.compressedSize]).sort((a, b) => a[0] - b[0]);
  for (let i = 1; i < spans.length; i += 1) if (spans[i][0] < spans[i - 1][1]) fail('zip-overlap');
}

function chooseEntries(entries, names) {
  const wanted = names && names.length ? names.map((n) => n.replace(/\\/g, '/')) : null;
  return entries.filter((e) => !wanted || wanted.some((w) => e.name === w || (w.endsWith('/') && e.name.startsWith(w))));
}

/**
 * What extracting would write, from the declared sizes: { files, bytes, packed }. Throws
 * 'zip-overlap' for an archive bomb. The caller compares `bytes` with the free space, asks the
 * user when warnExtraction() says so, and passes `bytes` back as extractZip's `maxBytes`.
 */
async function planExtraction(filePath, { names } = {}) {
  const entries = await listZip(filePath);
  assertNoOverlap(entries);
  const chosen = chooseEntries(entries, names).filter((e) => !e.dir);
  return {
    files: chosen.length,
    bytes: chosen.reduce((n, e) => n + e.size, 0),
    packed: chosen.reduce((n, e) => n + e.compressedSize, 0),
  };
}

const GIB = 1024 ** 3;
/** Why the user should confirm this extraction ('size', 'ratio', 'count'), or null. */
function warnExtraction(plan) {
  if (plan.bytes > 2 * GIB) return 'size';
  if (plan.bytes > GIB / 4 && plan.bytes > plan.packed * 100) return 'ratio';
  if (plan.files > 50000) return 'count';
  return null;
}

/** Opens a readable stream of one entry's uncompressed bytes (deflate or stored). */
async function entryStream(filePath, entry) {
  if (entry.encrypted) fail('encrypted');
  if (entry.method !== 0 && entry.method !== 8) fail('method-unsupported');
  const fd = await fs.promises.open(filePath, 'r');
  let start;
  try {
    const head = await readAt(fd, entry.offset, 30);
    if (head.length < 30 || head.readUInt32LE(0) !== SIG_LOCAL) fail('zip-corrupt');
    start = entry.offset + 30 + head.readUInt16LE(26) + head.readUInt16LE(28);
  } finally {
    await fd.close();
  }
  const raw = entry.compressedSize
    ? fs.createReadStream(filePath, { start, end: start + entry.compressedSize - 1 })
    : require('stream').Readable.from([]);
  if (entry.method !== 8) return raw;
  // pipe() does not pass a read error on: forward it, or the extraction would wait forever.
  const inflate = zlib.createInflateRaw();
  raw.on('error', (err) => inflate.destroy(err));
  return raw.pipe(inflate);
}

/** Checks CRC-32 and size while bytes pass through; `shouldStop` cancels in the middle of a file. */
function checker(entry, shouldStop) {
  let crc = 0;
  let n = 0;
  return new Transform({
    transform(chunk, _enc, cb) {
      if (shouldStop && shouldStop()) return cb(new ZipError('stopped'));
      crc = crc32(chunk, crc);
      n += chunk.length;
      if (n > entry.size) return cb(new ZipError('zip-corrupt', 'entry larger than announced'));
      cb(null, chunk);
    },
    flush(cb) {
      if (n !== entry.size || crc >>> 0 !== entry.crc >>> 0) return cb(new ZipError('crc-mismatch'));
      cb();
    },
  });
}

/**
 * Creates the target folder (its parent must exist). A folder already there is accepted only
 * when it is a real folder: a link or a junction that appeared in its place is refused, so the
 * extraction cannot be sent somewhere else between choosing the name and writing.
 */
async function makeTargetDir(targetDir) {
  try {
    await fs.promises.mkdir(targetDir);
  } catch (err) {
    if (err.code !== 'EEXIST') throw err;
    const st = await fs.promises.lstat(targetDir);
    if (st.isSymbolicLink() || !st.isDirectory()) fail('unsafe-target');
  }
}

/**
 * Extracts entries into `targetDir` (created if missing; its parent must exist). `names` limits the entries
 * (a folder name selects everything under it). Existing files are never overwritten.
 * `maxBytes` is the budget for the declared sizes of what is extracted: above it nothing is
 * written ('too-large'). An archive whose entries overlap is refused ('zip-overlap').
 * Returns { written: [...], skipped: [{ name, error }], stopped } where `stopped` is null,
 * 'canceled' (shouldStop) or 'no-space' (disk full: the rest is not attempted).
 */
async function extractZip(filePath, targetDir, { names, onProgress, shouldStop, maxBytes = Infinity } = {}) {
  const entries = await listZip(filePath);
  assertNoOverlap(entries);
  const chosen = chooseEntries(entries, names);
  if (chosen.reduce((n, e) => n + (e.dir ? 0 : e.size), 0) > maxBytes) fail('too-large');
  await makeTargetDir(targetDir);
  const root = path.resolve(targetDir);
  const written = [];
  const skipped = [];
  let stopped = null;
  let done = 0;
  for (const e of chosen) {
    if (shouldStop && shouldStop()) {
      stopped = 'canceled';
      break;
    }
    const rel = safeRelative(e.name);
    if (!rel) {
      skipped.push({ name: e.name, error: 'unsafe-name' });
      continue;
    }
    const dest = path.join(root, rel);
    if (!dest.startsWith(root + path.sep)) {
      skipped.push({ name: e.name, error: 'unsafe-name' });
      continue;
    }
    try {
      if (e.dir) {
        await fs.promises.mkdir(dest, { recursive: true });
      } else {
        await fs.promises.mkdir(path.dirname(dest), { recursive: true });
        // Created exclusively first: an existing file is left alone (EEXIST), and only a file
        // this call created is removed when the entry turns out to be broken.
        const handle = await fs.promises.open(dest, 'wx');
        try {
          await pipeline(await entryStream(filePath, e), checker(e, shouldStop), handle.createWriteStream());
        } catch (err) {
          await handle.close().catch(() => {});
          await fs.promises.rm(dest, { force: true }).catch(() => {});
          throw err;
        }
        await handle.close().catch(() => {});
        await fs.promises.utimes(dest, new Date(), new Date(e.mtimeMs)).catch(() => {});
        written.push(dest);
      }
    } catch (err) {
      const code = (err && err.code) || 'failed';
      if (code === 'stopped') {
        stopped = 'canceled';
        break;
      }
      skipped.push({ name: e.name, error: code });
      // Disk full (or quota reached): every other entry would fail the same way.
      if (code === 'ENOSPC' || code === 'EDQUOT') {
        stopped = 'no-space';
        break;
      }
    }
    done += 1;
    if (onProgress) onProgress({ done, total: chosen.length });
  }
  return { written, skipped, stopped };
}

/** Reads one entry fully (for a preview); refuses entries over `max` bytes. */
async function readEntry(filePath, name, max = 64 * 1024 * 1024) {
  const e = (await listZip(filePath)).find((x) => x.name === name && !x.dir);
  if (!e) fail('not-found');
  if (e.size > max) fail('too-large');
  const chunks = [];
  await pipeline(await entryStream(filePath, e), checker(e), async function* (src) {
    for await (const c of src) chunks.push(c);
  });
  return Buffer.concat(chunks);
}

/**
 * Creates `zipPath` (never overwrites) from files and folders. Folders are added with their
 * content (links skipped). Names inside are relative to each item's parent folder.
 */
async function createZip(zipPath, items, { level = 6, onProgress, shouldStop } = {}) {
  // Collect files first, for progress and sizes.
  const files = [];
  const walk = async (abs, rel) => {
    const st = await fs.promises.lstat(abs);
    if (st.isSymbolicLink()) return;
    if (st.isDirectory()) {
      files.push({ abs, rel: `${rel}/`, dir: true, mtimeMs: st.mtimeMs, size: 0 });
      for (const name of (await fs.promises.readdir(abs)).sort()) await walk(path.join(abs, name), `${rel}/${name}`);
    } else if (st.isFile()) {
      files.push({ abs, rel, dir: false, mtimeMs: st.mtimeMs, size: st.size });
    }
  };
  for (const item of items) await walk(path.resolve(item), path.basename(item));
  if (path.resolve(zipPath) && files.some((f) => path.resolve(f.abs) === path.resolve(zipPath))) fail('zip-inside');
  const total = files.reduce((n, f) => n + f.size, 0);

  const out = await fs.promises.open(zipPath, 'wx');
  let pos = 0;
  const write = async (buf) => {
    await out.write(buf, 0, buf.length, pos);
    pos += buf.length;
  };
  const central = [];
  let doneBytes = 0;
  try {
    for (const f of files) {
      if (shouldStop && shouldStop()) fail('stopped');
      const name = Buffer.from(f.rel, 'utf8');
      const { date, time } = msToDos(f.mtimeMs);
      const method = f.dir ? 0 : 8;
      const offset = pos;
      // Local header: sizes follow in a data descriptor (flag 3), ZIP64 extra always reserved.
      const local = Buffer.alloc(30);
      local.writeUInt32LE(SIG_LOCAL, 0);
      local.writeUInt16LE(45, 4);
      local.writeUInt16LE(0x0808, 6); // UTF-8 names, data descriptor
      local.writeUInt16LE(method, 8);
      local.writeUInt16LE(time, 10);
      local.writeUInt16LE(date, 12);
      local.writeUInt32LE(0, 14);
      local.writeUInt32LE(U32, 18);
      local.writeUInt32LE(U32, 22);
      local.writeUInt16LE(name.length, 26);
      const localExtra = Buffer.alloc(20);
      localExtra.writeUInt16LE(0x0001, 0);
      localExtra.writeUInt16LE(16, 2);
      local.writeUInt16LE(localExtra.length, 28);
      await write(Buffer.concat([local, name, localExtra]));
      let crc = 0;
      let compressed = 0;
      let size = 0;
      if (!f.dir) {
        const deflate = zlib.createDeflateRaw({ level });
        const src = fs.createReadStream(f.abs);
        src.on('data', (c) => {
          crc = crc32(c, crc);
          size += c.length;
          doneBytes += c.length;
          if (onProgress) onProgress({ done: doneBytes, total });
        });
        for await (const chunk of src.pipe(deflate)) {
          compressed += chunk.length;
          await write(chunk);
        }
      }
      const desc = Buffer.alloc(24);
      desc.writeUInt32LE(0x08074b50, 0);
      desc.writeUInt32LE(crc >>> 0, 4);
      desc.writeBigUInt64LE(BigInt(compressed), 8);
      desc.writeBigUInt64LE(BigInt(size), 16);
      await write(desc);
      central.push({ name, date, time, method, crc: crc >>> 0, compressed, size, offset, dir: f.dir });
    }
    const cdStart = pos;
    for (const c of central) {
      const h = Buffer.alloc(46);
      h.writeUInt32LE(SIG_CENTRAL, 0);
      h.writeUInt16LE(0x003f, 4); // made by: MS-DOS attributes, version 6.3
      h.writeUInt16LE(45, 6);
      h.writeUInt16LE(0x0808, 8);
      h.writeUInt16LE(c.method, 10);
      h.writeUInt16LE(c.time, 12);
      h.writeUInt16LE(c.date, 14);
      h.writeUInt32LE(c.crc, 16);
      h.writeUInt32LE(U32, 20);
      h.writeUInt32LE(U32, 24);
      h.writeUInt16LE(c.name.length, 28);
      h.writeUInt16LE(28, 30);
      h.writeUInt32LE(c.dir ? 0x10 : 0, 38);
      h.writeUInt32LE(U32, 42);
      const x = Buffer.alloc(28);
      x.writeUInt16LE(0x0001, 0);
      x.writeUInt16LE(24, 2);
      x.writeBigUInt64LE(BigInt(c.size), 4);
      x.writeBigUInt64LE(BigInt(c.compressed), 12);
      x.writeBigUInt64LE(BigInt(c.offset), 20);
      await write(Buffer.concat([h, c.name, x]));
    }
    const cdSize = pos - cdStart;
    const eocd64Pos = pos;
    const e64 = Buffer.alloc(56);
    e64.writeUInt32LE(SIG_EOCD64, 0);
    e64.writeBigUInt64LE(44n, 4);
    e64.writeUInt16LE(45, 12);
    e64.writeUInt16LE(45, 14);
    e64.writeBigUInt64LE(BigInt(central.length), 24);
    e64.writeBigUInt64LE(BigInt(central.length), 32);
    e64.writeBigUInt64LE(BigInt(cdSize), 40);
    e64.writeBigUInt64LE(BigInt(cdStart), 48);
    const loc = Buffer.alloc(20);
    loc.writeUInt32LE(SIG_EOCD64_LOC, 0);
    loc.writeBigUInt64LE(BigInt(eocd64Pos), 8);
    loc.writeUInt32LE(1, 16);
    const eocd = Buffer.alloc(22);
    eocd.writeUInt32LE(SIG_EOCD, 0);
    eocd.writeUInt16LE(Math.min(central.length, U16), 8);
    eocd.writeUInt16LE(Math.min(central.length, U16), 10);
    eocd.writeUInt32LE(U32, 12);
    eocd.writeUInt32LE(U32, 16);
    await write(Buffer.concat([e64, loc, eocd]));
    await out.close();
  } catch (err) {
    await out.close().catch(() => {});
    await fs.promises.rm(zipPath, { force: true }).catch(() => {});
    throw err;
  }
  return { entries: central.length, bytes: pos, total };
}

// Largest inflated size of the `first` entry of rewriteZip (EPUB's "mimetype" is 20 bytes).
const FIRST_ENTRY_MAX = 1024;

/**
 * Writes a copy of `srcPath` to `destPath` (never overwrites) where the entries named in
 * `replace` (Map name -> Buffer) get new content; every other entry is copied byte for byte
 * (its compressed data is not recompressed). `first` moves one entry to the front, stored
 * without compression (EPUB's "mimetype"). Encrypted archives are refused.
 */
async function rewriteZip(srcPath, destPath, { replace = new Map(), first = null } = {}) {
  const entries = await listZip(srcPath);
  if (entries.some((e) => e.encrypted)) fail('encrypted');
  if (first) {
    const i = entries.findIndex((e) => e.name === first);
    if (i > 0) entries.unshift(entries.splice(i, 1)[0]);
  }
  const src = await fs.promises.open(srcPath, 'r');
  let srcSize;
  try {
    srcSize = (await src.stat()).size;
  } catch (err) {
    await src.close().catch(() => {});
    throw err;
  }
  const out = await fs.promises.open(destPath, 'wx');
  let pos = 0;
  const write = async (buf) => {
    await out.write(buf, 0, buf.length, pos);
    pos += buf.length;
  };
  const central = [];
  try {
    for (const e of entries) {
      let method = e.method;
      let crc = e.crc >>> 0;
      let size = e.size;
      let data;
      if (replace.has(e.name)) {
        const content = replace.get(e.name);
        method = e.name === first ? 0 : 8;
        crc = crc32(content) >>> 0;
        size = content.length;
        data = method === 0 ? content : zlib.deflateRawSync(content, { level: 9 });
      } else {
        const head = await readAt(src, e.offset, 30);
        if (head.length < 30 || head.readUInt32LE(0) !== SIG_LOCAL) fail('zip-corrupt');
        const start = e.offset + 30 + head.readUInt16LE(26) + head.readUInt16LE(28);
        // The size comes from the archive: checked against the file before allocating it.
        if (start + e.compressedSize > srcSize) fail('zip-corrupt');
        data = await readAt(src, start, e.compressedSize);
        if (data.length !== e.compressedSize) fail('zip-corrupt');
        if (e.name === first && method !== 0) {
          // The first entry must be stored: inflate it once. It is a short marker (EPUB's
          // "mimetype" is 20 bytes): its inflated size is bounded.
          try {
            data = zlib.inflateRawSync(data, { maxOutputLength: FIRST_ENTRY_MAX });
          } catch {
            fail('zip-corrupt');
          }
          method = 0;
        }
      }
      const name = Buffer.from(e.name, 'utf8');
      const utf8 = /[^\x00-\x7f]/.test(e.name) ? 0x800 : 0;
      const { date, time } = msToDos(e.mtimeMs);
      const big = size >= U32 || data.length >= U32 || pos >= U32;
      const extra = big ? Buffer.alloc(20) : Buffer.alloc(0);
      if (big) {
        extra.writeUInt16LE(0x0001, 0);
        extra.writeUInt16LE(16, 2);
        extra.writeBigUInt64LE(BigInt(size), 4);
        extra.writeBigUInt64LE(BigInt(data.length), 12);
      }
      const local = Buffer.alloc(30);
      local.writeUInt32LE(SIG_LOCAL, 0);
      local.writeUInt16LE(big ? 45 : 20, 4);
      local.writeUInt16LE(utf8, 6);
      local.writeUInt16LE(method, 8);
      local.writeUInt16LE(time, 10);
      local.writeUInt16LE(date, 12);
      local.writeUInt32LE(crc, 14);
      local.writeUInt32LE(big ? U32 : data.length, 18);
      local.writeUInt32LE(big ? U32 : size, 22);
      local.writeUInt16LE(name.length, 26);
      local.writeUInt16LE(extra.length, 28);
      const offset = pos;
      await write(Buffer.concat([local, name, extra, data]));
      central.push({ name, utf8, method, time, date, crc, compressed: data.length, size, offset, dir: e.dir });
    }
    const cdStart = pos;
    for (const c of central) {
      const big = c.size >= U32 || c.compressed >= U32 || c.offset >= U32;
      const x = big ? Buffer.alloc(28) : Buffer.alloc(0);
      if (big) {
        x.writeUInt16LE(0x0001, 0);
        x.writeUInt16LE(24, 2);
        x.writeBigUInt64LE(BigInt(c.size), 4);
        x.writeBigUInt64LE(BigInt(c.compressed), 12);
        x.writeBigUInt64LE(BigInt(c.offset), 20);
      }
      const h = Buffer.alloc(46);
      h.writeUInt32LE(SIG_CENTRAL, 0);
      h.writeUInt16LE(0x003f, 4);
      h.writeUInt16LE(big ? 45 : 20, 6);
      h.writeUInt16LE(c.utf8, 8);
      h.writeUInt16LE(c.method, 10);
      h.writeUInt16LE(c.time, 12);
      h.writeUInt16LE(c.date, 14);
      h.writeUInt32LE(c.crc, 16);
      h.writeUInt32LE(big ? U32 : c.compressed, 20);
      h.writeUInt32LE(big ? U32 : c.size, 24);
      h.writeUInt16LE(c.name.length, 28);
      h.writeUInt16LE(x.length, 30);
      h.writeUInt32LE(c.dir ? 0x10 : 0, 38);
      h.writeUInt32LE(big ? U32 : c.offset, 42);
      await write(Buffer.concat([h, c.name, x]));
    }
    const cdSize = pos - cdStart;
    const eocd = Buffer.alloc(22);
    eocd.writeUInt32LE(SIG_EOCD, 0);
    eocd.writeUInt16LE(central.length, 8);
    eocd.writeUInt16LE(central.length, 10);
    eocd.writeUInt32LE(cdSize, 12);
    eocd.writeUInt32LE(cdStart, 16);
    if (central.length >= U16 || cdStart >= U32) fail('too-large');
    await write(eocd);
    await out.close();
    await src.close();
  } catch (err) {
    await out.close().catch(() => {});
    await src.close().catch(() => {});
    await fs.promises.rm(destPath, { force: true }).catch(() => {});
    throw err;
  }
  return { entries: central.length, bytes: pos };
}

/**
 * Removes the "kaona-zip-XXXXXX" folders that earlier versions left in the temp folder with a
 * clear copy of a document opened from an archive. Only real folders with that exact
 * name, only the files directly inside: no recursion, and a link is never followed.
 */
async function sweepTempCopies(tempDir) {
  let removed = 0;
  const entries = await fs.promises.readdir(tempDir, { withFileTypes: true }).catch(() => []);
  for (const entry of entries) {
    if (!entry.isDirectory() || !/^kaona-zip-[A-Za-z0-9]{6}$/.test(entry.name)) continue;
    const dir = path.join(tempDir, entry.name);
    try {
      for (const file of await fs.promises.readdir(dir, { withFileTypes: true })) {
        if (file.isFile()) await fs.promises.unlink(path.join(dir, file.name));
      }
      await fs.promises.rmdir(dir);
      removed += 1;
    } catch {
      // Still open elsewhere, or not only files: left for the next start.
    }
  }
  return removed;
}

module.exports = { sweepTempCopies, listZip, extractZip, planExtraction, warnExtraction, readEntry, createZip, rewriteZip, safeRelative, ZipError, crc32 };
