'use strict';

// "Free up space", through the Recycle Bin only: nothing is deleted for good.
// The places are fixed here (temp folder, crash dumps, error reports, browser and developer
// caches); the page only picks category ids. A browser that is open is left alone (its cache is
// in use). In the temp folder, an item is taken only when nothing inside it changed for a day.
// Links and junctions are never followed nor moved.

const fs = require('fs');
const path = require('path');

const DAY_MS = 24 * 3600 * 1000;
const MAX_FILES_PER_ENTRY = 200000;

/** True when another program holds this lock file (Chromium "lockfile", Firefox "parent.lock"). */
function isLocked(file) {
  let fd;
  try {
    fd = fs.openSync(file, 'r+');
    return false;
  } catch (err) {
    return err.code === 'EBUSY' || err.code === 'EPERM' || err.code === 'EACCES';
  } finally {
    if (fd !== undefined) fs.closeSync(fd);
  }
}

function isDir(p) {
  try {
    const st = fs.lstatSync(p);
    return st.isDirectory() && !st.isSymbolicLink();
  } catch {
    return false;
  }
}

function subdirs(dir) {
  try {
    return fs
      .readdirSync(dir, { withFileTypes: true })
      .filter((d) => d.isDirectory() && !d.isSymbolicLink())
      .map((d) => path.join(dir, d.name));
  } catch {
    return [];
  }
}

function chromiumTargets(userData) {
  if (!isDir(userData)) return null;
  const targets = [];
  for (const profile of subdirs(userData)) {
    for (const name of ['Cache', 'Code Cache', 'GPUCache']) {
      const p = path.join(profile, name);
      if (isDir(p)) targets.push({ root: profile, path: p });
    }
  }
  const lock = path.join(userData, 'lockfile');
  return { targets, busy: () => fs.existsSync(lock) && isLocked(lock) };
}

const sameOrInside = (child, parent) => {
  const rel = path.relative(path.resolve(parent).toLowerCase(), path.resolve(child).toLowerCase());
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel));
};

/**
 * True when `dir` can be emptied as a temp folder. TEMP is only an environment variable: it may
 * point at a work drive, at the root of a RAM disk, or (when it is not set) Windows answers
 * with the profile folder. So a temp folder must be named "Temp" or "tmp" (or be the numbered
 * session folder inside one), must not be the root of a drive, and must not hold any folder of
 * `keepOut` (the profile, the user's known folders, the app's own data).
 */
function isSafeTempDir(dir, keepOut = []) {
  if (typeof dir !== 'string' || !path.isAbsolute(dir)) return false;
  const resolved = path.resolve(dir);
  if (path.parse(resolved).root === resolved) return false;
  const isTempName = (p) => /^(temp|tmp)$/i.test(path.basename(p));
  if (!isTempName(resolved) && !(/^\d+$/.test(path.basename(resolved)) && isTempName(path.dirname(resolved)))) return false;
  return !keepOut.some((k) => typeof k === 'string' && k && sameOrInside(k, resolved));
}

/**
 * The categories of this computer. env: { platform, tempDir, localAppData, appData, keepOut }.
 * Each category: { id, group, defaultOn, roots: [{ dir, mode: 'children' | 'self', minAgeMs }], busy() }.
 * 'children': each item directly inside dir; 'self': the folder itself (a cache folder).
 */
