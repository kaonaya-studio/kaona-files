import { PDFDocument } from 'pdf-lib';
import type {
  DocumentFontSummaryItem,
  InspectedColorAndFontSample,
  LoadedSourceDoc,
  MagicEraserMode,
  PageDescriptor,
  PerspectiveQuadPoints,
  SmartphoneScanConfig,
  TranslationLanguageCode,
} from '../types/pdf';
import { getPdfjsProxy } from './pdfEngine';
import { detectLocalLlmRuntime } from './pdfLocalAuditEngine';

// ═══════════════════════════════════════════════════════════════════════════
// 1. SMARTPHONE PHOTO → PERFECT A4 SCAN (4-CORNER PERSPECTIVE + CONTRAST & B&W)
// ═══════════════════════════════════════════════════════════════════════════

export function getDefaultQuadPoints(): PerspectiveQuadPoints {
  return {
    topLeft: { x: 0.06, y: 0.06 },
    topRight: { x: 0.94, y: 0.06 },
    bottomRight: { x: 0.94, y: 0.94 },
    bottomLeft: { x: 0.06, y: 0.94 },
  };
}

/**
 * Automatically detects the 4 corners of a paper sheet inside a photo/scan canvas
 */
export function autoDetectDocumentQuadCorners(
  srcCanvas: HTMLCanvasElement
): PerspectiveQuadPoints {
  const w = srcCanvas.width;
  const h = srcCanvas.height;
  const ctx = srcCanvas.getContext('2d');
  if (!ctx || w < 32 || h < 32) return getDefaultQuadPoints();

  const data = ctx.getImageData(0, 0, w, h).data;

  // Check if border is dark (smartphone table background around a bright sheet)
  let borderLumSum = 0;
  let borderSamples = 0;
  for (let x = 0; x < w; x += Math.max(1, Math.floor(w / 30))) {
    const idxTop = (2 * w + x) * 4;
    const idxBot = ((h - 3) * w + x) * 4;
    borderLumSum +=
      (data[idxTop] + data[idxTop + 1] + data[idxTop + 2]) / 3 +
      (data[idxBot] + data[idxBot + 1] + data[idxBot + 2]) / 3;
    borderSamples += 2;
  }
  const avgBorderLum = borderLumSum / Math.max(1, borderSamples);

  // If border is dark (< 170), find bright paper corners; otherwise find content bounding corners with margin
  if (avgBorderLum < 170) {
    let bestTL = { x: 0.07, y: 0.07, dist: Infinity };
    let bestTR = { x: 0.93, y: 0.07, dist: Infinity };
    let bestBR = { x: 0.93, y: 0.93, dist: Infinity };
    let bestBL = { x: 0.07, y: 0.93, dist: Infinity };

    const stepY = Math.max(2, Math.floor(h / 120));
    const stepX = Math.max(2, Math.floor(w / 120));

    for (let y = 0; y < h; y += stepY) {
      for (let x = 0; x < w; x += stepX) {
        const idx = (y * w + x) * 4;
        const lum = 0.299 * data[idx] + 0.587 * data[idx + 1] + 0.114 * data[idx + 2];
        if (lum > avgBorderLum + 32) {
          const nx = x / w;
          const ny = y / h;
          const dTL = nx * nx + ny * ny;
          const dTR = (1 - nx) * (1 - nx) + ny * ny;
          const dBR = (1 - nx) * (1 - nx) + (1 - ny) * (1 - ny);
          const dBL = nx * nx + (1 - ny) * (1 - ny);

          if (dTL < bestTL.dist) bestTL = { x: nx, y: ny, dist: dTL };
          if (dTR < bestTR.dist) bestTR = { x: nx, y: ny, dist: dTR };
          if (dBR < bestBR.dist) bestBR = { x: nx, y: ny, dist: dBR };
          if (dBL < bestBL.dist) bestBL = { x: nx, y: ny, dist: dBL };
        }
      }
    }

    return {
      topLeft: { x: Number(bestTL.x.toFixed(3)), y: Number(bestTL.y.toFixed(3)) },
      topRight: { x: Number(bestTR.x.toFixed(3)), y: Number(bestTR.y.toFixed(3)) },
      bottomRight: { x: Number(bestBR.x.toFixed(3)), y: Number(bestBR.y.toFixed(3)) },
      bottomLeft: { x: Number(bestBL.x.toFixed(3)), y: Number(bestBL.y.toFixed(3)) },
    };
  }

  return {
    topLeft: { x: 0.04, y: 0.04 },
    topRight: { x: 0.96, y: 0.04 },
    bottomRight: { x: 0.96, y: 0.96 },
    bottomLeft: { x: 0.04, y: 0.96 },
  };
}

/**
 * Unwarps the 4-corner quad from `srcCanvas` into a flat A4 canvas (`outCanvas`)
 * and applies optional Contrast Boost, Shadow Removal, and Ultra-Readable B&W!
 */
export function warpPerspectiveAndCleanScanToCanvas(
  srcCanvas: HTMLCanvasElement,
  outCanvas: HTMLCanvasElement,
  config: SmartphoneScanConfig,
  targetWidth = 992, // A4 ratio 1 : 1.4142
  targetHeight = 1403
) {
  outCanvas.width = targetWidth;
  outCanvas.height = targetHeight;
  const outCtx = outCanvas.getContext('2d');
  const srcCtx = srcCanvas.getContext('2d');
  if (!outCtx || !srcCtx) return;

  const srcW = srcCanvas.width;
  const srcH = srcCanvas.height;
  const srcData = srcCtx.getImageData(0, 0, srcW, srcH).data;
  const outImgData = outCtx.createImageData(targetWidth, targetHeight);
  const dst = outImgData.data;

  const { topLeft, topRight, bottomRight, bottomLeft } = config.quad;

  const tlX = topLeft.x * srcW;
  const tlY = topLeft.y * srcH;
  const trX = topRight.x * srcW;
  const trY = topRight.y * srcH;
  const brX = bottomRight.x * srcW;
  const brY = bottomRight.y * srcH;
  const blX = bottomLeft.x * srcW;
  const blY = bottomLeft.y * srcH;

  // Contrast curve parameters
  const cStrength = config.boostContrast ? config.contrastStrength / 100 : 0;
  const contrastFactor =
    config.boostContrast
      ? (259 * (cStrength * 95 + 255)) / (255 * (259 - cStrength * 95))
      : 1;
  const whiteClip = config.removeShadows ? 196 : 235;

  for (let y = 0; y < targetHeight; y++) {
    const v = y / Math.max(1, targetHeight - 1);
    const leftX = tlX + (blX - tlX) * v;
    const leftY = tlY + (blY - tlY) * v;
    const rightX = trX + (brX - trX) * v;
    const rightY = trY + (brY - trY) * v;

    for (let x = 0; x < targetWidth; x++) {
      const u = x / Math.max(1, targetWidth - 1);
      const sx = leftX + (rightX - leftX) * u;
      const sy = leftY + (rightY - leftY) * u;

      // Bilinear sampling from srcData
      const x0 = Math.max(0, Math.min(srcW - 1, Math.floor(sx)));
      const y0 = Math.max(0, Math.min(srcH - 1, Math.floor(sy)));
      const x1 = Math.min(srcW - 1, x0 + 1);
      const y1 = Math.min(srcH - 1, y0 + 1);
      const dx = sx - x0;
      const dy = sy - y0;

      const i00 = (y0 * srcW + x0) * 4;
      const i10 = (y0 * srcW + x1) * 4;
      const i01 = (y1 * srcW + x0) * 4;
      const i11 = (y1 * srcW + x1) * 4;

      const w00 = (1 - dx) * (1 - dy);
      const w10 = dx * (1 - dy);
      const w01 = (1 - dx) * dy;
      const w11 = dx * dy;

      let r =
        srcData[i00] * w00 +
        srcData[i10] * w10 +
        srcData[i01] * w01 +
        srcData[i11] * w11;
      let g =
        srcData[i00 + 1] * w00 +
        srcData[i10 + 1] * w10 +
        srcData[i01 + 1] * w01 +
        srcData[i11 + 1] * w11;
      let b =
        srcData[i00 + 2] * w00 +
        srcData[i10 + 2] * w10 +
        srcData[i01 + 2] * w01 +
        srcData[i11 + 2] * w11;

      const lum = 0.299 * r + 0.587 * g + 0.114 * b;

      // 1. Optional Ultra-Readable Black & White Mode (cochable)
      if (config.ultraReadableBw) {
        let bwVal: number;
        const threshHigh = config.removeShadows ? 186 : 204;
        const threshLow = config.boostContrast ? 95 : 70;

        if (lum >= threshHigh) {
          bwVal = 255; // Crisp pure white paper
        } else if (lum <= threshLow) {
          bwVal = 4; // Deep crisp ink
        } else {
          const norm = (lum - threshLow) / Math.max(1, threshHigh - threshLow);
          // S-curve for sharp anti-aliased letter edges
          const sCurve = norm < 0.5 ? 2 * norm * norm : 1 - Math.pow(-2 * norm + 2, 2) / 2;
          bwVal = Math.round(sCurve * 255);
        }

        const dstIdx = (y * targetWidth + x) * 4;
        dst[dstIdx] = bwVal;
        dst[dstIdx + 1] = bwVal;
        dst[dstIdx + 2] = bwVal;
        dst[dstIdx + 3] = 255;
        continue;
      }

      // 2. Color / Grayscale Shadow Removal (whiten paper background)
      if (config.removeShadows && lum > whiteClip) {
        const blend = Math.min(1, (lum - whiteClip) / (255 - whiteClip + 1));
        r = r + (255 - r) * blend * 0.92;
        g = g + (255 - g) * blend * 0.92;
        b = b + (255 - b) * blend * 0.92;
      }

      // 3. Contrast Boost (cochable)
      if (config.boostContrast) {
        r = contrastFactor * (r - 128) + 128 + 6;
        g = contrastFactor * (g - 128) + 128 + 6;
        b = contrastFactor * (b - 128) + 128 + 6;
      }

      const dstIdx = (y * targetWidth + x) * 4;
      dst[dstIdx] = Math.max(0, Math.min(255, Math.round(r)));
      dst[dstIdx + 1] = Math.max(0, Math.min(255, Math.round(g)));
      dst[dstIdx + 2] = Math.max(0, Math.min(255, Math.round(b)));
      dst[dstIdx + 3] = 255;
    }
  }

  outCtx.putImageData(outImgData, 0, 0);
}

