import {
  PDFDocument,
  PDFName,
  PDFNumber,
  PDFOperator,
  PDFOperatorNames,
  StandardFonts,
  popGraphicsState,
  pushGraphicsState,
  rgb,
} from 'pdf-lib';
import { encryptPDF } from '@pdfsmaller/pdf-encrypt-lite';
import QRCode from 'qrcode';
import JSZip from 'jszip';
import * as pdfjsLib from 'pdfjs-dist';
import type {
  CropBoxNormalized,
  ExtractedImageItem,
  LoadedSourceDoc,
  MagicEnhancementConfig,
  MarkdownFontScale,
  MarkdownPageOrientation,
  PageDescriptor,
  ReadingComfortMode,
} from '../types/pdf';
import { getPdfjsProxy, renderPageToCanvas } from './pdfEngine';
import { getLocalTesseractWorkerOptions } from './tesseractConfig';
import { isPdfPasswordProtectionAvailable } from './platformFeatures';
import { SERVICES } from '../config/services';

/**
 * 1. QR CODE GENERATOR (High-DPI transparent/white PNG ready to place on any PDF page)
 */
export async function generateQrCodeBadgeDataUrl(options: {
  content: string;
  darkColor?: string;
  lightBackground?: boolean;
  caption?: string;
}): Promise<string> {
  const {
    content,
    darkColor = '#0f172a',
    lightBackground = true,
    caption = '',
  } = options;

  const qrCanvas = document.createElement('canvas');
  await QRCode.toCanvas(qrCanvas, content.trim() || SERVICES.site, {
    width: 420,
    margin: 2,
    color: {
      dark: darkColor,
      light: lightBackground ? '#ffffff' : '#00000000',
    },
    errorCorrectionLevel: 'M',
  });

  if (!caption.trim()) {
    return qrCanvas.toDataURL('image/png');
  }

  const outCanvas = document.createElement('canvas');
  const padBottom = 58;
  outCanvas.width = qrCanvas.width;
  outCanvas.height = qrCanvas.height + padBottom;
  const ctx = outCanvas.getContext('2d')!;

  if (lightBackground) {
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.roundRect(0, 0, outCanvas.width, outCanvas.height, 20);
    ctx.fill();
  }

  ctx.drawImage(qrCanvas, 0, 0);
  ctx.fillStyle = darkColor;
  ctx.font = '600 22px Inter, Helvetica, Arial, sans-serif';
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(caption.trim().slice(0, 34), outCanvas.width / 2, qrCanvas.height + padBottom / 2 - 4);

  return outCanvas.toDataURL('image/png');
}

/**
 * 2. MARKDOWN (.MD) / PLAIN TEXT (.TXT) -> MULTI-THEME STYLED VECTOR PDF CONVERTER
 */
function sanitizeWinAnsiText(input: string): string {
  return input
    .replace(/✅|☑️|✔️/g, '[OK] ')
    .replace(/❌|✖️/g, '[X] ')
    .replace(/⚠️|⚡/g, '[!] ')
    .replace(/💡|ℹ️/g, '[i] ')
    .replace(/🚀|✨|🔥|🎯/g, '[*] ')
    .replace(/📌|📍|🔹|🔸/g, '• ')
    .replace(/📁|📂|📄|📝/g, '[Doc] ')
    .replace(/🔧|⚙️|🛠️/g, '[Config] ')
    .replace(/🔒|🛡️/g, '[Sec] ')
    .replace(/[\u2018\u2019]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/\u2013/g, '-')
    .replace(/\u2014/g, ' -- ')
    .replace(/\u2026/g, '...')
    .replace(/\u2192/g, '->')
    .replace(/\u2190/g, '<-')
    .replace(/\u2194/g, '<->')
    .replace(/\u2713|\u2714/g, '[x]')
    .replace(/[^\x09\x0A\x0D\x20-\x7E\xA0-\xFF]/g, '');
}

interface MarkdownPdfThemePalette {
  pageBg: ReturnType<typeof rgb>;
  bannerBg: ReturnType<typeof rgb>;
  bannerTitle: ReturnType<typeof rgb>;
  bannerMeta: ReturnType<typeof rgb>;
  accent: ReturnType<typeof rgb>;
  accentSoft: ReturnType<typeof rgb>;
  h1: ReturnType<typeof rgb>;
  h2: ReturnType<typeof rgb>;
  h3: ReturnType<typeof rgb>;
  body: ReturnType<typeof rgb>;
  muted: ReturnType<typeof rgb>;
  codeBg: ReturnType<typeof rgb>;
  codeHeaderBg: ReturnType<typeof rgb>;
  codeBorder: ReturnType<typeof rgb>;
  codeText: ReturnType<typeof rgb>;
  codeAddText: ReturnType<typeof rgb>;
  codeDelText: ReturnType<typeof rgb>;
  inlineCodeBg: ReturnType<typeof rgb>;
  inlineCodeText: ReturnType<typeof rgb>;
  quoteBg: ReturnType<typeof rgb>;
  quoteBar: ReturnType<typeof rgb>;
  quoteText: ReturnType<typeof rgb>;
  tableHeaderBg: ReturnType<typeof rgb>;
  tableHeaderText: ReturnType<typeof rgb>;
  tableRowEvenBg: ReturnType<typeof rgb>;
  tableRowOddBg: ReturnType<typeof rgb>;
  tableBorder: ReturnType<typeof rgb>;
  ruleColor: ReturnType<typeof rgb>;
  checkBg: ReturnType<typeof rgb>;
}

