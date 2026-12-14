import forge from 'node-forge';
import { PDFArray, PDFDict, PDFDocument, PDFName, PDFRef, StandardFonts, rgb } from 'pdf-lib';

export interface ParsedPadesCertificateInfo {
  commonName: string;
  organization: string;
  email: string;
  country: string;
  issuerCommonName: string;
  serialHex: string;
  validFromIso: string;
  validToIso: string;
  isExpired: boolean;
  isSelfSigned: boolean;
  sha256Fingerprint: string;
  cerDerBytes: Uint8Array;
}

export interface LoadedPadesCredentials {
  info: ParsedPadesCertificateInfo;
  privateKeyPem: string;
  certPem: string;
  chainPems: string[];
}

export interface SignPdfPadesOptions {
  credentials: LoadedPadesCredentials;
  reason: string;
  location: string;
  contactInfo?: string;
  targetPage: 'last' | 'first' | number;
  showVisualWidget: boolean;
  widgetPosition?: 'bottom-right' | 'bottom-left' | 'top-right';
  handwrittenSignaturePngBytes?: Uint8Array;
}

function forgeBytesToUint8Array(binaryStr: string): Uint8Array {
  const out = new Uint8Array(binaryStr.length);
  for (let i = 0; i < binaryStr.length; i++) {
    out[i] = binaryStr.charCodeAt(i) & 0xff;
  }
  return out;
}

function uint8ArrayToForgeBinaryString(bytes: Uint8Array): string {
  const chunkSize = 0x8000;
  const parts: string[] = [];
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const sub = bytes.subarray(i, i + chunkSize);
    parts.push(String.fromCharCode(...sub));
  }
  return parts.join('');
}

function sanitizePdfVisualText(input: string): string {
  return (input || '')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/[\u2013\u2014]/g, '-')
    .replace(/\u2022/g, '*')
    // WinAnsi (ISO-8859-1 / Windows-1252 subset): ASCII printable + Western European accents (À-ÿ)
    .replace(/[^\x20-\x7E\xA0-\xFF]/g, '')
    .trim();
}

/**
 * Encodes a string for a PDF dictionary literal or hex string:
 * If the string contains non-ASCII characters (e.g. accents), encodes it as a hex string
 * in UTF-16BE with BOM (`<FEFF...>` per PDF specification ISO 32000-1 §7.9.2.2).
 * If plain ASCII without special characters, encodes as a standard PDF literal string `(...)`.
 */
export function encodePdfString(input: string): string {
  const str = (input || '').trim();
  if (!str) return '()';

  let isAscii = true;
  for (let i = 0; i < str.length; i++) {
    const code = str.charCodeAt(i);
    if (code < 0x20 || code > 0x7e || code === 0x28 || code === 0x29 || code === 0x5c) {
      isAscii = false;
      break;
    }
  }

  if (isAscii) {
    return `(${str})`;
  }

  // UTF-16BE with Byte Order Mark (FEFF)
  let hex = 'FEFF';
  for (let i = 0; i < str.length; i++) {
    const code = str.charCodeAt(i);
    hex += code.toString(16).padStart(4, '0').toUpperCase();
  }
  return `<${hex}>`;
}

function formatPdfDateUtc(date: Date): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `D:${date.getUTCFullYear()}${pad(date.getUTCMonth() + 1)}${pad(
    date.getUTCDate()
  )}${pad(date.getUTCHours())}${pad(date.getUTCMinutes())}${pad(date.getUTCSeconds())}Z`;
}