export async function buildA4PdfBytesFromScanCanvas(
  scanCanvas: HTMLCanvasElement
): Promise<Uint8Array> {
  const dataUrl = scanCanvas.toDataURL('image/jpeg', 0.92);
  const base64 = dataUrl.split(',')[1] || '';
  const bin = atob(base64);
  const jpgBytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    jpgBytes[i] = bin.charCodeAt(i);
  }

  const pdfDoc = await PDFDocument.create();
  const embeddedJpg = await pdfDoc.embedJpg(jpgBytes);
  const pageW = 595.28;
  const pageH = 841.89;
  const page = pdfDoc.addPage([pageW, pageH]);
  page.drawImage(embeddedJpg, {
    x: 0,
    y: 0,
    width: pageW,
    height: pageH,
  });
  return pdfDoc.save();
}

// ═══════════════════════════════════════════════════════════════════════════
// 2. FONT DETECTOR & COLOR EYEDROPPER ENGINE (#HEX, RGB, CMYK, HSL + FONTS)
// ═══════════════════════════════════════════════════════════════════════════

export function rgbToColorFormats(r: number, g: number, b: number): {
  hex: string;
  rgb: string;
  cmyk: string;
  hsl: string;
} {
  const toHex = (n: number) => Math.max(0, Math.min(255, Math.round(n))).toString(16).padStart(2, '0');
  const hex = `#${toHex(r)}${toHex(g)}${toHex(b)}`.toUpperCase();
  const rgbStr = `rgb(${Math.round(r)}, ${Math.round(g)}, ${Math.round(b)})`;

  // CMYK
  const r01 = r / 255;
  const g01 = g / 255;
  const b01 = b / 255;
  const k = 1 - Math.max(r01, g01, b01);
  let c = 0;
  let m = 0;
  let y = 0;
  if (k < 1) {
    c = (1 - r01 - k) / (1 - k);
    m = (1 - g01 - k) / (1 - k);
    y = (1 - b01 - k) / (1 - k);
  }
  const cmykStr = `C:${Math.round(c * 100)}% M:${Math.round(m * 100)}% J:${Math.round(
    y * 100
  )}% N:${Math.round(k * 100)}%`;

  // HSL
  const max = Math.max(r01, g01, b01);
  const min = Math.min(r01, g01, b01);
  let h = 0;
  let s = 0;
  const l = (max + min) / 2;
  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    switch (max) {
      case r01:
        h = (g01 - b01) / d + (g01 < b01 ? 6 : 0);
        break;
      case g01:
        h = (b01 - r01) / d + 2;
        break;
      default:
        h = (r01 - g01) / d + 4;
        break;
    }
    h /= 6;
  }
  const hslStr = `hsl(${Math.round(h * 360)}°, ${Math.round(s * 100)}%, ${Math.round(
    l * 100
  )}%)`;

  return { hex, rgb: rgbStr, cmyk: cmykStr, hsl: hslStr };
}

export function cleanPdfFontName(rawFontName: string, fontFamilyHint?: string): {
  cleanFamily: string;
  styleHint: string;
} {
  // Remove subset prefix like "BCDEEE+"
  const stripped = (rawFontName || '').replace(/^[A-Z]{6}\+/, '').replace(/^g_d\d+_f/, 'Police PDF #');
  const lower = `${stripped} ${fontFamilyHint || ''}`.toLowerCase();

  let styleHint = 'Regular';
  if (lower.includes('bolditalic') || lower.includes('boldoblique')) {
    styleHint = 'Gras Italique (Bold Italic)';
  } else if (lower.includes('bold') || lower.includes('black') || lower.includes('semibold')) {
    styleHint = 'Gras (Bold)';
  } else if (lower.includes('italic') || lower.includes('oblique')) {
    styleHint = 'Italique';
  }

  if (lower.includes('helvetica') || lower.includes('arial') || lower.includes('inter') || lower.includes('sans')) {
    return {
      cleanFamily: stripped.includes('Police PDF') ? 'Helvetica / Inter (Sans-Serif)' : stripped,
      styleHint,
    };
  }
  if (lower.includes('times') || lower.includes('georgia') || lower.includes('serif')) {
    return {
      cleanFamily: stripped.includes('Police PDF') ? 'Times Roman (Serif)' : stripped,
      styleHint,
    };
  }
  if (lower.includes('courier') || lower.includes('mono') || lower.includes('consolas')) {
    return {
      cleanFamily: stripped.includes('Police PDF') ? 'Courier (Monospace)' : stripped,
      styleHint,
    };
  }

  return {
    cleanFamily: stripped || fontFamilyHint || 'Helvetica Standard',
    styleHint,
  };
}

