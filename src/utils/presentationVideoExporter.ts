import JSZip from 'jszip';
import type {
  DocumentMetadata,
  ExportSettings,
  LoadedSourceDoc,
  MagicEnhancementConfig,
  PageAnnotation,
  PageDescriptor,
  PresentationDeckState,
  WatermarkConfig,
} from '../types/pdf';
import {
  clearPdfjsCache,
  exportWorkspaceToPdfBytes,
  inspectPdfBytes,
  renderPageToCanvas,
} from './pdfEngine';
import {
  extractEditablePdfTextLinesForPage,
  sampleNativeTextColorsFromCanvas,
} from './pdfPrecisionTools';

export type PptxExportMode = 'editable-hybrid' | 'visual-fidelity';
export type PptxAspectPreset = 'widescreen-16x9' | 'match-first-page';

export type VideoTransitionStyle =
  | 'crossfade'
  | 'push-slide'
  | 'ken-burns'
  | 'card-3d'
  | 'none';

export type VideoResolutionPreset = '1080p' | '720p' | 'native-aspect';

export interface PptxExportOptions {
  mode: PptxExportMode;
  aspectPreset: PptxAspectPreset;
  includeSpeakerNotes: boolean;
  dpiScale?: number;
  onProgress?: (percent: number, label: string) => void;
}

export interface VideoExportOptions {
  transition: VideoTransitionStyle;
  slideDurationSec: number; // e.g. 3.5
  transitionDurationSec: number; // e.g. 0.75
  resolution: VideoResolutionPreset;
  fps: 30 | 60;
  ambientBackdrop: 'obsidian' | 'violet-aura' | 'ivory-warm';
  includeMicrophoneAudio?: boolean;
  signal?: AbortSignal;
  onProgress?: (
    percent: number,
    currentSlideIndex: number,
    liveCanvas: HTMLCanvasElement
  ) => void;
}

