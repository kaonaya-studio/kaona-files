import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import { assertLinear, repeat } from './helpers/timing.mjs';

const require = createRequire(import.meta.url);
const epub = require('../electron/epub.cjs');
const { buildZip } = require('./helpers/mkzip.cjs');

const DC = 'xmlns:dc="http://purl.org/dc/elements/1.1/"';
const OPF_NS = 'xmlns:opf="http://www.idpf.org/2007/opf"';
const pkg = (meta, { manifest = '', tag = 'metadata', attrs = `${DC} ${OPF_NS}` } = {}) =>
  `<?xml version="1.0"?><package version="2.0"><${tag} ${attrs}>${meta}</${tag}><manifest>${manifest}</manifest></package>`;
const CONTAINER = (rootfiles) => `<?xml version="1.0"?><container version="1.0"><rootfiles>${rootfiles}</rootfiles></container>`;
const EVERY_FIELD = {
  title: 'T',
  authors: ['A', 'B'],
  language: 'fr',
  publisher: 'P',
  date: '2026',
  description: 'D',
  subjects: ['S'],
  series: 'Saga',
  seriesIndex: '2',
};

function book(opf, { container = CONTAINER('<rootfile full-path="OEBPS/content.opf"/>') } = {}) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'kaona-epubsec-'));
  const file = path.join(dir, 'book.epub');
  fs.writeFileSync(
    file,
    buildZip([
      { name: 'mimetype', data: Buffer.from('application/epub+zip'), method: 0 },
      { name: 'META-INF/container.xml', data: Buffer.from(container), method: 8 },
      { name: 'OEBPS/content.opf', data: Buffer.from(opf), method: 8 },
      { name: 'OEBPS/ch1.xhtml', data: Buffer.from('<html><body><p>Un.</p></body></html>'), method: 8 },
    ])
  );
  return file;
}

// ---------------------------------------------------------------------------
// Time: a package file made of one token repeated costs milliseconds
// ---------------------------------------------------------------------------

test('reading the metadata stays linear on repeated opening tokens', () => {
  const cases = {
    '<metadata> never closed': (n) => `<package>${repeat('<metadata>', n)}`,
    'many metadata names never closed': (n) => `<package>${Array.from({ length: Math.floor(n / 16) }, (_, i) => `<p${i}:metadata>`).join('')}`,
    '<dc:title> never closed': (n) => pkg(repeat('<dc:title>', n)),
    '<dc:title> closed once, then never': (n) => pkg(`<dc:title>t</dc:title>${repeat('<dc:title>', n)}`),
    'many creators': (n) => pkg(repeat('<dc:creator>a</dc:creator>', n)),
    '<meta without its >': (n) => pkg(repeat('<meta ', n)),
    'many metas': (n) => pkg(repeat('<meta name="x" content="y"/>', n)),
    'meta name without a value': (n) => pkg(`<meta ${repeat('name ', n)}/>`),
    'meta with an open quote': (n) => pkg(repeat('<meta name="', n)),
    'collections never closed': (n) => pkg(repeat('<meta property="belongs-to-collection">', n)),
    'CDATA never closed': (n) => pkg(`<dc:title>${repeat('<![CDATA[', n)}</dc:title>`),
    'CDATA closed, many': (n) => pkg(`<dc:title>${repeat('<![CDATA[a]]>', n)}</dc:title>`),
    'lone <': (n) => pkg(`<dc:description>${repeat('<', n)}</dc:description>`),
    'lone < then tags': (n) => pkg(`<dc:description>${repeat('<a ', n)}</dc:description>`),
    'comments never closed': (n) => pkg(repeat('<!--', n)),
    'closing tags without >': (n) => pkg(`<dc:title>${repeat('</dc:title ', n)}`),
    'character references': (n) => pkg(`<dc:title>${repeat('&#', n)}${repeat('&#x1', n)}${repeat('&#1', n)}</dc:title>`),
    'whitespace in a tag': (n) => pkg(`<dc:title${repeat(' ', n)}>t</dc:title>`),
    'whitespace before =': (n) => pkg(`<meta ${repeat('name   ', n)}="x"/>`),
  };
  for (const [label, make] of Object.entries(cases)) assertLinear(label, make, (opf) => epub.readFields(opf));
});

