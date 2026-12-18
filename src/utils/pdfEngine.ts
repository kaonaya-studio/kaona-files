import { PDFDocument, PDFName, PDFString, PDFHexString, PDFArray, PDFFont, PDFRef, rgb, degrees, StandardFonts } from 'pdf-lib';
import {
  assembleRedactedPdf,
  assertNoDetachedPages,
  copyPageDetached,
  pageIndexKeyFor,
  resolvePagePlaceholders,
} from './pdfPageIsolation';
import fontkit from '@pdf-lib/fontkit';
import JSZip from 'jszip';
import * as pdfjsLib from 'pdfjs-dist';
import pdfWorkerUrl from 'pdfjs-dist/build/pdf.worker.min.mjs?url';
import type {
  ColorFilterMode,
  DocumentMetadata,
  ExportSettings,
  LoadedSourceDoc,
  MagicEnhancementConfig,
  PageAnnotation,
  PageDecorConfig,
  PageDescriptor,
  WatermarkConfig,
} from '../types/pdf';
import { computePhysicalMeasurementLabel } from './pdfInteractivePageLayer';
import {
  applyMagicEnhancementAndDeskewToCanvas,
  encryptPdfBytesWithPassword,
  sanitizeAndRepairPdfBytes,
} from './pdfProTools';

pdfjsLib.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;

export function getLocalCMapUrl(): string {
  if (typeof window !== 'undefined' && window.location) {
    try {
      return new URL('cmaps/', window.location.href).href;
    } catch {
      return './cmaps/';
    }
  }
  return './cmaps/';
}

// Cache PDF.js document proxies by sourceDocId for instant page & thumbnail rendering
const pdfjsDocCache = new Map<string, pdfjsLib.PDFDocumentProxy>();

export async function getPdfjsProxy(sourceDoc: LoadedSourceDoc): Promise<pdfjsLib.PDFDocumentProxy> {
  const cached = pdfjsDocCache.get(sourceDoc.id);
  if (cached) return cached;

  const copy = new Uint8Array(sourceDoc.bytes.length);
  copy.set(sourceDoc.bytes);

  const loadingTask = pdfjsLib.getDocument({
    data: copy,
    cMapUrl: getLocalCMapUrl(),
    cMapPacked: true,
    isEvalSupported: false,
    enableXfa: false,
  });
  const doc = await loadingTask.promise;
  pdfjsDocCache.set(sourceDoc.id, doc);
  return doc;
}

export function clearPdfjsCache(sourceDocId?: string) {
  if (sourceDocId) {
    const doc = pdfjsDocCache.get(sourceDocId);
    if (doc) doc.destroy();
    pdfjsDocCache.delete(sourceDocId);
  } else {
    for (const doc of pdfjsDocCache.values()) {
      doc.destroy();
    }
    pdfjsDocCache.clear();
  }
}