function xmlEscape(raw: string): string {
  return (raw || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function hexToRgbClean6(hex?: string, fallback = '0F172A'): string {
  if (!hex) return fallback;
  const m = hex.trim().match(/^#?([0-9a-fA-F]{3}|[0-9a-fA-F]{6})$/);
  if (!m) return fallback;
  const h = m[1];
  if (h.length === 3) {
    return (h[0] + h[0] + h[1] + h[1] + h[2] + h[2]).toUpperCase();
  }
  return h.toUpperCase();
}

function dataUrlToBytesAndExt(dataUrl: string): {
  bytes: Uint8Array;
  ext: 'png' | 'jpeg';
} | null {
  const commaIdx = dataUrl.indexOf(',');
  if (commaIdx < 0) return null;
  const header = dataUrl.slice(0, commaIdx).toLowerCase();
  const b64 = dataUrl.slice(commaIdx + 1);
  try {
    const bin = atob(b64);
    const bytes = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) {
      bytes[i] = bin.charCodeAt(i);
    }
    return {
      bytes,
      ext: header.includes('jpeg') || header.includes('jpg') ? 'jpeg' : 'png',
    };
  } catch {
    return null;
  }
}

function mapFontFamilyToPptx(family?: string): string {
  if (!family) return 'Calibri';
  const f = family.toLowerCase();
  if (f.includes('courier')) return 'Consolas';
  if (f.includes('times') || f.includes('playfair')) return 'Georgia';
  if (f.includes('signature')) return 'Segoe Script';
  if (f.includes('inter')) return 'Segoe UI';
  return 'Arial';
}

function easeInOutCubic(t: number): number {
  return t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2;
}

/**
 * Draws a single transition/hold frame between `currSlide` and `nextSlide` onto `ctx`.
 * Shared between the real-time modal preview and the MediaRecorder `.webm` encoder!
 */
export function renderSlideVideoFrame(
  ctx: CanvasRenderingContext2D,
  stageW: number,
  stageH: number,
  currSlide: HTMLCanvasElement,
  nextSlide: HTMLCanvasElement | null,
  holdProgress: number, // 0..1 across slide hold
  transitionProgress: number, // 0 = no transition yet, 0..1 during transition to nextSlide
  transition: VideoTransitionStyle,
  ambientBackdrop: 'obsidian' | 'violet-aura' | 'ivory-warm'
) {
  ctx.save();

  // 1. Ambient studio backdrop (visible during 3D card transitions or aspect-ratio letterboxing)
  const bgGrad = ctx.createLinearGradient(0, 0, stageW, stageH);
  if (ambientBackdrop === 'violet-aura') {
    bgGrad.addColorStop(0, '#120b24');
    bgGrad.addColorStop(0.5, '#211442');
    bgGrad.addColorStop(1, '#0b1020');
  } else if (ambientBackdrop === 'ivory-warm') {
    bgGrad.addColorStop(0, '#f5efe5');
    bgGrad.addColorStop(1, '#e6dccb');
  } else {
    bgGrad.addColorStop(0, '#0a0c12');
    bgGrad.addColorStop(0.5, '#131824');
    bgGrad.addColorStop(1, '#090b10');
  }
  ctx.fillStyle = bgGrad;
  ctx.fillRect(0, 0, stageW, stageH);

  const drawFitted = (
    img: HTMLCanvasElement,
    offsetX = 0,
    offsetY = 0,
    extraScale = 1,
    alpha = 1,
    withCardShadow = false
  ) => {
    if (alpha <= 0.002) return;
    const fitScale = Math.min(stageW / img.width, stageH / img.height) * extraScale;
    const dw = img.width * fitScale;
    const dh = img.height * fitScale;
    const dx = (stageW - dw) / 2 + offsetX;
    const dy = (stageH - dh) / 2 + offsetY;

    ctx.save();
    ctx.globalAlpha = Math.max(0, Math.min(1, alpha));
    if (withCardShadow || dw < stageW - 4 || dh < stageH - 4) {
      ctx.shadowColor = 'rgba(0, 0, 0, 0.45)';
      ctx.shadowBlur = Math.round(stageH * 0.035);
      ctx.shadowOffsetY = Math.round(stageH * 0.012);
    }
    ctx.drawImage(img, dx, dy, dw, dh);
    ctx.restore();
  };

  const t = Math.max(0, Math.min(1, transitionProgress));
  const eased = easeInOutCubic(t);

  if (!nextSlide || t <= 0.001 || transition === 'none') {
    if (transition === 'ken-burns') {
      const zoom = 1 + holdProgress * 0.042;
      drawFitted(currSlide, 0, 0, zoom, 1);
    } else {
      drawFitted(currSlide, 0, 0, 1, 1);
    }
    ctx.restore();
    return;
  }

  switch (transition) {
    case 'crossfade': {
      drawFitted(currSlide, 0, 0, 1, 1);
      drawFitted(nextSlide, 0, 0, 1, eased);
      break;
    }
    case 'push-slide': {
      drawFitted(currSlide, -eased * stageW * 0.35, 0, 1 - eased * 0.05, 1 - eased * 0.35);
      drawFitted(nextSlide, (1 - eased) * stageW, 0, 1, 1, true);
      break;
    }
    case 'ken-burns': {
      const currZoom = 1.042 + eased * 0.03;
      const nextZoom = 1 + (1 - eased) * 0.035;
      drawFitted(currSlide, 0, 0, currZoom, 1 - eased);
      drawFitted(nextSlide, 0, 0, nextZoom, eased);
      break;
    }
    case 'card-3d': {
      const outScale = 0.94 - eased * 0.1;
      const inScale = 0.84 + eased * 0.16;
      drawFitted(
        currSlide,
        -eased * stageW * 0.08,
        eased * stageH * 0.03,
        outScale,
        1 - eased,
        true
      );
      drawFitted(
        nextSlide,
        (1 - eased) * stageW * 0.12,
        (1 - eased) * stageH * 0.04,
        inScale,
        eased,
        true
      );
      break;
    }
  }

  ctx.restore();
}

/**
 * Renders every workspace page (including annotations, native edits, watermark, and `pageDecor`)
 * into high-resolution offscreen canvases ready for video encoding or preview.
 */
export async function renderSlidesToCanvases(params: {
  sourceDocs: LoadedSourceDoc[];
  pages: PageDescriptor[];
  annotations: PageAnnotation[];
  watermark: WatermarkConfig;
  metadata: DocumentMetadata;
  magic?: MagicEnhancementConfig;
  dpiScale?: number;
  onProgress?: (done: number, total: number) => void;
}): Promise<HTMLCanvasElement[]> {
  const {
    sourceDocs,
    pages,
    annotations,
    watermark,
    metadata,
    magic,
    dpiScale = 2,
    onProgress,
  } = params;

  if (pages.length === 0) return [];

  const defaultExportSettings: ExportSettings = {
    format: 'pdf',
    compressionPreset: 'lossless',
    imageQuality: 0.94,
    dpiScale,
    flattenSignatures: false,
    pageNumbering: 'none',
    passwordProtected: false,
    userPassword: '',
  };

  // Compile vector/decorated workspace PDF so every stamp, signature, blur-card, native edit & watermark is included
  const compiledBytes = await exportWorkspaceToPdfBytes({
    sourceDocs,
    pages,
    annotations,
    watermark,
    metadata,
    exportSettings: defaultExportSettings,
    magic,
  });

  const { sourceDoc: tempSrc, pages: compiledPages } = await inspectPdfBytes(
    compiledBytes,
    'slides-render.pdf'
  );

  // Notice: if `pages` already had `pageDecor`, `exportWorkspaceToPdfBytes` already rasterized `pageDecor` into `compiledBytes`
  // UNLESS interactive form-field annotations prevented rasterization. Let's check:
  const hadInteractiveFields = annotations.some(
    (a) => a.type === 'form-field' && !a.isTemporary
  );

  const canvases: HTMLCanvasElement[] = [];
  for (let i = 0; i < compiledPages.length; i++) {
    const c = document.createElement('canvas');
    const origPage = pages[i];
    await renderPageToCanvas(
      tempSrc,
      {
        ...compiledPages[i],
        pageDecor: hadInteractiveFields ? origPage?.pageDecor : undefined,
      },
      c,
      dpiScale,
      false
    );
    canvases.push(c);
    onProgress?.(i + 1, compiledPages.length);
  }

  clearPdfjsCache(tempSrc.id);
  return canvases;
}

/**
 * Exports any PDF or Apple Keynote (.key) workspace to a genuine OpenXML PowerPoint (.pptx) presentation!
 * - `editable-hybrid`: cleans native PDF text from the decorated background image and emits movable, editable `<p:sp>` text boxes + movable image/signature shapes!
 * - `visual-fidelity`: embeds crisp 2K full-slide backgrounds with optional movable Kaona overlays & speaker notes.
 */
export async function exportWorkspaceToPptxBytes(params: {
  sourceDocs: LoadedSourceDoc[];
  pages: PageDescriptor[];
  annotations: PageAnnotation[];
  watermark: WatermarkConfig;
  metadata: DocumentMetadata;
  magic?: MagicEnhancementConfig;
  deckState?: PresentationDeckState | null;
  options: PptxExportOptions;
}): Promise<Uint8Array> {
  const {
    sourceDocs,
    pages,
    annotations,
    watermark,
    metadata,
    magic,
    deckState,
    options,
  } = params;

  const {
    mode,
    aspectPreset,
    includeSpeakerNotes,
    dpiScale = 2.0,
    onProgress,
  } = options;

  if (pages.length === 0) {
    throw new Error('Aucune page ou slide à exporter.');
  }

  const zip = new JSZip();
  const sourceDocsMap = new Map<string, LoadedSourceDoc>();
  for (const sd of sourceDocs) sourceDocsMap.set(sd.id, sd);

  // Determine presentation slide dimensions in EMUs (1 pt = 12700 EMU)
  const firstPage = pages[0];
  const firstRot = (((firstPage.rotation || 0) % 360) + 360) % 360;
  const firstW = firstRot === 90 || firstRot === 270 ? firstPage.height : firstPage.width;
  const firstH = firstRot === 90 || firstRot === 270 ? firstPage.width : firstPage.height;

  let slideEmuW = 12192000; // 16:9 widescreen (960 pt * 12700)
  let slideEmuH = 6858000; // 540 pt * 12700

  if (aspectPreset === 'match-first-page' && firstW > 0 && firstH > 0) {
    // Keep width around 10 inches (9144000..12192000 EMU) while preserving exact aspect ratio
    const targetPtW = 720;
    const targetPtH = Math.max(240, Math.min(1440, Math.round((targetPtW * firstH) / firstW)));
    slideEmuW = targetPtW * 12700;
    slideEmuH = targetPtH * 12700;
  }

  // In visual-fidelity mode, pre-render full slides with non-text annotations baked in, keeping Kaona text annotations editable if desired
  let visualSlideCanvases: HTMLCanvasElement[] = [];
  if (mode === 'visual-fidelity') {
    onProgress?.(10, 'Rendu haute définition des slides…');
    visualSlideCanvases = await renderSlidesToCanvases({
      sourceDocs,
      pages,
      annotations: annotations.filter((a) => a.type !== 'text' && a.type !== 'date'),
      watermark,
      metadata,
      magic,
      dpiScale,
    });
  }

  const slideOverrideEntries: string[] = [];
  const notesOverrideEntries: string[] = [];
  const presSlideRels: string[] = [];
  const presSlideIds: string[] = [];
  let hasAnyNotes = false;

  for (let i = 0; i < pages.length; i++) {
    const slideNum = i + 1;
    const pg = pages[i];
    const srcDoc = sourceDocsMap.get(pg.sourceDocId);
    const pageAnns = annotations.filter((a) => a.pageId === pg.id && !a.isTemporary);

    onProgress?.(
      Math.round(15 + (i / pages.length) * 75),
      `Construction de la slide ${slideNum} / ${pages.length}…`
    );

    const rot = (((pg.rotation || 0) % 360) + 360) % 360;
    const pgW = rot === 90 || rot === 270 ? pg.height : pg.width;
    const pgH = rot === 90 || rot === 270 ? pg.width : pg.height;

    // Fit page into slideEmuW x slideEmuH preserving aspect ratio
    const pageAspect = pgW / Math.max(1, pgH);
    const slideAspect = slideEmuW / Math.max(1, slideEmuH);
    let boxEmuW = slideEmuW;
    let boxEmuH = slideEmuH;
    let boxOffsetX = 0;
    let boxOffsetY = 0;

    if (Math.abs(pageAspect - slideAspect) > 0.02) {
      if (pageAspect > slideAspect) {
        boxEmuW = slideEmuW;
        boxEmuH = Math.round(slideEmuW / pageAspect);
        boxOffsetY = Math.round((slideEmuH - boxEmuH) / 2);
      } else {
        boxEmuH = slideEmuH;
        boxEmuW = Math.round(slideEmuH * pageAspect);
        boxOffsetX = Math.round((slideEmuW - boxEmuW) / 2);
      }
    }

    const slideRelsXmlItems: string[] = [
      `<Relationship Id="rIdLayout" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout" Target="../slideLayouts/slideLayout1.xml"/>`,
    ];
    const shapeXmlItems: string[] = [];
    let nextShapeId = 2;
    let nextMediaRelIdx = 1;

    if (mode === 'editable-hybrid' && srcDoc) {
      // 1. Render raw page WITHOUT pageDecor first so we can sample ink/paper colors & erase native text cleanly!
      const rawCanvas = document.createElement('canvas');
      await renderPageToCanvas(
        srcDoc,
        { ...pg, pageDecor: undefined },
        rawCanvas,
        dpiScale,
        false,
        magic
      );

      const nativeLines = await extractEditablePdfTextLinesForPage(srcDoc, pg);
      const rawCtx = rawCanvas.getContext('2d');

      interface ExtractedEditableBox {
        normX: number;
        normY: number;
        normW: number;
        normH: number;
        text: string;
        fontSizePt: number;
        fontFamily: string;
        bold: boolean;
        italic: boolean;
        colorHex6: string;
      }

      const editableTextBoxes: ExtractedEditableBox[] = [];

      for (const line of nativeLines) {
        // Check if user edited or deleted this native line with `isNativeTextEdit`
        const overrideAnn = pageAnns.find(
          (a) =>
            a.isNativeTextEdit &&
            Math.abs(a.x - line.x) < 0.015 &&
            Math.abs(a.y - line.y) < 0.015
        );

        const sampled = sampleNativeTextColorsFromCanvas(rawCanvas, line);

        // Cleanly paint paper color over the native text on rawCanvas so moving the PowerPoint text box reveals no duplicate text!
        if (rawCtx) {
          const padX = rawCanvas.width * 0.003;
          const padY = rawCanvas.height * 0.002;
          rawCtx.fillStyle = sampled.paperHex;
          rawCtx.fillRect(
            Math.max(0, line.x * rawCanvas.width - padX),
            Math.max(0, line.y * rawCanvas.height - padY),
            Math.min(rawCanvas.width, line.width * rawCanvas.width + padX * 2),
            Math.min(rawCanvas.height, line.height * rawCanvas.height + padY * 2)
          );
        }

        if (overrideAnn) {
          if ((overrideAnn.text || '').trim()) {
            editableTextBoxes.push({
              normX: overrideAnn.x,
              normY: overrideAnn.y,
              normW: Math.max(0.08, overrideAnn.width * 1.06),
              normH: Math.max(0.035, overrideAnn.height * 1.18),
              text: overrideAnn.text || '',
              fontSizePt: overrideAnn.fontSize || line.fontSizePt,
              fontFamily: mapFontFamilyToPptx(overrideAnn.fontFamily || line.fontFamily),
              bold: (overrideAnn.fontWeight || line.fontWeight) === 'bold',
              italic: (overrideAnn.fontStyle || line.fontStyle) === 'italic',
              colorHex6: hexToRgbClean6(overrideAnn.color || sampled.inkHex),
            });
          }
        } else {
          editableTextBoxes.push({
            normX: line.x,
            normY: line.y,
            normW: Math.max(0.08, Math.min(0.98 - line.x, line.width * 1.08)),
            normH: Math.max(0.035, line.height * 1.22),
            text: line.text,
            fontSizePt: line.fontSizePt,
            fontFamily: mapFontFamilyToPptx(line.fontFamily),
            bold: line.fontWeight === 'bold',
            italic: line.fontStyle === 'italic',
            colorHex6: hexToRgbClean6(sampled.inkHex),
          });
        }
      }

      // Now if `pg.pageDecor` is active, apply the exact frame/margin/grain onto a decorated background canvas!
      let finalBgCanvas = rawCanvas;
      const decorScale =
        pg.pageDecor && pg.pageDecor.backdropStyle !== 'none'
          ? Math.max(0.7, Math.min(1, pg.pageDecor.contentScale || 1))
          : 1;

      if (pg.pageDecor && (decorScale < 0.998 || pg.pageDecor.backdropStyle !== 'none' || pg.pageDecor.textureOverlay !== 'none')) {
        // Re-render decorated blank frame via pdfEngine's applyPageDecorToCanvas indirectly by compositing
        const { applyPageDecorToCanvas } = await import('./pdfEngine');
        applyPageDecorToCanvas(rawCanvas, pg.pageDecor, dpiScale);
        finalBgCanvas = rawCanvas;
      }

      const bgDataUrl = finalBgCanvas.toDataURL('image/png');
      const bgParsed = dataUrlToBytesAndExt(bgDataUrl);
      if (bgParsed) {
        const mediaName = `slide_bg_${slideNum}.${bgParsed.ext}`;
        zip.file(`ppt/media/${mediaName}`, bgParsed.bytes);
        const relId = `rIdMedia${nextMediaRelIdx++}`;
        slideRelsXmlItems.push(
          `<Relationship Id="${relId}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/${mediaName}"/>`
        );
        shapeXmlItems.push(
          buildPptxPicXml(
            nextShapeId++,
            `Fond Slide ${slideNum}`,
            relId,
            boxOffsetX,
            boxOffsetY,
            boxEmuW,
            boxEmuH
          )
        );
      }

      // Account for inner `pageDecor.contentScale` when placing native text boxes
      const innerOffsetX = boxOffsetX + Math.round((boxEmuW * (1 - decorScale)) / 2);
      const innerOffsetY = boxOffsetY + Math.round((boxEmuH * (1 - decorScale)) / 2);
      const innerW = Math.round(boxEmuW * decorScale);
      const innerH = Math.round(boxEmuH * decorScale);

      // Ratio from original PDF points to PowerPoint points (1 PowerPoint pt = 12700 EMU)
      const ptScaleFactor = (innerH / 12700) / Math.max(1, pgH);

      for (let tIdx = 0; tIdx < editableTextBoxes.length; tIdx++) {
        const tb = editableTextBoxes[tIdx];
        const xEmu = innerOffsetX + Math.round(tb.normX * innerW);
        const yEmu = innerOffsetY + Math.round(tb.normY * innerH);
        const wEmu = Math.max(360000, Math.round(tb.normW * innerW));
        const hEmu = Math.max(220000, Math.round(tb.normH * innerH));
        const scaledPt = Math.max(7, Math.min(88, tb.fontSizePt * ptScaleFactor));

        shapeXmlItems.push(
          buildPptxTextShapeXml({
            shapeId: nextShapeId++,
            name: `Texte ${tIdx + 1}`,
            xEmu,
            yEmu,
            wEmu,
            hEmu,
            text: tb.text,
            fontSizeHundredthsPt: Math.round(scaledPt * 100),
            fontFamily: tb.fontFamily,
            bold: tb.bold,
            italic: tb.italic,
            colorHex6: tb.colorHex6,
          })
        );
      }

      // Emit movable user annotations (images, signatures, stamps, free-floating texts)
      for (let aIdx = 0; aIdx < pageAnns.length; aIdx++) {
        const ann = pageAnns[aIdx];
        if (ann.isNativeTextEdit) continue;
        const ax = boxOffsetX + Math.round(ann.x * boxEmuW);
        const ay = boxOffsetY + Math.round(ann.y * boxEmuH);
        const aw = Math.max(250000, Math.round(ann.width * boxEmuW));
        const ah = Math.max(180000, Math.round(ann.height * boxEmuH));

        if ((ann.type === 'text' || ann.type === 'date' || ann.type === 'blur-card') && (ann.text || '').trim()) {
          const fillHex6 =
            ann.type === 'blur-card'
              ? 'F1F5F9'
              : ann.backgroundColor && ann.backgroundColor !== 'transparent'
              ? hexToRgbClean6(ann.backgroundColor, 'FFFFFF')
              : undefined;
          shapeXmlItems.push(
            buildPptxTextShapeXml({
              shapeId: nextShapeId++,
              name: `Zone Kaona ${aIdx + 1}`,
              xEmu: ax,
              yEmu: ay,
              wEmu: aw,
              hEmu: ah,
              text: ann.text || '',
              fontSizeHundredthsPt: Math.round(
                Math.max(8, (ann.fontSize || 14) * ((boxEmuH / 12700) / Math.max(1, pgH))) * 100
              ),
              fontFamily: mapFontFamilyToPptx(ann.fontFamily),
              bold: ann.fontWeight === 'bold',
              italic: ann.fontStyle === 'italic',
              colorHex6: hexToRgbClean6(ann.color),
              fillHex6,
              fillAlphaPct: ann.type === 'blur-card' ? 78 : undefined,
            })
          );
        } else if (ann.imageDataUrl) {
          const parsedImg = dataUrlToBytesAndExt(ann.imageDataUrl);
          if (parsedImg) {
            const mediaName = `ann_${slideNum}_${aIdx + 1}.${parsedImg.ext}`;
            zip.file(`ppt/media/${mediaName}`, parsedImg.bytes);
            const relId = `rIdMedia${nextMediaRelIdx++}`;
            slideRelsXmlItems.push(
              `<Relationship Id="${relId}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/${mediaName}"/>`
            );
            shapeXmlItems.push(
              buildPptxPicXml(nextShapeId++, `Image ${aIdx + 1}`, relId, ax, ay, aw, ah)
            );
          }
        }
      }
    } else {
      // Visual-Fidelity mode: embed pre-rendered HD slide canvas + movable Kaona text annotations
      const vCanvas = visualSlideCanvases[i];
      if (vCanvas) {
        const parsedBg = dataUrlToBytesAndExt(vCanvas.toDataURL('image/png'));
        if (parsedBg) {
          const mediaName = `slide_hd_${slideNum}.${parsedBg.ext}`;
          zip.file(`ppt/media/${mediaName}`, parsedBg.bytes);
          const relId = `rIdMedia${nextMediaRelIdx++}`;
          slideRelsXmlItems.push(
            `<Relationship Id="${relId}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="../media/${mediaName}"/>`
          );
          shapeXmlItems.push(
            buildPptxPicXml(
              nextShapeId++,
              `Slide HD ${slideNum}`,
              relId,
              boxOffsetX,
              boxOffsetY,
              boxEmuW,
              boxEmuH
            )
          );
        }
      }

      for (let aIdx = 0; aIdx < pageAnns.length; aIdx++) {
        const ann = pageAnns[aIdx];
        if ((ann.type === 'text' || ann.type === 'date') && !ann.isNativeTextEdit && (ann.text || '').trim()) {
          const ax = boxOffsetX + Math.round(ann.x * boxEmuW);
          const ay = boxOffsetY + Math.round(ann.y * boxEmuH);
          const aw = Math.max(300000, Math.round(ann.width * boxEmuW));
          const ah = Math.max(200000, Math.round(ann.height * boxEmuH));
          shapeXmlItems.push(
            buildPptxTextShapeXml({
              shapeId: nextShapeId++,
              name: `Annotation ${aIdx + 1}`,
              xEmu: ax,
              yEmu: ay,
              wEmu: aw,
              hEmu: ah,
              text: ann.text || '',
              fontSizeHundredthsPt: Math.round(
                Math.max(8, (ann.fontSize || 14) * ((boxEmuH / 12700) / Math.max(1, pgH))) * 100
              ),
              fontFamily: mapFontFamilyToPptx(ann.fontFamily),
              bold: ann.fontWeight === 'bold',
              italic: ann.fontStyle === 'italic',
              colorHex6: hexToRgbClean6(ann.color),
            })
          );
        }
      }
    }

    // Speaker notes (from Keynote/PPTX deckState if available)
    const noteText = includeSpeakerNotes ? deckState?.slideNotes?.[pg.id]?.trim() : '';
    if (noteText) {
      hasAnyNotes = true;
      slideRelsXmlItems.push(
        `<Relationship Id="rIdNotes" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/notesSlide" Target="../notesSlides/notesSlide${slideNum}.xml"/>`
      );
      notesOverrideEntries.push(
        `<Override PartName="/ppt/notesSlides/notesSlide${slideNum}.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.notesSlide+xml"/>`
      );
      zip.file(
        `ppt/notesSlides/notesSlide${slideNum}.xml`,
        buildNotesSlideXml(noteText)
      );
      zip.file(
        `ppt/notesSlides/_rels/notesSlide${slideNum}.xml.rels`,
        `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/notesMaster" Target="../notesMasters/notesMaster1.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="../slides/slide${slideNum}.xml"/>
</Relationships>`
      );
    }

    const slideXml = `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:sld xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">
  <p:cSld>
    <p:spTree>
      <p:nvGrpSpPr>
        <p:cNvPr id="1" name=""/>
        <p:cNvGrpSpPr/>
        <p:nvPr/>
      </p:nvGrpSpPr>
      <p:grpSpPr>
        <a:xfrm>
          <a:off x="0" y="0"/>
          <a:ext cx="0" cy="0"/>
          <a:chOff x="0" y="0"/>
          <a:chExt cx="0" cy="0"/>
        </a:xfrm>
      </p:grpSpPr>
      ${shapeXmlItems.join('\n      ')}
    </p:spTree>
  </p:cSld>
  <p:clrMapOvr>
    <a:masterClrMapping/>
  </p:clrMapOvr>
</p:sld>`;

    zip.file(`ppt/slides/slide${slideNum}.xml`, slideXml);
    zip.file(
      `ppt/slides/_rels/slide${slideNum}.xml.rels`,
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  ${slideRelsXmlItems.join('\n  ')}
</Relationships>`
    );

    slideOverrideEntries.push(
      `<Override PartName="/ppt/slides/slide${slideNum}.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slide+xml"/>`
    );
    presSlideRels.push(
      `<Relationship Id="rIdSlide${slideNum}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slide" Target="slides/slide${slideNum}.xml"/>`
    );
    presSlideIds.push(`<p:sldId id="${255 + slideNum}" r:id="rIdSlide${slideNum}"/>`);
  }

  if (hasAnyNotes) {
    zip.file('ppt/notesMasters/notesMaster1.xml', buildNotesMasterXml());
    zip.file(
      'ppt/notesMasters/_rels/notesMaster1.xml.rels',
      `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/theme" Target="../theme/theme1.xml"/>
</Relationships>`
    );
  }

  // Package-level relationships & Content Types
  zip.file(
    '[Content_Types].xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Default Extension="png" ContentType="image/png"/>
  <Default Extension="jpeg" ContentType="image/jpeg"/>
  <Override PartName="/ppt/presentation.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.presentation.main+xml"/>
  <Override PartName="/ppt/slideMasters/slideMaster1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideMaster+xml"/>
  <Override PartName="/ppt/slideLayouts/slideLayout1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.slideLayout+xml"/>
  <Override PartName="/ppt/theme/theme1.xml" ContentType="application/vnd.openxmlformats-officedocument.theme+xml"/>
  <Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>
  <Override PartName="/docProps/app.xml" ContentType="application/vnd.openxmlformats-officedocument.extended-properties+xml"/>
  ${hasAnyNotes ? '<Override PartName="/ppt/notesMasters/notesMaster1.xml" ContentType="application/vnd.openxmlformats-officedocument.presentationml.notesMaster+xml"/>' : ''}
  ${slideOverrideEntries.join('\n  ')}
  ${notesOverrideEntries.join('\n  ')}
</Types>`
  );

  zip.file(
    '_rels/.rels',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="ppt/presentation.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>
  <Relationship Id="rId3" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/extended-properties" Target="docProps/app.xml"/>
</Relationships>`
  );

  const nowIso = new Date().toISOString();
  zip.file(
    'docProps/core.xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">
  <dc:title>${xmlEscape(metadata.title || 'Présentation Kaona Files')}</dc:title>
  <dc:creator>${xmlEscape(metadata.author || 'Kaona Files Studio')}</dc:creator>
  <cp:lastModifiedBy>Kaona Files v2.0</cp:lastModifiedBy>
  <dcterms:created xsi:type="dcterms:W3CDTF">${nowIso}</dcterms:created>
  <dcterms:modified xsi:type="dcterms:W3CDTF">${nowIso}</dcterms:modified>
</cp:coreProperties>`
  );

  zip.file(
    'docProps/app.xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Properties xmlns="http://schemas.openxmlformats.org/officeDocument/2006/extended-properties" xmlns:vt="http://schemas.openxmlformats.org/officeDocument/2006/docPropsVTypes">
  <Application>Kaona Files Studio</Application>
  <Slides>${pages.length}</Slides>
  <Notes>${notesOverrideEntries.length}</Notes>
  <Company>Kaona</Company>
  <AppVersion>2.0000</AppVersion>
</Properties>`
  );

  zip.file(
    'ppt/presentation.xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:presentation xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" saveSubsetFonts="1">
  <p:sldMasterIdLst>
    <p:sldMasterId id="2147483648" r:id="rIdMaster1"/>
  </p:sldMasterIdLst>
  ${hasAnyNotes ? '<p:notesMasterIdLst><p:notesMasterId r:id="rIdNotesMaster1"/></p:notesMasterIdLst>' : ''}
  <p:sldIdLst>
    ${presSlideIds.join('\n    ')}
  </p:sldIdLst>
  <p:sldSz cx="${slideEmuW}" cy="${slideEmuH}"/>
  <p:notesSz cx="6858000" cy="9144000"/>
</p:presentation>`
  );

  zip.file(
    'ppt/_rels/presentation.xml.rels',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rIdMaster1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideMaster" Target="slideMasters/slideMaster1.xml"/>
  <Relationship Id="rIdTheme1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/theme" Target="theme/theme1.xml"/>
  ${hasAnyNotes ? '<Relationship Id="rIdNotesMaster1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/notesMaster" Target="notesMasters/notesMaster1.xml"/>' : ''}
  ${presSlideRels.join('\n  ')}
</Relationships>`
  );

  zip.file('ppt/slideMasters/slideMaster1.xml', buildSlideMasterXml());
  zip.file(
    'ppt/slideMasters/_rels/slideMaster1.xml.rels',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideLayout" Target="../slideLayouts/slideLayout1.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/theme" Target="../theme/theme1.xml"/>
</Relationships>`
  );

  zip.file('ppt/slideLayouts/slideLayout1.xml', buildSlideLayoutXml());
  zip.file(
    'ppt/slideLayouts/_rels/slideLayout1.xml.rels',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/slideMaster" Target="../slideMasters/slideMaster1.xml"/>
</Relationships>`
  );

  zip.file('ppt/theme/theme1.xml', buildThemeXml());

  onProgress?.(95, 'Compression de l’archive OpenXML (.pptx)…');
  const outBytes = await zip.generateAsync({
    type: 'uint8array',
    compression: 'DEFLATE',
    compressionOptions: { level: 6 },
  });
  onProgress?.(100, 'Présentation .pptx prête !');
  return outBytes;
}

function buildPptxPicXml(
  shapeId: number,
  name: string,
  relId: string,
  x: number,
  y: number,
  cx: number,
  cy: number
): string {
  return `<p:pic>
        <p:nvPicPr>
          <p:cNvPr id="${shapeId}" name="${xmlEscape(name)}"/>
          <p:cNvPicPr>
            <a:picLocks noChangeAspect="1"/>
          </p:cNvPicPr>
          <p:nvPr/>
        </p:nvPicPr>
        <p:blipFill>
          <a:blip r:embed="${relId}"/>
          <a:stretch>
            <a:fillRect/>
          </a:stretch>
        </p:blipFill>
        <p:spPr>
          <a:xfrm>
            <a:off x="${x}" y="${y}"/>
            <a:ext cx="${cx}" cy="${cy}"/>
          </a:xfrm>
          <a:prstGeom prst="rect">
            <a:avLst/>
          </a:prstGeom>
        </p:spPr>
      </p:pic>`;
}

function buildPptxTextShapeXml(opts: {
  shapeId: number;
  name: string;
  xEmu: number;
  yEmu: number;
  wEmu: number;
  hEmu: number;
  text: string;
  fontSizeHundredthsPt: number;
  fontFamily: string;
  bold: boolean;
  italic: boolean;
  colorHex6: string;
  fillHex6?: string;
  fillAlphaPct?: number;
}): string {
  const paras = opts.text.split(/\r?\n/).map((line) => {
    return `<a:p>
            <a:r>
              <a:rPr lang="fr-FR" sz="${opts.fontSizeHundredthsPt}" b="${opts.bold ? '1' : '0'}" i="${opts.italic ? '1' : '0'}" dirty="0">
                <a:solidFill>
                  <a:srgbClr val="${opts.colorHex6}"/>
                </a:solidFill>
                <a:latin typeface="${xmlEscape(opts.fontFamily)}"/>
              </a:rPr>
              <a:t>${xmlEscape(line)}</a:t>
            </a:r>
          </a:p>`;
  });

  const fillXml = opts.fillHex6
    ? `<a:solidFill><a:srgbClr val="${opts.fillHex6}">${
        opts.fillAlphaPct
          ? `<a:alpha val="${Math.round(opts.fillAlphaPct * 1000)}"/>`
          : ''
      }</a:srgbClr></a:solidFill>`
    : `<a:noFill/>`;

  return `<p:sp>
        <p:nvSpPr>
          <p:cNvPr id="${opts.shapeId}" name="${xmlEscape(opts.name)}"/>
          <p:cNvSpPr txBox="1"/>
          <p:nvPr/>
        </p:nvSpPr>
        <p:spPr>
          <a:xfrm>
            <a:off x="${opts.xEmu}" y="${opts.yEmu}"/>
            <a:ext cx="${opts.wEmu}" cy="${opts.hEmu}"/>
          </a:xfrm>
          <a:prstGeom prst="roundRect">
            <a:avLst/>
          </a:prstGeom>
          ${fillXml}
        </p:spPr>
        <p:txBody>
          <a:bodyPr wrap="square" rtlCol="0" lIns="36000" tIns="18000" rIns="36000" bIns="18000"/>
          <a:lstStyle/>
          ${paras.join('\n          ')}
        </p:txBody>
      </p:sp>`;
}

function buildSlideMasterXml(): string {
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:sldMaster xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">
  <p:cSld>
    <p:bg>
      <p:bgRef idx="1001">
        <a:schemeClr val="bg1"/>
      </p:bgRef>
    </p:bg>
    <p:spTree>
      <p:nvGrpSpPr>
        <p:cNvPr id="1" name=""/>
        <p:cNvGrpSpPr/>
        <p:nvPr/>
      </p:nvGrpSpPr>
      <p:grpSpPr>
        <a:xfrm>
          <a:off x="0" y="0"/>
          <a:ext cx="0" cy="0"/>
          <a:chOff x="0" y="0"/>
          <a:chExt cx="0" cy="0"/>
        </a:xfrm>
      </p:grpSpPr>
    </p:spTree>
  </p:cSld>
  <p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/>
  <p:sldLayoutIdLst>
    <p:sldLayoutId id="2147483649" r:id="rId1"/>
  </p:sldLayoutIdLst>
</p:sldMaster>`;
}

function buildSlideLayoutXml(): string {
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:sldLayout xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main" type="blank" preserve="1">
  <p:cSld name="Blank">
    <p:spTree>
      <p:nvGrpSpPr>
        <p:cNvPr id="1" name=""/>
        <p:cNvGrpSpPr/>
        <p:nvPr/>
      </p:nvGrpSpPr>
      <p:grpSpPr>
        <a:xfrm>
          <a:off x="0" y="0"/>
          <a:ext cx="0" cy="0"/>
          <a:chOff x="0" y="0"/>
          <a:chExt cx="0" cy="0"/>
        </a:xfrm>
      </p:grpSpPr>
    </p:spTree>
  </p:cSld>
  <p:clrMapOvr>
    <a:masterClrMapping/>
  </p:clrMapOvr>
</p:sldLayout>`;
}

function buildNotesMasterXml(): string {
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:notesMaster xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">
  <p:cSld>
    <p:spTree>
      <p:nvGrpSpPr>
        <p:cNvPr id="1" name=""/>
        <p:cNvGrpSpPr/>
        <p:nvPr/>
      </p:nvGrpSpPr>
      <p:grpSpPr>
        <a:xfrm>
          <a:off x="0" y="0"/>
          <a:ext cx="0" cy="0"/>
          <a:chOff x="0" y="0"/>
          <a:chExt cx="0" cy="0"/>
        </a:xfrm>
      </p:grpSpPr>
    </p:spTree>
  </p:cSld>
  <p:clrMap bg1="lt1" tx1="dk1" bg2="lt2" tx2="dk2" accent1="accent1" accent2="accent2" accent3="accent3" accent4="accent4" accent5="accent5" accent6="accent6" hlink="hlink" folHlink="folHlink"/>
</p:notesMaster>`;
}

function buildNotesSlideXml(noteText: string): string {
  const paras = noteText
    .split(/\r?\n/)
    .map(
      (line) =>
        `<a:p><a:r><a:rPr lang="fr-FR" sz="1200"/><a:t>${xmlEscape(line)}</a:t></a:r></a:p>`
    )
    .join('\n          ');
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<p:notes xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:p="http://schemas.openxmlformats.org/presentationml/2006/main">
  <p:cSld>
    <p:spTree>
      <p:nvGrpSpPr>
        <p:cNvPr id="1" name=""/>
        <p:cNvGrpSpPr/>
        <p:nvPr/>
      </p:nvGrpSpPr>
      <p:grpSpPr>
        <a:xfrm>
          <a:off x="0" y="0"/>
          <a:ext cx="0" cy="0"/>
          <a:chOff x="0" y="0"/>
          <a:chExt cx="0" cy="0"/>
        </a:xfrm>
      </p:grpSpPr>
      <p:sp>
        <p:nvSpPr>
          <p:cNvPr id="2" name="Notes Placeholder"/>
          <p:cNvSpPr/>
          <p:nvPr>
            <p:ph type="body" idx="1"/>
          </p:nvPr>
        </p:nvSpPr>
        <p:spPr>
          <a:xfrm>
            <a:off x="685800" y="4572000"/>
            <a:ext cx="5486400" cy="4114800"/>
          </a:xfrm>
        </p:spPr>
        <p:txBody>
          <a:bodyPr/>
          <a:lstStyle/>
          ${paras}
        </p:txBody>
      </p:sp>
    </p:spTree>
  </p:cSld>
  <p:clrMapOvr>
    <a:masterClrMapping/>
  </p:clrMapOvr>
</p:notes>`;
}

function buildThemeXml(): string {
  return `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<a:theme xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" name="Kaona Studio Theme">
  <a:themeElements>
    <a:clrScheme name="Kaona">
      <a:dk1><a:srgbClr val="0F172A"/></a:dk1>
      <a:lt1><a:srgbClr val="FFFFFF"/></a:lt1>
      <a:dk2><a:srgbClr val="1E293B"/></a:dk2>
      <a:lt2><a:srgbClr val="F8FAFC"/></a:lt2>
      <a:accent1><a:srgbClr val="6366F1"/></a:accent1>
      <a:accent2><a:srgbClr val="8B5CF6"/></a:accent2>
      <a:accent3><a:srgbClr val="10B981"/></a:accent3>
      <a:accent4><a:srgbClr val="F59E0B"/></a:accent4>
      <a:accent5><a:srgbClr val="EC4899"/></a:accent5>
      <a:accent6><a:srgbClr val="06B6D4"/></a:accent6>
      <a:hlink><a:srgbClr val="4F46E5"/></a:hlink>
      <a:folHlink><a:srgbClr val="7C3AED"/></a:folHlink>
    </a:clrScheme>
    <a:fontScheme name="KaonaFonts">
      <a:majorFont>
        <a:latin typeface="Segoe UI"/>
        <a:ea typeface=""/>
        <a:cs typeface=""/>
      </a:majorFont>
      <a:minorFont>
        <a:latin typeface="Segoe UI"/>
        <a:ea typeface=""/>
        <a:cs typeface=""/>
      </a:minorFont>
    </a:fontScheme>
    <a:fmtScheme name="KaonaFmt">
      <a:fillStyleLst>
        <a:solidFill><a:schemeClr val="phClr"/></a:solidFill>
        <a:solidFill><a:schemeClr val="phClr"/></a:solidFill>
        <a:solidFill><a:schemeClr val="phClr"/></a:solidFill>
      </a:fillStyleLst>
      <a:lnStyleLst>
        <a:ln w="9525"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln>
        <a:ln w="19050"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln>
        <a:ln w="25400"><a:solidFill><a:schemeClr val="phClr"/></a:solidFill></a:ln>
      </a:lnStyleLst>
      <a:effectStyleLst>
        <a:effectStyle><a:effectLst/></a:effectStyle>
        <a:effectStyle><a:effectLst/></a:effectStyle>
        <a:effectStyle><a:effectLst/></a:effectStyle>
      </a:effectStyleLst>
      <a:bgFillStyleLst>
        <a:solidFill><a:schemeClr val="phClr"/></a:solidFill>
        <a:solidFill><a:schemeClr val="phClr"/></a:solidFill>
        <a:solidFill><a:schemeClr val="phClr"/></a:solidFill>
      </a:bgFillStyleLst>
    </a:fmtScheme>
  </a:themeElements>
</a:theme>`;
}

/**
 * Encodes a presentation / PDF deck into a smooth animated `.webm` video capsule
 * using HTMLCanvasElement.captureStream + MediaRecorder (VP9/VP8 high bitrate).
 */
export async function exportWorkspaceToWebmVideo(params: {
  slideCanvases: HTMLCanvasElement[];
  options: VideoExportOptions;
}): Promise<{ bytes: Uint8Array; mimeType: string; durationSec: number }> {
  const { slideCanvases, options } = params;
  const {
    transition,
    slideDurationSec,
    transitionDurationSec,
    resolution,
    fps,
    ambientBackdrop,
    includeMicrophoneAudio = false,
    signal,
    onProgress,
  } = options;

  if (slideCanvases.length === 0) {
    throw new Error('Aucune slide à encoder en vidéo.');
  }

  let stageW = 1920;
  let stageH = 1080;
  if (resolution === '720p') {
    stageW = 1280;
    stageH = 720;
  } else if (resolution === 'native-aspect') {
    const first = slideCanvases[0];
    const ratio = first.width / Math.max(1, first.height);
    if (ratio >= 1) {
      stageW = 1600;
      stageH = Math.max(600, Math.round(1600 / ratio));
      if (stageH % 2 !== 0) stageH += 1;
    } else {
      stageH = 1440;
      stageW = Math.max(600, Math.round(1440 * ratio));
      if (stageW % 2 !== 0) stageW += 1;
    }
  }

  const recordCanvas = document.createElement('canvas');
  recordCanvas.width = stageW;
  recordCanvas.height = stageH;
  const ctx = recordCanvas.getContext('2d')!;

  const canvasStream = recordCanvas.captureStream(fps);
  let micStream: MediaStream | null = null;

  if (includeMicrophoneAudio && navigator.mediaDevices?.getUserMedia) {
    try {
      micStream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
      for (const audioTrack of micStream.getAudioTracks()) {
        canvasStream.addTrack(audioTrack);
      }
    } catch {
      // Fallback silently to video-only if mic denied or absent
    }
  }

  const candidateTypes = [
    'video/webm;codecs=vp9,opus',
    'video/webm;codecs=vp9',
    'video/webm;codecs=vp8,opus',
    'video/webm;codecs=vp8',
    'video/webm',
  ];
  const chosenMime =
    candidateTypes.find((t) => MediaRecorder.isTypeSupported(t)) || 'video/webm';

  const bitrate = resolution === '1080p' ? 8_000_000 : 4_500_000;
  const recorder = new MediaRecorder(canvasStream, {
    mimeType: chosenMime,
    videoBitsPerSecond: bitrate,
  });

  const chunks: BlobPart[] = [];
  recorder.ondataavailable = (ev) => {
    if (ev.data && ev.data.size > 0) {
      chunks.push(ev.data);
    }
  };

  const stopPromise = new Promise<Blob>((resolve, reject) => {
    recorder.onstop = () => {
      resolve(new Blob(chunks, { type: 'video/webm' }));
    };
    recorder.onerror = (err) => {
      reject(err);
    };
  });

  const effTransitionSec =
    transition === 'none' || slideCanvases.length <= 1
      ? 0
      : Math.min(slideDurationSec * 0.6, Math.max(0.25, transitionDurationSec));
  const holdOnlySec = Math.max(0.5, slideDurationSec - effTransitionSec);
  const totalDurationSec =
    slideCanvases.length * holdOnlySec +
    Math.max(0, slideCanvases.length - 1) * effTransitionSec +
    0.35; // brief tail hold on final slide

  // Draw initial frame before starting recorder
  renderSlideVideoFrame(
    ctx,
    stageW,
    stageH,
    slideCanvases[0],
    slideCanvases[1] || null,
    0,
    0,
    transition,
    ambientBackdrop
  );

  recorder.start(200);
  const startPerf = performance.now();
  const frameIntervalMs = 1000 / fps;

  try {
    while (true) {
      if (signal?.aborted) {
        recorder.stop();
        throw new Error('Export vidéo annulé.');
      }

      const elapsedSec = (performance.now() - startPerf) / 1000;
      if (elapsedSec >= totalDurationSec) {
        break;
      }

      // Map `elapsedSec` to slide index + holdProgress + transitionProgress
      const segmentSec = holdOnlySec + effTransitionSec;
      const rawIdx =
        segmentSec > 0
          ? Math.min(slideCanvases.length - 1, Math.floor(elapsedSec / segmentSec))
          : 0;
      const localSec = elapsedSec - rawIdx * segmentSec;
      const isLastSlide = rawIdx >= slideCanvases.length - 1;

      let holdProg = 0;
      let transProg = 0;

      if (isLastSlide || effTransitionSec <= 0) {
        holdProg = Math.min(1, localSec / Math.max(0.1, slideDurationSec));
        transProg = 0;
      } else if (localSec <= holdOnlySec) {
        holdProg = localSec / Math.max(0.1, holdOnlySec);
        transProg = 0;
      } else {
        holdProg = 1;
        transProg = Math.min(1, (localSec - holdOnlySec) / effTransitionSec);
      }

      renderSlideVideoFrame(
        ctx,
        stageW,
        stageH,
        slideCanvases[rawIdx],
        !isLastSlide ? slideCanvases[rawIdx + 1] : null,
        holdProg,
        transProg,
        transition,
        ambientBackdrop
      );

      const pct = Math.min(99, Math.round((elapsedSec / totalDurationSec) * 100));
      onProgress?.(pct, rawIdx, recordCanvas);

      await new Promise((r) => setTimeout(r, frameIntervalMs));
    }

    recorder.stop();
    const videoBlob = await stopPromise;
    const ab = await videoBlob.arrayBuffer();
    return {
      bytes: new Uint8Array(ab),
      mimeType: 'video/webm',
      durationSec: Math.round(totalDurationSec * 10) / 10,
    };
  } finally {
    if (micStream) {
      for (const tr of micStream.getTracks()) tr.stop();
    }
    for (const tr of canvasStream.getTracks()) tr.stop();
  }
}
