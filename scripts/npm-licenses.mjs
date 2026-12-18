// The licence texts of the npm packages compiled into the web build (dist/). Minification drops most
// of their copyright notices, so the build writes them out in full: dist/licenses/npm/THIRD-PARTY-npm.txt,
// which the browser extension, the iOS and Android apps and the desktop package carry with the rest of
// dist/. The list comes from the modules Rollup actually kept in the bundle, the texts from the LICENSE
// (or COPYING, NOTICE…) files each package ships in node_modules, word for word, and from the copyright
// comments of its bundled source files.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const NPM_NOTICES_FILE = 'licenses/npm/THIRD-PARTY-npm.txt';

// Code that bundler plugins write into the output under a virtual module id (\0…), not a node_modules path.
const VIRTUAL_PACKAGES = [
  [/^\0vite\//, 'vite'],
  [/^\0commonjsHelpers\.js$/, 'vite'],
];

// Packages whose output lands in the bundle without being a module of its graph: Tailwind writes its
// base styles (preflight) into the generated CSS, esbuild and Rollup their helpers into the chunks.
export const ALWAYS_SHIPPED = ['tailwindcss', 'esbuild', 'rollup'];

// Packages that ship a file built from other libraries (vendor/npm-licenses/embedded.json): when one of
// them is in the bundle, those libraries are listed too, with the texts kept in vendor/npm-licenses/.
const EMBEDDED_DIR = fileURLToPath(new URL('../vendor/npm-licenses/', import.meta.url));

// LICENSE, LICENSE.md, license, COPYING, NOTICE, CopyrightNotice.txt…, never code or package metadata.
const LICENSE_FILE = /^(licen[cs]e|copying|notice|copyright|patents)/i;
const NOT_A_TEXT = /\.(c?js|mjs|ts|json|map|spdx)$/i;

function cleanId(id) {
  return id.replace(/[?#].*$/, '').replace(/\\/g, '/');
}

/** The root folder of the node_modules package a module id belongs to, or null for the app's own code. */
export function packageDirOf(id) {
  const file = cleanId(id);
  const at = file.lastIndexOf('/node_modules/');
  if (at < 0) return null;
  const rest = file.slice(at + '/node_modules/'.length).split('/');
  const parts = rest[0].startsWith('@') ? rest.slice(0, 2) : rest.slice(0, 1);
  if (!parts.length || parts.some((p) => !p)) return null;
  return file.slice(0, at) + '/node_modules/' + parts.join('/');
}

/** The package folder in `nodeModules` that ships a virtual module id, or null. */
export function virtualPackageDir(id, nodeModules) {
  for (const [pattern, name] of VIRTUAL_PACKAGES) {
    if (pattern.test(id)) return path.join(nodeModules, name).replace(/\\/g, '/');
  }
  return null;
}

/** name, version, licence field, homepage and licence texts of one installed package. */
export function readTexts(dir) {
  return fs
    .readdirSync(dir, { withFileTypes: true })
    .filter((entry) => entry.isFile() && LICENSE_FILE.test(entry.name) && !NOT_A_TEXT.test(entry.name))
    .map((entry) => entry.name)
    .sort()
    .map((name) => ({ name, text: fs.readFileSync(path.join(dir, name), 'utf8').replace(/\r\n?/g, '\n').trimEnd() }));
}

export function readPackage(dir) {
  const pkg = JSON.parse(fs.readFileSync(path.join(dir, 'package.json'), 'utf8'));
  const license =
    typeof pkg.license === 'string'
      ? pkg.license
      : pkg.license?.type ?? (Array.isArray(pkg.licenses) ? pkg.licenses.map((l) => l.type ?? l).join(' OR ') : '');
  const repo = typeof pkg.repository === 'string' ? pkg.repository : pkg.repository?.url;
  const person = (p) => (typeof p === 'string' ? p.replace(/\s*[<(].*$/, '') : p?.name ?? '');
  const authors = [pkg.author, ...(Array.isArray(pkg.contributors) ? pkg.contributors : [])].map(person).filter(Boolean);
  const texts = readTexts(dir);
  return {
    name: pkg.name,
    version: pkg.version,
    license: license || 'UNKNOWN',
    homepage: pkg.homepage || repo || '',
    authors,
    texts,
  };
}

// A comment that carries a copyright or licence notice: code a package copied from another project
// keeps that notice in its source file, not in the package's LICENSE, and minification drops it.
const NOTICE_COMMENT = /^\s*copyright\b|\(c\)\s*\d{4}|©|all rights reserved|licensed under|permission is hereby granted|@license/im;

const squash = (text) => text.replace(/\s+/g, ' ').trim();

/** The copyright and licence comments of one source file, without their comment markers, in order. */
export function sourceNotices(source) {
  const found = [];
  const re = /\/\*[\s\S]*?\*\/|(?:^[ \t]*\/\/.*(?:\r?\n|$))+/gm;
  for (const [comment] of source.matchAll(re)) {
    const lines = comment.startsWith('/*')
      ? comment.replace(/^\/\*+!?/, '').replace(/\*+\/$/, '').split(/\r?\n/).map((l) => l.replace(/^\s*\* ?/, ''))
      : comment.split(/\r?\n/).map((l) => l.replace(/^\s*\/\/ ?/, ''));
    const text = lines.map((l) => l.trimEnd()).join('\n').trim();
    if (NOTICE_COMMENT.test(text)) found.push(text);
  }
  return found;
}

/** The notices of a package's bundled files that its licence texts do not already contain. */
function packageNotices(files, texts) {
  const known = texts.map((t) => squash(t.text));
  const seen = new Set();
  const notices = [];
  for (const file of [...files].sort()) {
    let source;
    try {
      source = fs.readFileSync(file, 'utf8');
    } catch {
      continue;
    }
    for (const text of sourceNotices(source)) {
      const key = squash(text);
      if (seen.has(key) || known.some((k) => k.includes(key))) continue;
      seen.add(key);
      notices.push(text);
    }
  }
  return notices;
}

/** The packages behind a list of module ids, one entry per name@version, sorted by name. */
export function collectPackages(ids, { nodeModules, extra = [] } = {}) {
  const files = new Map(); // package folder → its bundled source files
  const filesOf = (dir) => files.get(dir) ?? files.set(dir, new Set()).get(dir);
  for (const id of ids) {
    const dir = packageDirOf(id);
    if (dir) {
      const file = cleanId(id);
      const sources = filesOf(dir);
      if (!file.startsWith('\0')) sources.add(file);
      continue;
    }
    const virtual = nodeModules ? virtualPackageDir(id, nodeModules) : null;
    if (virtual) filesOf(virtual);
  }
  for (const name of extra) if (nodeModules) filesOf(path.join(nodeModules, name).replace(/\\/g, '/'));
  const byKey = new Map();
  for (const [dir, sources] of files) {
    if (!fs.existsSync(path.join(dir, 'package.json'))) continue;
    const pkg = readPackage(dir);
    const key = `${pkg.name}@${pkg.version}`;
    const known = byKey.get(key);
    if (known) {
      known.notices = [...new Set([...known.notices, ...packageNotices(sources, known.texts)])];
      continue;
    }
    pkg.notices = packageNotices(sources, pkg.texts);
    byKey.set(key, pkg);
  }
  addEmbedded(byKey);
  return [...byKey.values()].sort((a, b) => (a.name === b.name ? a.version.localeCompare(b.version) : a.name < b.name ? -1 : 1));
}

/** Adds the libraries built into the listed packages (vendor/npm-licenses/embedded.json). */
export function addEmbedded(byKey, dir = EMBEDDED_DIR) {
  const table = JSON.parse(fs.readFileSync(path.join(dir, 'embedded.json'), 'utf8'));
  for (const parent of [...byKey.values()]) {
    const entry = table[parent.name];
    if (!entry) continue;
    if (entry.version !== parent.version) {
      throw new Error(
        `Licences npm : ${parent.name} ${parent.version} installé, vendor/npm-licenses/embedded.json décrit la ${entry.version}. ` +
          'Revoir les bibliothèques regroupées dans cette version, puis la version de l\'entrée.',
      );
    }
    if (entry.own && !parent.texts.length) {
      parent.texts = readTexts(path.join(dir, entry.own.dir));
      parent.note = entry.own.note;
    }
    for (const e of entry.packages) {
      const key = `${e.name}@${e.version}`;
      if (byKey.has(key)) continue;
      byKey.set(key, {
        name: e.name,
        version: e.version,
        license: e.license,
        homepage: '',
        authors: [],
        texts: e.dir ? readTexts(path.join(dir, e.dir)) : [],
        notices: [],
        note: e.note,
        bundledIn: `${parent.name} (${entry.file}) ; versions : ${entry.versions}`,
      });
    }
  }
}

/** The text file shipped in dist/. */
export function renderNotices(packages, appName) {
  const rule = '='.repeat(78);
  const out = [
    `${appName} : licences des paquets npm compilés dans l'application`,
    `${appName}: licences of the npm packages compiled into the application`,
    '',
    "Généré à la construction, à partir des modules gardés dans le bundle et des fichiers de licence de chaque paquet.",
    'Generated at build time from the modules kept in the bundle and the licence files each package ships.',
    '',
    ...packages.map((p) => `- ${p.name} ${p.version} — ${p.license}${p.bundledIn ? ` (${p.bundledIn.split(' ')[0]})` : ''}`),
    '',
  ];
  for (const p of packages) {
    out.push(rule, `${p.name} ${p.version}`, `License: ${p.license}`);
    if (p.homepage) out.push(`Source: ${p.homepage}`);
    if (p.bundledIn) out.push(`Regroupé dans / Bundled in: ${p.bundledIn}`);
    out.push(rule, '');
    if (p.note) out.push(p.note, '');
    if (!p.texts.length) {
      out.push(`(Aucun fichier de licence dans le paquet ; licence déclarée dans son package.json : ${p.license}.)`);
      out.push(`(No licence file in the package; licence declared in its package.json: ${p.license}.)`);
      if (p.authors.length) out.push(`Auteurs / Authors: ${p.authors.join(', ')}`);
      out.push('');
    }
    for (const t of p.texts) {
      if (p.texts.length > 1) out.push(`--- ${t.name} ---`, '');
      out.push(t.text, '');
    }
    if (p.notices?.length) {
      out.push('--- Mentions dans le code source / Notices in the source code ---', '');
      for (const n of p.notices) out.push(n, '');
    }
  }
  return out.join('\n');
}

/**
 * Vite plugin: emits NPM_NOTICES_FILE in every build. `required` names packages the bundle must
 * contain; the build stops if one of them is missing from the list (a moved import, a renamed package).
 */
export function npmLicenses({ appName, nodeModules, required = [] }) {
  return {
    name: 'kaona-npm-licenses',
    apply: 'build',
    generateBundle(_options, bundle) {
      const ids = new Set();
      for (const id of this.getModuleIds()) {
        if (this.getModuleInfo(id)?.isIncluded) ids.add(id);
      }
      // Rendered chunk modules too: Vite's CSS and asset modules can be dropped from the JS graph
      // once their output is extracted.
      for (const file of Object.values(bundle)) {
        if (file.type === 'chunk') for (const id of Object.keys(file.modules)) ids.add(id);
      }
      const packages = collectPackages(ids, { nodeModules, extra: ALWAYS_SHIPPED });
      const names = new Set(packages.map((p) => p.name));
      const missing = required.filter((name) => !names.has(name));
      if (missing.length) this.error(`Licences npm : paquets attendus absents du bundle : ${missing.join(', ')}`);
      this.emitFile({ type: 'asset', fileName: NPM_NOTICES_FILE, source: renderNotices(packages, appName) });
    },
  };
}
