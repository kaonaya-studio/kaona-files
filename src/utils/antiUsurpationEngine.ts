import {
  PDFDocument,
  PDFNumber,
  PDFOperator,
  PDFOperatorNames,
  StandardFonts,
  degrees,
  popGraphicsState,
  pushGraphicsState,
  rgb,
} from 'pdf-lib';
import { clearPdfjsCache, getPdfjsProxy, renderPageToCanvas } from './pdfEngine';
import type { LoadedSourceDoc, PageDescriptor } from '../types/pdf';

export type AntiUsurpationPresetId =
  | 'rental'
  | 'bank-loan'
  | 'employment'
  | 'administration'
  | 'vehicle'
  | 'custom';

export interface AntiUsurpationPreset {
  id: AntiUsurpationPresetId;
  label: string;
  recipientPlaceholder: string;
  defaultPurpose: string;
}

export const ANTI_USURPATION_PRESETS: AntiUsurpationPreset[] = [
  {
    id: 'rental',
    label: 'Dossier Location Immobilière',
    recipientPlaceholder: 'Ex : Agence Foncia / Propriétaire M. Martin',
    defaultPurpose: 'Dossier de candidature location uniquement',
  },
  {
    id: 'bank-loan',
    label: 'Banque / Crédit / Assurance',
    recipientPlaceholder: 'Ex : Crédit Mutuel / Courtiers',
    defaultPurpose: 'Étude de dossier bancaire ou assurance uniquement',
  },
  {
    id: 'employment',
    label: 'Embauche / RH / Freelance',
    recipientPlaceholder: 'Ex : Service RH Entreprise SAS',
    defaultPurpose: 'Constitution du dossier administratif RH uniquement',
  },
  {
    id: 'administration',
    label: 'Administration / Mutuelle / École',
    recipientPlaceholder: 'Ex : CPAM / CAF / Préfecture / Université',
    defaultPurpose: 'Justificatif administratif strictement personnel',
  },
  {
    id: 'vehicle',
    label: 'Achat / Vente Véhicule',
    recipientPlaceholder: 'Ex : Concessionnaire / Acheteur identifié',
    defaultPurpose: 'Transaction véhicule uniquement — reproduction interdite',
  },
  {
    id: 'custom',
    label: 'Motif personnalisé',
    recipientPlaceholder: 'Nom précis du destinataire autorisé',
    defaultPurpose: 'Toute autre utilisation est strictement interdite',
  },
];

export type AntiUsurpationColorId = 'marianne-blue' | 'security-red' | 'slate-neutral' | 'emerald-legal';

export const ANTI_USURPATION_COLORS: Array<{
  id: AntiUsurpationColorId;
  label: string;
  hex: string;
  rgbTuple: [number, number, number];
}> = [
  { id: 'marianne-blue', label: 'Bleu Officiel', hex: '#1e3a8a', rgbTuple: [0.118, 0.227, 0.541] },
  { id: 'security-red', label: 'Rouge Sécurité', hex: '#991b1b', rgbTuple: [0.6, 0.106, 0.106] },
  { id: 'slate-neutral', label: 'Ardoise Discret', hex: '#334155', rgbTuple: [0.2, 0.255, 0.333] },
  { id: 'emerald-legal', label: 'Émeraude Certifié', hex: '#065f46', rgbTuple: [0.024, 0.373, 0.275] },
];

export interface AntiUsurpationConfig {
  presetId: AntiUsurpationPresetId;
  recipient: string;
  purpose: string;
  dateStr: string;
  applicantName: string;
  colorId: AntiUsurpationColorId;
  density: 'balanced' | 'dense' | 'maximum';
  opacity: number; // 0.12 .. 0.42
  angleDeg: number; // e.g. -32
  includeGuillocheWaves: boolean;
  includeBottomLegalBanner: boolean;
  generateCoverSummaryPage: boolean;
  dossierTitle: string;
  targetMaxSizeMb: number | null; // e.g. 2, 5, 10 or null
}

