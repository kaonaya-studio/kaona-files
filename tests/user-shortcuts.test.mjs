// User shortcuts: combo rules, conflicts, strings in every language, global registration.
import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { normaliseCombo, refusalFor, findConflict, displayCombo, comboFromEvent } from '../src/core/userShortcuts.ts';
import { SHORTCUT_STRINGS, SHORTCUT_STRING_KEYS } from '../src/i18n/shortcutStrings.ts';

const require = createRequire(import.meta.url);
const { toAccelerator, createGlobalShortcuts } = require('../electron/global-shortcuts.cjs');

const LANGS = ['en', 'fr', 'es', 'de', 'it', 'pt', 'nl', 'pl', 'tr', 'ru', 'ar', 'sv', 'ja', 'ko', 'zh'];

test('shortcut strings: 15 languages, same keys and placeholders, no empty value', () => {
  assert.deepEqual(Object.keys(SHORTCUT_STRINGS), LANGS);
  const holders = (s) => (s.match(/\{\w+\}/g) || []).sort().join();
  for (const lang of LANGS) {
    const dict = SHORTCUT_STRINGS[lang];
    assert.deepEqual(Object.keys(dict).sort(), [...SHORTCUT_STRING_KEYS].sort(), `${lang}: keys`);
    for (const key of SHORTCUT_STRING_KEYS) {
      assert.ok(dict[key].trim(), `${lang}: ${key} is empty`);
      assert.equal(holders(dict[key]), holders(SHORTCUT_STRINGS.en[key]), `${lang}: ${key} placeholders`);
    }
  }
});

test('combos are written in one canonical form', () => {
  assert.equal(normaliseCombo('ctrl + o'), 'Ctrl+O');
  assert.equal(normaliseCombo('Shift+Ctrl+k'), 'Ctrl+Shift+K');
  assert.equal(normaliseCombo('Ctrl O'), 'Ctrl+O');
  assert.equal(normaliseCombo('Cmd+Shift+2'), 'Shift+Meta+2');
  assert.equal(normaliseCombo('Ctrl+,'), 'Ctrl+,');
  assert.equal(normaliseCombo(''), null);
  assert.equal(normaliseCombo('Ctrl+Shift'), null);
});

test('events give layout-independent letters and ignore bare modifiers', () => {
  const ev = (o) => ({ ctrlKey: false, altKey: false, shiftKey: false, metaKey: false, key: '', code: '', ...o });
  assert.equal(comboFromEvent(ev({ ctrlKey: true, key: 'q', code: 'KeyA' })), 'Ctrl+A');
  assert.equal(comboFromEvent(ev({ ctrlKey: true, shiftKey: true, key: '1', code: 'Digit1' })), 'Ctrl+Shift+1');
  assert.equal(comboFromEvent(ev({ ctrlKey: true, key: 'Control', code: 'ControlLeft' })), null);
  assert.equal(comboFromEvent(ev({ key: 'PrintScreen', code: 'PrintScreen' })), 'PrintScreen');
});

test('refused combinations come with a reason', () => {
  assert.equal(refusalFor('K', false, false), 'needMod');
  assert.equal(refusalFor('F8', false, false), null);
  assert.equal(refusalFor('Ctrl+Shift+K', true, false), null);
  assert.equal(refusalFor('F8', true, false), 'needModGlobal');
  assert.equal(refusalFor('Ctrl+Alt+K', false, false), 'altGr');
  assert.equal(refusalFor('Ctrl+Alt+Left', false, false), null);
  assert.equal(refusalFor('Alt+K', false, true), 'option');
  assert.equal(refusalFor('Alt+K', false, false), null);
  assert.equal(refusalFor('Ctrl+C', false, false), 'reserved');
  assert.equal(refusalFor('Escape', false, false), 'escape');
});

test('conflicts: the app, the other Kaona apps, and other custom shortcuts', () => {
  const catalog = [
    { id: 'a', title: 'Alpha', category: 'x', shortcut: 'Ctrl+J', run() {} },
    { id: 'b', title: 'Beta', category: 'x', run() {} },
  ];
  const custom = { b: { combo: 'Ctrl+Shift+U', global: false } };
  assert.deepEqual(findConflict('Ctrl+J', 'b', catalog, custom), { kind: 'app', name: 'Alpha' });
  assert.equal(findConflict('Ctrl+J', 'a', catalog, custom), null);
  assert.equal(findConflict('Ctrl+O', 'b', catalog, custom)?.kind, 'app');
  assert.equal(findConflict('Ctrl+Shift+U', 'a', catalog, custom)?.kind, 'custom');
  assert.equal(findConflict('Ctrl+Shift+U', 'b', catalog, custom), null);
  assert.equal(findConflict('Shift+Meta+7', 'a', catalog, custom)?.kind, 'suite');
  assert.equal(findConflict('Ctrl+Shift+M', 'a', catalog, custom), null);
});

test('combos are shown as keys of the platform', () => {
  assert.equal(displayCombo('Ctrl+Meta+K', false), 'Ctrl+Win+K');
  assert.equal(displayCombo('Shift+Meta+2', true), 'Shift+Cmd+2');
});

test('global accelerators: strict pattern, always a modifier, never AltGr', () => {
  assert.equal(toAccelerator('Ctrl+Shift+K'), 'Control+Shift+K');
  assert.equal(toAccelerator('Meta+Space'), 'Super+Space');
  assert.equal(toAccelerator('Ctrl+Alt+Meta+F5'), 'Control+Alt+Super+F5');
  assert.equal(toAccelerator('K'), null);
  assert.equal(toAccelerator('F8'), null);
  assert.equal(toAccelerator('Ctrl+Alt+K'), null);
  assert.equal(toAccelerator('Ctrl+Ctrl+K'), null);
  assert.equal(toAccelerator('Ctrl+Shift+CommandOrControl'), null);
  assert.equal(toAccelerator('Ctrl+K; rm'), null);
  assert.equal(toAccelerator(42), null);
});

test('global registration: results per id, only the id is sent back, clear unregisters', () => {
  const live = new Map();
  const fake = {
    register(accel, cb) {
      if (accel === 'Control+Shift+T' || live.has(accel)) return false;
      live.set(accel, cb);
      return true;
    },
    unregister(accel) {
      live.delete(accel);
    },
  };
  const fired = [];
  const g = createGlobalShortcuts({ globalShortcut: fake, onFire: (id) => fired.push(id) });
  const { results } = g.apply([
    { id: 'cmd-one', combo: 'Ctrl+Shift+K' },
    { id: 'cmd-taken', combo: 'Ctrl+Shift+T' },
    { id: 'cmd-bad', combo: 'K' },
    { id: 'cmd-dup', combo: 'Ctrl+Shift+K' },
    { id: '../evil', combo: 'Ctrl+Shift+L' },
  ]);
  assert.deepEqual(results, { 'cmd-one': 'ok', 'cmd-taken': 'taken', 'cmd-bad': 'invalid', 'cmd-dup': 'invalid' });
  live.get('Control+Shift+K')();
  assert.deepEqual(fired, ['cmd-one']);
  g.apply([]);
  assert.equal(live.size, 0);
  g.apply([{ id: 'cmd-one', combo: 'Ctrl+Shift+K' }]);
  g.clear();
  assert.equal(live.size, 0);
});
