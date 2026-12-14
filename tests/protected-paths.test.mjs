import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { isProtectedPath, protectedRoots } = require('../electron/protected-paths.cjs');
const { findDuplicates } = require('../electron/duplicates.cjs');

const WIN = {
  platform: 'win32',
  home: 'C:\\Users\\kaona',
  systemRoot: 'C:\\Windows',
  programFiles: ['C:\\Program Files', 'C:\\Program Files (x86)', undefined],
  programData: 'C:\\ProgramData',
  appData: 'C:\\Users\\kaona\\AppData\\Roaming',
  localAppData: 'C:\\Users\\kaona\\AppData\\Local',
  appDirs: ['D:\\Apps\\Kaona Files', null],
};

test('Windows: system and application folders are protected, the user folders are not', () => {
  const yes = [
    'C:\\Windows',
    'C:\\WINDOWS\\System32\\kernel32.dll',
    'C:\\Program Files\\App\\app.exe',
    'C:\\Program Files (x86)\\App\\a.dll',
    'C:\\ProgramData\\App\\db.sqlite',
    'C:\\Users\\kaona\\AppData\\Local\\Discord\\app-1.0\\ffmpeg.dll',
    'C:\\Users\\kaona\\AppData\\Roaming\\Code\\x',
    'C:\\Users\\kaona\\AppData\\LocalLow\\x',
    'c:\\users\\KAONA\\appdata\\local\\x',
    'D:\\Apps\\Kaona Files\\resources\\app.asar',
    // By shape, on another drive or for another user.
    'E:\\Windows\\System32\\x.dll',
    'E:\\Program Files\\x',
    'D:\\$RECYCLE.BIN\\S-1-5\\x',
    'D:\\System Volume Information\\x',
    'C:\\Users\\autre\\AppData\\Local\\x',
    'C:\\pagefile.sys',
    'C:\\hiberfil.sys',
    // Not a full path: refused rather than guessed.
    'Windows\\x',
    '',
  ];
  const no = [
    'C:\\Users\\kaona\\Documents\\these.docx',
    'C:\\Users\\kaona\\Pictures\\AppData\\photo.jpg',
    'C:\\Users\\kaona\\Windows\\notes.txt',
    'D:\\Photos\\2026\\a.jpg',
    'D:\\Apps\\Kaona Files (old)\\x',
    'C:\\Windows.old.txt',
    'C:\\Users\\kaona\\pagefile.sys',
    '\\\\server\\share\\Program Files\\x',
  ];
  for (const p of yes) assert.equal(isProtectedPath(p, WIN), true, p);
  for (const p of no) assert.equal(isProtectedPath(p, WIN), false, p);
  assert.equal(isProtectedPath(undefined, WIN), true);
});

test('macOS and Linux: the system folders and the application data of the user', () => {
  const mac = { platform: 'darwin', home: '/Users/kaona', appDirs: ['/Applications/Kaona Files.app'] };
  for (const p of ['/System/Library/x', '/Applications/Safari.app/x', '/Users/kaona/Library/Caches/x', '/usr/lib/x', '/users/KAONA/library/x'])
    assert.equal(isProtectedPath(p, mac), true, p);
  for (const p of ['/Users/kaona/Documents/x', '/Volumes/Photos/x', '/Users/kaona/Applications-notes.txt']) assert.equal(isProtectedPath(p, mac), false, p);

  const linux = { platform: 'linux', home: '/home/kaona', appDirs: ['/home/kaona/.config/Kaona Files'] };
  for (const p of ['/usr/bin/x', '/etc/passwd', '/home/kaona/.config/Code/x', '/home/kaona/.local/share/x']) assert.equal(isProtectedPath(p, linux), true, p);
  for (const p of ['/home/kaona/Documents/x', '/media/disk/x', '/home/kaona/.Config/x', '/Usr/x']) assert.equal(isProtectedPath(p, linux), false, p);
  assert.ok(protectedRoots(linux).includes('/home/kaona/.config/Kaona Files'));
});

test('the duplicates finder does not look into a folder it is told to skip', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'kaona-prot-'));
  const put = (rel) => {
    fs.mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
    fs.writeFileSync(path.join(root, rel), 'same bytes in every copy');
  };
  put('Documents/a.txt');
  put('Documents/b.txt');
  // The same DLL in two applications: never offered.
  put('AppData/Local/AppOne/ffmpeg.dll');
  put('AppData/Local/AppTwo/ffmpeg.dll');
  const all = await findDuplicates(root);
  assert.equal(all.groups[0].files.length, 4);
  // (The real rule is isProtectedPath, tested above; the temp folder of this test is itself
  // under AppData on Windows, so the test names the folder to skip.)
  const res = await findDuplicates(root, { skipDir: (p) => p === path.join(root, 'AppData') });
  assert.deepEqual(res.groups.map((g) => g.files.map((f) => path.basename(f.path)).sort()), [['a.txt', 'b.txt']]);
  assert.equal(res.scanned, 2);
});

test('Windows: a junction is seen as a link, so scans do not follow it', { skip: process.platform !== 'win32' && 'junctions are a Windows feature' }, async () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'kaona-junction-'));
  fs.mkdirSync(path.join(base, 'root'));
  fs.mkdirSync(path.join(base, 'outside'));
  fs.writeFileSync(path.join(base, 'outside', 'a.bin'), 'duplicate content');
  fs.writeFileSync(path.join(base, 'outside', 'b.bin'), 'duplicate content');
  fs.writeFileSync(path.join(base, 'root', 'c.bin'), 'duplicate content');
  const junction = path.join(base, 'root', 'jn');
  fs.symlinkSync(path.join(base, 'outside'), junction, 'junction');
  assert.equal(fs.lstatSync(junction).isSymbolicLink(), true);
  const dirent = fs.readdirSync(path.join(base, 'root'), { withFileTypes: true }).find((d) => d.name === 'jn');
  assert.equal(dirent.isSymbolicLink(), true);
  const res = await findDuplicates(path.join(base, 'root'));
  assert.equal(res.scanned, 1, 'only the file of the folder itself');
  assert.deepEqual(res.groups, []);
});

test('the duplicates window ticks nothing by itself', () => {
  const src = fs.readFileSync(new URL('../src/components/DuplicatesModal.tsx', import.meta.url), 'utf8');
  const scan = src.slice(src.indexOf('const scan = useCallback'), src.indexOf('useEffect('));
  assert.ok(!/selectionFor\(/.test(scan), 'no rule is applied when the scan ends');
  assert.match(scan, /setSelection\(new Set\(\)\)/);
});
