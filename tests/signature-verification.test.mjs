import test from 'node:test';
import assert from 'node:assert/strict';
import forge from 'node-forge';
import { PDFDocument, StandardFonts } from 'pdf-lib';
import { signPdfWithPadesPkcs7 } from '../src/utils/pdfPadesSigner.ts';
import { scanAndVerifyPdfSignatures } from '../src/utils/pdfSignatureVerify.ts';

// ── Certificat auto-signé + identifiants au format attendu par le vrai signataire du projet ──
function makeCredentials(commonName) {
  const keys = forge.pki.rsa.generateKeyPair({ bits: 2048, e: 0x10001 });
  const cert = forge.pki.createCertificate();
  cert.publicKey = keys.publicKey;
  cert.serialNumber = '01A2B3C4D5';
  cert.validity.notBefore = new Date(Date.now() - 60_000);
  cert.validity.notAfter = new Date(Date.now() + 365 * 24 * 3600 * 1000);
  const attrs = [
    { shortName: 'CN', value: commonName },
    { shortName: 'O', value: 'Essai Kaona' },
    { shortName: 'C', value: 'FR' },
  ];
  cert.setSubject(attrs);
  cert.setIssuer(attrs);
  cert.sign(keys.privateKey, forge.md.sha256.create());
  const der = forge.asn1.toDer(forge.pki.certificateToAsn1(cert)).getBytes();
  return {
    info: {
      commonName,
      organization: 'Essai Kaona',
      email: '',
      country: 'FR',
      issuerCommonName: commonName,
      serialHex: cert.serialNumber,
      validFromIso: cert.validity.notBefore.toISOString(),
      validToIso: cert.validity.notAfter.toISOString(),
      isExpired: false,
      isSelfSigned: true,
      sha256Fingerprint: '',
      cerDerBytes: Uint8Array.from(der, (c) => c.charCodeAt(0)),
    },
    privateKeyPem: forge.pki.privateKeyToPem(keys.privateKey),
    certPem: forge.pki.certificateToPem(cert),
    chainPems: [],
  };
}

async function makeSmallPdf() {
  const doc = await PDFDocument.create();
  const page = doc.addPage([400, 300]);
  const font = await doc.embedFont(StandardFonts.Helvetica);
  page.drawText('Contrat de test', { x: 40, y: 250, size: 14, font });
  return doc.save();
}

const latin1 = (bytes) => new TextDecoder('latin1').decode(bytes);
const ascii = (s) => Uint8Array.from(s, (c) => c.charCodeAt(0) & 0xff);

let signedPdf;
async function getSignedPdf() {
  if (!signedPdf) {
    const { signedPdfBytes } = await signPdfWithPadesPkcs7(await makeSmallPdf(), {
      credentials: makeCredentials('Alice Testeuse'),
      reason: 'Accord',
      location: 'Lyon',
      targetPage: 'last',
      showVisualWidget: true,
    });
    signedPdf = signedPdfBytes;
  }
  return signedPdf;
}

function assertNoAuthorityOrValidity(entry) {
  assert.equal('issuerAuthority' in entry, false);
  assert.equal('byteRangeValid' in entry, false);
  assert.equal('isOfficialPades' in entry, false);
  const values = JSON.stringify(entry);
  assert.doesNotMatch(values, /DGFi?P|Minist|Autorit/i);
  assert.doesNotMatch(values, /\bvalide\b/i);
}

test('(a) PDF signé par le vrai signataire du projet → intégrité vérifiée, CN lu dans le certificat', async () => {
  const pdf = await getSignedPdf();
  const entries = await scanAndVerifyPdfSignatures(pdf);
  assert.equal(entries.length, 1);
  const [sig] = entries;
  assert.equal(sig.kind, 'pdf-signature');
  assert.equal(sig.status, 'integrity-ok', sig.statusDetail);
  assert.equal(sig.certificateSubject, 'Alice Testeuse');
  assert.equal(sig.certificateIssuer, 'Alice Testeuse');
  assert.equal(sig.digestAlgorithm, 'SHA-256');
  assert.equal(sig.subFilter, 'adbe.pkcs7.detached');
  assert.match(sig.statusDetail, /émetteur non vérifié/);
  assert.match(sig.statusDetail, /auto-signé/);
  assert.match(sig.certificateFingerprint, /^[0-9A-F]{64}$/);
});

test('(b) un octet modifié dans la zone couverte → document modifié', async () => {
  const pdf = new Uint8Array(await getSignedPdf());
  // Modifie un octet au début du fichier (couvert par la première plage).
  pdf[200] ^= 0x01;
  const [sig] = await scanAndVerifyPdfSignatures(pdf);
  assert.equal(sig.status, 'modified', sig.statusDetail);

  // Même chose dans la seconde plage (après /Contents).
  const pdf2 = new Uint8Array(await getSignedPdf());
  const tail = latin1(pdf2).lastIndexOf('startxref');
  pdf2[tail] = 'S'.charCodeAt(0);
  const [sig2] = await scanAndVerifyPdfSignatures(pdf2);
  assert.equal(sig2.status, 'modified', sig2.statusDetail);
});

test('(b bis) des octets ajoutés après la signature : version signée intacte, jamais « intégrité vérifiée »', async () => {
  const pdf = await getSignedPdf();
  const extra = ascii('\n1 0 obj\n<< /Faux (DGFIP) >>\nendobj\n%%EOF\n');
  const appended = new Uint8Array(pdf.byteLength + extra.byteLength);
  appended.set(pdf, 0);
  appended.set(extra, pdf.byteLength);
  const [sig] = await scanAndVerifyPdfSignatures(appended);
  assert.notEqual(sig.status, 'integrity-ok');
  assert.equal(sig.status, 'revision-ok');
});

