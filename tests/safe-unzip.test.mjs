import test from 'node:test';
import assert from 'node:assert/strict';
import zlib from 'node:zlib';
import JSZip from 'jszip';
import {
  openSafeZip,
  openSafeZipFile,
  assertArchiveInputSize,
  UnsafeArchiveError,
  SAFE_ZIP_LIMITS,
} from '../src/utils/safeUnzip.ts';

// Les importeurs (ebookImporter, officeFileImporter, keynoteImporter) ne se chargent pas sous
// Node : imports relatifs sans extension et DOMParser. On teste donc leur seule porte ZIP.

const MB = 1024 * 1024;

// --- Fabrication d'archives à la main, pour pouvoir mentir dans les en-têtes ---------------

/**
 * entries : [{ name, payload (octets tels qu'écrits dans l'archive), method (0 ou 8), crc,
 * size (taille annoncée), csize? }] ; options.extraCentral : en-têtes centraux supplémentaires
 * pointant vers une entrée déjà écrite ; options.eocdCount : nombre annoncé dans l'EOCD.
 */
function buildZip(entries, options = {}) {
  const enc = new TextEncoder();
  const locals = [];
  const centrals = [];
  let offset = 0;
  const offsets = [];
  const central = (e, nameBytes, at) => {
    const c = Buffer.alloc(46);
    c.writeUInt32LE(0x02014b50, 0);
    c.writeUInt16LE(20, 4);
    c.writeUInt16LE(20, 6);
    c.writeUInt16LE(0x0800, 8);
    c.writeUInt16LE(e.method, 10);
    c.writeUInt16LE(0, 12);
    c.writeUInt16LE(0x21, 14);
    c.writeUInt32LE(e.crc >>> 0, 16);
    c.writeUInt32LE(e.csize ?? e.payload.length, 20);
    c.writeUInt32LE(e.size, 24);
    c.writeUInt16LE(nameBytes.length, 28);
    c.writeUInt32LE(at, 42);
    return Buffer.concat([c, nameBytes]);
  };
  for (const e of entries) {
    const nameBytes = Buffer.from(enc.encode(e.name));
    const h = Buffer.alloc(30);
    h.writeUInt32LE(0x04034b50, 0);
    h.writeUInt16LE(20, 4);
    h.writeUInt16LE(0x0800, 6);
    h.writeUInt16LE(e.method, 8);
    h.writeUInt16LE(0, 10);
    h.writeUInt16LE(0x21, 12);
    h.writeUInt32LE(e.crc >>> 0, 14);
    h.writeUInt32LE(e.csize ?? e.payload.length, 18);
    h.writeUInt32LE(e.size, 22);
    h.writeUInt16LE(nameBytes.length, 26);
    offsets.push(offset);
    locals.push(h, nameBytes, e.payload);
    centrals.push(central(e, nameBytes, offset));
    offset += 30 + nameBytes.length + e.payload.length;
  }
  for (const x of options.extraCentral || []) {
    centrals.push(central(entries[x.index], Buffer.from(enc.encode(x.name)), offsets[x.index]));
  }
  const cd = Buffer.concat(centrals);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  const count = options.eocdCount ?? centrals.length;
  eocd.writeUInt16LE(count, 8);
  eocd.writeUInt16LE(count, 10);
  eocd.writeUInt32LE(cd.length, 12);
  eocd.writeUInt32LE(offset, 16);
  return new Uint8Array(Buffer.concat([...locals, cd, eocd]));
}

function storedEntry(name, data) {
  const payload = Buffer.from(data);
  return { name, payload, method: 0, crc: zlib.crc32(payload), size: payload.length };
}

/**
 * `mb` Mo d'espaces en DEFLATE niveau 9, comme la preuve de concept (qui passait par
 * JSZip.generateAsync : même contenu, ~256 Ko, mais 6 s et 330 Mo pour la fabriquer).
 * Ici zlib par morceaux de 1 Mo : rapide et sans gros tampon.
 */