function getMarkdownThemePalette(theme: ReadingComfortMode = 'normal'): MarkdownPdfThemePalette {
  switch (theme) {
    case 'claude-warm':
    case 'sepia':
      return {
        pageBg: rgb(0.969, 0.949, 0.91),
        bannerBg: rgb(0.16, 0.13, 0.11),
        bannerTitle: rgb(0.97, 0.94, 0.89),
        bannerMeta: rgb(0.84, 0.62, 0.48),
        accent: rgb(0.788, 0.392, 0.259),
        accentSoft: rgb(0.92, 0.86, 0.78),
        h1: rgb(0.14, 0.11, 0.09),
        h2: rgb(0.68, 0.31, 0.19),
        h3: rgb(0.26, 0.21, 0.17),
        body: rgb(0.16, 0.14, 0.12),
        muted: rgb(0.46, 0.41, 0.35),
        codeBg: rgb(0.925, 0.894, 0.839),
        codeHeaderBg: rgb(0.875, 0.835, 0.768),
        codeBorder: rgb(0.82, 0.77, 0.69),
        codeText: rgb(0.18, 0.15, 0.12),
        codeAddText: rgb(0.11, 0.48, 0.25),
        codeDelText: rgb(0.68, 0.18, 0.18),
        inlineCodeBg: rgb(0.905, 0.865, 0.8),
        inlineCodeText: rgb(0.66, 0.26, 0.15),
        quoteBg: rgb(0.94, 0.905, 0.85),
        quoteBar: rgb(0.788, 0.392, 0.259),
        quoteText: rgb(0.3, 0.25, 0.21),
        tableHeaderBg: rgb(0.24, 0.19, 0.16),
        tableHeaderText: rgb(0.97, 0.95, 0.91),
        tableRowEvenBg: rgb(0.945, 0.918, 0.87),
        tableRowOddBg: rgb(0.969, 0.949, 0.91),
        tableBorder: rgb(0.82, 0.77, 0.69),
        ruleColor: rgb(0.83, 0.78, 0.7),
        checkBg: rgb(0.788, 0.392, 0.259),
      };

    case 'dark-paper':
      return {
        pageBg: rgb(0.067, 0.086, 0.129),
        bannerBg: rgb(0.043, 0.055, 0.086),
        bannerTitle: rgb(0.95, 0.97, 1),
        bannerMeta: rgb(0.42, 0.72, 0.96),
        accent: rgb(0.22, 0.74, 0.97),
        accentSoft: rgb(0.11, 0.16, 0.24),
        h1: rgb(0.96, 0.98, 1),
        h2: rgb(0.38, 0.78, 0.98),
        h3: rgb(0.76, 0.86, 0.97),
        body: rgb(0.86, 0.9, 0.95),
        muted: rgb(0.54, 0.62, 0.73),
        codeBg: rgb(0.098, 0.125, 0.184),
        codeHeaderBg: rgb(0.125, 0.16, 0.235),
        codeBorder: rgb(0.18, 0.23, 0.33),
        codeText: rgb(0.88, 0.93, 0.98),
        codeAddText: rgb(0.3, 0.85, 0.55),
        codeDelText: rgb(0.96, 0.45, 0.48),
        inlineCodeBg: rgb(0.13, 0.17, 0.25),
        inlineCodeText: rgb(0.48, 0.83, 0.99),
        quoteBg: rgb(0.09, 0.12, 0.18),
        quoteBar: rgb(0.22, 0.74, 0.97),
        quoteText: rgb(0.74, 0.82, 0.92),
        tableHeaderBg: rgb(0.13, 0.18, 0.27),
        tableHeaderText: rgb(0.95, 0.98, 1),
        tableRowEvenBg: rgb(0.086, 0.11, 0.165),
        tableRowOddBg: rgb(0.067, 0.086, 0.129),
        tableBorder: rgb(0.18, 0.23, 0.33),
        ruleColor: rgb(0.17, 0.22, 0.31),
        checkBg: rgb(0.2, 0.72, 0.54),
      };

    case 'violet-kaona':
      return {
        pageBg: rgb(0.075, 0.051, 0.157),
        bannerBg: rgb(0.047, 0.031, 0.106),
        bannerTitle: rgb(0.96, 0.94, 1),
        bannerMeta: rgb(0.78, 0.56, 0.99),
        accent: rgb(0.753, 0.518, 0.988),
        accentSoft: rgb(0.15, 0.1, 0.28),
        h1: rgb(0.97, 0.95, 1),
        h2: rgb(0.82, 0.62, 0.99),
        h3: rgb(0.94, 0.68, 0.92),
        body: rgb(0.91, 0.89, 0.98),
        muted: rgb(0.62, 0.56, 0.78),
        codeBg: rgb(0.11, 0.075, 0.22),
        codeHeaderBg: rgb(0.145, 0.1, 0.285),
        codeBorder: rgb(0.25, 0.18, 0.44),
        codeText: rgb(0.93, 0.91, 0.99),
        codeAddText: rgb(0.35, 0.88, 0.62),
        codeDelText: rgb(0.98, 0.48, 0.62),
        inlineCodeBg: rgb(0.16, 0.11, 0.31),
        inlineCodeText: rgb(0.88, 0.68, 1),
        quoteBg: rgb(0.105, 0.07, 0.21),
        quoteBar: rgb(0.753, 0.518, 0.988),
        quoteText: rgb(0.82, 0.78, 0.95),
        tableHeaderBg: rgb(0.17, 0.115, 0.33),
        tableHeaderText: rgb(0.97, 0.95, 1),
        tableRowEvenBg: rgb(0.098, 0.067, 0.196),
        tableRowOddBg: rgb(0.075, 0.051, 0.157),
        tableBorder: rgb(0.24, 0.17, 0.42),
        ruleColor: rgb(0.22, 0.15, 0.38),
        checkBg: rgb(0.68, 0.38, 0.98),
      };

    case 'oled-black':
      return {
        pageBg: rgb(0, 0, 0),
        bannerBg: rgb(0.04, 0.04, 0.055),
        bannerTitle: rgb(0.96, 0.95, 0.86),
        bannerMeta: rgb(0.847, 0.808, 0.471),
        accent: rgb(0.847, 0.808, 0.471),
        accentSoft: rgb(0.08, 0.08, 0.1),
        h1: rgb(0.98, 0.98, 0.98),
        h2: rgb(0.88, 0.84, 0.52),
        h3: rgb(0.38, 0.86, 0.96),
        body: rgb(0.92, 0.92, 0.94),
        muted: rgb(0.55, 0.56, 0.62),
        codeBg: rgb(0.045, 0.048, 0.065),
        codeHeaderBg: rgb(0.08, 0.085, 0.11),
        codeBorder: rgb(0.16, 0.17, 0.22),
        codeText: rgb(0.93, 0.94, 0.96),
        codeAddText: rgb(0.32, 0.9, 0.56),
        codeDelText: rgb(0.98, 0.45, 0.48),
        inlineCodeBg: rgb(0.09, 0.095, 0.125),
        inlineCodeText: rgb(0.9, 0.85, 0.55),
        quoteBg: rgb(0.04, 0.042, 0.058),
        quoteBar: rgb(0.847, 0.808, 0.471),
        quoteText: rgb(0.78, 0.79, 0.84),
        tableHeaderBg: rgb(0.09, 0.095, 0.125),
        tableHeaderText: rgb(0.95, 0.92, 0.72),
        tableRowEvenBg: rgb(0.035, 0.038, 0.05),
        tableRowOddBg: rgb(0, 0, 0),
        tableBorder: rgb(0.16, 0.17, 0.22),
        ruleColor: rgb(0.15, 0.16, 0.2),
        checkBg: rgb(0.847, 0.808, 0.471),
      };

    case 'emerald-cyber':
      return {
        pageBg: rgb(0.027, 0.086, 0.071),
        bannerBg: rgb(0.016, 0.055, 0.045),
        bannerTitle: rgb(0.9, 0.99, 0.95),
        bannerMeta: rgb(0.25, 0.85, 0.62),
        accent: rgb(0.204, 0.827, 0.6),
        accentSoft: rgb(0.055, 0.16, 0.13),
        h1: rgb(0.93, 0.99, 0.96),
        h2: rgb(0.28, 0.88, 0.66),
        h3: rgb(0.55, 0.93, 0.79),
        body: rgb(0.84, 0.95, 0.9),
        muted: rgb(0.45, 0.68, 0.59),
        codeBg: rgb(0.047, 0.135, 0.11),
        codeHeaderBg: rgb(0.067, 0.18, 0.148),
        codeBorder: rgb(0.12, 0.3, 0.24),
        codeText: rgb(0.88, 0.97, 0.93),
        codeAddText: rgb(0.35, 0.94, 0.64),
        codeDelText: rgb(0.98, 0.48, 0.5),
        inlineCodeBg: rgb(0.07, 0.19, 0.155),
        inlineCodeText: rgb(0.38, 0.92, 0.72),
        quoteBg: rgb(0.043, 0.125, 0.102),
        quoteBar: rgb(0.204, 0.827, 0.6),
        quoteText: rgb(0.72, 0.89, 0.82),
        tableHeaderBg: rgb(0.075, 0.21, 0.17),
        tableHeaderText: rgb(0.92, 0.99, 0.96),
        tableRowEvenBg: rgb(0.04, 0.115, 0.095),
        tableRowOddBg: rgb(0.027, 0.086, 0.071),
        tableBorder: rgb(0.12, 0.29, 0.23),
        ruleColor: rgb(0.11, 0.27, 0.21),
        checkBg: rgb(0.18, 0.78, 0.55),
      };

    case 'ocean-midnight':
      return {
        pageBg: rgb(0.027, 0.075, 0.141),
        bannerBg: rgb(0.016, 0.047, 0.094),
        bannerTitle: rgb(0.92, 0.97, 1),
        bannerMeta: rgb(0.38, 0.68, 0.98),
        accent: rgb(0.376, 0.647, 0.98),
        accentSoft: rgb(0.06, 0.14, 0.26),
        h1: rgb(0.95, 0.98, 1),
        h2: rgb(0.44, 0.72, 0.99),
        h3: rgb(0.35, 0.85, 0.96),
        body: rgb(0.86, 0.93, 0.99),
        muted: rgb(0.48, 0.63, 0.79),
        codeBg: rgb(0.047, 0.118, 0.216),
        codeHeaderBg: rgb(0.067, 0.157, 0.278),
        codeBorder: rgb(0.13, 0.26, 0.44),
        codeText: rgb(0.9, 0.95, 1),
        codeAddText: rgb(0.32, 0.88, 0.6),
        codeDelText: rgb(0.98, 0.47, 0.5),
        inlineCodeBg: rgb(0.075, 0.17, 0.3),
        inlineCodeText: rgb(0.52, 0.8, 1),
        quoteBg: rgb(0.043, 0.11, 0.2),
        quoteBar: rgb(0.376, 0.647, 0.98),
        quoteText: rgb(0.75, 0.86, 0.97),
        tableHeaderBg: rgb(0.08, 0.18, 0.32),
        tableHeaderText: rgb(0.95, 0.98, 1),
        tableRowEvenBg: rgb(0.039, 0.098, 0.18),
        tableRowOddBg: rgb(0.027, 0.075, 0.141),
        tableBorder: rgb(0.13, 0.25, 0.42),
        ruleColor: rgb(0.12, 0.23, 0.39),
        checkBg: rgb(0.28, 0.62, 0.98),
      };

    case 'rose-dawn':
      return {
        pageBg: rgb(0.098, 0.051, 0.086),
        bannerBg: rgb(0.063, 0.031, 0.055),
        bannerTitle: rgb(0.99, 0.93, 0.96),
        bannerMeta: rgb(0.98, 0.52, 0.65),
        accent: rgb(0.984, 0.443, 0.522),
        accentSoft: rgb(0.19, 0.09, 0.16),
        h1: rgb(0.99, 0.94, 0.97),
        h2: rgb(0.99, 0.54, 0.64),
        h3: rgb(0.96, 0.72, 0.58),
        body: rgb(0.95, 0.88, 0.92),
        muted: rgb(0.68, 0.53, 0.62),
        codeBg: rgb(0.145, 0.075, 0.125),
        codeHeaderBg: rgb(0.19, 0.098, 0.165),
        codeBorder: rgb(0.32, 0.16, 0.27),
        codeText: rgb(0.97, 0.91, 0.95),
        codeAddText: rgb(0.36, 0.88, 0.62),
        codeDelText: rgb(0.99, 0.45, 0.52),
        inlineCodeBg: rgb(0.21, 0.105, 0.18),
        inlineCodeText: rgb(0.99, 0.64, 0.72),
        quoteBg: rgb(0.135, 0.068, 0.118),
        quoteBar: rgb(0.984, 0.443, 0.522),
        quoteText: rgb(0.88, 0.76, 0.83),
        tableHeaderBg: rgb(0.22, 0.11, 0.185),
        tableHeaderText: rgb(0.99, 0.94, 0.97),
        tableRowEvenBg: rgb(0.125, 0.065, 0.11),
        tableRowOddBg: rgb(0.098, 0.051, 0.086),
        tableBorder: rgb(0.3, 0.15, 0.25),
        ruleColor: rgb(0.27, 0.14, 0.23),
        checkBg: rgb(0.96, 0.38, 0.5),
      };

    case 'normal':
    case 'light-backdrop':
    default:
      return {
        pageBg: rgb(1, 1, 1),
        bannerBg: rgb(0.07, 0.085, 0.13),
        bannerTitle: rgb(0.98, 0.98, 1),
        bannerMeta: rgb(0.88, 0.84, 0.54),
        accent: rgb(0.15, 0.39, 0.92),
        accentSoft: rgb(0.93, 0.95, 0.99),
        h1: rgb(0.06, 0.09, 0.16),
        h2: rgb(0.12, 0.24, 0.52),
        h3: rgb(0.18, 0.23, 0.34),
        body: rgb(0.15, 0.18, 0.25),
        muted: rgb(0.45, 0.5, 0.58),
        codeBg: rgb(0.95, 0.96, 0.98),
        codeHeaderBg: rgb(0.89, 0.91, 0.95),
        codeBorder: rgb(0.82, 0.85, 0.91),
        codeText: rgb(0.13, 0.16, 0.24),
        codeAddText: rgb(0.08, 0.5, 0.24),
        codeDelText: rgb(0.75, 0.15, 0.18),
        inlineCodeBg: rgb(0.92, 0.94, 0.97),
        inlineCodeText: rgb(0.15, 0.28, 0.65),
        quoteBg: rgb(0.965, 0.975, 0.992),
        quoteBar: rgb(0.15, 0.39, 0.92),
        quoteText: rgb(0.28, 0.33, 0.43),
        tableHeaderBg: rgb(0.11, 0.15, 0.24),
        tableHeaderText: rgb(0.98, 0.99, 1),
        tableRowEvenBg: rgb(0.96, 0.97, 0.99),
        tableRowOddBg: rgb(1, 1, 1),
        tableBorder: rgb(0.82, 0.85, 0.9),
        ruleColor: rgb(0.84, 0.86, 0.9),
        checkBg: rgb(0.1, 0.62, 0.38),
      };
  }
}

