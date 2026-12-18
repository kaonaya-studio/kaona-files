'use strict';

// Name index for "search everywhere" in the Library (without the NTFS
// master file table, which would need administrator rights and native code).
// Folders are walked in the background; only names and the folder tree are kept, so a
// search over a million names stays well under a second. Sizes and dates are read
// afterwards, for the results shown only. No dependencies: Node's fs and zlib.

const fs = require('fs');
const path = require('path');
const zlib = require('zlib');

const FORMAT_VERSION = 1;

/** Folders never walked: system, recycle bins, dependency and VCS stores, app caches. */
const SKIP_DIRS = new Set([
  'node_modules',
  '.git',
  '$recycle.bin',
  'system volume information',
  'appdata',
  '.cache',
  '#recycle',
  '@eadir',
  '.trash',
  '.trashes',
]);

function fold(s) {
  return String(s).normalize('NFD').replace(/\p{M}+/gu, '').toLowerCase();
}

/** Drops roots that sit inside another root (case-insensitive on Windows and macOS). */
function topRoots(roots, caseInsensitive = process.platform !== 'linux') {
  const key = (p) => {
    const r = path.resolve(p);
    return caseInsensitive ? r.toLowerCase() : r;
  };
  const sorted = [...new Set(roots.map((r) => path.resolve(r)))].sort((a, b) => key(a).length - key(b).length);
  const kept = [];
  for (const r of sorted) {
    const k = key(r);
    const inside = kept.some((p) => {
      const kp = key(p);
      const rel = path.relative(kp, k);
      return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
    });
    if (!inside) kept.push(r);
  }
  return kept;
}

// What may not appear inside one name of the index: a path separator, or NUL.
const NAME_SEPARATOR = process.platform === 'win32' ? /[\\/\u0000]/ : /[/\u0000]/;

class NameIndex {
  constructor() {
    this.clear();
  }

  clear() {
    this.names = [];
    this.folded = [];
    this.parent = [];
    this.dir = [];
    this.roots = [];
    this.builtAt = 0;
    this.skipped = 0;
  }

  get size() {
    return this.names.length;
  }

  add(name, parent, isDir) {
    this.names.push(name);
    this.folded.push(fold(name));
    this.parent.push(parent);
    this.dir.push(isDir ? 1 : 0);
    return this.names.length - 1;
  }

  pathOf(i) {
    const parts = [];
    let p = i;
    while (p >= 0) {
      parts.push(this.names[p]);
      p = this.parent[p];
    }
    parts.reverse();
    return path.join(...parts);
  }

  /**
   * Walks the roots breadth first. Errors on a folder (access denied, network drive gone) skip it.
   * opts: { shouldStop(), onProgress(count), concurrency }
   */
  async build(roots, opts = {}) {
    const next = new NameIndex();
    const queue = [];
    for (const root of topRoots(roots)) {
      try {
        const st = await fs.promises.stat(root);
        if (!st.isDirectory()) continue;
      } catch {
        continue;
      }
      const i = next.add(path.resolve(root), -1, true);
      next.roots.push(path.resolve(root));
      queue.push(i);
    }
    const concurrency = opts.concurrency || 8;
    let lastReport = 0;
    let reading = 0; // folders being read: an empty queue is only the end when this is 0
    const stop = () => Boolean(opts.shouldStop && opts.shouldStop());
    const worker = async () => {
      for (;;) {
        if (stop()) return;
        if (queue.length === 0) {
          if (reading === 0) return;
          await new Promise((r) => setTimeout(r, 5));
          continue;
        }
        const di = queue.shift();
        reading += 1;
        let entries = [];
        try {
          entries = await fs.promises.readdir(next.pathOf(di), { withFileTypes: true });
        } catch {
          next.skipped += 1;
        }
        for (const e of entries) {
          // Links are listed but never followed (no loops, no leaving the roots).
          const isDir = e.isDirectory() && !e.isSymbolicLink();
          if (isDir && SKIP_DIRS.has(e.name.toLowerCase())) continue;
          const i = next.add(e.name, di, isDir);
          if (isDir) queue.push(i);
        }
        reading -= 1;
        if (opts.onProgress && next.size - lastReport > 5000) {
          lastReport = next.size;
          opts.onProgress(next.size);
        }
      }
    };
    await Promise.all(Array.from({ length: concurrency }, worker));
    if (opts.shouldStop && opts.shouldStop()) return false;
    next.builtAt = Date.now();
    Object.assign(this, next);
    return true;
  }

  /**
   * Query syntax:
   *   words          every word must appear in the name (accents and case ignored)
   *   "two words"    a phrase
   *   *.pdf  a?c     wildcards over the whole name
   *   ext:pdf;docx   extension filter
   *   folder: file:  only folders / only files
   *   dir\word       a word with a separator matches the full path
   */
  search(query, { limit = 500, allow } = {}) {
    const q = parseQuery(query);
    if (!q.terms.length && !q.ext && !q.wildcards.length) return { results: [], total: 0 };
    const scored = [];
    let total = 0;
    const n = this.names.length;
    for (let i = 0; i < n; i += 1) {
      if (this.parent[i] < 0) continue; // roots themselves
      const isDir = this.dir[i] === 1;
      if (q.only === 'folder' && !isDir) continue;
      if (q.only === 'file' && isDir) continue;
      const name = this.folded[i];
      if (q.ext) {
        if (isDir) continue;
        const dot = name.lastIndexOf('.');
        if (dot <= 0 || !q.ext.has(name.slice(dot + 1))) continue;
      }
      let ok = true;
      let fullPath = null;
      for (const t of q.terms) {
        if (t.path) {
          if (fullPath === null) fullPath = fold(this.pathOf(i));
          if (!fullPath.includes(t.text)) {
            ok = false;
            break;
          }
        } else if (!name.includes(t.text)) {
          ok = false;
          break;
        }
      }
      if (!ok) continue;
      for (const re of q.wildcards) {
        if (!re.test(name)) {
          ok = false;
          break;
        }
      }
      if (!ok) continue;
      if (allow && !allow(i)) continue;
      total += 1;
      // Rank: exact name, then starts with the first word, then folders first, then shorter names.
      const first = q.terms.find((t) => !t.path);
      let score = 0;
      if (first) {
        if (name === first.text) score -= 3000;
        else if (name.startsWith(first.text)) score -= 2000;
      }
      score += name.length;
      if (scored.length < limit) {
        scored.push({ i, score });
        if (scored.length === limit) scored.sort((a, b) => a.score - b.score);
      } else if (score < scored[scored.length - 1].score) {
        scored[scored.length - 1] = { i, score };
        scored.sort((a, b) => a.score - b.score);
      }
    }
    scored.sort((a, b) => a.score - b.score);
    return {
      total,
      results: scored.map(({ i }) => ({ path: this.pathOf(i), name: this.names[i], isDirectory: this.dir[i] === 1 })),
    };
  }

