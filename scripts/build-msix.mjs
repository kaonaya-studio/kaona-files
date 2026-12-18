// Microsoft Store package (MSIX / appx) for Kaona Files: `npm run dist:msix`.
//
// Separate from the NSIS installer (`npm run dist:win`, scripts/build-windows-installer.mjs),
// which stays the direct download. Output: release/msix/Kaona Files_<version>_x64.appx.
//
// The package is left unsigned: Partner Center re-signs it with the Microsoft Store certificate
// at certification. Its identity must then match the values Partner Center
// gives for the reserved app name; set them without editing package.json:
//   KAONA_MSIX_IDENTITY_NAME   Package/Identity/Name       (default Kaonaya.KaonaFiles)
//   KAONA_MSIX_PUBLISHER       Package/Identity/Publisher  (default CN=Kaonaya)
// To sideload a local test build, sign it with a test certificate whose subject equals the
// publisher (signtool sign /fd SHA256 /f test.pfx ...) and trust that certificate first.
import fs from 'node:fs';
import path from 'node:path';
import { build, Platform, Arch } from 'electron-builder';
import { ffmpegToShip } from './ffmpeg-bundle.mjs';

// makepri / makeappx: the Windows SDK installed on this PC (newest version with an x64 makeappx),
// unless ELECTRON_BUILDER_WINDOWS_KITS_PATH already points to one. The tools electron-builder
// downloads itself fail to start here (spawn UNKNOWN).
if (!process.env.ELECTRON_BUILDER_WINDOWS_KITS_PATH) {
  const kitsBin = 'C:\\Program Files (x86)\\Windows Kits\\10\\bin';
  const kit = (fs.existsSync(kitsBin) ? fs.readdirSync(kitsBin) : [])
    .filter((v) => /^10\.\d+\.\d+\.\d+$/.test(v))
    .sort((a, b) => a.localeCompare(b, 'en', { numeric: true }))
    .reverse()
    .map((v) => path.join(kitsBin, v, 'x64'))
    .find((dir) => fs.existsSync(path.join(dir, 'makeappx.exe')));
  if (kit) process.env.ELECTRON_BUILDER_WINDOWS_KITS_PATH = kit;
}

// Own output folder: release/win-unpacked belongs to the NSIS build.
const config = { directories: { output: 'release/msix' } };
// ffmpeg for the converter (LGPL build, `node scripts/fetch-ffmpeg.mjs`): resources/ffmpeg.
// LGPL v3: never ship ffmpeg.exe without its licences, its third-party notices and its source notice.
if (ffmpegToShip(path.join('vendor', 'ffmpeg'))) config.extraResources = [{ from: 'vendor/ffmpeg', to: 'ffmpeg' }];
else console.warn('--without-ffmpeg : le convertisseur utilisera le ffmpeg du PC, s’il y en a un.');
const appx = {};
if (process.env.KAONA_MSIX_IDENTITY_NAME) appx.identityName = process.env.KAONA_MSIX_IDENTITY_NAME;
if (process.env.KAONA_MSIX_PUBLISHER) appx.publisher = process.env.KAONA_MSIX_PUBLISHER;

const artifacts = await build({
  targets: Platform.WINDOWS.createTarget(['appx'], Arch.x64),
  publish: 'never',
  config: Object.keys(appx).length ? { ...config, appx } : config,
});

for (const file of artifacts) console.log('✓', file);