export async function inspectPdfBytes(
  bytes: Uint8Array,
  fileName: string
): Promise<{
  sourceDoc: LoadedSourceDoc;
  pages: PageDescriptor[];
  metadata: DocumentMetadata;
}> {
  const sourceDocId = `src_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const pdfDoc = await PDFDocument.load(bytes, { ignoreEncryption: true });
  const pageCount = pdfDoc.getPageCount();

  const sourceDoc: LoadedSourceDoc = {
    id: sourceDocId,
    name: fileName,
    bytes,
    pageCount,
  };

  const pages: PageDescriptor[] = [];
  for (let i = 0; i < pageCount; i++) {
    const p = pdfDoc.getPage(i);
    const { width, height } = p.getSize();
    pages.push({
      id: `page_${sourceDocId}_${i}_${Math.random().toString(36).slice(2, 7)}`,
      sourceDocId,
      sourcePageIndex: i,
      rotation: 0,
      width,
      height,
      sourceName: fileName,
      originalPageNumber: i + 1,
    });
  }

  const metadata: DocumentMetadata = {
    title: pdfDoc.getTitle() || fileName.replace(/\.pdf$/i, ''),
    author: pdfDoc.getAuthor() || '',
    subject: pdfDoc.getSubject() || '',
    keywords: pdfDoc.getKeywords() || '',
    creator: pdfDoc.getCreator() || 'Kaona Files',
    producer: pdfDoc.getProducer() || 'Kaona Files Engine',
  };

  return { sourceDoc, pages, metadata };
}

const activeCanvasRenders = new WeakMap<
  HTMLCanvasElement,
  { task: pdfjsLib.RenderTask; token: symbol }
>();
// Latest render requested for each canvas. Set synchronously, before any await, so that an older
// call that is still loading its page can tell it has been superseded and must not touch the
// canvas: resizing a canvas while pdf.js draws on it resets the context transform, and the rest
// of that page is then drawn without pdf.js's vertical flip (page shown upside down).
const latestCanvasRenderToken = new WeakMap<HTMLCanvasElement, symbol>();

async function cancelActiveCanvasRender(canvas: HTMLCanvasElement): Promise<void> {
  const prev = activeCanvasRenders.get(canvas);
  if (!prev) return;
  try {
    prev.task.cancel();
  } catch {
    // ignore
  }
  await prev.task.promise.catch(() => {});
}

export async function renderPageToCanvas(
  sourceDoc: LoadedSourceDoc,
  pageDesc: PageDescriptor,
  canvas: HTMLCanvasElement,
  scale: number,
  useDevicePixelRatio = true,
  magic?: MagicEnhancementConfig,
  ignoreCropBox = false
): Promise<{ width: number; height: number }> {
  const token = Symbol('render');
  latestCanvasRenderToken.set(canvas, token);
  await cancelActiveCanvasRender(canvas);

  const proxy = await getPdfjsProxy(sourceDoc);
  const pdfPage = await proxy.getPage(pageDesc.sourcePageIndex + 1);

  const baseRotation = pdfPage.rotate || 0;
  const totalRotation = (baseRotation + pageDesc.rotation) % 360;

  const dpr = useDevicePixelRatio ? Math.min(window.devicePixelRatio || 1, 2.5) : 1;
  const cssViewport = pdfPage.getViewport({ scale, rotation: totalRotation });
  const renderViewport = pdfPage.getViewport({ scale: scale * dpr, rotation: totalRotation });

  // A newer render for this canvas started while this one was loading the page: leave the canvas
  // to it. Otherwise make sure no other render is still drawing before resizing the canvas.
  const superseded = () => latestCanvasRenderToken.get(canvas) !== token;
  if (superseded()) {
    return { width: Math.floor(cssViewport.width), height: Math.floor(cssViewport.height) };
  }
  await cancelActiveCanvasRender(canvas);
  if (superseded()) {
    return { width: Math.floor(cssViewport.width), height: Math.floor(cssViewport.height) };
  }

  // Render onto an offscreen staging canvas when overlapping renders could occur, then commit atomically
  canvas.width = Math.floor(renderViewport.width);
  canvas.height = Math.floor(renderViewport.height);
  canvas.style.width = `${Math.floor(cssViewport.width)}px`;
  canvas.style.height = `${Math.floor(cssViewport.height)}px`;

  const ctx = canvas.getContext('2d')!;
  // Le texte d'une page PDF se place glyphe par glyphe : le canevas ne doit pas hériter du `rtl` de <html>.
  canvas.dir = 'ltr';
  ctx.direction = 'ltr';
  ctx.save();
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, canvas.width, canvas.height);
  ctx.restore();

  const renderTask = pdfPage.render({
    canvasContext: ctx,
    viewport: renderViewport,
  });
  activeCanvasRenders.set(canvas, { task: renderTask, token });

  try {
    await renderTask.promise;
  } catch (err) {
    const errName = (err as { name?: string })?.name;
    if (errName === 'RenderingCancelledException') {
      return {
        width: Math.floor(cssViewport.width),
        height: Math.floor(cssViewport.height),
      };
    }
    throw err;
  } finally {
    if (activeCanvasRenders.get(canvas)?.token === token) {
      activeCanvasRenders.delete(canvas);
    }
  }

  if ((magic && magic.enabled) || (pageDesc.deskewAngle && Math.abs(pageDesc.deskewAngle) > 0.05)) {
    applyMagicEnhancementAndDeskewToCanvas(canvas, magic, pageDesc.deskewAngle || 0);
  }

  if (pageDesc.cropBox && !ignoreCropBox) {
    const cb = pageDesc.cropBox;
    const sx = Math.floor(cb.x * canvas.width);
    const sy = Math.floor(cb.y * canvas.height);
    const sw = Math.max(20, Math.floor(cb.width * canvas.width));
    const sh = Math.max(20, Math.floor(cb.height * canvas.height));

    const temp = document.createElement('canvas');
    temp.width = sw;
    temp.height = sh;
    temp.getContext('2d')!.drawImage(canvas, sx, sy, sw, sh, 0, 0, sw, sh);

    canvas.width = sw;
    canvas.height = sh;
    const cssW = Math.max(40, Math.floor(cssViewport.width * cb.width));
    const cssH = Math.max(40, Math.floor(cssViewport.height * cb.height));
    canvas.style.width = `${cssW}px`;
    canvas.style.height = `${cssH}px`;
    ctx.drawImage(temp, 0, 0);

    if (pageDesc.pageDecor) {
      applyPageDecorToCanvas(canvas, pageDesc.pageDecor, scale * dpr);
    }

    return { width: cssW, height: cssH };
  }

  if (pageDesc.pageDecor) {
    applyPageDecorToCanvas(canvas, pageDesc.pageDecor, scale * dpr);
  }

  return {
    width: Math.floor(cssViewport.width),
    height: Math.floor(cssViewport.height),
  };
}

function drawRoundedRectPath(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  const rad = Math.max(0, Math.min(r, w / 2, h / 2));
  ctx.beginPath();
  if (rad <= 0.4) {
    ctx.rect(x, y, w, h);
    return;
  }
  ctx.moveTo(x + rad, y);
  ctx.lineTo(x + w - rad, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + rad);
  ctx.lineTo(x + w, y + h - rad);
  ctx.quadraticCurveTo(x + w, y + h, x + w - rad, y + h);
  ctx.lineTo(x + rad, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - rad);
  ctx.lineTo(x, y + rad);
  ctx.quadraticCurveTo(x, y, x + rad, y);
  ctx.closePath();
}

export function drawProceduralTextureOverlay(
  ctx: CanvasRenderingContext2D,
  w: number,
  h: number,
  texture: PageDecorConfig['textureOverlay'] | PageAnnotation['textureType'],
  opacity = 0.12,
  pixelScale = 1.5
) {
  if (!texture || texture === 'none' || opacity <= 0.005) return;
  ctx.save();
  ctx.globalAlpha = Math.max(0.02, Math.min(0.55, opacity));

  if (texture === 'dots' || texture === 'dot-matrix') {
    const step = Math.max(10, Math.round(16 * pixelScale));
    const dotR = Math.max(0.8, 1.15 * pixelScale);
    ctx.fillStyle = 'rgba(100, 116, 139, 0.7)';
    for (let y = Math.round(step / 2); y < h; y += step) {
      for (let x = Math.round(step / 2); x < w; x += step) {
        ctx.beginPath();
        ctx.arc(x, y, dotR, 0, Math.PI * 2);
        ctx.fill();
      }
    }
  } else if (
    texture === 'architect-grid' ||
    texture === 'blueprint-grid' ||
    texture === 'grid'
  ) {
    const step = Math.max(14, Math.round(24 * pixelScale));
    ctx.strokeStyle = 'rgba(100, 116, 139, 0.45)';
    ctx.lineWidth = Math.max(0.6, 0.75 * pixelScale);
    ctx.beginPath();
    for (let x = step; x < w; x += step) {
      ctx.moveTo(x, 0);
      ctx.lineTo(x, h);
    }
    for (let y = step; y < h; y += step) {
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
    }
    ctx.stroke();
  } else if (texture === 'linen' || texture === 'paper-linen') {
    const step = Math.max(4, Math.round(5 * pixelScale));
    ctx.strokeStyle = 'rgba(120, 113, 108, 0.35)';
    ctx.lineWidth = Math.max(0.5, 0.6 * pixelScale);
    ctx.beginPath();
    for (let y = 0; y < h; y += step) {
      ctx.moveTo(0, y);
      ctx.lineTo(w, y);
    }
    for (let x = 0; x < w; x += step * 2) {
      ctx.moveTo(x, 0);
      ctx.lineTo(x, h);
    }
    ctx.stroke();
  } else if (texture === 'vignette' || texture === 'soft-vignette') {
    const grad = ctx.createRadialGradient(
      w / 2,
      h / 2,
      Math.min(w, h) * 0.28,
      w / 2,
      h / 2,
      Math.hypot(w, h) * 0.56
    );
    grad.addColorStop(0, 'rgba(0,0,0,0)');
    grad.addColorStop(1, 'rgba(9,11,17,0.85)');
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);
  } else if (
    texture === 'fine-grain' ||
    texture === 'film-grain' ||
    texture === 'grain'
  ) {
    const tile = document.createElement('canvas');
    tile.width = 96;
    tile.height = 96;
    const tctx = tile.getContext('2d')!;
    const img = tctx.createImageData(96, 96);
    let seed = 1337;
    for (let i = 0; i < img.data.length; i += 4) {
      seed = (seed * 16807) % 2147483647;
      const v = (seed & 1) === 0 ? 28 : 228;
      img.data[i] = v;
      img.data[i + 1] = v;
      img.data[i + 2] = v;
      img.data[i + 3] = 95;
    }
    tctx.putImageData(img, 0, 0);
    const pat = ctx.createPattern(tile, 'repeat');
    if (pat) {
      ctx.fillStyle = pat;
      ctx.fillRect(0, 0, w, h);
    }
  }
  ctx.restore();
}

export function applyPageDecorToCanvas(
  canvas: HTMLCanvasElement,
  decor: PageDecorConfig | undefined,
  pixelScale = 1.5
) {
  if (!decor) return;
  const hasScale = decor.contentScale < 0.998;
  const hasBackdrop = decor.backdropStyle && decor.backdropStyle !== 'none';
  const hasTexture = decor.textureOverlay && decor.textureOverlay !== 'none';
  if (!hasScale && !hasBackdrop && !hasTexture) return;

  const w = canvas.width;
  const h = canvas.height;
  if (w < 8 || h < 8) return;

  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  if (hasScale || hasBackdrop) {
    const snap = document.createElement('canvas');
    snap.width = w;
    snap.height = h;
    snap.getContext('2d')!.drawImage(canvas, 0, 0);

    // 1. Fill outer frame backdrop
    const grad = ctx.createLinearGradient(0, 0, w, h);
    switch (decor.backdropStyle) {
      case 'obsidian':
        grad.addColorStop(0, '#090a0f');
        grad.addColorStop(0.5, '#131620');
        grad.addColorStop(1, '#0b0d13');
        break;
      case 'warm-cream':
      case 'ivory-warm':
        grad.addColorStop(0, '#f6f1e7');
        grad.addColorStop(1, '#e9dfd0');
        break;
      case 'slate-gradient':
      case 'ocean-slate':
        grad.addColorStop(0, '#0b192c');
        grad.addColorStop(1, '#16324f');
        break;
      case 'sage-studio':
        grad.addColorStop(0, '#e7efe9');
        grad.addColorStop(1, '#cfe0d5');
        break;
      case 'violet-aura':
        grad.addColorStop(0, '#1a1033');
        grad.addColorStop(0.55, '#2b1854');
        grad.addColorStop(1, '#120c24');
        break;
      case 'emerald-mist':
        grad.addColorStop(0, '#09221c');
        grad.addColorStop(0.55, '#11382f');
        grad.addColorStop(1, '#071714');
        break;
      case 'ocean-deep':
        grad.addColorStop(0, '#0a192f');
        grad.addColorStop(0.55, '#112d4e');
        grad.addColorStop(1, '#081221');
        break;
      default:
        grad.addColorStop(0, '#14171f');
        grad.addColorStop(1, '#0d0f14');
        break;
    }
    ctx.save();
    ctx.fillStyle = grad;
    ctx.fillRect(0, 0, w, h);

    // 2. Draw scaled & rounded inner slide/page card
    const sc = Math.max(0.7, Math.min(1, decor.contentScale || 1));
    const dw = w * sc;
    const dh = h * sc;
    const dx = (w - dw) / 2;
    const dy = (h - dh) / 2;
    const rad = Math.max(0, (decor.cornerRadius || 0) * pixelScale);

    if (decor.shadow && sc < 0.998) {
      ctx.save();
      ctx.shadowColor = 'rgba(0, 0, 0, 0.44)';
      ctx.shadowBlur = Math.max(12, 26 * pixelScale);
      ctx.shadowOffsetY = Math.max(4, 9 * pixelScale);
      drawRoundedRectPath(ctx, dx, dy, dw, dh, rad);
      ctx.fillStyle = '#ffffff';
      ctx.fill();
      ctx.restore();
    }

    ctx.save();
    drawRoundedRectPath(ctx, dx, dy, dw, dh, rad);
    ctx.clip();
    ctx.drawImage(snap, 0, 0, w, h, dx, dy, dw, dh);
    ctx.restore();

    if (rad > 0 && sc < 0.998) {
      ctx.save();
      drawRoundedRectPath(ctx, dx, dy, dw, dh, rad);
      ctx.strokeStyle = 'rgba(255, 255, 255, 0.14)';
      ctx.lineWidth = Math.max(1, 1.1 * pixelScale);
      ctx.stroke();
      ctx.restore();
    }
    ctx.restore();
  }

  if (hasTexture) {
    drawProceduralTextureOverlay(
      ctx,
      w,
      h,
      decor.textureOverlay,
      decor.textureOpacity ?? 0.12,
      pixelScale
    );
  }
}

export async function convertImageFileToPdfBytes(file: File): Promise<Uint8Array> {
  return convertImagesToCustomPdfBytes([file], {
    pageSize: 'auto',
    marginPts: 0,
  });
}

export interface ImageToPdfOptions {
  pageSize: 'auto' | 'a4-portrait' | 'a4-landscape';
  marginPts: number; // 0 = Pleine page, 24 = Fines, 48 = Normales
  colorFilter?: ColorFilterMode;
}

export async function convertImagesToCustomPdfBytes(
  files: File[],
  options: ImageToPdfOptions = { pageSize: 'auto', marginPts: 0 }
): Promise<Uint8Array> {
  const pdfDoc = await PDFDocument.create();

  for (const file of files) {
    const dataUrl = await new Promise<string>((resolve, reject) => {
      const reader = new FileReader();
      reader.onload = () => resolve(reader.result as string);
      reader.onerror = reject;
      reader.readAsDataURL(file);
    });

    const { pngBytes, width, height } = await new Promise<{
      pngBytes: Uint8Array;
      width: number;
      height: number;
    }>((resolve, reject) => {
      const img = new Image();
      img.onload = async () => {
        const canvas = document.createElement('canvas');
        canvas.width = img.width;
        canvas.height = img.height;
        const ctx = canvas.getContext('2d')!;
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, canvas.width, canvas.height);
        ctx.drawImage(img, 0, 0);
        if (options.colorFilter && options.colorFilter !== 'normal') {
          applyColorFilterToCanvas(canvas, options.colorFilter);
        }
        const pngDataUrl = canvas.toDataURL('image/png');
        const base64 = pngDataUrl.split(',')[1];
        const binary = atob(base64);
        const bytes = new Uint8Array(binary.length);
        for (let i = 0; i < binary.length; i++) {
          bytes[i] = binary.charCodeAt(i);
        }
        resolve({ pngBytes: bytes, width: img.width, height: img.height });
      };
      img.onerror = reject;
      img.src = dataUrl;
    });

    const embeddedImg = await pdfDoc.embedPng(pngBytes);

    let pageW = 595.28;
    let pageH = 841.89;
    if (options.pageSize === 'a4-landscape') {
      pageW = 841.89;
      pageH = 595.28;
    } else if (options.pageSize === 'auto') {
      const maxPageDim = 841.89;
      const scale = Math.min(1, maxPageDim / Math.max(width, height));
      pageW = Math.max(200, Math.round(width * scale)) + options.marginPts * 2;
      pageH = Math.max(200, Math.round(height * scale)) + options.marginPts * 2;
    }

    const page = pdfDoc.addPage([pageW, pageH]);
    const availW = Math.max(50, pageW - options.marginPts * 2);
    const availH = Math.max(50, pageH - options.marginPts * 2);
    const fitScale = Math.min(availW / width, availH / height);
    const drawW = width * fitScale;
    const drawH = height * fitScale;
    const drawX = (pageW - drawW) / 2;
    const drawY = (pageH - drawH) / 2;

    page.drawImage(embeddedImg, {
      x: drawX,
      y: drawY,
      width: drawW,
      height: drawH,
    });
  }

  return pdfDoc.save();
}

export function applyColorFilterToCanvas(
  canvas: HTMLCanvasElement,
  filter?: ColorFilterMode
) {
  if (!filter || filter === 'normal') return;
  const ctx = canvas.getContext('2d');
  if (!ctx) return;
  const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const d = imgData.data;

  for (let i = 0; i < d.length; i += 4) {
    const lum = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
    if (filter === 'grayscale') {
      const g = Math.round(lum);
      d[i] = g;
      d[i + 1] = g;
      d[i + 2] = g;
    } else if (filter === 'scanner-bw') {
      // High-contrast clean scanner curve: brightens paper background & sharpens ink
      let v = ((lum - 165) * 2.4) + 165;
      if (v > 235) v = 255;
      if (v < 45) v = 12;
      const clamped = Math.max(0, Math.min(255, Math.round(v)));
      d[i] = clamped;
      d[i + 1] = clamped;
      d[i + 2] = clamped;
    } else if (filter === 'eco-ink') {
      // Eco-Print Toner Saver (~45% less ink): whitens tinted backgrounds & softens heavy black ink
      if (lum > 205) {
        d[i] = 255;
        d[i + 1] = 255;
        d[i + 2] = 255;
      } else {
        const lift = 58 + (lum / 205) * 185;
        const g = Math.min(255, Math.round(lift));
        d[i] = g;
        d[i + 1] = g;
        d[i + 2] = g;
      }
    } else if (filter === 'bw-1bit') {
      // Pure 1-bit Binary Black & White
      const bin = lum > 170 ? 255 : 0;
      d[i] = bin;
      d[i + 1] = bin;
      d[i + 2] = bin;
    }
  }
  ctx.putImageData(imgData, 0, 0);
}

/**
 * Generates a 2-up A4 Landscape PDF (2 pages side by side per sheet)
 */
export async function createTwoUpPdfBytes(sourcePdfBytes: Uint8Array): Promise<Uint8Array> {
  const srcDoc = await PDFDocument.load(sourcePdfBytes, { ignoreEncryption: true });
  const outDoc = await PDFDocument.create();
  const pageCount = srcDoc.getPageCount();
  const sheetW = 841.89;
  const sheetH = 595.28;
  const margin = 18;
  const cellW = (sheetW - margin * 3) / 2;
  const cellH = sheetH - margin * 2;

  for (let i = 0; i < pageCount; i += 2) {
    const sheet = outDoc.addPage([sheetW, sheetH]);
    for (let slot = 0; slot < 2; slot++) {
      const pIdx = i + slot;
      if (pIdx >= pageCount) break;
      const [embeddedPage] = await outDoc.embedPdf(srcDoc, [pIdx]);
      const scale = Math.min(cellW / embeddedPage.width, cellH / embeddedPage.height);
      const drawW = embeddedPage.width * scale;
      const drawH = embeddedPage.height * scale;
      const cellX = margin + slot * (cellW + margin);
      const drawX = cellX + (cellW - drawW) / 2;
      const drawY = margin + (cellH - drawH) / 2;
      sheet.drawPage(embeddedPage, {
        x: drawX,
        y: drawY,
        width: drawW,
        height: drawH,
      });
    }
  }
  return outDoc.save();
}

export async function createBlankPagePdfBytes(
  orientation: 'portrait' | 'landscape' = 'portrait'
): Promise<Uint8Array> {
  const pdfDoc = await PDFDocument.create();
  const size: [number, number] =
    orientation === 'portrait' ? [595.28, 841.89] : [841.89, 595.28];
  pdfDoc.addPage(size);
  return pdfDoc.save();
}

/** Only a plain opaque hex color is accepted for a redaction box; anything else is near-black. */
function opaqueRedactionColor(color: string | undefined): string {
  return color && /^#(?:[0-9a-f]{3}|[0-9a-f]{6})$/i.test(color.trim()) ? color.trim() : '#09090b';
}

async function rasterizeAnnotationToPng(
  ann: PageAnnotation,
  pagePtsWidth: number,
  pagePtsHeight: number,
  supersample = 2.5,
  underlyingPageCanvas?: HTMLCanvasElement | null
): Promise<Uint8Array | null> {
  const scale = supersample;
  const shadowPad = ann.shadowIntensity && ann.shadowIntensity > 0 ? Math.round(14 * scale) : 0;
  const innerW = Math.max(20, Math.round(ann.width * pagePtsWidth * scale));
  const innerH = Math.max(20, Math.round(ann.height * pagePtsHeight * scale));
  const pixelW = innerW + shadowPad * 2;
  const pixelH = innerH + shadowPad * 2;

  const canvas = document.createElement('canvas');
  canvas.width = pixelW;
  canvas.height = pixelH;
  const ctx = canvas.getContext('2d')!;

  ctx.save();
  ctx.translate(shadowPad, shadowPad);
  // A redaction is always fully opaque: a translucent box would leave the text readable in the
  // burnt-in image.
  ctx.globalAlpha = ann.type === 'redact' ? 1 : ann.opacity ?? 1;

  const radiusPx = Math.max(0, (ann.borderRadius || 0) * scale);

  const applyCardShadowIfNeeded = () => {
    if (ann.shadowIntensity && ann.shadowIntensity > 0.02) {
      ctx.save();
      ctx.shadowColor = `rgba(0, 0, 0, ${Math.min(0.65, ann.shadowIntensity * 0.55)})`;
      ctx.shadowBlur = Math.max(4, 18 * ann.shadowIntensity * scale);
      ctx.shadowOffsetY = Math.max(2, 6 * ann.shadowIntensity * scale);
      drawRoundedRectPath(ctx, 0, 0, innerW, innerH, radiusPx);
      ctx.fillStyle = ann.backgroundColor && ann.backgroundColor !== 'transparent'
        ? ann.backgroundColor
        : 'rgba(15, 23, 42, 0.22)';
      ctx.fill();
      ctx.restore();
    }
  };

  if (ann.type === 'blur-card') {
    applyCardShadowIfNeeded();
    ctx.save();
    drawRoundedRectPath(ctx, 0, 0, innerW, innerH, radiusPx || 10 * scale);
    ctx.clip();

    const blurPx = Math.max(2, (ann.blurRadius ?? 12) * scale);
    if (underlyingPageCanvas && underlyingPageCanvas.width > 8) {
      const sx = Math.max(0, ann.x * underlyingPageCanvas.width);
      const sy = Math.max(0, ann.y * underlyingPageCanvas.height);
      const sw = Math.max(4, ann.width * underlyingPageCanvas.width);
      const sh = Math.max(4, ann.height * underlyingPageCanvas.height);
      ctx.save();
      ctx.filter = `blur(${blurPx}px)`;
      const bleed = Math.ceil(blurPx * 1.6);
      ctx.drawImage(
        underlyingPageCanvas,
        Math.max(0, sx - bleed),
        Math.max(0, sy - bleed),
        Math.min(underlyingPageCanvas.width, sw + bleed * 2),
        Math.min(underlyingPageCanvas.height, sh + bleed * 2),
        -bleed,
        -bleed,
        innerW + bleed * 2,
        innerH + bleed * 2
      );
      ctx.restore();
    }

    ctx.fillStyle =
      ann.backgroundColor && ann.backgroundColor !== 'transparent'
        ? ann.backgroundColor
        : 'rgba(255, 255, 255, 0.36)';
    ctx.fillRect(0, 0, innerW, innerH);

    if (ann.textureType && ann.textureType !== 'none') {
      drawProceduralTextureOverlay(ctx, innerW, innerH, ann.textureType, 0.14, scale);
    }

    if (ann.text && ann.text.trim()) {
      const fSize = (ann.fontSize || 13) * scale;
      const pad = (ann.padding ?? 10) * scale;
      ctx.font = `${ann.fontStyle === 'italic' ? 'italic ' : ''}${
        ann.fontWeight === 'bold' ? '700 ' : '600 '
      }${fSize}px 'Inter', Helvetica, Arial, sans-serif`;
      ctx.fillStyle = ann.color || '#0f172a';
      ctx.textBaseline = 'top';
      const align = ann.textAlign || 'left';
      ctx.textAlign = align;
      const tx = align === 'center' ? innerW / 2 : align === 'right' ? innerW - pad : pad;
      const lh = fSize * (ann.lineHeight || 1.3);
      ann.text.split('\n').forEach((ln, idx) => {
        ctx.fillText(ln, tx, pad + idx * lh);
      });
    }
    ctx.restore();

    ctx.save();
    drawRoundedRectPath(ctx, 0.75 * scale, 0.75 * scale, innerW - 1.5 * scale, innerH - 1.5 * scale, radiusPx || 10 * scale);
    ctx.strokeStyle = ann.borderColor || 'rgba(255, 255, 255, 0.45)';
    ctx.lineWidth = Math.max(1, (ann.borderWidth || 1.2) * scale);
    ctx.stroke();
    ctx.restore();
  } else if (ann.type === 'form-field') {
    const accent = ann.signerColor || '#2563eb';
    ctx.save();
    drawRoundedRectPath(ctx, 1, 1, innerW - 2, innerH - 2, 4 * scale);
    ctx.fillStyle = 'rgba(239, 246, 255, 0.72)';
    ctx.fill();
    ctx.setLineDash([4 * scale, 3 * scale]);
    ctx.strokeStyle = accent;
    ctx.lineWidth = Math.max(1.2, 1.3 * scale);
    ctx.stroke();
    ctx.setLineDash([]);

    const labelStr =
      ann.signerRoleLabel ||
      ann.formFieldPlaceholder ||
      ann.formFieldName ||
      'Champ';
    const fSize = Math.min(innerH * 0.48, 10.5 * scale);
    ctx.font = `600 ${fSize}px 'Inter', Helvetica, Arial, sans-serif`;
    ctx.fillStyle = accent;
    ctx.textBaseline = 'middle';
    ctx.fillText(labelStr, 6 * scale, innerH / 2);
    ctx.restore();
  } else if (
    (ann.type === 'signature' ||
      ann.type === 'initials' ||
      ann.type === 'stamp' ||
      ann.type === 'image') &&
    ann.imageDataUrl
  ) {
    if (ann.type === 'image') {
      applyCardShadowIfNeeded();
    }
    await new Promise<void>((resolve) => {
      const img = new Image();
      img.onload = () => {
        ctx.save();
        if (radiusPx > 0) {
          drawRoundedRectPath(ctx, 0, 0, innerW, innerH, radiusPx);
          ctx.clip();
        }
        if (ann.blurRadius && ann.blurRadius > 0) {
          ctx.filter = `blur(${ann.blurRadius * scale}px)`;
        }
        const imgRatio = img.width / Math.max(1, img.height);
        const boxRatio = innerW / Math.max(1, innerH);
        let drawW = innerW;
        let drawH = innerH;
        let drawX = 0;
        let drawY = 0;
        if (imgRatio > boxRatio) {
          drawH = innerW / imgRatio;
          drawY = (innerH - drawH) / 2;
        } else {
          drawW = innerH * imgRatio;
          drawX = (innerW - drawW) / 2;
        }
        ctx.drawImage(img, drawX, drawY, drawW, drawH);
        ctx.restore();
        if (ann.borderColor && (ann.borderWidth || 0) > 0) {
          ctx.save();
          drawRoundedRectPath(ctx, 0, 0, innerW, innerH, radiusPx);
          ctx.strokeStyle = ann.borderColor;
          ctx.lineWidth = (ann.borderWidth || 1.5) * scale;
          ctx.stroke();
          ctx.restore();
        }
        resolve();
      };
      img.onerror = () => resolve();
      img.src = ann.imageDataUrl!;
    });
  } else if (ann.type === 'magic-eraser') {
    if (ann.imageDataUrl) {
      await new Promise<void>((resolve) => {
        const img = new Image();
        img.onload = () => {
          ctx.drawImage(img, 0, 0, innerW, innerH);
          resolve();
        };
        img.onerror = () => resolve();
        img.src = ann.imageDataUrl!;
      });
    } else {
      ctx.fillStyle = ann.backgroundColor || '#ffffff';
      ctx.fillRect(0, 0, innerW, innerH);
    }
    if (ann.text && ann.text.trim()) {
      const fSize = (ann.fontSize || 12) * scale;
      ctx.font = `500 ${fSize}px Inter, Helvetica, Arial, sans-serif`;
      ctx.fillStyle = ann.color || '#0f172a';
      ctx.textBaseline = 'middle';
      ctx.fillText(ann.text, 5 * scale, innerH / 2);
    }
  } else if (ann.type === 'translation') {
    ctx.fillStyle = ann.backgroundColor || '#ffffff';
    ctx.fillRect(0, 0, innerW, innerH);

    const fSize = (ann.fontSize || 10.5) * scale;
    ctx.font = `500 ${fSize}px Inter, Helvetica, Arial, sans-serif`;
    ctx.fillStyle = ann.color || '#0f172a';
    ctx.textBaseline = 'top';

    const maxLineW = Math.max(20, innerW - 8 * scale);
    const words = (ann.text || '').split(/\s+/);
    const wrappedLines: string[] = [];
    let currentLine = '';

    for (const w of words) {
      const testLine = currentLine ? `${currentLine} ${w}` : w;
      if (ctx.measureText(testLine).width > maxLineW && currentLine) {
        wrappedLines.push(currentLine);
        currentLine = w;
      } else {
        currentLine = testLine;
      }
    }
    if (currentLine) wrappedLines.push(currentLine);

    const lineHeight = fSize * 1.24;
    wrappedLines.forEach((ln, idx) => {
      const yPos = 3 * scale + idx * lineHeight;
      if (yPos + fSize * 0.8 <= innerH) {
        ctx.fillText(ln, 4 * scale, yPos);
      }
    });
  } else if (ann.type === 'whiteout' || ann.type === 'redact') {
    ctx.fillStyle =
      ann.type === 'redact'
        ? opaqueRedactionColor(ann.backgroundColor)
        : ann.backgroundColor || '#ffffff';
    ctx.fillRect(0, 0, innerW, innerH);
    if (ann.text && ann.text.trim()) {
      const fSize = (ann.fontSize || 13) * scale;
      ctx.font = `600 ${fSize}px Inter, Helvetica, Arial, sans-serif`;
      ctx.fillStyle =
        ann.color || (ann.type === 'redact' ? '#f8fafc' : '#0f172a');
      ctx.textBaseline = 'middle';
      ctx.fillText(ann.text, 6 * scale, innerH / 2);
    }
  } else if (ann.type === 'text' || ann.type === 'date') {
    applyCardShadowIfNeeded();
    if (ann.backgroundColor && ann.backgroundColor !== 'transparent') {
      ctx.save();
      drawRoundedRectPath(ctx, 0, 0, innerW, innerH, radiusPx);
      ctx.fillStyle = ann.backgroundColor;
      ctx.fill();
      if (ann.textureType && ann.textureType !== 'none') {
        ctx.clip();
        drawProceduralTextureOverlay(ctx, innerW, innerH, ann.textureType, 0.12, scale);
      }
      ctx.restore();
    }
    if (ann.borderColor && (ann.borderWidth || 0) > 0) {
      ctx.save();
      drawRoundedRectPath(ctx, 0.5 * scale, 0.5 * scale, innerW - scale, innerH - scale, radiusPx);
      ctx.strokeStyle = ann.borderColor;
      ctx.lineWidth = (ann.borderWidth || 1) * scale;
      ctx.stroke();
      ctx.restore();
    }
    const fSize = (ann.fontSize || 15) * scale;
    const fontFam =
      ann.fontFamily === 'Courier'
        ? "'JetBrains Mono', Courier, monospace"
        : ann.fontFamily === 'Times'
        ? "Georgia, 'Times New Roman', serif"
        : ann.fontFamily === 'Playfair'
        ? "'Playfair Display', Georgia, serif"
        : ann.fontFamily === 'Signature'
        ? "'Great Vibes', 'Dancing Script', cursive"
        : "'Inter', Helvetica, Arial, sans-serif";
    ctx.font = `${ann.fontStyle === 'italic' ? 'italic ' : ''}${
      ann.fontWeight === 'bold' ? '700 ' : '500 '
    }${fSize}px ${fontFam}`;
    if (ann.letterSpacing && 'letterSpacing' in ctx) {
      (ctx as unknown as { letterSpacing: string }).letterSpacing = `${ann.letterSpacing * scale}px`;
    }
    ctx.fillStyle = ann.color || '#0f172a';
    ctx.textBaseline = 'top';

    const align = ann.textAlign || 'left';
    ctx.textAlign = align;
    const customPad = ann.padding !== undefined ? ann.padding * scale : undefined;
    const padPx = customPad ?? (ann.isNativeTextEdit ? 1.5 * scale : 4 * scale);
    const textX =
      align === 'center'
        ? innerW / 2
        : align === 'right'
        ? innerW - padPx
        : padPx;

    const lines = (ann.text || '').split('\n');
    const lineHeight = fSize * (ann.lineHeight || 1.24);
    lines.forEach((line, idx) => {
      const yPos = (customPad ?? (ann.isNativeTextEdit ? 1.2 * scale : 4 * scale)) + idx * lineHeight;
      ctx.fillText(line, textX, yPos);
      if (ann.textUnderline && line.trim()) {
        const lineW = ctx.measureText(line).width;
        const underX =
          align === 'center'
            ? textX - lineW / 2
            : align === 'right'
            ? textX - lineW
            : textX;
        ctx.fillRect(underX, yPos + fSize * 1.05, lineW, Math.max(1.2, scale * 0.9));
      }
    });
  } else if (ann.type === 'checkmark' || ann.type === 'cross') {
    ctx.strokeStyle = ann.color || (ann.type === 'checkmark' ? '#15803d' : '#dc2626');
    ctx.lineWidth = Math.max(3, Math.min(innerW, innerH) * 0.13);
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    if (ann.type === 'checkmark') {
      ctx.beginPath();
      ctx.moveTo(innerW * 0.18, innerH * 0.54);
      ctx.lineTo(innerW * 0.42, innerH * 0.78);
      ctx.lineTo(innerW * 0.84, innerH * 0.22);
      ctx.stroke();
    } else {
      ctx.beginPath();
      ctx.moveTo(innerW * 0.22, innerH * 0.22);
      ctx.lineTo(innerW * 0.78, innerH * 0.78);
      ctx.moveTo(innerW * 0.78, innerH * 0.22);
      ctx.lineTo(innerW * 0.22, innerH * 0.78);
      ctx.stroke();
    }
  } else if (ann.type === 'highlight') {
    ctx.globalAlpha = ann.opacity ?? 0.38;
    ctx.fillStyle = ann.color || '#facc15';
    drawRoundedRectPath(ctx, 0, 0, innerW, innerH, radiusPx);
    ctx.fill();
  } else if (ann.type === 'strikethrough') {
    ctx.strokeStyle = ann.color || '#ef4444';
    ctx.lineWidth = Math.max(2 * scale, innerH * 0.13);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(scale, innerH * 0.52);
    ctx.lineTo(Math.max(scale + 2, innerW - scale), innerH * 0.52);
    ctx.stroke();
  } else if (ann.type === 'underline') {
    ctx.strokeStyle = ann.color || '#2563eb';
    const lw = Math.max(1.8 * scale, innerH * 0.12);
    ctx.lineWidth = lw;
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(scale, innerH - lw * 0.75);
    ctx.lineTo(Math.max(scale + 2, innerW - scale), innerH - lw * 0.75);
    ctx.stroke();
  } else if (ann.type === 'ellipse') {
    applyCardShadowIfNeeded();
    const bw = (ann.borderWidth || 2.5) * scale;
    const rx = Math.max(2, (innerW - bw) / 2);
    const ry = Math.max(2, (innerH - bw) / 2);
    ctx.beginPath();
    ctx.ellipse(innerW / 2, innerH / 2, rx, ry, 0, 0, Math.PI * 2);
    if (ann.backgroundColor && ann.backgroundColor !== 'transparent') {
      ctx.fillStyle = ann.backgroundColor;
      ctx.fill();
    }
    ctx.strokeStyle = ann.borderColor || ann.color || '#ef4444';
    ctx.lineWidth = bw;
    ctx.stroke();
  } else if (ann.type === 'arrow') {
    const strokeCol = ann.color || ann.borderColor || '#ef4444';
    const bw = Math.max(2, (ann.borderWidth || 2.8) * scale);
    const sp = ann.startPoint || { x: ann.x + 0.01, y: ann.y + ann.height * 0.85 };
    const ep = ann.endPoint || { x: ann.x + ann.width - 0.01, y: ann.y + ann.height * 0.15 };
    const sx = ((sp.x - ann.x) / Math.max(0.001, ann.width)) * innerW;
    const sy = ((sp.y - ann.y) / Math.max(0.001, ann.height)) * innerH;
    const ex = ((ep.x - ann.x) / Math.max(0.001, ann.width)) * innerW;
    const ey = ((ep.y - ann.y) / Math.max(0.001, ann.height)) * innerH;
    const angle = Math.atan2(ey - sy, ex - sx);
    const headLen = Math.max(10 * scale, bw * 4.2);

    ctx.strokeStyle = strokeCol;
    ctx.fillStyle = strokeCol;
    ctx.lineWidth = bw;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';

    ctx.beginPath();
    ctx.moveTo(sx, sy);
    ctx.lineTo(ex - Math.cos(angle) * (headLen * 0.55), ey - Math.sin(angle) * (headLen * 0.55));
    ctx.stroke();

    ctx.beginPath();
    ctx.moveTo(ex, ey);
    ctx.lineTo(
      ex - headLen * Math.cos(angle - Math.PI / 6.5),
      ey - headLen * Math.sin(angle - Math.PI / 6.5)
    );
    ctx.lineTo(
      ex - headLen * Math.cos(angle + Math.PI / 6.5),
      ey - headLen * Math.sin(angle + Math.PI / 6.5)
    );
    ctx.closePath();
    ctx.fill();
  } else if (ann.type === 'callout') {
    applyCardShadowIfNeeded();
    const borderCol = ann.borderColor || '#f59e0b';
    const fillCol = ann.backgroundColor && ann.backgroundColor !== 'transparent' ? ann.backgroundColor : '#fffbeb';
    const bw = Math.max(1.5, (ann.borderWidth || 1.8) * scale);
    const cardW = innerW - bw * 2;
    const cardH = Math.max(24 * scale, innerH * 0.76);
    const rad = Math.max(6 * scale, radiusPx);

    // Optional tail pointing toward bottom-left or endPoint
    const tailTipX = ann.endPoint
      ? Math.max(0, Math.min(innerW, ((ann.endPoint.x - ann.x) / Math.max(0.001, ann.width)) * innerW))
      : innerW * 0.16;
    const tailTipY = ann.endPoint
      ? Math.max(0, Math.min(innerH, ((ann.endPoint.y - ann.y) / Math.max(0.001, ann.height)) * innerH))
      : innerH - bw;

    ctx.strokeStyle = borderCol;
    ctx.lineWidth = bw;
    ctx.beginPath();
    ctx.moveTo(Math.min(cardW * 0.35, Math.max(12 * scale, tailTipX)), cardH);
    ctx.lineTo(tailTipX, tailTipY);
    ctx.stroke();

    ctx.beginPath();
    ctx.arc(tailTipX, tailTipY, 3.2 * scale, 0, Math.PI * 2);
    ctx.fillStyle = borderCol;
    ctx.fill();

    drawRoundedRectPath(ctx, bw, bw, cardW, cardH - bw, rad);
    ctx.fillStyle = fillCol;
    ctx.fill();
    ctx.strokeStyle = borderCol;
    ctx.lineWidth = bw;
    ctx.stroke();

    const fSize = (ann.fontSize || 12) * scale;
    ctx.font = `600 ${fSize}px 'Inter', Helvetica, Arial, sans-serif`;
    ctx.fillStyle = ann.color || '#78350f';
    ctx.textBaseline = 'top';
    const pad = 7 * scale;
    const maxLineW = Math.max(20, cardW - pad * 2);
    const words = (ann.text || 'Note').split(/\s+/);
    let cur = '';
    const lines: string[] = [];
    for (const w of words) {
      const test = cur ? `${cur} ${w}` : w;
      if (ctx.measureText(test).width > maxLineW && cur) {
        lines.push(cur);
        cur = w;
      } else {
        cur = test;
      }
    }
    if (cur) lines.push(cur);
    lines.forEach((ln, idx) => {
      const yPos = bw + pad * 0.8 + idx * (fSize * 1.25);
      if (yPos + fSize * 0.85 <= cardH) {
        ctx.fillText(ln, bw + pad, yPos);
      }
    });
  } else if (ann.type === 'measure') {
    const strokeCol = ann.color || '#0284c7';
    const bw = Math.max(1.6, 1.8 * scale);
    const sp = ann.startPoint || { x: ann.x + 0.02, y: ann.y + ann.height * 0.5 };
    const ep = ann.endPoint || { x: ann.x + ann.width - 0.02, y: ann.y + ann.height * 0.5 };
    const sx = ((sp.x - ann.x) / Math.max(0.001, ann.width)) * innerW;
    const sy = ((sp.y - ann.y) / Math.max(0.001, ann.height)) * innerH;
    const ex = ((ep.x - ann.x) / Math.max(0.001, ann.width)) * innerW;
    const ey = ((ep.y - ann.y) / Math.max(0.001, ann.height)) * innerH;
    const angle = Math.atan2(ey - sy, ex - sx);
    const perpX = -Math.sin(angle) * (6.5 * scale);
    const perpY = Math.cos(angle) * (6.5 * scale);

    ctx.strokeStyle = strokeCol;
    ctx.lineWidth = bw;
    ctx.lineCap = 'round';

    // Main dimension line + perpendicular ticks
    ctx.beginPath();
    ctx.moveTo(sx, sy);
    ctx.lineTo(ex, ey);
    ctx.moveTo(sx - perpX, sy - perpY);
    ctx.lineTo(sx + perpX, sy + perpY);
    ctx.moveTo(ex - perpX, ey - perpY);
    ctx.lineTo(ex + perpX, ey + perpY);
    ctx.stroke();

    const labelText =
      ann.measureCustomLabel?.trim() ||
      computePhysicalMeasurementLabel(
        sp,
        ep,
        pagePtsWidth,
        pagePtsHeight,
        ann.measureUnit || 'cm',
        ann.measureScaleRatio || 1
      ).formatted;

    const fSize = 10 * scale;
    ctx.font = `700 ${fSize}px 'JetBrains Mono', monospace`;
    const tw = ctx.measureText(labelText).width;
    const pillW = tw + 11 * scale;
    const pillH = fSize + 6 * scale;
    const midX = (sx + ex) / 2;
    const midY = (sy + ey) / 2;

    drawRoundedRectPath(ctx, midX - pillW / 2, midY - pillH / 2, pillW, pillH, 4 * scale);
    ctx.fillStyle = '#0f172a';
    ctx.fill();
    ctx.strokeStyle = strokeCol;
    ctx.lineWidth = 1.2 * scale;
    ctx.stroke();

    ctx.fillStyle = '#f8fafc';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(labelText, midX, midY + 0.5 * scale);
  } else if (ann.type === 'sticky-note') {
    const pinColor = ann.noteResolved ? '#10b981' : ann.color || '#f59e0b';
    const size = Math.min(innerW, innerH);
    const pad = Math.max(1.5 * scale, size * 0.08);
    const boxS = Math.max(12, size - pad * 2);
    drawRoundedRectPath(ctx, pad, pad, boxS, boxS * 0.84, Math.max(4 * scale, boxS * 0.22));
    ctx.fillStyle = pinColor;
    ctx.fill();
    ctx.strokeStyle = '#ffffff';
    ctx.lineWidth = Math.max(1.2, 1.4 * scale);
    ctx.stroke();

    // Small chat lines inside sticky note pin
    ctx.strokeStyle = '#0f172a';
    ctx.lineWidth = Math.max(1.2, boxS * 0.08);
    ctx.lineCap = 'round';
    ctx.beginPath();
    ctx.moveTo(pad + boxS * 0.24, pad + boxS * 0.32);
    ctx.lineTo(pad + boxS * 0.76, pad + boxS * 0.32);
    ctx.moveTo(pad + boxS * 0.24, pad + boxS * 0.52);
    ctx.lineTo(pad + boxS * 0.58, pad + boxS * 0.52);
    ctx.stroke();
  } else if (ann.type === 'rectangle') {
    applyCardShadowIfNeeded();
    if (ann.backgroundColor && ann.backgroundColor !== 'transparent') {
      drawRoundedRectPath(ctx, 0, 0, innerW, innerH, radiusPx);
      ctx.fillStyle = ann.backgroundColor;
      ctx.fill();
    }
    const bw = (ann.borderWidth || 2.5) * scale;
    ctx.strokeStyle = ann.borderColor || ann.color || '#2563eb';
    ctx.lineWidth = bw;
    drawRoundedRectPath(ctx, bw / 2, bw / 2, innerW - bw, innerH - bw, radiusPx);
    ctx.stroke();
  } else if (ann.type === 'freehand' && ann.points && ann.points.length > 1) {
    ctx.strokeStyle = ann.color || '#1d4ed8';
    ctx.lineWidth = (ann.borderWidth || 3) * scale;
    ctx.lineCap = 'round';
    ctx.lineJoin = 'round';
    ctx.beginPath();
    ann.points.forEach((pt, idx) => {
      const px = ((pt.x - ann.x) / Math.max(0.001, ann.width)) * innerW;
      const py = ((pt.y - ann.y) / Math.max(0.001, ann.height)) * innerH;
      if (idx === 0) ctx.moveTo(px, py);
      else ctx.lineTo(px, py);
    });
    ctx.stroke();
  }

  ctx.restore();

  const dataUrl = canvas.toDataURL('image/png');
  const base64 = dataUrl.split(',')[1];
  if (!base64) return null;
  const bin = atob(base64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
}

function hexToRgb01(hex: string): { r: number; g: number; b: number } {
  const clean = hex.replace('#', '');
  const r = (parseInt(clean.slice(0, 2), 16) || 0) / 255;
  const g = (parseInt(clean.slice(2, 4), 16) || 0) / 255;
  const b = (parseInt(clean.slice(4, 6), 16) || 0) / 255;
  return { r, g, b };
}

function attachHyperlinkToPdfPage(
  pdfDoc: PDFDocument,
  page: ReturnType<typeof pdfDoc.addPage>,
  rect: [number, number, number, number],
  rawUrl: string
) {
  const cleanUrl = rawUrl.trim();
  if (!cleanUrl) return;
  const fullUrl =
    /^(https?:\/\/|mailto:|tel:|#)/i.test(cleanUrl) ? cleanUrl : `https://${cleanUrl}`;

  try {
    const linkAnnotRef = pdfDoc.context.register(
      pdfDoc.context.obj({
        Type: 'Annot',
        Subtype: 'Link',
        Rect: rect,
        Border: [0, 0, 0],
        A: {
          Type: 'Action',
          S: 'URI',
          URI: PDFString.of(fullUrl),
        },
      })
    );
    const existingAnnots = page.node.lookupMaybe(PDFName.of('Annots'), PDFArray);
    if (existingAnnots) {
      existingAnnots.push(linkAnnotRef);
    } else {
      page.node.set(PDFName.of('Annots'), pdfDoc.context.obj([linkAnnotRef]));
    }
  } catch {
    // ignore link annot fallback
  }
}

