import type { LoadedSourceDoc, PageDescriptor } from '../types/pdf';
import { getPdfjsProxy } from './pdfEngine';

export interface NativePdfLinkBox {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
  externalUrl?: string;
  targetSourcePageIndex?: number;
  tooltip: string;
}

export interface NativePdfCommentItem {
  id: string;
  x: number;
  y: number;
  width: number;
  height: number;
  subtype: string;
  author: string;
  contents: string;
  createdAt?: string;
  colorHex: string;
}

export interface InlineAcroFormWidgetBox {
  id: string;
  fieldName: string;
  label: string;
  tooltip: string;
  fieldType: 'text' | 'multiline' | 'checkbox' | 'dropdown';
  x: number;
  y: number;
  width: number;
  height: number;
  value: string | boolean;
  defaultValue: string | boolean;
  options?: string[];
  readOnly?: boolean;
}

export interface PageInteractiveNativeData {
  links: NativePdfLinkBox[];
  comments: NativePdfCommentItem[];
  formWidgets: InlineAcroFormWidgetBox[];
}

function mapRectThroughCropBox(
  nx: number,
  ny: number,
  nw: number,
  nh: number,
  page: PageDescriptor
): { x: number; y: number; width: number; height: number } | null {
  let x = nx;
  let y = ny;
  let w = nw;
  let h = nh;

  // Apply pageDecor contentScale inset if active
  if (page.pageDecor && page.pageDecor.backdropStyle !== 'none') {
    const s = Math.max(0.7, Math.min(1, page.pageDecor.contentScale || 1));
    if (s < 0.999) {
      const margin = (1 - s) / 2;
      x = margin + x * s;
      y = margin + y * s;
      w = w * s;
      h = h * s;
    }
  }

  if (page.cropBox) {
    const cb = page.cropBox;
    x = (x - cb.x) / Math.max(0.01, cb.width);
    y = (y - cb.y) / Math.max(0.01, cb.height);
    w = w / Math.max(0.01, cb.width);
    h = h / Math.max(0.01, cb.height);
  }

  if (x + w <= 0.002 || y + h <= 0.002 || x >= 0.998 || y >= 0.998) {
    return null;
  }

  const clampedX = Math.max(0, Math.min(0.99, x));
  const clampedY = Math.max(0, Math.min(0.99, y));
  const clampedW = Math.max(0.012, Math.min(1 - clampedX, w));
  const clampedH = Math.max(0.012, Math.min(1 - clampedY, h));

  return { x: clampedX, y: clampedY, width: clampedW, height: clampedH };
}

/**
 * Extracts clickable links (external URLs + internal page jumps),
 * existing Acrobat/Preview sticky-note comments, and exact inline AcroForm widget boxes
 * for a single PDF page.
 */
