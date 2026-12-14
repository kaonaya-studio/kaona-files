import { PDFDocument } from 'pdf-lib';
import type {
  DocumentMetadata,
  ExportSettings,
  LoadedSourceDoc,
  MagicEnhancementConfig,
  PageAnnotation,
  PageDescriptor,
  WatermarkConfig,
} from '../types/pdf';
import {
  clearPdfjsCache,
  exportWorkspaceToPdfBytes,
  inspectPdfBytes,
  renderPageToCanvas,
} from './pdfEngine';
import { extractEditablePdfTextLinesForPage } from './pdfPrecisionTools';
import { sanitizeAndRepairPdfBytes } from './pdfProTools';

export type AutoRedactCategory =
  | 'email'
  | 'phone'
  | 'banking'
  | 'legal_id'
  | 'amount'
  | 'person_entity'
  | 'address_ip'
  | 'custom';

export type RedactVisualStyle =
  | 'solid-black'
  | 'label-confidential'
  | 'label-rgpd'
  | 'clean-whiteout';

export interface AutoRedactCandidate {
  id: string;
  category: AutoRedactCategory;
  categoryLabel: string;
  pageId: string;
  pageNumber: number; // 1-based
  matchedText: string;
  maskedPreview: string;
  contextSnippet: string;
  x: number;
  y: number;
  width: number;
  height: number;
  selected: boolean;
}

export const AUTO_REDACT_CATEGORIES: Array<{
  id: AutoRedactCategory;
  label: string;
  desc: string;
  defaultEnabled: boolean;
}> = [
  {
    id: 'email',
    label: 'E-mails',
    desc: 'Adresses électroniques personnelles & pro',
    defaultEnabled: true,
  },
  {
    id: 'phone',
    label: 'Téléphones',
    desc: 'Numéros mobiles/fixes FR & internationaux',
    defaultEnabled: true,
  },
  {
    id: 'banking',
    label: 'IBAN / Cartes / BIC',
    desc: 'Coordonnées bancaires, RIB & cartes de paiement',
    defaultEnabled: true,
  },
  {
    id: 'legal_id',
    label: 'NIR / SIRET / TVA / CNI',
    desc: 'N° Sécurité sociale, SIRET/SIREN, TVA & identifiants',
    defaultEnabled: true,
  },
  {
    id: 'amount',
    label: 'Montants & Salaires',
    desc: 'Sommes en €, $, £, CHF, k€ et tarifs chiffrés',
    defaultEnabled: false,
  },
  {
    id: 'person_entity',
    label: 'Noms & Civilités',
    desc: 'Noms précédés de M., Mme, Monsieur, Madame, Signé par…',
    defaultEnabled: true,
  },
  {
    id: 'address_ip',
    label: 'Adresses & IP',
    desc: 'Voies postales, codes postaux + villes & IPv4',
    defaultEnabled: false,
  },
  {
    id: 'custom',
    label: 'Mots-clés / Regex perso',
    desc: 'Noms de clients, projets ou motifs personnalisés',
    defaultEnabled: true,
  },
];

function charRelativeWeight(ch: string): number {
  if ('ilI1|.,:;\'!` '.includes(ch)) return 0.48;
  if ('tfj()[]{}-/\\'.includes(ch)) return 0.65;
  if ('mwMW@%€ŒÆ'.includes(ch)) return 1.46;
  if (ch >= 'A' && ch <= 'Z') return 1.16;
  return 1.0;
}

function computeSubSpanNormalizedBox(
  line: { x: number; y: number; width: number; height: number; text: string },
  startIdx: number,
  endIdx: number
): { x: number; y: number; width: number; height: number } {
  const full = line.text;
  let totalW = 0;
  let beforeW = 0;
  let matchW = 0;

  for (let i = 0; i < full.length; i++) {
    const w = charRelativeWeight(full[i]);
    totalW += w;
    if (i < startIdx) beforeW += w;
    else if (i < endIdx) matchW += w;
  }

  if (totalW <= 0) {
    return { x: line.x, y: line.y, width: line.width, height: line.height };
  }

  const rawX = line.x + (beforeW / totalW) * line.width;
  const rawW = (matchW / totalW) * line.width;
  const padX = 0.0035;
  const padY = 0.0018;

  const x = Math.max(0, rawX - padX);
  const width = Math.max(0.018, Math.min(1 - x, rawW + padX * 2));
  const y = Math.max(0, line.y - padY);
  const height = Math.max(0.015, Math.min(1 - y, line.height + padY * 2));

  return { x, y, width, height };
}