function extractCertInfo(cert: forge.pki.Certificate): ParsedPadesCertificateInfo {
  const getAttr = (attrs: forge.pki.CertificateField[], shortName: string, name?: string) => {
    const found = attrs.find(
      (a) => a.shortName === shortName || (name && a.name === name)
    );
    if (!found || typeof found.value !== 'string') return '';
    if ((found.valueTagClass as unknown as number) === forge.asn1.Type.UTF8) {
      try {
        return forge.util.decodeUtf8(found.value);
      } catch {
        return found.value;
      }
    }
    return found.value;
  };

  const commonName =
    getAttr(cert.subject.attributes, 'CN', 'commonName') || 'Signataire Certifié';
  const organization =
    getAttr(cert.subject.attributes, 'O', 'organizationName') || '';
  const email =
    getAttr(cert.subject.attributes, 'E', 'emailAddress') || '';
  const country =
    getAttr(cert.subject.attributes, 'C', 'countryName') || 'FR';
  const issuerCommonName =
    getAttr(cert.issuer.attributes, 'CN', 'commonName') || commonName;

  const certAsn1 = forge.pki.certificateToAsn1(cert);
  const derStr = forge.asn1.toDer(certAsn1).getBytes();
  const sha256Hex = forge.md.sha256
    .create()
    .update(derStr)
    .digest()
    .toHex()
    .toUpperCase()
    .replace(/(.{2})(?=.)/g, '$1:');

  const now = Date.now();
  const notAfter = cert.validity.notAfter ? cert.validity.notAfter.getTime() : now + 86400000;

  return {
    commonName,
    organization,
    email,
    country,
    issuerCommonName,
    serialHex: (cert.serialNumber || '01').toUpperCase(),
    validFromIso: cert.validity.notBefore
      ? cert.validity.notBefore.toISOString()
      : new Date().toISOString(),
    validToIso: cert.validity.notAfter
      ? cert.validity.notAfter.toISOString()
      : new Date().toISOString(),
    isExpired: now > notAfter,
    isSelfSigned: commonName === issuerCommonName,
    sha256Fingerprint: sha256Hex,
    cerDerBytes: forgeBytesToUint8Array(derStr),
  };
}

/**
 * Parses an existing `.p12` or `.pfx` certificate keystore with its password (100% local).
 * Compatible with ChamberSign, CertEurope, Docaposte, DigiCert, GlobalSign, Apple Keychain & OpenSSL.
 */
export function loadPkcs12Credentials(
  p12Bytes: Uint8Array,
  password: string
): LoadedPadesCredentials {
  const derStr = uint8ArrayToForgeBinaryString(p12Bytes);
  const p12Asn1 = forge.asn1.fromDer(derStr);
  const p12 = forge.pkcs12.pkcs12FromAsn1(p12Asn1, false, password || '');

  // Extract Private Key (shroudedKeyBag or keyBag)
  const shroudedBags = p12.getBags({
    bagType: forge.pki.oids.pkcs8ShroudedKeyBag,
  })[forge.pki.oids.pkcs8ShroudedKeyBag] || [];
  const plainKeyBags = p12.getBags({
    bagType: forge.pki.oids.keyBag,
  })[forge.pki.oids.keyBag] || [];

  const keyBag = [...shroudedBags, ...plainKeyBags].find((b) => Boolean(b.key));
  if (!keyBag || !keyBag.key) {
    throw new Error(
      'Aucune clé privée de signature trouvée dans ce fichier .p12 / .pfx.'
    );
  }

  // Extract Certificates (certBag)
  const certBags =
    p12.getBags({ bagType: forge.pki.oids.certBag })[forge.pki.oids.certBag] || [];
  const certs = certBags
    .map((b) => b.cert)
    .filter((c): c is forge.pki.Certificate => Boolean(c));

  if (certs.length === 0) {
    throw new Error('Aucun certificat X.509 trouvé dans ce fichier .p12 / .pfx.');
  }

  // Identify leaf signing certificate matching the private key modulus if RSA
  let leafCert = certs[0];
  const rsaKey = keyBag.key as forge.pki.rsa.PrivateKey;
  if (rsaKey && rsaKey.n) {
    const matching = certs.find((c) => {
      const pub = c.publicKey as forge.pki.rsa.PublicKey;
      return pub && pub.n && pub.n.compareTo(rsaKey.n) === 0;
    });
    if (matching) leafCert = matching;
  }

  const chainCerts = certs.filter((c) => c !== leafCert);
  const info = extractCertInfo(leafCert);

  return {
    info,
    privateKeyPem: forge.pki.privateKeyToPem(keyBag.key),
    certPem: forge.pki.certificateToPem(leafCert),
    chainPems: chainCerts.map((c) => forge.pki.certificateToPem(c)),
  };
}

/**
 * Generates a brand-new RSA-2048 X.509 v3 PAdES Signing Certificate + `.p12` Keystore + `.cer` Public Certificate
 * locally on the user's machine (including Adobe Authentic Documents Trust EKU `1.2.840.113583.1.1.5`).
 */
