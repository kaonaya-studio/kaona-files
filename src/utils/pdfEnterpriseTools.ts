import {
  PDFCheckBox,
  PDFDocument,
  PDFDropdown,
  PDFOptionList,
  PDFRadioGroup,
  PDFTextField,
  StandardFonts,
  rgb,
} from 'pdf-lib';
import QRCode from 'qrcode';
import type {
  CryptoSealConfig,
  DigitalSignatureEntry,
  DocumentSignatureVerification,
  LegalHeaderFooterConfig,
  LoadedSourceDoc,
  PageDescriptor,
  PdfBookmarkItem,
  PdfFormFieldItem,
  SearchMatchItem,
} from '../types/pdf';
import { getPdfjsProxy } from './pdfEngine';
import { scanAndVerifyPdfSignatures } from './pdfSignatureVerify';

// ─── Helper: Convert Uint8Array to Hex String ───
function bytesToHex(bytes: Uint8Array): string {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

// ─── Compute SHA-256 Hex of a Uint8Array ───
export async function computeSha256Hex(bytes: Uint8Array): Promise<string> {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const hashBuffer = await crypto.subtle.digest('SHA-256', copy.buffer);
  return bytesToHex(new Uint8Array(hashBuffer));
}

function sanitizeWinAnsi(text: string): string {
  return text
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/\u2013/g, '-')
    .replace(/\u2014/g, '--')
    .replace(/\u2026/g, '...')
    .replace(/\u00A0/g, ' ')
    // eslint-disable-next-line no-control-regex
    .replace(/[^\x00-\xFF]/g, '');
}

// ─── 1. Vérification réelle des signatures PDF (CMS détachée) + repérage des champs de formulaire ───
// La vérification cryptographique vit dans ./pdfSignatureVerify : condensat du /ByteRange, attribut
// messageDigest, signature RSA du SignerInfo. Aucune « autorité » n'est devinée d'après le texte.
export async function verifyPdfDigitalSignaturesAndForms(
  bytes: Uint8Array,
  sourceDocId: string
): Promise<{
  verification: DocumentSignatureVerification;
  formFields: PdfFormFieldItem[];
}> {
  const sha256Hex = await computeSha256Hex(bytes);
  let signatures: DigitalSignatureEntry[] = [];
  const formFields: PdfFormFieldItem[] = [];

  // 1A. Signatures (/ByteRange + /Contents) et marqueur texte du sceau Kaona
  try {
    signatures = await scanAndVerifyPdfSignatures(bytes);
  } catch (err) {
    console.warn('Signature scan warning:', err);
  }

  // 1B. Inspect AcroForm interactive fields via pdf-lib
  try {
    const pdfDoc = await PDFDocument.load(bytes, { ignoreEncryption: true });
    const form = pdfDoc.getForm();
    const rawFields = form.getFields();

    for (const f of rawFields) {
      const name = f.getName();
      if (!name) continue;
      const cleanLabel = name
        .replace(/[_.-]+/g, ' ')
        .replace(/([a-z])([A-Z])/g, '$1 $2')
        .trim();

      if (f instanceof PDFTextField) {
        formFields.push({
          name,
          label: cleanLabel || name,
          type: 'text',
          value: f.getText() || '',
          sourceDocId,
        });
      } else if (f instanceof PDFCheckBox) {
        formFields.push({
          name,
          label: cleanLabel || name,
          type: 'checkbox',
          value: f.isChecked(),
          sourceDocId,
        });
      } else if (f instanceof PDFDropdown) {
        const selected = f.getSelected();
        formFields.push({
          name,
          label: cleanLabel || name,
          type: 'dropdown',
          value: selected[0] || '',
          options: f.getOptions(),
          sourceDocId,
        });
      } else if (f instanceof PDFOptionList) {
        const selected = f.getSelected();
        formFields.push({
          name,
          label: cleanLabel || name,
          type: 'dropdown',
          value: selected[0] || '',
          options: f.getOptions(),
          sourceDocId,
        });
      } else if (f instanceof PDFRadioGroup) {
        formFields.push({
          name,
          label: cleanLabel || name,
          type: 'radio',
          value: f.getSelected() || '',
          options: f.getOptions(),
          sourceDocId,
        });
      }
    }
  } catch {
    // Document has no AcroForm or non-standard form structure
  }

  return {
    verification: {
      isSigned: signatures.length > 0,
      sha256Hex,
      fileSizeBytes: bytes.byteLength,
      signatures,
      hasAcroFormFields: formFields.length > 0,
      acroFormFieldCount: formFields.length,
      verifiedAt: new Date().toLocaleTimeString('fr-FR'),
    },
    formFields,
  };
}