function categories(env) {
  if (env.platform !== 'win32' || !env.localAppData) return [];
  const L = env.localAppData;
  const cats = [];
  const childrenOf = (dirs, minAgeMs = 0) => dirs.filter(isDir).map((dir) => ({ dir, mode: 'children', minAgeMs }));

  const temps = [];
  for (const d of [env.tempDir, path.join(L, 'Temp')]) {
    // A TEMP that does not look like a temp folder is not offered at all (see isSafeTempDir).
    if (!isSafeTempDir(d, env.keepOut)) continue;
    if (!temps.some((t) => t.toLowerCase() === path.resolve(d).toLowerCase())) temps.push(path.resolve(d));
  }
  cats.push({ id: 'temp', group: 'system', defaultOn: true, roots: childrenOf(temps, DAY_MS) });
  cats.push({ id: 'crashDumps', group: 'system', defaultOn: true, roots: childrenOf([path.join(L, 'CrashDumps')]) });
  cats.push({
    id: 'errorReports',
    group: 'system',
    defaultOn: true,
    roots: childrenOf([path.join(L, 'Microsoft', 'Windows', 'WER', 'ReportArchive'), path.join(L, 'Microsoft', 'Windows', 'WER', 'ReportQueue')]),
  });

  const browsers = [
    ['chrome', path.join(L, 'Google', 'Chrome', 'User Data')],
    ['edge', path.join(L, 'Microsoft', 'Edge', 'User Data')],
    ['brave', path.join(L, 'BraveSoftware', 'Brave-Browser', 'User Data')],
    ['vivaldi', path.join(L, 'Vivaldi', 'User Data')],
  ];
  for (const [id, userData] of browsers) {
    const c = chromiumTargets(userData);
    if (!c || !c.targets.length) continue;
    cats.push({ id, group: 'browsers', defaultOn: true, roots: c.targets.map((t) => ({ dir: t.path, mode: 'self', minAgeMs: 0 })), busy: c.busy });
  }

  const ffLocal = path.join(L, 'Mozilla', 'Firefox', 'Profiles');
  const ffRoaming = env.appData ? path.join(env.appData, 'Mozilla', 'Firefox', 'Profiles') : null;
  const ffCaches = subdirs(ffLocal)
    .map((p) => path.join(p, 'cache2'))
    .filter(isDir);
  if (ffCaches.length) {
    cats.push({
      id: 'firefox',
      group: 'browsers',
      defaultOn: true,
      roots: ffCaches.map((dir) => ({ dir, mode: 'self', minAgeMs: 0 })),
      busy: () =>
        ffCaches.some((c) => {
          const lock = ffRoaming && path.join(ffRoaming, path.basename(path.dirname(c)), 'parent.lock');
          return lock && fs.existsSync(lock) && isLocked(lock);
        }),
    });
  }

  const dev = [
    ['npm', path.join(L, 'npm-cache', '_cacache')],
    ['pip', path.join(L, 'pip', 'cache')],
    ['yarn', path.join(L, 'Yarn', 'Cache')],
  ];
  for (const [id, dir] of dev) if (isDir(dir)) cats.push({ id, group: 'developer', defaultOn: false, roots: [{ dir, mode: 'self', minAgeMs: 0 }] });

  return cats.filter((c) => c.roots.length);
}