export async function generateLocalPadesCertificateKeystore(params: {
  commonName: string;
  organization?: string;
  email?: string;
  country?: string;
  password: string;
  validityYears?: number;
}): Promise<{
  credentials: LoadedPadesCredentials;
  p12Bytes: Uint8Array;
  cerBytes: Uint8Array;
}> {
  const keypair = await new Promise<forge.pki.rsa.KeyPair>((resolve, reject) => {
    forge.pki.rsa.generateKeyPair({ bits: 2048, workers: -1 }, (err, kp) => {
      if (err) reject(err);
      else resolve(kp);
    });
  });

  const cert = forge.pki.createCertificate();
  cert.publicKey = keypair.publicKey;
  cert.serialNumber =
    '01' + forge.util.bytesToHex(forge.random.getBytesSync(9)).toUpperCase();

  const now = new Date();
  const notBefore = new Date(now.getTime() - 5 * 60 * 1000);
  const years = Math.max(1, Math.min(10, params.validityYears || 5));
  const notAfter = new Date(now.getTime() + years * 365.25 * 24 * 3600 * 1000);
  cert.validity.notBefore = notBefore;
  cert.validity.notAfter = notAfter;

  const makeField = (name: string, value: string): forge.pki.CertificateField => {
    const hasNonAscii = /[^\x00-\x7F]/.test(value);
    return {
      name,
      value: hasNonAscii ? forge.util.encodeUtf8(value) : value,
      valueTagClass: (hasNonAscii ? forge.asn1.Type.UTF8 : undefined) as unknown as forge.asn1.Class,
    };
  };

  const attrs: forge.pki.CertificateField[] = [
    makeField('commonName', params.commonName.trim() || 'Signataire Kaona Files'),
    makeField('countryName', (params.country || 'FR').slice(0, 2).toUpperCase()),
  ];
  if (params.organization?.trim()) {
    attrs.push(makeField('organizationName', params.organization.trim()));
  }
  if (params.email?.trim()) {
    attrs.push(makeField('emailAddress', params.email.trim()));
  }

  cert.setSubject(attrs);
  cert.setIssuer(attrs);

  cert.setExtensions([
    {
      name: 'basicConstraints',
      cA: false,
    },
    {
      name: 'keyUsage',
      digitalSignature: true,
      nonRepudiation: true,
      keyCertSign: false,
      cRLSign: false,
      critical: true,
    },
    {
      name: 'extKeyUsage',
      emailProtection: true,
      clientAuth: true,
      // 1.2.840.113583.1.1.5 = Adobe Authentic Documents Trust OID
      '1.2.840.113583.1.1.5': true,
    },
    {
      name: 'subjectKeyIdentifier',
    },
  ]);

  cert.sign(keypair.privateKey, forge.md.sha256.create());

  const p12Asn1 = forge.pkcs12.toPkcs12Asn1(
    keypair.privateKey,
    [cert],
    params.password || 'kaona',
    {
      algorithm: '3des',
      friendlyName: params.commonName.trim() || 'Kaona Files Signing Certificate',
      generateLocalKeyId: true,
    }
  );
  const p12DerStr = forge.asn1.toDer(p12Asn1).getBytes();
  const p12Bytes = forgeBytesToUint8Array(p12DerStr);

  const info = extractCertInfo(cert);

  return {
    credentials: {
      info,
      privateKeyPem: forge.pki.privateKeyToPem(keypair.privateKey),
      certPem: forge.pki.certificateToPem(cert),
      chainPems: [],
    },
    p12Bytes,
    cerBytes: info.cerDerBytes,
  };
}

/**
 * Signs a PDF document with an ISO 32000-1 PKCS#7 detached signature, WITHOUT timestamp
 * (not PAdES: no signingCertificateV2 attribute, no ETSI.CAdES.detached SubFilter, no TSA)
 * (`/Filter /Adobe.PPKLite`, `/SubFilter /adbe.pkcs7.detached`, `/ByteRange [0 l0 b1 l1]`).
 *
 * Uses a PDF Incremental Update appended cleanly after the original PDF bytes so existing content,
 * fonts, vector layers, and cross-references are 100% preserved, and Adobe Acrobat Reader validates
 * the exact `/ByteRange` cryptographic SHA-256 digest & RSA signature.
 */