export async function extractPageInteractiveNativeData(
  sourceDoc: LoadedSourceDoc | undefined,
  page: PageDescriptor
): Promise<PageInteractiveNativeData> {
  if (!sourceDoc) {
    return { links: [], comments: [], formWidgets: [] };
  }

  try {
    const pdfProxy = await getPdfjsProxy(sourceDoc);
    const pageNum = page.sourcePageIndex + 1;
    if (pageNum < 1 || pageNum > pdfProxy.numPages) {
      return { links: [], comments: [], formWidgets: [] };
    }

    const pdfPage = await pdfProxy.getPage(pageNum);
    const totalRotation = (((pdfPage.rotate || 0) + (page.rotation || 0)) % 360 + 360) % 360;
    const viewport = pdfPage.getViewport({ scale: 1, rotation: totalRotation });
    const vpW = Math.max(1, viewport.width);
    const vpH = Math.max(1, viewport.height);

    const rawAnnots = await pdfPage.getAnnotations({ intent: 'display' });
    const links: NativePdfLinkBox[] = [];
    const comments: NativePdfCommentItem[] = [];
    const formWidgets: InlineAcroFormWidgetBox[] = [];

    for (let i = 0; i < rawAnnots.length; i++) {
      const a = rawAnnots[i] as Record<string, unknown>;
      const rect = a.rect as number[] | undefined;
      if (!Array.isArray(rect) || rect.length < 4) continue;

      const vpRect = viewport.convertToViewportRectangle(rect);
      const minX = Math.min(vpRect[0], vpRect[2]) / vpW;
      const maxX = Math.max(vpRect[0], vpRect[2]) / vpW;
      const minY = Math.min(vpRect[1], vpRect[3]) / vpH;
      const maxY = Math.max(vpRect[1], vpRect[3]) / vpH;

      const mapped = mapRectThroughCropBox(
        minX,
        minY,
        maxX - minX,
        maxY - minY,
        page
      );
      if (!mapped) continue;

      const subtype = String(a.subtype || '');

      // 1. Clickable Hyperlinks & Internal TOC Destinations
      if (subtype === 'Link') {
        const extUrl =
          typeof a.url === 'string' && a.url.trim()
            ? a.url.trim()
            : typeof a.unsafeUrl === 'string' && /^(https?:\/\/|mailto:|tel:)/i.test(a.unsafeUrl.trim())
            ? a.unsafeUrl.trim()
            : undefined;

        let targetSourcePageIndex: number | undefined;
        if (!extUrl && a.dest) {
          try {
            let destArray: unknown = a.dest;
            if (typeof destArray === 'string') {
              destArray = await pdfProxy.getDestination(destArray);
            }
            if (Array.isArray(destArray) && destArray[0]) {
              const resolvedIdx = await pdfProxy.getPageIndex(
                destArray[0] as Parameters<typeof pdfProxy.getPageIndex>[0]
              );
              if (typeof resolvedIdx === 'number' && resolvedIdx >= 0) {
                targetSourcePageIndex = resolvedIdx;
              }
            }
          } catch {
            // destination resolution optional
          }
        }

        if (extUrl || targetSourcePageIndex !== undefined) {
          links.push({
            id: `nlink_${page.id}_${i}`,
            ...mapped,
            externalUrl: extUrl,
            targetSourcePageIndex,
            tooltip: extUrl
              ? `Ouvrir le lien : ${extUrl}`
              : `Aller à la page ${(targetSourcePageIndex ?? 0) + 1} du document`,
          });
        }
        continue;
      }

      // 2. Interactive AcroForm Widgets directly on the page
      if (subtype === 'Widget') {
        const fieldName = String(a.fieldName || '').trim();
        const rawFieldType = String(a.fieldType || '');
        if (!fieldName || rawFieldType === 'Sig' || a.pushButton) continue;

        const readOnly = Boolean(a.readOnly);
        const altLabel =
          String(a.alternativeText || '').trim() ||
          fieldName.replace(/[_.-]+/g, ' ').trim();

        if (rawFieldType === 'Tx') {
          const isMulti = Boolean(a.multiLine);
          const initVal = typeof a.fieldValue === 'string' ? a.fieldValue : '';
          formWidgets.push({
            id: `nwidget_${page.id}_${i}_${fieldName}`,
            fieldName,
            label: altLabel,
            tooltip: altLabel,
            fieldType: isMulti ? 'multiline' : 'text',
            ...mapped,
            value: initVal,
            defaultValue: initVal,
            readOnly,
          });
        } else if (rawFieldType === 'Btn' && a.checkBox) {
          const val = a.fieldValue;
          const isChecked =
            Boolean(val) && String(val).toLowerCase() !== 'off' && String(val) !== 'false';
          formWidgets.push({
            id: `nwidget_${page.id}_${i}_${fieldName}`,
            fieldName,
            label: altLabel,
            tooltip: altLabel,
            fieldType: 'checkbox',
            ...mapped,
            value: isChecked,
            defaultValue: isChecked,
            readOnly,
          });
        } else if (rawFieldType === 'Ch') {
          const rawOpts = Array.isArray(a.options) ? a.options : [];
          const options = rawOpts
            .map((o: Record<string, unknown>) =>
              String(o?.displayValue ?? o?.exportValue ?? '').trim()
            )
            .filter(Boolean);
          const fv = Array.isArray(a.fieldValue) ? a.fieldValue[0] : a.fieldValue;
          const initDrop = typeof fv === 'string' ? fv : '';
          formWidgets.push({
            id: `nwidget_${page.id}_${i}_${fieldName}`,
            fieldName,
            label: altLabel,
            tooltip: altLabel,
            fieldType: 'dropdown',
            ...mapped,
            value: initDrop,
            defaultValue: initDrop,
            options,
            readOnly,
          });
        }
        continue;
      }

      // 3. Existing PDF Sticky Notes / Review Comments (Acrobat / macOS Preview)
      if (
        subtype === 'Text' ||
        subtype === 'FreeText' ||
        subtype === 'Highlight' ||
        subtype === 'Underline' ||
        subtype === 'StrikeOut'
      ) {
        const contentsObj = a.contentsObj as { str?: string } | undefined;
        const titleObj = a.titleObj as { str?: string } | undefined;
        const contents = String(contentsObj?.str ?? a.contents ?? '').trim();
        if (!contents) continue;
        // Ignore internal Kaona crypto seal markers if any
        if (contents.includes('KAONA_CRYPTO_SEAL')) continue;

        const author = String(titleObj?.str ?? a.title ?? 'Relecteur PDF').trim() || 'Relecteur PDF';
        let colorHex = '#f59e0b';
        if (Array.isArray(a.color) && a.color.length >= 3) {
          const r = Math.max(0, Math.min(255, Number(a.color[0]) || 245));
          const g = Math.max(0, Math.min(255, Number(a.color[1]) || 158));
          const b = Math.max(0, Math.min(255, Number(a.color[2]) || 11));
          colorHex = `#${r.toString(16).padStart(2, '0')}${g
            .toString(16)
            .padStart(2, '0')}${b.toString(16).padStart(2, '0')}`;
        }

        comments.push({
          id: `ncomment_${page.id}_${i}`,
          ...mapped,
          subtype,
          author,
          contents,
          colorHex,
        });
      }
    }

    return { links, comments, formWidgets };
  } catch {
    return { links: [], comments: [], formWidgets: [] };
  }
}