function attachStickyNoteToPdfPage(
  pdfDoc: PDFDocument,
  page: ReturnType<typeof pdfDoc.addPage>,
  rect: [number, number, number, number],
  ann: PageAnnotation
) {
  try {
    const repliesSummary =
      ann.noteReplies && ann.noteReplies.length > 0
        ? '\n\n' +
          ann.noteReplies
            .map((r) => `[${r.author}]: ${r.text}`)
            .join('\n')
        : '';
    const fullContents = `${ann.noteResolved ? '[RÉSOLU] ' : ''}${ann.text || ''}${repliesSummary}`.trim();
    if (!fullContents) return;
    const { r, g, b } = hexToRgb01(ann.noteResolved ? '#10b981' : ann.color || '#f59e0b');
    const noteRef = pdfDoc.context.register(
      pdfDoc.context.obj({
        Type: 'Annot',
        Subtype: 'Text',
        Name: 'Comment',
        Rect: rect,
        Contents: PDFHexString.fromText(fullContents),
        T: PDFHexString.fromText(ann.noteAuthor || 'Kaona Files'),
        C: [r, g, b],
        Open: false,
      })
    );
    const existingAnnots = page.node.lookupMaybe(PDFName.of('Annots'), PDFArray);
    if (existingAnnots) {
      existingAnnots.push(noteRef);
    } else {
      page.node.set(PDFName.of('Annots'), pdfDoc.context.obj([noteRef]));
    }
  } catch {
    // ignore sticky note metadata fallback
  }
}