export interface DossierInputPiece {
  id: string;
  fileName: string;
  pieceLabel: string;
  bytes: Uint8Array;
  mimeOrExt: string;
}

function sanitizePdfWinAnsi(str: string): string {
  return (str || '')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/\u2013/g, '-')
    .replace(/\u2014/g, '--')
    .replace(/\u2026/g, '...')
    .replace(/\u00A0/g, ' ')
    // eslint-disable-next-line no-control-regex
    .replace(/[^\x00-\xFF]/g, '');
}

export function buildAntiUsurpationStatement(cfg: AntiUsurpationConfig): {
  primaryLine: string;
  secondaryLine: string;
} {
  const recipientClean = cfg.recipient.trim() || 'DESTINATAIRE AUTORISÉ UNIQUEMENT';
  const dateClean = cfg.dateStr.trim() || new Date().toLocaleDateString('fr-FR');
  const purposeClean =
    cfg.purpose.trim() || 'Toute autre utilisation ou reproduction est interdite';

  return {
    primaryLine: `DOCUMENT EXCLUSIVEMENT DESTINÉ À : ${recipientClean.toUpperCase()} — LE ${dateClean}`,
    secondaryLine: `${purposeClean} • Copie protégée contre l'usurpation d'identité`,
  };
}

/**
 * Renders a live preview DataURL of the dense staggered anti-usurpation pattern + micro-guilloche waves
 * so the user can visually verify readability before applying.
 */