export async function sampleColorAndFontAtNormalizedPoint(
  canvas: HTMLCanvasElement,
  sourceDoc: LoadedSourceDoc | undefined,
  pageDesc: PageDescriptor,
  pageNumber: number,
  normX: number,
  normY: number
): Promise<InspectedColorAndFontSample> {
  const ctx = canvas.getContext('2d');
  let r = 255;
  let g = 255;
  let b = 255;
  if (ctx) {
    const px = Math.max(0, Math.min(canvas.width - 1, Math.round(normX * canvas.width)));
    const py = Math.max(0, Math.min(canvas.height - 1, Math.round(normY * canvas.height)));
    const pixel = ctx.getImageData(px, py, 1, 1).data;
    r = pixel[0];
    g = pixel[1];
    b = pixel[2];
  }

  const colors = rgbToColorFormats(r, g, b);

  let detectedFontName: string | undefined;
  let detectedFontClean: string | undefined;
  let detectedSizePt: number | undefined;
  let detectedText: string | undefined;

  if (sourceDoc) {
    try {
      const pdfjsDoc = await getPdfjsProxy(sourceDoc);
      const page = await pdfjsDoc.getPage(pageDesc.sourcePageIndex + 1);
      const vp = page.getViewport({ scale: 1 });
      const pageW = vp.width || pageDesc.width || 595;
      const pageH = vp.height || pageDesc.height || 842;

      const tc = await page.getTextContent();
      const styles = (tc.styles || {}) as Record<string, { fontFamily?: string }>;
      const items = tc.items as Array<{
        str?: string;
        fontName?: string;
        transform?: number[];
        width?: number;
        height?: number;
      }>;

      let bestDist = Infinity;
      for (const it of items) {
        if (!it.str || !it.str.trim() || !it.transform) continue;
        const tx = it.transform[4];
        const ty = it.transform[5];
        const fontH = Math.hypot(it.transform[0], it.transform[1]) || it.height || 11;
        const itemW = it.width || it.str.length * (fontH * 0.52);

        const boxX0 = tx / pageW;
        const boxX1 = (tx + itemW) / pageW;
        const boxY0 = Math.max(0, (pageH - ty - fontH * 1.1) / pageH);
        const boxY1 = Math.min(1, (pageH - ty + fontH * 0.35) / pageH);

        // Distance from (normX, normY) to this text box
        const dx = normX < boxX0 ? boxX0 - normX : normX > boxX1 ? normX - boxX1 : 0;
        const dy = normY < boxY0 ? boxY0 - normY : normY > boxY1 ? normY - boxY1 : 0;
        const dist = Math.hypot(dx, dy);

        if (dist < bestDist && dist < 0.08) {
          bestDist = dist;
          const rawFn = it.fontName || 'Helvetica';
          const styleObj = styles[rawFn];
          const cleaned = cleanPdfFontName(rawFn, styleObj?.fontFamily);
          detectedFontName = rawFn;
          detectedFontClean = `${cleaned.cleanFamily} (${cleaned.styleHint})`;
          detectedSizePt = Math.round(fontH * 10) / 10;
          detectedText = it.str.trim().slice(0, 65);
        }
      }
    } catch {
      // ignore
    }
  }

  return {
    id: `sample_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
    pageNumber,
    normX,
    normY,
    ...colors,
    fontName: detectedFontName,
    fontFamilyClean: detectedFontClean,
    fontSizePt: detectedSizePt,
    textSample: detectedText,
    timestamp: Date.now(),
  };
}

export async function extractAllDocumentFontsSummary(
  sourceDocs: LoadedSourceDoc[],
  pages: PageDescriptor[]
): Promise<DocumentFontSummaryItem[]> {
  const map = new Map<string, DocumentFontSummaryItem>();

  for (let i = 0; i < pages.length; i++) {
    const pDesc = pages[i];
    const srcDoc = sourceDocs.find((s) => s.id === pDesc.sourceDocId);
    if (!srcDoc) continue;

    try {
      const pdfjsDoc = await getPdfjsProxy(srcDoc);
      const page = await pdfjsDoc.getPage(pDesc.sourcePageIndex + 1);
      const tc = await page.getTextContent();
      const styles = (tc.styles || {}) as Record<string, { fontFamily?: string }>;
      const items = tc.items as Array<{
        str?: string;
        fontName?: string;
        transform?: number[];
      }>;

      for (const it of items) {
        if (!it.str || !it.str.trim()) continue;
        const rawFn = it.fontName || 'Standard';
        const styleObj = styles[rawFn];
        const cleaned = cleanPdfFontName(rawFn, styleObj?.fontFamily);
        const sizePt = it.transform
          ? Math.round(Math.hypot(it.transform[0], it.transform[1]) * 10) / 10
          : 11;

        const key = `${cleaned.cleanFamily}__${cleaned.styleHint}`;
        const existing = map.get(key);
        if (existing) {
          if (!existing.sizesPt.includes(sizePt) && existing.sizesPt.length < 8) {
            existing.sizesPt.push(sizePt);
            existing.sizesPt.sort((a, b) => a - b);
          }
          if (!existing.pages.includes(i + 1)) {
            existing.pages.push(i + 1);
          }
        } else {
          map.set(key, {
            fontKey: rawFn,
            cleanFamily: cleaned.cleanFamily,
            styleHint: cleaned.styleHint,
            sizesPt: [sizePt],
            pages: [i + 1],
            sampleText: it.str.trim().slice(0, 55),
          });
        }
      }
    } catch {
      // ignore
    }
  }

  return Array.from(map.values());
}

// ═══════════════════════════════════════════════════════════════════════════
// 3. SMART AUTO-SNAP TEXT HIGHLIGHTER ENGINE
// ═══════════════════════════════════════════════════════════════════════════

export interface NormalizedTextSpanBox {
  x: number;
  y: number;
  width: number;
  height: number;
  text: string;
}

export async function extractNormalizedTextSpansForPage(
  sourceDoc: LoadedSourceDoc | undefined,
  pageDesc: PageDescriptor
): Promise<NormalizedTextSpanBox[]> {
  if (!sourceDoc) return [];
  try {
    const pdfjsDoc = await getPdfjsProxy(sourceDoc);
    const page = await pdfjsDoc.getPage(pageDesc.sourcePageIndex + 1);
    const vp = page.getViewport({ scale: 1 });
    const pageW = vp.width || pageDesc.width || 595;
    const pageH = vp.height || pageDesc.height || 842;

    const tc = await page.getTextContent();
    const items = tc.items as Array<{
      str?: string;
      transform?: number[];
      width?: number;
      height?: number;
    }>;

    const spans: NormalizedTextSpanBox[] = [];
    for (const it of items) {
      if (!it.str || !it.str.trim() || !it.transform) continue;
      const tx = it.transform[4];
      const ty = it.transform[5];
      const fontH = Math.hypot(it.transform[0], it.transform[1]) || it.height || 11.5;
      const w = it.width || it.str.length * (fontH * 0.5);

      const normX = Math.max(0, Math.min(0.98, tx / pageW));
      const normY = Math.max(0, Math.min(0.98, (pageH - ty - fontH * 0.92) / pageH));
      const normW = Math.max(0.015, Math.min(1 - normX, w / pageW));
      const normH = Math.max(0.014, Math.min(0.08, (fontH * 1.22) / pageH));

      spans.push({
        x: normX,
        y: normY,
        width: normW,
        height: normH,
        text: it.str.trim(),
      });
    }
    return spans;
  } catch {
    return [];
  }
}

/**
 * Given a user drag selection rectangle (or click point) in normalized 0..1 page coordinates,
 * finds and merges matching text spans on the same line so the highlight snaps neatly to the text!
 */
export function snapHighlightSelectionToTextSpans(
  spans: NormalizedTextSpanBox[],
  selStartX: number,
  selStartY: number,
  selEndX: number,
  selEndY: number
): {
  x: number;
  y: number;
  width: number;
  height: number;
  snappedText: string;
  didSnap: boolean;
} {
  const minX = Math.min(selStartX, selEndX);
  const maxX = Math.max(selStartX, selEndX);
  const minY = Math.min(selStartY, selEndY);
  const maxY = Math.max(selStartY, selEndY);

  const isSingleClick = maxX - minX < 0.018 && maxY - minY < 0.018;

  // Find spans that intersect the selection box (or are closest to the click)
  const hitSpans = spans.filter((sp) => {
    const spMaxX = sp.x + sp.width;
    const spMaxY = sp.y + sp.height;
    if (isSingleClick) {
      return (
        selStartX >= sp.x - 0.015 &&
        selStartX <= spMaxX + 0.015 &&
        selStartY >= sp.y - 0.01 &&
        selStartY <= spMaxY + 0.01
      );
    }
    const overlapX = Math.min(maxX, spMaxX) - Math.max(minX, sp.x);
    const overlapY = Math.min(maxY, spMaxY) - Math.max(minY, sp.y);
    return overlapX > -0.004 && overlapY > 0.002;
  });

  if (hitSpans.length === 0) {
    // Fallback to user's manual rectangle if dragging over an image or empty area
    return {
      x: isSingleClick ? Math.max(0, selStartX - 0.12) : minX,
      y: isSingleClick ? Math.max(0, selStartY - 0.012) : minY,
      width: isSingleClick ? 0.24 : Math.max(0.03, maxX - minX),
      height: isSingleClick ? 0.024 : Math.max(0.016, maxY - minY),
      snappedText: '',
      didSnap: false,
    };
  }

  let boundMinX = 1;
  let boundMinY = 1;
  let boundMaxX = 0;
  let boundMaxY = 0;

  for (const sp of hitSpans) {
    if (sp.x < boundMinX) boundMinX = sp.x;
    if (sp.y < boundMinY) boundMinY = sp.y;
    if (sp.x + sp.width > boundMaxX) boundMaxX = sp.x + sp.width;
    if (sp.y + sp.height > boundMaxY) boundMaxY = sp.y + sp.height;
  }

  // Sort hit spans top-to-bottom, left-to-right to reconstruct the exact highlighted phrase
  const ordered = [...hitSpans].sort((a, b) =>
    Math.abs(a.y - b.y) > 0.01 ? a.y - b.y : a.x - b.x
  );
  const combinedText = ordered.map((s) => s.text).join(' ').replace(/\s+/g, ' ').trim();

  return {
    x: Math.max(0, boundMinX - 0.003),
    y: Math.max(0, boundMinY - 0.002),
    width: Math.min(1 - boundMinX, boundMaxX - boundMinX + 0.006),
    height: Math.min(1 - boundMinY, boundMaxY - boundMinY + 0.004),
    snappedText: combinedText,
    didSnap: true,
  };
}

// ═══════════════════════════════════════════════════════════════════════════
// 4. MAGIC ERASER ("GOMME CAMÉLÉON" — TEXTURE INPAINTING & COLORED INK FILTER)
// ═══════════════════════════════════════════════════════════════════════════

function sampleRingPaperStats(
  ctx: CanvasRenderingContext2D,
  canvasW: number,
  canvasH: number,
  rx: number,
  ry: number,
  rw: number,
  rh: number
): {
  rMean: number;
  gMean: number;
  bMean: number;
  grainStd: number;
  hex: string;
} {
  const pad = 5;
  const x0 = Math.max(0, rx - pad);
  const y0 = Math.max(0, ry - pad);
  const x1 = Math.min(canvasW - 1, rx + rw + pad);
  const y1 = Math.min(canvasH - 1, ry + rh + pad);
  const w = Math.max(1, x1 - x0 + 1);
  const h = Math.max(1, y1 - y0 + 1);

  const imgData = ctx.getImageData(x0, y0, w, h).data;
  const samples: Array<{ r: number; g: number; b: number; lum: number }> = [];

  for (let py = 0; py < h; py++) {
    for (let px = 0; px < w; px++) {
      const gx = x0 + px;
      const gy = y0 + py;
      // Only sample the outer border ring around [rx..rx+rw, ry..ry+rh]
      const insideTarget = gx >= rx && gx < rx + rw && gy >= ry && gy < ry + rh;
      if (insideTarget) continue;

      const idx = (py * w + px) * 4;
      const r = imgData[idx];
      const g = imgData[idx + 1];
      const b = imgData[idx + 2];
      const lum = 0.299 * r + 0.587 * g + 0.114 * b;
      samples.push({ r, g, b, lum });
    }
  }

  if (samples.length === 0) {
    return { rMean: 255, gMean: 255, bMean: 255, grainStd: 1.5, hex: '#FFFFFF' };
  }

  // Sort by luminance and take the upper 55%..90% band (ignores dark ink lines crossing the border)
  samples.sort((a, b) => a.lum - b.lum);
  const startIdx = Math.floor(samples.length * 0.45);
  const endIdx = Math.max(startIdx + 1, Math.floor(samples.length * 0.92));
  const paperSlice = samples.slice(startIdx, endIdx);

  let rSum = 0;
  let gSum = 0;
  let bSum = 0;
  for (const s of paperSlice) {
    rSum += s.r;
    gSum += s.g;
    bSum += s.b;
  }
  const count = Math.max(1, paperSlice.length);
  const rMean = rSum / count;
  const gMean = gSum / count;
  const bMean = bSum / count;

  let varSum = 0;
  for (const s of paperSlice) {
    const dr = s.r - rMean;
    varSum += dr * dr;
  }
  const grainStd = Math.min(8, Math.max(0.8, Math.sqrt(varSum / count)));
  const hex = rgbToColorFormats(rMean, gMean, bMean).hex;

  return { rMean, gMean, bMean, grainStd, hex };
}

/**
 * Reconstructs a Chameleon Paper Patch (`imageDataUrl`) for the selected normalized rectangle
 * on `canvas`, erasing stamps, signatures, stains, or unwanted marks while preserving the exact
 * surrounding paper tint, lighting gradient, and micro-grain (or keeping black printed text in
 * `remove-colored-ink` mode).
 */
export function generateMagicEraserPatchDataUrl(
  canvas: HTMLCanvasElement,
  selStartX: number,
  selStartY: number,
  selEndX: number,
  selEndY: number,
  mode: MagicEraserMode = 'chameleon-grain'
): {
  x: number;
  y: number;
  width: number;
  height: number;
  dataUrl: string;
  sampledPaperHex: string;
} {
  const minX = Math.min(selStartX, selEndX);
  const maxX = Math.max(selStartX, selEndX);
  const minY = Math.min(selStartY, selEndY);
  const maxY = Math.max(selStartY, selEndY);

  const isSingleClick = maxX - minX < 0.015 && maxY - minY < 0.015;
  const normX = isSingleClick ? Math.max(0, selStartX - 0.08) : minX;
  const normY = isSingleClick ? Math.max(0, selStartY - 0.022) : minY;
  const normW = isSingleClick ? 0.16 : Math.max(0.02, maxX - minX);
  const normH = isSingleClick ? 0.044 : Math.max(0.015, maxY - minY);

  const ctx = canvas.getContext('2d');
  const canvasW = canvas.width || 600;
  const canvasH = canvas.height || 840;

  const rx = Math.max(0, Math.min(canvasW - 4, Math.round(normX * canvasW)));
  const ry = Math.max(0, Math.min(canvasH - 4, Math.round(normY * canvasH)));
  const rw = Math.max(8, Math.min(canvasW - rx, Math.round(normW * canvasW)));
  const rh = Math.max(8, Math.min(canvasH - ry, Math.round(normH * canvasH)));

  const patchCanvas = document.createElement('canvas');
  patchCanvas.width = rw;
  patchCanvas.height = rh;
  const patchCtx = patchCanvas.getContext('2d')!;

  if (!ctx) {
    patchCtx.fillStyle = '#ffffff';
    patchCtx.fillRect(0, 0, rw, rh);
    return {
      x: normX,
      y: normY,
      width: normW,
      height: normH,
      dataUrl: patchCanvas.toDataURL('image/png'),
      sampledPaperHex: '#FFFFFF',
    };
  }

  const paper = sampleRingPaperStats(ctx, canvasW, canvasH, rx, ry, rw, rh);
  const srcRegion = ctx.getImageData(rx, ry, rw, rh);
  const outImg = patchCtx.createImageData(rw, rh);
  const src = srcRegion.data;
  const dst = outImg.data;

  // Sample 4 corner local paper colors for smooth lighting gradient interpolation
  const tlStats = sampleRingPaperStats(
    ctx,
    canvasW,
    canvasH,
    rx,
    ry,
    Math.max(6, Math.floor(rw / 3)),
    Math.max(6, Math.floor(rh / 3))
  );
  const trStats = sampleRingPaperStats(
    ctx,
    canvasW,
    canvasH,
    rx + Math.floor((rw * 2) / 3),
    ry,
    Math.max(6, Math.floor(rw / 3)),
    Math.max(6, Math.floor(rh / 3))
  );
  const blStats = sampleRingPaperStats(
    ctx,
    canvasW,
    canvasH,
    rx,
    ry + Math.floor((rh * 2) / 3),
    Math.max(6, Math.floor(rw / 3)),
    Math.max(6, Math.floor(rh / 3))
  );
  const brStats = sampleRingPaperStats(
    ctx,
    canvasW,
    canvasH,
    rx + Math.floor((rw * 2) / 3),
    ry + Math.floor((rh * 2) / 3),
    Math.max(6, Math.floor(rw / 3)),
    Math.max(6, Math.floor(rh / 3))
  );

  for (let y = 0; y < rh; y++) {
    const v = y / Math.max(1, rh - 1);
    for (let x = 0; x < rw; x++) {
      const u = x / Math.max(1, rw - 1);
      const idx = (y * rw + x) * 4;

      // Bilinear paper gradient between the 4 corners of the patch
      const wTL = (1 - u) * (1 - v);
      const wTR = u * (1 - v);
      const wBL = (1 - u) * v;
      const wBR = u * v;

      const baseR =
        tlStats.rMean * wTL +
        trStats.rMean * wTR +
        blStats.rMean * wBL +
        brStats.rMean * wBR;
      const baseG =
        tlStats.gMean * wTL +
        trStats.gMean * wTR +
        blStats.gMean * wBL +
        brStats.gMean * wBR;
      const baseB =
        tlStats.bMean * wTL +
        trStats.bMean * wTR +
        blStats.bMean * wBL +
        brStats.bMean * wBR;

      if (mode === 'remove-colored-ink') {
        // Keep dark neutral gray/black printed text, erase blue/red/colored ink (stamps, pen signatures, highlights)
        const r = src[idx];
        const g = src[idx + 1];
        const b = src[idx + 2];
        const maxC = Math.max(r, g, b);
        const minC = Math.min(r, g, b);
        const chroma = maxC - minC;
        const lum = 0.299 * r + 0.587 * g + 0.114 * b;

        const isColoredInk =
          chroma > 22 || b - r > 18 || r - b > 22 || g - r > 22;

        if (!isColoredInk && lum < 165) {
          // Neutral printed dark text -> keep it!
          dst[idx] = r;
          dst[idx + 1] = g;
          dst[idx + 2] = b;
          dst[idx + 3] = 255;
          continue;
        }
      }

      // Deterministic pseudo-random paper micro-grain
      const hash = Math.sin((x + rx) * 12.9898 + (y + ry) * 78.233) * 43758.5453;
      const noise = (hash - Math.floor(hash) - 0.5) * 2 * paper.grainStd;
      const grainOffset = mode === 'chameleon-grain' ? noise : noise * 0.25;

      // Soft edge feathering on outermost 2 pixels
      const edgeDist = Math.min(x, y, rw - 1 - x, rh - 1 - y);
      const alpha =
        mode === 'feather-inpaint' && edgeDist < 3
          ? Math.round(((edgeDist + 1) / 4) * 255)
          : 255;

      dst[idx] = Math.max(0, Math.min(255, Math.round(baseR + grainOffset)));
      dst[idx + 1] = Math.max(0, Math.min(255, Math.round(baseG + grainOffset)));
      dst[idx + 2] = Math.max(0, Math.min(255, Math.round(baseB + grainOffset)));
      dst[idx + 3] = alpha;
    }
  }

  patchCtx.putImageData(outImg, 0, 0);

  return {
    x: normX,
    y: normY,
    width: normW,
    height: normH,
    dataUrl: patchCanvas.toDataURL('image/png'),
    sampledPaperHex: paper.hex,
  };
}

// ═══════════════════════════════════════════════════════════════════════════
// 5. VISUAL PARAGRAPH TRANSLATOR ENGINE ("TRADUCTEUR VISUEL SUR PLACE")
// ═══════════════════════════════════════════════════════════════════════════

export const TRANSLATION_LANGUAGES: Array<{
  code: TranslationLanguageCode;
  label: string;
  flag: string;
}> = [
  { code: 'fr', label: 'Français', flag: '🇫🇷' },
  { code: 'en', label: 'Anglais (English)', flag: '🇬🇧' },
  { code: 'es', label: 'Espagnol (Español)', flag: '🇪🇸' },
  { code: 'de', label: 'Allemand (Deutsch)', flag: '🇩🇪' },
  { code: 'it', label: 'Italien (Italiano)', flag: '🇮🇹' },
  { code: 'pt', label: 'Portugais (Português)', flag: '🇵🇹' },
  { code: 'nl', label: 'Néerlandais (Nederlands)', flag: '🇳🇱' },
  { code: 'ar', label: 'Arabe (العربية)', flag: '🇸🇦' },
  { code: 'ja', label: 'Japonais (日本語)', flag: '🇯🇵' },
  { code: 'zh', label: 'Chinois (中文)', flag: '🇨🇳' },
];

/**
 * Extracts a paragraph block from `spans` given a user drag box or single click,
 * AND samples the exact paper background color & text ink color from `canvas`.
 */
export function extractRegionParagraphAndPaperColor(
  canvas: HTMLCanvasElement,
  spans: NormalizedTextSpanBox[],
  selStartX: number,
  selStartY: number,
  selEndX: number,
  selEndY: number
): {
  x: number;
  y: number;
  width: number;
  height: number;
  sourceText: string;
  sampledPaperHex: string;
  sampledInkHex: string;
  estimatedFontSizePt: number;
} {
  const minX = Math.min(selStartX, selEndX);
  const maxX = Math.max(selStartX, selEndX);
  const minY = Math.min(selStartY, selEndY);
  const maxY = Math.max(selStartY, selEndY);

  const isSingleClick = maxX - minX < 0.02 && maxY - minY < 0.02;

  let hitSpans: NormalizedTextSpanBox[] = [];

  if (isSingleClick) {
    // Find the clicked span, then expand to include contiguous lines of the same paragraph
    const seed = spans.find(
      (sp) =>
        selStartX >= sp.x - 0.02 &&
        selStartX <= sp.x + sp.width + 0.02 &&
        selStartY >= sp.y - 0.015 &&
        selStartY <= sp.y + sp.height + 0.015
    );
    if (seed) {
      // Group spans that belong to the same paragraph block around seed.y
      const sortedByY = [...spans].sort((a, b) => a.y - b.y);
      let topY = seed.y;
      let botY = seed.y + seed.height;
      // Expand upwards & downwards while vertical gap < 0.024
      for (let pass = 0; pass < 6; pass++) {
        for (const sp of sortedByY) {
          const spBot = sp.y + sp.height;
          const horizOverlap =
            Math.min(seed.x + 0.55, sp.x + sp.width) - Math.max(seed.x - 0.15, sp.x);
          if (horizOverlap > -0.05) {
            if (sp.y >= topY - 0.022 && spBot <= botY + 0.022) {
              topY = Math.min(topY, sp.y);
              botY = Math.max(botY, spBot);
            }
          }
        }
      }
      hitSpans = spans.filter(
        (sp) => sp.y >= topY - 0.005 && sp.y + sp.height <= botY + 0.005
      );
    }
  } else {
    hitSpans = spans.filter((sp) => {
      const overlapX = Math.min(maxX, sp.x + sp.width) - Math.max(minX, sp.x);
      const overlapY = Math.min(maxY, sp.y + sp.height) - Math.max(minY, sp.y);
      return overlapX > -0.004 && overlapY > 0.002;
    });
  }

  let bx = isSingleClick ? Math.max(0.04, selStartX - 0.2) : minX;
  let by = isSingleClick ? Math.max(0.04, selStartY - 0.025) : minY;
  let bw = isSingleClick ? 0.45 : Math.max(0.08, maxX - minX);
  let bh = isSingleClick ? 0.06 : Math.max(0.025, maxY - minY);
  let sourceText = '';

  if (hitSpans.length > 0) {
    let bMinX = 1;
    let bMinY = 1;
    let bMaxX = 0;
    let bMaxY = 0;
    for (const sp of hitSpans) {
      if (sp.x < bMinX) bMinX = sp.x;
      if (sp.y < bMinY) bMinY = sp.y;
      if (sp.x + sp.width > bMaxX) bMaxX = sp.x + sp.width;
      if (sp.y + sp.height > bMaxY) bMaxY = sp.y + sp.height;
    }
    bx = Math.max(0.01, bMinX - 0.004);
    by = Math.max(0.01, bMinY - 0.003);
    bw = Math.min(0.98 - bx, Math.max(0.08, bMaxX - bMinX + 0.008));
    bh = Math.min(0.98 - by, Math.max(0.022, bMaxY - bMinY + 0.006));

    // Group into lines by Y coordinate
    const sorted = [...hitSpans].sort((a, b) =>
      Math.abs(a.y - b.y) > 0.009 ? a.y - b.y : a.x - b.x
    );
    const lines: string[] = [];
    let currentLineY = sorted[0].y;
    let currentLineWords: string[] = [];
    for (const sp of sorted) {
      if (Math.abs(sp.y - currentLineY) > 0.011) {
        lines.push(currentLineWords.join(' '));
        currentLineWords = [sp.text];
        currentLineY = sp.y;
      } else {
        currentLineWords.push(sp.text);
      }
    }
    if (currentLineWords.length > 0) {
      lines.push(currentLineWords.join(' '));
    }
    sourceText = lines.join(' ').replace(/\s+/g, ' ').trim();
  }

  // Sample paper color & darkest ink color inside the region
  const ctx = canvas.getContext('2d');
  let sampledPaperHex = '#FFFFFF';
  let sampledInkHex = '#0F172A';
  if (ctx && canvas.width > 16 && canvas.height > 16) {
    const rx = Math.max(0, Math.round(bx * canvas.width));
    const ry = Math.max(0, Math.round(by * canvas.height));
    const rw = Math.max(8, Math.min(canvas.width - rx, Math.round(bw * canvas.width)));
    const rh = Math.max(8, Math.min(canvas.height - ry, Math.round(bh * canvas.height)));
    const paper = sampleRingPaperStats(ctx, canvas.width, canvas.height, rx, ry, rw, rh);
    sampledPaperHex = paper.hex;

    // Sample darkest ink pixel inside region
    const data = ctx.getImageData(rx, ry, rw, rh).data;
    let minLum = 255;
    let darkR = 15;
    let darkG = 23;
    let darkB = 42;
    for (let i = 0; i < data.length; i += 16) {
      const r = data[i];
      const g = data[i + 1];
      const b = data[i + 2];
      const lum = 0.299 * r + 0.587 * g + 0.114 * b;
      if (lum < minLum) {
        minLum = lum;
        darkR = r;
        darkG = g;
        darkB = b;
      }
    }
    if (minLum < 180) {
      sampledInkHex = rgbToColorFormats(darkR, darkG, darkB).hex;
    }
  }

  // Estimate comfortable font size in PDF points so the translation fits the box
  const boxAreaPts = bw * 595 * (bh * 842);
  const charCount = Math.max(20, sourceText.length);
  const estimatedFontSizePt = Math.max(
    8.5,
    Math.min(13.5, Math.round(Math.sqrt(boxAreaPts / (charCount * 0.68)) * 10) / 10)
  );

  return {
    x: bx,
    y: by,
    width: bw,
    height: bh,
    sourceText,
    sampledPaperHex,
    sampledInkHex,
    estimatedFontSizePt,
  };
}

/**
 * Automatically partitions all spans on a page into paragraph blocks for 1-click full-page translation
 */
export function autoDetectPageParagraphBlocks(
  spans: NormalizedTextSpanBox[]
): Array<{ x: number; y: number; width: number; height: number; text: string }> {
  if (spans.length === 0) return [];
  const sorted = [...spans].sort((a, b) =>
    Math.abs(a.y - b.y) > 0.009 ? a.y - b.y : a.x - b.x
  );

  // First group into lines
  const lines: Array<{
    x: number;
    y: number;
    maxX: number;
    maxY: number;
    text: string;
  }> = [];

  for (const sp of sorted) {
    const last = lines[lines.length - 1];
    if (last && Math.abs(sp.y - last.y) <= 0.011) {
      last.x = Math.min(last.x, sp.x);
      last.maxX = Math.max(last.maxX, sp.x + sp.width);
      last.maxY = Math.max(last.maxY, sp.y + sp.height);
      last.text += ` ${sp.text}`;
    } else {
      lines.push({
        x: sp.x,
        y: sp.y,
        maxX: sp.x + sp.width,
        maxY: sp.y + sp.height,
        text: sp.text,
      });
    }
  }

  // Merge consecutive lines into paragraph blocks when vertical gap < 0.022
  const blocks: Array<{
    x: number;
    y: number;
    maxX: number;
    maxY: number;
    lines: string[];
  }> = [];

  for (const ln of lines) {
    const prev = blocks[blocks.length - 1];
    if (
      prev &&
      ln.y - prev.maxY < 0.02 &&
      Math.abs(ln.x - prev.x) < 0.18 &&
      prev.lines.length < 7
    ) {
      prev.x = Math.min(prev.x, ln.x);
      prev.maxX = Math.max(prev.maxX, ln.maxX);
      prev.maxY = Math.max(prev.maxY, ln.maxY);
      prev.lines.push(ln.text.trim());
    } else {
      blocks.push({
        x: ln.x,
        y: ln.y,
        maxX: ln.maxX,
        maxY: ln.maxY,
        lines: [ln.text.trim()],
      });
    }
  }

  return blocks
    .map((b) => ({
      x: Math.max(0.01, b.x - 0.003),
      y: Math.max(0.01, b.y - 0.002),
      width: Math.min(0.98 - b.x, Math.max(0.06, b.maxX - b.x + 0.006)),
      height: Math.min(0.98 - b.y, Math.max(0.02, b.maxY - b.y + 0.004)),
      text: b.lines.join(' ').replace(/\s+/g, ' ').trim(),
    }))
    .filter((b) => b.text.length >= 3);
}

const OFFLINE_DICTIONARY_FR_EN: Array<[RegExp, string]> = [
  [/\bcontrat cadre de prestation\b/gi, 'Master Services Agreement'],
  [/\bcontrat\b/gi, 'Contract'],
  [/\bfacture\b/gi, 'Invoice'],
  [/\bdevis\b/gi, 'Quote'],
  [/\bentre les soussign[ée]s\b/gi, 'Between the undersigned'],
  [/\bil a [ée]t[ée] convenu ce qui suit\b/gi, 'it has been agreed as follows'],
  [/\bobjet du contrat\b/gi, 'Purpose of the Agreement'],
  [/\bconditions financi[èe]res\b/gi, 'Financial Terms'],
  [/\bpropri[ée]t[ée] intellectuelle\b/gi, 'Intellectual Property'],
  [/\bconfidentialit[ée]\b/gi, 'Confidentiality'],
  [/\bsignature des parties\b/gi, 'Signatures of the Parties'],
  [/\blu et approuv[ée]\b/gi, 'Read and approved'],
  [/\bbon pour accord\b/gi, 'Good for agreement'],
  [/\bfait [àa]\b/gi, 'Done in'],
  [/\bmontant total\b/gi, 'Total amount'],
  [/\bhors taxes\b/gi, 'excluding tax'],
  [/\btoutes taxes comprises\b/gi, 'including all taxes'],
];

const OFFLINE_DICTIONARY_EN_FR: Array<[RegExp, string]> = [
  [/\bmaster services agreement\b/gi, 'Contrat Cadre de Prestation'],
  [/\bterms and conditions\b/gi, 'Conditions Générales'],
  [/\bnon-disclosure agreement\b/gi, 'Accord de Confidentialité (NDA)'],
  [/\bbetween the undersigned\b/gi, 'Entre les soussignés'],
  [/\bintellectual property\b/gi, 'Propriété intellectuelle'],
  [/\bconfidentiality\b/gi, 'Confidentialité'],
  [/\binvoice\b/gi, 'Facture'],
  [/\btotal amount\b/gi, 'Montant total'],
  [/\bread and approved\b/gi, 'Lu et approuvé'],
  [/\bsignature\b/gi, 'Signature'],
  [/\bpage\b/gi, 'Page'],
  [/\bthis agreement\b/gi, 'ce contrat'],
  [/\bthe parties agree\b/gi, 'les parties conviennent'],
];

const TARGET_LANG_NAMES: Record<TranslationLanguageCode, string> = {
  fr: 'French',
  en: 'English',
  es: 'Spanish',
  de: 'German',
  it: 'Italian',
  pt: 'Portuguese',
  nl: 'Dutch',
  ar: 'Arabic',
  ja: 'Japanese',
  zh: 'Simplified Chinese',
};

/**
 * Translates `text` into `targetLang`.
 * Prioritizes 100% local processing:
 * 1. Checks for local LLM (Ollama preferring qwen3.5:9b or LM Studio) over 127.0.0.1 (zero cloud).
 * 2. If no local LLM is running, strictly respects privacy: cloud services (Google / MyMemory)
 *    are NEVER contacted unless explicitly allowed by the user (options.allowCloud or localStorage 'kaona:allow-cloud-translation').
 * 3. Falls back to the built-in offline terminology dictionary.
 */
export async function translateTextHybrid(
  text: string,
  sourceLang: string = 'auto',
  targetLang: TranslationLanguageCode = 'fr',
  options?: { allowCloud?: boolean }
): Promise<{ translatedText: string; detectedSourceLang: string; engine: 'neural' | 'offline' }> {
  const clean = text.trim();
  if (!clean) {
    return { translatedText: '', detectedSourceLang: sourceLang, engine: 'offline' };
  }

  const targetLangName = TARGET_LANG_NAMES[targetLang] || targetLang;

  // 1. Prioritize Local Offline LLM (Ollama on :11434 or LM Studio on :1234) — 100% Private
  try {
    const runtime = await detectLocalLlmRuntime();
    if (runtime.available && runtime.preferredModel) {
      if (runtime.provider === 'ollama') {
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), 12000);
        const res = await fetch('http://127.0.0.1:11434/api/chat', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            model: runtime.preferredModel,
            messages: [
              {
                role: 'system',
                content: `You are a professional, accurate document translator. Translate the given text directly into ${targetLangName}. Output ONLY the translated text without quotes, markdown fences, notes, or explanations.`,
              },
              { role: 'user', content: clean },
            ],
            stream: false,
            think: false,
          }),
          signal: ctrl.signal,
        });
        clearTimeout(timer);
        if (res.ok) {
          const json = await res.json();
          let translated = (json?.message?.content || '').trim();
          // Remove potential <think> tags if any
          translated = translated.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
          if (translated) {
            return {
              translatedText: translated,
              detectedSourceLang: sourceLang,
              engine: 'offline',
            };
          }
        }
      } else if (runtime.provider === 'lmstudio') {
        const ctrl = new AbortController();
        const timer = setTimeout(() => ctrl.abort(), 12000);
        const res = await fetch('http://127.0.0.1:1234/v1/chat/completions', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({
            model: runtime.preferredModel,
            messages: [
              {
                role: 'system',
                content: `You are a professional, accurate document translator. Translate the given text directly into ${targetLangName}. Output ONLY the translated text without quotes, markdown fences, notes, or explanations.`,
              },
              { role: 'user', content: clean },
            ],
            temperature: 0.2,
          }),
          signal: ctrl.signal,
        });
        clearTimeout(timer);
        if (res.ok) {
          const json = await res.json();
          let translated = (json?.choices?.[0]?.message?.content || '').trim();
          translated = translated.replace(/<think>[\s\S]*?<\/think>/gi, '').trim();
          if (translated) {
            return {
              translatedText: translated,
              detectedSourceLang: sourceLang,
              engine: 'offline',
            };
          }
        }
      }
    }
  } catch {
    // Local LLM not reachable or timeout, proceed to privacy check
  }

  // 2. Strict Privacy Gate: Only query external third-party endpoints if user explicitly opted in
  const isCloudAllowed =
    options?.allowCloud ??
    (typeof localStorage !== 'undefined' &&
      localStorage.getItem('kaona:allow-cloud-translation') === 'true');

  if (isCloudAllowed) {
    // Try fast GTX neural translation endpoint
    try {
      const controller = new AbortController();
      const timer = setTimeout(() => controller.abort(), 3800);
      const url = `https://translate.googleapis.com/translate_a/single?client=gtx&sl=${encodeURIComponent(
        sourceLang || 'auto'
      )}&tl=${encodeURIComponent(targetLang)}&dt=t&q=${encodeURIComponent(clean)}`;

      const res = await fetch(url, { signal: controller.signal });
      clearTimeout(timer);
      if (res.ok) {
        const data = await res.json();
        if (Array.isArray(data) && Array.isArray(data[0])) {
          const parts = data[0]
            .map((seg: unknown) => (Array.isArray(seg) && typeof seg[0] === 'string' ? seg[0] : ''))
            .join('');
          const detected = typeof data[2] === 'string' ? data[2] : sourceLang;
          if (parts.trim()) {
            return {
              translatedText: parts.trim(),
              detectedSourceLang: detected,
              engine: 'neural',
            };
          }
        }
      }
    } catch {
      // Fallback to MyMemory or offline dictionary
    }

    // Fallback to MyMemory API
    try {
      const sl = sourceLang === 'auto' ? (targetLang === 'fr' ? 'en' : 'fr') : sourceLang;
      if (sl !== targetLang) {
        const controller = new AbortController();
        const timer = setTimeout(() => controller.abort(), 3200);
        const url = `https://api.mymemory.translated.net/get?q=${encodeURIComponent(
          clean.slice(0, 480)
        )}&langpair=${sl}|${targetLang}`;
        const res = await fetch(url, { signal: controller.signal });
        clearTimeout(timer);
        if (res.ok) {
          const data = await res.json();
          const translated = data?.responseData?.translatedText;
          if (typeof translated === 'string' && translated.trim()) {
            return {
              translatedText: translated.trim(),
              detectedSourceLang: sl,
              engine: 'neural',
            };
          }
        }
      }
    } catch {
      // Offline fallback
    }
  }

  // 3. Offline built-in dictionary fallback (zero external requests)
  let out = clean;
  if (targetLang === 'en') {
    for (const [rx, repl] of OFFLINE_DICTIONARY_FR_EN) {
      out = out.replace(rx, repl);
    }
  } else if (targetLang === 'fr') {
    for (const [rx, repl] of OFFLINE_DICTIONARY_EN_FR) {
      out = out.replace(rx, repl);
    }
  }

  // If dictionary didn't change anything and cloud was not consented, inform user clearly
  if (out === clean && !isCloudAllowed) {
    return {
      translatedText: `[IA locale hors-ligne • Lancez Ollama (:11434) ou activez la traduction cloud dans les Paramètres] ${clean}`,
      detectedSourceLang: sourceLang,
      engine: 'offline',
    };
  }

  return {
    translatedText: out === clean ? `[${targetLang.toUpperCase()}] ${clean}` : out,
    detectedSourceLang: sourceLang,
    engine: 'offline',
  };
}

// ═══════════════════════════════════════════════════════════════════════════
// 6. IN-PLACE NATIVE PDF TEXT EDITING ENGINE
// ═══════════════════════════════════════════════════════════════════════════

export interface EditablePdfTextLine {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
  text: string;
  fontSizePt: number;
  fontFamily: 'Helvetica' | 'Times' | 'Courier' | 'Inter' | 'Playfair';
  fontWeight: 'normal' | 'bold';
  fontStyle: 'normal' | 'italic';
}

function multiplyPdfTransform(m1: number[], m2: number[]): number[] {
  return [
    m1[0] * m2[0] + m1[2] * m2[1],
    m1[1] * m2[0] + m1[3] * m2[1],
    m1[0] * m2[2] + m1[2] * m2[3],
    m1[1] * m2[2] + m1[3] * m2[3],
    m1[0] * m2[4] + m1[2] * m2[5] + m1[4],
    m1[1] * m2[4] + m1[3] * m2[5] + m1[5],
  ];
}

function detectPdfFontTraits(
  rawFontName?: string,
  styleFamily?: string
): {
  fontFamily: 'Helvetica' | 'Times' | 'Courier' | 'Inter' | 'Playfair';
  fontWeight: 'normal' | 'bold';
  fontStyle: 'normal' | 'italic';
} {
  const combined = `${rawFontName || ''} ${styleFamily || ''}`.toLowerCase();
  let fontFamily: 'Helvetica' | 'Times' | 'Courier' | 'Inter' | 'Playfair' = 'Helvetica';
  if (/(courier|mono|consolas|menlo|fira\s*code|jetbrains)/.test(combined)) {
    fontFamily = 'Courier';
  } else if (/(playfair|didot|bodoni)/.test(combined)) {
    fontFamily = 'Playfair';
  } else if (
    /(times|georgia|garamond|cambria|minion|palatino|baskerville)/.test(combined) ||
    (/\bserif\b/.test(combined) && !/sans-serif/.test(combined))
  ) {
    fontFamily = 'Times';
  } else if (/(inter|segoe|roboto|open\s*sans)/.test(combined)) {
    fontFamily = 'Inter';
  }

  const fontWeight: 'normal' | 'bold' = /(bold|black|heavy|semibold|demibold|[-_+]bd\b)/.test(
    combined
  )
    ? 'bold'
    : 'normal';
  const fontStyle: 'normal' | 'italic' = /(italic|oblique|[-_+]it\b)/.test(combined)
    ? 'italic'
    : 'normal';

  return { fontFamily, fontWeight, fontStyle };
}

/**
 * Extracts clickable, baseline-grouped native text lines/cells on the given page
 * in normalized `0..1` coordinates (accounting for page rotation and cropBox).
 * Adjacent runs on the same baseline are joined smartly while preserving table column gaps.
 */
export async function extractEditablePdfTextLinesForPage(
  sourceDoc: LoadedSourceDoc | undefined,
  pageDesc: PageDescriptor
): Promise<EditablePdfTextLine[]> {
  if (!sourceDoc) return [];
  try {
    const pdfjsDoc = await getPdfjsProxy(sourceDoc);
    const page = await pdfjsDoc.getPage(pageDesc.sourcePageIndex + 1);
    const totalRot = (((page.rotate || 0) + (pageDesc.rotation || 0)) % 360 + 360) % 360;
    const vp = page.getViewport({ scale: 1, rotation: totalRot });
    const fullW = vp.width || pageDesc.width || 595;
    const fullH = vp.height || pageDesc.height || 842;

    const cb = pageDesc.cropBox;
    const cropX = cb ? cb.x * fullW : 0;
    const cropY = cb ? cb.y * fullH : 0;
    const effW = cb ? Math.max(20, cb.width * fullW) : fullW;
    const effH = cb ? Math.max(20, cb.height * fullH) : fullH;

    const tc = await page.getTextContent();
    const stylesMap = (tc as unknown as { styles?: Record<string, { fontFamily?: string }> })
      .styles || {};
    const items = tc.items as Array<{
      str?: string;
      transform?: number[];
      width?: number;
      height?: number;
      fontName?: string;
    }>;

    interface RawRun {
      leftPts: number;
      rightPts: number;
      baselinePts: number;
      topPts: number;
      bottomPts: number;
      fontH: number;
      str: string;
      fontName?: string;
      styleFamily?: string;
    }

    const runs: RawRun[] = [];
    for (const it of items) {
      if (!it.str || !it.str.trim() || !it.transform) continue;
      const m = multiplyPdfTransform(vp.transform, it.transform);
      const vx = m[4] - cropX;
      const vyBaseline = m[5] - cropY;
      const fontH = Math.max(
        6.5,
        Math.min(
          84,
          Math.hypot(m[2], m[3]) ||
            Math.hypot(it.transform[0], it.transform[1]) ||
            it.height ||
            11
        )
      );
      const runW = Math.max(fontH * 0.35, it.width || it.str.length * fontH * 0.5);
      const topPts = vyBaseline - fontH * 0.88;
      const bottomPts = vyBaseline + fontH * 0.28;

      if (vx + runW < 0 || vx > effW || bottomPts < 0 || topPts > effH) continue;

      runs.push({
        leftPts: vx,
        rightPts: vx + runW,
        baselinePts: vyBaseline,
        topPts,
        bottomPts,
        fontH,
        str: it.str,
        fontName: it.fontName,
        styleFamily: it.fontName ? stylesMap[it.fontName]?.fontFamily : undefined,
      });
    }

    if (runs.length === 0) return [];

    // Sort top-to-bottom by baseline, then left-to-right
    runs.sort((a, b) =>
      Math.abs(a.baselinePts - b.baselinePts) > Math.min(a.fontH, b.fontH) * 0.36
        ? a.baselinePts - b.baselinePts
        : a.leftPts - b.leftPts
    );

    // Group runs into logical lines / table cells
    const groups: RawRun[][] = [];
    for (const r of runs) {
      const lastGroup = groups[groups.length - 1];
      if (!lastGroup) {
        groups.push([r]);
        continue;
      }
      const prev = lastGroup[lastGroup.length - 1];
      const sameBaseline =
        Math.abs(r.baselinePts - prev.baselinePts) <= Math.min(r.fontH, prev.fontH) * 0.38;
      const gapPts = r.leftPts - prev.rightPts;
      // Keep separate table columns / distant tabs as independent clickable boxes!
      const closeHorizontally = gapPts >= -prev.fontH * 0.6 && gapPts <= Math.max(prev.fontH * 1.85, 16);

      if (sameBaseline && closeHorizontally) {
        lastGroup.push(r);
      } else {
        groups.push([r]);
      }
    }

    const lines: EditablePdfTextLine[] = [];
    groups.forEach((grp, idx) => {
      grp.sort((a, b) => a.leftPts - b.leftPts);
      let combined = '';
      let minLeft = Infinity;
      let maxRight = -Infinity;
      let minTop = Infinity;
      let maxBottom = -Infinity;
      let fontSum = 0;

      grp.forEach((part, pIdx) => {
        if (pIdx > 0) {
          const prev = grp[pIdx - 1];
          const gap = part.leftPts - prev.rightPts;
          if (
            gap > prev.fontH * 0.16 &&
            !combined.endsWith(' ') &&
            !part.str.startsWith(' ')
          ) {
            combined += ' ';
          }
        }
        combined += part.str;
        if (part.leftPts < minLeft) minLeft = part.leftPts;
        if (part.rightPts > maxRight) maxRight = part.rightPts;
        if (part.topPts < minTop) minTop = part.topPts;
        if (part.bottomPts > maxBottom) maxBottom = part.bottomPts;
        fontSum += part.fontH;
      });

      const cleanText = combined.replace(/\s+/g, ' ').trim();
      if (!cleanText) return;

      const avgFontPt = Math.round((fontSum / grp.length) * 2) / 2;
      const traits = detectPdfFontTraits(grp[0].fontName, grp[0].styleFamily);

      // Add a tiny 1.5pt bleed so the background patch covers glyph anti-aliasing cleanly
      const padX = 1.6;
      const padY = 1.2;
      const normX = Math.max(0, Math.min(0.985, (minLeft - padX) / effW));
      const normY = Math.max(0, Math.min(0.985, (minTop - padY) / effH));
      const normW = Math.max(
        0.018,
        Math.min(1 - normX, (maxRight - minLeft + padX * 2.4) / effW)
      );
      const normH = Math.max(
        0.014,
        Math.min(1 - normY, (maxBottom - minTop + padY * 2.2) / effH)
      );

      lines.push({
        id: `nline-${pageDesc.id}-${idx}`,
        x: normX,
        y: normY,
        width: normW,
        height: normH,
        text: cleanText,
        fontSizePt: Math.max(6.5, Math.min(72, avgFontPt)),
        fontFamily: traits.fontFamily,
        fontWeight: traits.fontWeight,
        fontStyle: traits.fontStyle,
      });
    });

    return lines;
  } catch {
    return [];
  }
}

/**
 * Samples the exact surrounding paper background HEX and foreground glyph ink HEX
 * for a normalized text box on the rendered PDF canvas (works on white, cream, colored, and dark pages).
 */
export function sampleNativeTextColorsFromCanvas(
  canvas: HTMLCanvasElement | null,
  box: { x: number; y: number; width: number; height: number }
): { paperHex: string; inkHex: string } {
  if (!canvas) {
    return { paperHex: '#ffffff', inkHex: '#0f172a' };
  }
  const ctx = canvas.getContext('2d');
  const cw = canvas.width;
  const ch = canvas.height;
  if (!ctx || cw < 16 || ch < 16) {
    return { paperHex: '#ffffff', inkHex: '#0f172a' };
  }

  const rx = Math.max(0, Math.min(cw - 4, Math.round(box.x * cw)));
  const ry = Math.max(0, Math.min(ch - 4, Math.round(box.y * ch)));
  const rw = Math.max(4, Math.min(cw - rx, Math.round(box.width * cw)));
  const rh = Math.max(4, Math.min(ch - ry, Math.round(box.height * ch)));

  // 1. Sample outer 4px perimeter ring for median paper color
  const pad = 4;
  const x0 = Math.max(0, rx - pad);
  const y0 = Math.max(0, ry - pad);
  const x1 = Math.min(cw - 1, rx + rw + pad);
  const y1 = Math.min(ch - 1, ry + rh + pad);
  const ow = Math.max(1, x1 - x0 + 1);
  const oh = Math.max(1, y1 - y0 + 1);

  const outerData = ctx.getImageData(x0, y0, ow, oh).data;
  const ringPixels: Array<{ r: number; g: number; b: number; lum: number }> = [];
  const innerPixels: Array<{ r: number; g: number; b: number }> = [];

  for (let py = 0; py < oh; py++) {
    for (let px = 0; px < ow; px++) {
      const gx = x0 + px;
      const gy = y0 + py;
      const idx = (py * ow + px) * 4;
      const r = outerData[idx];
      const g = outerData[idx + 1];
      const b = outerData[idx + 2];
      const inside = gx >= rx && gx < rx + rw && gy >= ry && gy < ry + rh;
      if (inside) {
        innerPixels.push({ r, g, b });
      } else {
        ringPixels.push({ r, g, b, lum: 0.299 * r + 0.587 * g + 0.114 * b });
      }
    }
  }

  let paperR = 255;
  let paperG = 255;
  let paperB = 255;
  if (ringPixels.length > 0) {
    ringPixels.sort((a, b) => a.lum - b.lum);
    const mid = ringPixels[Math.floor(ringPixels.length * 0.6)];
    paperR = mid.r;
    paperG = mid.g;
    paperB = mid.b;
  }
  const paperHex = rgbToColorFormats(paperR, paperG, paperB).hex.toLowerCase();

  // 2. Find inner pixels farthest from paper color (the glyph strokes)
  if (innerPixels.length === 0) {
    const paperLum = 0.299 * paperR + 0.587 * paperG + 0.114 * paperB;
    return { paperHex, inkHex: paperLum < 110 ? '#f8fafc' : '#0f172a' };
  }

  const scored = innerPixels.map((p) => {
    const dr = p.r - paperR;
    const dg = p.g - paperG;
    const db = p.b - paperB;
    return { ...p, distSq: dr * dr + dg * dg + db * db };
  });
  scored.sort((a, b) => b.distSq - a.distSq);

  const topCount = Math.max(1, Math.min(24, Math.floor(scored.length * 0.08)));
  const inkCandidates = scored.slice(0, topCount).filter((s) => s.distSq > 900);

  if (inkCandidates.length === 0) {
    const paperLum = 0.299 * paperR + 0.587 * paperG + 0.114 * paperB;
    return { paperHex, inkHex: paperLum < 110 ? '#f8fafc' : '#0f172a' };
  }

  let ir = 0;
  let ig = 0;
  let ib = 0;
  for (const c of inkCandidates) {
    ir += c.r;
    ig += c.g;
    ib += c.b;
  }
  const inkHex = rgbToColorFormats(
    ir / inkCandidates.length,
    ig / inkCandidates.length,
    ib / inkCandidates.length
  ).hex.toLowerCase();

  return { paperHex, inkHex };
}