export interface MarkdownToPdfOptions {
  theme?: ReadingComfortMode;
  fontScale?: MarkdownFontScale;
  orientation?: MarkdownPageOrientation;
}

export async function convertMarkdownOrTextToPdfBytes(
  rawText: string,
  title = 'Document Markdown Kaona',
  options: MarkdownToPdfOptions = {}
): Promise<Uint8Array> {
  const {
    theme = 'normal',
    fontScale = 'normal',
    orientation = 'portrait',
  } = options;

  const pal = getMarkdownThemePalette(theme);
  const scaleMult = fontScale === 'compact' ? 0.88 : fontScale === 'large' ? 1.15 : 1.0;

  const pdfDoc = await PDFDocument.create();
  pdfDoc.setTitle(title);
  pdfDoc.setCreator('Kaona Files Markdown Studio');
  pdfDoc.setProducer('Kaona Files Engine');

  const fontRegular = await pdfDoc.embedFont(StandardFonts.Helvetica);
  const fontBold = await pdfDoc.embedFont(StandardFonts.HelveticaBold);
  const fontItalic = await pdfDoc.embedFont(StandardFonts.HelveticaOblique);
  const fontMono = await pdfDoc.embedFont(StandardFonts.Courier);
  const fontMonoBold = await pdfDoc.embedFont(StandardFonts.CourierBold);

  const pageW = orientation === 'landscape' ? 841.89 : 595.28;
  const pageH = orientation === 'landscape' ? 595.28 : 841.89;
  const marginX = 46;
  const maxTextW = pageW - marginX * 2;

  const createThemedPage = () => {
    const p = pdfDoc.addPage([pageW, pageH]);
    p.drawRectangle({
      x: 0,
      y: 0,
      width: pageW,
      height: pageH,
      color: pal.pageBg,
    });
    return p;
  };

  let currentPage = createThemedPage();

  // Compute word count & reading time for top recap banner
  const wordCount = rawText.trim().split(/\s+/).filter(Boolean).length;
  const readMins = Math.max(1, Math.round(wordCount / 200));

  // Draw sleek top header banner on Page 1
  currentPage.drawRectangle({
    x: 0,
    y: pageH - 54,
    width: pageW,
    height: 54,
    color: pal.bannerBg,
  });
  currentPage.drawRectangle({
    x: 0,
    y: pageH - 56,
    width: pageW,
    height: 2.2,
    color: pal.accent,
  });
  currentPage.drawText(sanitizeWinAnsiText(title.slice(0, 68)), {
    x: marginX,
    y: pageH - 28,
    size: 12,
    font: fontBold,
    color: pal.bannerTitle,
  });
  currentPage.drawText(
    sanitizeWinAnsiText(
      `Synthese Markdown  •  ${wordCount} mots (~${readMins} min de lecture)  •  Kaona Files`
    ),
    {
      x: marginX,
      y: pageH - 43,
      size: 8.5,
      font: fontRegular,
      color: pal.bannerMeta,
    }
  );

  let cursorY = pageH - 80;

  const ensureSpace = (neededHeight: number) => {
    if (cursorY - neededHeight < 46) {
      currentPage = createThemedPage();
      cursorY = pageH - 48;
    }
  };

  const wrapLine = (
    text: string,
    font: typeof fontRegular,
    fontSize: number,
    availWidth: number
  ): string[] => {
    const clean = sanitizeWinAnsiText(text);
    if (!clean.trim()) return [''];
    const words = clean.split(/\s+/);
    const lines: string[] = [];
    let current = '';

    for (const word of words) {
      const candidate = current ? `${current} ${word}` : word;
      const w = font.widthOfTextAtSize(candidate, fontSize);
      if (w <= availWidth || !current) {
        current = candidate;
      } else {
        lines.push(current);
        current = word;
      }
    }
    if (current) lines.push(current);
    return lines;
  };

  // Draw inline rich text with **bold** and `code` pills on a single wrapped line
  const drawRichWrappedLine = (
    lineText: string,
    xStart: number,
    yPos: number,
    fontSize: number,
    defaultColor = pal.body,
    baseFont = fontRegular
  ) => {
    const tokenRegex = /(\*\*[^*]+\*\*|`[^`]+`)/g;
    const parts = lineText.split(tokenRegex).filter(Boolean);
    let curX = xStart;

    for (const part of parts) {
      if (part.startsWith('**') && part.endsWith('**') && part.length > 4) {
        const clean = sanitizeWinAnsiText(part.slice(2, -2));
        currentPage.drawText(clean, {
          x: curX,
          y: yPos,
          size: fontSize,
          font: fontBold,
          color: pal.h1,
        });
        curX += fontBold.widthOfTextAtSize(clean, fontSize);
      } else if (part.startsWith('`') && part.endsWith('`') && part.length > 2) {
        const clean = sanitizeWinAnsiText(part.slice(1, -1));
        const codeSize = fontSize * 0.91;
        const w = fontMonoBold.widthOfTextAtSize(clean, codeSize);
        currentPage.drawRectangle({
          x: curX - 2,
          y: yPos - 2.5,
          width: w + 6,
          height: fontSize + 3,
          color: pal.inlineCodeBg,
          borderColor: pal.codeBorder,
          borderWidth: 0.4,
        });
        currentPage.drawText(clean, {
          x: curX + 1,
          y: yPos,
          size: codeSize,
          font: fontMonoBold,
          color: pal.inlineCodeText,
        });
        curX += w + 5;
      } else {
        const clean = sanitizeWinAnsiText(part);
        currentPage.drawText(clean, {
          x: curX,
          y: yPos,
          size: fontSize,
          font: baseFont,
          color: defaultColor,
        });
        curX += baseFont.widthOfTextAtSize(clean, fontSize);
      }
    }
  };

  const rawLines = rawText.replace(/\r\n/g, '\n').split('\n');
  let i = 0;

  while (i < rawLines.length) {
    const rawLine = rawLines[i];
    const trimmed = rawLine.trim();

    // 1. Fenced Code Block (```lang ... ```)
    if (trimmed.startsWith('```')) {
      const langTag = sanitizeWinAnsiText(trimmed.slice(3).trim().toUpperCase()) || 'CODE';
      i++;
      const blockLines: string[] = [];
      while (i < rawLines.length && !rawLines[i].trim().startsWith('```')) {
        blockLines.push(rawLines[i]);
        i++;
      }
      i++; // skip closing ```

      const codeFontSize = 9 * scaleMult;
      const lineH = 13.5 * scaleMult;

      // Draw Code Block Header Bar
      ensureSpace(22 + lineH);
      currentPage.drawRectangle({
        x: marginX,
        y: cursorY - 14,
        width: maxTextW,
        height: 16,
        color: pal.codeHeaderBg,
        borderColor: pal.codeBorder,
        borderWidth: 0.6,
      });
      // 3 little terminal dots
      currentPage.drawCircle({ x: marginX + 10, y: cursorY - 6, size: 2.3, color: pal.accent });
      currentPage.drawCircle({ x: marginX + 18, y: cursorY - 6, size: 2.3, color: pal.muted });
      currentPage.drawCircle({ x: marginX + 26, y: cursorY - 6, size: 2.3, color: pal.muted });

      currentPage.drawText(langTag, {
        x: marginX + 38,
        y: cursorY - 9,
        size: 7.5,
        font: fontBold,
        color: pal.accent,
      });
      cursorY -= 16;

      if (blockLines.length === 0) blockLines.push(' ');

      for (const cLine of blockLines) {
        const expandedTabs = cLine.replace(/\t/g, '  ');
        const wrappedCode = wrapLine(expandedTabs || ' ', fontMono, codeFontSize, maxTextW - 22);
        const trimmedCode = expandedTabs.trim();
        const isAddDiff = trimmedCode.startsWith('+ ') || (langTag === 'DIFF' && trimmedCode.startsWith('+'));
        const isDelDiff = trimmedCode.startsWith('- ') || (langTag === 'DIFF' && trimmedCode.startsWith('-'));
        const isComment =
          trimmedCode.startsWith('//') ||
          trimmedCode.startsWith('# ') ||
          trimmedCode.startsWith('/*');

        const lineColor = isAddDiff
          ? pal.codeAddText
          : isDelDiff
          ? pal.codeDelText
          : isComment
          ? pal.muted
          : pal.codeText;

        for (const cl of wrappedCode) {
          ensureSpace(lineH + 2);
          currentPage.drawRectangle({
            x: marginX,
            y: cursorY - lineH + 3,
            width: maxTextW,
            height: lineH,
            color: pal.codeBg,
          });
          currentPage.drawLine({
            start: { x: marginX, y: cursorY - lineH + 3 },
            end: { x: marginX, y: cursorY + 3 },
            thickness: 1.5,
            color: pal.accent,
          });
          currentPage.drawText(cl, {
            x: marginX + 10,
            y: cursorY - lineH + 6.5,
            size: codeFontSize,
            font: fontMono,
            color: lineColor,
          });
          cursorY -= lineH;
        }
      }
      cursorY -= 8;
      continue;
    }

    // 2. Markdown Pipe Table (| Col 1 | Col 2 |)
    if (trimmed.startsWith('|') && trimmed.endsWith('|') && trimmed.length > 2) {
      const tableLines: string[] = [];
      while (
        i < rawLines.length &&
        rawLines[i].trim().startsWith('|') &&
        rawLines[i].trim().endsWith('|')
      ) {
        tableLines.push(rawLines[i].trim());
        i++;
      }

      const parsedRows = tableLines
        .filter((tl) => !/^\|[\s:|-]+\|$/.test(tl)) // filter out |---|---| separator row
        .map((tl) =>
          tl
            .slice(1, -1)
            .split('|')
            .map((cell) => cell.trim().replace(/\*\*(.*?)\*\*/g, '$1').replace(/`(.*?)`/g, '$1'))
        );

      if (parsedRows.length > 0) {
        const colCount = Math.max(1, ...parsedRows.map((r) => r.length));
        const colW = maxTextW / colCount;
        const cellFontSize = 8.8 * scaleMult;
        const cellLineH = 12 * scaleMult;

        cursorY -= 4;
        parsedRows.forEach((rowCells, rIdx) => {
          const wrappedCells = Array.from({ length: colCount }, (_, cIdx) =>
            wrapLine(rowCells[cIdx] || '', rIdx === 0 ? fontBold : fontRegular, cellFontSize, colW - 12)
          );
          const maxCellLines = Math.max(1, ...wrappedCells.map((wc) => wc.length));
          const rowH = maxCellLines * cellLineH + 8;

          ensureSpace(rowH + 4);
          const rowTopY = cursorY + 4;
          const rowBottomY = rowTopY - rowH;

          currentPage.drawRectangle({
            x: marginX,
            y: rowBottomY,
            width: maxTextW,
            height: rowH,
            color:
              rIdx === 0
                ? pal.tableHeaderBg
                : rIdx % 2 === 1
                ? pal.tableRowEvenBg
                : pal.tableRowOddBg,
            borderColor: pal.tableBorder,
            borderWidth: 0.6,
          });

          for (let cIdx = 0; cIdx < colCount; cIdx++) {
            const cellX = marginX + cIdx * colW;
            if (cIdx > 0) {
              currentPage.drawLine({
                start: { x: cellX, y: rowBottomY },
                end: { x: cellX, y: rowTopY },
                thickness: 0.5,
                color: pal.tableBorder,
              });
            }
            const linesInCell = wrappedCells[cIdx];
            linesInCell.forEach((cl, lineIdx) => {
              currentPage.drawText(cl, {
                x: cellX + 6,
                y: rowTopY - 12 - lineIdx * cellLineH,
                size: cellFontSize,
                font: rIdx === 0 ? fontBold : fontRegular,
                color: rIdx === 0 ? pal.tableHeaderText : pal.body,
              });
            });
          }

          cursorY -= rowH;
        });
        cursorY -= 8;
        continue;
      }
    }

    if (!trimmed) {
      cursorY -= 8 * scaleMult;
      i++;
      continue;
    }

    // 3. Horizontal Rule
    if (/^(-{3,}|\*{3,}|_{3,})$/.test(trimmed)) {
      ensureSpace(16);
      currentPage.drawLine({
        start: { x: marginX, y: cursorY },
        end: { x: pageW - marginX, y: cursorY },
        thickness: 0.9,
        color: pal.ruleColor,
      });
      cursorY -= 14;
      i++;
      continue;
    }

    // 4. Headings (#, ##, ###, ####)
    const headingMatch = trimmed.match(/^(#{1,4})\s+(.*)$/);
    if (headingMatch) {
      const level = headingMatch[1].length;
      const hText = headingMatch[2].replace(/\*\*/g, '').replace(/`(.*?)`/g, '$1');
      const hSize =
        (level === 1 ? 18 : level === 2 ? 14 : level === 3 ? 11.8 : 10.6) * scaleMult;
      const hLineStep = hSize * 1.32;
      const hColor = level === 1 ? pal.h1 : level === 2 ? pal.h2 : pal.h3;

      const wrapped = wrapLine(hText, fontBold, hSize, maxTextW);
      ensureSpace(wrapped.length * hLineStep + 14);
      cursorY -= level <= 2 ? 6 : 3;

      for (const l of wrapped) {
        currentPage.drawText(l, {
          x: marginX,
          y: cursorY,
          size: hSize,
          font: fontBold,
          color: hColor,
        });
        cursorY -= hLineStep;
      }

      if (level === 1 || level === 2) {
        currentPage.drawLine({
          start: { x: marginX, y: cursorY + hLineStep * 0.48 },
          end: {
            x: level === 1 ? pageW - marginX : marginX + Math.min(maxTextW, 180),
            y: cursorY + hLineStep * 0.48,
          },
          thickness: level === 1 ? 1.2 : 0.8,
          color: level === 1 ? pal.accent : pal.ruleColor,
        });
        cursorY -= 4;
      }
      i++;
      continue;
    }

    // 5. Blockquote & Callouts (> ...)
    if (trimmed.startsWith('>')) {
      const qText = trimmed.replace(/^>\s*/, '');
      const fSize = 10.2 * scaleMult;
      const lineH = 14.5 * scaleMult;
      const wrapped = wrapLine(qText.replace(/\*\*/g, ''), fontItalic, fSize, maxTextW - 22);
      ensureSpace(wrapped.length * lineH + 6);

      for (const l of wrapped) {
        currentPage.drawRectangle({
          x: marginX,
          y: cursorY - 4,
          width: maxTextW,
          height: lineH,
          color: pal.quoteBg,
        });
        currentPage.drawRectangle({
          x: marginX,
          y: cursorY - 4,
          width: 3.2,
          height: lineH,
          color: pal.quoteBar,
        });
        currentPage.drawText(l, {
          x: marginX + 12,
          y: cursorY,
          size: fSize,
          font: fontItalic,
          color: pal.quoteText,
        });
        cursorY -= lineH;
      }
      cursorY -= 3;
      i++;
      continue;
    }

    // 6. Task List / Checklist (- [x] or - [ ])
    const taskMatch = trimmed.match(/^[-*•]\s+\[([ xX])\]\s+(.*)$/);
    if (taskMatch) {
      const isChecked = taskMatch[1].toLowerCase() === 'x';
      const body = taskMatch[2];
      const fSize = 10.3 * scaleMult;
      const lineH = 15 * scaleMult;
      const plainForWrap = body.replace(/\*\*(.*?)\*\*/g, '$1').replace(/`(.*?)`/g, '$1');
      const wrapped = wrapLine(plainForWrap, fontRegular, fSize, maxTextW - 22);
      ensureSpace(wrapped.length * lineH + 4);

      wrapped.forEach((l, idx) => {
        if (idx === 0) {
          const boxSize = 9.5 * scaleMult;
          const boxX = marginX + 2;
          const boxY = cursorY - 1;
          currentPage.drawRectangle({
            x: boxX,
            y: boxY,
            width: boxSize,
            height: boxSize,
            color: isChecked ? pal.checkBg : pal.pageBg,
            borderColor: isChecked ? pal.checkBg : pal.muted,
            borderWidth: 1,
          });
          if (isChecked) {
            currentPage.drawLine({
              start: { x: boxX + boxSize * 0.2, y: boxY + boxSize * 0.48 },
              end: { x: boxX + boxSize * 0.44, y: boxY + boxSize * 0.22 },
              thickness: 1.4,
              color: rgb(1, 1, 1),
            });
            currentPage.drawLine({
              start: { x: boxX + boxSize * 0.44, y: boxY + boxSize * 0.22 },
              end: { x: boxX + boxSize * 0.82, y: boxY + boxSize * 0.78 },
              thickness: 1.4,
              color: rgb(1, 1, 1),
            });
          }
        }
        if (idx === 0 && wrapped.length === 1) {
          drawRichWrappedLine(body, marginX + 18, cursorY, fSize, pal.body);
        } else {
          currentPage.drawText(l, {
            x: marginX + 18,
            y: cursorY,
            size: fSize,
            font: fontRegular,
            color: pal.body,
          });
        }
        cursorY -= lineH;
      });
      i++;
      continue;
    }

    // 7. Bullet or Numbered List
    if (/^([-*•]|\d+[.)])\s+/.test(trimmed)) {
      const isBullet = /^[-*•]\s+/.test(trimmed);
      const prefix = isBullet ? '•' : `${trimmed.split(/\s+/)[0]}`;
      const body = trimmed.replace(/^([-*•]|\d+[.)])\s+/, '');
      const fSize = 10.3 * scaleMult;
      const lineH = 15 * scaleMult;
      const plainForWrap = body.replace(/\*\*(.*?)\*\*/g, '$1').replace(/`(.*?)`/g, '$1');
      const wrapped = wrapLine(plainForWrap, fontRegular, fSize, maxTextW - 18);
      ensureSpace(wrapped.length * lineH + 3);

      wrapped.forEach((l, idx) => {
        if (idx === 0) {
          currentPage.drawText(sanitizeWinAnsiText(prefix), {
            x: marginX + 3,
            y: cursorY,
            size: fSize,
            font: fontBold,
            color: pal.accent,
          });
        }
        if (idx === 0 && wrapped.length === 1) {
          drawRichWrappedLine(body, marginX + 18, cursorY, fSize, pal.body);
        } else {
          currentPage.drawText(l, {
            x: marginX + 18,
            y: cursorY,
            size: fSize,
            font: fontRegular,
            color: pal.body,
          });
        }
        cursorY -= lineH;
      });
      i++;
      continue;
    }

    // 8. Regular Paragraph
    const fSize = 10.4 * scaleMult;
    const lineH = 15.2 * scaleMult;
    const plainForWrap = trimmed
      .replace(/\*\*(.*?)\*\*/g, '$1')
      .replace(/\*(.*?)\*/g, '$1')
      .replace(/`(.*?)`/g, '$1');
    const wrapped = wrapLine(plainForWrap, fontRegular, fSize, maxTextW);
    ensureSpace(wrapped.length * lineH + 4);

    if (wrapped.length === 1) {
      drawRichWrappedLine(trimmed, marginX, cursorY, fSize, pal.body);
      cursorY -= lineH;
    } else {
      for (const l of wrapped) {
        currentPage.drawText(l, {
          x: marginX,
          y: cursorY,
          size: fSize,
          font: fontRegular,
          color: pal.body,
        });
        cursorY -= lineH;
      }
    }
    i++;
  }

  // Add subtle footer & page numbers at bottom of all pages
  const totalPages = pdfDoc.getPageCount();
  for (let pIdx = 0; pIdx < totalPages; pIdx++) {
    const p = pdfDoc.getPage(pIdx);
    const numStr = `Page ${pIdx + 1} / ${totalPages}`;
    const numW = fontRegular.widthOfTextAtSize(numStr, 8.5);
    p.drawText(sanitizeWinAnsiText(title.slice(0, 48)), {
      x: marginX,
      y: 20,
      size: 8,
      font: fontRegular,
      color: pal.muted,
    });
    p.drawText(numStr, {
      x: pageW - marginX - numW,
      y: 20,
      size: 8.5,
      font: fontBold,
      color: pal.muted,
    });
  }

  return pdfDoc.save();
}

