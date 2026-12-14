import JSZip from 'jszip';
import { clearPdfjsCache, getPdfjsProxy } from './pdfEngine';
import { getLocalTesseractWorkerOptions } from './tesseractConfig';

export interface RawInvoiceInputFile {
  id: string;
  fileName: string;
  bytes: Uint8Array;
  filePath?: string;
}

export interface ParsedInvoiceRecord {
  id: string;
  originalFileName: string;
  filePath?: string;
  bytes: Uint8Array;
  sha256Short: string;
  usedOcr: boolean;
  invoiceDate: string; // YYYY-MM-DD
  vendor: string;
  invoiceNumber: string;
  category: string;
  amountHt: number | null;
  amountTva: number | null;
  amountTtc: number | null;
  currency: 'EUR' | 'USD' | 'GBP' | 'CHF';
  confidence: 'high' | 'medium' | 'review';
  duplicateOfId?: string;
  selected: boolean;
}

export type InvoiceNamingPatternId =
  | 'date_vendor_ttc'
  | 'ym_vendor_num_ttc'
  | 'category_date_vendor_ttc'
  | 'vendor_date_ttc';

export const INVOICE_NAMING_PATTERNS: Array<{
  id: InvoiceNamingPatternId;
  label: string;
  example: string;
  template: string;
}> = [
  {
    id: 'date_vendor_ttc',
    label: 'Date _ Fournisseur _ TTC',
    example: '2026-11-12_EDF_84.50EUR.pdf',
    template: '{date}_{vendor}_{ttc}{currency}',
  },
  {
    id: 'ym_vendor_num_ttc',
    label: 'Année-Mois _ Fournisseur _ N° _ TTC',
    example: '2026-11_Amazon_FAC-8921_149.90EUR.pdf',
    template: '{ym}_{vendor}_{num}_{ttc}{currency}',
  },
  {
    id: 'category_date_vendor_ttc',
    label: 'Catégorie _ Date _ Fournisseur _ TTC',
    example: 'Logiciels_2026-11-12_OVHcloud_23.99EUR.pdf',
    template: '{category}_{date}_{vendor}_{ttc}{currency}',
  },
  {
    id: 'vendor_date_ttc',
    label: 'Fournisseur _ Date _ TTC',
    example: 'SNCF-Connect_2026-11-12_69.00EUR.pdf',
    template: '{vendor}_{date}_{ttc}{currency}',
  },
];