function dataUrlToUint8Array(dataUrl: string): Uint8Array {
  const base64 = dataUrl.split(',')[1] || '';
  const bin = atob(base64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    bytes[i] = bin.charCodeAt(i);
  }
  return bytes;
}

/**
 * Rebuilds a PDF where the given page indices are replaced by flat JPEG renders, so any text,
 * vector or hidden content under a redaction box is physically removed from the file.
 * A fresh document is created (instead of removing pages in place) because pdf-lib keeps
 * unreferenced objects of removed pages in the saved output.
 */
async function burnInSelectedPagesAsImages(
  pdfBytes: Uint8Array,
  pageIndices: Set<number>,
  scale: number,
  quality: number
): Promise<Uint8Array> {
  const srcVector = await PDFDocument.load(pdfBytes, {
    ignoreEncryption: true,
    updateMetadata: false,
  });
  const { sourceDoc: tempSrc, pages: tempPages } = await inspectPdfBytes(
    pdfBytes,
    'redact-burn-in.pdf'
  );
  const out = await PDFDocument.create({ updateMetadata: false });
  const title = srcVector.getTitle();
  const author = srcVector.getAuthor();
  const subject = srcVector.getSubject();
  const keywords = srcVector.getKeywords();
  if (title) out.setTitle(title);
  if (author) out.setAuthor(author);
  if (subject) out.setSubject(subject);
  if (keywords) out.setKeywords([keywords]);
  out.setCreator(srcVector.getCreator() || 'Kaona Files');
  out.setProducer(srcVector.getProducer() || 'Kaona Files Engine');
  out.setModificationDate(new Date());

  const canvas = document.createElement('canvas');
  try {
    // Kept pages are copied detached from every other page: otherwise an internal link to a
    // redacted page makes copyPages copy that page's original text into the file.
    await assembleRedactedPdf(srcVector, out, pageIndices, async (i) => {
      const tp = tempPages[i];
      await renderPageToCanvas(tempSrc, tp, canvas, scale, false);
      const rot = ((srcVector.getPage(i).getRotation().angle % 360) + 360) % 360;
      const swapped = rot === 90 || rot === 270;
      const pageW = swapped ? tp.height : tp.width;
      const pageH = swapped ? tp.width : tp.height;
      const jpg = await out.embedJpg(dataUrlToUint8Array(canvas.toDataURL('image/jpeg', quality)));
      const p = out.addPage([pageW, pageH]);
      p.drawImage(jpg, { x: 0, y: 0, width: pageW, height: pageH });
    });
  } finally {
    clearPdfjsCache(tempSrc.id);
  }
  const bytes = await out.save({ useObjectStreams: true });
  await assertNoDetachedPages(bytes);
  return bytes;
}