test('finding the cover and the package file stays linear', () => {
  const covers = {
    '<item without its >': (n) => pkg('', { manifest: repeat('<item ', n) }),
    'many items, cover by id': (n) => pkg('<meta name="cover" content="zzz"/>', { manifest: repeat('<item id="a" href="b"/>', n) }),
    'many cover metas': (n) => pkg(repeat('<meta name="cover" content="zzz"/>', n), { manifest: repeat('<item id="a" href="b"/>', n) }),
    'properties with an open quote': (n) => pkg('', { manifest: repeat('<item properties="', n) }),
    'almost cover-image': (n) => pkg('', { manifest: `<item properties="${repeat('cover-imag ', n)}"/>` }),
    'properties and spaces': (n) => pkg('', { manifest: `<item ${repeat('properties   ', n)}/>` }),
  };
  for (const [label, make] of Object.entries(covers)) assertLinear(`cover: ${label}`, make, (opf) => epub.coverOf(opf, 'OEBPS'));
  const containers = {
    '<rootfile without its >': (n) => CONTAINER(repeat('<rootfile ', n)),
    'rootfiles without a path': (n) => CONTAINER(repeat('<rootfile/>', n)),
    'full-path with an open quote': (n) => CONTAINER(repeat('<rootfile full-path="', n)),
  };
  for (const [label, make] of Object.entries(containers)) assertLinear(`container: ${label}`, make, (xml) => epub.rootfilePath(xml));
});

test('writing the metadata stays linear', () => {
  const cases = {
    'creators with refinements': (n) => pkg(repeat('<dc:creator id="c1">a</dc:creator><meta refines="#c1" property="role">aut</meta>', n)),
    'refinements never closed': (n) => pkg(`<dc:creator id="c1">a</dc:creator>${repeat('<meta refines="#c1">', n)}`),
    'series metas': (n) => pkg(repeat('<meta name="calibre:series" content="x"/> ', n)),
    'series metas never closed': (n) => pkg(repeat('<meta name="calibre:series">', n)),
    'series metas and blank lines': (n) => pkg(repeat('  \n\n<meta name="calibre:series_index" content="1"></meta>', n)),
    'whitespace at the end': (n) => pkg(`<dc:title>t</dc:title>${repeat(' \n', n)}`),
    'whitespace everywhere': (n) => pkg(repeat('<dc:subject>s</dc:subject>   \n   ', n)),
    'ids that look like patterns': (n) => pkg(repeat('<dc:creator id="(a+)+$">a</dc:creator><meta refines="#(a+)+$">x</meta>', n)),
    'opf prefix and spaces': (n) => pkg(repeat('xmlns:opf   ', n), { attrs: DC }),
  };
  for (const [label, make] of Object.entries(cases)) assertLinear(`write: ${label}`, make, (opf) => epub.applyPatch(opf, EVERY_FIELD));
});

test('a book whose package file is four megabytes of one tag is read and refused in a moment', async () => {
  const hostile = {
    metadata: `<package>${repeat('<metadata>', 4 * 1024 * 1024)}`,
    titles: pkg(repeat('<dc:title>', 4 * 1024 * 1024)),
    items: pkg('<dc:title>t</dc:title>', { manifest: repeat('<item ', 4 * 1024 * 1024) }),
  };
  for (const [label, opf] of Object.entries(hostile)) {
    const file = book(opf);
    const t = Date.now();
    await epub.readEpub(file).catch((err) => assert.equal(err.code, 'epub-corrupt', label));
    assert.equal(await epub.coverDataUrl(file).catch(() => null), null, label);
    await epub.writeEpub(file, { title: 'New' }).catch((err) => assert.ok(err.code, label));
    assert.ok(Date.now() - t < 4000, `${label}: ${Date.now() - t} ms`);
    assert.deepEqual(fs.readdirSync(path.dirname(file)), ['book.epub'], 'no temp file is left');
  }
  // The container too, and the size limit of the package file still holds.
  const t = Date.now();
  await assert.rejects(epub.readEpub(book(pkg(''), { container: CONTAINER(repeat('<rootfile ', 900 * 1024)) })), { code: 'epub-corrupt' });
  assert.ok(Date.now() - t < 2000);
  await assert.rejects(epub.readEpub(book(pkg(repeat('<dc:subject>s</dc:subject>', 9 * 1024 * 1024)))));
});