const KNOWN_VENDORS: Array<{ regex: RegExp; name: string; category: string }> = [
  { regex: /\bedf\b|electricite de france/i, name: 'EDF', category: 'Energie-Telecom' },
  { regex: /\bengie\b/i, name: 'Engie', category: 'Energie-Telecom' },
  { regex: /\btotalenergies\b/i, name: 'TotalEnergies', category: 'Energie-Telecom' },
  { regex: /\borange\b|\bsosh\b/i, name: 'Orange', category: 'Energie-Telecom' },
  { regex: /\bfree\s*(mobile|telecom|sas)?\b|iliad/i, name: 'Free', category: 'Energie-Telecom' },
  { regex: /\bbouygues\s*telecom\b/i, name: 'Bouygues-Telecom', category: 'Energie-Telecom' },
  { regex: /\bsfr\b|altice/i, name: 'SFR', category: 'Energie-Telecom' },
  { regex: /\bovh(cloud)?\b/i, name: 'OVHcloud', category: 'Logiciels-Cloud' },
  { regex: /\bscaleway\b|online\.net/i, name: 'Scaleway', category: 'Logiciels-Cloud' },
  { regex: /\bhetzner\b/i, name: 'Hetzner', category: 'Logiciels-Cloud' },
  { regex: /\bcloudflare\b/i, name: 'Cloudflare', category: 'Logiciels-Cloud' },
  { regex: /\bamazon\s*web\s*services|\baws\b/i, name: 'AWS', category: 'Logiciels-Cloud' },
  { regex: /\bamazon\b/i, name: 'Amazon', category: 'Fournitures' },
  { regex: /\bapple\b|itunes/i, name: 'Apple', category: 'Logiciels-Cloud' },
  { regex: /\bgoogle\s*(cloud|ireland|workspace|play)?\b/i, name: 'Google', category: 'Logiciels-Cloud' },
  { regex: /\bmicrosoft\b|azure/i, name: 'Microsoft', category: 'Logiciels-Cloud' },
  { regex: /\badobe\b/i, name: 'Adobe', category: 'Logiciels-Cloud' },
  { regex: /\bfigma\b/i, name: 'Figma', category: 'Logiciels-Cloud' },
  { regex: /\bgithub\b/i, name: 'GitHub', category: 'Logiciels-Cloud' },
  { regex: /\bopenai\b/i, name: 'OpenAI', category: 'Logiciels-Cloud' },
  { regex: /\banthropic\b/i, name: 'Anthropic', category: 'Logiciels-Cloud' },
  { regex: /\bnotion\b/i, name: 'Notion', category: 'Logiciels-Cloud' },
  { regex: /\bstripe\b/i, name: 'Stripe', category: 'Services-Frais' },
  { regex: /\bpaypal\b/i, name: 'PayPal', category: 'Services-Frais' },
  { regex: /\bqonto\b/i, name: 'Qonto', category: 'Banque-Assurance' },
  { regex: /\bshine\b/i, name: 'Shine', category: 'Banque-Assurance' },
  { regex: /\bsncf\b|oui\.sncf|trainline/i, name: 'SNCF', category: 'Transport' },
  { regex: /\bair\s*france\b/i, name: 'Air-France', category: 'Transport' },
  { regex: /\buber\b/i, name: 'Uber', category: 'Transport' },
  { regex: /\burssaf\b/i, name: 'URSSAF', category: 'Impots-Charges' },
  { regex: /\bdgfip\b|impots\.gouv/i, name: 'DGFiP-Impots', category: 'Impots-Charges' },
  { regex: /\bfnac\b|\bdarty\b/i, name: 'Fnac-Darty', category: 'Fournitures' },
  { regex: /\bldlc\b/i, name: 'LDLC', category: 'Fournitures' },
  { regex: /\bikea\b/i, name: 'IKEA', category: 'Fournitures' },
  { regex: /\bleroy\s*merlin\b/i, name: 'Leroy-Merlin', category: 'Fournitures' },
];

const FR_MONTHS: Record<string, string> = {
  janvier: '01',
  janv: '01',
  fevrier: '02',
  février: '02',
  fevr: '02',
  mars: '03',
  avril: '04',
  avr: '04',
  mai: '05',
  juin: '06',
  juillet: '07',
  juil: '07',
  aout: '08',
  août: '08',
  septembre: '09',
  sept: '09',
  octobre: '10',
  oct: '10',
  novembre: '11',
  nov: '11',
  decembre: '12',
  décembre: '12',
  dec: '12',
  january: '01',
  february: '02',
  march: '03',
  april: '04',
  may: '05',
  june: '06',
  july: '07',
  august: '08',
  september: '09',
  october: '10',
  november: '11',
  december: '12',
};

async function computeShortSha256(bytes: Uint8Array): Promise<string> {
  try {
    const copy = new Uint8Array(bytes.byteLength);
    copy.set(bytes);
    const hash = await crypto.subtle.digest('SHA-256', copy.buffer);
    return Array.from(new Uint8Array(hash))
      .slice(0, 8)
      .map((b) => b.toString(16).padStart(2, '0'))
      .join('');
  } catch {
    return `${bytes.byteLength}_${bytes[0] || 0}_${bytes[bytes.length - 1] || 0}`;
  }
}

function parseFlexibleAmount(raw: string): number | null {
  if (!raw) return null;
  let cleaned = raw
    .replace(/[\u00A0\u202F\s]/g, '')
    .replace(/[€$£]|EUR|USD|GBP|CHF/gi, '')
    .trim();
  if (!cleaned) return null;

  // Handle 1.234,56 vs 1,234.56 vs 123,45
  const lastComma = cleaned.lastIndexOf(',');
  const lastDot = cleaned.lastIndexOf('.');
  if (lastComma > lastDot) {
    cleaned = cleaned.replace(/\./g, '').replace(',', '.');
  } else if (lastDot > lastComma) {
    cleaned = cleaned.replace(/,/g, '');
  }

  const val = Number.parseFloat(cleaned);
  if (!Number.isFinite(val) || val < 0 || val > 50_000_000) return null;
  return Math.round(val * 100) / 100;
}