async function deflatedSpaces(mb) {
  const chunk = Buffer.alloc(MB, 0x20);
  const deflate = zlib.createDeflateRaw({ level: 9 });
  const out = [];
  deflate.on('data', (d) => out.push(d));
  const done = new Promise((resolve, reject) => {
    deflate.on('end', resolve);
    deflate.on('error', reject);
  });
  let crc = 0;
  for (let i = 0; i < mb; i += 1) {
    crc = zlib.crc32(chunk, crc);
    if (!deflate.write(chunk)) await new Promise((r) => deflate.once('drain', r));
  }
  deflate.end();
  await done;
  return { payload: Buffer.concat(out), crc, size: mb * MB };
}

function memory() {
  const m = process.memoryUsage();
  return { rss: m.rss, ab: m.arrayBuffers };
}

const bombPromise = deflatedSpaces(256);

// --- (a) la bombe ---------------------------------------------------------------------------

test('bombe (256 Mo dans quelques centaines de Ko) : refusée avant décompression, vite et sans mémoire', async () => {
  const bomb = await bombPromise;
  const zipBytes = buildZip([
    storedEntry('mimetype', 'application/epub+zip'),
    { name: 'OEBPS/ch1.xhtml', payload: bomb.payload, method: 8, crc: bomb.crc, size: bomb.size },
  ]);
  assert.ok(zipBytes.length < 400 * 1024, `archive de ${zipBytes.length} octets`);

  // Contrôle : JSZip seul accepte bien cette archive (c'est la faille d'origine).
  const raw = await JSZip.loadAsync(zipBytes);
  assert.ok(raw.file('OEBPS/ch1.xhtml'));

  global.gc?.();
  const before = memory();
  const t0 = performance.now();
  await assert.rejects(openSafeZip(zipBytes), (err) => {
    assert.ok(err instanceof UnsafeArchiveError);
    // Refused up front by its compression ratio, before a single byte is inflated.
    assert.equal(err.reason, 'ratio');
    assert.match(err.message, /^Archive refusée : /);
    assert.match(err.message, /bombe de décompression/);
    return true;
  });
  const ms = performance.now() - t0;
  const after = memory();
  const rssMb = (after.rss - before.rss) / MB;
  const abMb = (after.ab - before.ab) / MB;
  console.log(`bombe : archive ${(zipBytes.length / 1024).toFixed(0)} Ko, refus en ${ms.toFixed(1)} ms, rss ${rssMb.toFixed(1)} Mo, arrayBuffers ${abMb.toFixed(1)} Mo`);
  assert.ok(ms < 200, `${ms} ms`);
  assert.ok(rssMb < 50, `rss +${rssMb} Mo`);
  assert.ok(abMb < 50, `arrayBuffers +${abMb} Mo`);
});

test('bombe : même refus par openSafeZipFile (chemin des importeurs) et par le taux de compression', async () => {
  const bomb = await bombPromise;
  const zipBytes = buildZip([
    { name: 'word/document.xml', payload: bomb.payload, method: 8, crc: bomb.crc, size: bomb.size },
  ]);
  await assert.rejects(openSafeZipFile(new Blob([zipBytes])), UnsafeArchiveError);

  // 8 Mo d'espaces (< 64 Mo par entrée) : refusé par le taux (> 200 pour 1, > 1 Mo).
  const small = await deflatedSpaces(8);
  const zip2 = buildZip([{ name: 'word/document.xml', payload: small.payload, method: 8, crc: small.crc, size: small.size }]);
  await assert.rejects(openSafeZip(zip2), (err) => err instanceof UnsafeArchiveError && err.reason === 'ratio');
});

// --- (b) archive qui ment sur la taille annoncée ---------------------------------------------