// ---------------------------------------------------------------------------
// Behaviour of the single-pass reader
// ---------------------------------------------------------------------------

test('comments, CDATA, quotes and case are read as XML reads them', () => {
  const f = epub.readFields(
    pkg(
      '<!-- <dc:title>Hidden</dc:title> --><dc:title  xml:lang = "fr" >  Shown  </dc:title >' +
        '<dc:creator><![CDATA[A <b>bold</b> & name]]></dc:creator><dc:creator/><DC:Creator>Second</DC:Creator>' +
        '<dc:description><p>Un <i>texte</i></p> &#233;&#xE9; &apos;x&apos; &amp;lt;</dc:description>' +
        "<meta content='Quoted' name='calibre:series'/><META NAME=\"Calibre:Series_Index\" CONTENT=\"4\"></META>"
    )
  );
  assert.equal(f.title, 'Shown');
  assert.deepEqual(f.authors, ['A bold & name', 'Second']); // tags are dropped, in CDATA too (as before)
  assert.equal(f.description, "Un texte éé 'x' &lt;");
  assert.equal(f.series, 'Quoted');
  assert.equal(f.seriesIndex, '4');
  // EPUB 3 collection when Calibre wrote nothing.
  assert.equal(epub.readFields(pkg('<meta id="s" property="belongs-to-collection">The <b>Saga</b></meta>')).series, 'The Saga');
});

test('a character reference outside Unicode is dropped instead of throwing', () => {
  const f = epub.readFields(pkg(`<dc:title>a&#1114112;b&#x110000;c&#${'9'.repeat(400)};d&#65;</dc:title>`));
  assert.equal(f.title, 'abcdA');
});

test('a package file without a closed metadata block is refused', () => {
  for (const opf of ['', '<package/>', '<package><metadata/></package>', '<package><metadata>', '<package></metadata><metadata>'])
    assert.throws(() => epub.readFields(opf), { code: 'epub-corrupt' }, opf);
  // A stray name before the real block does not hide it.
  assert.equal(epub.readFields(`<package><metadata><opf:metadata ${DC}><dc:title>T</dc:title></opf:metadata></package>`).title, 'T');
  assert.throws(() => epub.rootfilePath(CONTAINER('<rootfile media-type="x"/>')), { code: 'epub-corrupt' });
  assert.equal(epub.rootfilePath(CONTAINER("<rootfile/><ROOTFILE Full-Path='a&amp;b/c.opf'/>")), 'a&b/c.opf');
});

test('write: the ids of the book are compared as text, never used as patterns', () => {
  const opf = pkg(
    '<dc:title>T</dc:title><dc:creator id="a.b">Dot</dc:creator><meta refines="#a.b" property="role">aut</meta>' +
      '<meta refines="#aXb" property="role">edt</meta><meta refines="#a.b" property="file-as">Dot, The</meta><dc:creator id="(x">P</dc:creator>',
    { attrs: DC }
  );
  const out = epub.applyPatch(opf, { authors: ['New'] });
  assert.ok(!out.includes('refines="#a.b"'), 'the refinements of the removed creator go');
  assert.ok(out.includes('<meta refines="#aXb" property="role">edt</meta>'), 'another id that the pattern "a.b" would match stays');
  assert.deepEqual(epub.readFields(out).authors, ['New']);
  // Values with "$" are written as they are.
  assert.equal(epub.readFields(epub.applyPatch(opf, { title: '$& $1 $$ $`' })).title, '$& $1 $$ $`');
});