/**
 * Compiles the current workspace (or a selected subset of pages) into a final PDF Uint8Array,
 * honoring ExportSettings (lossless, balanced, compact, extreme, flattenSignatures, pageNumbering).
 */
export async function exportWorkspaceToPdfBytes(options: {
  sourceDocs: LoadedSourceDoc[];
  pages: PageDescriptor[];
  annotations: PageAnnotation[];
  watermark: WatermarkConfig;
  metadata: DocumentMetadata;
  exportSettings?: ExportSettings;
  magic?: MagicEnhancementConfig;
}): Promise<Uint8Array> {
  const {
    sourceDocs,
    pages,
    annotations,
    watermark,
    metadata,
    exportSettings = {
      format: 'pdf',
      compressionPreset: 'balanced',
      imageQuality: 0.82,
      dpiScale: 2,
      flattenSignatures: false,
      pageNumbering: 'none',
    },
    magic,
  } = options;

  const supersample =
    exportSettings.compressionPreset === 'lossless'
      ? 3.0
      : exportSettings.compressionPreset === 'balanced'
      ? 2.0
      : exportSettings.compressionPreset === 'compact'
      ? 1.5
      : 1.1;

  // Step 1: Assemble vector PDF with annotations, watermark & page numbering
  const vectorPdf = await PDFDocument.create();

  if (metadata.title) vectorPdf.setTitle(metadata.title);
  if (metadata.author) vectorPdf.setAuthor(metadata.author);
  if (metadata.subject) vectorPdf.setSubject(metadata.subject);
  if (metadata.keywords) {
    vectorPdf.setKeywords(
      metadata.keywords
        .split(',')
        .map((k) => k.trim())
        .filter(Boolean)
    );
  }
  vectorPdf.setCreator(metadata.creator || 'Kaona Files');
  vectorPdf.setProducer(metadata.producer || 'Kaona Files Engine');
  vectorPdf.setModificationDate(new Date());

  const loadedPdfLibMap = new Map<string, PDFDocument>();
  for (const src of sourceDocs) {
    const doc = await PDFDocument.load(src.bytes, { ignoreEncryption: true });
    loadedPdfLibMap.set(src.id, doc);
  }
  // Placeholders left by copyPageDetached name a source page as "<docId>#<index>".
  const sourceKeyFns = new Map<string, (ref: PDFRef) => string | null>();
  const sourcePageKeyFor = (docId: string) => {
    let fn = sourceKeyFns.get(docId);
    if (!fn) {
      fn = pageIndexKeyFor(loadedPdfLibMap.get(docId)!, `${docId}#`);
      sourceKeyFns.set(docId, fn);
    }
    return fn;
  };

  const hasAnyNativeTextEdit = annotations.some((a) => a.isNativeTextEdit && !a.isTemporary);
  let watermarkFont: PDFFont | null = null;
  let watermarkCharSet: Set<number> | null = null;
  if (watermark.enabled || exportSettings.pageNumbering !== 'none' || hasAnyNativeTextEdit) {
    try {
      vectorPdf.registerFontkit(fontkit);
      const fontBytes = await loadEmbeddedUnicodeFontBytes();
      if (fontBytes) {
        watermarkFont = await vectorPdf.embedFont(fontBytes, { subset: true });
      }
    } catch {
      // fallback below
    }
    if (!watermarkFont) {
      watermarkFont = await vectorPdf.embedFont(StandardFonts.HelveticaBold);
    }
    watermarkCharSet = new Set(watermarkFont.getCharacterSet());
  }

  const embeddedStdFonts = new Map<string, { font: PDFFont; charSet: Set<number> }>();
  const getStdFontForEdit = async (ann: PageAnnotation) => {
    const isBold = ann.fontWeight === 'bold';
    const isItalic = ann.fontStyle === 'italic';
    let stdKey = StandardFonts.Helvetica;
    if (ann.fontFamily === 'Courier') {
      stdKey = isBold && isItalic
        ? StandardFonts.CourierBoldOblique
        : isBold
        ? StandardFonts.CourierBold
        : isItalic
        ? StandardFonts.CourierOblique
        : StandardFonts.Courier;
    } else if (ann.fontFamily === 'Times' || ann.fontFamily === 'Playfair') {
      stdKey = isBold && isItalic
        ? StandardFonts.TimesRomanBoldItalic
        : isBold
        ? StandardFonts.TimesRomanBold
        : isItalic
        ? StandardFonts.TimesRomanItalic
        : StandardFonts.TimesRoman;
    } else {
      stdKey = isBold && isItalic
        ? StandardFonts.HelveticaBoldOblique
        : isBold
        ? StandardFonts.HelveticaBold
        : isItalic
        ? StandardFonts.HelveticaOblique
        : StandardFonts.Helvetica;
    }
    let entry = embeddedStdFonts.get(stdKey);
    if (!entry) {
      const font = await vectorPdf.embedFont(stdKey);
      entry = { font, charSet: new Set(font.getCharacterSet()) };
      embeddedStdFonts.set(stdKey, entry);
    }
    return entry;
  };

  // Output page indices carrying a redaction: their content must be destroyed, not just covered
  const redactedOutputPageIndices = new Set<number>();

  for (let pageIdx = 0; pageIdx < pages.length; pageIdx++) {
    const pageDesc = pages[pageIdx];
    const srcPdf = loadedPdfLibMap.get(pageDesc.sourceDocId);
    if (!srcPdf) continue;

    // Detached copy: a link, popup or form field pointing to another page must not pull that
    // page's content into the file (a removed or redacted page would survive as a hidden object).
    const copiedPage = await copyPageDetached(
      vectorPdf,
      srcPdf,
      pageDesc.sourcePageIndex,
      sourcePageKeyFor(pageDesc.sourceDocId)
    );
    const currentRot = copiedPage.getRotation().angle;
    const totalRot = ((currentRot + pageDesc.rotation) % 360 + 360) % 360;
    copiedPage.setRotation(degrees(totalRot));

    vectorPdf.addPage(copiedPage);

    const { width: rawW, height: rawH } = copiedPage.getSize();
    const isSwapped = totalRot === 90 || totalRot === 270;
    const visualW = isSwapped ? rawH : rawW;
    const visualH = isSwapped ? rawW : rawH;

    // Account for page cropBox so annotations placed on cropped view land at exact visual coordinates
    const cb = pageDesc.cropBox;
    const cropOffsetX = cb ? cb.x * visualW : 0;
    const cropOffsetY = cb ? cb.y * visualH : 0;
    const effectiveVisualW = cb ? cb.width * visualW : visualW;
    const effectiveVisualH = cb ? cb.height * visualH : visualH;

    const pageAnns = annotations.filter((a) => a.pageId === pageDesc.id && !a.isTemporary);
    if (pageAnns.some((a) => a.type === 'redact')) {
      redactedOutputPageIndices.add(vectorPdf.getPageCount() - 1);
    }
    let underlyingBlurCanvas: HTMLCanvasElement | null = null;
    if (pageAnns.some((a) => a.type === 'blur-card')) {
      const srcDocObj = sourceDocs.find((s) => s.id === pageDesc.sourceDocId);
      if (srcDocObj) {
        underlyingBlurCanvas = document.createElement('canvas');
        await renderPageToCanvas(
          srcDocObj,
          { ...pageDesc, pageDecor: undefined },
          underlyingBlurCanvas,
          Math.min(2.0, supersample),
          false,
          magic
        );
      }
    }

    let formFieldCounter = 0;
    for (const ann of pageAnns) {
      const boxW = ann.width * effectiveVisualW;
      const boxH = ann.height * effectiveVisualH;
      const boxX = cropOffsetX + ann.x * effectiveVisualW;
      const boxYFromTop = cropOffsetY + ann.y * effectiveVisualH;

      // Real Interactive AcroForm Widget when type === 'form-field' and not flattened
      if (ann.type === 'form-field' && !exportSettings.flattenSignatures) {
        const pdfBox = visualRectToUnrotatedPdfBox(
          boxX,
          boxYFromTop,
          boxW,
          boxH,
          rawW,
          rawH,
          totalRot
        );
        try {
          const form = vectorPdf.getForm();
          formFieldCounter += 1;
          const cleanBaseName = (
            ann.formFieldName ||
            `${ann.formFieldType || 'field'}_p${pageIdx + 1}_${formFieldCounter}`
          )
            .replace(/[^a-zA-Z0-9_.-]+/g, '_')
            .slice(0, 60);
          let uniqueName = cleanBaseName;
          let suffix = 1;
          while (form.getFields().some((f) => f.getName() === uniqueName)) {
            suffix += 1;
            uniqueName = `${cleanBaseName}_${suffix}`;
          }

          // Optional Signer Role Badge / Header Label drawn above the interactive widget
          if (ann.signerRoleLabel && totalRot === 0) {
            const badgeColor = hexToRgb01(ann.signerColor || '#2563eb');
            const stdH = await vectorPdf.embedFont(StandardFonts.HelveticaBold);
            const cleanLbl = ann.signerRoleLabel.replace(/[^\x20-\x7E\xA0-\xFF]/g, '').trim();
            if (cleanLbl) {
              copiedPage.drawText(cleanLbl, {
                x: pdfBox.x,
                y: pdfBox.y + pdfBox.height + 2.5,
                size: 7.5,
                font: stdH,
                color: rgb(badgeColor.r, badgeColor.g, badgeColor.b),
              });
            }
          }

          const borderRgb = hexToRgb01(ann.signerColor || '#64748b');
          const fType = ann.formFieldType || 'text';
          if (fType === 'checkbox') {
            const cbField = form.createCheckBox(uniqueName);
            if (ann.text === 'true' || ann.text === 'checked') cbField.check();
            cbField.addToPage(copiedPage, {
              x: pdfBox.x,
              y: pdfBox.y,
              width: pdfBox.width,
              height: pdfBox.height,
              borderColor: rgb(borderRgb.r, borderRgb.g, borderRgb.b),
              borderWidth: 1,
              backgroundColor: rgb(0.98, 0.99, 1),
            });
          } else if (fType === 'dropdown') {
            const ddField = form.createDropdown(uniqueName);
            const opts =
              ann.formFieldOptions && ann.formFieldOptions.length > 0
                ? ann.formFieldOptions
                : ['Option 1', 'Option 2', 'Option 3'];
            ddField.addOptions(opts);
            if (ann.text && opts.includes(ann.text)) {
              ddField.select(ann.text);
            }
            ddField.addToPage(copiedPage, {
              x: pdfBox.x,
              y: pdfBox.y,
              width: pdfBox.width,
              height: pdfBox.height,
              borderColor: rgb(borderRgb.r, borderRgb.g, borderRgb.b),
              borderWidth: 1,
              backgroundColor: rgb(0.98, 0.99, 1),
            });
          } else {
            const tf = form.createTextField(uniqueName);
            if (fType === 'multiline') tf.enableMultiline();
            if (ann.text && ann.text.trim()) {
              tf.setText(ann.text);
            } else if (ann.formFieldPlaceholder && fType === 'signature') {
              tf.setText('');
            }
            tf.addToPage(copiedPage, {
              x: pdfBox.x,
              y: pdfBox.y,
              width: pdfBox.width,
              height: pdfBox.height,
              borderColor: rgb(borderRgb.r, borderRgb.g, borderRgb.b),
              borderWidth: 1,
              backgroundColor:
                fType === 'signature' ? rgb(0.97, 0.98, 1) : rgb(0.99, 0.995, 1),
            });
            if (ann.fontSize) {
              tf.setFontSize(Math.max(8, Math.min(24, ann.fontSize)));
            }
          }
          continue;
        } catch {
          // Fallback to PNG visual box if pdf-lib form creation encounters an edge case
        }
      }

      // Vector path for In-Place Native PDF Text Edit (unrotated pages) -> stays 100% sharp & selectable!
      let handledAsVectorEdit = false;
      if (ann.isNativeTextEdit && ann.type === 'text' && totalRot === 0 && ann.fontFamily !== 'Signature') {
        const rawText = ann.text || '';
        const stdEntry = await getStdFontForEdit(ann);
        const chosenFont = canCharSetEncodeText(stdEntry.charSet, rawText)
          ? stdEntry.font
          : watermarkFont && canCharSetEncodeText(watermarkCharSet, rawText)
          ? watermarkFont
          : null;

        if (chosenFont || !rawText.trim()) {
          const pdfY = rawH - boxYFromTop - boxH;
          if (ann.backgroundColor && ann.backgroundColor !== 'transparent') {
            const bg = hexToRgb01(ann.backgroundColor);
            copiedPage.drawRectangle({
              x: boxX,
              y: pdfY,
              width: boxW,
              height: boxH,
              color: rgb(bg.r, bg.g, bg.b),
              opacity: ann.opacity ?? 1,
            });
          }
          if (rawText.trim() && chosenFont) {
            const ink = hexToRgb01(ann.color || '#0f172a');
            const fSize = ann.fontSize || 11;
            const lineH = fSize * 1.22;
            const lines = rawText.split('\n');
            lines.forEach((ln, idx) => {
              if (!ln) return;
              const lineW = chosenFont.widthOfTextAtSize(ln, fSize);
              const align = ann.textAlign || 'left';
              const drawX =
                align === 'center'
                  ? boxX + (boxW - lineW) / 2
                  : align === 'right'
                  ? boxX + boxW - lineW - 1.5
                  : boxX + 1.5;
              const drawY = rawH - boxYFromTop - 1.2 - fSize * 0.86 - idx * lineH;
              if (drawY >= pdfY - fSize * 0.35) {
                copiedPage.drawText(ln, {
                  x: drawX,
                  y: drawY,
                  size: fSize,
                  font: chosenFont,
                  color: rgb(ink.r, ink.g, ink.b),
                  opacity: ann.opacity ?? 1,
                });
                if (ann.textUnderline && ln.trim()) {
                  copiedPage.drawRectangle({
                    x: drawX,
                    y: drawY - fSize * 0.12,
                    width: lineW,
                    height: Math.max(0.6, fSize * 0.06),
                    color: rgb(ink.r, ink.g, ink.b),
                    opacity: ann.opacity ?? 1,
                  });
                }
              }
            });
          }
          handledAsVectorEdit = true;
        }
      }

      if (!handledAsVectorEdit) {
        const pngBytes = await rasterizeAnnotationToPng(
          ann,
          effectiveVisualW,
          effectiveVisualH,
          supersample,
          underlyingBlurCanvas
        );
        if (!pngBytes) continue;

        const shadowExtraPts =
          ann.shadowIntensity && ann.shadowIntensity > 0 ? 14 : 0;
        const embeddedPng = await vectorPdf.embedPng(pngBytes);
        drawVisualImageOnRotatedPage(
          copiedPage,
          embeddedPng,
          boxX - shadowExtraPts,
          boxYFromTop - shadowExtraPts,
          boxW + shadowExtraPts * 2,
          boxH + shadowExtraPts * 2,
          rawW,
          rawH,
          totalRot
        );
      }

      if (ann.type === 'sticky-note' && !exportSettings.flattenSignatures) {
        const pdfBox = visualRectToUnrotatedPdfBox(
          boxX,
          boxYFromTop,
          boxW,
          boxH,
          rawW,
          rawH,
          totalRot
        );
        attachStickyNoteToPdfPage(
          vectorPdf,
          copiedPage,
          [pdfBox.x, pdfBox.y, pdfBox.x + pdfBox.width, pdfBox.y + pdfBox.height],
          ann
        );
      }

      if (ann.linkUrl && ann.linkUrl.trim()) {
        const pdfBox = visualRectToUnrotatedPdfBox(
          boxX,
          boxYFromTop,
          boxW,
          boxH,
          rawW,
          rawH,
          totalRot
        );
        attachHyperlinkToPdfPage(
          vectorPdf,
          copiedPage,
          [pdfBox.x, pdfBox.y, pdfBox.x + pdfBox.width, pdfBox.y + pdfBox.height],
          ann.linkUrl
        );
      }
    }

    const pdfCropBox = cb
      ? visualRectToUnrotatedPdfBox(
          cropOffsetX,
          cropOffsetY,
          effectiveVisualW,
          effectiveVisualH,
          rawW,
          rawH,
          totalRot
        )
      : { x: 0, y: 0, width: rawW, height: rawH };

    if (watermark.enabled && watermark.text.trim() && watermarkFont) {
      const wmText = watermark.text.trim();
      const { r, g, b } = hexToRgb01(watermark.color || '#64748b');
      const fSize = watermark.fontSize || 48;
      const canVectorEncode = canCharSetEncodeText(watermarkCharSet, wmText);

      if (canVectorEncode && totalRot === 0) {
        const textWidth = watermarkFont.widthOfTextAtSize(wmText, fSize);
        const cx = pdfCropBox.x + pdfCropBox.width / 2;
        const cy = pdfCropBox.y + pdfCropBox.height / 2;

        if (watermark.position === 'diagonal') {
          copiedPage.drawText(wmText, {
            x: cx - (textWidth / 2) * Math.cos((watermark.angle * Math.PI) / 180),
            y: cy - (textWidth / 2) * Math.sin((watermark.angle * Math.PI) / 180),
            size: fSize,
            font: watermarkFont,
            color: rgb(r, g, b),
            opacity: watermark.opacity,
            rotate: degrees(watermark.angle),
          });
        } else if (watermark.position === 'center') {
          copiedPage.drawText(wmText, {
            x: pdfCropBox.x + (pdfCropBox.width - textWidth) / 2,
            y: cy,
            size: fSize,
            font: watermarkFont,
            color: rgb(r, g, b),
            opacity: watermark.opacity,
          });
        } else if (watermark.position === 'header') {
          const hs = Math.min(24, fSize);
          const hw = watermarkFont.widthOfTextAtSize(wmText, hs);
          copiedPage.drawText(wmText, {
            x: pdfCropBox.x + (pdfCropBox.width - hw) / 2,
            y: pdfCropBox.y + pdfCropBox.height - 36,
            size: hs,
            font: watermarkFont,
            color: rgb(r, g, b),
            opacity: watermark.opacity,
          });
        } else if (watermark.position === 'footer') {
          const fs2 = Math.min(24, fSize);
          const fw = watermarkFont.widthOfTextAtSize(wmText, fs2);
          copiedPage.drawText(wmText, {
            x: pdfCropBox.x + (pdfCropBox.width - fw) / 2,
            y: pdfCropBox.y + 24,
            size: fs2,
            font: watermarkFont,
            color: rgb(r, g, b),
            opacity: watermark.opacity,
          });
        }
      } else {
        // Universal fallback for CJK / Cyrillic / Emoji / rotated pages via crisp PNG overlay
        const wmPng = await rasterizeWatermarkOverlayPng(
          watermark,
          effectiveVisualW,
          effectiveVisualH,
          supersample
        );
        if (wmPng) {
          const embeddedWm = await vectorPdf.embedPng(wmPng);
          drawVisualImageOnRotatedPage(
            copiedPage,
            embeddedWm,
            cropOffsetX,
            cropOffsetY,
            effectiveVisualW,
            effectiveVisualH,
            rawW,
            rawH,
            totalRot
          );
        }
      }
    }

    // Optional Automatic Page Numbering (Page X / Y)
    if (exportSettings.pageNumbering !== 'none' && watermarkFont) {
      const numText = `${pageIdx + 1} / ${pages.length}`;
      const numSize = 9.5;
      const numW = watermarkFont.widthOfTextAtSize(numText, numSize);
      const numX =
        exportSettings.pageNumbering === 'bottom-center'
          ? pdfCropBox.x + (pdfCropBox.width - numW) / 2
          : pdfCropBox.x + pdfCropBox.width - numW - 32;
      const numY =
        exportSettings.pageNumbering === 'top-right'
          ? pdfCropBox.y + pdfCropBox.height - 26
          : pdfCropBox.y + 20;

      copiedPage.drawText(numText, {
        x: numX,
        y: numY,
        size: numSize,
        font: watermarkFont,
        color: rgb(0.38, 0.42, 0.48),
        opacity: 0.85,
      });
    }

    // Apply visual CropBox if set on this page
    if (cb) {
      copiedPage.setCropBox(pdfCropBox.x, pdfCropBox.y, pdfCropBox.width, pdfCropBox.height);
      copiedPage.setMediaBox(pdfCropBox.x, pdfCropBox.y, pdfCropBox.width, pdfCropBox.height);
    }
  }

  // Internal links between exported pages point to their new copies; links to pages that were
  // not exported are cut.
  const outputPageBySourceKey = new Map<string, number>();
  pages.forEach((p, i) => {
    const key = `${p.sourceDocId}#${p.sourcePageIndex}`;
    if (!outputPageBySourceKey.has(key)) outputPageBySourceKey.set(key, i);
  });
  const copiedOutputIndexByPage = new Map<number, number>();
  {
    let out = 0;
    pages.forEach((p, i) => {
      if (loadedPdfLibMap.has(p.sourceDocId)) copiedOutputIndexByPage.set(i, out++);
    });
  }
  resolvePagePlaceholders(vectorPdf, (key) => {
    const pageIdx = outputPageBySourceKey.get(key);
    const outIdx = pageIdx === undefined ? undefined : copiedOutputIndexByPage.get(pageIdx);
    return outIdx === undefined ? null : vectorPdf.getPage(outIdx).ref;
  });

  let vectorBytes = await vectorPdf.save({
    useObjectStreams: exportSettings.compressionPreset !== 'lossless',
  });

  // Step 2: If Compact / Extreme compression, Color Filter, Magic Wand, Deskew, or Flatten Signatures is active,
  // rasterize pages at controlled DPI + JPEG quality into a clean flattened PDF!
  const hasDeskew = pages.some((p) => p.deskewAngle && Math.abs(p.deskewAngle) > 0.05);
  const hasPageDecor = pages.some(
    (p) =>
      p.pageDecor &&
      (p.pageDecor.contentScale < 0.998 ||
        p.pageDecor.backdropStyle !== 'none' ||
        p.pageDecor.textureOverlay !== 'none')
  );
  const hasInteractiveFormFields =
    !exportSettings.flattenSignatures &&
    annotations.some((a) => a.type === 'form-field' && !a.isTemporary);

  const shouldRasterizePdf =
    !hasInteractiveFormFields &&
    (exportSettings.flattenSignatures ||
      exportSettings.compressionPreset === 'compact' ||
      exportSettings.compressionPreset === 'extreme' ||
      (exportSettings.colorFilter && exportSettings.colorFilter !== 'normal') ||
      Boolean(magic && (magic.enabled || magic.ultraReadableBw)) ||
      hasDeskew ||
      hasPageDecor);

  if (!shouldRasterizePdf) {
    // Redacted pages are always burnt in as images so the covered text cannot be extracted.
    // (The full-rasterize branch below already destroys every page's text stream.)
    if (redactedOutputPageIndices.size > 0) {
      vectorBytes = await burnInSelectedPagesAsImages(
        vectorBytes,
        redactedOutputPageIndices,
        Math.max(2.4, exportSettings.dpiScale),
        Math.max(0.9, exportSettings.imageQuality)
      );
    }
    if (exportSettings.sanitizeAntiTracking) {
      vectorBytes = await sanitizeAndRepairPdfBytes(vectorBytes, false);
    }
    if (exportSettings.targetMaxSizeMb && exportSettings.targetMaxSizeMb > 0) {
      const { compressPdfBytesToTargetMaxMb } = await import('./antiUsurpationEngine');
      const opt = await compressPdfBytesToTargetMaxMb(vectorBytes, exportSettings.targetMaxSizeMb);
      vectorBytes = opt.bytes;
    }
    if (exportSettings.passwordProtected && exportSettings.userPassword?.trim()) {
      vectorBytes = await encryptPdfBytesWithPassword(
        vectorBytes,
        exportSettings.userPassword.trim(),
        {
          allowPrinting: exportSettings.allowPrinting ?? true,
          allowCopying: exportSettings.allowCopying ?? true,
          allowModifying: exportSettings.allowModifying ?? false,
        }
      );
    }
    return vectorBytes;
  }

  const targetScale =
    exportSettings.compressionPreset === 'extreme'
      ? Math.min(1.1, exportSettings.dpiScale)
      : exportSettings.compressionPreset === 'compact'
      ? Math.min(1.5, exportSettings.dpiScale)
      : exportSettings.dpiScale;

  const targetQuality =
    exportSettings.compressionPreset === 'extreme'
      ? Math.min(0.52, exportSettings.imageQuality)
      : exportSettings.compressionPreset === 'compact'
      ? Math.min(0.75, exportSettings.imageQuality)
      : exportSettings.imageQuality;

  const { sourceDoc: tempSrc, pages: tempPages } = await inspectPdfBytes(
    vectorBytes,
    'temp-flatten.pdf'
  );
  const flatPdf = await PDFDocument.create();
  if (!exportSettings.sanitizeAntiTracking) {
    if (metadata.title) flatPdf.setTitle(metadata.title);
    if (metadata.author) flatPdf.setAuthor(metadata.author);
    if (metadata.subject) flatPdf.setSubject(metadata.subject);
  }
  flatPdf.setCreator(metadata.creator || 'Kaona Files');
  flatPdf.setProducer(metadata.producer || 'Kaona Files Compressed Engine');

  const canvas = document.createElement('canvas');
  for (let i = 0; i < tempPages.length; i++) {
    const tp = tempPages[i];
    const origPage = pages[i];
    await renderPageToCanvas(
      tempSrc,
      { ...tp, deskewAngle: origPage?.deskewAngle, pageDecor: origPage?.pageDecor },
      canvas,
      hasPageDecor ? Math.max(2, targetScale) : targetScale,
      false,
      magic
    );
    applyColorFilterToCanvas(canvas, exportSettings.colorFilter);
    const jpegDataUrl = canvas.toDataURL('image/jpeg', targetQuality);
    const jpegBytes = dataUrlToUint8Array(jpegDataUrl);
    const embeddedJpg = await flatPdf.embedJpg(jpegBytes);
    const p = flatPdf.addPage([tp.width, tp.height]);
    p.drawImage(embeddedJpg, {
      x: 0,
      y: 0,
      width: tp.width,
      height: tp.height,
    });
    if (origPage) {
      const pageAnnsWithLinks = annotations.filter(
        (a) => a.pageId === origPage.id && a.linkUrl && a.linkUrl.trim()
      );
      for (const ann of pageAnnsWithLinks) {
        const bx = ann.x * tp.width;
        const bw = ann.width * tp.width;
        const bh = ann.height * tp.height;
        const by = tp.height - ann.y * tp.height - bh;
        attachHyperlinkToPdfPage(flatPdf, p, [bx, by, bx + bw, by + bh], ann.linkUrl!);
      }
    }
  }
  clearPdfjsCache(tempSrc.id);

  let finalBytes = await flatPdf.save({ useObjectStreams: true });
  if (exportSettings.targetMaxSizeMb && exportSettings.targetMaxSizeMb > 0) {
    const { compressPdfBytesToTargetMaxMb } = await import('./antiUsurpationEngine');
    const opt = await compressPdfBytesToTargetMaxMb(finalBytes, exportSettings.targetMaxSizeMb);
    finalBytes = opt.bytes;
  }
  if (exportSettings.passwordProtected && exportSettings.userPassword?.trim()) {
    finalBytes = await encryptPdfBytesWithPassword(
      finalBytes,
      exportSettings.userPassword.trim(),
      {
        allowPrinting: exportSettings.allowPrinting ?? true,
        allowCopying: exportSettings.allowCopying ?? true,
        allowModifying: exportSettings.allowModifying ?? false,
      }
    );
  }
  return finalBytes;
}