function maskSensitivePreview(str: string): string {
  const t = str.trim();
  if (t.length <= 4) return '••••';
  if (t.includes('@')) {
    const [u, d] = t.split('@');
    return `${u.slice(0, 2)}•••@${d}`;
  }
  return `${t.slice(0, 3)}••••${t.slice(-2)}`;
}

function dataUrlToUint8(dataUrl: string): Uint8Array {
  const b64 = dataUrl.split(',')[1] || '';
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}

/**
 * Scans all pages of the PDF workspace locally and returns precise sub-word bounding boxes
 * for every detected PII / confidential pattern.
 */
export async function scanWorkspaceForAutoRedaction(params: {
  pages: PageDescriptor[];
  sourceDocsMap: Map<string, LoadedSourceDoc>;
  customTermsRaw: string;
}): Promise<AutoRedactCandidate[]> {
  const { pages, sourceDocsMap, customTermsRaw } = params;
  const candidates: AutoRedactCandidate[] = [];

  // Parse custom terms or `/regex/flags` entries separated by commas or newlines
  const customMatchers: RegExp[] = [];
  const rawPieces = customTermsRaw
    .split(/[,\n]+/)
    .map((s) => s.trim())
    .filter((s) => s.length >= 2);

  for (const piece of rawPieces) {
    const slashMatch = piece.match(/^\/(.+)\/([gimsuy]*)$/);
    if (slashMatch) {
      try {
        const flags = slashMatch[2].includes('g')
          ? slashMatch[2]
          : `${slashMatch[2]}g`;
        customMatchers.push(new RegExp(slashMatch[1], flags));
      } catch {
        // ignore invalid regex
      }
    } else {
      const escaped = piece.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      customMatchers.push(new RegExp(escaped, 'gi'));
    }
  }

  const rules: Array<{
    category: AutoRedactCategory;
    label: string;
    regex: RegExp;
    validator?: (matchStr: string) => boolean;
  }> = [
    {
      category: 'email',
      label: 'E-mail',
      regex: /\b[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,12}\b/g,
    },
    {
      category: 'banking',
      label: 'IBAN / Carte',
      regex:
        /\b(?:[A-Z]{2}\d{2}(?:[\s-]?[A-Z0-9]{4}){3,7}(?:[\s-]?[A-Z0-9]{1,3})?|(?:\d{4}[\s.-]){3}\d{4})\b/g,
    },
    {
      category: 'legal_id',
      label: 'NIR / SIRET / TVA',
      regex:
        /\b(?:[12][\s.]?\d{2}[\s.]?(?:0[1-9]|1[0-2]|2[AB])[\s.]?\d{2}[\s.]?\d{3}[\s.]?\d{3}(?:[\s.]?\d{2})?|FR[\s]?[0-9A-Z]{2}[\s]?\d{3}[\s]?\d{3}[\s]?\d{3}|\d{3}[\s.]\d{3}[\s.]\d{3}[\s.]\d{5})\b/g,
    },
    {
      category: 'phone',
      label: 'Téléphone',
      regex:
        /(?:(?:\+|00)33[\s.-]?[1-9](?:[\s.-]?\d{2}){4}|\b0[1-9](?:[\s.-]?\d{2}){4}\b|\+[1-9]\d{0,2}[\s.-]?\(?\d{2,4}\)?(?:[\s.-]?\d{2,4}){2,3})/g,
      validator: (m) => {
        const digits = m.replace(/\D/g, '');
        return digits.length >= 9 && digits.length <= 14;
      },
    },
    {
      category: 'amount',
      label: 'Montant',
      regex:
        /(?:\b\d{1,3}(?:[\s.,]\d{3})*(?:[.,]\d{2})?\s*(?:€|EUR|k€|M€|\$|USD|£|CHF)\b|(?:€|\$|£)\s*\d{1,3}(?:[\s.,]\d{3})*(?:[.,]\d{2})?)/gi,
    },
    {
      category: 'person_entity',
      label: 'Nom / Civilité',
      regex:
        /\b(?:M\.|Mme|Mlle|Monsieur|Madame|Maître|Dr\.?|Pr\.?)\s+[A-ZÀÂÄÇÉÈÊËÎÏÔÖÙÛÜŸ][a-zàâäçéèêëîïôöùûüÿ'-]+(?:\s+[A-ZÀÂÄÇÉÈÊËÎÏÔÖÙÛÜŸ][A-Za-zàâäçéèêëîïôöùûüÿ'-]+){0,2}/g,
    },
    {
      category: 'address_ip',
      label: 'Adresse / IP',
      regex:
        /\b(?:\d{1,4}(?:\s*(?:bis|ter))?\s+(?:rue|avenue|av\.|boulevard|bd|impasse|allée|place|chemin|route|quai)\s+[A-Za-zÀ-ÿ0-9' -]{3,34}|(?:0[1-9]|[1-8]\d|9[0-5]|97[1-6])\d{3}\s+[A-ZÀ-Ÿ][A-Za-zÀ-ÿ' -]{2,26}|(?:\d{1,3}\.){3}\d{1,3})\b/gi,
    },
  ];

  for (let pIdx = 0; pIdx < pages.length; pIdx++) {
    const pg = pages[pIdx];
    const srcDoc = sourceDocsMap.get(pg.sourceDocId);
    if (!srcDoc) continue;

    const lines = await extractEditablePdfTextLinesForPage(srcDoc, pg);

    for (const line of lines) {
      const text = line.text;
      if (!text || text.length < 3) continue;

      const occupiedRanges: Array<[number, number]> = [];
      const overlapsExisting = (s: number, e: number) =>
        occupiedRanges.some(([os, oe]) => Math.min(e, oe) - Math.max(s, os) > 1);

      // 1. Custom terms first (highest user priority)
      for (const rx of customMatchers) {
        rx.lastIndex = 0;
        let m: RegExpExecArray | null;
        while ((m = rx.exec(text)) !== null) {
          const matched = m[0];
          if (!matched.trim()) {
            rx.lastIndex++;
            continue;
          }
          const s = m.index;
          const e = s + matched.length;
          if (overlapsExisting(s, e)) continue;
          occupiedRanges.push([s, e]);

          const box = computeSubSpanNormalizedBox(line, s, e);
          const ctxStart = Math.max(0, s - 18);
          const ctxEnd = Math.min(text.length, e + 18);
          candidates.push({
            id: `red_${pIdx}_${candidates.length}_${Math.random().toString(36).slice(2, 6)}`,
            category: 'custom',
            categoryLabel: 'Mot-clé perso',
            pageId: pg.id,
            pageNumber: pIdx + 1,
            matchedText: matched,
            maskedPreview: maskSensitivePreview(matched),
            contextSnippet: `${ctxStart > 0 ? '…' : ''}${text.slice(ctxStart, ctxEnd)}${
              ctxEnd < text.length ? '…' : ''
            }`,
            ...box,
            selected: true,
          });
        }
      }

      // 2. Built-in PII / Confidential rules
      for (const rule of rules) {
        rule.regex.lastIndex = 0;
        let m: RegExpExecArray | null;
        while ((m = rule.regex.exec(text)) !== null) {
          const matched = m[0];
          const s = m.index;
          const e = s + matched.length;
          if (rule.validator && !rule.validator(matched)) continue;
          if (overlapsExisting(s, e)) continue;
          occupiedRanges.push([s, e]);

          const defaultCatObj = AUTO_REDACT_CATEGORIES.find(
            (c) => c.id === rule.category
          );
          const box = computeSubSpanNormalizedBox(line, s, e);
          const ctxStart = Math.max(0, s - 18);
          const ctxEnd = Math.min(text.length, e + 18);

          candidates.push({
            id: `red_${pIdx}_${candidates.length}_${Math.random().toString(36).slice(2, 6)}`,
            category: rule.category,
            categoryLabel: rule.label,
            pageId: pg.id,
            pageNumber: pIdx + 1,
            matchedText: matched,
            maskedPreview: maskSensitivePreview(matched),
            contextSnippet: `${ctxStart > 0 ? '…' : ''}${text.slice(ctxStart, ctxEnd)}${
              ctxEnd < text.length ? '…' : ''
            }`,
            ...box,
            selected: defaultCatObj ? defaultCatObj.defaultEnabled : true,
          });
        }
      }
    }
  }

  return candidates;
}