/**
 * 3. EXTRACT TEXT, MARKDOWN (.MD), AND STRUCTURED JSON FROM PDF WORKSPACE
 */
export async function extractTextAndMarkdownFromWorkspace(
  sourceDocs: LoadedSourceDoc[],
  pages: PageDescriptor[],
  docTitle = 'Document'
): Promise<{
  plainText: string;
  markdown: string;
  jsonString: string;
  totalWords: number;
}> {
  const mdSections: string[] = [`# ${docTitle}\n`];
  const txtSections: string[] = [];
  const jsonPages: Array<{
    pageNumber: number;
    lines: string[];
    wordCount: number;
  }> = [];

  let totalWords = 0;

  for (let i = 0; i < pages.length; i++) {
    const pageDesc = pages[i];
    const src = sourceDocs.find((s) => s.id === pageDesc.sourceDocId);
    if (!src) continue;

    const proxy = await getPdfjsProxy(src);
    const pdfPage = await proxy.getPage(pageDesc.sourcePageIndex + 1);
    const textContent = await pdfPage.getTextContent();

    // Group items by Y coordinate (tolerance 4 pts)
    const rows: Array<{ y: number; fontSize: number; parts: Array<{ x: number; str: string }> }> = [];

    for (const item of textContent.items) {
      if (!('str' in item) || !item.str.trim()) continue;
      const tr = item.transform as number[];
      const x = tr[4] || 0;
      const y = tr[5] || 0;
      const fSize = Math.abs(tr[0] || tr[3] || 11);

      let row = rows.find((r) => Math.abs(r.y - y) < 4.5);
      if (!row) {
        row = { y, fontSize: fSize, parts: [] };
        rows.push(row);
      }
      row.parts.push({ x, str: item.str });
      if (fSize > row.fontSize) row.fontSize = fSize;
    }

    rows.sort((a, b) => b.y - a.y);

    const pageLinesTxt: string[] = [];
    const pageLinesMd: string[] = [`## Page ${i + 1}\n`];

    for (const row of rows) {
      row.parts.sort((a, b) => a.x - b.x);
      const lineStr = row.parts.map((p) => p.str).join(' ').replace(/\s+/g, ' ').trim();
      if (!lineStr) continue;

      pageLinesTxt.push(lineStr);
      const words = lineStr.split(/\s+/).filter(Boolean).length;
      totalWords += words;

      if (row.fontSize >= 14.5) {
        pageLinesMd.push(`### ${lineStr}`);
      } else if (/^([-•*]|\d+[.)])\s+/.test(lineStr)) {
        pageLinesMd.push(`- ${lineStr.replace(/^([-•*]|\d+[.)])\s+/, '')}`);
      } else {
        pageLinesMd.push(lineStr);
      }
    }

    txtSections.push(`--- PAGE ${i + 1} ---\n${pageLinesTxt.join('\n')}`);
    mdSections.push(pageLinesMd.join('\n\n'));
    jsonPages.push({
      pageNumber: i + 1,
      lines: pageLinesTxt,
      wordCount: pageLinesTxt.join(' ').split(/\s+/).filter(Boolean).length,
    });
  }

  return {
    plainText: txtSections.join('\n\n'),
    markdown: mdSections.join('\n\n'),
    jsonString: JSON.stringify(
      {
        title: docTitle,
        pageCount: pages.length,
        totalWords,
        extractedAt: new Date().toISOString(),
        pages: jsonPages,
      },
      null,
      2
    ),
    totalWords,
  };
}

