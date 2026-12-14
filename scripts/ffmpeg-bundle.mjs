// The ffmpeg shipped with the Windows builds (installer and Store package), and the files that
// must travel with it: LGPL v3 and GPL v3 texts, third-party notices, source notice.
// `node scripts/fetch-ffmpeg.mjs` fills vendor/ffmpeg/.
import fs from 'node:fs';
import path from 'node:path';

export const FFMPEG_LICENSE_FILES = ['LICENSE.txt', 'SOURCE.txt', 'COPYING.LGPLv3', 'COPYING.GPLv3', 'THIRD-PARTY-NOTICES.txt'];

/** Throws unless `dir` holds ffmpeg.exe with every licence file, none of them empty. */
export function checkFfmpegBundle(dir, label = 'vendor/ffmpeg') {
  const present = (name) => {
    try {
      return fs.statSync(path.join(dir, name)).size > 0;
    } catch {
      return false;
    }
  };
  const missing = ['ffmpeg.exe', ...FFMPEG_LICENSE_FILES].filter((name) => !present(name));
  if (missing.length) throw new Error(`${label} sans ${missing.join(' ni ')} : lance node scripts/fetch-ffmpeg.mjs.`);
}

/**
 * Whether the build ships ffmpeg. A build without it must be asked for (--without-ffmpeg):
 * otherwise a missing ffmpeg stops the build instead of giving an installer with no converter
 * and no licence files.
 */
export function ffmpegToShip(dir, argv = process.argv) {
  if (argv.includes('--without-ffmpeg')) return false;
  checkFfmpegBundle(dir);
  return true;
}