/**
 * Converts selected `AutoRedactCandidate` items into Kaona `PageAnnotation` blocks.
 */
export function buildRedactionAnnotations(
  selectedCandidates: AutoRedactCandidate[],
  visualStyle: RedactVisualStyle
): Record<string, PageAnnotation[]> {
  const byPage: Record<string, PageAnnotation[]> = {};

  for (const item of selectedCandidates) {
    if (!byPage[item.pageId]) byPage[item.pageId] = [];

    if (visualStyle === 'clean-whiteout') {
      byPage[item.pageId].push({
        id: `ann_autored_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        pageId: item.pageId,
        // A redaction drawn in white: export destroys the covered text like any other redaction
        // (a plain 'whiteout' is only a cosmetic eraser and leaves the text in the file)
        type: 'redact',
        x: item.x,
        y: item.y,
        width: item.width,
        height: item.height,
        backgroundColor: '#ffffff',
        color: '#0f172a',
        text: '',
      });
    } else {
      const labelText =
        visualStyle === 'label-confidential'
          ? '[CONFIDENTIEL]'
          : visualStyle === 'label-rgpd'
          ? '[RGPD]'
          : '';
      byPage[item.pageId].push({
        id: `ann_autored_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        pageId: item.pageId,
        type: 'redact',
        x: item.x,
        y: item.y,
        width: item.width,
        height: item.height,
        backgroundColor: '#09090b',
        color: '#f8fafc',
        fontSize: 7.5,
        fontWeight: 'bold',
        textAlign: 'center',
        text: labelText,
      });
    }
  }

  return byPage;
}

