import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { NameIndex, parseQuery, topRoots } = require('../electron/name-index.cjs');

function tree() {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'kaona-index-'));
  const files = [
    'Factures/2024/Facture EDF janvier.pdf',
    'Factures/2024/Facture Orange.pdf',
    'Factures/Résumé été.docx',
    'Musique/Daft Punk/01 One More Time.mp3',
    'Musique/Daft Punk/cover.jpg',
    'Projet/node_modules/lib/index.js',
    'Projet/.git/HEAD',
    'Projet/src/facture.ts',
    'notes.txt',
  ];
  for (const f of files) {
    fs.mkdirSync(path.join(root, path.dirname(f)), { recursive: true });
    fs.writeFileSync(path.join(root, f), 'x');
  }
  return root;
}

const names = (res) => res.results.map((r) => r.name);

test('builds the tree and skips node_modules and .git', async () => {
  const root = tree();
  const idx = new NameIndex();
  assert.equal(await idx.build([root]), true);
  assert.ok(idx.size >= 12);
  assert.deepEqual(names(idx.search('index.js')), []);
  assert.deepEqual(names(idx.search('HEAD')), []);
  const r = idx.search('one more');
  assert.deepEqual(names(r), ['01 One More Time.mp3']);
  assert.equal(r.results[0].path, path.join(root, 'Musique', 'Daft Punk', '01 One More Time.mp3'));
});

test('words, accents, case, ranking', async () => {
  const idx = new NameIndex();
  await idx.build([tree()]);
  assert.deepEqual(names(idx.search('RESUME ete')), ['Résumé été.docx']);
  // Exact and prefix matches come first.
  assert.deepEqual(names(idx.search('facture')).slice(0, 2).sort(), ['Factures', 'facture.ts']);
  assert.equal(idx.search('facture').total, 4);
});

test('ext:, folder:, file:, wildcards, phrases and path words', async () => {
  const idx = new NameIndex();
  await idx.build([tree()]);
  assert.deepEqual(names(idx.search('facture ext:pdf')).sort(), ['Facture EDF janvier.pdf', 'Facture Orange.pdf']);
  assert.deepEqual(names(idx.search('ext:mp3;jpg')).sort(), ['01 One More Time.mp3', 'cover.jpg']);
  assert.deepEqual(names(idx.search('facture folder:')), ['Factures']);
  assert.deepEqual(names(idx.search('daft dossier:')), ['Daft Punk']);
  assert.ok(!names(idx.search('facture file:')).includes('Factures'));
  assert.deepEqual(names(idx.search('*.ts')), ['facture.ts']);
  assert.deepEqual(names(idx.search('facture ????? edf*')), []);
  assert.deepEqual(names(idx.search('"edf janvier"')), ['Facture EDF janvier.pdf']);
  assert.deepEqual(names(idx.search('"janvier edf"')), []);
  assert.deepEqual(names(idx.search('2024\\ orange')), ['Facture Orange.pdf']);
  assert.deepEqual(names(idx.search('')), []);
});

test('limit keeps the best results and reports the total', async () => {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'kaona-index-'));
  for (let i = 0; i < 50; i += 1) fs.writeFileSync(path.join(root, `photo ${String(i).padStart(2, '0')} long name.jpg`), '');
  fs.writeFileSync(path.join(root, 'photo.jpg'), '');
  const idx = new NameIndex();
  await idx.build([root]);
  const r = idx.search('photo', { limit: 5 });
  assert.equal(r.total, 51);
  assert.equal(r.results.length, 5);
  assert.equal(r.results[0].name, 'photo.jpg');
});

test('allow() filters results (roots removed from the Library)', async () => {
  const idx = new NameIndex();
  await idx.build([tree()]);
  const r = idx.search('facture', { allow: () => false });
  assert.equal(r.total, 0);
});

test('serialize / deserialize round trip', async () => {
  const idx = new NameIndex();
  await idx.build([tree()]);
  const back = NameIndex.deserialize(idx.serialize());
  assert.equal(back.size, idx.size);
  assert.deepEqual(names(back.search('résumé')), ['Résumé été.docx']);
  assert.equal(back.builtAt, idx.builtAt);
  assert.throws(() => NameIndex.deserialize(Buffer.from('nope')));
});

test('a stopped build leaves the previous index in place', async () => {
  const idx = new NameIndex();
  await idx.build([tree()]);
  const before = idx.size;
  assert.equal(await idx.build([tree()], { shouldStop: () => true }), false);
  assert.equal(idx.size, before);
});

test('missing roots are skipped; nested roots are walked once', async () => {
  const root = tree();
  assert.deepEqual(topRoots([path.join(root, 'Factures'), root, root + path.sep]), [root]);
  const idx = new NameIndex();
  await idx.build([path.join(root, 'does-not-exist'), root, path.join(root, 'Musique')]);
  assert.equal(idx.search('cover').total, 1);
});

test('parseQuery', () => {
  const q = parseQuery('Été ext:.PDF folder: "a b" x*');
  assert.deepEqual([...q.ext], ['pdf']);
  assert.equal(q.only, 'folder');
  assert.deepEqual(q.terms.map((t) => t.text), ['ete', 'a b']);
  assert.equal(q.wildcards.length, 1);
});