/**
 * 4. LOCAL OCR ON SCANNED PAGE / IMAGE VIA TESSERACT.JS
 */
export async function runLocalOcrOnPage(
  sourceDoc: LoadedSourceDoc,
  pageDesc: PageDescriptor,
  lang: 'fra+eng' | 'fra' | 'eng' = 'fra+eng',
  onProgress?: (percent: number, status: string) => void
): Promise<string> {
  const canvas = document.createElement('canvas');
  await renderPageToCanvas(sourceDoc, pageDesc, canvas, 2.2, false);

  const { createWorker } = await import('tesseract.js');
  const localOpts = getLocalTesseractWorkerOptions();
  const worker = await createWorker(lang, 1, {
    ...localOpts,
    logger: (m) => {
      if (onProgress && typeof m.progress === 'number') {
        onProgress(Math.round(m.progress * 100), m.status || 'Reconnaissance OCR…');
      }
    },
  });

  try {
    const ret = await worker.recognize(canvas);
    return ret.data.text || '';
  } finally {
    await worker.terminate();
  }
}

/**
 * 5. EXTRACT ALL IMAGES FROM PDF (Embedded XObjects + High-Res Page Visuals)
 */
export async function extractAllImagesFromWorkspace(
  sourceDocs: LoadedSourceDoc[],
  pages: PageDescriptor[]
): Promise<ExtractedImageItem[]> {
  const extracted: ExtractedImageItem[] = [];

  for (let i = 0; i < pages.length; i++) {
    const pageDesc = pages[i];
    const src = sourceDocs.find((s) => s.id === pageDesc.sourceDocId);
    if (!src) continue;

    const proxy = await getPdfjsProxy(src);
    const pdfPage = await proxy.getPage(pageDesc.sourcePageIndex + 1);

    let foundEmbeddedOnPage = 0;
    try {
      const opList = await pdfPage.getOperatorList();
      const seenNames = new Set<string>();

      for (let j = 0; j < opList.fnArray.length; j++) {
        const fn = opList.fnArray[j];
        if (
          fn === pdfjsLib.OPS.paintImageXObject ||
          fn === pdfjsLib.OPS.paintImageXObjectRepeat
        ) {
          const objId = opList.argsArray[j]?.[0];
          if (typeof objId === 'string' && !seenNames.has(objId)) {
            seenNames.add(objId);
            const imgObj = await new Promise<any>((resolve) => {
              try {
                if (pdfPage.objs.has(objId)) {
                  resolve(pdfPage.objs.get(objId));
                } else if (pdfPage.commonObjs.has(objId)) {
                  resolve(pdfPage.commonObjs.get(objId));
                } else {
                  resolve(null);
                }
              } catch {
                resolve(null);
              }
            });

            if (imgObj && imgObj.width >= 24 && imgObj.height >= 24) {
              const c = document.createElement('canvas');
              c.width = imgObj.width;
              c.height = imgObj.height;
              const ctx = c.getContext('2d')!;

              if (imgObj.bitmap) {
                ctx.drawImage(imgObj.bitmap, 0, 0);
              } else if (imgObj.data) {
                const imgData = ctx.createImageData(imgObj.width, imgObj.height);
                const srcData = imgObj.data as Uint8ClampedArray;
                if (srcData.length === imgObj.width * imgObj.height * 4) {
                  imgData.data.set(srcData);
                } else if (srcData.length === imgObj.width * imgObj.height * 3) {
                  let dstIdx = 0;
                  for (let k = 0; k < srcData.length; k += 3) {
                    imgData.data[dstIdx++] = srcData[k];
                    imgData.data[dstIdx++] = srcData[k + 1];
                    imgData.data[dstIdx++] = srcData[k + 2];
                    imgData.data[dstIdx++] = 255;
                  }
                }
                ctx.putImageData(imgData, 0, 0);
              }

              const dataUrl = c.toDataURL('image/png');
              const base64 = dataUrl.split(',')[1] || '';
              if (base64) {
                const bin = atob(base64);
                const bytes = new Uint8Array(bin.length);
                for (let b = 0; b < bin.length; b++) bytes[b] = bin.charCodeAt(b);
                foundEmbeddedOnPage++;
                extracted.push({
                  id: `img_p${i + 1}_${foundEmbeddedOnPage}`,
                  pageNumber: i + 1,
                  name: `page-${i + 1}-image-${foundEmbeddedOnPage}.png`,
                  width: imgObj.width,
                  height: imgObj.height,
                  dataUrl,
                  bytes,
                });
              }
            }
          }
        }
      }
    } catch {
      // Fallback to high-res page snapshot below
    }

    // Also include high-DPI page render if no standalone XObject bitmap was found on this page
    if (foundEmbeddedOnPage === 0) {
      const c = document.createElement('canvas');
      await renderPageToCanvas(src, pageDesc, c, 2.0, false);
      const dataUrl = c.toDataURL('image/png');
      const base64 = dataUrl.split(',')[1] || '';
      const bin = atob(base64);
      const bytes = new Uint8Array(bin.length);
      for (let b = 0; b < bin.length; b++) bytes[b] = bin.charCodeAt(b);

      extracted.push({
        id: `img_page_full_${i + 1}`,
        pageNumber: i + 1,
        name: `page-${String(i + 1).padStart(2, '0')}-complet.png`,
        width: c.width,
        height: c.height,
        dataUrl,
        bytes,
      });
    }
  }

  return extracted;
}