/**
 * Produces an irreversibly redacted PDF where any page containing redactions
 * has its underlying PDF text stream physically destroyed (240 DPI bitmap burn-in)
 * while untouched pages remain crisp vector PDF, followed by anti-tracking XMP/metadata purge.
 */
export async function compileDestructivelyRedactedPdfBytes(params: {
  sourceDocs: LoadedSourceDoc[];
  pages: PageDescriptor[];
  existingAnnotations: PageAnnotation[];
  newRedactionsByPage: Record<string, PageAnnotation[]>;
  watermark: WatermarkConfig;
  metadata: DocumentMetadata;
  magic?: MagicEnhancementConfig;
  flattenAllPages?: boolean;
}): Promise<Uint8Array> {
  const {
    sourceDocs,
    pages,
    existingAnnotations,
    newRedactionsByPage,
    watermark,
    metadata,
    magic,
    flattenAllPages = false,
  } = params;

  const extraAnns = Object.values(newRedactionsByPage).flat();
  const mergedAnns = [...existingAnnotations, ...extraAnns];

  const baseSettings: ExportSettings = {
    format: 'pdf',
    compressionPreset: 'lossless',
    imageQuality: 0.92,
    dpiScale: 2.4,
    flattenSignatures: false,
    pageNumbering: 'none',
    passwordProtected: false,
    userPassword: '',
    sanitizeAntiTracking: true,
  };

  // Step 1: Compile full workspace with redaction rectangles drawn on top
  const visualBytes = await exportWorkspaceToPdfBytes({
    sourceDocs,
    pages,
    annotations: mergedAnns,
    watermark,
    metadata: {
      title: metadata.title || 'Document Caviardé',
      author: '',
      subject: '',
      keywords: '',
      creator: 'Kaona Files Redaction Engine',
      producer: 'Kaona Files Anti-Extraction',
    },
    exportSettings: baseSettings,
    magic,
  });

  // Step 2: Determine which page indices contain any redaction/whiteout so their text stream is physically destroyed!
  const redactedPageIds = new Set(
    mergedAnns
      .filter((a) => (a.type === 'redact' || a.type === 'whiteout') && !a.isTemporary)
      .map((a) => a.pageId)
  );

  const { sourceDoc: tempSrc, pages: tempPages } = await inspectPdfBytes(
    visualBytes,
    'redact-stage.pdf'
  );
  const srcVectorPdf = await PDFDocument.load(visualBytes, { ignoreEncryption: true });
  const outPdf = await PDFDocument.create();
  const canvas = document.createElement('canvas');

  // The export skips pages whose source document is missing: pair by the same filter, not by raw index
  const exportedPages = pages.filter((p) => sourceDocs.some((s) => s.id === p.sourceDocId));

  for (let i = 0; i < tempPages.length; i++) {
    const origPage = exportedPages[i];
    const mustDestroyStream =
      flattenAllPages || (origPage ? redactedPageIds.has(origPage.id) : true);

    if (mustDestroyStream) {
      await renderPageToCanvas(tempSrc, tempPages[i], canvas, 2.4, false);
      const jpgBytes = dataUrlToUint8(canvas.toDataURL('image/jpeg', 0.92));
      const jpgImg = await outPdf.embedJpg(jpgBytes);
      const p = outPdf.addPage([tempPages[i].width, tempPages[i].height]);
      p.drawImage(jpgImg, {
        x: 0,
        y: 0,
        width: tempPages[i].width,
        height: tempPages[i].height,
      });
    } else {
      const [copied] = await outPdf.copyPages(srcVectorPdf, [i]);
      outPdf.addPage(copied);
    }
  }

  clearPdfjsCache(tempSrc.id);
  const savedBytes = await outPdf.save({ useObjectStreams: true });
  return sanitizeAndRepairPdfBytes(savedBytes, false);
}
