// The licence texts of the bundled fonts, OCR engine and CMaps go into every desktop build:
// package.json "build.files" (electron-builder: macOS, Linux, MSIX) and the NSIS script.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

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
