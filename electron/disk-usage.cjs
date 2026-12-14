"use strict";

// Disk usage of a folder, without dependencies.
// The folder tree stays in this process; the page asks for one level at a time.
// Files under 1 MB are counted in their folder but not kept one by one ("small files").
// Links are not followed. The largest files of the whole scan are kept apart.

const fs = require("fs");
const path = require("path");

const KEEP_FILE_BYTES = 1024 * 1024;
const TOP_FILES = 300;

class UsageTree {
  constructor() {
    this.nodes = []; // { id, name, parent, dir, size, files, dirs, children: [], small: { size, files }, mtimeMs }
    this.top = []; // largest files: { id, size }
    this.errors = 0;
  }

  add(node) {
    node.id = this.nodes.length;
    this.nodes.push(node);
    if (node.parent >= 0) this.nodes[node.parent].children.push(node.id);
    return node.id;
  }

  pathOf(id) {
    const parts = [];
    for (
      let n = this.nodes[id];
      n;
      n = n.parent >= 0 ? this.nodes[n.parent] : null
    )
      parts.push(n.name);
    return path.join(...parts.reverse());
  }

  noteFile(id, size) {
    const top = this.top;
    if (top.length < TOP_FILES) {
      top.push({ id, size });
      if (top.length === TOP_FILES) top.sort((a, b) => b.size - a.size);
    } else if (size > top[top.length - 1].size) {
      top[top.length - 1] = { id, size };
      top.sort((a, b) => b.size - a.size);
    }
  }

  /** One level: the node and its children (folders, kept files, and the small-files bucket). */
  level(id) {
    const n = this.nodes[id];
    if (!n) return null;
    const kids = n.children.map((c) => this.describe(c));
    if (n.small.files)
      kids.push({
        id: -1,
        name: "",
        small: true,
        dir: false,
        size: n.small.size,
        files: n.small.files,
        dirs: 0,
      });
    kids.sort((a, b) => b.size - a.size);
    const crumbs = [];
    for (let x = n; x; x = x.parent >= 0 ? this.nodes[x.parent] : null)
      crumbs.unshift({ id: x.id, name: x.name });
    return {
      node: this.describe(id),
      path: this.pathOf(id),
      crumbs,
      children: kids,
    };
  }

  describe(id) {
    const n = this.nodes[id];
    return {
      id,
      name: n.name,
      dir: n.dir,
      size: n.size,
      files: n.files,
      dirs: n.dirs,
      mtimeMs: n.mtimeMs,
    };
  }

  largest(limit = 100) {
    return [...this.top]
      .sort((a, b) => b.size - a.size)
      .slice(0, limit)
      .map(({ id, size }) => ({
        id,
        size,
        path: this.pathOf(id),
        mtimeMs: this.nodes[id].mtimeMs,
      }));
  }
}

/**
 * Scans `root`. opts: { shouldStop, onProgress({ files, bytes }) }. Returns a UsageTree, or
 * null when stopped. Sizes are logical sizes (what Explorer shows as "Size").
 */
async function scanUsage(root, opts = {}) {
  const tree = new UsageTree();
  const rootId = tree.add({
    name: path.resolve(root),
    parent: -1,
    dir: true,
    size: 0,
    files: 0,
    dirs: 0,
    children: [],
    small: { size: 0, files: 0 },
    mtimeMs: 0,
  });
  const stack = [rootId];
  let files = 0;
  let bytes = 0;
  let lastReport = 0;
  let reading = 0;
  const stop = () => Boolean(opts.shouldStop && opts.shouldStop());
  // Several folders at once, and the files of a folder stat-ed in batches: the disk (or the
  // network drive) answers many requests in parallel, which is what makes the scan fast.
  const worker = async () => {
    for (;;) {
      if (stop()) return;
      if (!stack.length) {
        if (reading === 0) return;
        await new Promise((r) => setTimeout(r, 3));
        continue;
      }
      const dirId = stack.pop();
      reading += 1;
      try {
        await scanDir(dirId);
      } finally {
        reading -= 1;
      }
    }
  };
  const scanDir = async (dirId) => {
    let entries;
    try {
      entries = await fs.promises.readdir(tree.pathOf(dirId), {
        withFileTypes: true,
      });
    } catch {
      tree.errors += 1;
      return;
    }
    const dirPath = tree.pathOf(dirId);
    const fileEntries = [];
    for (const e of entries) {
      if (e.isSymbolicLink()) continue;
      if (e.isDirectory()) {
        const id = tree.add({
          name: e.name,
          parent: dirId,
          dir: true,
          size: 0,
          files: 0,
          dirs: 0,
          children: [],
          small: { size: 0, files: 0 },
          mtimeMs: 0,
        });
        stack.push(id);
      } else if (e.isFile()) fileEntries.push(e);
    }
    for (let i = 0; i < fileEntries.length; i += 64) {
      const batch = fileEntries.slice(i, i + 64);
      const stats = await Promise.all(
        batch.map((e) =>
          fs.promises.stat(path.join(dirPath, e.name)).catch(() => null),
        ),
      );
      batch.forEach((e, k) => addFile(dirId, e, stats[k]));
    }
    for (let p = tree.nodes[dirId].parent; p >= 0; p = tree.nodes[p].parent)
      tree.nodes[p].dirs += 1;
    if (opts.onProgress && files - lastReport >= 2000) {
      lastReport = files;
      opts.onProgress({ files, bytes });
    }
  };
  const addFile = (dirId, e, st) => {
    if (!st) {
      tree.errors += 1;
      return;
    }
    files += 1;
    bytes += st.size;
    const dir = tree.nodes[dirId];
    if (st.size >= KEEP_FILE_BYTES) {
      const id = tree.add({
        name: e.name,
        parent: dirId,
        dir: false,
        size: st.size,
        files: 1,
        dirs: 0,
        children: [],
        small: { size: 0, files: 0 },
        mtimeMs: st.mtimeMs,
      });
      tree.noteFile(id, st.size);
    } else {
      dir.small.size += st.size;
      dir.small.files += 1;
    }
    // Add the size and count to every folder up to the root.
    for (let p = dirId; p >= 0; p = tree.nodes[p].parent) {
      tree.nodes[p].size += st.size;
      tree.nodes[p].files += 1;
    }
  };
  await Promise.all(Array.from({ length: opts.concurrency || 8 }, worker));
  if (stop()) return null;
  return tree;
}

module.exports = { scanUsage, UsageTree, KEEP_FILE_BYTES };
