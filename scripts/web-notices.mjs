// The licence texts and notices every web build (dist/) carries. The browser extension and the iOS
// and Android apps ship dist/ only, so these files travel with them, as in the desktop package:
// vite.config.ts emits them, scripts/build-chrome-extension.mjs checks both extension folders, and
// tests/shipped-licenses.test.mjs keeps the lists in step.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');

export const WEB_NOTICE_FILES = ['LICENSE.md', 'THIRD-PARTY-NOTICES.md'];
// licenses/<dir>: what public/ brings (fonts, Tesseract, pdf.js CMaps) and the native runtime of
// the iOS and Android apps (Capacitor). licenses/ffmpeg stays desktop only: no FFmpeg in dist/.
export const WEB_LICENSE_DIRS = ['fonts', 'tesseract', 'pdfjs-cmaps', 'capacitor'];

/** Every file to ship, relative to the build root; throws if a source is missing or empty. */
export function webNoticeFiles(base = root) {
  const files = [...WEB_NOTICE_FILES];
  for (const dir of WEB_LICENSE_DIRS) {
    const folder = path.join(base, 'licenses', dir);
    const names = fs.existsSync(folder)
      ? fs.readdirSync(folder).filter((name) => !name.startsWith('.') && fs.statSync(path.join(folder, name)).isFile())
      : [];
    if (!names.length) throw new Error(`licenses/${dir} manquant ou vide`);
    for (const name of names) files.push(`licenses/${dir}/${name}`);
  }
  for (const rel of files) {
    const file = path.join(base, rel);
    if (!fs.existsSync(file) || !fs.statSync(file).size) throw new Error(`${rel} manquant ou vide`);
  }
  return files;
}

/** The notice files absent (or empty) from a built folder. */
export function missingNotices(outDir, base = root) {
  return webNoticeFiles(base).filter((rel) => {
    const file = path.join(outDir, rel);
    return !fs.existsSync(file) || !fs.statSync(file).size;
  });
}
