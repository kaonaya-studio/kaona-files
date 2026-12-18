import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const main = fs.readFileSync(new URL('../electron/main.cjs', import.meta.url), 'utf8');
const preload = fs.readFileSync(new URL('../electron/preload.cjs', import.meta.url), 'utf8');

test('l’empreinte d’un fichier se calcule dans la Bibliothèque et ne part nulle part', () => {
  const start = main.indexOf("ipcMain.handle('kaona:hash-file'");
  assert.ok(start > 0);
  const handler = main.slice(start, main.indexOf('});', start));
  assert.match(handler, /resolveLibraryPath\(filePath\)/);
  assert.doesNotMatch(handler, /openExternal|fetch\(|net\.request/);
  assert.doesNotMatch(main, /kaona:hash-lookup/);
  assert.doesNotMatch(preload, /hash-lookup|hashLookup/);
});
