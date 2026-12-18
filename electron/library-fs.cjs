// Library explorer: the file system side, without Electron, so tests can load it.
//
// Security model (same spirit as the main process's file approvals):
// - The renderer may only list folders under a "root": the home folder, a local drive, or a
//   folder the user added through the system folder dialog. Every path is resolved with
//   realpath (junctions, symlinks) and must still be under one of the roots' realpaths.
// - Listing returns names and metadata only. File bytes still go through readSupportedFile
//   (supported document types), which never approves a path for direct saving.
// - UNC paths (\\server\share) stay refused by isUnsafePath: a network drive is reachable as a mapped
//   drive letter only.
'use strict';

const fs = require('fs');
const path = require('path');

const DEFAULT_LIST_LIMIT = 5000;
const SEARCH_RESULT_LIMIT = 500;
const SEARCH_DIR_LIMIT = 20000;

// Names that are never shown: system bookkeeping files and folders.
const HIDDEN_NAMES = new Set([
  '$recycle.bin',
  'system volume information',
  'desktop.ini',
  'thumbs.db',
  '.ds_store',
  'ntuser.dat',
  'ntuser.ini',
  'pagefile.sys',
  'hiberfil.sys',
  'swapfile.sys',
  'dumpstack.log.tmp',
  'config.msi',
  'recovery',
  '$windows.~ws',
  '$windows.~bt',
  '$winreagent',
  '.spotlight-v100',
  '.fseventsd',
  '.trashes',
]);

function isHiddenName(name) {
  if (!name) return true;
  const lower = name.toLowerCase();
  if (HIDDEN_NAMES.has(lower)) return true;
  if (lower.startsWith('ntuser.dat')) return true;
  if (lower.startsWith('~$')) return true; // Office lock files
  return name.startsWith('.');
}

function isUncPath(p) {
  return typeof p === 'string' && (p.startsWith('\\\\') || p.replace(/\\/g, '/').startsWith('//'));
}

/**
 * Refuses NUL bytes, relative paths, any ".." segment and Windows device paths (\\?\, \\.\).
 * UNC paths (\\server\share) are refused unless `allowUnc`: they are only accepted under a
 * network root the OS or the user declared (known folder redirected to a network drive, or a folder
 * picked in the system dialog), never as an arbitrary address from the page.
 */