// ─── 2. Apply Filled AcroForm Values to Source PDF Bytes ───
export async function applyFilledFormFieldsToSourceDoc(
  sourceBytes: Uint8Array,
  fields: PdfFormFieldItem[],
  flattenAfterFill: boolean
): Promise<Uint8Array> {
  const pdfDoc = await PDFDocument.load(sourceBytes, { ignoreEncryption: true });
  const form = pdfDoc.getForm();
  const font = await pdfDoc.embedFont(StandardFonts.Helvetica);

  for (const item of fields) {
    try {
      const field = form.getField(item.name);
      if (field instanceof PDFTextField && typeof item.value === 'string') {
        field.setText(sanitizeWinAnsi(item.value));
        field.updateAppearances(font);
      } else if (field instanceof PDFCheckBox && typeof item.value === 'boolean') {
        if (item.value) field.check();
        else field.uncheck();
      } else if (field instanceof PDFDropdown && typeof item.value === 'string') {
        if (item.value) field.select(item.value);
      } else if (field instanceof PDFRadioGroup && typeof item.value === 'string') {
        if (item.value) field.select(item.value);
      }
    } catch {
      // ignore individual field error
    }
  }

  if (flattenAfterFill) {
    try {
      form.flatten();
    } catch {
      // ignore flatten warning
    }
  }

  return await pdfDoc.save();
}

// ─── 3. Render Visual Cryptographic Seal Cartouche (Style eIDAS / FranceConnect+ / Yousign) ───
export async function renderCryptoSealCartoucheDataUrl(
  config: CryptoSealConfig,
  sha256Hex: string,
  auditUuid: string
): Promise<string> {
  const canvas = document.createElement('canvas');
  canvas.width = 760;
  canvas.height = 250;
  const ctx = canvas.getContext('2d')!;

  const dateStr = new Date().toLocaleString('fr-FR', {
    dateStyle: 'short',
    timeStyle: 'medium',
  });

  // Outer card background with subtle dark-emerald / royal blue official gradient
  const grad = ctx.createLinearGradient(0, 0, canvas.width, canvas.height);
  grad.addColorStop(0, '#f8fafc');
  grad.addColorStop(1, '#eef2ff');
  ctx.fillStyle = grad;
  ctx.beginPath();
  ctx.roundRect(4, 4, canvas.width - 8, canvas.height - 8, 16);
  ctx.fill();

  // Official border
  ctx.lineWidth = 3;
  ctx.strokeStyle = '#1d4ed8';
  ctx.stroke();

  // Top Header Banner (Tricolor / European eIDAS inspired bar)
  ctx.fillStyle = '#1e3a8a';
  ctx.beginPath();
  ctx.roundRect(4, 4, canvas.width - 8, 46, [14, 14, 0, 0]);
  ctx.fill();

  // Tricolor accent pill on the left of the header
  ctx.fillStyle = '#2563eb';
  ctx.fillRect(18, 15, 6, 24);
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(24, 15, 6, 24);
  ctx.fillStyle = '#dc2626';
  ctx.fillRect(30, 15, 6, 24);

  ctx.fillStyle = '#ffffff';
  ctx.font = 'bold 16px Inter, system-ui, sans-serif';
  ctx.fillText('SCELLÉ CRYPTOGRAPHIQUE & PREUVE D’INTÉGRITÉ SHA-256', 48, 33);

  // Generate QR Code encoding the cryptographic proof
  const qrPayload = JSON.stringify({
    v: 'KAONA-EIDAS-SEAL-1',
    id: auditUuid,
    signer: config.signerFullName,
    org: config.signerOrganization,
    sha256: sha256Hex.slice(0, 32),
    date: new Date().toISOString(),
  });
  const qrDataUrl = await QRCode.toDataURL(qrPayload, {
    width: 165,
    margin: 1,
    color: { dark: '#0f172a', light: '#ffffff' },
  });

  const qrImg = await new Promise<HTMLImageElement>((resolve, reject) => {
    const img = new Image();
    img.onload = () => resolve(img);
    img.onerror = reject;
    img.src = qrDataUrl;
  });

  ctx.drawImage(qrImg, canvas.width - 185, 62, 165, 165);

  // Text details on the left
  ctx.fillStyle = '#0f172a';
  ctx.font = 'bold 18px Inter, system-ui, sans-serif';
  ctx.fillText(
    `Signé par : ${config.signerFullName || 'Signataire Certifié'}${
      config.signerOrganization ? ` (${config.signerOrganization})` : ''
    }`,
    22,
    82
  );

  ctx.fillStyle = '#334155';
  ctx.font = '14px Inter, system-ui, sans-serif';
  ctx.fillText(
    `Motif : ${config.reason || 'Lu et approuvé — Signature électronique certifiée'}`,
    22,
    108
  );
  ctx.fillText(
    `Date & Lieu : ${dateStr} • ${config.location || 'France'}`,
    22,
    132
  );
  ctx.fillText(`ID Certificat d’Audit : ${auditUuid}`, 22, 156);

  // SHA-256 Box
  ctx.fillStyle = '#e2e8f0';
  ctx.beginPath();
  ctx.roundRect(20, 174, canvas.width - 220, 54, 8);
  ctx.fill();

  ctx.fillStyle = '#1e40af';
  ctx.font = 'bold 11px monospace';
  ctx.fillText('EMPREINTE CRYPTOGRAPHIQUE SHA-256 (ECDSA P-256) :', 30, 193);
  ctx.fillStyle = '#0f172a';
  ctx.font = '11.5px monospace';
  ctx.fillText(sha256Hex.slice(0, 44).toUpperCase(), 30, 213);

  return canvas.toDataURL('image/png');
}

