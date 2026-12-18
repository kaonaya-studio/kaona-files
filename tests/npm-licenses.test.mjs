// The web build (dist/: browser extension, iOS and Android apps, desktop package) carries the licence
// texts of the npm packages compiled into it: licenses/npm/THIRD-PARTY-npm.txt (scripts/npm-licenses.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import fs from 'node:fs';
import { NPM_NOTICES_FILE, packageDirOf, collectPackages, renderNotices, readTexts, sourceNotices, addEmbedded } from '../scripts/npm-licenses.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const nodeModules = path.join(root, 'node_modules');
const EXPECTED = ['pdf-lib', 'pako', 'node-forge', 'qrcode', 'pdfjs-dist', 'react', 'lucide-react'];

test('module id → package folder', () => {
  assert.equal(packageDirOf('/home/user/app/node_modules/pako/lib/deflate.js?commonjs-exports'), '/home/user/app/node_modules/pako');
  assert.equal(packageDirOf('app\\node_modules\\@pdf-lib\\fontkit\\dist\\fontkit.es.js'), 'app/node_modules/@pdf-lib/fontkit');
  assert.equal(packageDirOf('/app/node_modules/a/node_modules/b/index.js'), '/app/node_modules/a/node_modules/b');
  assert.equal(packageDirOf('/app/src/main.tsx'), null);
  assert.equal(packageDirOf('\0vite/preload-helper.js'), null);
});

test('licence texts read from node_modules, word for word', () => {
  const ids = EXPECTED.map((name) => path.join(nodeModules, name, 'package.json'));
  const packages = collectPackages(ids, { nodeModules }).filter((p) => !p.bundledIn);
  assert.deepEqual(packages.map((p) => p.name).sort(), [...EXPECTED].sort());
  for (const p of packages) assert.ok(p.texts.length > 0 && p.texts.every((t) => t.text.length > 100), `${p.name} : pas de texte de licence`);
  const text = renderNotices(packages, 'Test');
  for (const p of packages) assert.ok(text.includes(p.texts[0].text), p.name);
});

test('libraries built into a package: every text folder of vendor/npm-licenses/embedded.json exists', () => {
  const dir = path.join(root, 'vendor', 'npm-licenses');
  const table = JSON.parse(fs.readFileSync(path.join(dir, 'embedded.json'), 'utf8'));
  for (const [parent, entry] of Object.entries(table)) {
    assert.ok(entry.file && entry.version && entry.versions && entry.packages.length, parent);
    const installed = JSON.parse(fs.readFileSync(path.join(nodeModules, parent, 'package.json'), 'utf8')).version;
    assert.equal(entry.version, installed, `${parent} : embedded.json décrit une autre version`);
    for (const e of [...entry.packages, ...(entry.own ? [entry.own] : [])]) {
      if (!e.dir) continue;
      assert.ok(readTexts(path.join(dir, e.dir)).length > 0, `${parent} : ${e.dir} sans texte`);
    }
  }
});

test('copyright comments of the source files, without their markers', () => {
  const source = [
    '/* Copyright 2013 Example Inc. All Rights Reserved.',
    '',
    '   Licensed under the Apache License, Version 2.0 */',
    'var a = 1; /* not a notice */',
    '  // Copyright Example contributors.',
    '  //',
    '  // Permission is hereby granted, free of charge.',
    'var b = 2; // the Copyright field of a font',
  ].join('\n');
  assert.deepEqual(sourceNotices(source), [
    'Copyright 2013 Example Inc. All Rights Reserved.\n\n   Licensed under the Apache License, Version 2.0',
    'Copyright Example contributors.\n\nPermission is hereby granted, free of charge.',
  ]);
});

test('a package whose bundled libraries were described for another version stops the build', () => {
  const byKey = new Map([['jszip@0.0.1', { name: 'jszip', version: '0.0.1', texts: [], notices: [] }]]);
  assert.throws(() => addEmbedded(byKey), /jszip 0\.0\.1 installé/);
});

test(`the production build emits ${NPM_NOTICES_FILE} with the bundled packages`, { timeout: 300_000 }, async () => {
  const { build } = await import('vite');
  const result = await build({
    root,
    configFile: path.join(root, 'vite.config.ts'),
    logLevel: 'silent',
    build: { write: false },
  });
  const outputs = (Array.isArray(result) ? result : [result]).flatMap((r) => r.output);
  const asset = outputs.find((o) => o.fileName === NPM_NOTICES_FILE);
  assert.ok(asset, `${NPM_NOTICES_FILE} absent du build`);
  const text = String(asset.source);
  for (const name of EXPECTED) {
    assert.match(text, new RegExp(`^- ${name.replace(/[.*+?^${}()|[\]\\/]/g, '\\$&')} \\d`, 'm'), `${name} absent de la liste`);
  }
  assert.doesNotMatch(text, /^- kaona-pdf /m, "le code de l'appli n'est pas un paquet tiers");
  // Libraries built into jszip, fontkit and the pdf.js worker; helpers of esbuild and Rollup.
  for (const name of ['lie', 'deep-equal', 'OpenJPEG', 'esbuild', 'rollup']) assert.match(text, new RegExp(`^- ${name} `, 'm'), name);
  assert.match(text, /Copyright \(c\) 2014-present Devon Govett/, 'texte de fontkit');
  for (const name of ['iconv-lite', 'safer-buffer', 'process-es6']) assert.match(text, new RegExp(`^- ${name} `, 'm'), name);
  // Notices kept in the source files: code node-forge, pdf-lib and fontkit took from other projects.
  for (const notice of ['Tom Wu', 'Kenji Urushima', 'base-x contributors', 'Copyright 2013 Google Inc.', 'Copyright Joyent, Inc.', 'Mozilla Foundation']) {
    assert.ok(text.includes(notice), notice);
  }
});