function detectCurrency(text: string): 'EUR' | 'USD' | 'GBP' | 'CHF' {
  if (/\bCHF\b/i.test(text)) return 'CHF';
  if (/£|\bGBP\b/i.test(text) && !/€|\bEUR\b/i.test(text)) return 'GBP';
  if (/\$|\bUSD\b/i.test(text) && !/€|\bEUR\b/i.test(text)) return 'USD';
  return 'EUR';
}

function extractBestDate(text: string): string {
  const normalizeYmd = (yStr: string, mStr: string, dStr: string): string | null => {
    let y = parseInt(yStr, 10);
    if (y < 100) y += 2000;
    const m = parseInt(mStr, 10);
    const d = parseInt(dStr, 10);
    if (y < 2000 || y > 2038 || m < 1 || m > 12 || d < 1 || d > 31) return null;
    return `${y}-${String(m).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
  };

  // Priority 1: Date explicitly preceded by invoice date label
  const labeledNumeric = text.match(
    /(?:date\s*(?:de\s*(?:la\s*)?facture|d['’]émission|facturation)?|émise\s*le|facturé\s*le|invoice\s*date|issued?\s*on)\s*[:\-]?\s*(\d{1,2})[/.\-](\d{1,2})[/.\-](\d{2,4})/i
  );
  if (labeledNumeric) {
    const d = normalizeYmd(labeledNumeric[3], labeledNumeric[2], labeledNumeric[1]);
    if (d) return d;
  }

  // Priority 2: ISO YYYY-MM-DD
  const isoMatch = text.match(/\b(20\d{2})-(\d{2})-(\d{2})\b/);
  if (isoMatch) {
    const d = normalizeYmd(isoMatch[1], isoMatch[2], isoMatch[3]);
    if (d) return d;
  }

  // Priority 3: Textual month (12 novembre 2026)
  const wordDateRegex =
    /\b(\d{1,2})\s+(janvier|janv|février|fevrier|fevr|mars|avril|avr|mai|juin|juillet|juil|août|aout|septembre|sept|octobre|oct|novembre|nov|décembre|decembre|dec|january|february|march|april|may|june|july|august|september|october|november|december)\.?\s+(20\d{2})\b/i;
  const wordMatch = text.match(wordDateRegex);
  if (wordMatch) {
    const m = FR_MONTHS[wordMatch[2].toLowerCase()];
    if (m) {
      const d = normalizeYmd(wordMatch[3], m, wordMatch[1]);
      if (d) return d;
    }
  }

  // Priority 4: Any DD/MM/YYYY in document
  const genericDmy = text.match(/\b(\d{1,2})[/.\-](\d{1,2})[/.\-](20\d{2})\b/);
  if (genericDmy) {
    const d = normalizeYmd(genericDmy[3], genericDmy[2], genericDmy[1]);
    if (d) return d;
  }

  return new Date().toISOString().slice(0, 10);
}

function extractVendorAndCategory(
  text: string,
  originalFileName: string
): { vendor: string; category: string } {
  const combined = `${text}\n${originalFileName.replace(/[_.-]+/g, ' ')}`;

  for (const kv of KNOWN_VENDORS) {
    if (kv.regex.test(combined)) {
      return { vendor: kv.name, category: kv.category };
    }
  }

  // Try legal entity line (e.g. "ACME STUDIO SAS", "BOULANGERIE DUPONT SARL")
  const lines = text
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l.length >= 3 && l.length <= 64);

  for (const ln of lines.slice(0, 18)) {
    if (/facture|invoice|reçu|receipt|client|destinataire|date|page\s*\d/i.test(ln)) {
      continue;
    }
    const entityMatch = ln.match(
      /^([A-ZÀ-Ÿ0-9][A-Za-zÀ-ÿ0-9&' .-]{2,36})\s+\b(SASU?|SARL|EURL|SA|SNC|GmbH|Ltd|Inc|BV)\b/i
    );
    if (entityMatch) {
      return {
        vendor: sanitizeSlug(entityMatch[1]),
        category: 'Services-Fournisseurs',
      };
    }
  }

  // Fallback to first clean uppercase/title line or filename stem
  for (const ln of lines.slice(0, 8)) {
    if (
      !/facture|invoice|devis|avoir|date|numéro|numero|total|siret|tva|bonjour|madame|monsieur|\d{5}/i.test(
        ln
      ) &&
      /^[A-Za-zÀ-ÿ]/.test(ln)
    ) {
      return {
        vendor: sanitizeSlug(ln.split(/\s+/).slice(0, 3).join('-')),
        category: 'General',
      };
    }
  }

  const stem = originalFileName
    .replace(/\.[^.]+$/, '')
    .replace(/^(scan|img|doc|document|facture|invoice)[_-]?\d*$/i, '')
    .trim();
  return {
    vendor: stem ? sanitizeSlug(stem.slice(0, 24)) : 'Fournisseur',
    category: 'General',
  };
}

function extractInvoiceNumber(text: string): string {
  const m = text.match(
    /(?:facture\s*(?:n[°oº]?|#)?|invoice\s*(?:no\.?|number|#)?|pièce\s*n[°oº]?)\s*[:\-]?\s*([A-Z0-9][A-Z0-9\-_/]{2,22})/i
  );
  if (m && /\d/.test(m[1])) {
    return sanitizeSlug(m[1]);
  }
  return '';
}

function extractInvoiceAmounts(text: string): {
  ht: number | null;
  tva: number | null;
  ttc: number | null;
} {
  const findAmountNear = (pattern: RegExp): number | null => {
    let lastVal: number | null = null;
    let m: RegExpExecArray | null;
    while ((m = pattern.exec(text)) !== null) {
      const parsed = parseFlexibleAmount(m[1]);
      if (parsed !== null && parsed > 0) {
        lastVal = parsed;
      }
    }
    return lastVal;
  };

  let ttc = findAmountNear(
    /(?:total\s*ttc|montant\s*ttc|net\s*[àa]\s*payer|total\s*[àa]\s*payer|amount\s*due|grand\s*total|total\s*eur|total\s*facture)[^\d\n]{0,28}(\d[\d\s\u00A0\u202F.,]{0,14}[.,]\d{2})/gi
  );
  const ht = findAmountNear(
    /(?:total\s*h\.?t\.?|montant\s*h\.?t\.?|base\s*h\.?t\.?|subtotal|sous-total)[^\d\n]{0,28}(\d[\d\s\u00A0\u202F.,]{0,14}[.,]\d{2})/gi
  );
  const tva = findAmountNear(
    /(?:total\s*t\.?v\.?a\.?|montant\s*t\.?v\.?a\.?|\btva\b\s*(?:\d{1,2}(?:[.,]\d)?\s*%)?|vat)[^\d\n]{0,24}(\d[\d\s\u00A0\u202F.,]{0,14}[.,]\d{2})/gi
  );

  // Fallback: largest currency-suffixed decimal number in document
  if (ttc === null) {
    if (ht !== null && tva !== null) {
      ttc = Math.round((ht + tva) * 100) / 100;
    } else {
      const currencyAmounts: number[] = [];
      const curRegex =
        /(\d[\d\s\u00A0\u202F]{0,10}[.,]\d{2})\s*(?:€|EUR|\$|USD|£|GBP|CHF)/gi;
      let cm: RegExpExecArray | null;
      while ((cm = curRegex.exec(text)) !== null) {
        const v = parseFlexibleAmount(cm[1]);
        if (v !== null && v > 0 && v < 500_000) currencyAmounts.push(v);
      }
      if (currencyAmounts.length > 0) {
        ttc = Math.max(...currencyAmounts);
      }
    }
  }

  const computedHt =
    ht !== null
      ? ht
      : ttc !== null && tva !== null && ttc >= tva
      ? Math.round((ttc - tva) * 100) / 100
      : null;

  const computedTva =
    tva !== null
      ? tva
      : ttc !== null && computedHt !== null && ttc >= computedHt
      ? Math.round((ttc - computedHt) * 100) / 100
      : null;

  return { ht: computedHt, tva: computedTva, ttc };
}

export function sanitizeSlug(input: string): string {
  return (input || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .replace(/[^a-zA-Z0-9\-]+/g, '-')
    .replace(/-+/g, '-')
    .replace(/^-|-$/g, '')
    .slice(0, 36);
}

/**
 * Formats the target filename for an invoice record according to the selected naming pattern.
 */
export function buildRenamedInvoiceFileName(
  rec: ParsedInvoiceRecord,
  patternId: InvoiceNamingPatternId,
  collisionIndex = 0
): string {
  const extMatch = rec.originalFileName.match(/\.([a-zA-Z0-9]{2,5})$/);
  const ext = extMatch ? extMatch[1].toLowerCase() : 'pdf';
  const dateStr = rec.invoiceDate || '0000-00-00';
  const ymStr = dateStr.slice(0, 7);
  const vendorStr = sanitizeSlug(rec.vendor || 'Fournisseur') || 'Fournisseur';
  const catStr = sanitizeSlug(rec.category || 'Facture') || 'Facture';
  const numStr = sanitizeSlug(rec.invoiceNumber || '') || 'SANS-NUM';
  const ttcStr =
    rec.amountTtc !== null ? rec.amountTtc.toFixed(2) : '0.00';

  const pat =
    INVOICE_NAMING_PATTERNS.find((p) => p.id === patternId) ||
    INVOICE_NAMING_PATTERNS[0];

  let stem = pat.template
    .replace('{date}', dateStr)
    .replace('{ym}', ymStr)
    .replace('{vendor}', vendorStr)
    .replace('{category}', catStr)
    .replace('{num}', numStr)
    .replace('{ttc}', ttcStr)
    .replace('{currency}', rec.currency)
    .replace(/_+/g, '_')
    .replace(/^_|_$/g, '');

  if (collisionIndex > 0) {
    stem = `${stem}_${collisionIndex + 1}`;
  }
  return `${stem}.${ext}`;
}

async function runQuickOcrOnCanvas(canvas: HTMLCanvasElement): Promise<string> {
  try {
    const Tesseract = await import('tesseract.js');
    const localOpts = getLocalTesseractWorkerOptions();
    const worker = await Tesseract.createWorker('fra+eng', 1, localOpts);
    try {
      const res = await worker.recognize(canvas);
      return res.data?.text || '';
    } finally {
      await worker.terminate();
    }
  } catch {
    return '';
  }
}

/**
 * Batch analyzes uploaded PDF or image invoices 100% locally (with automatic OCR fallback for scans)
 * and flags potential duplicate invoices automatically.
 */
export async function analyzeInvoicesBatchLocally(
  files: RawInvoiceInputFile[],
  enableOcrForScans: boolean,
  onProgress?: (current: number, total: number, fileName: string) => void
): Promise<ParsedInvoiceRecord[]> {
  const results: ParsedInvoiceRecord[] = [];

  for (let i = 0; i < files.length; i++) {
    const f = files[i];
    onProgress?.(i + 1, files.length, f.fileName);

    const sha256Short = await computeShortSha256(f.bytes);
    const isPdf = /\.pdf$/i.test(f.fileName);
    let fullText = '';
    let usedOcr = false;

    if (isPdf) {
      const tempId = `inv_${Date.now()}_${i}`;
      try {
        const proxy = await getPdfjsProxy({
          id: tempId,
          name: f.fileName,
          bytes: f.bytes,
          pageCount: 1,
        });
        const maxPages = Math.min(proxy.numPages, 3);
        const chunks: string[] = [];
        for (let p = 1; p <= maxPages; p++) {
          const page = await proxy.getPage(p);
          const tc = await page.getTextContent();
          const lineMap: string[] = [];
          let lastY: number | null = null;
          for (const item of tc.items as Array<Record<string, unknown>>) {
            const s = typeof item.str === 'string' ? item.str : '';
            const tr = Array.isArray(item.transform) ? (item.transform as number[]) : null;
            const y = tr ? Math.round(Number(tr[5]) || 0) : 0;
            if (lastY !== null && Math.abs(y - lastY) > 5) {
              lineMap.push('\n');
            }
            lineMap.push(s + ' ');
            lastY = y;
          }
          chunks.push(lineMap.join(''));
        }
        fullText = chunks.join('\n');

        // Also check embedded Factur-X XML inside raw PDF bytes if present!
        const rawLatin = new TextDecoder('utf-8', { fatal: false }).decode(
          f.bytes.subarray(0, Math.min(f.bytes.byteLength, 512 * 1024))
        );
        const fxTotal = rawLatin.match(/<ram:GrandTotalAmount[^>]*>([\d.]+)<\/ram:GrandTotalAmount>/);
        const fxSeller = rawLatin.match(/<ram:SellerTradeParty>[\s\S]{0,600}?<ram:Name>([^<]+)<\/ram:Name>/);
        if (fxTotal || fxSeller) {
          fullText += `\nTotal TTC ${fxTotal?.[1] || ''}\n${fxSeller?.[1] || ''}`;
        }

        // Scanned PDF fallback -> OCR page 1
        if (enableOcrForScans && fullText.replace(/\s+/g, '').length < 25 && proxy.numPages >= 1) {
          const p1 = await proxy.getPage(1);
          const vp = p1.getViewport({ scale: 1.8 });
          const cv = document.createElement('canvas');
          cv.width = Math.max(1, Math.round(vp.width));
          cv.height = Math.max(1, Math.round(vp.height));
          const ctx = cv.getContext('2d');
          if (ctx) {
            ctx.fillStyle = '#ffffff';
            ctx.fillRect(0, 0, cv.width, cv.height);
            await p1.render({ canvasContext: ctx, viewport: vp }).promise;
            const ocrText = await runQuickOcrOnCanvas(cv);
            if (ocrText.trim()) {
              fullText = ocrText;
              usedOcr = true;
            }
          }
        }
      } catch {
        // ignore broken pdf
      } finally {
        clearPdfjsCache(tempId);
      }
    } else if (enableOcrForScans) {
      // Receipt image (.jpg, .png, .webp)
      const blob = new Blob([f.bytes as BlobPart]);
      const url = URL.createObjectURL(blob);
      try {
        const img = await new Promise<HTMLImageElement>((resolve, reject) => {
          const im = new Image();
          im.onload = () => resolve(im);
          im.onerror = reject;
          im.src = url;
        });
        const cv = document.createElement('canvas');
        cv.width = Math.min(2000, img.naturalWidth || 1200);
        cv.height = Math.round(
          ((img.naturalHeight || 1600) * cv.width) / Math.max(1, img.naturalWidth || 1200)
        );
        const ctx = cv.getContext('2d');
        if (ctx) {
          ctx.drawImage(img, 0, 0, cv.width, cv.height);
          fullText = await runQuickOcrOnCanvas(cv);
          usedOcr = true;
        }
      } catch {
        // ignore image decode error
      } finally {
        URL.revokeObjectURL(url);
      }
    }

    const invoiceDate = extractBestDate(fullText);
    const { vendor, category } = extractVendorAndCategory(fullText, f.fileName);
    const invoiceNumber = extractInvoiceNumber(fullText);
    const currency = detectCurrency(fullText);
    const { ht, tva, ttc } = extractInvoiceAmounts(fullText);

    const confidence: 'high' | 'medium' | 'review' =
      ttc !== null && vendor !== 'Fournisseur'
        ? 'high'
        : ttc !== null || vendor !== 'Fournisseur'
        ? 'medium'
        : 'review';

    results.push({
      id: f.id,
      originalFileName: f.fileName,
      filePath: f.filePath,
      bytes: f.bytes,
      sha256Short,
      usedOcr,
      invoiceDate,
      vendor,
      invoiceNumber,
      category,
      amountHt: ht,
      amountTva: tva,
      amountTtc: ttc,
      currency,
      confidence,
      selected: true,
    });
  }

  // Automatic Duplicate Detection (exact binary hash OR same vendor + same TTC > 0 + same date/number)
  for (let i = 0; i < results.length; i++) {
    for (let j = 0; j < i; j++) {
      const a = results[i];
      const b = results[j];
      const sameBinary = a.sha256Short === b.sha256Short && a.bytes.byteLength === b.bytes.byteLength;
      const sameBusinessKey =
        a.amountTtc !== null &&
        a.amountTtc > 0 &&
        a.amountTtc === b.amountTtc &&
        sanitizeSlug(a.vendor).toLowerCase() === sanitizeSlug(b.vendor).toLowerCase() &&
        (a.invoiceDate === b.invoiceDate ||
          (Boolean(a.invoiceNumber) && a.invoiceNumber === b.invoiceNumber));

      if (sameBinary || sameBusinessKey) {
        a.duplicateOfId = b.id;
        break;
      }
    }
  }

  return results;
}

/**
 * Generates an Excel-ready UTF-8 (with BOM) CSV accounting ledger.
 */
export function buildAccountingCsvBytes(
  records: ParsedInvoiceRecord[],
  patternId: InvoiceNamingPatternId
): Uint8Array {
  const sep = ';';
  const esc = (v: string | number | null | undefined) => {
    const s = v === null || v === undefined ? '' : String(v);
    if (s.includes(sep) || s.includes('"') || s.includes('\n')) {
      return `"${s.replace(/"/g, '""')}"`;
    }
    return s;
  };
  const fmtNum = (n: number | null) =>
    n === null ? '' : n.toFixed(2).replace('.', ',');

  const lines: string[] = [
    [
      'Date Facture',
      'Fournisseur',
      'Catégorie',
      'N° Facture',
      'Montant HT',
      'TVA',
      'Montant TTC',
      'Devise',
      'Statut Doublon',
      'Nouveau Nom Fichier',
      'Nom Original',
    ].join(sep),
  ];

  let sumHt = 0;
  let sumTva = 0;
  let sumTtc = 0;

  records.forEach((r, idx) => {
    const newName = buildRenamedInvoiceFileName(r, patternId, 0);
    if (!r.duplicateOfId) {
      sumHt += r.amountHt || 0;
      sumTva += r.amountTva || 0;
      sumTtc += r.amountTtc || 0;
    }
    lines.push(
      [
        esc(r.invoiceDate),
        esc(r.vendor),
        esc(r.category),
        esc(r.invoiceNumber || `PIECE-${idx + 1}`),
        esc(fmtNum(r.amountHt)),
        esc(fmtNum(r.amountTva)),
        esc(fmtNum(r.amountTtc)),
        esc(r.currency),
        esc(r.duplicateOfId ? 'DOUBLON DETECTE' : 'OK'),
        esc(newName),
        esc(r.originalFileName),
      ].join(sep)
    );
  });

  lines.push(
    [
      'TOTAL (hors doublons)',
      `${records.filter((r) => !r.duplicateOfId).length} pièces`,
      '',
      '',
      fmtNum(sumHt),
      fmtNum(sumTva),
      fmtNum(sumTtc),
      'EUR',
      '',
      '',
      '',
    ].join(sep)
  );

  const bomAndBody = '\uFEFF' + lines.join('\r\n');
  return new TextEncoder().encode(bomAndBody);
}

