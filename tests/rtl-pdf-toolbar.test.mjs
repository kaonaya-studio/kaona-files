import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

test('le canevas PDF visible reste en ltr même quand la page est en rtl', () => {
  const src = read('src/utils/pdfEngine.ts');
  const i = src.indexOf("const ctx = canvas.getContext('2d')!;");
  assert.ok(i > 0, 'bloc de rendu introuvable');
  const block = src.slice(i, src.indexOf('pdfPage.render(', i));
  assert.match(block, /canvas\.dir = 'ltr'/);
  assert.match(block, /ctx\.direction = 'ltr'/);
});

test('la barre d\'outils du document passe à la ligne au lieu de cacher des outils', () => {
  const src = read('src/App.tsx');
  const line = src.split('\n').find((l) => l.includes('hidden md:flex k-glass-bar mx-4 mb-2'));
  assert.ok(line, 'barre d\'outils introuvable');
  assert.match(line, /flex-wrap/);
  assert.doesNotMatch(line, /overflow-x-auto/);
  assert.doesNotMatch(line, /whitespace-nowrap/);
});