/**
 * Compiles the workspace into PNG, JPEG, or WebP (single image if 1 page or exportLongImage, or .zip if multiple pages),
 * returning exact bytes so we can show the real file size before saving!
 */
export async function compileImagesExport(options: {
  sourceDocs: LoadedSourceDoc[];
  pages: PageDescriptor[];
  annotations: PageAnnotation[];
  watermark: WatermarkConfig;
  metadata: DocumentMetadata;
  exportSettings: ExportSettings;
  magic?: MagicEnhancementConfig;
  onlyPageIndex?: number;
}): Promise<{
  bytes: Uint8Array;
  extension: string;
  mimeType: string;
  isZip: boolean;
}> {
  const {
    sourceDocs,
    pages,
    annotations,
    watermark,
    metadata,
    exportSettings,
    magic,
    onlyPageIndex,
  } = options;

  const targetPages =
    typeof onlyPageIndex === 'number' && pages[onlyPageIndex]
      ? [pages[onlyPageIndex]]
      : pages;

  const compiledPdfBytes = await exportWorkspaceToPdfBytes({
    sourceDocs,
    pages: targetPages,
    annotations,
    watermark,
    metadata,
    magic,
    exportSettings: {
      ...exportSettings,
      compressionPreset: 'balanced',
      flattenSignatures: false,
      colorFilter: 'normal',
      passwordProtected: false,
    },
  });

  const { sourceDoc, pages: compiledPages } = await inspectPdfBytes(
    compiledPdfBytes,
    'render.pdf'
  );

  const fmt = exportSettings.format === 'pdf' ? 'png' : exportSettings.format;
  const mime =
    fmt === 'jpeg' ? 'image/jpeg' : fmt === 'webp' ? 'image/webp' : 'image/png';
  const ext = fmt === 'jpeg' ? 'jpg' : fmt;

  const canvas = document.createElement('canvas');

  if (compiledPages.length === 1) {
    await renderPageToCanvas(
      sourceDoc,
      compiledPages[0],
      canvas,
      exportSettings.dpiScale,
      false
    );
    applyColorFilterToCanvas(canvas, exportSettings.colorFilter);
    const dataUrl =
      fmt === 'png'
        ? canvas.toDataURL('image/png')
        : canvas.toDataURL(mime, exportSettings.imageQuality);
    clearPdfjsCache(sourceDoc.id);
    return {
      bytes: dataUrlToUint8Array(dataUrl),
      extension: ext,
      mimeType: mime,
      isZip: false,
    };
  }

  // Option: Stitch all pages vertically into a single continuous panoramic image!
  if (exportSettings.exportLongImage) {
    const pageCanvases: HTMLCanvasElement[] = [];
    let maxW = 0;
    let totalH = 0;
    const gap = 16;

    for (let i = 0; i < compiledPages.length; i++) {
      const c = document.createElement('canvas');
      await renderPageToCanvas(
        sourceDoc,
        compiledPages[i],
        c,
        exportSettings.dpiScale,
        false
      );
      applyColorFilterToCanvas(c, exportSettings.colorFilter);
      pageCanvases.push(c);
      if (c.width > maxW) maxW = c.width;
      totalH += c.height + (i < compiledPages.length - 1 ? gap : 0);
    }

    const longCanvas = document.createElement('canvas');
    longCanvas.width = maxW;
    longCanvas.height = totalH;
    const lctx = longCanvas.getContext('2d')!;
    lctx.fillStyle = '#0f1117';
    lctx.fillRect(0, 0, maxW, totalH);

    let currY = 0;
    for (const pc of pageCanvases) {
      const offsetX = Math.floor((maxW - pc.width) / 2);
      lctx.drawImage(pc, offsetX, currY);
      currY += pc.height + gap;
    }

    const dataUrl =
      fmt === 'png'
        ? longCanvas.toDataURL('image/png')
        : longCanvas.toDataURL(mime, exportSettings.imageQuality);
    clearPdfjsCache(sourceDoc.id);
    return {
      bytes: dataUrlToUint8Array(dataUrl),
      extension: ext,
      mimeType: mime,
      isZip: false,
    };
  }

  const zip = new JSZip();
  for (let i = 0; i < compiledPages.length; i++) {
    await renderPageToCanvas(
      sourceDoc,
      compiledPages[i],
      canvas,
      exportSettings.dpiScale,
      false
    );
    applyColorFilterToCanvas(canvas, exportSettings.colorFilter);
    const dataUrl =
      fmt === 'png'
        ? canvas.toDataURL('image/png')
        : canvas.toDataURL(mime, exportSettings.imageQuality);
    const base64 = dataUrl.split(',')[1];
    zip.file(`page-${String(i + 1).padStart(2, '0')}.${ext}`, base64, {
      base64: true,
    });
  }
  clearPdfjsCache(sourceDoc.id);

  const zipBytes = await zip.generateAsync({
    type: 'uint8array',
    compression: 'DEFLATE',
    compressionOptions: { level: 6 },
  });

  return {
    bytes: zipBytes,
    extension: 'zip',
    mimeType: 'application/zip',
    isZip: true,
  };
}

