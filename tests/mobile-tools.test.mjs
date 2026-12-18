import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { sha256Hex, bytesToHex, extractSha256, compareSha256 } from '../src/utils/fileHash.ts';
import { MOBILE_STRINGS, MOBILE_STRING_KEYS, mobileString } from '../src/i18n/mobileStrings.ts';

test('SHA-256 : identique à node:crypto, y compris pour une vue au milieu d’un tampon', async () => {
  const big = new Uint8Array(300_000);
  for (let i = 0; i < big.length; i++) big[i] = (i * 31 + 7) & 0xff;
  const expected = createHash('sha256').update(big).digest('hex');
  assert.equal(await sha256Hex(big), expected);

  const view = big.subarray(1000, 2000);
  assert.equal(await sha256Hex(view), createHash('sha256').update(view).digest('hex'));
  assert.equal(
    await sha256Hex(new Uint8Array(0)),
    'e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855'
  );
});

test('bytesToHex garde les zéros de tête', () => {
  assert.equal(bytesToHex(new Uint8Array([0, 1, 0xab, 0xff])), '0001abff');
});

test('comparaison d’empreintes : sur l’appareil, tolère les formats courants', () => {
  const h = 'ab'.repeat(32);
  assert.equal(compareSha256('', h), 'empty');
  assert.equal(compareSha256('   ', h), 'empty');
  assert.equal(compareSha256(h.toUpperCase(), h), 'match');
  assert.equal(compareSha256(`  ${h}\n`, h), 'match');
  assert.equal(compareSha256(`SHA256: ${h}`, h), 'match');
  assert.equal(compareSha256(`${h}  setup.exe`, h), 'match');
  assert.equal(compareSha256('cd'.repeat(32), h), 'mismatch');
  for (const bad of ['abc', 'g'.repeat(64), 'a'.repeat(63), 'a'.repeat(65)]) {
    assert.equal(compareSha256(bad, h), 'invalid', bad);
    assert.equal(extractSha256(bad), null, bad);
  }
});

test('textes mobiles : 15 langues, toutes les clés, mêmes variables', () => {
  const langs = Object.keys(MOBILE_STRINGS);
  assert.equal(langs.length, 15);
  const vars = (s) => (s.match(/\{\w+\}/g) || []).sort().join(',');
  for (const lang of langs) {
    for (const key of MOBILE_STRING_KEYS) {
      const value = MOBILE_STRINGS[lang][key];
      assert.equal(typeof value, 'string', `${lang}.${key}`);
      assert.ok(value.trim().length > 0, `${lang}.${key} vide`);
      assert.equal(vars(value), vars(MOBILE_STRINGS.en[key]), `${lang}.${key} variables`);
    }
  }
  assert.equal(mobileString('fr', 'hashTooLarge', { max: '512 Mo' }).includes('512 Mo'), true);
});