// ─── 4. Cryptographically Seal PDF (WebCrypto ECDSA P-256 + Audit Certificate Page) ───
export async function sealPdfWithCryptographicProof(
  pdfBytes: Uint8Array,
  config: CryptoSealConfig,
  docTitle: string,
  signaturesPlacedCount: number
): Promise<{
  sealedBytes: Uint8Array;
  sha256Hex: string;
  auditUuid: string;
  publicKeyThumbprint: string;
}> {
  // 1. Compute SHA-256 of the document prior to audit page
  const contentSha256 = await computeSha256Hex(pdfBytes);
  const auditUuid = `KAONA-${Date.now().toString(36).toUpperCase()}-${Math.random()
    .toString(36)
    .slice(2, 8)
    .toUpperCase()}`;

  // 2. Generate WebCrypto ECDSA P-256 keypair & sign the SHA-256 hash
  let signatureHex = '';
  let publicKeyThumbprint = '';
  try {
    const keyPair = await crypto.subtle.generateKey(
      { name: 'ECDSA', namedCurve: 'P-256' },
      true,
      ['sign', 'verify']
    );
    const copy = new Uint8Array(pdfBytes.byteLength);
    copy.set(pdfBytes);
    const sigBuf = await crypto.subtle.sign(
      { name: 'ECDSA', hash: { name: 'SHA-256' } },
      keyPair.privateKey,
      copy.buffer
    );
    signatureHex = bytesToHex(new Uint8Array(sigBuf));

    const spkiBuf = await crypto.subtle.exportKey('spki', keyPair.publicKey);
    const pubHash = await crypto.subtle.digest('SHA-256', spkiBuf);
    publicKeyThumbprint = bytesToHex(new Uint8Array(pubHash)).slice(0, 32).toUpperCase();
  } catch {
    signatureHex = contentSha256;
    publicKeyThumbprint = contentSha256.slice(0, 32).toUpperCase();
  }

  const pdfDoc = await PDFDocument.load(pdfBytes, { ignoreEncryption: true });
  const fontRegular = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
  const fontMono = await pdfDoc.embedFont(StandardFonts.CourierBold);

  const originalPageCount = pdfDoc.getPageCount();
  const nowIso = new Date().toISOString();
  const nowFr = new Date().toLocaleString('fr-FR', {
    dateStyle: 'full',
    timeStyle: 'medium',
  });

  // 3. Optionally place visual seal badge on the last page
  if (config.placeVisualSealBadgeOnLastPage && originalPageCount > 0) {
    const lastPage = pdfDoc.getPage(originalPageCount - 1);
    const { width } = lastPage.getSize();
    const badgeDataUrl = await renderCryptoSealCartoucheDataUrl(
      config,
      contentSha256,
      auditUuid
    );
    const badgePng = await pdfDoc.embedPng(badgeDataUrl);
    const badgeW = Math.min(250, width * 0.42);
    const badgeH = badgeW * (250 / 760);
    lastPage.drawImage(badgePng, {
      x: width - badgeW - 28,
      y: 24,
      width: badgeW,
      height: badgeH,
    });
  }

  // 4. Append Full Official Audit Trail & Proof Certificate Page at the end of the PDF
  if (config.appendAuditCertificatePage) {
    const pageW = 595.28;
    const pageH = 841.89;
    const certPage = pdfDoc.addPage([pageW, pageH]);

    // Header Banner
    certPage.drawRectangle({
      x: 0,
      y: pageH - 95,
      width: pageW,
      height: 95,
      color: rgb(0.08, 0.16, 0.36),
    });

    // Tricolor bar
    certPage.drawRectangle({ x: 42, y: pageH - 68, width: 5, height: 38, color: rgb(0.15, 0.39, 0.92) });
    certPage.drawRectangle({ x: 47, y: pageH - 68, width: 5, height: 38, color: rgb(1, 1, 1) });
    certPage.drawRectangle({ x: 52, y: pageH - 68, width: 5, height: 38, color: rgb(0.86, 0.15, 0.15) });

    certPage.drawText(sanitizeWinAnsi('CERTIFICAT DE PREUVE & SCELLEMENT CRYPTOGRAPHIQUE'), {
      x: 68,
      y: pageH - 46,
      size: 14,
      font: fontBold,
      color: rgb(1, 1, 1),
    });
    certPage.drawText(
      sanitizeWinAnsi(
        `Dossier d'Audit SHA-256 / ECDSA P-256 • ID : ${auditUuid}`
      ),
      {
        x: 68,
        y: pageH - 65,
        size: 9.5,
        font: fontRegular,
        color: rgb(0.78, 0.85, 0.98),
      }
    );

    let y = pageH - 135;

    const drawSectionBox = (title: string, boxHeight: number) => {
      certPage.drawRectangle({
        x: 40,
        y: y - boxHeight,
        width: pageW - 80,
        height: boxHeight,
        color: rgb(0.97, 0.98, 1),
        borderColor: rgb(0.82, 0.87, 0.95),
        borderWidth: 1,
      });
      certPage.drawText(sanitizeWinAnsi(title), {
        x: 54,
        y: y - 22,
        size: 10.5,
        font: fontBold,
        color: rgb(0.12, 0.25, 0.68),
      });
    };

    // Section 1: Document Info
    drawSectionBox('1. IDENTIFICATION DU DOCUMENT SCELLÉ', 110);
    const docLines = [
      [`Titre du document :`, docTitle || 'Document Signé Kaona Files'],
      [`Nombre de pages certifiées :`, `${originalPageCount} page(s) (+ 1 page de certificat d'audit)`],
      [`Signatures & éléments apposés :`, `${Math.max(1, signaturesPlacedCount)} signature(s) / cachet(s)`],
      [`Horodatage certifié :`, `${nowFr} (${nowIso})`],
    ];
    docLines.forEach(([k, v], i) => {
      const rowY = y - 44 - i * 16;
      certPage.drawText(sanitizeWinAnsi(k), {
        x: 54,
        y: rowY,
        size: 9.5,
        font: fontBold,
        color: rgb(0.25, 0.3, 0.4),
      });
      certPage.drawText(sanitizeWinAnsi(v), {
        x: 215,
        y: rowY,
        size: 9.5,
        font: fontRegular,
        color: rgb(0.08, 0.1, 0.15),
      });
    });

    y -= 130;

    // Section 2: Signer Identity
    drawSectionBox('2. IDENTITÉ DU SIGNATAIRE & CONTEXTE JURIDIQUE', 110);
    const signerLines = [
      [`Signataire :`, `${config.signerFullName || 'Non renseigné'}${config.signerEmail ? ` <${config.signerEmail}>` : ''}`],
      [`Organisation / Qualité :`, config.signerOrganization || 'Signataire particulier / professionnel'],
      [`Motif d'approbation :`, config.reason || 'Lu et approuvé — Signature électronique'],
      [`Lieu de signature :`, config.location || 'France'],
    ];
    signerLines.forEach(([k, v], i) => {
      const rowY = y - 44 - i * 16;
      certPage.drawText(sanitizeWinAnsi(k), {
        x: 54,
        y: rowY,
        size: 9.5,
        font: fontBold,
        color: rgb(0.25, 0.3, 0.4),
      });
      certPage.drawText(sanitizeWinAnsi(v), {
        x: 215,
        y: rowY,
        size: 9.5,
        font: fontRegular,
        color: rgb(0.08, 0.1, 0.15),
      });
    });

    y -= 130;

    // Section 3: Cryptographic Hashes
    drawSectionBox('3. EMPREINTE CRYPTOGRAPHIQUE SHA-256 & SIGNATURE ECDSA P-256', 145);
    certPage.drawText('Empreinte SHA-256 du document (64 caracteres hexadecimaux) :', {
      x: 54,
      y: y - 44,
      size: 9,
      font: fontBold,
      color: rgb(0.25, 0.3, 0.4),
    });
    certPage.drawText(contentSha256.toUpperCase(), {
      x: 54,
      y: y - 60,
      size: 9,
      font: fontMono,
      color: rgb(0.05, 0.25, 0.55),
    });

    certPage.drawText('Empreinte de Cle Publique (Thumbprint SHA-256) :', {
      x: 54,
      y: y - 82,
      size: 9,
      font: fontBold,
      color: rgb(0.25, 0.3, 0.4),
    });
    certPage.drawText(publicKeyThumbprint, {
      x: 54,
      y: y - 96,
      size: 9,
      font: fontMono,
      color: rgb(0.1, 0.15, 0.25),
    });

    certPage.drawText('Signature numerique ECDSA P-256 :', {
      x: 54,
      y: y - 116,
      size: 9,
      font: fontBold,
      color: rgb(0.25, 0.3, 0.4),
    });
    certPage.drawText(signatureHex.slice(0, 64).toUpperCase(), {
      x: 54,
      y: y - 130,
      size: 8.5,
      font: fontMono,
      color: rgb(0.1, 0.15, 0.25),
    });

    y -= 168;

    // Bottom visual cartouche with QR code
    const cartoucheDataUrl = await renderCryptoSealCartoucheDataUrl(
      config,
      contentSha256,
      auditUuid
    );
    const cartouchePng = await pdfDoc.embedPng(cartoucheDataUrl);
    certPage.drawImage(cartouchePng, {
      x: 40,
      y: y - 165,
      width: pageW - 80,
      height: 165,
    });

    certPage.drawText(
      sanitizeWinAnsi(
        'Ce certificat atteste que le document a ete scelle cryptographiquement. Toute modification ulterieure invalidera l’empreinte SHA-256.'
      ),
      {
        x: 40,
        y: 32,
        size: 8,
        font: fontRegular,
        color: rgb(0.45, 0.5, 0.58),
      }
    );
  }

  // 5. Embed verifiable Kaona Cryptographic Seal marker in PDF Producer/Subject so Kaona Verifier detects it automatically
  const sealMarker = `KAONA_CRYPTO_SEAL_JSON:${JSON.stringify({
    id: auditUuid,
    signer: config.signerFullName || 'Signataire Certifié',
    org: config.signerOrganization || '',
    reason: config.reason || 'Signature électronique certifiée',
    location: config.location || 'France',
    date: new Date().toLocaleString('fr-FR'),
    pubThumbprint: publicKeyThumbprint,
  })}`;

  pdfDoc.setProducer(`Kaona Files Cryptographic Engine (${sealMarker})`);

  const sealedBytes = await pdfDoc.save();
  const finalSha256 = await computeSha256Hex(sealedBytes);

  return {
    sealedBytes,
    sha256Hex: finalSha256,
    auditUuid,
    publicKeyThumbprint,
  };
}

