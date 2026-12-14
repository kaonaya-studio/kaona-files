'use strict';

// Folders of the system and of installed applications. The duplicates finder does not look
// into them, and neither it nor the disk map moves a file from them to the Recycle Bin: the same
// DLL sits in every Electron application under AppData, and a "duplicate" removed there breaks
// the application. "Free up space" (cleanup.cjs) has its own fixed places and is not concerned.
// No dependencies; the platform and the path flavour come from `env`, so this runs anywhere.

const path = require('path');

const WIN_TOP = new Set(['windows', 'program files', 'program files (x86)', 'programdata', '$recycle.bin', 'system volume information', 'recovery', '$windows.~bt', '$windows.~ws']);
const WIN_ROOT_FILES = new Set(['pagefile.sys', 'hiberfil.sys', 'swapfile.sys']);
const MAC_TOP = ['/System', '/Library', '/Applications', '/usr', '/bin', '/sbin', '/private', '/opt', '/cores'];
const LINUX_TOP = ['/usr', '/bin', '/sbin', '/lib', '/lib32', '/lib64', '/etc', '/boot', '/var', '/opt', '/snap', '/proc', '/sys', '/dev', '/run'];

const flavour = (env) => (env.platform === 'win32' ? path.win32 : path.posix);
const fold = (env, s) => (env.platform === 'linux' ? s : s.toLowerCase());

/**
 * The protected folders known by name on this computer.
 * env: { platform, home, systemRoot, programFiles: [..], programData, appData, localAppData, appDirs: [..] }
 * (appDirs: where the application is installed and where it keeps its data).
 */
function protectedRoots(env) {
  const P = flavour(env);
  const roots = [...(env.appDirs || [])];
  if (env.platform === 'win32') {
    roots.push(env.systemRoot, ...(env.programFiles || []), env.programData, env.appData, env.localAppData);
    if (env.home) roots.push(P.join(env.home, 'AppData'));
  } else if (env.platform === 'darwin') {
    roots.push(...MAC_TOP);
    if (env.home) roots.push(P.join(env.home, 'Library'));
  } else {
    roots.push(...LINUX_TOP);
    if (env.home) roots.push(P.join(env.home, '.config'), P.join(env.home, '.local'), P.join(env.home, '.cache'));
  }
  return [...new Set(roots.filter((r) => typeof r === 'string' && r && P.isAbsolute(r)).map((r) => P.resolve(r)))];
}

/** True when `p` is a protected folder, or sits inside one. */
function isProtectedPath(p, env) {
  if (typeof p !== 'string' || !p) return true;
  const P = flavour(env);
  if (!P.isAbsolute(p)) return true;
  const target = P.resolve(p);
  const t = fold(env, target);
  for (const root of protectedRoots(env)) {
    const r = fold(env, root);
    if (t === r || t.startsWith(r.endsWith(P.sep) ? r : r + P.sep)) return true;
  }
  if (env.platform === 'win32') {
    // By shape too, on every drive: another Windows on D:, the profile of another user.
    const { root } = P.parse(target);
    if (/^[a-z]:\\$/i.test(root)) {
      const parts = target.slice(root.length).split(P.sep).filter(Boolean).map((s) => s.toLowerCase());
      if (parts.length && WIN_TOP.has(parts[0])) return true;
      if (parts.length === 1 && WIN_ROOT_FILES.has(parts[0])) return true;
      if (parts.length >= 3 && parts[0] === 'users' && parts[2] === 'appdata') return true;
    }
  }
  return false;
}

module.exports = { protectedRoots, isProtectedPath };
