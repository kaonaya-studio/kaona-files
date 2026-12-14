import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';

const src = fs.readFileSync(new URL('../electron/main.cjs', import.meta.url), 'utf8');

test('the online check only opens VirusTotal or Hybrid Analysis pages for a SHA-256', () => {
  const start = src.indexOf('const HASH_LOOKUP_URLS = {');
  const end = src.indexOf('};', start);
  assert.ok(start > 0 && end > start);
  const urls = [...src.slice(start, end).matchAll(/`(https:\/\/[^`$]+)\$\{h\}`/g)].map((m) => m[1]);
  assert.deepEqual(urls, ['https://www.virustotal.com/gui/file/', 'https://www.hybrid-analysis.com/sample/']);
  const handler = src.slice(src.indexOf("ipcMain.handle('kaona:hash-lookup'"), src.indexOf("ipcMain.handle('kaona:install-trusted-cert'"));
  assert.match(handler, /\^\[0-9a-f\]\{64\}\$/);
  assert.equal((handler.match(/shell\.openExternal\(/g) || []).length, 1);
  assert.match(handler, /shell\.openExternal\(make\(sha256\)\)/);
  // Only the two own keys name a service: "constructor", "toString"… are refused.
  assert.match(handler, /Object\.hasOwn\(HASH_LOOKUP_URLS, payload\.service\)/);
});

test('nothing in the app uploads a file to these services', () => {
  assert.doesNotMatch(src, /virustotal\.com\/api|hybrid-analysis\.com\/api/);
});