/**
 * Generates a styled Excel `.xls` (Spreadsheet HTML) file that opens directly in Microsoft Excel & LibreOffice Calc
 * with formatted columns, currency totals, and duplicate highlighting.
 */
export function buildAccountingExcelSpreadsheetBytes(
  records: ParsedInvoiceRecord[],
  patternId: InvoiceNamingPatternId
): Uint8Array {
  let sumHt = 0;
  let sumTva = 0;
  let sumTtc = 0;

  const rowsHtml = records
    .map((r) => {
      if (!r.duplicateOfId) {
        sumHt += r.amountHt || 0;
        sumTva += r.amountTva || 0;
        sumTtc += r.amountTtc || 0;
      }
      const newName = buildRenamedInvoiceFileName(r, patternId, 0);
      const bg = r.duplicateOfId ? ' style="background:#fee2e2;"' : '';
      return `<tr${bg}>
        <td>${r.invoiceDate}</td>
        <td><b>${r.vendor.replace(/[<>&]/g, '')}</b></td>
        <td>${r.category.replace(/[<>&]/g, '')}</td>
        <td>${(r.invoiceNumber || '-').replace(/[<>&]/g, '')}</td>
        <td align="right">${r.amountHt !== null ? r.amountHt.toFixed(2) : ''}</td>
        <td align="right">${r.amountTva !== null ? r.amountTva.toFixed(2) : ''}</td>
        <td align="right"><b>${r.amountTtc !== null ? r.amountTtc.toFixed(2) : ''}</b></td>
        <td>${r.currency}</td>
        <td>${r.duplicateOfId ? 'DOUBLON' : 'Valide'}</td>
        <td>${newName.replace(/[<>&]/g, '')}</td>
      </tr>`;
    })
    .join('\n');

  const html = `<html xmlns:o="urn:schemas-microsoft-com:office:office" xmlns:x="urn:schemas-microsoft-com:office:excel">
<head><meta charset="utf-8" /></head>
<body>
  <table border="1" cellspacing="0" cellpadding="6" style="border-collapse:collapse;font-family:Calibri,Arial,sans-serif;font-size:11pt;">
    <tr style="background:#0f172a;color:#ffffff;font-weight:bold;">
      <th>Date</th><th>Fournisseur</th><th>Catégorie</th><th>N° Facture</th>
      <th>Montant HT</th><th>TVA</th><th>Montant TTC</th><th>Devise</th><th>Statut</th><th>Fichier Renommé</th>
    </tr>
    ${rowsHtml}
    <tr style="background:#ecfdf5;font-weight:bold;">
      <td colspan="4">TOTAL COMPTABLE (Hors doublons)</td>
      <td align="right">${sumHt.toFixed(2)}</td>
      <td align="right">${sumTva.toFixed(2)}</td>
      <td align="right">${sumTtc.toFixed(2)}</td>
      <td>EUR</td>
      <td colspan="2">${records.filter((r) => !r.duplicateOfId).length} factures retenues</td>
    </tr>
  </table>
</body></html>`;

  return new TextEncoder().encode(html);
}

