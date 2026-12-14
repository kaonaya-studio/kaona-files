import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

const require = createRequire(import.meta.url);
const lib = require('../electron/library-fs.cjs');

function makeTree() {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'kaona-lib-'));
  const root = path.join(base, 'root');
  const outside = path.join(base, 'outside');
  fs.mkdirSync(path.join(root, 'Albums', 'Été 2026'), { recursive: true });
  fs.mkdirSync(outside, { recursive: true });
  fs.writeFileSync(path.join(root, 'b10.pdf'), 'x');
  fs.writeFileSync(path.join(root, 'b9.pdf'), 'xx');
  fs.writeFileSync(path.join(root, 'desktop.ini'), '');
  fs.writeFileSync(path.join(root, '.cache'), '');
  fs.writeFileSync(path.join(root, 'Albums', 'Été 2026', 'Plage soleil.jpg'), 'img');
  fs.writeFileSync(path.join(outside, 'secret.txt'), 'nope');
  return { base, root, outside };
}

test('liste : dossiers en premier, ordre naturel, fichiers système cachés', async () => {
  const { base, root } = makeTree();
  try {
    const { entries, truncated } = await lib.listDirectory(root);
    assert.equal(truncated, false);
    assert.deepEqual(entries.map((e) => e.name), ['Albums', 'b9.pdf', 'b10.pdf']);
    assert.equal(entries[1].size, 2);
    assert.equal(entries[1].ext, 'pdf');
    assert.ok(entries[0].isDirectory);
    const all = await lib.listDirectory(root, { showHidden: true });
    assert.ok(all.entries.some((e) => e.name === 'desktop.ini'));
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});

test('liste tronquée au-delà de la limite', async () => {
  const { base, root } = makeTree();
  try {
    const { entries, truncated } = await lib.listDirectory(root, { limit: 2 });
    assert.equal(entries.length, 2);
    assert.equal(truncated, true);
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});

test('confinement : dedans accepté, dehors, ".." et chemins relatifs refusés', async () => {
  const { base, root, outside } = makeTree();
  try {
    const inside = await lib.resolveInsideRoots(path.join(root, 'Albums'), [root]);
    assert.ok(inside && inside.endsWith('Albums'));
    assert.ok(await lib.resolveInsideRoots(root, [root]));
    assert.equal(await lib.resolveInsideRoots(outside, [root]), null);
    assert.equal(await lib.resolveInsideRoots(path.join(root, '..', 'outside'), [root]), null);
    assert.equal(await lib.resolveInsideRoots('Albums', [root]), null);
    assert.equal(await lib.resolveInsideRoots(path.join(root, 'nope'), [root]), null);
    // A sibling whose name starts like the root is not inside it.
    fs.mkdirSync(`${root}2`);
    assert.equal(await lib.resolveInsideRoots(`${root}2`, [root]), null);
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});

test('confinement : un lien ou une jonction vers l\'extérieur est refusé', async () => {
  const { base, root, outside } = makeTree();
  try {
    const link = path.join(root, 'raccourci');
    try {
      fs.symlinkSync(outside, link, process.platform === 'win32' ? 'junction' : 'dir');
    } catch {
      return; // no right to create links here
    }
    assert.equal(await lib.resolveInsideRoots(link, [root]), null);
    assert.equal(await lib.resolveInsideRoots(path.join(link, 'secret.txt'), [root]), null);
    // Still fine when the target is under another approved root.
    assert.ok(await lib.resolveInsideRoots(link, [root, outside]));
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});

test('réseau (UNC) : seulement sous une racine réseau déclarée, vérifié avant tout accès', async () => {
  const roots = ['C:\\Users\\demo', '\\\\server\\share\\media\\Music'];
  // Another host or share: refused on the text alone (no network request).
  assert.equal(await lib.resolveInsideRoots('\\\\evil.example\\share\\x', roots, 'win32'), null);
  assert.equal(await lib.resolveInsideRoots('\\\\server\\share\\private', roots, 'win32'), null);
  assert.equal(await lib.resolveInsideRoots('\\\\server\\share\\media\\Music\\..\\..\\private', roots, 'win32'), null);
  // Device namespace never.
  assert.equal(lib.hasUnsafeSyntax('\\\\?\\C:\\x', { allowUnc: true }), true);
  assert.equal(lib.hasUnsafeSyntax('\\\\.\\PhysicalDrive0', { allowUnc: true }), true);
  assert.equal(lib.hasUnsafeSyntax('\\\\server\\share\\x', { allowUnc: true }), false);
  assert.equal(lib.isUncPath('\\\\server\\share'), true);
  assert.equal(lib.isUncPath('C:\\x'), false);
});

test('ouverture : seuls les types pris en charge sont lus', () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'kaona-lib-'));
  try {
    const re = /\.(pdf|md)$/i;
    fs.writeFileSync(path.join(base, 'a.md'), '# Titre');
    fs.writeFileSync(path.join(base, 'run.exe'), 'MZ');
    const md = lib.readDocumentPayload(path.join(base, 'a.md'), re);
    assert.equal(md.ext, 'md');
    assert.equal(md.textContent, '# Titre');
    assert.equal(lib.readDocumentPayload(path.join(base, 'run.exe'), re), null);
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});

test('syntaxe dangereuse : UNC, octet nul, relatif', () => {
  assert.equal(lib.hasUnsafeSyntax('\\\\server\\share\\x'), true);
  assert.equal(lib.hasUnsafeSyntax('//server/share'), true);
  assert.equal(lib.hasUnsafeSyntax('C:\\a\0b'), true);
  assert.equal(lib.hasUnsafeSyntax('relative/path'), true);
  assert.equal(lib.hasUnsafeSyntax(path.resolve('/tmp/../etc')), false); // resolved, no ".."
  assert.equal(lib.hasUnsafeSyntax(`${path.resolve('/')}a${path.sep}..${path.sep}b`), true);
});

test('recherche : sans accents ni casse, dans les sous-dossiers, plafonnée', async () => {
  const { base, root } = makeTree();
  try {
    const found = await lib.searchNames(root, 'plage SOLEIL');
    assert.deepEqual(found.entries.map((e) => e.name), ['Plage soleil.jpg']);
    const folder = await lib.searchNames(root, 'ete');
    assert.deepEqual(folder.entries.map((e) => e.name), ['Été 2026']);
    const capped = await lib.searchNames(root, 'b', { maxResults: 1 });
    assert.equal(capped.entries.length, 1);
    assert.equal(capped.truncated, true);
    const empty = await lib.searchNames(root, '   ');
    assert.equal(empty.entries.length, 0);
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});

test('dossiers ajoutés : persistés, dédoublonnés, chemins douteux ignorés', () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'kaona-lib-'));
  try {
    const file = path.join(base, 'library-folders.json');
    assert.deepEqual(lib.readAddedFolders(file), []);
    const a = path.resolve(base, 'A');
    lib.writeAddedFolders(file, [a, a]);
    assert.deepEqual(lib.readAddedFolders(file), [a]);
    // A network folder picked in the dialog is kept; relative, device or junk entries are not.
    fs.writeFileSync(file, JSON.stringify({ folders: [a, '\\\\server\\x', '\\\\?\\C:\\x', 'rel', 5] }));
    assert.deepEqual(lib.readAddedFolders(file), [a, '\\\\server\\x']);
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});

test('disques : au moins un, sans lancer de processus', async () => {
  const drives = await lib.listDrives();
  assert.ok(drives.length >= 1);
  assert.ok(drives.every((d) => d.kind === 'drive' && path.isAbsolute(d.path)));
});

test('main.cjs : la Library ne lance jamais un fichier (pas de shell.openPath sur ses chemins)', () => {
  const src = fs.readFileSync(new URL('../electron/main.cjs', import.meta.url), 'utf8');
  const start = src.indexOf("ipcMain.handle('kaona:library-roots'");
  const end = src.indexOf('v2.3.0: LOCAL FILE PICKER');
  assert.ok(start > 0 && end > start);
  const block = src.slice(start, end);
  assert.doesNotMatch(block, /shell\.openPath|shell\.openExternal|spawn(?:Sync)?\(|\bexec(?:File)?(?:Sync)?\(/);
  assert.doesNotMatch(block, /approvedDirectSaveFilePaths/);
  assert.match(block, /showItemInFolder/);
});