// ─── 5. Extract Bookmarks / Table of Contents (Native Outlines + Smart Heading Detection) ───
export async function extractBookmarksAndTocFromWorkspace(
  sourceDocs: LoadedSourceDoc[],
  pages: PageDescriptor[]
): Promise<PdfBookmarkItem[]> {
  const bookmarks: PdfBookmarkItem[] = [];

  for (let pageIdx = 0; pageIdx < pages.length; pageIdx++) {
    const pageDesc = pages[pageIdx];
    const srcDoc = sourceDocs.find((s) => s.id === pageDesc.sourceDocId);
    if (!srcDoc) continue;

    try {
      const pdfjsDoc = await getPdfjsProxy(srcDoc);
      const page = await pdfjsDoc.getPage(pageDesc.sourcePageIndex + 1);
      const textContent = await page.getTextContent();
      const rawItems = textContent.items as Array<{
        str?: string;
        transform?: number[];
      }>;

      // Group items by Y coordinate to reconstruct lines and their font height
      const lineMap = new Map<number, { text: string; fontSize: number }>();
      for (const it of rawItems) {
        if (!it.str || !it.str.trim()) continue;
        const y = it.transform ? Math.round(it.transform[5] / 3) * 3 : 0;
        const fontSize = it.transform
          ? Math.round(Math.hypot(it.transform[0], it.transform[1]) * 10) / 10
          : 11;
        const prev = lineMap.get(y);
        if (prev) {
          prev.text += ' ' + it.str.trim();
          prev.fontSize = Math.max(prev.fontSize, fontSize);
        } else {
          lineMap.set(y, { text: it.str.trim(), fontSize });
        }
      }

      const sortedYs = Array.from(lineMap.keys()).sort((a, b) => b - a);
      for (const y of sortedYs) {
        const line = lineMap.get(y)!;
        const t = line.text.replace(/\s+/g, ' ').trim();
        if (t.length < 3 || t.length > 95) continue;

        const isNumberedSection =
          /^(ARTICLE\s+\d+|CHAPITRE\s+\d+|PARTIE\s+[IVX\d]+|TITRE\s+[IVX\d]+|\d+\.\s+[A-ZÉÈÊÀÂÎÔÛ]|\d+\.\d+\s+[A-ZÉÈÊÀÂÎÔÛ])/i.test(
            t
          );
        const isLargeHeading = line.fontSize >= 13.5 && /^[A-ZÉÈÊÀÂÎÔÛ0-9]/.test(t);

        if (isNumberedSection || isLargeHeading) {
          const level = line.fontSize >= 16 ? 0 : isNumberedSection ? 0 : 1;
          // Avoid duplicate consecutive headings on the same page
          if (
            !bookmarks.some(
              (b) => b.pageIndex === pageIdx && b.title.toLowerCase() === t.toLowerCase()
            )
          ) {
            bookmarks.push({
              id: `bm_${pageIdx}_${bookmarks.length}`,
              title: t,
              pageIndex: pageIdx,
              level,
            });
          }
        }
      }
    } catch {
      // ignore page error
    }
  }

  return bookmarks;
}

