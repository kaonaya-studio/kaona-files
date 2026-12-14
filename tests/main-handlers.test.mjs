// The real IPC handlers of electron/main.cjs, with Electron replaced by a stand-in: native
// dialogs are recorded and answered here, the Recycle Bin only notes what it is given.
// Nothing of the application starts (the single-instance lock is "already taken").
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import Module, { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { createStoredZip } from './helpers/stored-zip.mjs';

const require = createRequire(import.meta.url);
const repo = path.dirname(path.dirname(fileURLToPath(import.meta.url)));
// Not in the temp folder: on Windows and macOS it sits in a protected (system) location.
const base = fs.realpathSync(fs.mkdtempSync(path.join(repo, '.tmp-handlers-')));
const home = path.join(base, 'home');
const data = path.join(base, 'data');
const temp = path.join(base, 'temp');
for (const dir of [home, data, temp]) fs.mkdirSync(dir);
process.env.HOME = home;
process.env.USERPROFILE = home;
test.after(() => fs.rmSync(base, { recursive: true, force: true }));

const handlers = new Map();
const dialogs = [];
const trashed = [];
let answer = 0;
const noop = () => {};
const electron = {
  app: {
    isPackaged: false,
    getPath: (name) => ({ userData: data, temp, home }[name] || path.join(home, name)),
    getAppPath: () => repo,
    getLocale: () => 'fr-FR',
    getVersion: () => '0.0.0',
    on: noop,
    once: noop,
    quit: noop,
    setName: noop,
    requestSingleInstanceLock: () => false,
    whenReady: () => new Promise(noop),
    commandLine: { appendSwitch: noop },
  },
  ipcMain: { handle: (channel, fn) => handlers.set(channel, fn), on: noop, removeHandler: noop },
  dialog: { showMessageBox: async (_win, options) => (dialogs.push(options), { response: answer }) },
  shell: { trashItem: async (p) => trashed.push(p), openPath: async () => '', showItemInFolder: noop },
  BrowserWindow: class {},
  Menu: { setApplicationMenu: noop, buildFromTemplate: () => ({}) },
  safeStorage: { isEncryptionAvailable: () => false },
  nativeImage: {},
  protocol: { registerSchemesAsPrivileged: noop, handle: noop },
  session: {},
  net: {},
  Tray: class {},
  powerMonitor: { on: noop },
  utilityProcess: {},
  screen: {},
  clipboard: {},
};

const load = Module._load;
Module._load = function (request, ...rest) {
  return request === 'electron' ? electron : load.call(this, request, ...rest);
};
const file = path.join(repo, 'electron', 'main.cjs');
const main = new Module(file);
main.filename = file;
main.paths = Module._nodeModulePaths(path.dirname(file));
main._compile(`${fs.readFileSync(file, 'utf8')}\nmodule.exports = (window) => { mainWindow = window; };`, file);
Module._load = load;

// Not packaged: the development server is the app's page.
const frame = { url: 'http://localhost:5173/' };
const sender = { send: noop, isDestroyed: () => false, getURL: () => frame.url, mainFrame: frame };
main.exports({ webContents: sender, isDestroyed: () => false });
const call = (channel, ...args) => handlers.get(channel)({ sender, senderFrame: frame }, ...args);

test('duplicates go to the Recycle Bin by identifier, after a dialog that names the folders', async () => {
  const dir = path.join(home, 'docs');
  fs.mkdirSync(path.join(dir, 'copies'), { recursive: true });
  for (const p of [path.join(dir, 'a.txt'), path.join(dir, 'copies', 'a.txt')]) fs.writeFileSync(p, 'same content');
  const scan = await call('kaona:dup-scan', { dirPath: dir });
  assert.equal(scan.ok, true, scan.error);
  const [keep, remove] = scan.groups[0].files;
  const byPath = await call('kaona:dup-trash', { groups: [{ keep: keep.path, remove: [remove.path] }] });
  assert.equal(byPath.error, 'stale');
  assert.equal(dialogs.length, 0);
  const done = await call('kaona:dup-trash', { groups: [{ keep: keep.id, remove: [remove.id] }] });
  assert.deepEqual(done.results, [{ path: remove.path, ok: true }]);
  assert.ok(dialogs.at(-1).detail.startsWith(`${path.dirname(remove.path)} — 1 (a.txt)`));
  assert.deepEqual(trashed.splice(0), [remove.path]);
});

test('disk map: files are named by node identifier of the current scan', async () => {
  const dir = path.join(home, 'big');
  fs.mkdirSync(dir);
  const big = path.join(dir, 'video.bin');
  fs.writeFileSync(big, Buffer.alloc(2 * 1024 * 1024));
  const scan = await call('kaona:usage-scan', { dirPath: dir });
  const [first] = scan.largest;
  assert.equal((await call('kaona:usage-trash', { scanId: scan.scanId + 1, ids: [first.id] })).error, 'stale');
  assert.equal((await call('kaona:usage-trash', { paths: [big] })).canceled, true);
  answer = 1;
  assert.equal((await call('kaona:usage-trash', { scanId: scan.scanId, ids: [first.id] })).canceled, true);
  assert.equal(trashed.length, 0);
  answer = 0;
  const done = await call('kaona:usage-trash', { scanId: scan.scanId, ids: [first.id] });
  assert.deepEqual(done.results, [{ id: first.id, path: big, ok: true }]);
  assert.deepEqual(trashed.splice(0), [big]);
});

test('writing tags, books and photos is confirmed with the folders, refused paths are not counted', async () => {
  const dir = path.join(home, 'media');
  fs.mkdirSync(dir);
  for (const name of ['a.mp3', 'a.epub', 'a.jpg']) fs.writeFileSync(path.join(dir, name), 'x');
  answer = 1;
  const outside = path.join(base, 'outside');
  const cases = [
    ['kaona:tags-write', { items: [{ path: path.join(dir, 'a.mp3') }, { path: `${outside}.mp3` }] }],
    ['kaona:epub-write', { items: [{ path: path.join(dir, 'a.epub') }, { path: `${outside}.epub` }] }],
    ['kaona:photometa-clean', { paths: [path.join(dir, 'a.jpg'), `${outside}.jpg`], suffix: ' (clean)' }],
  ];
  for (const [channel, payload] of cases) {
    dialogs.length = 0;
    assert.equal((await call(channel, payload)).canceled, true, channel);
    assert.equal(dialogs.length, 1, channel);
    assert.match(dialogs[0].message, / 1 /, channel);
    assert.ok(dialogs[0].detail.startsWith(`${dir} — 1 (a.`), `${channel}: ${dialogs[0].detail}`);
  }
  answer = 0;
});

test('a document opened from an archive has no file on disk', async () => {
  const zip = path.join(home, 'a.zip');
  fs.writeFileSync(zip, createStoredZip([['note.txt', 'secret']]));
  const payload = await call('kaona:zip-open-entry', { path: zip, name: 'note.txt' });
  assert.equal(payload.textContent, 'secret');
  assert.equal(payload.filePath, '');
  assert.deepEqual(fs.readdirSync(temp), []);
});

test('the converter reports a chosen ffmpeg that has changed, and does not run it', async () => {
  const exe = path.join(home, process.platform === 'win32' ? 'ffmpeg.exe' : 'ffmpeg');
  fs.writeFileSync(exe, 'x');
  fs.writeFileSync(path.join(data, 'ffmpeg-choice.json'), JSON.stringify({ path: exe, sha256: '0'.repeat(64) }));
  const info = await call('kaona:convert-info');
  assert.equal(info.changedPath, exe);
  assert.equal(info.custom, null);
  assert.notEqual(info.path, exe);
  assert.equal((await call('kaona:ffmpeg-notice', 'nothing')).ok, Boolean(info.notice));
});

test('the Library roots say whether "Free up space" is offered', async () => {
  assert.equal((await call('kaona:library-roots')).cleanup, true);
  process.windowsStore = true;
  try {
    assert.equal((await call('kaona:library-roots')).cleanup, false);
    assert.equal((await call('kaona:cleanup-scan')).error, 'unavailable');
    assert.equal((await call('kaona:cleanup-run', { ids: ['temp'] })).canceled, true);
  } finally {
    delete process.windowsStore;
  }
});