/**
 * Computes physical real-world measurement string between two normalized points on a PDF page.
 * PDF standard: 1 point = 1/72 inch = 0.35277778 mm.
 */
export function computePhysicalMeasurementLabel(
  p1OrOptions:
    | { x: number; y: number }
    | {
        p1: { x: number; y: number };
        p2: { x: number; y: number };
        pageWidthPts: number;
        pageHeightPts: number;
        scaleRatio?: number;
        unit?: 'mm' | 'cm' | 'm' | 'in';
      },
  p2Arg?: { x: number; y: number },
  pageWidthPtsArg?: number,
  pageHeightPtsArg?: number,
  unitArg?: 'mm' | 'cm' | 'm' | 'in',
  scaleRatioArg?: number
): { formatted: string; value: number; distanceMm: number; angleDeg: number } {
  const isObj = 'p1' in p1OrOptions;
  const p1 = isObj ? p1OrOptions.p1 : p1OrOptions;
  const p2 = isObj ? p1OrOptions.p2 : p2Arg || p1;
  const pageWidthPts = isObj ? p1OrOptions.pageWidthPts : pageWidthPtsArg || 595.28;
  const pageHeightPts = isObj ? p1OrOptions.pageHeightPts : pageHeightPtsArg || 841.89;
  const unit = isObj ? p1OrOptions.unit || 'mm' : unitArg || 'cm';
  const scaleRatio = isObj ? p1OrOptions.scaleRatio ?? 1 : scaleRatioArg ?? 1;

  const dxPts = (p2.x - p1.x) * pageWidthPts;
  const dyPts = (p2.y - p1.y) * pageHeightPts;
  const distPts = Math.hypot(dxPts, dyPts);

  const MM_PER_PT = 25.4 / 72;
  const rawMm = distPts * MM_PER_PT;
  const scaledMm = rawMm * Math.max(0.0001, scaleRatio);
  const angleDeg = Math.round((Math.atan2(dyPts, dxPts) * 180) / Math.PI);

  let formatted = '';
  let value = scaledMm;
  if (unit === 'cm') {
    value = scaledMm / 10;
    formatted = `${value.toFixed(2)} cm`;
  } else if (unit === 'm') {
    value = scaledMm / 1000;
    formatted = `${value.toFixed(2)} m`;
  } else if (unit === 'in') {
    value = scaledMm / 25.4;
    formatted = `${value.toFixed(2)} in`;
  } else {
    value = scaledMm;
    formatted = `${value.toFixed(1)} mm`;
  }

  return {
    formatted,
    value,
    distanceMm: scaledMm,
    angleDeg,
  };
}
