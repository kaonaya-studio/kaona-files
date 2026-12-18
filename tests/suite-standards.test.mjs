// Standards transverses de la suite Kaona : 15 langues complètes
// et signalement de bug vers le relais Kaona.
import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  SUPPORTED_LANGUAGES,
  TRANSLATION_DICTIONARIES,
  resolveLanguageSelection,
} from '../src/i18n/translations.ts';

const LANGS = ['en', 'fr', 'es', 'de', 'it', 'pt', 'nl', 'pl', 'tr', 'ru', 'ar', 'sv', 'ja', 'ko', 'zh'];
const placeholders = (s) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();
const read = (p) => readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

test('les 15 langues officielles sont déclarées, arabe en RTL', () => {
  assert.deepEqual(SUPPORTED_LANGUAGES.map((l) => l.code), LANGS);
  assert.deepEqual(Object.keys(TRANSLATION_DICTIONARIES), LANGS);
  assert.equal(SUPPORTED_LANGUAGES.find((l) => l.code === 'ar').dir, 'rtl');
});

test('translations.ts : mêmes clés et mêmes variables que l’anglais dans chaque langue', () => {
  const en = TRANSLATION_DICTIONARIES.en;
  for (const lang of LANGS) {
    const dict = TRANSLATION_DICTIONARIES[lang];
    // `undefined` seulement : une chaîne vide est voulue quand l'anglais l'est aussi.
    assert.deepEqual(Object.keys(en).filter((k) => dict[k] === undefined || (!dict[k] && en[k])), [], `${lang} : clés manquantes`);
    assert.deepEqual(Object.keys(dict).filter((k) => !(k in en)), [], `${lang} : clés en trop`);
    for (const [key, value] of Object.entries(en)) {
      assert.deepEqual(placeholders(dict[key]), placeholders(value), `${lang} : variables de ${key}`);
    }
  }
});

test('détection de la langue du système, choix explicite prioritaire, repli en', () => {
  assert.equal(resolveLanguageSelection('auto', { preferredLanguages: ['pt-BR'] }).effectiveLanguage, 'pt');
  assert.equal(resolveLanguageSelection('ja', { preferredLanguages: ['de-DE'] }).effectiveLanguage, 'ja');
  assert.equal(resolveLanguageSelection('auto', { installerLanguage: '1031' }).effectiveLanguage, 'de');
  Object.defineProperty(globalThis, 'navigator', { value: { languages: ['xx-XX'] }, configurable: true });
  assert.equal(resolveLanguageSelection('auto').effectiveLanguage, 'en');
});

test('langue persistée sous kaona:locale', () => {
  assert.match(read('src/i18n/I18nContext.tsx'), /LANG_STORAGE_KEY = 'kaona:locale'/);
});

test('signalement de bug : relais Kaona seul, identifiant kaona-files', () => {
  const modal = read('src/components/BugReportModal.tsx');
  assert.match(modal, /SERVICES\.bugRelay/);
  assert.doesNotMatch(modal, /https?:\/\//);
  assert.match(modal, /app: 'kaona-files',/);
  assert.doesNotMatch(modal, /discord(app)?\.com\/api\/webhooks/i);
});
