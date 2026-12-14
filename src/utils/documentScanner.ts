import { Capacitor, registerPlugin } from '@capacitor/core';
import { PDFDocument } from 'pdf-lib';
import type { LoadedSourceDoc, PageDescriptor } from '../types/pdf';
import { makeWorkspaceSearchableWithOcr } from './searchableOcrEngine';

/**
 * Document scanner bridge (iOS: VisionKit; Android: ML Kit Document Scanner).
 * The native side returns the scanned pages as downscaled JPEGs; the PDF is assembled here with
 * pdf-lib, every page fitted to the A4 width, then optionally made searchable with the local OCR.
 */

export interface ScannedPage {
  base64: string;
  width: number;
  height: number;
}

interface KaonaDocumentScannerNativePlugin {
  isAvailable(): Promise<{ available: boolean }>;
  scan(options?: { maxDimension?: number; quality?: number }): Promise<{
    cancelled: boolean;
    pages: ScannedPage[];
    truncated?: boolean;
  }>;
  exportPdf(options: { base64: string; fileName: string }): Promise<{ saved: boolean; name?: string }>;
}

const KaonaDocumentScannerNative = registerPlugin<KaonaDocumentScannerNativePlugin>('KaonaDocumentScanner');

/** A4 width in PDF points; every page keeps its own aspect ratio. */
const A4_WIDTH_PT = 595.28;

export function hasNativeDocumentScanner(): boolean {
  try {
    const platform = Capacitor.getPlatform();
    return (
      Capacitor.isNativePlatform() &&
      (platform === 'ios' || platform === 'android') &&
      Capacitor.isPluginAvailable('KaonaDocumentScanner')
    );
  } catch {
    return false;
  }
}

/** True when the plugin is there AND the device can scan (VisionKit support / Play services). */
export async function isDocumentScannerUsable(): Promise<boolean> {
  if (!hasNativeDocumentScanner()) return false;
  try {
    const { available } = await KaonaDocumentScannerNative.isAvailable();
    return Boolean(available);
  } catch {
    return false;
  }
}

export async function scanDocumentPages(): Promise<{ cancelled: boolean; pages: ScannedPage[]; truncated: boolean }> {
  const res = await KaonaDocumentScannerNative.scan({ maxDimension: 2000, quality: 0.8 });
  return {
    cancelled: Boolean(res.cancelled),
    pages: Array.isArray(res.pages) ? res.pages.filter((p) => p && typeof p.base64 === 'string' && p.base64) : [],
    truncated: Boolean(res.truncated),
  };
}

export function base64ToBytes(base64: string): Uint8Array {
  const bin = atob(base64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i) & 0xff;
  return out;
}

export function bytesToBase64(bytes: Uint8Array): string {
  let bin = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode.apply(null, Array.from(bytes.subarray(i, i + chunk)));
  }
  return btoa(bin);
}

/** "Scan 2026-11-27 09.41.pdf" (local time; dots instead of colons, which Files refuses). */
export function defaultScanFileName(date: Date = new Date()): string {
  const pad = (n: number) => String(n).padStart(2, '0');
  return `Scan ${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())} ${pad(date.getHours())}.${pad(
    date.getMinutes()
  )}.pdf`;
}

/** Plain file name, no path separators or control characters, always ending in .pdf. */
export function sanitizeScanFileName(raw: string): string {
  // eslint-disable-next-line no-control-regex
  let name = (raw || '').replace(/[/\\:?%*|"<>\u0000-\u001f\u007f]/g, ' ').replace(/\s+/g, ' ').trim();
  name = name.replace(/^[.\s]+/, '');
  if (!name) name = 'Scan';
  if (!/\.pdf$/i.test(name)) name += '.pdf';
  if (name.length > 120) name = `${name.slice(0, 116)}.pdf`;
  return name;
}

/** Builds the PDF: one page per scan, fitted to the A4 width (height follows the image ratio). */
export async function buildPdfFromScannedPages(pages: ScannedPage[], title: string): Promise<Uint8Array> {
  if (!pages.length) throw new Error('Aucune page scannée.');
  // updateMetadata: false, or pdf-lib overwrites Producer/Creator with its own on save
  const pdf = await PDFDocument.create({ updateMetadata: false });
  for (const page of pages) {
    const jpg = await pdf.embedJpg(base64ToBytes(page.base64));
    const width = A4_WIDTH_PT;
    const height = (A4_WIDTH_PT * jpg.height) / Math.max(1, jpg.width);
    const pdfPage = pdf.addPage([width, height]);
    pdfPage.drawImage(jpg, { x: 0, y: 0, width, height });
  }
  pdf.setTitle(title.replace(/\.pdf$/i, ''));
  pdf.setProducer('Kaona Files');
  pdf.setCreator('Kaona Files (scanner de documents)');
  const now = new Date();
  pdf.setCreationDate(now);
  pdf.setModificationDate(now);
  return pdf.save();
}

/** Adds an invisible, selectable text layer with the local OCR (nothing leaves the device). */
export async function makeScannedPdfSearchable(
  bytes: Uint8Array,
  name: string,
  lang: string,
  onProgress?: (percent: number) => void
): Promise<Uint8Array> {
  const doc = await PDFDocument.load(bytes);
  const sourceDoc: LoadedSourceDoc = { id: 'kaona-scan', name, bytes, pageCount: doc.getPageCount() };
  const pages: PageDescriptor[] = doc.getPages().map((p, idx) => ({
    id: `kaona-scan-p${idx}`,
    sourceDocId: sourceDoc.id,
    sourcePageIndex: idx,
    rotation: 0,
    width: p.getWidth(),
    height: p.getHeight(),
    sourceName: name,
    originalPageNumber: idx + 1,
  }));
  const result = await makeWorkspaceSearchableWithOcr({
    sourceDocs: [sourceDoc],
    pages,
    targetPageIndices: pages.map((_, idx) => idx),
    lang,
    onProgress: (info) => onProgress?.(info.overallPercent),
  });
  const updated = result.updatedSourceDocs.find((d) => d.id === sourceDoc.id);
  return updated ? updated.bytes : bytes;
}

/** Opens the native "Save to…" picker (Files on iOS, the document picker on Android). */
export async function exportPdfWithNativePicker(bytes: Uint8Array, fileName: string): Promise<boolean> {
  const res = await KaonaDocumentScannerNative.exportPdf({
    base64: bytesToBase64(bytes),
    fileName: sanitizeScanFileName(fileName),
  });
  return Boolean(res && res.saved);
}
