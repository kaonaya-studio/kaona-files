// Une page caviardée ne doit survivre nulle part dans le PDF exporté, même quand une
// autre page y renvoie (lien de sommaire, champ de formulaire réparti sur deux pages).
import test from 'node:test';
import assert from 'node:assert/strict';
import { inflateSync } from 'node:zlib';
import { PDFDocument, PDFName, PDFArray, PDFRef, StandardFonts, rgb } from 'pdf-lib';
import {
  assembleRedactedPdf,
  assertNoDetachedPages,
  copyPageDetached,
  countDetachedPageObjects,
  pageIndexKeyFor,
  resolvePagePlaceholders,
} from '../src/utils/pdfPageIsolation.ts';

const SECRET = 'SECRETIBAN';
const SECRET_HEX = Buffer.from(SECRET).toString('hex').toUpperCase();

/** Occurrences of the secret in the raw file and in every inflated stream (plain or hex text). */
function secretHits(bytes) {
  const buf = Buffer.from(bytes);
  let hits = 0;
  const scan = (b) => {
    if (b.includes(SECRET)) hits++;
    if (b.toString('latin1').toUpperCase().includes(SECRET_HEX)) hits++;
  };
  scan(buf);
  let i = 0;
  while ((i = buf.indexOf('stream', i)) !== -1) {
    let s = i + 6;
    if (buf[s] === 13) s++;
    if (buf[s] === 10) s++;
    const e = buf.indexOf('endstream', s);
    if (e < 0) break;
    try {
      scan(inflateSync(buf.subarray(s, e)));
    } catch {
      /* not a deflate stream */
    }
    i = e + 9;
  }
  return hits;
}

/** Page 1: table of contents with an internal link to page 2. Page 2: the secret. */
async function sourceWithTocLink({ crossPageField = false } = {}) {
  const src = await PDFDocument.create();
  const font = await src.embedFont(StandardFonts.Helvetica);
  const p1 = src.addPage([300, 300]);
  p1.drawText('Sommaire', { x: 20, y: 250, size: 12, font });
  const p2 = src.addPage([300, 300]);
  p2.drawText(SECRET, { x: 20, y: 250, size: 12, font });
  const annots1 = [
    src.context.register(
      src.context.obj({
        Type: 'Annot',
        Subtype: 'Link',
        Rect: [20, 240, 120, 262],
        Border: [0, 0, 0],
        Dest: [p2.ref, PDFName.of('Fit')],
      })
    ),
  ];
  if (crossPageField) {
    // One text field with a widget on each page: page 2's widget shows the secret value.
    const ap2 = src.context.register(
      src.context.flateStream(`BT /Helv 10 Tf 2 2 Td (${SECRET}) Tj ET`, {
        Type: 'XObject',
        Subtype: 'Form',
        BBox: [0, 0, 100, 20],
      })
    );
    const field = src.context.register(src.context.obj({ FT: 'Tx', T: '(iban)', Kids: [] }));
    const w1 = src.context.register(
      src.context.obj({ Type: 'Annot', Subtype: 'Widget', Rect: [20, 20, 120, 40], Parent: field, P: p1.ref })
    );
    const w2 = src.context.register(
      src.context.obj({
        Type: 'Annot',
        Subtype: 'Widget',
        Rect: [20, 20, 120, 40],
        Parent: field,
        P: p2.ref,
        AP: { N: ap2 },
      })
    );
    src.context.lookup(field).set(PDFName.of('Kids'), src.context.obj([w1, w2]));
    annots1.push(w1);
    p2.node.set(PDFName.of('Annots'), src.context.obj([w2]));
  }
  p1.node.set(PDFName.of('Annots'), src.context.obj(annots1));
  return src.save({ useObjectStreams: false });
}

/** Same two stages as exportWorkspaceToPdfBytes + burnInSelectedPagesAsImages (pdfEngine.ts). */
async function exportWithRedactionOnPage2(srcBytes) {
  const loaded = await PDFDocument.load(srcBytes);
  const vector = await PDFDocument.create();
  const keyFor = pageIndexKeyFor(loaded, 'doc#');
  for (let i = 0; i < 2; i++) {
    const c = await copyPageDetached(vector, loaded, i, keyFor);
    vector.addPage(c);
    if (i === 1) c.drawRectangle({ x: 10, y: 240, width: 200, height: 30, color: rgb(0, 0, 0) });
  }
  resolvePagePlaceholders(vector, (key) => vector.getPage(Number(key.slice(4))).ref);
  const vectorBytes = await vector.save();

  const sv = await PDFDocument.load(vectorBytes, { ignoreEncryption: true, updateMetadata: false });
  const out = await PDFDocument.create({ updateMetadata: false });
  // Under Node the flat JPEG render of the redacted page is replaced by a blank page.
  await assembleRedactedPdf(sv, out, new Set([1]), async () => {
    out.addPage([300, 300]);
  });
  return { vectorBytes, outBytes: await out.save({ useObjectStreams: true }) };
}

test('témoin : sans isolation, copyPages recopie la page caviardée par le lien du sommaire', async () => {
  const srcBytes = await sourceWithTocLink();
  const sv = await PDFDocument.load(srcBytes);
  const out = await PDFDocument.create();
  const [c0] = await out.copyPages(sv, [0]);
  out.addPage(c0);
  out.addPage([300, 300]);
  const bytes = await out.save({ useObjectStreams: true });
  assert.ok(secretHits(bytes) > 0, 'le témoin doit reproduire la fuite');
  assert.ok((await countDetachedPageObjects(bytes)) > 0);
  await assert.rejects(assertNoDetachedPages(bytes));
});

test('lien de sommaire vers une page caviardée : le texte ne survit dans aucun flux', async () => {
  const { vectorBytes, outBytes } = await exportWithRedactionOnPage2(await sourceWithTocLink());
  assert.equal(await countDetachedPageObjects(vectorBytes), 0, 'étape 1 : aucune page orpheline');
  assert.equal(await countDetachedPageObjects(outBytes), 0, 'étape 2 : aucune page orpheline');
  await assertNoDetachedPages(outBytes);
  assert.equal(secretHits(outBytes), 0);

  // The table of contents link still works and lands on the image of page 2.
  const out = await PDFDocument.load(outBytes);
  const annots = out.getPage(0).node.lookup(PDFName.of('Annots'), PDFArray);
  const link = out.context.lookup(annots.get(0));
  const dest = link.lookup(PDFName.of('Dest'), PDFArray);
  assert.ok(dest.get(0) instanceof PDFRef);
  assert.equal(dest.get(0).toString(), out.getPage(1).ref.toString());
});

test('champ de formulaire réparti sur la page caviardée : son apparence ne fuit pas', async () => {
  const { outBytes } = await exportWithRedactionOnPage2(await sourceWithTocLink({ crossPageField: true }));
  assert.equal(await countDetachedPageObjects(outBytes), 0);
  assert.equal(secretHits(outBytes), 0);
});

test('lien vers une page retirée de l’export : coupé, sans recopier la page', async () => {
  const loaded = await PDFDocument.load(await sourceWithTocLink());
  const vector = await PDFDocument.create();
  vector.addPage(await copyPageDetached(vector, loaded, 0, pageIndexKeyFor(loaded, 'doc#')));
  resolvePagePlaceholders(vector, () => null);
  const bytes = await vector.save();
  assert.equal(await countDetachedPageObjects(bytes), 0);
  assert.equal(secretHits(bytes), 0);
});