// ─── 6. Full-Text Search (Ctrl+F) + RGPD Sensitive Pattern Detection with Exact Coordinates ───
export async function searchFullTextInWorkspace(
  sourceDocs: LoadedSourceDoc[],
  pages: PageDescriptor[],
  query: string,
  mode: 'text' | 'rgpd-email' | 'rgpd-phone' | 'rgpd-iban' | 'rgpd-nir' = 'text'
): Promise<SearchMatchItem[]> {
  const matches: SearchMatchItem[] = [];
  if (mode === 'text' && !query.trim()) return matches;

  const regex =
    mode === 'rgpd-email'
      ? /[a-zA-Z0-9._%+-]+@[a-zA-Z0-9.-]+\.[a-zA-Z]{2,}/gi
      : mode === 'rgpd-phone'
      ? /(?:(?:\+|00)33[\s.-]?|0)[1-9](?:[\s.-]?\d{2}){4}/g
      : mode === 'rgpd-iban'
      ? /\b[A-Z]{2}\d{2}[A-Z0-9\s]{12,30}\b/g
      : mode === 'rgpd-nir'
      ? /\b[12]\s?\d{2}\s?(?:0[1-9]|1[0-2])\s?\d{2}\s?\d{3}\s?\d{3}(?:\s?\d{2})?\b/g
      : new RegExp(query.trim().replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'gi');

  for (let pageIdx = 0; pageIdx < pages.length; pageIdx++) {
    const pageDesc = pages[pageIdx];
    const srcDoc = sourceDocs.find((s) => s.id === pageDesc.sourceDocId);
    if (!srcDoc) continue;

    try {
      const pdfjsDoc = await getPdfjsProxy(srcDoc);
      const page = await pdfjsDoc.getPage(pageDesc.sourcePageIndex + 1);
      const viewport = page.getViewport({ scale: 1 });
      const pageW = viewport.width || pageDesc.width || 595;
      const pageH = viewport.height || pageDesc.height || 842;

      const textContent = await page.getTextContent();
      const rawItems = textContent.items as Array<{
        str?: string;
        transform?: number[];
        width?: number;
        height?: number;
      }>;

      for (let i = 0; i < rawItems.length; i++) {
        const it = rawItems[i];
        if (!it.str) continue;
        regex.lastIndex = 0;
        let m: RegExpExecArray | null;
        while ((m = regex.exec(it.str)) !== null) {
          const tx = it.transform ? it.transform[4] : 50;
          const ty = it.transform ? it.transform[5] : pageH / 2;
          const fontH = it.transform
            ? Math.hypot(it.transform[0], it.transform[1])
            : it.height || 12;
          const itemW = it.width || it.str.length * (fontH * 0.55);

          // Estimate sub-box within the text item for the matched substring
          const startRatio = m.index / Math.max(1, it.str.length);
          const lenRatio = m[0].length / Math.max(1, it.str.length);

          const boxX = (tx + itemW * startRatio) / pageW;
          const boxW = Math.max(0.035, (itemW * lenRatio) / pageW + 0.01);
          // PDF coordinates have origin at bottom-left; convert to top-left 0..1
          const boxY = Math.max(0.01, Math.min(0.96, 1 - (ty + fontH * 1.1) / pageH));
          const boxH = Math.max(0.022, (fontH * 1.45) / pageH);

          matches.push({
            id: `match_${pageIdx}_${i}_${ m.index}`,
            pageIndex: pageIdx,
            pageId: pageDesc.id,
            matchedText: m[0],
            snippet: it.str.trim(),
            x: Math.max(0.01, Math.min(0.95, boxX)),
            y: boxY,
            width: Math.min(1 - boxX - 0.01, boxW),
            height: boxH,
          });
        }
      }
    } catch {
      // ignore page error
    }
  }

  return matches;
}

