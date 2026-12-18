// Gardes du processus principal et câblage associé.
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const { createPairingThrottle, isUrlArgument, purgeZipTempDirs } = require('../electron/local-guards.cjs');
const read = (p) => fs.readFileSync(new URL(`../${p}`, import.meta.url), 'utf8');

test('une URL en argument n’est jamais lue comme un chemin', () => {
  for (const url of ['kaona-pdf://a/..\\..\\x.pdf', 'KAONA-PDF:x.pdf', 'file:///c:/x.pdf', 'https://exemple.test/x.pdf']) {
    assert.equal(isUrlArgument(url), true, url);
  }
  for (const file of ['C:\\Users\\a\\x.pdf', 'c:/x.pdf', '/home/a/notes:v2.pdf', 'x.pdf', '.\\x.pdf', '']) {
    assert.equal(isUrlArgument(file), false, file);
  }
  assert.match(read('electron/main.cjs'), /if \(!arg \|\| arg\.startsWith\('-'\) \|\| isUrlArgument\(arg\)\) continue;/);
});

test('après un refus, 10 minutes de silence ; au troisième, jusqu’au redémarrage', () => {
  let t = 0;
  const throttle = createPairingThrottle({ now: () => t });
  assert.equal(throttle.allows('a'), true);
  throttle.refuse('a');
  assert.equal(throttle.allows('a'), false);
  assert.equal(throttle.allows('b'), true, 'une autre extension n’est pas bloquée');
  t += 10 * 60 * 1000;
  assert.equal(throttle.allows('a'), true);
  throttle.refuse('a');
  t += 10 * 60 * 1000;
  throttle.refuse('a');
  t += 24 * 60 * 60 * 1000;
  assert.equal(throttle.allows('a'), false);
});

test('changer d’origine ne contourne pas la limite', () => {
  let t = 0;
  const throttle = createPairingThrottle({ now: () => t });
  for (let i = 0; i < 6; i += 1) throttle.refuse(`forge-${i}`);
  assert.equal(throttle.allows('neuve'), false);
  t += 10 * 60 * 1000;
  assert.equal(throttle.allows('neuve'), true);
});

test('les copies temporaires d’archives sont effacées, rien d’autre', () => {
  const base = fs.mkdtempSync(path.join(os.tmpdir(), 'kaona-guards-'));
  try {
    const copy = fs.mkdtempSync(path.join(base, 'kaona-zip-'));
    fs.writeFileSync(path.join(copy, 'doc.pdf'), 'x');
    const keep = ['kaona-zip-', 'kaona-zip-mes-documents', 'autre'];
    for (const name of keep) fs.mkdirSync(path.join(base, name));
    fs.writeFileSync(path.join(base, 'kaona-zip-ABC123'), 'un fichier');
    // Un lien qui porte le bon nom ne doit pas faire effacer sa cible.
    const target = path.join(base, 'autre');
    fs.writeFileSync(path.join(target, 'garde.txt'), 'x');
    fs.symlinkSync(target, path.join(base, 'kaona-zip-LINK01'), 'junction');

    assert.equal(purgeZipTempDirs(base), 1);
    assert.equal(fs.existsSync(copy), false);
    for (const name of [...keep, 'kaona-zip-ABC123', 'kaona-zip-LINK01']) assert.ok(fs.existsSync(path.join(base, name)), name);
    assert.ok(fs.existsSync(path.join(target, 'garde.txt')));
    assert.equal(purgeZipTempDirs(path.join(base, 'absent')), 0);
  } finally {
    fs.rmSync(base, { recursive: true, force: true });
  }
});

test('câblage : appairage freiné, certificat confirmé, copies purgées, adresse d’origine non envoyée', () => {
  const main = read('electron/main.cjs');
  assert.match(main, /pairingThrottle\.allows\(origin\)/);
  assert.match(main, /pairingThrottle\.refuse\(origin\)/);
  const cert = main.slice(main.indexOf("ipcMain.handle('kaona:install-trusted-cert'"));
  assert.ok(cert.indexOf('dialog.showMessageBox') > 0 && cert.indexOf('dialog.showMessageBox') < cert.indexOf('certutil.exe'), 'confirmation avant installation');
  assert.match(main, /app\.on\('will-quit', purgeZipCopies\)/);
  assert.doesNotMatch(read('src/utils/browserExtensionBridge.ts'), /X-Kaona-Source-Url/);
  // Les extensions déjà installées envoient encore l'en-tête : le pré-contrôle CORS doit passer.
  assert.match(main, /X-Kaona-Source-Url, X-Kaona-Auth-Token/);
});

test('le coffre de signatures ne dépend plus du seul téléphone', () => {
  const modal = read('src/components/WirelessQrBridgeModal.tsx');
  assert.match(modal, /onReceiveSignature\(pendingSig\.dataUrl, pendingSig\.inkColor, pendingSig\.saveToVault\)/);
  assert.match(modal, /saveToVault: false, askedToSave: Boolean\(ev\.saveToVault\)/);
  assert.doesNotMatch(modal, /Boolean\(ev\.saveToVault\)\);/);
});

test('pdf.js : ni évaluation de code ni XFA, à chaque ouverture', () => {
  for (const file of ['src/utils/pdfEngine.ts', 'src/utils/pdfProTools.ts']) {
    const src = read(file);
    const calls = src.split('pdfjsLib.getDocument(').slice(1);
    assert.ok(calls.length, file);
    for (const call of calls) {
      const options = call.slice(0, call.indexOf('})'));
      assert.match(options, /isEvalSupported: false/, file);
      assert.match(options, /enableXfa: false/, file);
    }
  }
});
