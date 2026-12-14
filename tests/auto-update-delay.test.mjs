import test from 'node:test';
import assert from 'node:assert/strict';
import { AUTO_UPDATE_CHECK_DELAY_MS, scheduleAutoUpdateCheck } from '../src/utils/autoUpdateDelay.ts';

test('la vérification automatique attend au moins 5 minutes', () => {
  assert.ok(AUTO_UPDATE_CHECK_DELAY_MS >= 5 * 60 * 1000);
  let delay = -1;
  let ran = 0;
  scheduleAutoUpdateCheck(() => ran++, (_fn, ms) => { delay = ms; return 1; });
  assert.ok(delay >= 300000);
  assert.equal(ran, 0, 'aucun appel immédiat');
});

test('annuler empêche la vérification', () => {
  let cleared = null;
  const cancel = scheduleAutoUpdateCheck(() => {}, () => 42, (id) => { cleared = id; });
  cancel();
  assert.equal(cleared, 42);
});

test("App.tsx n'appelle plus la vérification automatique en direct", async () => {
  const { readFileSync } = await import('node:fs');
  const src = readFileSync(new URL('../src/App.tsx', import.meta.url), 'utf8');
  assert.match(src, /scheduleAutoUpdateCheck/);
  assert.doesNotMatch(src, /if \(shouldAutoCheck\) \{\s*handleCheckUpdateNow\(true\);/);
});
