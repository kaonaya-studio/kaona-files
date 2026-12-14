'use strict';

// Exact duplicates in a folder and its subfolders (same bytes, not "similar").
// Files are grouped by size, then by a hash of their first 64 KB, then by a full SHA-256:
// only files that can still be duplicates are read, and only as far as needed.
// Hard links to the same file (same device and inode) count once. Links are not followed.
// No dependencies.

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const HEAD_BYTES = 64 * 1024;
const SKIP_DIRS = new Set(['node_modules', '.git', '$recycle.bin', 'system volume information', '#recycle', '@eadir']);

async function hashFile(filePath, limit = Infinity) {
  const hash = crypto.createHash('sha256');
  const stream = fs.createReadStream(filePath, limit === Infinity ? {} : { start: 0, end: limit - 1 });
  for await (const chunk of stream) hash.update(chunk);
  return hash.digest('hex');
}

/**
 * Walks `root` and returns files ({ path, size, mtimeMs, dev, ino }).
 * `skipDir(path)` leaves a folder out (system and application folders, see protected-paths.cjs).
 */
async function listFiles(root, { shouldStop, onProgress, skipDir, minSize = 1, maxFiles = 2_000_000 } = {}) {
  const files = [];
  const queue = [root];
  while (queue.length) {
    if (shouldStop && shouldStop()) return null;
    const dir = queue.shift();
    let entries;
    try {
      entries = await fs.promises.readdir(dir, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const e of entries) {
      const p = path.join(dir, e.name);
      if (e.isSymbolicLink()) continue;
      if (e.isDirectory()) {
        if (!SKIP_DIRS.has(e.name.toLowerCase()) && !(skipDir && skipDir(p))) queue.push(p);
        continue;
      }
      if (!e.isFile()) continue;
      try {
        const st = await fs.promises.stat(p, { bigint: true });
        const size = Number(st.size);
        if (size < minSize) continue;
        files.push({ path: p, size, mtimeMs: Number(st.mtimeMs), dev: String(st.dev), ino: String(st.ino) });
        if (files.length >= maxFiles) return files;
      } catch {
        // unreadable: skipped
      }
    }
    if (onProgress) onProgress({ phase: 'list', files: files.length });
  }
  return files;
}

function groupBy(items, key) {
  const m = new Map();
  for (const it of items) {
    const k = key(it);
    if (!m.has(k)) m.set(k, []);
    m.get(k).push(it);
  }
  return [...m.values()];
}

/** Keeps one file per (device, inode): hard links are the same file. */
function dropHardLinks(group) {
  const seen = new Set();
  return group.filter((f) => {
    const k = `${f.dev}:${f.ino}`;
    if (f.ino !== '0' && seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

/**
 * Finds exact duplicates under `root`.
 * Returns { groups: [{ size, hash, files: [...] }], scanned, wasted } sorted by wasted space,
 * or null when stopped.
 */
async function findDuplicates(root, opts = {}) {
  const files = await listFiles(root, opts);
  if (!files) return null;
  const stop = () => Boolean(opts.shouldStop && opts.shouldStop());
  let candidates = groupBy(files, (f) => f.size)
    .map(dropHardLinks)
    .filter((g) => g.length > 1);
  const toHash = candidates.reduce((n, g) => n + g.length, 0);
  let hashed = 0;
  const progress = () => opts.onProgress && opts.onProgress({ phase: 'hash', files: files.length, hashed, toHash });

  // First 64 KB (whole file when smaller).
  const headGroups = [];
  for (const g of candidates) {
    for (const f of g) {
      if (stop()) return null;
      try {
        f.head = await hashFile(f.path, HEAD_BYTES);
      } catch {
        f.head = null;
      }
      hashed += 1;
      if (hashed % 50 === 0) progress();
    }
    headGroups.push(...groupBy(g.filter((f) => f.head), (f) => f.head).filter((x) => x.length > 1));
  }

  // Full hash, only for larger files whose first 64 KB match.
  const groups = [];
  for (const g of headGroups) {
    if (g[0].size <= HEAD_BYTES) {
      groups.push({ size: g[0].size, hash: g[0].head, files: g });
      continue;
    }
    for (const f of g) {
      if (stop()) return null;
      try {
        f.full = await hashFile(f.path);
      } catch {
        f.full = null;
      }
    }
    for (const same of groupBy(g.filter((f) => f.full), (f) => f.full)) {
      if (same.length > 1) groups.push({ size: same[0].size, hash: same[0].full, files: same });
    }
    progress();
  }
  for (const g of groups) {
    g.files = g.files.map(({ path: p, size, mtimeMs }) => ({ path: p, size, mtimeMs }));
    g.wasted = g.size * (g.files.length - 1);
  }
  groups.sort((a, b) => b.wasted - a.wasted);
  return { groups, scanned: files.length, wasted: groups.reduce((n, g) => n + g.wasted, 0) };
}

module.exports = { findDuplicates, hashFile, listFiles };