test('write: the opf prefix is declared once on the metadata tag, whatever its case', () => {
  for (const tag of ['metadata', 'METADATA', 'opf:Metadata']) {
    const out = epub.applyPatch(pkg('<dc:title>T</dc:title>', { tag, attrs: DC }), { authors: ['A'] });
    assert.equal(out.split('xmlns:opf=').length - 1, 1, tag);
    assert.ok(out.includes(`<${tag} xmlns:opf="http://www.idpf.org/2007/opf" ${DC}>`), tag);
    assert.deepEqual(epub.readFields(out).authors, ['A']);
  }
  // Already declared: nothing is added.
  const kept = epub.applyPatch(pkg('<dc:title>T</dc:title>'), { authors: ['A'] });
  assert.equal(kept.split('xmlns:opf').length - 1, 1);
});

test('write: self-closed and oddly spaced elements are replaced, not duplicated', () => {
  const opf = pkg('<dc:title/>\n<dc:title  xml:lang="fr" >Old</dc:title >\n<meta name="calibre:series" content="Z"></meta>\n<meta  content="9" name=\'calibre:series_index\' />');
  const out = epub.applyPatch(opf, { title: 'New', series: 'S', seriesIndex: '' });
  const f = epub.readFields(out);
  assert.equal(f.title, 'New');
  assert.equal(f.series, 'S');
  assert.equal(f.seriesIndex, '');
  assert.equal(out.split('<dc:title').length - 1, 1);
  assert.equal(out.split('calibre:series').length - 1, 1);
  assert.ok(!out.includes('</meta>'), 'the closing tag of a removed meta goes with it');
});

test('fuzz: damaged package files give fields or a typed refusal, never another error', () => {
  const seeds = [
    pkg(
      '<dc:title id="t">Le Petit Prince</dc:title><dc:creator id="c1" opf:role="aut">Antoine</dc:creator><meta refines="#c1" property="role">aut</meta>' +
        '<dc:language>fr</dc:language><dc:subject>Conte</dc:subject><dc:description><![CDATA[<p>Un aviateur…</p>]]></dc:description>' +
        '<meta name="calibre:series" content="Folio"/><meta name="cover" content="cover-img"/><!-- note -->&#233;&#x41;',
      { manifest: '<item id="cover-img" href="images/c%20over.jpg" media-type="image/jpeg"/><item id="c" properties="cover-image" href="%E9.png"/>' }
    ),
  ];
  const pieces = ['<', '>', '"', "'", '/', '&', '&#', ';', '<!--', '-->', '<![CDATA[', ']]>', '<meta ', '</meta>', '<dc:title>', '</metadata>', '%', '=', ' ', '\u0000', '\ud800'];
  let seed = 20261202;
  const rnd = (n) => ((seed = (seed * 1103515245 + 12345) & 0x7fffffff), seed % n);
  let refused = 0;
  for (let i = 0; i < 4000; i += 1) {
    let opf = seeds[0];
    for (let k = rnd(4) + 1; k > 0; k -= 1) {
      const at = rnd(opf.length);
      const piece = pieces[rnd(pieces.length)];
      opf = rnd(3) === 0 ? opf.slice(0, at) + opf.slice(at + rnd(40)) : opf.slice(0, at) + piece + opf.slice(at + rnd(2));
    }
    try {
      const fields = epub.readFields(opf);
      assert.equal(typeof fields.title, 'string');
      assert.ok(Array.isArray(fields.authors));
      epub.coverOf(opf, 'OEBPS');
      epub.readFields(epub.applyPatch(opf, EVERY_FIELD));
    } catch (err) {
      assert.ok(err instanceof epub.EpubError, `${err && err.stack}\n${opf}`);
      refused += 1;
    }
  }
  assert.ok(refused < 4000, 'most damaged files are still read');
});
