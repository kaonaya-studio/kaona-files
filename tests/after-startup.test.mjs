import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { afterStartup, STARTUP_SETTLE_MAX_MS, UPDATE_CHECK_AFTER_MS } from '../src/utils/afterStartup.ts';

const require = createRequire(import.meta.url);
const { STARTUP_SETTLE_MS } = require('../electron/kaona-account.cjs');

test('aucune tâche automatique n’attend plus de 60 s après le lancement', () => {
  assert.ok(STARTUP_SETTLE_MAX_MS <= 60 * 1000);
  for (const ms of [UPDATE_CHECK_AFTER_MS, STARTUP_SETTLE_MS]) {
    assert.ok(ms > 0 && ms <= STARTUP_SETTLE_MAX_MS, String(ms));
  }
});

test('afterStartup : jamais d’appel immédiat, délai plafonné', () => {
  let delay = -1;
  let ran = 0;
  afterStartup(() => ran++, UPDATE_CHECK_AFTER_MS, (_fn, ms) => { delay = ms; return 1; });
  assert.equal(delay, UPDATE_CHECK_AFTER_MS);
  assert.equal(ran, 0, 'aucun appel immédiat');
  afterStartup(() => {}, 10 * 60 * 1000, (_fn, ms) => { delay = ms; return 1; });
  assert.equal(delay, STARTUP_SETTLE_MAX_MS);
});

test('annuler empêche la tâche', () => {
  let cleared = null;
  const cancel = afterStartup(() => {}, 1000, () => 42, (id) => { cleared = id; });
  cancel();
  assert.equal(cleared, 42);
});

test('App.tsx passe la vérification automatique par afterStartup', () => {
  const src = readFileSync(new URL('../src/App.tsx', import.meta.url), 'utf8');
  assert.match(src, /afterStartup\(\(\) => handleCheckUpdateNow\(true\), UPDATE_CHECK_AFTER_MS\)/);
  assert.doesNotMatch(src, /if \(shouldAutoCheck\) \{\s*handleCheckUpdateNow\(true\);/);
});
