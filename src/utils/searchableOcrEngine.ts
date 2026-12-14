import {
  PDFDocument,
  PDFNumber,
  PDFOperator,
  PDFOperatorNames,
  StandardFonts,
  degrees,
  popGraphicsState,
  pushGraphicsState,
} from 'pdf-lib';
import type { LoadedSourceDoc, PageDescriptor } from '../types/pdf';
import { clearPdfjsCache, getPdfjsProxy, renderPageToCanvas } from './pdfEngine';
import { getLocalTesseractWorkerOptions } from './tesseractConfig';

export interface OcrLanguageOption {
  code: string;
  label: string;
}

export const OCR_LANGUAGE_OPTIONS: OcrLanguageOption[] = [
  { code: 'fra+eng', label: 'Français + English (Bilingue Auto)' },
  { code: 'fra', label: 'Français' },
  { code: 'eng', label: 'English' },
  { code: 'spa', label: 'Español' },
  { code: 'deu', label: 'Deutsch' },
  { code: 'ita', label: 'Italiano' },
  { code: 'por', label: 'Português' },
  { code: 'nld', label: 'Nederlands' },
  { code: 'pol', label: 'Polski' },
  { code: 'rus', label: 'Русский' },
  { code: 'ara', label: 'العربية' },
  { code: 'jpn', label: '日本語' },
  { code: 'chi_sim', label: '简体中文' },
];

export interface WorkspaceScanDetectionResult {
  isMostlyScanned: boolean;
  scannedPageIndices: number[];
  nativeTextPageIndices: number[];
  totalPages: number;
}

function sanitizeOcrWordToWinAnsi(input: string): string {
  return input
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/\u2013/g, '-')
    .replace(/\u2014/g, '--')
    .replace(/\u2026/g, '...')
    .replace(/\u0152/g, 'OE')
    .replace(/\u0153/g, 'oe')
    .replace(/[^\x20-\x7E\xA0-\xFF]/g, '')
    .trim();
}

/**
 * Fast inspection across workspace pages to detect image-only / scanned pages
 * that contain fewer than 10 characters of selectable vector text.
 */
export async function detectWorkspaceScannedStatus(
  sourceDocs: LoadedSourceDoc[],
  pages: PageDescriptor[]
): Promise<WorkspaceScanDetectionResult> {
  const scannedPageIndices: number[] = [];
  const nativeTextPageIndices: number[] = [];

  if (pages.length === 0 || sourceDocs.length === 0) {
    return {
      isMostlyScanned: false,
      scannedPageIndices: [],
      nativeTextPageIndices: [],
      totalPages: 0,
    };
  }

  // Check all pages up to 60 (for huge 500p books, sample first 40 + extrapolate/check fast)
  const maxInspect = Math.min(pages.length, 60);
  for (let i = 0; i < maxInspect; i++) {
    const p = pages[i];
    const src = sourceDocs.find((s) => s.id === p.sourceDocId);
    if (!src || src.isNativeThemedMarkdown) {
      nativeTextPageIndices.push(i);
      continue;
    }
    try {
      const proxy = await getPdfjsProxy(src);
      const pageNum = p.sourcePageIndex + 1;
      if (pageNum < 1 || pageNum > proxy.numPages) continue;
      const pdfPage = await proxy.getPage(pageNum);
      const tc = await pdfPage.getTextContent();
      let charCount = 0;
      for (const item of tc.items) {
        if ('str' in item && item.str) {
          charCount += item.str.replace(/\s+/g, '').length;
          if (charCount >= 14) break;
        }
      }
      if (charCount < 14) {
        scannedPageIndices.push(i);
      } else {
        nativeTextPageIndices.push(i);
      }
    } catch {
      // ignore page error
    }
  }

  // If document has > 60 pages and >80% of first 60 are scanned, include remaining pages in scanned list
  if (pages.length > maxInspect && scannedPageIndices.length >= maxInspect * 0.8) {
    for (let i = maxInspect; i < pages.length; i++) {
      scannedPageIndices.push(i);
    }
  }

  const isMostlyScanned =
    scannedPageIndices.length > 0 &&
    scannedPageIndices.length >= Math.max(1, Math.ceil(Math.min(pages.length, maxInspect) * 0.6));

  return {
    isMostlyScanned,
    scannedPageIndices,
    nativeTextPageIndices,
    totalPages: pages.length,
  };
}

