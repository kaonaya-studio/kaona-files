// Fetches the ffmpeg shipped with the Windows builds into vendor/ffmpeg/ (not in git).
// `node scripts/fetch-ffmpeg.mjs`
//
// Build: FFmpeg-Builds (formerly BtbN/FFmpeg-Builds, the Windows builds linked from ffmpeg.org),
// LGPL variant with shared libraries: no GPL parts (no libx264), so the app itself stays under
// its own licence. MP4 then goes through h264_mf, the H.264 encoder of Windows.
// The file is pinned (dated build, not "latest") and checked against its SHA-256 before use.
// Kept from the archive: bin/ffmpeg.exe, the DLLs next to it, LICENSE.txt. Added: the licence
// texts and notices committed in licenses/ffmpeg/, and SOURCE.txt (where the exact sources are).
import crypto from 'node:crypto';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const { extractZip } = require('../electron/zip.cjs');

const RELEASE = 'autobuild-2026-11-30-12-45';
const FILE = 'ffmpeg-n9.1-7-gb19b76de55-win64-lgpl-shared-9.1.zip';
const URL = `https://github.com/FFmpeg-Builds/FFmpeg-Builds/releases/download/${RELEASE}/${FILE}`;
const SHA256 = '6a8af335105d39a89a4314b03d913e5e2d37a54301ba3c88e9d4a02b04fdced7';
const SIZE = 82792900;

// Exact sources of this build: FFmpeg commit, and FFmpeg-Builds commit (tag RELEASE), whose
// scripts.d/ pins the repository and commit of every library linked into the DLLs.
const FFMPEG_VERSION = 'n9.1-7-gb19b76de55';
const FFMPEG_COMMIT = 'b19b76de5528db185d0887a931957afbb16d3194';
const BUILDS_COMMIT = 'c749f2e6531ef8ff4b83c5babe7af739d5243aa6';
const NOTICE_FILES = ['COPYING.LGPLv3', 'COPYING.GPLv3', 'THIRD-PARTY-NOTICES.txt'];

const root = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
const target = path.join(root, 'vendor', 'ffmpeg');
const licenses = path.join(root, 'licenses', 'ffmpeg');
for (const name of NOTICE_FILES) {
  if (!fs.existsSync(path.join(licenses, name))) throw new Error(`licenses/ffmpeg/${name} manquant`);
}

function sourceNotice() {
  return `FFmpeg shipped with Kaona Files
===============================

This folder contains FFmpeg ${FFMPEG_VERSION}, a separate program that Kaona Files starts to
convert files. FFmpeg is free software, licensed under the GNU Lesser General Public License
version 3 (LGPL v3). It was built without any GPL-only part (no --enable-gpl, no x264/x265).

Binary
  ${FILE}
  ${URL}
  SHA-256 ${SHA256}

Corresponding source code
  FFmpeg ${FFMPEG_VERSION}, commit ${FFMPEG_COMMIT}
    https://github.com/FFmpeg/FFmpeg/tree/${FFMPEG_COMMIT}
    https://github.com/FFmpeg/FFmpeg/archive/${FFMPEG_COMMIT}.tar.gz
  Build scripts: FFmpeg-Builds, commit ${BUILDS_COMMIT} (release ${RELEASE})
    https://github.com/FFmpeg-Builds/FFmpeg-Builds/tree/${BUILDS_COMMIT}
    https://github.com/FFmpeg-Builds/FFmpeg-Builds/archive/${BUILDS_COMMIT}.tar.gz
  The repository and exact commit of every library linked into the DLLs are pinned in the
  scripts.d/ folder of those build scripts, and listed in THIRD-PARTY-NOTICES.txt.

Licences in this folder
  LICENSE.txt               GNU LGPL v3, the licence of FFmpeg (same text as COPYING.LGPLv3)
  COPYING.LGPLv3            GNU LGPL v3
  COPYING.GPLv3             GNU GPL v3, which the LGPL v3 supplements
  THIRD-PARTY-NOTICES.txt   copyright notices and licences of the libraries in the DLLs

Using your own FFmpeg
  You may replace this FFmpeg with another build: in Kaona Files, open the Convert window and
  choose "Use another ffmpeg…". The bundled copy is then no longer used.
`;
}

const work = fs.mkdtempSync(path.join(os.tmpdir(), 'kaona-ffmpeg-'));
try {
  console.log(`Téléchargement de ${FILE} (${(SIZE / 1e6).toFixed(1)} Mo)…`);
  const res = await fetch(URL, { redirect: 'follow' });
  if (!res.ok) throw new Error(`HTTP ${res.status}`);
  const data = Buffer.from(await res.arrayBuffer());
  const digest = crypto.createHash('sha256').update(data).digest('hex');
  if (data.length !== SIZE || digest !== SHA256) throw new Error(`empreinte inattendue (${data.length} octets, ${digest})`);
  console.log('Empreinte SHA-256 vérifiée.');

  const zipPath = path.join(work, FILE);
  fs.writeFileSync(zipPath, data);
  const out = path.join(work, 'x');
  fs.mkdirSync(out);
  await extractZip(zipPath, out);
  const top = fs.readdirSync(out).find((n) => fs.existsSync(path.join(out, n, 'bin', 'ffmpeg.exe')));
  if (!top) throw new Error('bin/ffmpeg.exe absent de l’archive');
  const bin = path.join(out, top, 'bin');

  fs.rmSync(target, { recursive: true, force: true });
  fs.mkdirSync(target, { recursive: true });
  for (const name of fs.readdirSync(bin)) {
    if (name === 'ffmpeg.exe' || /\.dll$/i.test(name)) fs.copyFileSync(path.join(bin, name), path.join(target, name));
  }
  const license = path.join(out, top, 'LICENSE.txt');
  if (!fs.existsSync(license)) throw new Error('LICENSE.txt absent de l’archive');
  fs.copyFileSync(license, path.join(target, 'LICENSE.txt'));
  // LGPL v3 + GPL v3 texts (from FFmpeg at FFMPEG_COMMIT) and the notices of the libraries linked
  // into the DLLs (scripts/gen-ffmpeg-notices.mjs): committed, copied as they are.
  for (const name of NOTICE_FILES) fs.copyFileSync(path.join(licenses, name), path.join(target, name));
  const lgpl = (f) => fs.readFileSync(f, 'utf8').replace(/\r\n/g, '\n').trim();
  if (lgpl(license) !== lgpl(path.join(licenses, 'COPYING.LGPLv3'))) {
    throw new Error('le LICENSE.txt de l’archive n’est plus la LGPL v3 : vérifie la licence de ce build avant de continuer');
  }
  fs.writeFileSync(path.join(target, 'SOURCE.txt'), sourceNotice());
  console.log(`✓ ${fs.readdirSync(target).length} fichiers dans vendor/ffmpeg`);
} finally {
  fs.rmSync(work, { recursive: true, force: true });
}