let cachedUnicodeFontBytes: Uint8Array | null = null;

async function loadEmbeddedUnicodeFontBytes(): Promise<Uint8Array | null> {
  if (cachedUnicodeFontBytes) return cachedUnicodeFontBytes;
  try {
    const res = await fetch('./inter-latin-ext.woff2');
    if (!res.ok) return null;
    const buf = await res.arrayBuffer();
    cachedUnicodeFontBytes = new Uint8Array(buf);
    return cachedUnicodeFontBytes;
  } catch {
    return null;
  }
}

function canCharSetEncodeText(charSet: Set<number> | null, text: string): boolean {
  if (!charSet) return false;
  for (const ch of text) {
    const cp = ch.codePointAt(0);
    if (cp !== undefined && !charSet.has(cp)) {
      return false;
    }
  }
  return true;
}

function visualRectToUnrotatedPdfBox(
  vx: number,
  vyTop: number,
  vw: number,
  vh: number,
  rawW: number,
  rawH: number,
  totalRot: number
): { x: number; y: number; width: number; height: number } {
  if (totalRot === 90) {
    return { x: vyTop, y: vx, width: vh, height: vw };
  }
  if (totalRot === 180) {
    return { x: rawW - vx - vw, y: vyTop, width: vw, height: vh };
  }
  if (totalRot === 270) {
    return { x: rawW - vyTop - vh, y: rawH - vx - vw, width: vh, height: vw };
  }
  return { x: vx, y: rawH - vyTop - vh, width: vw, height: vh };
}

function drawVisualImageOnRotatedPage(
  page: ReturnType<PDFDocument['getPage']>,
  image: Awaited<ReturnType<PDFDocument['embedPng']>>,
  boxX: number,
  boxYFromTop: number,
  boxW: number,
  boxH: number,
  rawW: number,
  rawH: number,
  totalRot: number
) {
  if (totalRot === 90) {
    page.drawImage(image, {
      x: boxYFromTop + boxH,
      y: boxX,
      width: boxW,
      height: boxH,
      rotate: degrees(90),
    });
  } else if (totalRot === 180) {
    page.drawImage(image, {
      x: rawW - boxX,
      y: boxYFromTop + boxH,
      width: boxW,
      height: boxH,
      rotate: degrees(180),
    });
  } else if (totalRot === 270) {
    page.drawImage(image, {
      x: rawW - boxYFromTop - boxH,
      y: rawH - boxX,
      width: boxW,
      height: boxH,
      rotate: degrees(-90),
    });
  } else {
    page.drawImage(image, {
      x: boxX,
      y: rawH - boxYFromTop - boxH,
      width: boxW,
      height: boxH,
    });
  }
}

