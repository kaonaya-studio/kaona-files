import test from 'node:test';
import assert from 'node:assert/strict';
import {
  buildBreadcrumb,
  filterEntries,
  findRootFor,
  isSameOrInside,
  nextSelection,
  parentPath,
  sortEntries,
} from '../src/utils/libraryModel.ts';
import { LIBRARY_STRINGS, LIBRARY_STRING_KEYS } from '../src/i18n/libraryStrings.ts';

const e = (name, extra = {}) => ({
  name,
  path: `C:\\x\\${name}`,
  isDirectory: false,
  ext: name.includes('.') ? name.split('.').pop() : '',
  ...extra,
});

test('tri : dossiers toujours en tête, ordre naturel, par taille', () => {
  const list = [e('b10.pdf', { size: 5 }), e('Zed', { isDirectory: true, ext: '' }), e('b9.pdf', { size: 50 })];
  assert.deepEqual(sortEntries(list, 'name').map((x) => x.name), ['Zed', 'b9.pdf', 'b10.pdf']);
  assert.deepEqual(sortEntries(list, 'size', true).map((x) => x.name), ['Zed', 'b9.pdf', 'b10.pdf']);
  assert.deepEqual(sortEntries(list, 'size').map((x) => x.name), ['Zed', 'b10.pdf', 'b9.pdf']);
});

test('filtre : tous les mots, sans accents', () => {
  const list = [e('Été à la plage.jpg'), e('Hiver.jpg')];
  assert.deepEqual(filterEntries(list, 'ete PLAGE').map((x) => x.name), ['Été à la plage.jpg']);
  assert.equal(filterEntries(list, '  ').length, 2);
});

test('racines et fil d\'Ariane (Windows)', () => {
  const roots = [
    { id: 'home', kind: 'home', path: 'C:\\Users\\demo' },
    { id: 'drive:C', kind: 'drive', name: 'C:', path: 'C:\\' },
    { id: 'drive:E', kind: 'drive', name: 'E:', path: 'E:\\' },
  ];
  const dir = 'C:\\Users\\demo\\Music\\Albums';
  const root = findRootFor(dir, roots);
  assert.equal(root.id, 'home');
  assert.deepEqual(
    buildBreadcrumb(dir, root, 'Home').map((c) => c.label),
    ['Home', 'Music', 'Albums']
  );
  assert.equal(buildBreadcrumb(dir, root, 'Home')[2].path, dir);
  assert.equal(findRootFor('E:\\Data', roots).id, 'drive:E');
  assert.deepEqual(buildBreadcrumb('E:\\Data', findRootFor('E:\\Data', roots), 'E:').map((c) => c.path), ['E:\\', 'E:\\Data']);
  assert.equal(parentPath('E:\\Data', roots[2]), 'E:\\');
  assert.equal(parentPath('E:\\', roots[2]), null);
  assert.equal(parentPath('C:\\Users\\demo', roots[0]), null);
  assert.equal(isSameOrInside('C:\\Users\\demo2', 'C:\\Users\\demo'), false);
  assert.equal(isSameOrInside('c:\\users\\DEMO\\a', 'C:\\Users\\demo'), true);
});

test('racines et fil d\'Ariane (macOS / Linux)', () => {
  const roots = [
    { id: 'home', kind: 'home', path: '/Users/demo' },
    { id: 'drive:/', kind: 'drive', name: '/', path: '/' },
  ];
  assert.equal(findRootFor('/Users/demo/Documents', roots).id, 'home');
  assert.equal(findRootFor('/opt/x', roots).id, 'drive:/');
  assert.equal(parentPath('/opt', roots[1]), '/');
  assert.equal(parentPath('/', roots[1]), null);
  assert.deepEqual(buildBreadcrumb('/opt/x', roots[1], '/').map((c) => c.path), ['/', '/opt', '/opt/x']);
});

test('sélection : clic, Ctrl, Maj', () => {
  const order = ['a', 'b', 'c', 'd'];
  let s = nextSelection(order, new Set(), null, 'b', { toggle: false, range: false });
  assert.deepEqual([...s.selection], ['b']);
  s = nextSelection(order, s.selection, s.anchor, 'd', { toggle: false, range: true });
  assert.deepEqual([...s.selection], ['b', 'c', 'd']);
  s = nextSelection(order, s.selection, s.anchor, 'c', { toggle: true, range: false });
  assert.deepEqual([...s.selection].sort(), ['b', 'd']);
});

test('les 15 langues ont toutes les chaînes de la Library', () => {
  const langs = Object.keys(LIBRARY_STRINGS);
  assert.equal(langs.length, 15);
  for (const lang of langs) {
    const missing = LIBRARY_STRING_KEYS.filter((k) => !LIBRARY_STRINGS[lang][k]);
    assert.deepEqual(missing, [], `${lang} : ${missing.join(', ')}`);
  }
});
