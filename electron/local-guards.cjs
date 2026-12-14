'use strict';

// Small guards of the main process. No Electron dependency,
// so they run in plain Node tests.

const fs = require('fs');
const path = require('path');
const libraryFs = require('./library-fs.cjs');

/**
 * A command line argument that is a URL ("kaona-pdf://...", "file:...") is never a path.
 * Without this, a web page could open a file already on disk through the app's protocol. Two
 * characters at least before the colon, so a Windows drive letter ("C:\...") stays a path.
 */
function isUrlArgument(arg) {
  return /^[a-z][a-z0-9+.-]+:/i.test(String(arg || ''));
}

const PAIRING_LIMITS = Object.freeze({
  cooldownMs: 10 * 60 * 1000, // after a refusal, the same extension is not asked again for 10 min
  maxRefusalsPerOrigin: 3, // then never again until the app restarts
  maxRefusalsOverall: 6, // within the cooldown, whatever the origin: a local program can forge it
});

/**
 * How often the pairing dialog may come back after the user said no.
 * opts: { now?: () => ms, limits?: partial PAIRING_LIMITS }
 */
function createPairingThrottle({ now = Date.now, limits = {} } = {}) {
  const L = { ...PAIRING_LIMITS, ...limits };
  const refused = new Map(); // origin -> { count, at }
  let recent = []; // times of the latest refusals, all origins
  const prune = (t) => {
    recent = recent.filter((at) => t - at < L.cooldownMs);
  };
  return {
    allows(origin) {
      const t = now();
      prune(t);
      if (recent.length >= L.maxRefusalsOverall) return false;
      const r = refused.get(origin);
      if (!r) return true;
      return r.count < L.maxRefusalsPerOrigin && t - r.at >= L.cooldownMs;
    },
    refuse(origin) {
      const t = now();
      prune(t);
      recent.push(t);
      refused.set(origin, { count: (refused.get(origin)?.count || 0) + 1, at: t });
    },
    accept(origin) {
      refused.delete(origin);
    },
  };
}

// fs.mkdtemp appends exactly six characters to the prefix used by 'kaona:zip-open-entry'.
const ZIP_TEMP_DIR = /^kaona-zip-[A-Za-z0-9]{6}$/;

/**
 * Removes the private copies of documents opened from inside an archive. Real folders
 * only (a link or junction with that name is left alone). Returns how many were removed.
 */
function purgeZipTempDirs(tempRoot) {
  let entries;
  try {
    entries = fs.readdirSync(tempRoot, { withFileTypes: true });
  } catch {
    return 0;
  }
  let removed = 0;
  for (const entry of entries) {
    if (!entry.isDirectory() || !ZIP_TEMP_DIR.test(entry.name)) continue;
    try {
      fs.rmSync(path.join(tempRoot, entry.name), { recursive: true, force: true });
      removed += 1;
    } catch {
      // in use or owned by someone else: it will be tried again next time
    }
  }
  return removed;
}

/**
 * A path the page may ask to read: under a root of the Library, or a file opened from the
 * command line or by the system ("Open with"). `openedPaths` holds the resolved paths of the
 * latter. Returns the path to read, or null.
 */
async function resolveReadablePath(requested, rootPaths, openedPaths, platform = process.platform) {
  if (typeof requested !== 'string' || !requested) return null;
  const inRoots = await libraryFs.resolveInsideRoots(requested, rootPaths, platform);
  if (inRoots) return inRoots;
  if (libraryFs.hasUnsafeSyntax(requested)) return null;
  const resolved = path.resolve(requested);
  const norm = (x) => (platform === 'win32' ? x.toLowerCase() : x);
  for (const opened of openedPaths) {
    if (norm(opened) === norm(resolved)) return resolved;
  }
  return null;
}

module.exports = {
  PAIRING_LIMITS,
  ZIP_TEMP_DIR,
  createPairingThrottle,
  isUrlArgument,
  purgeZipTempDirs,
  resolveReadablePath,
};