  serialize() {
    const json = JSON.stringify({
      v: FORMAT_VERSION,
      builtAt: this.builtAt,
      roots: this.roots,
      skipped: this.skipped,
      names: this.names,
      parent: this.parent,
      dir: this.dir.join(''),
    });
    return zlib.gzipSync(Buffer.from(json, 'utf8'), { level: 6 });
  }

  static deserialize(buf) {
    const data = JSON.parse(zlib.gunzipSync(buf, { maxOutputLength: 2 * 1024 * 1024 * 1024 }).toString('utf8'));
    if (data.v !== FORMAT_VERSION) throw new Error('index-version');
    const idx = new NameIndex();
    if (!Array.isArray(data.names) || !Array.isArray(data.parent) || data.names.length !== data.parent.length) {
      throw new Error('index-corrupt');
    }
    // The file sits in the profile and is read back as is: check what build() guarantees.
    // Every folder comes before its content (parent[i] < i, so no cycle), roots are absolute
    // paths, and every other name is one plain name (no separator, no "..").
    for (let i = 0; i < data.names.length; i += 1) {
      const name = data.names[i];
      const parent = data.parent[i];
      if (typeof name !== 'string' || !name || !Number.isInteger(parent)) throw new Error('index-corrupt');
      if (parent === -1) {
        if (!path.isAbsolute(name)) throw new Error('index-corrupt');
      } else if (parent < 0 || parent >= i || name === '.' || name === '..' || NAME_SEPARATOR.test(name)) {
        throw new Error('index-corrupt');
      }
    }
    idx.names = data.names;
    idx.parent = data.parent;
    idx.dir = Array.from(String(data.dir), (c) => (c === '1' ? 1 : 0));
    if (idx.dir.length !== idx.names.length) throw new Error('index-corrupt');
    for (let i = 0; i < idx.parent.length; i += 1) if (idx.parent[i] >= 0 && idx.dir[idx.parent[i]] !== 1) throw new Error('index-corrupt');
    idx.folded = idx.names.map(fold);
    idx.roots = data.roots || [];
    idx.builtAt = data.builtAt || 0;
    idx.skipped = data.skipped || 0;
    return idx;
  }
}

/**
 * Whole-name wildcard match ("*" any run, "?" one character), by code point. Greedy with one
 * remembered "*": at most length(name) × length(pattern) steps, whatever the number of "*"
 * (a regular expression backtracks exponentially on "*a*a*a*a*b").
 */
function wildcardMatch(pattern, name) {
  const p = Array.from(pattern);
  const s = Array.from(name);
  let i = 0;
  let j = 0;
  let star = -1;
  let mark = 0;
  while (i < s.length) {
    if (j < p.length && (p[j] === '?' || (p[j] !== '*' && p[j] === s[i]))) {
      i += 1;
      j += 1;
    } else if (j < p.length && p[j] === '*') {
      star = j;
      mark = i;
      j += 1;
    } else if (star >= 0) {
      j = star + 1;
      mark += 1;
      i = mark;
    } else {
      return false;
    }
  }
  while (j < p.length && p[j] === '*') j += 1;
  return j === p.length;
}

/** A wildcard pattern as an object with test(name), like the RegExp it replaces. */
function wildcardToRegExp(pattern) {
  return { source: pattern, test: (name) => wildcardMatch(pattern, String(name)) };
}

function parseQuery(query) {
  const q = { terms: [], wildcards: [], ext: null, only: null };
  const re = /"([^"]*)"|(\S+)/g;
  let m;
  while ((m = re.exec(String(query || '')))) {
    const raw = m[1] !== undefined ? m[1] : m[2];
    if (!raw) continue;
    const lower = raw.toLowerCase();
    if (m[1] === undefined && lower.startsWith('ext:')) {
      q.ext = new Set(
        lower
          .slice(4)
          .split(/[;,]/)
          .map((e) => e.replace(/^\./, '').trim())
          .filter(Boolean)
      );
      continue;
    }
    if (m[1] === undefined && (lower === 'folder:' || lower === 'dossier:')) {
      q.only = 'folder';
      continue;
    }
    if (m[1] === undefined && (lower === 'file:' || lower === 'fichier:')) {
      q.only = 'file';
      continue;
    }
    const text = fold(raw);
    if (m[1] === undefined && /[*?]/.test(text)) {
      q.wildcards.push(wildcardToRegExp(text));
      continue;
    }
    q.terms.push({ text, path: /[\\/]/.test(text) });
  }
  return q;
}

module.exports = { NameIndex, parseQuery, fold, topRoots, wildcardMatch, SKIP_DIRS };
