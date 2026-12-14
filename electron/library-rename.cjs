'use strict';

// Batch renaming for the Library.
// Pure planning plus a small executor, kept apart from main.cjs so it can be tested
// without Electron. No dependencies: the packaged app ships without node_modules.
//
// Rules this module enforces, whatever the page asks:
// - a new name is a bare file name, refused (never silently "fixed") when invalid;
// - a file keeps its extension (only its case may change);
// - nothing is ever overwritten: conflicts refuse the whole batch, and the target is
//   checked again right before each rename (fs.rename replaces files, even on Windows);
// - chains (a→b, b→c) are ordered, cycles (a↔b) and case-only changes go through a temp name;
// - a failure stops the batch and undoes the steps already done.

const fs = require('fs');
const path = require('path');
const crypto = require('crypto');

const BAD_CHARS = /[<>:"/\\|?*\u0000-\u001F]/;
// Windows device names, with or without an extension (shared with zip.cjs for extraction).
const RESERVED = /^(con|prn|aux|nul|conin\$|conout\$|com[0-9¹²³]|lpt[0-9¹²³])(\..*)?$/i;
const MAX_NAME = 255;

/** Returns an error code for an invalid file or folder name, or null. */
function validateName(name) {
  if (typeof name !== 'string' || name.length === 0) return 'empty';
  if (name === '.' || name === '..') return 'empty';
  if (BAD_CHARS.test(name)) return 'bad-char';
  if (/[. ]$/.test(name) || /^ /.test(name)) return 'trailing';
  if (RESERVED.test(name)) return 'reserved';
  if (name.length > MAX_NAME) return 'too-long';
  return null;
}

function nameKey(name, caseInsensitive) {
  const n = String(name).normalize('NFC');
  return caseInsensitive ? n.toLowerCase() : n;
}

function dirKey(dir, caseInsensitive) {
  return nameKey(path.resolve(dir), caseInsensitive);
}

function sameExtension(oldName, newName) {
  return path.extname(oldName).toLowerCase() === path.extname(newName).toLowerCase();
}

function tempName(existing) {
  for (;;) {
    const candidate = `.kaona-rename-${process.pid}-${crypto.randomBytes(4).toString('hex')}`;
    if (!existing.has(candidate.toLowerCase())) return candidate;
  }
}

/**
 * Plans a batch.
 * @param ops [{ from, to, isDirectory }] absolute paths, `to` in the same folder as `from`.
 * @param listings Map(dir -> names currently in that folder).
 * @returns { conflicts: [{ index, error }], steps: [{ from, to }] } — steps is empty when
 *   there is any conflict (all or nothing).
 */
function planRename(ops, listings, { caseInsensitive = process.platform === 'win32' || process.platform === 'darwin' } = {}) {
  const conflicts = [];
  const sourceKeys = new Map(); // "dir|name" -> op index
  const targetKeys = new Map();

  ops.forEach((op, index) => {
    const fromDir = path.dirname(op.from);
    const toDir = path.dirname(op.to);
    if (path.resolve(fromDir) !== path.resolve(toDir)) {
      conflicts.push({ index, error: 'other-folder' });
      return;
    }
    const newName = path.basename(op.to);
    const invalid = validateName(newName);
    if (invalid) {
      conflicts.push({ index, error: invalid });
      return;
    }
    if (!op.isDirectory && !sameExtension(path.basename(op.from), newName)) {
      conflicts.push({ index, error: 'extension' });
      return;
    }
    const dk = dirKey(fromDir, caseInsensitive);
    const sk = `${dk}|${nameKey(path.basename(op.from), caseInsensitive)}`;
    const tk = `${dk}|${nameKey(newName, caseInsensitive)}`;
    if (sourceKeys.has(sk)) {
      conflicts.push({ index, error: 'duplicate-source' });
      return;
    }
    sourceKeys.set(sk, index);
    if (targetKeys.has(tk)) {
      conflicts.push({ index, error: 'duplicate-target' });
      conflicts.push({ index: targetKeys.get(tk), error: 'duplicate-target' });
      return;
    }
    targetKeys.set(tk, index);
  });

  // A folder renamed in the same batch as something inside it would break the inner path.
  const dirs = ops.filter((op) => op.isDirectory).map((op) => op.from);
  ops.forEach((op, index) => {
    if (dirs.some((d) => d !== op.from && isInside(op.from, d, caseInsensitive))) {
      conflicts.push({ index, error: 'nested' });
    }
  });

  // Targets taken by a file that is not moving away in this batch.
  const existingByDir = new Map();
  for (const [dir, names] of listings) {
    existingByDir.set(dirKey(dir, caseInsensitive), new Set(names.map((n) => nameKey(n, caseInsensitive))));
  }
  for (const [tk, index] of targetKeys) {
    const [dk, nk] = splitKey(tk);
    const existing = existingByDir.get(dk);
    if (!existing) {
      conflicts.push({ index, error: 'no-listing' });
      continue;
    }
    if (existing.has(nk) && !sourceKeys.has(tk)) conflicts.push({ index, error: 'exists' });
  }

  if (conflicts.length > 0) return { conflicts: dedupe(conflicts), steps: [] };

  // Order: an op is ready once nothing still sits at its target.
  const occupied = new Set(sourceKeys.keys());
  const pending = ops.map((op, index) => ({
    index,
    current: op.from,
    currentKey: `${dirKey(path.dirname(op.from), caseInsensitive)}|${nameKey(path.basename(op.from), caseInsensitive)}`,
    to: op.to,
    targetKey: `${dirKey(path.dirname(op.to), caseInsensitive)}|${nameKey(path.basename(op.to), caseInsensitive)}`,
  }));
  const steps = [];
  while (pending.length > 0) {
    let progressed = false;
    for (let i = 0; i < pending.length; ) {
      const p = pending[i];
      if (!occupied.has(p.targetKey)) {
        steps.push({ from: p.current, to: p.to });
        occupied.delete(p.currentKey);
        pending.splice(i, 1);
        progressed = true;
      } else {
        i += 1;
      }
    }
    if (!progressed) {
      // Cycle (a↔b) or case-only change: park one item under a temp name.
      const p = pending[0];
      const dir = path.dirname(p.current);
      const existing = existingByDir.get(dirKey(dir, caseInsensitive)) || new Set();
      const tmp = path.join(dir, tempName(existing));
      existing.add(nameKey(path.basename(tmp), caseInsensitive));
      steps.push({ from: p.current, to: tmp, temp: true });
      occupied.delete(p.currentKey);
      p.current = tmp;
      p.currentKey = `${dirKey(dir, caseInsensitive)}|${nameKey(path.basename(tmp), caseInsensitive)}`;
    }
  }
  return { conflicts: [], steps };
}

function splitKey(key) {
  const i = key.lastIndexOf('|');
  return [key.slice(0, i), key.slice(i + 1)];
}

function isInside(child, parent, caseInsensitive) {
  const rel = path.relative(nameKey(parent, caseInsensitive), nameKey(child, caseInsensitive));
  return rel !== '' && !rel.startsWith('..') && !path.isAbsolute(rel);
}

function dedupe(conflicts) {
  const seen = new Set();
  return conflicts.filter((c) => {
    const k = `${c.index}:${c.error}`;
    if (seen.has(k)) return false;
    seen.add(k);
    return true;
  });
}

async function exists(p) {
  try {
    await fs.promises.lstat(p);
    return true;
  } catch (err) {
    if (err && err.code === 'ENOENT') return false;
    throw err;
  }
}

/**
 * Runs planned steps. Stops at the first failure and undoes what was done.
 * @returns { ok, done, error?, failedStep?, rollbackFailed?: [{ from, to }] }
 */
async function executeSteps(steps, { onStep } = {}) {
  const done = [];
  for (let i = 0; i < steps.length; i += 1) {
    const step = steps[i];
    try {
      if (await exists(step.to)) {
        const err = new Error('target exists');
        err.code = 'EEXIST';
        throw err;
      }
      await fs.promises.rename(step.from, step.to);
      done.push(step);
      if (onStep) onStep(i + 1, steps.length);
    } catch (err) {
      const rollbackFailed = [];
      for (const d of done.reverse()) {
        try {
          if (await exists(d.from)) throw new Error('occupied');
          await fs.promises.rename(d.to, d.from);
        } catch {
          rollbackFailed.push({ from: d.to, to: d.from });
        }
      }
      return { ok: false, done: 0, error: (err && err.code) || 'rename-failed', failedStep: step, rollbackFailed };
    }
  }
  return { ok: true, done: steps.filter((s) => !s.temp).length };
}

module.exports = { validateName, planRename, executeSteps, sameExtension, isInside, RESERVED };