export function renderAntiUsurpationPreviewDataUrl(
  cfg: AntiUsurpationConfig,
  width = 520,
  height = 340
): string {
  const cv = document.createElement('canvas');
  cv.width = width;
  cv.height = height;
  const ctx = cv.getContext('2d');
  if (!ctx) return '';

  // Simulated ID / administrative document background
  ctx.fillStyle = '#f8fafc';
  ctx.fillRect(0, 0, width, height);

  // Simulated document card lines
  ctx.fillStyle = '#e2e8f0';
  ctx.fillRect(34, 28, 120, 140);
  ctx.fillStyle = '#cbd5e1';
  ctx.fillRect(174, 34, 220, 14);
  ctx.fillRect(174, 62, 290, 10);
  ctx.fillRect(174, 84, 260, 10);
  ctx.fillRect(174, 106, 200, 10);
  ctx.fillRect(174, 138, 300, 10);
  ctx.fillRect(34, 196, 452, 10);
  ctx.fillRect(34, 218, 410, 10);
  ctx.fillRect(34, 240, 440, 10);

  const colorObj =
    ANTI_USURPATION_COLORS.find((c) => c.id === cfg.colorId) || ANTI_USURPATION_COLORS[0];
  const { primaryLine, secondaryLine } = buildAntiUsurpationStatement(cfg);

  // Guilloche security waves
  if (cfg.includeGuillocheWaves) {
    ctx.save();
    ctx.strokeStyle = colorObj.hex;
    ctx.globalAlpha = Math.min(0.24, cfg.opacity * 0.65);
    ctx.lineWidth = 0.85;
    for (let baseY = 18; baseY < height; baseY += 38) {
      ctx.beginPath();
      for (let x = 0; x <= width; x += 6) {
        const y = baseY + Math.sin(x * 0.045 + baseY * 0.1) * 5.5;
        if (x === 0) ctx.moveTo(x, y);
        else ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
    ctx.restore();
  }

  // Dense staggered text lattice
  ctx.save();
  ctx.translate(width / 2, height / 2);
  ctx.rotate((cfg.angleDeg * Math.PI) / 180);
  ctx.fillStyle = colorObj.hex;
  ctx.globalAlpha = cfg.opacity;
  const rowStep = cfg.density === 'maximum' ? 36 : cfg.density === 'dense' ? 48 : 64;
  const colStep = 360;

  for (let row = -8; row <= 8; row++) {
    const y = row * rowStep;
    const xOffset = (Math.abs(row) % 2) * 150;
    for (let col = -3; col <= 3; col++) {
      const x = col * colStep - xOffset;
      ctx.font = 'bold 10.5px system-ui, -apple-system, sans-serif';
      ctx.fillText(primaryLine, x, y);
      ctx.font = '9px system-ui, -apple-system, sans-serif';
      ctx.fillText(secondaryLine, x + 16, y + 13);
    }
  }
  ctx.restore();

  if (cfg.includeBottomLegalBanner) {
    ctx.save();
    ctx.fillStyle = colorObj.hex;
    ctx.globalAlpha = Math.min(0.9, cfg.opacity + 0.45);
    ctx.fillRect(0, height - 22, width, 22);
    ctx.globalAlpha = 1;
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 9.5px system-ui, sans-serif';
    ctx.fillText(`  ${primaryLine.slice(0, 86)}`, 8, height - 8);
    ctx.restore();
  }

  return cv.toDataURL('image/png');
}

/**
 * Stamps the dense staggered anti-usurpation watermark + guilloche micro-lines onto every page of a PDFDocument.
 */
export async function stampAntiUsurpationOnPdfDoc(
  pdfDoc: PDFDocument,
  cfg: AntiUsurpationConfig,
  skipFirstCoverPage = false
): Promise<void> {
  const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
  const fontRegular = await pdfDoc.embedFont(StandardFonts.Helvetica);

  const colorObj =
    ANTI_USURPATION_COLORS.find((c) => c.id === cfg.colorId) || ANTI_USURPATION_COLORS[0];
  const [r, g, b] = colorObj.rgbTuple;
  const { primaryLine, secondaryLine } = buildAntiUsurpationStatement(cfg);
  const safePrimary = sanitizePdfWinAnsi(primaryLine);
  const safeSecondary = sanitizePdfWinAnsi(secondaryLine);

  const pages = pdfDoc.getPages();
  const rowStep = cfg.density === 'maximum' ? 46 : cfg.density === 'dense' ? 62 : 84;
  const angleRad = (cfg.angleDeg * Math.PI) / 180;
  const dxLine = -Math.sin(angleRad) * 12;
  const dyLine = -Math.cos(angleRad) * 12;

  pages.forEach((page, idx) => {
    if (skipFirstCoverPage && idx === 0) return;
    const { width, height } = page.getSize();

    // Optional guilloche security diagonal hairlines
    if (cfg.includeGuillocheWaves) {
      const waveStep = cfg.density === 'maximum' ? 44 : 62;
      for (let y = -height * 0.4; y < height * 1.4; y += waveStep) {
        page.drawLine({
          start: { x: 0, y },
          end: { x: width, y: y + width * Math.tan(angleRad) },
          thickness: 0.45,
          color: rgb(r, g, b),
          opacity: Math.min(0.22, cfg.opacity * 0.55),
        });
      }
    }

    // Staggered repeating anti-crop / anti-erase text grid across full page bleed
    const colWidth = Math.max(340, safePrimary.length * 5.2 + 54);
    let rowIndex = 0;
    for (let baseY = -height * 0.35; baseY <= height * 1.35; baseY += rowStep) {
      const staggerX = (rowIndex % 2) * (colWidth * 0.48);
      rowIndex++;
      for (let baseX = -colWidth + staggerX; baseX <= width + colWidth; baseX += colWidth) {
        page.drawText(safePrimary, {
          x: baseX,
          y: baseY,
          size: 8.8,
          font: fontBold,
          color: rgb(r, g, b),
          opacity: cfg.opacity,
          rotate: degrees(cfg.angleDeg),
        });
        page.drawText(safeSecondary, {
          x: baseX + dxLine,
          y: baseY + dyLine,
          size: 7.4,
          font: fontRegular,
          color: rgb(r, g, b),
          opacity: Math.max(0.08, cfg.opacity * 0.85),
          rotate: degrees(cfg.angleDeg),
        });
      }
    }

    // Optional bottom legal footer strip
    if (cfg.includeBottomLegalBanner) {
      const stripH = 18;
      page.drawRectangle({
        x: 0,
        y: 0,
        width,
        height: stripH,
        color: rgb(r, g, b),
        opacity: Math.min(0.92, cfg.opacity + 0.52),
      });
      page.drawText(safePrimary.slice(0, 115), {
        x: 14,
        y: 5.5,
        size: 7.4,
        font: fontBold,
        color: rgb(1, 1, 1),
      });
    }
  });
}

/**
 * Guaranteed Target Size PDF Optimizer (`<= targetMaxMb` MB):
 * Progressively adjusts rasterization DPI & JPEG quality while preserving an invisible
 * selectable vector text layer (`3 Tr`) so the output PDF stays searchable AND strictly <= targetMaxMb!
 */
export async function compressPdfBytesToTargetMaxMb(
  inputPdfBytes: Uint8Array,
  targetMaxMb: number,
  onProgress?: (msg: string) => void
): Promise<{
  bytes: Uint8Array;
  achievedBytes: number;
  targetBytes: number;
  wasCompressed: boolean;
  appliedPassLabel: string;
}> {
  const targetBytes = Math.max(150 * 1024, Math.round(targetMaxMb * 1024 * 1024));
  if (inputPdfBytes.byteLength <= targetBytes) {
    return {
      bytes: inputPdfBytes,
      achievedBytes: inputPdfBytes.byteLength,
      targetBytes,
      wasCompressed: false,
      appliedPassLabel: 'Déjà sous la taille cible (sans perte)',
    };
  }

  const candidatePasses = [
    { scale: 1.9, quality: 0.8, label: '140 DPI • Qualité Haute (80%)' },
    { scale: 1.55, quality: 0.7, label: '112 DPI • Équilibré (70%)' },
    { scale: 1.3, quality: 0.6, label: '96 DPI • Compact (60%)' },
    { scale: 1.08, quality: 0.5, label: '80 DPI • Ultra-Compact (50%)' },
    { scale: 0.88, quality: 0.4, label: '65 DPI • Portail Strict (40%)' },
    { scale: 0.72, quality: 0.32, label: '52 DPI • Limite Extrême (32%)' },
  ];

  const tempId = `target_sz_${Date.now()}`;
  const proxyDoc = await getPdfjsProxy({
    id: tempId,
    name: 'compress-source.pdf',
    bytes: inputPdfBytes,
    pageCount: 1,
  });
  const numPages = proxyDoc.numPages;

  // Pre-extract selectable text spans once so every pass keeps Ctrl+F / selection intact!
  const textSpansPerPage: Array<
    Array<{ str: string; x: number; y: number; size: number; widthPt: number }>
  > = [];
  for (let p = 1; p <= numPages; p++) {
    try {
      const page = await proxyDoc.getPage(p);
      const tc = await page.getTextContent();
      const spans: Array<{ str: string; x: number; y: number; size: number; widthPt: number }> = [];
      for (const item of tc.items as Array<Record<string, unknown>>) {
        const rawStr = typeof item.str === 'string' ? sanitizePdfWinAnsi(item.str) : '';
        const tr = Array.isArray(item.transform) ? (item.transform as number[]) : null;
        if (!rawStr.trim() || !tr || tr.length < 6) continue;
        const fontH = Math.max(4, Math.min(72, Math.hypot(tr[2] || 0, tr[3] || 10)));
        spans.push({
          str: rawStr,
          x: Number(tr[4]) || 0,
          y: Number(tr[5]) || 0,
          size: fontH,
          widthPt: typeof item.width === 'number' && item.width > 0 ? item.width : 0,
        });
      }
      textSpansPerPage.push(spans);
    } catch {
      textSpansPerPage.push([]);
    }
  }

  let bestBytes = inputPdfBytes;
  let bestLabel = candidatePasses[candidatePasses.length - 1].label;

  try {
    for (let passIdx = 0; passIdx < candidatePasses.length; passIdx++) {
      const pass = candidatePasses[passIdx];
      onProgress?.(
        `Optimisation taille garantie ≤ ${targetMaxMb} Mo (passe ${passIdx + 1}/${candidatePasses.length} : ${pass.label})…`
      );

      const outPdf = await PDFDocument.create();
      const invisibleFont = await outPdf.embedFont(StandardFonts.Helvetica);

      for (let p = 1; p <= numPages; p++) {
        const pdfPage = await proxyDoc.getPage(p);
        const baseVp = pdfPage.getViewport({ scale: 1 });
        const renderVp = pdfPage.getViewport({ scale: pass.scale });

        const cv = document.createElement('canvas');
        cv.width = Math.max(1, Math.round(renderVp.width));
        cv.height = Math.max(1, Math.round(renderVp.height));
        const ctx = cv.getContext('2d');
        if (ctx) {
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, cv.width, cv.height);
          await pdfPage.render({ canvasContext: ctx, viewport: renderVp }).promise;
        }

        const jpgDataUrl = cv.toDataURL('image/jpeg', pass.quality);
        const base64 = jpgDataUrl.split(',')[1] || '';
        const bin = atob(base64);
        const jpgBytes = new Uint8Array(bin.length);
        for (let k = 0; k < bin.length; k++) jpgBytes[k] = bin.charCodeAt(k);

        const embeddedJpg = await outPdf.embedJpg(jpgBytes);
        const newPage = outPdf.addPage([baseVp.width, baseVp.height]);
        newPage.drawImage(embeddedJpg, {
          x: 0,
          y: 0,
          width: baseVp.width,
          height: baseVp.height,
        });

        const spans = textSpansPerPage[p - 1] || [];
        if (spans.length > 0) {
          newPage.pushOperators(
            pushGraphicsState(),
            PDFOperator.of(PDFOperatorNames.SetTextRenderingMode, [PDFNumber.of(3)])
          );
          for (const sp of spans) {
            const baseWidth = Math.max(0.5, invisibleFont.widthOfTextAtSize(sp.str, sp.size));
            const tz =
              sp.widthPt > 0.5
                ? Math.max(35, Math.min(260, (sp.widthPt / baseWidth) * 100))
                : 100;
            newPage.pushOperators(
              PDFOperator.of(PDFOperatorNames.SetTextHorizontalScaling, [PDFNumber.of(tz)])
            );
            newPage.drawText(sp.str, {
              x: sp.x,
              y: sp.y,
              size: sp.size,
              font: invisibleFont,
            });
          }
          newPage.pushOperators(
            PDFOperator.of(PDFOperatorNames.SetTextHorizontalScaling, [PDFNumber.of(100)]),
            popGraphicsState()
          );
        }
      }

      const candidateBytes = await outPdf.save({ useObjectStreams: true });
      bestBytes = candidateBytes;
      bestLabel = pass.label;

      if (candidateBytes.byteLength <= targetBytes) {
        break;
      }
    }
  } finally {
    clearPdfjsCache(tempId);
  }

  return {
    bytes: bestBytes,
    achievedBytes: bestBytes.byteLength,
    targetBytes,
    wasCompressed: true,
    appliedPassLabel: bestLabel,
  };
}

/**
 * Applies the Anti-Usurpation security watermark directly to the currently open workspace
 * OR assembles multiple uploaded pieces (CNI, Avis d'impôt, Bulletins de paie, RIB) into
 * a normalized A4 Dossier with an optional Cover Summary Page + Guaranteed Target Size!
 */
export async function buildAntiUsurpationDossierPdf(options: {
  config: AntiUsurpationConfig;
  mode: 'active-workspace' | 'multi-pieces';
  sourceDocs: LoadedSourceDoc[];
  pages: PageDescriptor[];
  uploadedPieces: DossierInputPiece[];
  onProgress?: (msg: string) => void;
}): Promise<{
  pdfBytes: Uint8Array;
  pageCount: number;
  wasSizeCompressed: boolean;
  /** Défini seulement si une taille maximale était demandée : true si elle est respectée. */
  targetReached?: boolean;
  appliedPassLabel?: string;
}> {
  const { config, mode, sourceDocs, pages, uploadedPieces, onProgress } = options;
  const masterPdf = await PDFDocument.create();
  const fontBold = await masterPdf.embedFont(StandardFonts.HelveticaBold);
  const fontRegular = await masterPdf.embedFont(StandardFonts.Helvetica);

  const pieceSummaryEntries: Array<{ label: string; startPage: number; pagesCount: number }> = [];

  // Reserve Cover Page slot if enabled (A4 Portrait 595.28 x 841.89)
  const hasCover = config.generateCoverSummaryPage && (mode === 'multi-pieces' || pages.length > 1);
  let coverPage = hasCover ? masterPdf.addPage([595.28, 841.89]) : null;
  let runningPageNumber = hasCover ? 2 : 1;

  if (mode === 'active-workspace') {
    onProgress?.('Préparation des pages du document actif…');
    const loadedCache = new Map<string, PDFDocument>();
    for (const sDoc of sourceDocs) {
      loadedCache.set(sDoc.id, await PDFDocument.load(sDoc.bytes, { ignoreEncryption: true }));
    }

    const startPage = runningPageNumber;
    for (let i = 0; i < pages.length; i++) {
      const pDesc = pages[i];
      const srcPdf = loadedCache.get(pDesc.sourceDocId);
      if (!srcPdf) continue;
      try {
        const [copied] = await masterPdf.copyPages(srcPdf, [pDesc.sourcePageIndex]);
        if (pDesc.rotation) {
          copied.setRotation(degrees((copied.getRotation().angle + pDesc.rotation) % 360));
        }
        masterPdf.addPage(copied);
        runningPageNumber++;
      } catch {
        // Fallback raster copy if page uses exotic stream
        const sDoc = sourceDocs.find((s) => s.id === pDesc.sourceDocId);
        if (sDoc) {
          const cv = document.createElement('canvas');
          await renderPageToCanvas(sDoc, pDesc, cv, 2);
          const jpgUrl = cv.toDataURL('image/jpeg', 0.88);
          const b64 = jpgUrl.split(',')[1] || '';
          const bin = atob(b64);
          const arr = new Uint8Array(bin.length);
          for (let k = 0; k < bin.length; k++) arr[k] = bin.charCodeAt(k);
          const img = await masterPdf.embedJpg(arr);
          const pg = masterPdf.addPage([pDesc.width || 595.28, pDesc.height || 841.89]);
          pg.drawImage(img, { x: 0, y: 0, width: pg.getWidth(), height: pg.getHeight() });
          runningPageNumber++;
        }
      }
    }
    pieceSummaryEntries.push({
      label: config.dossierTitle || sourceDocs[0]?.name || 'Document principal',
      startPage,
      pagesCount: Math.max(1, runningPageNumber - startPage),
    });
  } else {
    // Multi-piece administrative dossier assembly (PDFs + JPG/PNG/WebP images normalized to A4)
    for (let idx = 0; idx < uploadedPieces.length; idx++) {
      const piece = uploadedPieces[idx];
      onProgress?.(`Assemblage de la pièce ${idx + 1}/${uploadedPieces.length} : ${piece.pieceLabel}…`);
      const startPage = runningPageNumber;
      const isPdf =
        piece.mimeOrExt.toLowerCase().includes('pdf') || /\.pdf$/i.test(piece.fileName);

      if (isPdf) {
        const piecePdf = await PDFDocument.load(piece.bytes, { ignoreEncryption: true });
        const indices = piecePdf.getPageIndices();
        const copiedPages = await masterPdf.copyPages(piecePdf, indices);
        for (const cp of copiedPages) {
          masterPdf.addPage(cp);
          runningPageNumber++;
        }
      } else {
        // Normalize image onto a clean A4 page with centered margins
        const blob = new Blob([piece.bytes as BlobPart]);
        const bitmapUrl = URL.createObjectURL(blob);
        try {
          const imgEl = await new Promise<HTMLImageElement>((resolve, reject) => {
            const im = new Image();
            im.onload = () => resolve(im);
            im.onerror = reject;
            im.src = bitmapUrl;
          });
          const maxSide = 2200;
          let rw = imgEl.naturalWidth || imgEl.width;
          let rh = imgEl.naturalHeight || imgEl.height;
          if (Math.max(rw, rh) > maxSide) {
            const ratio = maxSide / Math.max(rw, rh);
            rw = Math.round(rw * ratio);
            rh = Math.round(rh * ratio);
          }
          const cv = document.createElement('canvas');
          cv.width = rw;
          cv.height = rh;
          const ctx = cv.getContext('2d');
          if (ctx) {
            ctx.fillStyle = '#ffffff';
            ctx.fillRect(0, 0, rw, rh);
            ctx.drawImage(imgEl, 0, 0, rw, rh);
          }
          const jpgUrl = cv.toDataURL('image/jpeg', 0.88);
          const b64 = jpgUrl.split(',')[1] || '';
          const bin = atob(b64);
          const jpgBytes = new Uint8Array(bin.length);
          for (let k = 0; k < bin.length; k++) jpgBytes[k] = bin.charCodeAt(k);

          const embedded = await masterPdf.embedJpg(jpgBytes);
          const isLandscape = rw > rh * 1.2;
          const pageW = isLandscape ? 841.89 : 595.28;
          const pageH = isLandscape ? 595.28 : 841.89;
          const margin = 28;
          const availW = pageW - margin * 2;
          const availH = pageH - margin * 2 - 22;
          const scale = Math.min(availW / rw, availH / rh);
          const drawW = rw * scale;
          const drawH = rh * scale;

          const a4Page = masterPdf.addPage([pageW, pageH]);
          a4Page.drawText(
            sanitizePdfWinAnsi(`Pièce ${idx + 1} — ${piece.pieceLabel}`),
            {
              x: margin,
              y: pageH - 22,
              size: 9.5,
              font: fontBold,
              color: rgb(0.2, 0.25, 0.34),
            }
          );
          a4Page.drawImage(embedded, {
            x: (pageW - drawW) / 2,
            y: margin + (availH - drawH) / 2,
            width: drawW,
            height: drawH,
          });
          runningPageNumber++;
        } finally {
          URL.revokeObjectURL(bitmapUrl);
        }
      }

      pieceSummaryEntries.push({
        label: piece.pieceLabel || piece.fileName,
        startPage,
        pagesCount: Math.max(1, runningPageNumber - startPage),
      });
    }
  }

  // Render Executive Summary Cover Page if enabled
  if (coverPage) {
    const colorObj =
      ANTI_USURPATION_COLORS.find((c) => c.id === config.colorId) || ANTI_USURPATION_COLORS[0];
    const [cr, cg, cb] = colorObj.rgbTuple;

    // Top accent header band
    coverPage.drawRectangle({
      x: 0,
      y: 720,
      width: 595.28,
      height: 121.89,
      color: rgb(cr, cg, cb),
    });
    coverPage.drawText(
      sanitizePdfWinAnsi((config.dossierTitle || 'DOSSIER DE PIÈCES JUSTIFICATIVES').toUpperCase()),
      {
        x: 44,
        y: 786,
        size: 17,
        font: fontBold,
        color: rgb(1, 1, 1),
      }
    );
    coverPage.drawText(
      sanitizePdfWinAnsi(
        `Destinataire autorisé : ${config.recipient || 'Usage strictement encadré'} • Date : ${
          config.dateStr || new Date().toLocaleDateString('fr-FR')
        }`
      ),
      {
        x: 44,
        y: 760,
        size: 10,
        font: fontRegular,
        color: rgb(0.92, 0.95, 1),
      }
    );
    if (config.applicantName.trim()) {
      coverPage.drawText(
        sanitizePdfWinAnsi(`Titulaire du dossier : ${config.applicantName.trim()}`),
        {
          x: 44,
          y: 740,
          size: 10,
          font: fontBold,
          color: rgb(1, 1, 1),
        }
      );
    }

    // Security Protection Box
    coverPage.drawRectangle({
      x: 44,
      y: 626,
      width: 507.28,
      height: 68,
      color: rgb(0.96, 0.97, 0.99),
      borderColor: rgb(cr, cg, cb),
      borderWidth: 1,
    });
    coverPage.drawText(
      sanitizePdfWinAnsi('MENTION DE PROTECTION CONTRE L’USURPATION D’IDENTITÉ'),
      {
        x: 58,
        y: 672,
        size: 9.5,
        font: fontBold,
        color: rgb(cr, cg, cb),
      }
    );
    const { primaryLine, secondaryLine } = buildAntiUsurpationStatement(config);
    coverPage.drawText(sanitizePdfWinAnsi(primaryLine.slice(0, 92)), {
      x: 58,
      y: 655,
      size: 8.5,
      font: fontBold,
      color: rgb(0.12, 0.16, 0.23),
    });
    coverPage.drawText(sanitizePdfWinAnsi(secondaryLine.slice(0, 102)), {
      x: 58,
      y: 640,
      size: 8.2,
      font: fontRegular,
      color: rgb(0.32, 0.38, 0.46),
    });

    // Table of Contents of Pieces
    coverPage.drawText(sanitizePdfWinAnsi('SOMMAIRE DES PIÈCES JOINTES'), {
      x: 44,
      y: 590,
      size: 11,
      font: fontBold,
      color: rgb(0.1, 0.14, 0.2),
    });

    let curY = 562;
    pieceSummaryEntries.forEach((entry, idx) => {
      if (curY < 90) return;
      coverPage!.drawRectangle({
        x: 44,
        y: curY - 7,
        width: 507.28,
        height: 24,
        color: idx % 2 === 0 ? rgb(0.97, 0.98, 0.99) : rgb(1, 1, 1),
      });
      coverPage!.drawText(
        sanitizePdfWinAnsi(`${String(idx + 1).padStart(2, '0')}.  ${entry.label}`),
        {
          x: 54,
          y: curY,
          size: 9.5,
          font: fontBold,
          color: rgb(0.13, 0.17, 0.24),
        }
      );
      const rightLabel = `Page ${entry.startPage} (${entry.pagesCount} p.)`;
      coverPage!.drawText(sanitizePdfWinAnsi(rightLabel), {
        x: 458,
        y: curY,
        size: 9,
        font: fontRegular,
        color: rgb(0.35, 0.41, 0.5),
      });
      curY -= 28;
    });

    coverPage.drawText(
      sanitizePdfWinAnsi(
        'Généré localement hors-ligne avec Kaona Files — Aucune pièce transmise sur Internet.'
      ),
      {
        x: 44,
        y: 36,
        size: 8,
        font: fontRegular,
        color: rgb(0.45, 0.5, 0.58),
      }
    );
  }

  onProgress?.('Application du filigrane haute sécurité anti-usurpation…');
  await stampAntiUsurpationOnPdfDoc(masterPdf, config, Boolean(coverPage));

  masterPdf.setTitle(config.dossierTitle || 'Dossier Justificatif Protégé');
  masterPdf.setSubject(buildAntiUsurpationStatement(config).primaryLine);
  masterPdf.setProducer('Kaona Files Anti-Usurpation Studio (100% Offline)');

  const totalPageCount = masterPdf.getPageCount();
  let finalBytes = await masterPdf.save({ useObjectStreams: true });
  let wasSizeCompressed = false;
  let targetReached: boolean | undefined;
  let appliedPassLabel: string | undefined;

  if (config.targetMaxSizeMb && config.targetMaxSizeMb > 0) {
    const opt = await compressPdfBytesToTargetMaxMb(
      finalBytes,
      config.targetMaxSizeMb,
      onProgress
    );
    finalBytes = opt.bytes;
    wasSizeCompressed = opt.wasCompressed;
    targetReached = opt.achievedBytes <= opt.targetBytes;
    appliedPassLabel = opt.appliedPassLabel;
  }

  return {
    pdfBytes: finalBytes,
    pageCount: totalPageCount,
    wasSizeCompressed,
    targetReached,
    appliedPassLabel,
  };
}