export async function packExtractedImagesToZip(items: ExtractedImageItem[]): Promise<Uint8Array> {
  const zip = new JSZip();
  for (const item of items) {
    zip.file(item.name, item.bytes);
  }
  return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
}

/**
 * 6. PASSWORD LOCK (128-bit RC4/PDF Standard Security Handler) & PASSWORD UNLOCK
 */
export async function encryptPdfBytesWithPassword(
  pdfBytes: Uint8Array,
  userPassword: string,
  options?: {
    ownerPassword?: string;
    allowPrinting?: boolean;
    allowCopying?: boolean;
    allowModifying?: boolean;
  }
): Promise<Uint8Array> {
  if (!userPassword.trim()) return pdfBytes;
  if (!isPdfPasswordProtectionAvailable()) {
    throw new Error('PDF password protection is not available on iOS.');
  }
  return encryptPDF(pdfBytes, userPassword, {
    ownerPassword: options?.ownerPassword || userPassword,
    allowPrinting: options?.allowPrinting ?? true,
    allowCopying: options?.allowCopying ?? true,
    allowModifying: options?.allowModifying ?? false,
    allowAnnotating: options?.allowModifying ?? false,
  });
}

/**
 * Checks whether raw PDF bytes require a user password to open in PDF.js.
 */
export async function checkIfPdfRequiresPassword(pdfBytes: Uint8Array): Promise<boolean> {
  try {
    const copy = new Uint8Array(pdfBytes.length);
    copy.set(pdfBytes);
    const loadingTask = pdfjsLib.getDocument({ data: copy, isEvalSupported: false, enableXfa: false });
    const proxy = await loadingTask.promise;
    await proxy.destroy();
    return false;
  } catch (err: unknown) {
    const e = err as { name?: string; message?: string };
    const msg = `${e?.name || ''} ${e?.message || ''}`.toLowerCase();
    return (
      msg.includes('password') ||
      msg.includes('encrypted') ||
      e?.name === 'PasswordException'
    );
  }
}

