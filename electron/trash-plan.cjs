'use strict';

// What may go to the Recycle Bin: the page never sends paths, only identifiers of what
// the last scan on this side found. No Electron here, so tests can load it.

let nextDupId = 0;

/**
 * Gives every file of a duplicates scan an identifier. Identifiers are never reused, so one
 * from an older scan is unknown. Returns { groups (with ids), byId: Map(id -> { path, group }) }.
 */
function indexDuplicates(groups) {
  const byId = new Map();
  const out = groups.map((group, g) => ({
    ...group,
    files: group.files.map((file) => {
      nextDupId += 1;
      byId.set(nextDupId, { path: file.path, group: g });
      return { ...file, id: nextDupId };
    }),
  }));
  return { groups: out, byId };
}

/**
 * Turns [{ keep: id, remove: [ids] }] into paths. Returns null when anything is off: an unknown
 * identifier, files of another group than the one kept, the kept file among those to remove, or
 * the same group twice (two entries could each remove what the other keeps).
 */
function duplicateSelection(byId, plan) {
  if (!byId || !Array.isArray(plan)) return null;
  const seen = new Set();
  const out = [];
  for (const entry of plan) {
    const keep = entry && byId.get(entry.keep);
    const ids = entry && Array.isArray(entry.remove) ? [...new Set(entry.remove)] : [];
    if (!keep || !ids.length || ids.includes(entry.keep) || seen.has(keep.group)) return null;
    seen.add(keep.group);
    const remove = [];
    for (const id of ids) {
      const file = byId.get(id);
      if (!file || file.group !== keep.group) return null;
      remove.push(file.path);
    }
    out.push({ keep: keep.path, remove });
  }
  return out;
}

/**
 * Disk map: node identifiers of the scan `scanId` to file paths. Folders, unknown nodes and
 * identifiers of another scan are refused (null). Returns [{ id, path }].
 */
function usageSelection(tree, currentScanId, scanId, ids) {
  if (!tree || scanId !== currentScanId || !Array.isArray(ids)) return null;
  const out = [];
  for (const id of new Set(ids)) {
    const node = Number.isInteger(id) ? tree.nodes[id] : null;
    if (!node || node.dir) return null;
    out.push({ id, path: tree.pathOf(id) });
  }
  return out;
}

module.exports = { indexDuplicates, duplicateSelection, usageSelection };