for (const declared of [1000, 4 * MB]) {
  test(`taille annoncée falsifiée (${declared} octets pour 256 Mo réels) : coupée pendant la décompression`, async () => {
    const bomb = await bombPromise;
    const zipBytes = buildZip([
      storedEntry('mimetype', 'application/epub+zip'),
      // Seule la taille décompressée ment (en-tête local et central) ; la taille compressée est vraie.
      { name: 'OEBPS/ch1.xhtml', payload: bomb.payload, method: 8, crc: bomb.crc, size: declared },
    ]);
    // Les contrôles d'ouverture passent : seule la lecture peut le voir.
    const zip = await openSafeZip(zipBytes);
    assert.deepEqual(zip.list(), ['mimetype', 'OEBPS/ch1.xhtml']);

    global.gc?.();
    const before = memory();
    const t0 = performance.now();
    await assert.rejects(zip.readText('OEBPS/ch1.xhtml'), (err) => {
      assert.ok(err instanceof UnsafeArchiveError, String(err));
      assert.equal(err.reason, 'size-mismatch');
      assert.match(err.message, /^Archive refusée : /);
      return true;
    });
    const ms = performance.now() - t0;
    const after = memory();
    const rssMb = (after.rss - before.rss) / MB;
    const abMb = (after.ab - before.ab) / MB;
    console.log(`mensonge ${declared} o : coupé en ${ms.toFixed(1)} ms, rss ${rssMb.toFixed(1)} Mo, arrayBuffers ${abMb.toFixed(1)} Mo`);
    // Sans coupure, JSZip produirait 256 Mo (et ~550 Mo de mémoire) avant de se plaindre.
    assert.ok(ms < 500, `${ms} ms`);
    assert.ok(rssMb < 50, `rss +${rssMb} Mo`);
    assert.ok(abMb < 50, `arrayBuffers +${abMb} Mo`);

    // Après le refus, la décompression est bien arrêtée (sinon ~250 Mo restent à inflater).
    const cpu0 = process.cpuUsage();
    await new Promise((r) => setTimeout(r, 300));
    const cpu = process.cpuUsage(cpu0);
    const cpuMs = (cpu.user + cpu.system) / 1000;
    assert.ok(cpuMs < 100, `${cpuMs} ms de calcul après le refus`);

    // L'autre entrée reste lisible.
    assert.equal(await zip.readText('mimetype'), 'application/epub+zip');
  });
}

// --- (c) trop d'entrées ---------------------------------------------------------------------

test('plus de 20 000 entrées : refus, même si l’EOCD annonce moins', async () => {
  const entries = [];
  for (let i = 0; i <= SAFE_ZIP_LIMITS.maxEntries; i += 1) entries.push(storedEntry(`p/${i}.txt`, 'x'));
  const honest = buildZip(entries);
  await assert.rejects(openSafeZip(honest), (err) => err instanceof UnsafeArchiveError && err.reason === 'entry-count');

  // JSZip lit les en-têtes centraux tant que la signature est là, quel que soit le compte annoncé.
  const lying = buildZip(entries, { eocdCount: 3 });
  await assert.rejects(openSafeZip(lying), (err) => err instanceof UnsafeArchiveError && err.reason === 'entry-count');

  // Exactement la limite : accepté.
  const ok = await openSafeZip(buildZip(entries.slice(0, SAFE_ZIP_LIMITS.maxEntries)));
  assert.equal(ok.list().length, SAFE_ZIP_LIMITS.maxEntries);
});

// --- autres refus ---------------------------------------------------------------------------

test('entrées qui se chevauchent (même bloc nommé deux fois) : refus', async () => {
  const zipBytes = buildZip([storedEntry('a.xml', 'bonjour')], { extraCentral: [{ index: 0, name: 'b.xml' }] });
  await assert.rejects(openSafeZip(zipBytes), (err) => err instanceof UnsafeArchiveError && err.reason === 'overlap');
});

test('fichier d’entrée trop gros : refus avant lecture', async () => {
  assert.throws(() => assertArchiveInputSize(300 * MB + 1), (err) => err instanceof UnsafeArchiveError && err.reason === 'input-size');
  assertArchiveInputSize(300 * MB);
  let read = false;
  const fakeBlob = { size: 301 * MB, arrayBuffer: async () => ((read = true), new ArrayBuffer(0)) };
  await assert.rejects(openSafeZipFile(fakeBlob), (err) => err instanceof UnsafeArchiveError && /300 Mo/.test(err.message));
  assert.equal(read, false);
});

test('budget cumulé : relire la même entrée finit par être refusé', async () => {
  const noise = Buffer.alloc(600 * 1024);
  for (let i = 0; i < noise.length; i += 1) noise[i] = (i * 2654435761) >>> 24;
  const zip = await openSafeZip(buildZip([storedEntry('img.bin', noise)]), { maxTotalBytes: 1 * MB });
  assert.equal((await zip.readBytes('img.bin')).length, noise.length);
  await assert.rejects(zip.readBytes('img.bin'), (err) => err instanceof UnsafeArchiveError && err.reason === 'total-size');
});

