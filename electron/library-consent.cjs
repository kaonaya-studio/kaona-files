'use strict';

// Drives of the Library. A drive is listed in the sidebar but is not a root until the
// user has said yes in a native dialog, once per drive; the answer is kept in the app's data.
// The home folder, the known folders and the folders added through the system dialog need no
// question. Without this, the roots covered C: to Z: and the page could read any document of
// the computer. No Electron here: the dialog is passed in.

const fs = require('fs');
const path = require('path');
const libraryFs = require('./library-fs.cjs');

const fold = (s) => (process.platform === 'linux' ? s : s.toLowerCase());

function createDriveConsent({ file, listDrives, baseRoots, ask, seed = () => [] }) {
  const pending = new Map();
  let approved = null;

  const load = () => {
    if (approved) return approved;
    try {
      const data = JSON.parse(fs.readFileSync(file(), 'utf8'));
      approved = new Set((Array.isArray(data.drives) ? data.drives : []).filter((d) => typeof d === 'string').map(fold));
    } catch (err) {
      // First start with this file: the drives the user had already put in the search index stay.
      approved = new Set(err && err.code === 'ENOENT' ? seed().map(fold) : []);
    }
    return approved;
  };

  const approve = (drivePath) => {
    load().add(fold(drivePath));
    fs.mkdirSync(path.dirname(file()), { recursive: true });
    fs.writeFileSync(file(), JSON.stringify({ drives: [...approved] }, null, 2), 'utf8');
  };

  const isApproved = (drivePath) => load().has(fold(drivePath));

  /** Roots of the Library: the folders that need no question, and the approved drives. */
  async function roots() {
    const drives = await listDrives();
    return [...baseRoots(), ...drives.filter((d) => isApproved(d.path)).map((d) => d.path)];
  }

  /** The deepest drive holding `p` ("/Volumes/Photos" rather than "/"). */
  async function driveOf(p) {
    const drives = await listDrives();
    return drives
      .filter((d) => libraryFs.sameOrInside(p, d.path))
      .sort((a, b) => b.path.length - a.path.length)[0] || null;
  }

  /** One dialog per drive at a time, however many requests are waiting for it. */
  function request(drive) {
    if (isApproved(drive.path)) return Promise.resolve(true);
    const key = fold(drive.path);
    if (!pending.has(key)) {
      pending.set(
        key,
        Promise.resolve(ask(drive))
          .then((yes) => {
            if (yes === true) approve(drive.path);
            return yes === true;
          })
          .finally(() => pending.delete(key)),
      );
    }
    return pending.get(key);
  }

  /**
   * Real path of `requested` for something the user is doing (opening a folder or a document):
   * asks for the drive when that is all that is missing. Returns null when refused.
   */
  async function resolve(requested) {
    const current = await roots();
    const direct = await libraryFs.resolveInsideRoots(requested, current);
    if (direct) return direct;
    if (libraryFs.hasUnsafeSyntax(requested)) return null; // no question for UNC or device paths
    let target = path.resolve(requested);
    // Inside a root by its name but not by its real path: a junction to another drive.
    if (current.some((r) => libraryFs.sameOrInside(target, path.resolve(r)))) {
      try {
        target = await fs.promises.realpath(target);
      } catch {
        return null;
      }
    }
    const drive = await driveOf(target);
    if (!drive || isApproved(drive.path) || !(await request(drive))) return null;
    return libraryFs.resolveInsideRoots(requested, await roots());
  }

  return { roots, resolve, request, isApproved, driveOf };
}

module.exports = { createDriveConsent };
