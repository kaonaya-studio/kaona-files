import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const lib = require('../electron/library-fs.cjs');

function tree() {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'kaona-libsec-'));
  fs.mkdirSync(path.join(base, 'root', 'sub'), { recursive: true });
  fs.mkdirSync(path.join(base, 'outside'));
  fs.writeFileSync(path.join(base, 'outside', 'secret.txt'), 'secret');
  fs.writeFileSync(path.join(base, 'root', 'sub', 'a.txt'), 'a');
  return { base, root: path.join(base, 'root'), file: path.join(base, 'root', 'sub', 'a.txt'), secret: path.join(base, 'outside', 'secret.txt') };
}

test('path syntax: whatever the spelling, the answer is null or a real path under the root', { skip: process.platform !== 'win32' && 'Windows path syntax' }, async () => {
  const { base, root, file, secret } = tree();
  try {
    const realRoot = fs.realpathSync(root).toLowerCase() + path.sep;
    const refused = {
      'a ".." that leaves the root': path.join(root, 'sub', '..', '..', 'outside', 'secret.txt'),
      'device namespace \\\\?\\ to the outside': `\\\\?\\${secret}`,
      'device namespace \\\\?\\ even inside': `\\\\?\\${file}`,
      'device namespace \\\\.\\': '\\\\.\\C:\\Windows\\win.ini',
      'administrative share of this machine': '\\\\localhost\\C$\\Windows\\win.ini',
      'named stream': `${file}:stream`,
      'trailing dot': `${file}.`,
      'trailing space': `${file} `,
      'drive-relative path': 'C:Windows\\win.ini',
      'NUL byte': `${file}\0.pdf`,
      'another file': secret,
    };
    for (const [label, p] of Object.entries(refused)) assert.equal(await lib.resolveInsideRoots(p, [root]), null, label);
    const accepted = {
      'other case': path.join(root, 'SUB', 'A.TXT'),
      'forward slashes': file.replace(/\\/g, '/'),
      'default stream of the same file': `${file}::$DATA`,
    };
    for (const [label, p] of Object.entries(accepted)) {
      const real = await lib.resolveInsideRoots(p, [root]);
      assert.ok(real && real.toLowerCase().startsWith(realRoot), `${label}: ${real}`);
      assert.equal(path.basename(real), 'a.txt', label);
    }
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});

test('a root that is itself written with unsafe syntax approves nothing', async () => {
  const { base, root, file } = tree();
  try {
    for (const bad of [`\\\\?\\${root}`, 'relative', '', null, `${root}${path.sep}..`]) assert.equal(await lib.resolveInsideRoots(file, [bad]), null, String(bad));
    assert.ok(await lib.resolveInsideRoots(file, ['', null, root]));
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});

test('the approved roots are the folders of the Library, not every mounted drive', async (t) => {
  const { createDriveConsent } = require('../electron/library-consent.cjs');
  const base = fs.realpathSync(fs.mkdtempSync(path.join(os.tmpdir(), 'kf-drive-')));
  t.after(() => fs.rmSync(base, { recursive: true, force: true }));
  // Two folders play the home folder and a drive.
  const home = path.join(base, 'home');
  const drive = path.join(base, 'drive');
  fs.mkdirSync(home);
  fs.mkdirSync(drive);
  fs.writeFileSync(path.join(drive, 'secret.txt'), 'x');
  const file = path.join(base, 'data', 'library-drives.json');
  const asked = [];
  let answer = false;
  const make = (seed) =>
    createDriveConsent({
      file: () => file,
      listDrives: async () => [{ path: drive }],
      baseRoots: () => [home],
      ask: async (d) => (asked.push(d.path), answer),
      seed,
    });
  let consent = make();
  const secret = path.join(drive, 'secret.txt');
  assert.deepEqual(await consent.roots(), [home]);
  assert.equal(await lib.resolveInsideRoots(secret, await consent.roots()), null);
  assert.equal(await consent.resolve(secret), null, 'refused in the dialog');
  assert.ok(!fs.existsSync(file));
  answer = true;
  const both = await Promise.all([consent.resolve(secret), consent.resolve(drive)]);
  assert.deepEqual(both, [secret, drive]);
  assert.equal(asked.length, 2, 'one dialog for requests made together');
  assert.deepEqual(await make().roots(), [home, drive], 'the answer is kept');
  await make().resolve(secret);
  assert.equal(asked.length, 2);
  // A path outside the home folder and every drive is refused without a question.
  assert.equal(await consent.resolve(path.join(base, 'data', 'library-drives.json')), null);
  assert.equal(asked.length, 2);
  // A junction in the home folder does not open the drive without its question.
  fs.rmSync(file);
  answer = false;
  fs.symlinkSync(drive, path.join(home, 'link'), process.platform === 'win32' ? 'junction' : 'dir');
  assert.equal(await make().resolve(path.join(home, 'link', 'secret.txt')), null);
  assert.equal(asked.length, 3);
  // First start: drives already chosen for the search index stay approved.
  assert.deepEqual(await make(() => [drive]).roots(), [home, drive]);
  const main = fs.readFileSync(new URL('../electron/main.cjs', import.meta.url), 'utf8');
  assert.ok(!main.includes('...drives.map((d) => d.path),'), 'drives are no longer roots on their own');
});
test('opening a document from the Library has a size limit, checked before reading it', (t) => {
  const { base, root } = tree();
  t.after(() => fs.rmSync(base, { recursive: true, force: true }));
  const SUPPORTED = /\.(pdf|txt|csv)$/i;
  const big = path.join(root, 'big.csv');
  fs.closeSync(fs.openSync(big, 'w'));
  fs.truncateSync(big, lib.MAX_TEXT_DOCUMENT_BYTES + 1);
  const t0 = Date.now();
  assert.equal(lib.readDocumentPayload(big, SUPPORTED), null);
  assert.ok(Date.now() - t0 < 1000, 'refused without reading the file');
  const small = path.join(root, 'small.csv');
  fs.writeFileSync(small, 'a;b\n1;2\n');
  assert.equal(lib.readDocumentPayload(small, SUPPORTED).textContent, 'a;b\n1;2\n');
  assert.ok(lib.MAX_DOCUMENT_BYTES >= 1024 * 1024 * 1024, 'large PDFs stay openable');
});

test('thumbnails are asked for the same types as the page shows, checked in the main process', () => {
  const model = fs.readFileSync(new URL('../src/utils/libraryModel.ts', import.meta.url), 'utf8');
  const block = /LIBRARY_THUMB_EXT = new Set\(\[([^\]]*)\]/.exec(model)[1];
  const fromPage = [...block.matchAll(/'([a-z0-9]+)'/g)].map((m) => m[1]).sort();
  assert.deepEqual([...lib.THUMBNAIL_EXT].sort(), fromPage);
  assert.equal(lib.canThumbnail('C:\\a\\photo.JPG'), true);
  for (const p of ['C:\\Windows\\win.ini', '/etc/passwd', 'x.exe', 'noext', '.png']) assert.equal(lib.canThumbnail(p), false, p);
  const main = fs.readFileSync(new URL('../electron/main.cjs', import.meta.url), 'utf8');
  const handler = main.slice(main.indexOf("ipcMain.handle('kaona:library-thumbnail'"), main.indexOf('createThumbnailFromPath'));
  assert.match(handler, /libraryFs\.canThumbnail\(resolved\)/);
});