function enhanceCanvasForOcrRecognition(canvas: HTMLCanvasElement): void {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const img = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const d = img.data;
  // Gentle luminance contrast stretch that sharpens grey scan text without harsh binarization artifacts
  for (let i = 0; i < d.length; i += 4) {
    const lum = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
    let v = lum;
    if (lum > 212) {
      v = 255;
    } else if (lum < 75) {
      v = Math.max(0, lum * 0.65);
    } else {
      v = ((lum - 75) / (212 - 75)) * 235 + 10;
    }
    const c = Math.max(0, Math.min(255, Math.round(v)));
    d[i] = c;
    d[i + 1] = c;
    d[i + 2] = c;
  }
  ctx.putImageData(img, 0, 0);
}

export interface SearchableOcrProgressInfo {
  currentPageNumber: number;
  currentStepIndex: number;
  totalSteps: number;
  pagePercent: number;
  overallPercent: number;
  statusText: string;
}

export interface SearchableOcrRunResult {
  updatedSourceDocs: LoadedSourceDoc[];
  processedPagesCount: number;
  recognizedWordsCount: number;
  averageConfidence: number;
  extractedMarkdown: string;
}

/**
 * Runs multi-page Tesseract OCR across target pages and injects an ISO 32000-1
 * invisible selectable vector text layer (`3 Tr` + exact horizontal width scaling `Tz`)
 * directly into the underlying PDF pages without altering the visual scan pixels.
 */