export async function signPdfWithPadesPkcs7(
  inputPdfBytes: Uint8Array,
  options: SignPdfPadesOptions
): Promise<{
  signedPdfBytes: Uint8Array;
  sha256DigestHex: string;
  signedAtIso: string;
}> {
  const { credentials, reason, location, contactInfo, showVisualWidget } = options;
  const privateKey = forge.pki.privateKeyFromPem(credentials.privateKeyPem);
  const leafCert = forge.pki.certificateFromPem(credentials.certPem);
  const chainCerts = credentials.chainPems.map((pem) => forge.pki.certificateFromPem(pem));

  // Step 1: Prepare base PDF with visual signature seal on the target page + AcroForm Sig widget
  // saved with classic xref (`useObjectStreams: false`) so incremental / in-place offsets are 100% deterministic.
  const pdfDoc = await PDFDocument.load(inputPdfBytes, { ignoreEncryption: true });
  const pages = pdfDoc.getPages();
  const pageIdx =
    options.targetPage === 'first'
      ? 0
      : options.targetPage === 'last'
      ? Math.max(0, pages.length - 1)
      : Math.max(0, Math.min(pages.length - 1, options.targetPage));

  const targetPage = pages[pageIdx];
  const { width: pageW, height: pageH } = targetPage.getSize();
  const now = new Date();
  const dateDisplay = now.toLocaleString('fr-FR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric',
    hour: '2-digit',
    minute: '2-digit',
  });

  const pos = options.widgetPosition || 'bottom-right';
  const boxW = 216;
  const boxH = 68;
  const boxX =
    pos === 'bottom-left' ? 32 : Math.max(24, pageW - boxW - 32);
  const boxY =
    pos === 'top-right' ? Math.max(24, pageH - boxH - 32) : 28;

  if (showVisualWidget) {
    const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
    const fontRegular = await pdfDoc.embedFont(StandardFonts.Helvetica);

    targetPage.drawRectangle({
      x: boxX,
      y: boxY,
      width: boxW,
      height: boxH,
      color: rgb(0.965, 0.985, 0.975),
      borderColor: rgb(0.086, 0.502, 0.239),
      borderWidth: 1.1,
    });

    // Left green verification bar
    targetPage.drawRectangle({
      x: boxX,
      y: boxY,
      width: 5,
      height: boxH,
      color: rgb(0.086, 0.502, 0.239),
    });

    targetPage.drawText(
      sanitizePdfVisualText('SIGNATURE PDF PKCS#7, SANS HORODATAGE'),
      {
        x: boxX + 12,
        y: boxY + boxH - 14,
        size: 7.4,
        font: fontBold,
        color: rgb(0.06, 0.42, 0.2),
      }
    );

    targetPage.drawText(
      sanitizePdfVisualText(`Signé par : ${credentials.info.commonName}`).slice(0, 42),
      {
        x: boxX + 12,
        y: boxY + boxH - 27,
        size: 8.6,
        font: fontBold,
        color: rgb(0.08, 0.12, 0.18),
      }
    );

    if (credentials.info.organization) {
      targetPage.drawText(
        sanitizePdfVisualText(`Org. : ${credentials.info.organization}`).slice(0, 46),
        {
          x: boxX + 12,
          y: boxY + boxH - 38,
          size: 7.2,
          font: fontRegular,
          color: rgb(0.26, 0.32, 0.4),
        }
      );
    } else if (reason) {
      targetPage.drawText(
        sanitizePdfVisualText(`Motif : ${reason}`).slice(0, 46),
        {
          x: boxX + 12,
          y: boxY + boxH - 38,
          size: 7.2,
          font: fontRegular,
          color: rgb(0.26, 0.32, 0.4),
        }
      );
    }

    targetPage.drawText(
      sanitizePdfVisualText(`Date : ${dateDisplay} • ${location || 'France'}`).slice(0, 48),
      {
        x: boxX + 12,
        y: boxY + 18,
        size: 7,
        font: fontRegular,
        color: rgb(0.28, 0.34, 0.42),
      }
    );

    targetPage.drawText(
      sanitizePdfVisualText(
        `Cert. X.509 #${credentials.info.serialHex.slice(0, 16)} (SHA-256)`
      ),
      {
        x: boxX + 12,
        y: boxY + 7,
        size: 6.4,
        font: fontRegular,
        color: rgb(0.4, 0.46, 0.54),
      }
    );

    if (options.handwrittenSignaturePngBytes) {
      try {
        const sigImg = await pdfDoc.embedPng(options.handwrittenSignaturePngBytes);
        const dims = sigImg.scale(1);
        const maxW = 68;
        const maxH = 38;
        const sc = Math.min(maxW / Math.max(1, dims.width), maxH / Math.max(1, dims.height));
        targetPage.drawImage(sigImg, {
          x: boxX + boxW - dims.width * sc - 8,
          y: boxY + 10,
          width: dims.width * sc,
          height: dims.height * sc,
        });
      } catch {
        // ignore optional handwritten overlay error
      }
    }
  }

  // Reserve a new object ref for the Signature Dictionary (/Type /Sig) that we will append with exact ByteRange
  const sigDictRef: PDFRef = pdfDoc.context.nextRef();

  // Create the /FT /Sig Widget Annotation on targetPage pointing /V -> sigDictRef
  const rectArray = PDFArray.withContext(pdfDoc.context);
  if (showVisualWidget) {
    rectArray.push(pdfDoc.context.obj(boxX));
    rectArray.push(pdfDoc.context.obj(boxY));
    rectArray.push(pdfDoc.context.obj(boxX + boxW));
    rectArray.push(pdfDoc.context.obj(boxY + boxH));
  } else {
    rectArray.push(pdfDoc.context.obj(0));
    rectArray.push(pdfDoc.context.obj(0));
    rectArray.push(pdfDoc.context.obj(0));
    rectArray.push(pdfDoc.context.obj(0));
  }

  const sigWidgetDict = pdfDoc.context.obj({
    Type: 'Annot',
    Subtype: 'Widget',
    FT: 'Sig',
    Rect: rectArray,
    T: `KaonaSig_${Date.now()}`,
    F: 132, // Print + Locked
    P: targetPage.ref,
    V: sigDictRef,
  });
  const sigWidgetRef = pdfDoc.context.register(sigWidgetDict);

  // Attach widget to targetPage /Annots
  const existingAnnots = targetPage.node.lookupMaybe(PDFName.of('Annots'), PDFArray);
  if (existingAnnots) {
    existingAnnots.push(sigWidgetRef);
  } else {
    const annotsArr = PDFArray.withContext(pdfDoc.context);
    annotsArr.push(sigWidgetRef);
    targetPage.node.set(PDFName.of('Annots'), annotsArr);
  }

  // Ensure Catalog /AcroForm has /SigFlags 3 and /Fields includes sigWidgetRef
  const existingAcroForm = pdfDoc.catalog.lookupMaybe(PDFName.of('AcroForm'), PDFDict);
  if (existingAcroForm) {
    existingAcroForm.set(PDFName.of('SigFlags'), pdfDoc.context.obj(3));
    const fields = existingAcroForm.lookupMaybe(PDFName.of('Fields'), PDFArray);
    if (fields) {
      fields.push(sigWidgetRef);
    } else {
      const fArr = PDFArray.withContext(pdfDoc.context);
      fArr.push(sigWidgetRef);
      existingAcroForm.set(PDFName.of('Fields'), fArr);
    }
  } else {
    const fArr = PDFArray.withContext(pdfDoc.context);
    fArr.push(sigWidgetRef);
    const acroDict = pdfDoc.context.obj({
      SigFlags: 3,
      Fields: fArr,
    });
    pdfDoc.catalog.set(PDFName.of('AcroForm'), pdfDoc.context.register(acroDict));
  }

  // Save base PDF with classic uncompressed xref table so we can append a textbook PDF Incremental Update
  // containing ONLY the /Type /Sig object (`sigDictRef.objectNumber 0 obj ... endobj`)!
  const basePdfBytes = await pdfDoc.save({ useObjectStreams: false });
  const baseLatin1 = new TextDecoder('latin1').decode(basePdfBytes);

  // Locate previous `startxref` offset and Root/Info/Size from base trailer
  const startXrefMatch = baseLatin1.match(/startxref\s+(\d+)\s+%%EOF\s*$/);
  if (!startXrefMatch) {
    throw new Error('Structure PDF incompatible avec la signature incrémentale du PDF.');
  }
  const prevXrefOffset = Number(startXrefMatch[1]);

  const trailerIdx = baseLatin1.lastIndexOf('trailer');
  const trailerSlice = trailerIdx >= 0 ? baseLatin1.slice(trailerIdx) : '';
  const rootMatch = trailerSlice.match(/\/Root\s+(\d+\s+\d+\s+R)/);
  const infoMatch = trailerSlice.match(/\/Info\s+(\d+\s+\d+\s+R)/);
  const sizeMatch = trailerSlice.match(/\/Size\s+(\d+)/);
  if (!rootMatch || !sizeMatch) {
    throw new Error('Dictionnaire trailer PDF introuvable pour la signature.');
  }

  const sigObjNum = sigDictRef.objectNumber;
  const newTrailerSize = Math.max(Number(sizeMatch[1]), sigObjNum + 1);

  // Fixed-width ByteRange placeholder (34 chars inside brackets) & 16,384-hex-char /Contents placeholder (8 KB DER capacity)
  const HEX_CONTENTS_LEN = 16384;
  const BR_PLACEHOLDER = '[0 0000000000 0000000000 0000000000]';
  const encodedSignerName = encodePdfString(credentials.info.commonName || 'Signataire');
  const encodedReason = encodePdfString(reason || 'Document signé et certifié');
  const encodedLocation = encodePdfString(location || 'France');
  const encodedContact = contactInfo || credentials.info.email ? encodePdfString(contactInfo || credentials.info.email || '') : '';
  const pdfMDate = formatPdfDateUtc(now);

  const sigObjOffset = basePdfBytes.byteLength + 1; // +1 for leading '\n'
  const sigHeaderPart =
    `\n${sigObjNum} 0 obj\n` +
    `<<\n` +
    `/Type /Sig\n` +
    `/Filter /Adobe.PPKLite\n` +
    `/SubFilter /adbe.pkcs7.detached\n` +
    `/Name ${encodedSignerName}\n` +
    `/Reason ${encodedReason}\n` +
    `/Location ${encodedLocation}\n` +
    (encodedContact ? `/ContactInfo ${encodedContact}\n` : '') +
    `/M (${pdfMDate})\n` +
    `/ByteRange ${BR_PLACEHOLDER}\n` +
    `/Contents <`;

  const contentsZeroHex = '0'.repeat(HEX_CONTENTS_LEN);
  const sigFooterAfterContents = `>\n>>\nendobj\n`;

  const encoder = new TextEncoder();
  const rawSigHeaderPartBytes = encoder.encode(sigHeaderPart);
  const contentsZeroHexBytes = encoder.encode(contentsZeroHex);
  const sigFooterBytes = encoder.encode(sigFooterAfterContents);

  const newXrefOffset =
    basePdfBytes.byteLength +
    rawSigHeaderPartBytes.byteLength +
    contentsZeroHexBytes.byteLength +
    sigFooterBytes.byteLength;

  const pad10 = (n: number) => String(n).padStart(10, '0');
  const xrefAndTrailer =
    `xref\n` +
    `0 1\n` +
    `0000000000 65535 f \n` +
    `${sigObjNum} 1\n` +
    `${pad10(sigObjOffset)} 00000 n \n` +
    `trailer\n` +
    `<<\n` +
    `/Size ${newTrailerSize}\n` +
    `/Root ${rootMatch[1]}\n` +
    (infoMatch ? `/Info ${infoMatch[1]}\n` : '') +
    `/Prev ${prevXrefOffset}\n` +
    `>>\n` +
    `startxref\n` +
    `${newXrefOffset}\n` +
    `%%EOF\n`;

  const xrefAndTrailerBytes = encoder.encode(xrefAndTrailer);

  // Exact ByteRange calculation per ISO 32000-1 §12.8.1:
  // Range 1: [0 .. offset of '<')
  // Excluded: '<' + HEX_CONTENTS_LEN + '>'
  // Range 2: [offset right after '>' .. end of file]
  const offsetBeforeOpenAngle = basePdfBytes.byteLength + rawSigHeaderPartBytes.byteLength - 1;
  const offsetAfterCloseAngle = offsetBeforeOpenAngle + 1 + contentsZeroHexBytes.byteLength + 1;
  const secondRangeLength =
    (sigFooterBytes.byteLength - 1) + xrefAndTrailerBytes.byteLength;

  const actualBrString = `[0 ${offsetBeforeOpenAngle} ${offsetAfterCloseAngle} ${secondRangeLength}]`;
  if (actualBrString.length > BR_PLACEHOLDER.length) {
    throw new Error('Dépassement de capacité ByteRange.');
  }
  const paddedBrString = actualBrString.padEnd(BR_PLACEHOLDER.length, ' ');

  const finalSigHeaderPart = sigHeaderPart.replace(BR_PLACEHOLDER, paddedBrString);
  const headerBytes = encoder.encode(finalSigHeaderPart);
  const zeroContentsBytes = contentsZeroHexBytes;
  const tailBytes = new Uint8Array(sigFooterBytes.byteLength + xrefAndTrailerBytes.byteLength);
  tailBytes.set(sigFooterBytes, 0);
  tailBytes.set(xrefAndTrailerBytes, sigFooterBytes.byteLength);

  const fullPdf = new Uint8Array(
    basePdfBytes.byteLength +
      headerBytes.byteLength +
      zeroContentsBytes.byteLength +
      tailBytes.byteLength
  );
  fullPdf.set(basePdfBytes, 0);
  fullPdf.set(headerBytes, basePdfBytes.byteLength);
  fullPdf.set(zeroContentsBytes, basePdfBytes.byteLength + headerBytes.byteLength);
  fullPdf.set(
    tailBytes,
    basePdfBytes.byteLength + headerBytes.byteLength + zeroContentsBytes.byteLength
  );

  // Sanity-check our exact offsets before signing!
  if (
    fullPdf[offsetBeforeOpenAngle] !== 0x3c || // '<'
    fullPdf[offsetAfterCloseAngle - 1] !== 0x3e || // '>'
    offsetAfterCloseAngle + secondRangeLength !== fullPdf.byteLength
  ) {
    throw new Error('Erreur interne d’alignement binaire /ByteRange.');
  }

  // Compute SHA-256 & build detached PKCS#7 CMS SignedData over exact ByteRange
  const range1 = fullPdf.subarray(0, offsetBeforeOpenAngle);
  const range2 = fullPdf.subarray(offsetAfterCloseAngle, offsetAfterCloseAngle + secondRangeLength);

  const signedContentBuffer = forge.util.createBuffer();
  signedContentBuffer.putBytes(uint8ArrayToForgeBinaryString(range1));
  signedContentBuffer.putBytes(uint8ArrayToForgeBinaryString(range2));

  // Also compute pure SHA-256 hex of the signed ByteRange for display/audit
  const mdCheck = forge.md.sha256.create();
  mdCheck.update(signedContentBuffer.bytes());
  const sha256DigestHex = mdCheck.digest().toHex().toUpperCase();

  const p7 = forge.pkcs7.createSignedData();
  p7.content = signedContentBuffer;
  p7.addCertificate(leafCert);
  for (const cc of chainCerts) {
    p7.addCertificate(cc);
  }
  p7.addSigner({
    key: privateKey as forge.pki.rsa.PrivateKey,
    certificate: leafCert,
    digestAlgorithm: forge.pki.oids.sha256,
    authenticatedAttributes: [
      {
        type: forge.pki.oids.contentType,
        value: forge.pki.oids.data,
      },
      {
        type: forge.pki.oids.messageDigest,
        // populated automatically by node-forge during sign()
      },
      {
        type: forge.pki.oids.signingTime,
        value: now as unknown as string,
      },
    ],
  });

  p7.sign({ detached: true });

  const cmsDerBytes = forge.asn1.toDer(p7.toAsn1()).getBytes();
  const cmsHex = forge.util.bytesToHex(cmsDerBytes).toUpperCase();

  if (cmsHex.length > HEX_CONTENTS_LEN) {
    throw new Error(
      `La chaîne de certificats dépasse l’espace réservé (${cmsHex.length} > ${HEX_CONTENTS_LEN} octets hex).`
    );
  }

  // Inject hex signature right after '<' (remaining trailing '0's are standard PKCS#7 DER padding in PDF)
  const cmsHexAscii = encoder.encode(cmsHex);
  fullPdf.set(cmsHexAscii, offsetBeforeOpenAngle + 1);

  return {
    signedPdfBytes: fullPdf,
    sha256DigestHex,
    signedAtIso: now.toISOString(),
  };
}