test('(b ter) une signature remplacée par une autre clé → document modifié', async () => {
  // Signature cryptographique cohérente mais certificat d'un autre signataire injecté à la place :
  // on re-signe un autre PDF et on greffe son /Contents dans le premier.
  const pdf = new Uint8Array(await getSignedPdf());
  const { signedPdfBytes: other } = await signPdfWithPadesPkcs7(await makeSmallPdf(), {
    credentials: makeCredentials('Mallory'),
    reason: 'x',
    location: 'y',
    targetPage: 'last',
    showVisualWidget: false,
  });
  const grab = (bytes) => {
    const t = latin1(bytes);
    const start = t.indexOf('/Contents <') + '/Contents <'.length;
    return [start, t.indexOf('>', start)];
  };
  const [s1, e1] = grab(pdf);
  const [s2, e2] = grab(other);
  assert.equal(e1 - s1, e2 - s2);
  pdf.set(other.subarray(s2, e2), s1);
  const [sig] = await scanAndVerifyPdfSignatures(pdf);
  assert.equal(sig.status, 'modified', sig.statusDetail);
  assert.equal(sig.certificateSubject, 'Mallory');
});

test('(b quater) valeur de signature RSA altérée (condensat intact) → document modifié', async () => {
  const pdf = new Uint8Array(await getSignedPdf());
  const t = latin1(pdf);
  const start = t.indexOf('/Contents <') + '/Contents <'.length;
  // DER « 30 82 LL LL » : la valeur RSA (256 octets) termine la structure, sans attributs non signés.
  assert.equal(t.slice(start, start + 4), '3082');
  const derLen = 4 + parseInt(t.slice(start + 4, start + 8), 16);
  const hexPos = start + (derLen - 10) * 2;
  pdf[hexPos] = pdf[hexPos] === 0x30 ? 0x31 : 0x30;
  const [sig] = await scanAndVerifyPdfSignatures(pdf);
  assert.equal(sig.status, 'modified', sig.statusDetail);
  assert.match(sig.statusDetail, /signature ne correspond pas/);
});

test('(c) faux avis : /ByteRange cohérent, /Name (Jean), mot DGFIP, /Contents bidon → illisible, aucune autorité', async () => {
  const head =
    '%PDF-1.7\n1 0 obj\n<< /Type /Catalog >>\nendobj\n' +
    '% Direction Generale des Finances Publiques DGFIP Impots Gouv\n' +
    '2 0 obj\n<< /Type /Sig /Filter /Adobe.PPKLite /SubFilter /adbe.pkcs7.detached /Name (Jean) ' +
    '/Reason (Avis d imposition) /M (D:20261103213000Z) /ByteRange [0 AAAAAAAAAA BBBBBBBBBB CCCCCCCCCC] /Contents <';
  const contents = 'DEADBEEF'.repeat(64);
  const tail = '>\n>>\nendobj\ntrailer\n<< /Root 1 0 R >>\n%%EOF\n';
  // Calcule un /ByteRange parfaitement cohérent avec la taille du fichier.
  const pad = (n) => String(n).padStart(10, '0');
  let text = head + contents + tail;
  const l0 = head.length - 1; // position du '<'
  const b1 = l0 + 1 + contents.length + 1;
  const l1 = text.length - b1;
  text = text.replace('AAAAAAAAAA', pad(l0)).replace('BBBBBBBBBB', pad(b1)).replace('CCCCCCCCCC', pad(l1));
  const bytes = ascii(text);
  assert.equal(b1 + l1, bytes.byteLength);

  const entries = await scanAndVerifyPdfSignatures(bytes);
  assert.equal(entries.length, 1);
  const [sig] = entries;
  assert.equal(sig.status, 'unreadable', sig.statusDetail);
  assert.equal(sig.certificateSubject, '');
  assert.equal(sig.certificateIssuer, '');
  assert.equal(sig.declaredName, 'Jean'); // texte déclaré, présenté comme non vérifié
  assert.equal(sig.certificateFingerprint, undefined);
  assert.equal(sig.digestAlgorithm, undefined);
  assertNoAuthorityOrValidity(sig);
});

test('(d) marqueur KAONA_CRYPTO_SEAL_JSON seul → sceau non vérifié, jamais valide', async () => {
  const seal = JSON.stringify({ signer: 'Bob', reason: 'Sceau', date: '01/01/2026', pubThumbprint: 'ABCDEF' });
  const bytes = ascii(`%PDF-1.4\n1 0 obj\n<< /Producer (Kaona KAONA_CRYPTO_SEAL_JSON:${seal}) >>\nendobj\n%%EOF\n`);
  const entries = await scanAndVerifyPdfSignatures(bytes);
  assert.equal(entries.length, 1);
  const [sig] = entries;
  assert.equal(sig.kind, 'kaona-seal');
  assert.equal(sig.status, 'seal-unverified');
  assert.notEqual(sig.status, 'integrity-ok');
  assert.match(sig.statusDetail, /Sceau Kaona détecté, non vérifié/);
  assert.equal(sig.certificateSubject, '');
  assert.equal(sig.declaredName, 'Bob');
  assertNoAuthorityOrValidity(sig);
});
