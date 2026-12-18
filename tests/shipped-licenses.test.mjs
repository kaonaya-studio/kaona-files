// The licence texts of the bundled fonts, OCR engine and CMaps go into every desktop build:
// package.json "build.files" (electron-builder: macOS, Linux, MSIX) and the NSIS script.
// The web build (dist/) carries them too, for the browser extension and the iOS and Android apps:
// scripts/web-notices.mjs, emitted by vite.config.ts, checked by scripts/build-chrome-extension.mjs.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import os from 'node:os';
import { WEB_NOTICE_FILES, WEB_LICENSE_DIRS, webNoticeFiles, missingNotices } from '../scripts/web-notices.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const pkg = JSON.parse(fs.readFileSync(path.join(root, 'package.json'), 'utf8'));
const winScript = fs.readFileSync(path.join(root, 'scripts', 'build-windows-installer.mjs'), 'utf8');
const DIRS = ['fonts', 'tesseract', 'pdfjs-cmaps'];

test('licences shipped by electron-builder', () => {
  for (const dir of DIRS) {
    assert.ok(fs.readdirSync(path.join(root, 'licenses', dir)).length > 0, `licenses/${dir} vide`);
    assert.ok(pkg.build.files.includes(`licenses/${dir}/**/*`), `licenses/${dir} absent de build.files`);
  }
  for (const file of ['LICENSE.md', 'THIRD-PARTY-NOTICES.md']) assert.ok(pkg.build.files.includes(file), file);
});

test('licences shipped by the Windows installer', () => {
  const m = /const SHIPPED_LICENSE_DIRS = \[([^\]]*)\]/.exec(winScript);
  assert.ok(m, 'SHIPPED_LICENSE_DIRS introuvable');
  const listed = [...m[1].matchAll(/'([^']+)'/g)].map((x) => x[1]);
  assert.deepEqual(listed.sort(), [...DIRS].sort());
  assert.match(winScript, /\['LICENSE\.md', 'THIRD-PARTY-NOTICES\.md'\]/);
});

test('licences shipped by the web build: browser extension, iOS and Android apps', () => {
  // Everything the desktop app ships, plus Capacitor's licence for the native apps.
  assert.deepEqual([...WEB_NOTICE_FILES].sort(), ['LICENSE.md', 'THIRD-PARTY-NOTICES.md']);
  for (const dir of [...DIRS, 'capacitor']) assert.ok(WEB_LICENSE_DIRS.includes(dir), `licenses/${dir} absent du build web`);
  const files = webNoticeFiles();
  for (const dir of WEB_LICENSE_DIRS) {
    for (const name of fs.readdirSync(path.join(root, 'licenses', dir))) assert.ok(files.includes(`licenses/${dir}/${name}`), name);
  }
  // vite.config.ts emits that list into dist/; the mobile apps are built from dist/.
  const vite = fs.readFileSync(path.join(root, 'vite.config.ts'), 'utf8');
  assert.match(vite, /import \{ webNoticeFiles \} from '\.\/scripts\/web-notices\.mjs'/);
  assert.match(vite, /for \(const fileName of webNoticeFiles\(\)\) \{\s*this\.emitFile\(\{ type: 'asset', fileName/);
  assert.match(vite, /plugins: \[[^\]]*thirdPartyNotices\(\)/);
  assert.match(fs.readFileSync(path.join(root, 'capacitor.config.ts'), 'utf8'), /webDir: 'dist'/);
  assert.match(pkg.scripts['mobile:sync'], /vite build --mode mobile && npx cap sync/);
  // The extension script refuses both folders without them, before zipping.
  const ext = fs.readFileSync(path.join(root, 'scripts', 'build-chrome-extension.mjs'), 'utf8');
  for (const [dir, zip] of [['extOutDir', 'zipPath'], ['firefoxOutDir', 'ffZipPath']]) {
    const check = ext.indexOf(`assertNotices(${dir});`);
    assert.ok(check > 0, `assertNotices(${dir}) manquant`);
    assert.ok(check < ext.indexOf(`fs.writeFileSync(${zip}`), `assertNotices(${dir}) après l'archive`);
  }
});

test('missingNotices finds what a build folder lacks', () => {
  const out = fs.mkdtempSync(path.join(os.tmpdir(), 'kaona-notices-'));
  try {
    const files = webNoticeFiles();
    assert.deepEqual(missingNotices(out), files);
    for (const rel of files) {
      fs.mkdirSync(path.dirname(path.join(out, rel)), { recursive: true });
      fs.copyFileSync(path.join(root, rel), path.join(out, rel));
    }
    assert.deepEqual(missingNotices(out), []);
    fs.writeFileSync(path.join(out, 'licenses', 'capacitor', 'LICENSE'), '');
    assert.deepEqual(missingNotices(out), ['licenses/capacitor/LICENSE']);
  } finally {
    fs.rmSync(out, { recursive: true, force: true });
  }
});

test('every licenses/ link of THIRD-PARTY-NOTICES.md exists', () => {
  const notices = fs.readFileSync(path.join(root, 'THIRD-PARTY-NOTICES.md'), 'utf8');
  const links = [...notices.matchAll(/\]\((licenses\/[^)#\s]+)\)/g)].map((m) => m[1]);
  assert.ok(links.length > 0);
  for (const link of links) assert.ok(fs.existsSync(path.join(root, link)), link);
});