/** Size, file count and newest change inside one item (links are not followed). */
async function measure(p) {
  let size = 0;
  let files = 0;
  let newest = 0;
  let st;
  try {
    st = await fs.promises.lstat(p);
  } catch {
    return null;
  }
  if (st.isSymbolicLink()) return null;
  newest = st.mtimeMs;
  if (!st.isDirectory()) return { size: st.size, files: 1, newest, dir: false };
  // Several folders at a time, and the entries of a folder in batches (as in disk-usage.cjs).
  const queue = [p];
  let active = 0;
  const visit = async (dir) => {
    let entries;
    try {
      entries = await fs.promises.readdir(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (let i = 0; i < entries.length; i += 64) {
      const batch = entries.slice(i, i + 64).filter((e) => !e.isSymbolicLink());
      const stats = await Promise.all(batch.map((e) => fs.promises.lstat(path.join(dir, e.name)).catch(() => null)));
      stats.forEach((cs, k) => {
        if (!cs || cs.isSymbolicLink()) return;
        if (cs.mtimeMs > newest) newest = cs.mtimeMs;
        if (cs.isDirectory()) queue.push(path.join(dir, batch[k].name));
        else {
          size += cs.size;
          files += 1;
        }
      });
    }
  };
  await new Promise((resolve) => {
    const pump = () => {
      while (active < 8 && queue.length && files < MAX_FILES_PER_ENTRY) {
        active += 1;
        visit(queue.pop()).finally(() => {
          active -= 1;
          pump();
        });
      }
      if (!active) resolve();
    };
    pump();
  });
  return { size, files, newest, dir: true };
}

/**
 * Looks at every category. Returns { categories: [{ id, group, defaultOn, busy, size, files, items, tooBig }], plan }.
 * maxItemBytes: items above it are left out (see the Recycle Bin size in main.cjs).
 * plan maps id -> [{ path, root, mode }] and is kept by the caller for runCleanup.
 */
async function scanCleanup(cats, { now = Date.now(), maxItemBytes = Infinity } = {}) {
  const out = [];
  const plan = new Map();
  for (const cat of cats) {
    const items = [];
    let size = 0;
    let files = 0;
    let tooBig = 0;
    for (const root of cat.roots) {
      const candidates =
        root.mode === 'self'
          ? [root.dir]
          : await fs.promises.readdir(root.dir).then(
              (names) => names.map((n) => path.join(root.dir, n)),
              () => [],
            );
      const measured = [];
      for (let i = 0; i < candidates.length; i += 16) {
        const chunk = candidates.slice(i, i + 16);
        const ms = await Promise.all(chunk.map((c) => measure(c)));
        chunk.forEach((c, k) => measured.push([c, ms[k]]));
      }
      for (const [p, m] of measured) {
        if (!m) continue;
        if (root.minAgeMs && now - m.newest < root.minAgeMs) continue;
        if (root.mode === 'self' && m.files === 0) continue;
        // Bigger than the Recycle Bin can hold: Windows could delete it for good, so it stays.
        if (m.size > maxItemBytes) {
          tooBig += 1;
          continue;
        }
        items.push({ path: p, root: root.dir, mode: root.mode, minAgeMs: root.minAgeMs || 0, size: m.size });
        size += m.size;
        files += m.files;
      }
    }
    plan.set(cat.id, items);
    out.push({ id: cat.id, group: cat.group, defaultOn: cat.defaultOn, busy: Boolean(cat.busy && cat.busy()), size, files, items: items.length, tooBig });
  }
  return { categories: out, plan };
}

/**
 * What the chosen categories would move, for the confirmation: [{ dir, count, names }] where
 * `names` are a few items directly inside `dir` (empty for a cache folder taken as a whole).
 */
function summarizePlan(plan, ids, { names = 3 } = {}) {
  const byDir = new Map();
  for (const id of ids) {
    for (const item of plan.get(id) || []) {
      const whole = item.mode === 'self';
      const dir = whole ? item.path : item.root;
      if (!byDir.has(dir)) byDir.set(dir, { dir, count: 0, names: [] });
      const entry = byDir.get(dir);
      entry.count += 1;
      if (!whole && entry.names.length < names) entry.names.push(path.basename(item.path));
    }
  }
  return [...byDir.values()];
}

/** Moves the planned items of the chosen categories to the Recycle Bin through trash(path). */
async function runCleanup(cats, plan, ids, { trash, onProgress, now = Date.now } = {}) {
  const chosen = cats.filter((c) => ids.includes(c.id));
  const total = chosen.reduce((n, c) => n + (plan.get(c.id) || []).length, 0);
  const results = [];
  let done = 0;
  for (const cat of chosen) {
    const res = { id: cat.id, moved: 0, failed: 0, skipped: null };
    if (cat.busy && cat.busy()) {
      res.skipped = 'busy';
      done += (plan.get(cat.id) || []).length;
      results.push(res);
      continue;
    }
    for (const item of plan.get(cat.id) || []) {
      done += 1;
      // The item must still be what the scan saw: inside its fixed root (or the root itself), not a link.
      const inside = item.mode === 'self' ? path.resolve(item.path) === path.resolve(item.root) : path.dirname(path.resolve(item.path)) === path.resolve(item.root);
      let ok = false;
      if (inside) {
        try {
          const st = await fs.promises.lstat(item.path);
          // Temp items are measured again: something that changed since the scan is left alone.
          const fresh = item.minAgeMs ? await measure(item.path) : null;
          const tooRecent = item.minAgeMs && (!fresh || now() - fresh.newest < item.minAgeMs);
          if (!st.isSymbolicLink() && !tooRecent) {
            await trash(path.resolve(item.path));
            ok = true;
          }
        } catch {
          ok = false;
        }
      }
      if (ok) res.moved += 1;
      else res.failed += 1;
      if (onProgress) onProgress({ done, total });
    }
    results.push(res);
  }
  return results;
}

/** Not offered in the Store (MSIX) package. */
function isAvailable(proc) {
  return !proc.windowsStore;
}

module.exports = { isAvailable, categories, scanCleanup, runCleanup, summarizePlan, isSafeTempDir, isLocked, measureItem: measure, DAY_MS };
