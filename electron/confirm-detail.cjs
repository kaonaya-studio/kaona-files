'use strict';

// What a native confirmation says about the files it covers. The dialog is the gate
// against a compromised page, so it names every folder concerned, how many files in each and a
// few of their names, from the paths resolved on this side (never the strings sent by the page).
// No dependencies.

const path = require('path');

/** Groups resolved paths by folder, biggest first. */
function byFolder(paths) {
  const folders = new Map();
  for (const p of paths) {
    const dir = path.dirname(p);
    if (!folders.has(dir)) folders.set(dir, { dir, files: [] });
    folders.get(dir).files.push(path.basename(p));
  }
  return [...folders.values()].sort((a, b) => b.files.length - a.files.length || a.dir.localeCompare(b.dir));
}

/** "C:\Photos — 12 (a.jpg, b.jpg, c.jpg, …)", one line per folder, with a line for what is left out. */
function folderSummary(paths, { maxFolders = 12, names = 3 } = {}) {
  const folders = byFolder(paths);
  const lines = folders.slice(0, maxFolders).map(({ dir, files }) => {
    if (!names) return `${dir} — ${files.length}`;
    const more = files.length > names ? ', …' : '';
    return `${dir} — ${files.length} (${files.slice(0, names).join(', ')}${more})`;
  });
  const rest = folders.slice(maxFolders);
  if (rest.length) {
    const count = rest.reduce((n, f) => n + f.files.length, 0);
    // No words, so it reads the same in every language: "+3 folders (+40 files)".
    lines.push(`… +${rest.length} ▸ (+${count})`);
  }
  return lines.join('\n');
}

/**
 * Resolves what the page asked for before the dialog. `resolve(requested)` returns the real
 * path or null. Returns { allowed: [{ item, resolved }], refused: [item] }.
 */
async function resolveAll(items, resolve, pathOf = (item) => item) {
  const allowed = [];
  const refused = [];
  for (const item of items) {
    let resolved = null;
    try {
      resolved = await resolve(pathOf(item));
    } catch {
      resolved = null;
    }
    if (resolved) allowed.push({ item, resolved });
    else refused.push(item);
  }
  return { allowed, refused };
}

module.exports = { byFolder, folderSummary, resolveAll };
