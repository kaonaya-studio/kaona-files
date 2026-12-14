import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

const require = createRequire(import.meta.url);
const zip = require('../electron/zip.cjs');
const { readEpub, writeEpub, coverDataUrl } = require('../electron/epub.cjs');

const JPEG = Buffer.from('ffd8ffe000104a46494600010100000100010000ffd9', 'hex');
const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d4944415478da63f8ffff3f0005fe02fea7d7a8a60000000049454e44ae426082', 'hex');

async function makeEpub(opfMetadata, { epub3 = false } = {}) {
  const root = fs.mkdtempSync(path.join(os.tmpdir(), 'kaona-epub-'));
  const src = path.join(root, 'src');
  fs.mkdirSync(path.join(src, 'META-INF'), { recursive: true });
  fs.mkdirSync(path.join(src, 'OEBPS'), { recursive: true });
  fs.writeFileSync(path.join(src, 'mimetype'), 'application/epub+zip');
  fs.writeFileSync(
    path.join(src, 'META-INF', 'container.xml'),
    '<?xml version="1.0"?><container version="1.0" xmlns="urn:oasis:names:tc:opendocument:xmlns:container"><rootfiles><rootfile full-path="OEBPS/content.opf" media-type="application/oebps-package+xml"/></rootfiles></container>'
  );
  const coverItem = epub3
    ? '<item id="c" href="images/cover.jpg" media-type="image/jpeg" properties="cover-image"/>'
    : '<item id="cover-img" href="images/cover.jpg" media-type="image/jpeg"/>';
  fs.writeFileSync(
    path.join(src, 'OEBPS', 'content.opf'),
    `<?xml version="1.0" encoding="UTF-8"?><package xmlns="http://www.idpf.org/2007/opf" version="${epub3 ? '3.0' : '2.0'}" unique-identifier="id">` +
      `<metadata xmlns:dc="http://purl.org/dc/elements/1.1/"${epub3 ? '' : ' xmlns:opf="http://www.idpf.org/2007/opf"'}>${opfMetadata}${epub3 ? '' : '<meta name="cover" content="cover-img"/>'}</metadata>` +
      `<manifest>${coverItem}<item id="ch1" href="ch1.xhtml" media-type="application/xhtml+xml"/></manifest><spine><itemref idref="ch1"/></spine></package>`
  );
  fs.mkdirSync(path.join(src, 'OEBPS', 'images'));
  fs.writeFileSync(path.join(src, 'OEBPS', 'images', 'cover.jpg'), JPEG);
  fs.writeFileSync(path.join(src, 'OEBPS', 'ch1.xhtml'), '<html><body><p>' + 'Chapitre un. '.repeat(200) + '</p></body></html>');
  // Build the book (mimetype compressed and not first on purpose), then make it a proper EPUB.
  const rough = path.join(root, 'rough.zip');
  await zip.createZip(rough, ['META-INF', 'OEBPS', 'mimetype'].map((n) => path.join(src, n)));
  const book = path.join(root, 'Livre été.epub');
  await zip.rewriteZip(rough, book, { first: 'mimetype' });
  return { root, book };
}

test('rewriteZip puts mimetype first, stored, and copies the other entries as they were', async () => {
  const { book } = await makeEpub('<dc:title>T</dc:title>');
  const entries = await zip.listZip(book);
  assert.equal(entries[0].name, 'mimetype');
  assert.equal(entries[0].method, 0);
  const buf = fs.readFileSync(book);
  assert.equal(buf.toString('latin1', 30, 38), 'mimetype');
  assert.equal(buf.toString('latin1', 38, 58), 'application/epub+zip'); // no extra field before the data
  assert.equal((await zip.readEntry(book, 'OEBPS/ch1.xhtml')).toString().includes('Chapitre un.'), true);
});

test('read EPUB 2 metadata, Calibre series and cover', async () => {
  const { book } = await makeEpub(
    '<dc:title>Le Petit Prince</dc:title><dc:creator opf:role="aut" opf:file-as="Saint-Exupéry, Antoine de">Antoine de Saint-Exupéry</dc:creator>' +
      '<dc:language>fr</dc:language><dc:subject>Conte</dc:subject><dc:subject>Classique</dc:subject><dc:description>&lt;p&gt;Un aviateur…&lt;/p&gt;</dc:description>' +
      '<meta name="calibre:series" content="Folio"/><meta name="calibre:series_index" content="3"/>'
  );
  const { fields, cover } = await readEpub(book);
  assert.equal(fields.title, 'Le Petit Prince');
  assert.deepEqual(fields.authors, ['Antoine de Saint-Exupéry']);
  assert.deepEqual(fields.subjects, ['Conte', 'Classique']);
  assert.equal(fields.series, 'Folio');
  assert.equal(fields.seriesIndex, '3');
  assert.equal(fields.description, '<p>Un aviateur…</p>'); // kept as written (HTML in Calibre descriptions)
  assert.equal(cover.name, 'OEBPS/images/cover.jpg');
  assert.ok((await coverDataUrl(book)).startsWith('data:image/jpeg;base64,'));
});

test('write: only the asked fields change, other entries are byte for byte the same', async () => {
  const { book } = await makeEpub('<dc:title>Old</dc:title><dc:creator opf:role="aut">A</dc:creator><dc:creator opf:role="aut">B</dc:creator><dc:language>en</dc:language>');
  const before = await zip.listZip(book);
  const mtime = new Date('2021-03-04T05:06:07Z');
  fs.utimesSync(book, mtime, mtime);
  const fields = await writeEpub(book, { title: 'Nouveau & <titre>', authors: ['Zoé Durand'], series: 'Saga', seriesIndex: '2', subjects: ['Roman'] });
  assert.equal(fields.title, 'Nouveau & <titre>');
  assert.deepEqual(fields.authors, ['Zoé Durand']);
  assert.equal(fields.language, 'en');
  assert.equal(fields.series, 'Saga');
  assert.deepEqual(fields.subjects, ['Roman']);
  const after = await zip.listZip(book);
  for (const e of before) {
    if (e.name.endsWith('.opf')) continue;
    const n = after.find((x) => x.name === e.name);
    assert.equal(n.crc, e.crc, e.name);
  }
  assert.equal(after[0].name, 'mimetype');
  assert.equal(fs.statSync(book).mtime.getTime(), mtime.getTime());
  assert.deepEqual(fs.readdirSync(path.dirname(book)).filter((f) => f.endsWith('.kaona-tmp')), []);
});

test('EPUB 3: creators with refinements, cover-image, new PNG cover', async () => {
  const { book } = await makeEpub(
    '<dc:title>Book</dc:title><dc:creator id="c1">First</dc:creator><meta refines="#c1" property="role" scheme="marc:relators">aut</meta>',
    { epub3: true }
  );
  await writeEpub(book, { authors: ['New One', 'New Two'] }, { data: PNG });
  const { fields, opf, cover } = await readEpub(book);
  assert.deepEqual(fields.authors, ['New One', 'New Two']);
  assert.ok(!/refines="#c1"/.test(opf));
  assert.equal(cover.mime, 'image/png');
  assert.ok((await zip.readEntry(book, 'OEBPS/images/cover.jpg')).equals(PNG));
});

test('a non-image cover is refused and the book is unchanged', async () => {
  const { book } = await makeEpub('<dc:title>Keep</dc:title>');
  const bytes = fs.readFileSync(book);
  await assert.rejects(writeEpub(book, { title: 'X' }, { data: Buffer.from('not an image') }), { code: 'bad-cover' });
  assert.ok(fs.readFileSync(book).equals(bytes));
});
