import test from 'node:test';
import assert from 'node:assert/strict';
import zlib from 'node:zlib';
import { createRequire } from 'node:module';
import { runIsolated } from './helpers/isolated.mjs';

const require = createRequire(import.meta.url);
const { NameIndex } = require('../electron/name-index.cjs');

const saved = (o) => zlib.gzipSync(Buffer.from(JSON.stringify({ v: 1, builtAt: Date.now(), skipped: 0, ...o })));

test('an index file that is not an index is refused or gives an empty index, without throwing anything else', () => {
  for (const bytes of [Buffer.alloc(0), Buffer.from('not gzip'), zlib.gzipSync(Buffer.from('not json')), zlib.gzipSync(Buffer.from('null')), saved({ v: 99, roots: [], names: [], parent: [], dir: '' })]) {
    let idx = null;
    try {
      idx = NameIndex.deserialize(bytes);
    } catch (err) {
      assert.ok(err instanceof Error);
    }
    if (idx) assert.deepEqual(idx.search('a').results, []);
  }
});

// The index file sits in the profile of the user and is read back as is. Each check
// runs in its own process with a time limit, so a regression cannot freeze the test runner.
const inChild = (body) => `
  const zlib = require('zlib');
  const { NameIndex } = require(require('path').join(REPO, 'electron/name-index.cjs'));
  const saved = (o) => zlib.gzipSync(Buffer.from(JSON.stringify({ v: 1, builtAt: Date.now(), skipped: 0, ...o })));
  ${body}
`;

test('an index whose folders are parents of each other is refused when it is loaded', () => {
  const r = runIsolated(
    inChild(`
      let idx;
      try { idx = NameIndex.deserialize(saved({ roots: ['C:\\\\'], names: ['C:\\\\', 'a', 'b'], parent: [-1, 2, 1], dir: '110' })); } catch { console.log('refused'); process.exit(0); }
      idx.search('a');
      console.log('searched');
    `),
    { timeout: 8000 }
  );
  assert.equal(r.timedOut, false, 'the search comes back');
  assert.equal(r.status, 0, r.err.slice(-300));
  assert.equal(r.out, 'refused');
});

test('a name of the index cannot be a path that leaves its root', () => {
  let paths = [];
  try {
    const idx = NameIndex.deserialize(saved({ roots: ['C:\\Users\\x'], names: ['C:\\Users\\x', '..\\..\\Windows\\win.ini'], parent: [-1, 0], dir: '10' }));
    paths = idx.search('win').results.map((r) => r.path);
  } catch {
    // refused: fine
  }
  for (const p of paths) assert.ok(p.toLowerCase().startsWith('c:\\users\\x\\'), p);
});

test('a search with many wildcards stays fast', () => {
  const r = runIsolated(
    inChild(`
      const idx = new NameIndex();
      const root = idx.add('C:\\\\', -1, true);
      for (let i = 0; i < 20; i += 1) idx.add('a'.repeat(200) + i, root, false);
      const t = Date.now();
      idx.search('*a'.repeat(6) + '*b');
      console.log(Date.now() - t);
    `),
    { timeout: 3000 }
  );
  assert.equal(r.timedOut, false, 'the search comes back');
  assert.equal(r.status, 0, r.err.slice(-300));
  assert.ok(Number(r.out) < 500, `${r.out} ms`);
});

test('wildcards match like the regular expression they replace', () => {
  const { wildcardMatch } = require('../electron/name-index.cjs');
  const asRegExp = (p) => new RegExp(`^${p.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '.*').replace(/\?/g, '.')}$`, 'u');
  const cases = [
    ['*.pdf', 'facture.pdf', true], ['*.pdf', 'facture.pdf.exe', false], ['a?c', 'abc', true], ['a?c', 'ac', false],
    ['*', '', true], ['?', '', false], ['é?', 'éa', true], ['?', '😀', true], ['a*b*c', 'axxbyyc', true], ['a*b*c', 'axxbyy', false],
    ['*a*a*a*a*b', 'a'.repeat(200), false], ['(1)*.txt', '(1) copie.txt', true], ['[x].md', '[x].md', true], ['**', 'abc', true],
  ];
  for (const [p, name, want] of cases) assert.equal(wildcardMatch(p, name), want, `${p} on ${name}`);
  // Random patterns over a small alphabet: same answers as the regular expression.
  let seed = 7;
  const rnd = (n) => ((seed = (seed * 1103515245 + 12345) % 2147483648) % n);
  const pick = (alphabet, len) => Array.from({ length: len }, () => alphabet[rnd(alphabet.length)]).join('');
  for (let i = 0; i < 3000; i += 1) {
    const p = pick('ab*?.', 1 + rnd(6));
    const name = pick('ab.', rnd(8));
    assert.equal(wildcardMatch(p, name), asRegExp(p).test(name), `${p} on ${name}`);
  }
});

test('a saved index that build() could have written is still loaded', () => {
  const root = process.platform === 'win32' ? 'C:\\Users\\x' : '/home/x';
  const idx = NameIndex.deserialize(saved({ roots: [root], names: [root, 'Docs', 'a.pdf', 'b.txt'], parent: [-1, 0, 1, 0], dir: '1100' }));
  assert.deepEqual(idx.search('a.pdf').results.map((r) => r.name), ['a.pdf']);
  // A file used as a folder, a relative root, or a parent out of range: refused.
  for (const bad of [
    { roots: [root], names: [root, 'f.txt', 'g.txt'], parent: [-1, 0, 1], dir: '100' },
    { roots: ['rel'], names: ['rel', 'a'], parent: [-1, 0], dir: '10' },
    { roots: [root], names: [root, 'a'], parent: [-1, 5], dir: '10' },
    { roots: [root], names: [root, 'a'], parent: [-1, 0.5], dir: '10' },
    { roots: [root], names: [root, 'a/b'], parent: [-1, 0], dir: '10' },
    { roots: [root], names: [root, '..'], parent: [-1, 0], dir: '11' },
  ]) assert.throws(() => NameIndex.deserialize(saved(bad)), /index-corrupt/, JSON.stringify(bad));
});
