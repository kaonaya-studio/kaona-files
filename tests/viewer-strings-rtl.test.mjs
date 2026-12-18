import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { viewerString, themeShortLabel } from '../src/i18n/viewerStrings.ts';

const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');
const LANGS = ['en', 'fr', 'es', 'de', 'it', 'pt', 'nl', 'pl', 'tr', 'ru', 'ar', 'sv', 'ja', 'ko', 'zh'];
const KEYS = ['continuous', 'onePage', 'twoPages', 'splitView', 'excerpt', 'pagesTab', 'notesTab', 'pageN', 'fullName', 'snippets', 'themeNormal'];

test('les libellés du document existent dans les 15 langues, placeholders conservés', () => {
  for (const lang of LANGS) {
    for (const k of KEYS) assert.ok(viewerString(lang, k).length > 0, `${lang}.${k}`);
    assert.match(viewerString(lang, 'pagesTab', { count: 3 }), /3/, lang);
    assert.match(viewerString(lang, 'pageN', { n: 7 }), /7/, lang);
    assert.match(viewerString(lang, 'snippets'), /\{date\}.*\{city\}/, lang);
  }
  assert.equal(viewerString('de', 'continuous'), 'Fortlaufend');
  assert.equal(themeShortLabel('de', 'normal', 'Clair'), 'Hell');
  assert.equal(themeShortLabel('de', 'oled-black', 'OLED'), 'OLED');
});

test('les icônes directionnelles sont retournées en arabe et le texte suit le sens de lecture', () => {
  assert.match(read('src/index.css'), /\[dir="rtl"\] \.rtl-flip \{\s*transform: scaleX\(-1\)/);
  const app = read('src/App.tsx');
  assert.match(app, /<ChevronLeft className="rtl-flip /);
  assert.doesNotMatch(app, /\btext-left\b/);
  assert.doesNotMatch(read('src/components/WelcomeHub.tsx'), /\btext-left\b/);
});

test('Anti-usurpation signale une cible de taille manquée au lieu de « Garanti »', () => {
  const modal = read('src/components/AntiUsurpationModal.tsx');
  assert.match(modal, /targetReached === false/);
  assert.match(modal, /Meilleur résultat, au-dessus de/);
  assert.match(read('src/utils/antiUsurpationEngine.ts'), /targetReached = opt\.achievedBytes <= opt\.targetBytes/);
});
