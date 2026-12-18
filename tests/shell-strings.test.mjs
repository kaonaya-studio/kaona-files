// Strings of the desktop window shell: every language has every key.
import test from 'node:test';
import assert from 'node:assert/strict';
import { SHELL_STRINGS, SHELL_STRING_KEYS } from '../src/i18n/shellStrings.ts';

const LANGS = ['en', 'fr', 'es', 'de', 'it', 'pt', 'nl', 'pl', 'tr', 'ru', 'ar', 'sv', 'ja', 'ko', 'zh'];

test('shell strings: 15 languages, same keys, no empty value', () => {
  assert.deepEqual(Object.keys(SHELL_STRINGS), LANGS);
  for (const lang of LANGS) {
    const dict = SHELL_STRINGS[lang];
    assert.deepEqual(Object.keys(dict).sort(), [...SHELL_STRING_KEYS].sort(), `${lang}: keys`);
    for (const key of SHELL_STRING_KEYS) assert.ok(dict[key].trim(), `${lang}: ${key} is empty`);
  }
});