/**
 * Packages all selected invoices with their clean standardized filenames (optionally grouped into YYYY-MM folders)
 * + embeds both the CSV and Excel accounting summaries inside the `.zip`!
 */
export async function buildRenamedInvoicesZipBytes(
  records: ParsedInvoiceRecord[],
  patternId: InvoiceNamingPatternId,
  organizeByMonthFolder: boolean
): Promise<Uint8Array> {
  const zip = new JSZip();
  const usedNames = new Map<string, number>();

  for (const r of records) {
    if (!r.selected) continue;
    const baseCandidate = buildRenamedInvoiceFileName(r, patternId, 0);
    const folderPrefix = organizeByMonthFolder
      ? `${(r.invoiceDate || '0000-00').slice(0, 7)}/`
      : '';
    const key = `${folderPrefix}${baseCandidate}`.toLowerCase();
    const count = usedNames.get(key) || 0;
    usedNames.set(key, count + 1);

    const finalName =
      count === 0
        ? baseCandidate
        : buildRenamedInvoiceFileName(r, patternId, count);

    zip.file(`${folderPrefix}${finalName}`, r.bytes);
  }

  const activeRecords = records.filter((r) => r.selected);
  zip.file(
    'Recapitulatif_Comptable_Kaona.csv',
    buildAccountingCsvBytes(activeRecords, patternId)
  );
  zip.file(
    'Recapitulatif_Comptable_Kaona.xls',
    buildAccountingExcelSpreadsheetBytes(activeRecords, patternId)
  );

  return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
}