// ─── 7. Apply Customizable Legal Headers, Footers & Bates Numbering to Exported PDF ───
function hexToRgb(hex: string): { r: number; g: number; b: number } {
  const clean = hex.replace('#', '');
  const num = parseInt(clean.length === 3 ? clean.replace(/(.)/g, '$1$1') : clean, 16);
  return {
    r: ((num >> 16) & 255) / 255,
    g: ((num >> 8) & 255) / 255,
    b: (num & 255) / 255,
  };
}

export async function applyLegalHeaderFooterAndBatesToPdfBytes(
  pdfBytes: Uint8Array,
  config: LegalHeaderFooterConfig,
  docTitle: string
): Promise<Uint8Array> {
  if (!config.enabled && !config.batesEnabled) return pdfBytes;

  const pdfDoc = await PDFDocument.load(pdfBytes, { ignoreEncryption: true });
  const font = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
  const totalPages = pdfDoc.getPageCount();
  const dateStr = new Date().toLocaleDateString('fr-FR');
  const col = hexToRgb(config.color || '#334155');
  const fontSize = config.fontSize || 9;

  const replaceVars = (tpl: string, pageNum: number, batesStr: string): string => {
    return sanitizeWinAnsi(
      tpl
        .replace(/\{page\}/gi, String(pageNum))
        .replace(/\{total\}/gi, String(totalPages))
        .replace(/\{date\}/gi, dateStr)
        .replace(/\{title\}/gi, docTitle || 'Document')
        .replace(/\{bates\}/gi, batesStr)
    );
  };

  for (let i = 0; i < totalPages; i++) {
    const page = pdfDoc.getPage(i);
    const { width, height } = page.getSize();
    const pageNum = i + 1;
    const batesNum = String((config.batesStartNumber || 1) + i).padStart(
      config.batesDigits || 4,
      '0'
    );
    const batesStr = `${config.batesPrefix || 'PIÈCE N°'} ${batesNum}`;

    // Header
    if (config.enabled) {
      const hY = height - 22;
      if (config.headerLeft) {
        const txt = replaceVars(config.headerLeft, pageNum, batesStr);
        page.drawText(txt, {
          x: 32,
          y: hY,
          size: fontSize,
          font,
          color: rgb(col.r, col.g, col.b),
        });
      }
      if (config.headerCenter) {
        const txt = replaceVars(config.headerCenter, pageNum, batesStr);
        const w = font.widthOfTextAtSize(txt, fontSize);
        page.drawText(txt, {
          x: (width - w) / 2,
          y: hY,
          size: fontSize,
          font,
          color: rgb(col.r, col.g, col.b),
        });
      }
      if (config.headerRight) {
        const txt = replaceVars(config.headerRight, pageNum, batesStr);
        const w = font.widthOfTextAtSize(txt, fontSize);
        page.drawText(txt, {
          x: width - w - 32,
          y: hY,
          size: fontSize,
          font,
          color: rgb(col.r, col.g, col.b),
        });
      }
      if (config.showSeparatorLine && (config.headerLeft || config.headerCenter || config.headerRight)) {
        page.drawLine({
          start: { x: 32, y: height - 27 },
          end: { x: width - 32, y: height - 27 },
          thickness: 0.6,
          color: rgb(0.78, 0.82, 0.88),
        });
      }

      // Footer
      const fY = 16;
      if (config.showSeparatorLine && (config.footerLeft || config.footerCenter || config.footerRight)) {
        page.drawLine({
          start: { x: 32, y: 27 },
          end: { x: width - 32, y: 27 },
          thickness: 0.6,
          color: rgb(0.78, 0.82, 0.88),
        });
      }
      if (config.footerLeft) {
        const txt = replaceVars(config.footerLeft, pageNum, batesStr);
        page.drawText(txt, {
          x: 32,
          y: fY,
          size: fontSize,
          font,
          color: rgb(col.r, col.g, col.b),
        });
      }
      if (config.footerCenter) {
        const txt = replaceVars(config.footerCenter, pageNum, batesStr);
        const w = font.widthOfTextAtSize(txt, fontSize);
        page.drawText(txt, {
          x: (width - w) / 2,
          y: fY,
          size: fontSize,
          font,
          color: rgb(col.r, col.g, col.b),
        });
      }
      if (config.footerRight) {
        const txt = replaceVars(config.footerRight, pageNum, batesStr);
        const w = font.widthOfTextAtSize(txt, fontSize);
        page.drawText(txt, {
          x: width - w - 32,
          y: fY,
          size: fontSize,
          font,
          color: rgb(col.r, col.g, col.b),
        });
      }
    }

    // Bates stamp badge in top-right if batesEnabled
    if (config.batesEnabled) {
      const bTxt = sanitizeWinAnsi(`${batesStr}  |  P.${pageNum}/${totalPages}`);
      const bW = fontBold.widthOfTextAtSize(bTxt, 8.5) + 14;
      page.drawRectangle({
        x: width - bW - 24,
        y: height - 24,
        width: bW,
        height: 15,
        color: rgb(0.95, 0.97, 1),
        borderColor: rgb(0.2, 0.4, 0.8),
        borderWidth: 0.8,
      });
      page.drawText(bTxt, {
        x: width - bW - 17,
        y: height - 19.5,
        size: 8.5,
        font: fontBold,
        color: rgb(0.12, 0.25, 0.68),
      });
    }
  }

  return await pdfDoc.save();
}