async function rasterizeWatermarkOverlayPng(
  watermark: WatermarkConfig,
  visualW: number,
  visualH: number,
  supersample = 2
): Promise<Uint8Array | null> {
  if (typeof document === 'undefined') return null;
  const scale = Math.min(2.5, Math.max(1.5, supersample));
  const canvas = document.createElement('canvas');
  canvas.width = Math.max(64, Math.round(visualW * scale));
  canvas.height = Math.max(64, Math.round(visualH * scale));
  const ctx = canvas.getContext('2d');
  if (!ctx) return null;

  const wmText = watermark.text.trim();
  const baseSize = watermark.fontSize || 48;
  const isEdge = watermark.position === 'header' || watermark.position === 'footer';
  const fSizePx = (isEdge ? Math.min(24, baseSize) : baseSize) * scale;

  ctx.save();
  ctx.globalAlpha = Math.max(0.03, Math.min(1, watermark.opacity ?? 0.2));
  ctx.fillStyle = watermark.color || '#64748b';
  ctx.font = `700 ${fSizePx}px "Inter", "Segoe UI", "Yu Gothic UI", "Microsoft YaHei", sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  if (watermark.position === 'diagonal') {
    ctx.translate(canvas.width / 2, canvas.height / 2);
    ctx.rotate((-(watermark.angle || 35) * Math.PI) / 180);
    ctx.fillText(wmText, 0, 0);
  } else if (watermark.position === 'center') {
    ctx.fillText(wmText, canvas.width / 2, canvas.height / 2);
  } else if (watermark.position === 'header') {
    ctx.fillText(wmText, canvas.width / 2, 32 * scale);
  } else if (watermark.position === 'footer') {
    ctx.fillText(wmText, canvas.width / 2, canvas.height - 24 * scale);
  }
  ctx.restore();

  const dataUrl = canvas.toDataURL('image/png');
  const base64 = dataUrl.split(',')[1];
  if (!base64) return null;
  const bin = atob(base64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

export function formatBytes(bytes: number): string {
  const isFr =
    typeof document !== 'undefined' && document.documentElement.lang?.startsWith('fr');
  if (bytes < 1024) return `${bytes} ${isFr ? 'o' : 'B'}`;
  const kb = bytes / 1024;
  if (kb < 1024) return `${kb.toFixed(1)} ${isFr ? 'Ko' : 'KB'}`;
  const mb = kb / 1024;
  return `${mb.toFixed(2)} ${isFr ? 'Mo' : 'MB'}`;
}

/**
 * Generates a realistic 3-page Sample Contract & NDA PDF in French
 */
export async function generateSampleContractPdf(): Promise<Uint8Array> {
  const pdfDoc = await PDFDocument.create();
  pdfDoc.setTitle('Contrat Cadre de Prestations & Accord de Confidentialite — Kaona');
  pdfDoc.setAuthor('Kaona Studio');
  pdfDoc.setSubject('Contrat prêt à signer');
  pdfDoc.setKeywords(['Contrat', 'NDA', 'Signature', 'Kaona Files']);

  const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
  const fontRegular = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const fontItalic = await pdfDoc.embedFont(StandardFonts.HelveticaOblique);

  const pageWidth = 595.28;
  const pageHeight = 841.89;

  // --- PAGE 1 ---
  const p1 = pdfDoc.addPage([pageWidth, pageHeight]);

  p1.drawRectangle({
    x: 0,
    y: pageHeight - 92,
    width: pageWidth,
    height: 92,
    color: rgb(0.06, 0.07, 0.10),
  });
  p1.drawText('KAONA STUDIO — CONTRAT CADRE & CONFIDENTIALITE', {
    x: 48,
    y: pageHeight - 48,
    size: 15,
    font: fontBold,
    color: rgb(0.96, 0.95, 0.88),
  });
  p1.drawText('Réf : KAO-2026-8841  •  Statut : En attente de signature', {
    x: 48,
    y: pageHeight - 70,
    size: 10,
    font: fontRegular,
    color: rgb(0.75, 0.74, 0.65),
  });

  let y = pageHeight - 135;
  const drawParagraph = (
    page: ReturnType<typeof pdfDoc.addPage>,
    heading: string,
    lines: string[],
    startY: number
  ) => {
    let currY = startY;
    page.drawText(heading, {
      x: 48,
      y: currY,
      size: 11.5,
      font: fontBold,
      color: rgb(0.12, 0.14, 0.20),
    });
    currY -= 20;
    for (const line of lines) {
      page.drawText(line, {
        x: 48,
        y: currY,
        size: 10.5,
        font: fontRegular,
        color: rgb(0.22, 0.25, 0.32),
      });
      currY -= 16;
    }
    return currY - 14;
  };

  y = drawParagraph(
    p1,
    '1. OBJET ET VALEUR PROBANTE DE LA SIGNATURE',
    [
      'Le présent Contrat Cadre est conclu entre Kaona Studio et le Client signataire ci-dessous.',
      'Les parties reconnaissent que toute signature manuscrite, calligraphiée ou apposée via',
      'Kaona Files possède la même valeur d’engagement que la signature manuscrite sur papier.',
    ],
    y
  );

  y = drawParagraph(
    p1,
    '2. PERIMETRE DES PRESTATIONS & ARCHITECTURE',
    [
      'Le Prestataire assure la conception logicielle, le design d’interface et l’intégration',
      'technique détaillés en Annexe A (Page 2). L’intégralité du traitement documentaire s’effectue',
      'localement sur le poste de travail sans aucun transfert vers un serveur tiers.',
    ],
    y
  );

  y = drawParagraph(
    p1,
    '3. ECHEANCIER & MODALITES DE REGLEMENT',
    [
      '• Lot 1 (Architecture & Cadrage Produit) :         12 500,00 EUR HT',
      '• Lot 2 (Développement & Validation Qualité) :     18 000,00 EUR HT',
      '• Lot 3 (Mise en Production & Livraison Finale) :   9 500,00 EUR HT',
      'Règlement par virement bancaire sous quinze (15) jours à réception de facture.',
    ],
    y
  );

  y = drawParagraph(
    p1,
    '4. ENGAGEMENT DE CONFIDENTIALITE (NDA)',
    [
      'Chaque partie s’engage à préserver la stricte confidentialité des documents, codes sources',
      'et informations échangés pendant toute la durée du contrat et cinq (5) ans après son terme.',
    ],
    y
  );

  // Signature block on Page 1
  p1.drawRectangle({
    x: 48,
    y: 110,
    width: pageWidth - 96,
    height: 155,
    borderColor: rgb(0.78, 0.80, 0.85),
    borderWidth: 1.2,
    color: rgb(0.98, 0.98, 0.99),
  });

  p1.drawText('CADRE DE SIGNATURE (GLISSEZ VOTRE SIGNATURE OU CLIQUEZ SUR « SIGNER »)', {
    x: 64,
    y: 242,
    size: 9.2,
    font: fontBold,
    color: rgb(0.22, 0.25, 0.35),
  });

  p1.drawText('Pour le Client (Signature précédée de « Lu et approuvé ») :', {
    x: 64,
    y: 215,
    size: 9.5,
    font: fontBold,
    color: rgb(0.15, 0.18, 0.25),
  });
  p1.drawLine({
    start: { x: 64, y: 152 },
    end: { x: 285, y: 152 },
    thickness: 1,
    color: rgb(0.55, 0.6, 0.7),
  });
  p1.drawText('Déposez votre signature au-dessus de la ligne', {
    x: 64,
    y: 136,
    size: 8.5,
    font: fontItalic,
    color: rgb(0.45, 0.5, 0.6),
  });

  p1.drawText('Date, Cachet & Paraphe :', {
    x: 325,
    y: 215,
    size: 9.5,
    font: fontBold,
    color: rgb(0.15, 0.18, 0.25),
  });
  p1.drawLine({
    start: { x: 325, y: 152 },
    end: { x: 525, y: 152 },
    thickness: 1,
    color: rgb(0.55, 0.6, 0.7),
  });
  p1.drawText('Apposer la date ou un tampon officiel ci-dessus', {
    x: 325,
    y: 136,
    size: 8.5,
    font: fontItalic,
    color: rgb(0.45, 0.5, 0.6),
  });

  p1.drawText('Page 1 sur 3 — Contrat Cadre Kaona', {
    x: 48,
    y: 42,
    size: 9,
    font: fontRegular,
    color: rgb(0.5, 0.55, 0.62),
  });

  // --- PAGE 2 ---
  const p2 = pdfDoc.addPage([pageWidth, pageHeight]);
  p2.drawRectangle({
    x: 0,
    y: pageHeight - 70,
    width: pageWidth,
    height: 70,
    color: rgb(0.09, 0.11, 0.16),
  });
  p2.drawText('ANNEXE A — CAHIER DES CHARGES & VERIFICATIONS', {
    x: 48,
    y: pageHeight - 42,
    size: 13.5,
    font: fontBold,
    color: rgb(0.96, 0.95, 0.88),
  });

  let y2 = pageHeight - 115;
  y2 = drawParagraph(
    p2,
    'A. MODULES LIVRES',
    [
      '1. Application Bureau Native sans bordure (Windows, macOS, Ubuntu Linux)',
      '2. Studio de Signature Haute Définition (Calligraphie, Tracé Manuscrit & Détourage Scan)',
      '3. Organiseur Visuel de Pages (Clonage instantané, Fusion Multi-PDF, Extraction & Tri)',
      '4. Compression & Contrôle de Taille en Temps Réel (PDF, PNG, JPEG, WebP)',
    ],
    y2
  );

  y2 = drawParagraph(
    p2,
    'B. LISTE DE VALIDATION (COCHEZ LES CASES AVEC L’OUTIL [V])',
    [
      '[   ]  Traitement 100 % local vérifié (aucun envoi réseau)',
      '[   ]  Signature et paraphes vérifiés sur toutes les pages',
      '[   ]  Taille et niveau de compression validés avant export',
    ],
    y2
  );

  // C. Multi-column Financial Table for Smart Table Extractor & Factur-X Demo
  p2.drawText('C. BAREME FINANCIER & RECAPITULATIF FACTUR-X (EXPORTABLE EN EXCEL CSV)', {
    x: 48,
    y: 358,
    size: 10.5,
    font: fontBold,
    color: rgb(0.15, 0.25, 0.55),
  });

  const tableRows = [
    ['Reference', 'Designation du Module', 'Quantite', 'Prix HT', 'Total TTC'],
    ['MOD-SIG-01', 'Studio Signature & Paraphe HD', '1', '800.00 EUR', '960.00 EUR'],
    ['MOD-PRO-02', 'OCR Local, Comparateur A/B & Scan', '1', '900.00 EUR', '1080.00 EUR'],
    ['MOD-ENT-03', 'Scelle Cryptographique SHA-256 & Factur-X', '1', '700.00 EUR', '840.00 EUR'],
    ['TOTAL-2026', 'Total General Contrat Cadre Kaona', '3', '2400.00 EUR', '2880.00 EUR'],
  ];
  const colXs = [54, 135, 345, 410, 482];
  let tableY = 332;
  tableRows.forEach((r, rowIdx) => {
    p2.drawRectangle({
      x: 48,
      y: tableY - 6,
      width: pageWidth - 96,
      height: 22,
      color: rowIdx === 0 ? rgb(0.15, 0.2, 0.3) : rowIdx % 2 === 1 ? rgb(0.96, 0.97, 0.99) : rgb(1, 1, 1),
      borderColor: rgb(0.82, 0.85, 0.9),
      borderWidth: 0.6,
    });
    r.forEach((cellText, colIdx) => {
      p2.drawText(cellText, {
        x: colXs[colIdx],
        y: tableY,
        size: 8.8,
        font: rowIdx === 0 || rowIdx === tableRows.length - 1 ? fontBold : fontRegular,
        color: rowIdx === 0 ? rgb(0.98, 0.98, 1) : rgb(0.15, 0.2, 0.28),
      });
    });
    tableY -= 22;
  });

  p2.drawRectangle({
    x: 370,
    y: 90,
    width: 175,
    height: 70,
    borderColor: rgb(0.75, 0.8, 0.88),
    borderWidth: 1,
    color: rgb(0.98, 0.99, 1),
  });
  p2.drawText('Paraphe Page 2 :', {
    x: 382,
    y: 142,
    size: 9,
    font: fontBold,
    color: rgb(0.3, 0.35, 0.45),
  });

  p2.drawText('Page 2 sur 3 — Contrat Cadre Kaona', {
    x: 48,
    y: 42,
    size: 9,
    font: fontRegular,
    color: rgb(0.5, 0.55, 0.62),
  });

  // --- PAGE 3 ---
  const p3 = pdfDoc.addPage([pageWidth, pageHeight]);
  p3.drawRectangle({
    x: 0,
    y: pageHeight - 70,
    width: pageWidth,
    height: 70,
    color: rgb(0.12, 0.13, 0.10),
  });
  p3.drawText('ANNEXE B — CERTIFICAT DE CONFORMITE & BON POUR ACCORD', {
    x: 48,
    y: pageHeight - 42,
    size: 13.5,
    font: fontBold,
    color: rgb(0.96, 0.95, 0.88),
  });

  let y3 = pageHeight - 115;
  y3 = drawParagraph(
    p3,
    'CERTIFICATION FINALE',
    [
      'En signant ou en apposant un tampon sur cette dernière page, le signataire confirme avoir',
      'pris connaissance de l’ensemble des pages précédentes. Vous pouvez également cloner cette',
      'page, la faire pivoter ou fusionner un autre PDF via l’organiseur Kaona Files.',
    ],
    y3
  );

  // Interactive AcroForm fields on Page 3 so Form Detection & Filling works right out of the box
  try {
    const form = pdfDoc.getForm();
    p3.drawText('CHAMPS DE FORMULAIRE INTERACTIFS (ACROFORM) :', {
      x: 48,
      y: 375,
      size: 10,
      font: fontBold,
      color: rgb(0.15, 0.25, 0.55),
    });

    p3.drawText('Nom & Qualité du Signataire :', {
      x: 48,
      y: 350,
      size: 9.2,
      font: fontRegular,
      color: rgb(0.2, 0.25, 0.32),
    });
    const nameField = form.createTextField('Nom_Signataire');
    nameField.setText('Marie Dupont — Direction');
    nameField.addToPage(p3, {
      x: 195,
      y: 344,
      width: 170,
      height: 18,
      borderWidth: 1,
      borderColor: rgb(0.65, 0.72, 0.85),
    });

    p3.drawText('Réf. Dossier :', {
      x: 380,
      y: 350,
      size: 9.2,
      font: fontRegular,
      color: rgb(0.2, 0.25, 0.32),
    });
    const refField = form.createTextField('Reference_Dossier');
    refField.setText('KAONA-2026-001');
    refField.addToPage(p3, {
      x: 445,
      y: 344,
      width: 102,
      height: 18,
      borderWidth: 1,
      borderColor: rgb(0.65, 0.72, 0.85),
    });

    const cbField = form.createCheckBox('Acceptation_Conditions_Generales');
    cbField.check();
    cbField.addToPage(p3, {
      x: 48,
      y: 318,
      width: 14,
      height: 14,
      borderWidth: 1,
      borderColor: rgb(0.2, 0.45, 0.85),
    });
    p3.drawText('Je valide les termes du présent contrat et autorise le scellement SHA-256', {
      x: 70,
      y: 321,
      size: 9,
      font: fontRegular,
      color: rgb(0.2, 0.25, 0.32),
    });
  } catch {
    // ignore form creation fallback
  }

  p3.drawRectangle({
    x: 48,
    y: 160,
    width: pageWidth - 96,
    height: 130,
    borderColor: rgb(0.78, 0.82, 0.88),
    borderWidth: 1.2,
    color: rgb(0.98, 0.98, 1),
  });
  p3.drawText('BON POUR ACCORD & SIGNATURE FINALE :', {
    x: 64,
    y: 266,
    size: 10,
    font: fontBold,
    color: rgb(0.20, 0.22, 0.15),
  });
  p3.drawLine({
    start: { x: 64, y: 190 },
    end: { x: 320, y: 190 },
    thickness: 1,
    color: rgb(0.55, 0.6, 0.7),
  });

  p3.drawText('Page 3 sur 3 — Contrat Cadre Kaona', {
    x: 48,
    y: 42,
    size: 9,
    font: fontRegular,
    color: rgb(0.5, 0.55, 0.62),
  });

  return pdfDoc.save();
}