function hasUnsafeSyntax(p, options = {}) {
  if (!p || typeof p !== 'string') return true;
  if (p.includes('\0')) return true;
  const normalized = p.replace(/\\/g, '/');
  if (/^\/\/[?.]\//.test(normalized)) return true; // device namespace
  if (isUncPath(p) && !options.allowUnc) return true;
  if (!isUncPath(p) && !path.isAbsolute(p)) return true;
  // No ".." segment at all, even one that would resolve inside a root.
  return normalized.split('/').some((seg) => seg === '..');
}

function sameOrInside(child, parent, platform = process.platform) {
  const norm = (s) => (platform === 'win32' ? s.toLowerCase() : s);
  const c = norm(child);
  const p = norm(parent);
  if (c === p) return true;
  const withSep = p.endsWith(path.sep) || p.endsWith('/') ? p : p + path.sep;
  return c.startsWith(withSep);
}

/**
 * Resolves `requested` and checks it is inside one of `rootPaths`.
 * Returns the real path, or null when it is refused or does not exist.
 */
async function resolveInsideRoots(requested, rootPaths, platform = process.platform) {
  if (hasUnsafeSyntax(requested, { allowUnc: true })) return null;
  const lexical = path.resolve(requested);
  // 1. Lexical check first, so nothing outside the roots is ever touched (no request to an
  //    unknown network host). A UNC path must sit under a UNC root.
  const lexicalRoot = rootPaths.find(
    (root) => !hasUnsafeSyntax(root, { allowUnc: true }) && sameOrInside(lexical, path.resolve(root), platform)
  );
  if (!lexicalRoot) return null;
  if (isUncPath(lexical) && !isUncPath(lexicalRoot)) return null;
  // 2. Real path (junctions, symlinks) must still be under a root.
  let real;
  try {
    real = await fs.promises.realpath(lexical);
  } catch {
    return null;
  }
  if (hasUnsafeSyntax(real, { allowUnc: isUncPath(lexicalRoot) })) return null;
  for (const root of rootPaths) {
    if (hasUnsafeSyntax(root, { allowUnc: true })) continue;
    let realRoot;
    try {
      realRoot = await fs.promises.realpath(root);
    } catch {
      continue;
    }
    if (sameOrInside(real, realRoot, platform)) return real;
  }
  return null;
}

function extOf(name) {
  const i = name.lastIndexOf('.');
  return i > 0 ? name.slice(i + 1).toLowerCase() : '';
}

const collator = new Intl.Collator(undefined, { numeric: true, sensitivity: 'base' });

function compareEntries(a, b) {
  if (a.isDirectory !== b.isDirectory) return a.isDirectory ? -1 : 1;
  return collator.compare(a.name, b.name);
}

/** Lists one folder: folders first, natural order, hidden names left out. */
async function listDirectory(dirPath, options = {}) {
  const limit = options.limit || DEFAULT_LIST_LIMIT;
  const showHidden = Boolean(options.showHidden);
  const dirents = await fs.promises.readdir(dirPath, { withFileTypes: true });
  const visible = dirents.filter((d) => showHidden || !isHiddenName(d.name));
  const truncated = visible.length > limit;
  const slice = visible.slice(0, limit);
  const entries = await Promise.all(
    slice.map(async (d) => {
      const full = path.join(dirPath, d.name);
      let isDirectory = d.isDirectory();
      let size;
      let modified;
      try {
        const st = await fs.promises.stat(full);
        isDirectory = st.isDirectory();
        size = isDirectory ? undefined : st.size;
        modified = Math.round(st.mtimeMs);
      } catch {
        // Broken link or no access: keep the name, without metadata.
      }
      return {
        name: d.name,
        path: full,
        isDirectory,
        size,
        modified,
        ext: isDirectory ? '' : extOf(d.name),
      };
    })
  );
  entries.sort(compareEntries);
  return { entries, truncated };
}

/**
 * Searches file and folder names under `dirPath` (case and accent insensitive).
 * Breadth first, capped in results and in folders visited, so it never runs away.
 */
async function searchNames(dirPath, query, options = {}) {
  const fold = (s) =>
    s
      .normalize('NFD')
      .replace(/[̀-ͯ]/g, '')
      .toLowerCase();
  const terms = fold(String(query || '').trim())
    .split(/\s+/)
    .filter(Boolean);
  if (terms.length === 0) return { entries: [], truncated: false };
  const maxResults = options.maxResults || SEARCH_RESULT_LIMIT;
  const maxDirs = options.maxDirs || SEARCH_DIR_LIMIT;
  const shouldStop = options.shouldStop || (() => false);

  const results = [];
  const queue = [dirPath];
  let visited = 0;
  let truncated = false;
  while (queue.length > 0) {
    if (shouldStop()) {
      truncated = true;
      break;
    }
    const dir = queue.shift();
    visited += 1;
    if (visited > maxDirs) {
      truncated = true;
      break;
    }
    let dirents;
    try {
      dirents = await fs.promises.readdir(dir, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const d of dirents) {
      if (isHiddenName(d.name)) continue;
      const full = path.join(dir, d.name);
      // Do not follow links while searching (loops, junctions to other drives).
      if (d.isDirectory() && !d.isSymbolicLink()) queue.push(full);
      const folded = fold(d.name);
      if (terms.every((t) => folded.includes(t))) {
        results.push({
          name: d.name,
          path: full,
          isDirectory: d.isDirectory(),
          ext: d.isDirectory() ? '' : extOf(d.name),
        });
        if (results.length >= maxResults) {
          return { entries: results.sort(compareEntries), truncated: true };
        }
      }
    }
  }
  return { entries: results.sort(compareEntries), truncated };
}

/** Local drives: probes C: to Z: on Windows (no child process), "/" and mounted volumes elsewhere. */
async function listDrives(platform = process.platform, env = process.env) {
  const drives = [];
  if (platform === 'win32') {
    for (let code = 'C'.charCodeAt(0); code <= 'Z'.charCodeAt(0); code += 1) {
      const letter = String.fromCharCode(code);
      const root = `${letter}:\\`;
      try {
        await fs.promises.access(root, fs.constants.R_OK);
        drives.push({ id: `drive:${letter}`, kind: 'drive', name: `${letter}:`, path: root });
      } catch {
        // Not mounted or no medium.
      }
    }
    return drives;
  }
  drives.push({ id: 'drive:/', kind: 'drive', name: '/', path: '/' });
  const mountDirs =
    platform === 'darwin'
      ? ['/Volumes']
      : [env.USER ? `/media/${env.USER}` : null, `/run/media/${env.USER || ''}`, '/mnt'].filter(Boolean);
  for (const base of mountDirs) {
    let dirents = [];
    try {
      dirents = await fs.promises.readdir(base, { withFileTypes: true });
    } catch {
      continue;
    }
    for (const d of dirents) {
      if (isHiddenName(d.name)) continue;
      const full = path.join(base, d.name);
      if (platform === 'darwin') {
        // The startup disk also appears in /Volumes as a link to "/".
        try {
          if ((await fs.promises.realpath(full)) === '/') continue;
        } catch {
          continue;
        }
      }
      drives.push({ id: `drive:${full}`, kind: 'drive', name: d.name, path: full });
    }
  }
  return drives;
}

/** Standard folders shown as shortcuts (they are inside the home root). */
function standardFolders(getPath) {
  const keys = ['desktop', 'documents', 'downloads', 'pictures', 'music', 'videos'];
  const out = [];
  for (const key of keys) {
    try {
      const p = getPath(key);
      if (p && fs.existsSync(p)) out.push({ id: `std:${key}`, kind: 'standard', key, path: p });
    } catch {
      // getPath throws for folders the OS does not have.
    }
  }
  return out;
}

// ---- Folders added by the user (persisted) ----

function readAddedFolders(file) {
  try {
    const data = JSON.parse(fs.readFileSync(file, 'utf8'));
    if (!Array.isArray(data.folders)) return [];
    return data.folders.filter((p) => typeof p === 'string' && !hasUnsafeSyntax(p, { allowUnc: true }));
  } catch {
    return [];
  }
}

function writeAddedFolders(file, folders) {
  const unique = [...new Set(folders)];
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, JSON.stringify({ folders: unique }, null, 2), 'utf8');
  return unique;
}

// Largest document opened from the Library. Above, it is refused before being read: the whole
// file is read, copied to the page, and text is also decoded, so a 1.5 GB .csv would take
// several GB of memory and freeze the app before failing.
const MAX_DOCUMENT_BYTES = 1024 * 1024 * 1024;
const MAX_TEXT_DOCUMENT_BYTES = 100 * 1024 * 1024;
const TEXT_DOCUMENT_EXT = /^(md|markdown|mdx|txt|csv|tsv|html?)$/i;

/** Types the OS draws a thumbnail for (same list as LIBRARY_THUMB_EXT in src/utils/libraryModel.ts). */
const THUMBNAIL_EXT = new Set([
  'png', 'jpg', 'jpeg', 'webp', 'bmp', 'gif', 'heic', 'tif', 'tiff', 'avif',
  'pdf', 'mp4', 'mov', 'mkv', 'avi', 'webm', 'mp3', 'flac', 'm4a',
]);

/** True when a thumbnail may be asked for this file (checked here, not only in the page). */
function canThumbnail(filePath) {
  return THUMBNAIL_EXT.has(extOf(path.basename(String(filePath))));
}

/** Reads a supported document found through the Library (path already resolved inside a root). */
function readDocumentPayload(resolved, supportedExtRegex) {
  if (!supportedExtRegex.test(resolved)) return null;
  const st = fs.statSync(resolved);
  if (!st.isFile()) return null;
  if (st.size > maxBytesFor(resolved)) return null;
  const payload = documentPayload(path.basename(resolved), fs.readFileSync(resolved), supportedExtRegex);
  return payload && { ...payload, filePath: resolved };
}

function maxBytesFor(name) {
  return TEXT_DOCUMENT_EXT.test(extOf(path.basename(name))) ? MAX_TEXT_DOCUMENT_BYTES : MAX_DOCUMENT_BYTES;
}

/** The document the page opens, from bytes already in memory (no file path: never saved over). */
function documentPayload(name, bytes, supportedExtRegex) {
  if (!supportedExtRegex.test(name) || bytes.length > maxBytesFor(name)) return null;
  const ext = path.extname(name).toLowerCase().replace(/^\./, '');
  const isText = TEXT_DOCUMENT_EXT.test(ext);
  return {
    name,
    filePath: '',
    ext,
    bytes: new Uint8Array(bytes),
    textContent: isText ? bytes.toString('utf8') : undefined,
  };
}

module.exports = {
  DEFAULT_LIST_LIMIT,
  isUncPath,
  readDocumentPayload,
  documentPayload,
  MAX_DOCUMENT_BYTES,
  MAX_TEXT_DOCUMENT_BYTES,
  THUMBNAIL_EXT,
  canThumbnail,
  isHiddenName,
  hasUnsafeSyntax,
  sameOrInside,
  resolveInsideRoots,
  listDirectory,
  searchNames,
  listDrives,
  standardFolders,
  readAddedFolders,
  writeAddedFolders,
  extOf,
};