export async function makeWorkspaceSearchableWithOcr(options: {
  sourceDocs: LoadedSourceDoc[];
  pages: PageDescriptor[];
  targetPageIndices: number[];
  lang: string;
  enhanceContrast?: boolean;
  signal?: { aborted: boolean };
  onProgress?: (info: SearchableOcrProgressInfo) => void;
}): Promise<SearchableOcrRunResult> {
  const {
    sourceDocs,
    pages,
    targetPageIndices,
    lang = 'fra+eng',
    enhanceContrast = true,
    signal,
    onProgress,
  } = options;

  const validIndices = Array.from(new Set(targetPageIndices))
    .filter((idx) => idx >= 0 && idx < pages.length)
    .sort((a, b) => a - b);

  if (validIndices.length === 0) {
    return {
      updatedSourceDocs: sourceDocs,
      processedPagesCount: 0,
      recognizedWordsCount: 0,
      averageConfidence: 0,
      extractedMarkdown: '',
    };
  }

  // Load mutable PDFDocument instances for every sourceDoc touched by validIndices
  const touchedDocIds = new Set(validIndices.map((idx) => pages[idx].sourceDocId));
  const pdfLibDocs = new Map<
    string,
    { pdfDoc: PDFDocument; font: Awaited<ReturnType<PDFDocument['embedFont']>> }
  >();

  for (const src of sourceDocs) {
    if (!touchedDocIds.has(src.id)) continue;
    const pdfDoc = await PDFDocument.load(src.bytes, {
      ignoreEncryption: true,
      updateMetadata: false,
    });
    const font = await pdfDoc.embedFont(StandardFonts.Helvetica);
    pdfLibDocs.set(src.id, { pdfDoc, font });
  }

  // Track already-injected (sourceDocId, sourcePageIndex) pairs in case a page was cloned
  const injectedSourcePages = new Set<string>();

  let activeStepIdx = 0;
  let activePageNum = validIndices[0] + 1;

  const { createWorker } = await import('tesseract.js');
  const localOpts = getLocalTesseractWorkerOptions();
  const worker = await createWorker(lang, 1, {
    ...localOpts,
    logger: (m) => {
      if (onProgress && typeof m.progress === 'number') {
        const pagePct = Math.round(m.progress * 100);
        const overallPct = Math.min(
          99,
          Math.round(((activeStepIdx + m.progress) / validIndices.length) * 100)
        );
        onProgress({
          currentPageNumber: activePageNum,
          currentStepIndex: activeStepIdx + 1,
          totalSteps: validIndices.length,
          pagePercent: pagePct,
          overallPercent: overallPct,
          statusText:
            m.status === 'recognizing text'
              ? `Reconnaissance OCR — Page ${activePageNum} (${pagePct}%)`
              : `Préparation du moteur OCR (${m.status || 'chargement'})…`,
        });
      }
    },
  });

  let totalWords = 0;
  let confidenceSum = 0;
  let confidenceCount = 0;
  let processedPagesCount = 0;
  const mdSections: string[] = [];

  try {
    const canvas = document.createElement('canvas');

    for (let s = 0; s < validIndices.length; s++) {
      if (signal?.aborted) break;

      const pageIdx = validIndices[s];
      activeStepIdx = s;
      activePageNum = pageIdx + 1;
      const pageDesc = pages[pageIdx];
      const srcDoc = sourceDocs.find((d) => d.id === pageDesc.sourceDocId);
      const mutableEntry = pdfLibDocs.get(pageDesc.sourceDocId);
      if (!srcDoc || !mutableEntry) continue;

      onProgress?.({
        currentPageNumber: activePageNum,
        currentStepIndex: s + 1,
        totalSteps: validIndices.length,
        pagePercent: 0,
        overallPercent: Math.round((s / validIndices.length) * 100),
        statusText: `Rendu haute définition — Page ${activePageNum}…`,
      });

      // Render without cropBox so coordinates map 1:1 to full visual page
      const uncroppedDesc: PageDescriptor = { ...pageDesc, cropBox: undefined, pageDecor: undefined };
      await renderPageToCanvas(srcDoc, uncroppedDesc, canvas, 2.15, false);
      if (enhanceContrast) {
        enhanceCanvasForOcrRecognition(canvas);
      }

      const canvasW = Math.max(1, canvas.width);
      const canvasH = Math.max(1, canvas.height);

      // IMPORTANT: pass { text: true, blocks: true } for Tesseract.js v7 word bounding boxes!
      const result = await worker.recognize(canvas, {}, { text: true, blocks: true });
      if (signal?.aborted) break;

      const pageText = (result.data.text || '').trim();
      if (pageText) {
        mdSections.push(`## Page ${activePageNum}\n\n${pageText}`);
      }
      if (typeof result.data.confidence === 'number' && result.data.confidence > 0) {
        confidenceSum += result.data.confidence;
        confidenceCount++;
      }

      const sourcePageKey = `${pageDesc.sourceDocId}:${pageDesc.sourcePageIndex}`;
      if (!injectedSourcePages.has(sourcePageKey)) {
        injectedSourcePages.add(sourcePageKey);

        const pdfPage = mutableEntry.pdfDoc.getPage(pageDesc.sourcePageIndex);
        const { width: rawW, height: rawH } = pdfPage.getSize();
        const intrinsicRot = pdfPage.getRotation().angle || 0;
        const totalRot = (((intrinsicRot + (pageDesc.rotation || 0)) % 360) + 360) % 360;
        const visualW = totalRot === 90 || totalRot === 270 ? rawH : rawW;
        const visualH = totalRot === 90 || totalRot === 270 ? rawW : rawH;

        const wordsToDraw: Array<{
          text: string;
          nx0: number;
          ny0: number;
          nx1: number;
          ny1: number;
        }> = [];

        const blocks = result.data.blocks || [];
        for (const block of blocks) {
          for (const para of block.paragraphs || []) {
            for (const line of para.lines || []) {
              for (const w of line.words || []) {
                const clean = sanitizeOcrWordToWinAnsi(w.text || '');
                if (!clean || !w.bbox) continue;
                wordsToDraw.push({
                  text: clean,
                  nx0: Math.max(0, Math.min(0.995, w.bbox.x0 / canvasW)),
                  ny0: Math.max(0, Math.min(0.995, w.bbox.y0 / canvasH)),
                  nx1: Math.max(0.005, Math.min(1, w.bbox.x1 / canvasW)),
                  ny1: Math.max(0.005, Math.min(1, w.bbox.y1 / canvasH)),
                });
              }
            }
          }
        }

        if (wordsToDraw.length > 0) {
          pdfPage.pushOperators(
            pushGraphicsState(),
            PDFOperator.of(PDFOperatorNames.SetTextRenderingMode, [PDFNumber.of(3)])
          );

          for (const wd of wordsToDraw) {
            const boxVisualW = Math.max(2, (wd.nx1 - wd.nx0) * visualW);
            const boxVisualH = Math.max(4, (wd.ny1 - wd.ny0) * visualH);
            const vxLeft = wd.nx0 * visualW;
            // Baseline sits ~82% down the word bounding box from top
            const vyBaselineFromTop = wd.ny0 * visualH + boxVisualH * 0.82;
            const fontSize = Math.max(4.5, Math.min(72, boxVisualH * 0.86));

            const natW = mutableEntry.font.widthOfTextAtSize(wd.text, fontSize);
            if (natW > 0.4) {
              const hScale = Math.max(35, Math.min(250, (boxVisualW / natW) * 100));
              pdfPage.pushOperators(
                PDFOperator.of(PDFOperatorNames.SetTextHorizontalScaling, [
                  PDFNumber.of(Number(hScale.toFixed(1))),
                ])
              );
            }

            // Map visual coordinates back to raw unrotated PDF page space
            if (totalRot === 90) {
              pdfPage.drawText(wd.text, {
                x: vyBaselineFromTop,
                y: vxLeft,
                size: fontSize,
                font: mutableEntry.font,
                rotate: degrees(90),
              });
            } else if (totalRot === 180) {
              pdfPage.drawText(wd.text, {
                x: rawW - vxLeft,
                y: vyBaselineFromTop,
                size: fontSize,
                font: mutableEntry.font,
                rotate: degrees(180),
              });
            } else if (totalRot === 270) {
              pdfPage.drawText(wd.text, {
                x: rawW - vyBaselineFromTop,
                y: rawH - vxLeft,
                size: fontSize,
                font: mutableEntry.font,
                rotate: degrees(-90),
              });
            } else {
              pdfPage.drawText(wd.text, {
                x: vxLeft,
                y: rawH - vyBaselineFromTop,
                size: fontSize,
                font: mutableEntry.font,
              });
            }

            totalWords++;
          }

          pdfPage.pushOperators(popGraphicsState());
        }
      }

      processedPagesCount++;
    }
  } finally {
    await worker.terminate();
  }

  // Save updated PDF bytes into updatedSourceDocs and clear PDF.js cache so Ctrl+F & mouse selection see the new text immediately
  const updatedSourceDocs: LoadedSourceDoc[] = [];
  for (const src of sourceDocs) {
    const mutableEntry = pdfLibDocs.get(src.id);
    if (mutableEntry && processedPagesCount > 0) {
      const savedBytes = await mutableEntry.pdfDoc.save({ useObjectStreams: true });
      updatedSourceDocs.push({
        ...src,
        bytes: savedBytes,
      });
    } else {
      updatedSourceDocs.push(src);
    }
  }

  clearPdfjsCache();

  return {
    updatedSourceDocs,
    processedPagesCount,
    recognizedWordsCount: totalWords,
    averageConfidence:
      confidenceCount > 0 ? Math.round(confidenceSum / confidenceCount) : 0,
    extractedMarkdown: mdSections.join('\n\n'),
  };
}