export async function unlockPasswordProtectedPdfBytes(
  encryptedBytes: Uint8Array,
  password: string
): Promise<Uint8Array> {
  try {
    const copy = new Uint8Array(encryptedBytes.length);
    copy.set(encryptedBytes);
    const loadingTask = pdfjsLib.getDocument({
      data: copy,
      password: password || undefined,
      isEvalSupported: false,
      enableXfa: false,
    });
    const pdfProxy = await loadingTask.promise;
    const outPdf = await PDFDocument.create();
    outPdf.setProducer('Kaona Files Unlocked Engine');
    const ocrFont = await outPdf.embedFont(StandardFonts.Helvetica);

    const canvas = document.createElement('canvas');
    for (let i = 1; i <= pdfProxy.numPages; i++) {
      const page = await pdfProxy.getPage(i);
      const vp1 = page.getViewport({ scale: 1 });
      const vpRender = page.getViewport({ scale: 2.2 });
      canvas.width = Math.floor(vpRender.width);
      canvas.height = Math.floor(vpRender.height);
      const ctx = canvas.getContext('2d')!;
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      await page.render({ canvasContext: ctx, viewport: vpRender }).promise;

      const jpgDataUrl = canvas.toDataURL('image/jpeg', 0.92);
      const base64 = jpgDataUrl.split(',')[1];
      const bin = atob(base64);
      const bytes = new Uint8Array(bin.length);
      for (let b = 0; b < bin.length; b++) bytes[b] = bin.charCodeAt(b);

      const embedded = await outPdf.embedJpg(bytes);
      const newPage = outPdf.addPage([vp1.width, vp1.height]);
      newPage.drawImage(embedded, {
        x: 0,
        y: 0,
        width: vp1.width,
        height: vp1.height,
      });

      // Preserve selectable & searchable native text via ISO 32000-1 invisible text layer (3 Tr)
      try {
        const textContent = await page.getTextContent();
        if (textContent.items.length > 0) {
          newPage.pushOperators(
            pushGraphicsState(),
            PDFOperator.of(PDFOperatorNames.SetTextRenderingMode, [PDFNumber.of(3)])
          );
          for (const item of textContent.items) {
            if (!('str' in item) || !item.str) continue;
            const safeStr = sanitizeWinAnsiText(item.str);
            if (!safeStr.trim()) continue;
            const tr = item.transform as number[];
            const tx = Number(tr[4] || 0);
            const ty = Number(tr[5] || 0);
            const fSize = Math.max(4, Math.min(96, Math.hypot(tr[2] || 0, tr[3] || 11)));
            const targetW = typeof item.width === 'number' && item.width > 0 ? item.width : 0;
            const natW = ocrFont.widthOfTextAtSize(safeStr, fSize);
            if (targetW > 1 && natW > 0.5) {
              const hScale = Math.max(35, Math.min(240, (targetW / natW) * 100));
              newPage.pushOperators(
                PDFOperator.of(PDFOperatorNames.SetTextHorizontalScaling, [
                  PDFNumber.of(Number(hScale.toFixed(1))),
                ])
              );
            }
            newPage.drawText(safeStr, {
              x: Math.max(0, Math.min(vp1.width - 2, tx)),
              y: Math.max(0, Math.min(vp1.height - 2, ty)),
              size: fSize,
              font: ocrFont,
            });
          }
          newPage.pushOperators(popGraphicsState());
        }
      } catch {
        // non-blocking text preservation
      }
    }
    await pdfProxy.destroy();
    return outPdf.save();
  } catch {
    throw new Error('Mot de passe incorrect ou fichier PDF illisible');
  }
}

/**
 * 7. SANITIZER (ANTI-TRACKING) & CORRUPTED PDF REPAIR
 */
export async function sanitizeAndRepairPdfBytes(
  pdfBytes: Uint8Array,
  deepRebuild = false
): Promise<Uint8Array> {
  if (!deepRebuild) {
    try {
      const srcDoc = await PDFDocument.load(pdfBytes, {
        ignoreEncryption: true,
        updateMetadata: false,
      });
      const cleanDoc = await PDFDocument.create();
      const indices = srcDoc.getPageIndices();
      // Strip page-level annotations and actions on the source pages, BEFORE copyPages: deleting
      // them on the copies is too late, copyPages has already copied everything they reference
      // (other pages included) into the clean file.
      for (const index of indices) {
        const node = srcDoc.getPage(index).node;
        node.delete(PDFName.of('Annots'));
        node.delete(PDFName.of('AA'));
        node.delete(PDFName.of('B'));
      }
      const copiedPages = await cleanDoc.copyPages(srcDoc, indices);
      for (const p of copiedPages) {
        cleanDoc.addPage(p);
      }
      cleanDoc.setTitle('');
      cleanDoc.setAuthor('');
      cleanDoc.setSubject('');
      cleanDoc.setKeywords([]);
      cleanDoc.setCreator('Kaona Files Sanitizer');
      cleanDoc.setProducer('Kaona Files Sanitizer');
      return await cleanDoc.save({ useObjectStreams: true });
    } catch {
      // Fall through to deep visual stream reconstruction
    }
  }

  return unlockPasswordProtectedPdfBytes(pdfBytes, '');
}

/**
 * 8. 4-UP GRID (4 PAGES PER A4 SHEET) & BOOKLET IMPOSITION (MODE LIVRET PLIABLE)
 */
export async function createFourUpPdfBytes(sourcePdfBytes: Uint8Array): Promise<Uint8Array> {
  const srcDoc = await PDFDocument.load(sourcePdfBytes, { ignoreEncryption: true });
  const outDoc = await PDFDocument.create();
  const pageCount = srcDoc.getPageCount();

  const sheetW = 595.28;
  const sheetH = 841.89;
  const margin = 18;
  const cellW = (sheetW - margin * 3) / 2;
  const cellH = (sheetH - margin * 3) / 2;

  for (let i = 0; i < pageCount; i += 4) {
    const sheet = outDoc.addPage([sheetW, sheetH]);
    for (let slot = 0; slot < 4; slot++) {
      const pIdx = i + slot;
      if (pIdx >= pageCount) break;
      const [embedded] = await outDoc.embedPdf(srcDoc, [pIdx]);
      const col = slot % 2;
      const row = Math.floor(slot / 2); // 0 = top row, 1 = bottom row
      const scale = Math.min(cellW / embedded.width, cellH / embedded.height);
      const drawW = embedded.width * scale;
      const drawH = embedded.height * scale;

      const cellX = margin + col * (cellW + margin);
      const cellY = row === 0 ? margin + cellH + margin : margin;

      sheet.drawPage(embedded, {
        x: cellX + (cellW - drawW) / 2,
        y: cellY + (cellH - drawH) / 2,
        width: drawW,
        height: drawH,
      });
    }
  }
  return outDoc.save();
}

export async function createBookletPdfBytes(sourcePdfBytes: Uint8Array): Promise<Uint8Array> {
  const srcDoc = await PDFDocument.load(sourcePdfBytes, { ignoreEncryption: true });
  const outDoc = await PDFDocument.create();
  const rawCount = srcDoc.getPageCount();
  // Round up to multiple of 4 for saddle-stitch booklet folding
  const totalSlots = Math.max(4, Math.ceil(rawCount / 4) * 4);

  const sheetW = 841.89; // A4 Landscape
  const sheetH = 595.28;
  const halfW = sheetW / 2;
  const margin = 16;
  const availW = halfW - margin * 2;
  const availH = sheetH - margin * 2;

  // Saddle-stitch booklet pairs:
  // Sheet s (0..totalSlots/4 - 1):
  // Front side: Left = (totalSlots - 1 - 2*s), Right = (0 + 2*s)
  // Back side:  Left = (1 + 2*s),             Right = (totalSlots - 2 - 2*s)
  const numPhysicalSheets = totalSlots / 4;
  const pairs: Array<[number, number]> = [];
  for (let s = 0; s < numPhysicalSheets; s++) {
    pairs.push([totalSlots - 1 - 2 * s, 2 * s]); // Front
    pairs.push([2 * s + 1, totalSlots - 2 - 2 * s]); // Back
  }

  for (const [leftIdx, rightIdx] of pairs) {
    const sheet = outDoc.addPage([sheetW, sheetH]);
    // Draw subtle center fold line
    sheet.drawLine({
      start: { x: halfW, y: 12 },
      end: { x: halfW, y: sheetH - 12 },
      thickness: 0.4,
      color: rgb(0.82, 0.84, 0.88),
    });

    const drawSlot = async (pageIdx: number, isRightHalf: boolean) => {
      if (pageIdx < 0 || pageIdx >= rawCount) return;
      const [embedded] = await outDoc.embedPdf(srcDoc, [pageIdx]);
      const scale = Math.min(availW / embedded.width, availH / embedded.height);
      const drawW = embedded.width * scale;
      const drawH = embedded.height * scale;
      const baseX = isRightHalf ? halfW + margin : margin;
      sheet.drawPage(embedded, {
        x: baseX + (availW - drawW) / 2,
        y: margin + (availH - drawH) / 2,
        width: drawW,
        height: drawH,
      });
    };

    await drawSlot(leftIdx, false);
    await drawSlot(rightIdx, true);
  }

  return outDoc.save();
}

