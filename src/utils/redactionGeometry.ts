/**
 * Pure helpers (no DOM, no pdf.js) shared by the exports that must honor redactions.
 */
import type { PageAnnotation, PageDescriptor } from '../types/pdf';

export function flattenAnnotations(
  annotations: PageAnnotation[] | Record<string, PageAnnotation[]>
): PageAnnotation[] {
  return Array.isArray(annotations) ? annotations : Object.values(annotations).flat();
}

export function workspaceHasRedactions(
  annotations: PageAnnotation[] | Record<string, PageAnnotation[]>,
  pages?: PageDescriptor[]
): boolean {
  const pageIds = pages ? new Set(pages.map((p) => p.id)) : null;
  return flattenAnnotations(annotations).some(
    (a) => a.type === 'redact' && !a.isTemporary && (!pageIds || pageIds.has(a.pageId))
  );
}

/** A text item in page-normalized coordinates (0..1, origin top-left). */
export interface NormalizedTextBox {
  x: number;
  y: number;
  width: number;
  height: number;
}

type PatchLike = Pick<PageAnnotation, 'type' | 'x' | 'y' | 'width' | 'height' | 'isNativeTextEdit'>;

/**
 * True when a text item must be left out of a text export because a patch covers it.
 * A pdf.js text item is often a whole line: any contact with a redaction drops it, so a name
 * redacted mid-line never reaches the export. Whiteouts, magic eraser and native edits
 * are left out only when more than 40 % of the item's width is covered.
 */
export function textItemCoveredByPatch(item: NormalizedTextBox, a: PatchLike): boolean {
  if (!a.isNativeTextEdit && a.type !== 'redact' && a.type !== 'whiteout' && a.type !== 'magic-eraser') {
    return false;
  }
  const yClose = item.y + item.height * 0.5 >= a.y - 0.008 && item.y <= a.y + a.height + 0.008;
  const overlapX = Math.min(item.x + item.width, a.x + a.width) - Math.max(item.x, a.x);
  if (a.type === 'redact') return yClose && overlapX > 0;
  return yClose && overlapX > item.width * 0.4;
}