test('archive illisible : erreur simple, pas de plantage', async () => {
  await assert.rejects(openSafeZip(new Uint8Array(100)), /illisible/);
});

// --- (d) archives normales ------------------------------------------------------------------

test('un petit EPUB normal se lit toujours correctement', async () => {
  const z = new JSZip();
  z.file('mimetype', 'application/epub+zip', { compression: 'STORE' });
  const container = '<?xml version="1.0"?><container><rootfiles><rootfile full-path="OEBPS/content.opf"/></rootfiles></container>';
  z.file('META-INF/container.xml', container);
  z.file('OEBPS/content.opf', '<package><manifest/></package>');
  const chapter = `<html><body><h1>Chapitre 1 : l’été à Noël</h1>${'<p>Très compressible. </p>'.repeat(20000)}</body></html>`;
  z.file('OEBPS/Text/ch1.xhtml', chapter);
  const cover = new Uint8Array(5000).map((_, i) => (i * 7) & 0xff);
  z.file('OEBPS/Images/Cover.JPG', cover);
  const bytes = await z.generateAsync({ type: 'uint8array', compression: 'DEFLATE', compressionOptions: { level: 9 } });

  const zip = await openSafeZipFile(new Blob([bytes]));
  // Les dossiers créés par JSZip ne sont pas listés.
  assert.deepEqual(zip.list().sort(), [
    'META-INF/container.xml',
    'OEBPS/Images/Cover.JPG',
    'OEBPS/Text/ch1.xhtml',
    'OEBPS/content.opf',
    'mimetype',
  ]);
  assert.equal(zip.has('OEBPS/'), false);
  assert.equal(await zip.readText('META-INF/container.xml'), container);
  assert.equal(await zip.readText('OEBPS/Text/ch1.xhtml'), chapter);
  assert.equal(zip.find('oebps/images/cover.jpg'), null);
  assert.equal(zip.find('oebps/images/cover.jpg', true), 'OEBPS/Images/Cover.JPG');
  const coverOut = await zip.readBytes('OEBPS/Images/Cover.JPG');
  assert.deepEqual(coverOut, cover);
  assert.equal(coverOut.buffer.byteLength, coverOut.byteLength, 'tampon propre, pas une vue sur l’archive');
  const mimetypeOut = await zip.readBytes('mimetype'); // entrée stockée (sans compression)
  assert.equal(mimetypeOut.buffer.byteLength, mimetypeOut.byteLength);
  await assert.rejects(zip.readText('absent.xml'), /introuvable/);
});

test('un petit DOCX normal se lit toujours correctement', async () => {
  const z = new JSZip();
  const doc = '<w:document><w:body><w:p><w:r><w:t>Bonjour, ça va ?</w:t></w:r></w:p></w:body></w:document>';
  z.file('[Content_Types].xml', '<Types/>');
  z.file('word/document.xml', doc);
  const bytes = await z.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
  const zip = await openSafeZip(bytes.buffer);
  assert.equal(zip.has('word/document.xml'), true);
  assert.equal(await zip.readText('word/document.xml'), doc);
});

test('un gros média jamais lu (vidéo d’un Keynote) n’empêche pas l’ouverture ; le lire reste borné', async () => {
  // Limits scaled down (1 Mo par entrée) so the test needs no 64 Mo buffer.
  const video = Buffer.alloc(2 * MB, 7);
  const zipBytes = buildZip([
    storedEntry('index.apxl', '<key:presentation/>'),
    storedEntry('Data/film.mov', video),
  ]);
  const zip = await openSafeZip(zipBytes, { maxEntryBytes: 1 * MB, maxTotalBytes: 4 * MB });
  assert.equal(await zip.readText('index.apxl'), '<key:presentation/>');
  await assert.rejects(zip.readBytes('Data/film.mov'), (err) => {
    assert.ok(err instanceof UnsafeArchiveError);
    assert.equal(err.reason, 'entry-size');
    return true;
  });
});