/**
 * 9. MAGIC WAND ENHANCEMENT (COLORS, BRIGHTNESS, CONTRAST, PAPER WHITENING) & DESKEW
 */
export function applyMagicEnhancementAndDeskewToCanvas(
  canvas: HTMLCanvasElement,
  magic?: MagicEnhancementConfig,
  deskewAngleDeg = 0
) {
  const ctx = canvas.getContext('2d');
  if (!ctx) return;

  // 1. Apply fine Deskew rotation (-10° to +10°) if non-zero
  if (Math.abs(deskewAngleDeg) > 0.05) {
    const temp = document.createElement('canvas');
    temp.width = canvas.width;
    temp.height = canvas.height;
    temp.getContext('2d')!.drawImage(canvas, 0, 0);

    ctx.save();
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);
    ctx.translate(canvas.width / 2, canvas.height / 2);
    ctx.rotate((deskewAngleDeg * Math.PI) / 180);
    ctx.drawImage(temp, -canvas.width / 2, -canvas.height / 2);
    ctx.restore();
  }

  if (!magic || (!magic.enabled && !magic.ultraReadableBw)) return;

  const imgData = ctx.getImageData(0, 0, canvas.width, canvas.height);
  const d = imgData.data;

  // If ultraReadableBw checkbox is enabled: apply high-readability Black & White contrast boost
  if (magic.ultraReadableBw) {
    const extraBoost = magic.enabled ? 1 + magic.contrast / 100 : 1.0;
    for (let i = 0; i < d.length; i += 4) {
      const lum = 0.299 * d[i] + 0.587 * d[i + 1] + 0.114 * d[i + 2];
      let v: number;
      if (lum > 192) {
        v = 255; // Pure white paper background
      } else if (lum < 85) {
        v = 6; // Crisp deep black ink
      } else {
        v = (lum - 142) * (2.85 * extraBoost) + 128;
      }
      const clamped = Math.max(0, Math.min(255, Math.round(v)));
      d[i] = clamped;
      d[i + 1] = clamped;
      d[i + 2] = clamped;
    }
    ctx.putImageData(imgData, 0, 0);
    return;
  }

  // Compute effective adjustments from preset + sliders
  let brightOffset = magic.brightness * 1.8;
  let contrastVal = magic.contrast * 1.4;
  let satBoost = 1 + magic.saturation / 100;
  let whitenThreshold = magic.whitenPaper ? 212 : 256;

  if (magic.preset === 'auto') {
    brightOffset += 8;
    contrastVal += 18;
    satBoost *= 1.18;
    if (magic.whitenPaper) whitenThreshold = 208;
  } else if (magic.preset === 'vivid') {
    brightOffset += 5;
    contrastVal += 22;
    satBoost *= 1.42;
  } else if (magic.preset === 'clean-scan') {
    brightOffset += 14;
    contrastVal += 32;
    satBoost *= 0.9;
    whitenThreshold = 198;
  } else if (magic.preset === 'warm') {
    brightOffset += 4;
    contrastVal += 10;
    satBoost *= 1.12;
  }

  const factor = (259 * (contrastVal + 255)) / (255 * (259 - contrastVal));

  for (let i = 0; i < d.length; i += 4) {
    let r = d[i];
    let g = d[i + 1];
    let b = d[i + 2];

    const lum = 0.299 * r + 0.587 * g + 0.114 * b;

    // Paper whitening for dull gray/yellow scan backgrounds
    if (lum > whitenThreshold) {
      const blend = Math.min(1, (lum - whitenThreshold) / (255 - whitenThreshold + 1));
      r = r + (255 - r) * blend * 0.85;
      g = g + (255 - g) * blend * 0.85;
      b = b + (255 - b) * blend * 0.85;
    }

    // Contrast + Brightness
    r = factor * (r - 128) + 128 + brightOffset;
    g = factor * (g - 128) + 128 + brightOffset;
    b = factor * (b - 128) + 128 + brightOffset;

    // Saturation boost
    if (Math.abs(satBoost - 1) > 0.01) {
      const gray = 0.299 * r + 0.587 * g + 0.114 * b;
      r = gray + (r - gray) * satBoost;
      g = gray + (g - gray) * satBoost;
      b = gray + (b - gray) * satBoost;
    }

    if (magic.preset === 'warm') {
      r += 5;
      b -= 6;
    }

    d[i] = Math.max(0, Math.min(255, Math.round(r)));
    d[i + 1] = Math.max(0, Math.min(255, Math.round(g)));
    d[i + 2] = Math.max(0, Math.min(255, Math.round(b)));
  }

  ctx.putImageData(imgData, 0, 0);
}

/**
 * 10. AUTO-DETECT WHITESPACE CROP BOX & AUTO-DESKEW ANGLE
 */
export async function autoDetectWhitespaceCropBox(
  sourceDoc: LoadedSourceDoc,
  pageDesc: PageDescriptor
): Promise<CropBoxNormalized> {
  const c = document.createElement('canvas');
  await renderPageToCanvas(sourceDoc, pageDesc, c, 1.0, false);
  const ctx = c.getContext('2d')!;
  const { width, height } = c;
  const data = ctx.getImageData(0, 0, width, height).data;

  let minX = width;
  let minY = height;
  let maxX = 0;
  let maxY = 0;

  for (let y = 4; y < height - 4; y++) {
    for (let x = 4; x < width - 4; x++) {
      const idx = (y * width + x) * 4;
      const lum = (data[idx] + data[idx + 1] + data[idx + 2]) / 3;
      if (lum < 238) {
        if (x < minX) minX = x;
        if (y < minY) minY = y;
        if (x > maxX) maxX = x;
        if (y > maxY) maxY = y;
      }
    }
  }

  if (maxX <= minX || maxY <= minY) {
    return { x: 0.04, y: 0.04, width: 0.92, height: 0.92 };
  }

  const padX = Math.round(width * 0.02);
  const padY = Math.round(height * 0.02);
  const x0 = Math.max(0, minX - padX) / width;
  const y0 = Math.max(0, minY - padY) / height;
  const x1 = Math.min(width, maxX + padX) / width;
  const y1 = Math.min(height, maxY + padY) / height;

  return {
    x: Number(x0.toFixed(3)),
    y: Number(y0.toFixed(3)),
    width: Number(Math.max(0.15, x1 - x0).toFixed(3)),
    height: Number(Math.max(0.15, y1 - y0).toFixed(3)),
  };
}

export async function autoDetectDeskewAngle(
  sourceDoc: LoadedSourceDoc,
  pageDesc: PageDescriptor
): Promise<number> {
  const c = document.createElement('canvas');
  await renderPageToCanvas(sourceDoc, pageDesc, c, 0.75, false);
  const ctx = c.getContext('2d')!;
  const { width, height } = c;
  const data = ctx.getImageData(0, 0, width, height).data;

  // Horizontal projection profile variance maximization across -5° .. +5°
  let bestAngle = 0;
  let bestScore = -1;

  for (let deg = -4.5; deg <= 4.5; deg += 0.3) {
    const rad = (deg * Math.PI) / 180;
    const sin = Math.sin(rad);
    const cos = Math.cos(rad);
    const rowCounts = new Float32Array(height);

    for (let y = Math.floor(height * 0.15); y < Math.floor(height * 0.85); y += 2) {
      for (let x = Math.floor(width * 0.12); x < Math.floor(width * 0.88); x += 3) {
        const idx = (y * width + x) * 4;
        const lum = (data[idx] + data[idx + 1] + data[idx + 2]) / 3;
        if (lum < 190) {
          const projY = Math.round((x - width / 2) * sin + (y - height / 2) * cos + height / 2);
          if (projY >= 0 && projY < height) {
            rowCounts[projY]++;
          }
        }
      }
    }

    let variance = 0;
    for (let r = 1; r < height; r++) {
      const diff = rowCounts[r] - rowCounts[r - 1];
      variance += diff * diff;
    }

    if (variance > bestScore) {
      bestScore = variance;
      bestAngle = -deg;
    }
  }

  return Math.abs(bestAngle) < 0.25 ? 0 : Number(bestAngle.toFixed(1));
}
