import { textItemCoveredByPatch } from './redactionGeometry';
import JSZip from 'jszip';
import type {
  DocumentMetadata,
  LoadedSourceDoc,
  PageAnnotation,
  PageDescriptor,
} from '../types/pdf';
import { getPdfjsProxy } from './pdfEngine';

export type OfficeExportFormat = 'docx' | 'odt' | 'rtf' | 'md' | 'html' | 'txt';

export type ReconstructedBlock =
  | { kind: 'heading'; level: 1 | 2 | 3; text: string }
  | { kind: 'paragraph'; text: string; align?: 'left' | 'center' | 'right' }
  | { kind: 'list'; ordered: boolean; items: string[] }
  | { kind: 'table'; rows: string[][] };

export interface ReconstructedPage {
  pageNumber: number;
  blocks: ReconstructedBlock[];
}

export interface ReconstructedDocument {
  title: string;
  author: string;
  pages: ReconstructedPage[];
  stats: {
    pageCount: number;
    headingCount: number;
    paragraphCount: number;
    listCount: number;
    tableCount: number;
    wordCount: number;
  };
}

export interface ReconstructionOptions {
  includeUserAnnotations: boolean;
  detectTables: boolean;
  mergeWrappedLines: boolean;
  insertPageBreaks: boolean;
}

interface RawSpan {
  text: string;
  x: number; // pt from left
  y: number; // pt from top
  width: number;
  height: number;
  fontSize: number;
  isBold: boolean;
}

interface ClusteredLine {
  y: number;
  xStart: number;
  xEnd: number;
  fontSize: number;
  isBold: boolean;
  spans: RawSpan[];
  text: string;
  pageWidth: number;
}

function escapeXml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;')
    // Strip control chars invalid in XML 1.0
    .replace(/[\x00-\x08\x0B\x0C\x0E-\x1F]/g, '');
}

function escapeHtml(str: string): string {
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

const BULLET_REGEX = /^\s*(?:[•●◦▪▸►‣⁃–—\-*])\s+(.*)$/;
const ORDERED_LIST_REGEX = /^\s*(?:\d{1,3}[.)]|[a-zA-Z][.)]|[ivxIVX]{1,4}[.)])\s+(.*)$/;

/**
 * Extracts and reconstructs structured paragraphs, headings, lists, and tables
 * from the active workspace pages + user annotations/native edits.
 */
export async function reconstructStructuredDocument(
  pages: PageDescriptor[],
  sourceDocsMap: Map<string, LoadedSourceDoc>,
  annotationsByPage: Record<string, PageAnnotation[]>,
  metadata: DocumentMetadata,
  options: ReconstructionOptions = {
    includeUserAnnotations: true,
    detectTables: true,
    mergeWrappedLines: true,
    insertPageBreaks: true,
  }
): Promise<ReconstructedDocument> {
  const reconstructedPages: ReconstructedPage[] = [];
  let headingCount = 0;
  let paragraphCount = 0;
  let listCount = 0;
  let tableCount = 0;
  let wordCount = 0;

  for (let pIdx = 0; pIdx < pages.length; pIdx++) {
    const pageDesc = pages[pIdx];
    const sourceDoc = sourceDocsMap.get(pageDesc.sourceDocId);
    const pageAnns = annotationsByPage[pageDesc.id] || [];

    const spans: RawSpan[] = [];
    let pageWidth = pageDesc.width || 595;
    let pageHeight = pageDesc.height || 842;

    if (sourceDoc) {
      try {
        const proxy = await getPdfjsProxy(sourceDoc);
        const pdfPage = await proxy.getPage(pageDesc.sourcePageIndex + 1);
        const totalRotation = ((pdfPage.rotate || 0) + pageDesc.rotation) % 360;
        const viewport = pdfPage.getViewport({ scale: 1, rotation: totalRotation });
        pageWidth = viewport.width || pageWidth;
        pageHeight = viewport.height || pageHeight;

        const textContent = await pdfPage.getTextContent();
        const styles = (textContent.styles || {}) as Record<
          string,
          { fontFamily?: string }
        >;

        for (const rawItem of textContent.items) {
          if (!('str' in rawItem)) continue;
          const str = rawItem.str;
          if (!str || !str.trim()) continue;

          const tx = rawItem.transform;
          // Convert PDF bottom-left transform to viewport top-left coordinates
          const [vx, vy] = viewport.convertToViewportPoint(tx[4], tx[5]);
          const fontSize = Math.max(
            6,
            Math.hypot(tx[0], tx[1]) || Math.abs(rawItem.height) || 11
          );
          const w = Math.max(4, rawItem.width || str.length * fontSize * 0.5);
          const h = Math.max(fontSize, rawItem.height || fontSize * 1.15);
          const topY = vy - fontSize * 0.85;

          // Check if covered by a Native PDF Text Edit annotation or Redact/Whiteout
          const normX = vx / Math.max(1, pageWidth);
          const normY = topY / Math.max(1, pageHeight);
          const normW = w / Math.max(1, pageWidth);

          const item = { x: normX, y: normY, width: normW, height: h / Math.max(1, pageHeight) };
          const coveredByPatch = pageAnns.some((a) => textItemCoveredByPatch(item, a));
          if (coveredByPatch) continue;

          const fontName = `${rawItem.fontName || ''} ${
            styles[rawItem.fontName]?.fontFamily || ''
          }`.toLowerCase();
          const isBold = /bold|black|heavy|semibold|demi/.test(fontName);

          spans.push({
            text: str,
            x: Math.max(0, vx),
            y: Math.max(0, topY),
            width: w,
            height: h,
            fontSize,
            isBold,
          });
        }
      } catch {
        // Fallback to annotations only if page text stream cannot be read
      }
    }

    // Merge user text annotations & native edits if enabled
    if (options.includeUserAnnotations) {
      for (const ann of pageAnns) {
        if (ann.isTemporary) continue;
        if (
          (ann.type === 'text' ||
            ann.type === 'date' ||
            ann.type === 'blur-card' ||
            ann.type === 'translation' ||
            ann.type === 'whiteout') &&
          ann.text &&
          ann.text.trim()
        ) {
          const lines = ann.text.split(/\r?\n/);
          const fSize = ann.fontSize || 12;
          lines.forEach((ln, idx) => {
            if (!ln.trim()) return;
            spans.push({
              text: ln.trim(),
              x: ann.x * pageWidth,
              y: ann.y * pageHeight + idx * fSize * 1.28,
              width: ann.width * pageWidth,
              height: fSize * 1.2,
              fontSize: fSize,
              isBold: ann.fontWeight === 'bold',
            });
          });
        }
      }
    }

    // Cluster spans into horizontal lines
    spans.sort((a, b) => (Math.abs(a.y - b.y) > 3 ? a.y - b.y : a.x - b.x));

    const lines: ClusteredLine[] = [];
    for (const sp of spans) {
      const targetLine = lines.find(
        (ln) => Math.abs(ln.y - sp.y) <= Math.max(4, Math.min(ln.fontSize, sp.fontSize) * 0.48)
      );
      if (targetLine) {
        targetLine.spans.push(sp);
        targetLine.y =
          (targetLine.y * (targetLine.spans.length - 1) + sp.y) / targetLine.spans.length;
        targetLine.fontSize = Math.max(targetLine.fontSize, sp.fontSize);
        targetLine.isBold = targetLine.isBold || sp.isBold;
      } else {
        lines.push({
          y: sp.y,
          xStart: sp.x,
          xEnd: sp.x + sp.width,
          fontSize: sp.fontSize,
          isBold: sp.isBold,
          spans: [sp],
          text: '',
          pageWidth,
        });
      }
    }

    lines.sort((a, b) => a.y - b.y);
    for (const ln of lines) {
      ln.spans.sort((a, b) => a.x - b.x);
      ln.xStart = ln.spans[0]?.x ?? 0;
      const last = ln.spans[ln.spans.length - 1];
      ln.xEnd = last ? last.x + last.width : ln.xStart;

      let joined = '';
      for (let i = 0; i < ln.spans.length; i++) {
        const cur = ln.spans[i];
        if (i > 0) {
          const prev = ln.spans[i - 1];
          const gap = cur.x - (prev.x + prev.width);
          if (gap > cur.fontSize * 0.18 && !joined.endsWith(' ') && !cur.text.startsWith(' ')) {
            joined += ' ';
          }
        }
        joined += cur.text;
      }
      ln.text = joined.replace(/\s+/g, ' ').trim();
    }

    const nonEmptyLines = lines.filter((l) => l.text.length > 0);
    // Median body font size on this page
    const sortedSizes = nonEmptyLines.map((l) => l.fontSize).sort((a, b) => a - b);
    const medianFontSize =
      sortedSizes.length > 0 ? sortedSizes[Math.floor(sortedSizes.length * 0.45)] : 11;

    // Helper: split a line into column cells when clear wide horizontal gaps exist
    const splitLineIntoColumns = (ln: ClusteredLine): Array<{ x: number; text: string }> => {
      if (ln.spans.length < 2) return [{ x: ln.xStart, text: ln.text }];
      const cols: Array<{ x: number; endX: number; text: string }> = [];
      for (const sp of ln.spans) {
        const lastCol = cols[cols.length - 1];
        const minColGap = Math.max(18, ln.fontSize * 2.1);
        if (!lastCol || sp.x - lastCol.endX > minColGap) {
          cols.push({ x: sp.x, endX: sp.x + sp.width, text: sp.text.trim() });
        } else {
          const needsSpace =
            sp.x - lastCol.endX > sp.fontSize * 0.15 &&
            !lastCol.text.endsWith(' ') &&
            !sp.text.startsWith(' ');
          lastCol.text += (needsSpace ? ' ' : '') + sp.text.trim();
          lastCol.endX = Math.max(lastCol.endX, sp.x + sp.width);
        }
      }
      return cols
        .map((c) => ({ x: c.x, text: c.text.trim() }))
        .filter((c) => c.text.length > 0);
    };

    const blocks: ReconstructedBlock[] = [];
    let i = 0;

    while (i < nonEmptyLines.length) {
      const ln = nonEmptyLines[i];

      // 1. Table detection across consecutive multi-column lines
      if (options.detectTables) {
        const firstCols = splitLineIntoColumns(ln);
        if (firstCols.length >= 2) {
          const tableLines: Array<Array<{ x: number; text: string }>> = [firstCols];
          let j = i + 1;
          while (j < nonEmptyLines.length) {
            const nextLn = nonEmptyLines[j];
            const prevLn = nonEmptyLines[j - 1];
            if (nextLn.y - prevLn.y > Math.max(36, prevLn.fontSize * 3.1)) break;
            const nextCols = splitLineIntoColumns(nextLn);
            if (nextCols.length >= 2) {
              tableLines.push(nextCols);
              j++;
            } else {
              break;
            }
          }

          if (tableLines.length >= 2) {
            // Compute canonical column anchor positions
            const colAnchors: number[] = [];
            for (const row of tableLines) {
              for (const cell of row) {
                const existing = colAnchors.find((ax) => Math.abs(ax - cell.x) < 28);
                if (existing === undefined) {
                  colAnchors.push(cell.x);
                }
              }
            }
            colAnchors.sort((a, b) => a - b);

            if (colAnchors.length >= 2 && colAnchors.length <= 9) {
              const normalizedRows: string[][] = tableLines.map((row) => {
                const cells = new Array<string>(colAnchors.length).fill('');
                for (const cell of row) {
                  let bestIdx = 0;
                  let bestDist = Infinity;
                  colAnchors.forEach((ax, idx) => {
                    const d = Math.abs(ax - cell.x);
                    if (d < bestDist) {
                      bestDist = d;
                      bestIdx = idx;
                    }
                  });
                  cells[bestIdx] = cells[bestIdx]
                    ? `${cells[bestIdx]} ${cell.text}`
                    : cell.text;
                }
                return cells;
              });

              blocks.push({ kind: 'table', rows: normalizedRows });
              tableCount++;
              for (const r of normalizedRows) {
                for (const c of r) {
                  wordCount += c.split(/\s+/).filter(Boolean).length;
                }
              }
              i = j;
              continue;
            }
          }
        }
      }

      // 2. Heading detection
      const ratio = ln.fontSize / Math.max(8, medianFontSize);
      const isShortEnoughForHeading = ln.text.length <= 130;
      if (
        isShortEnoughForHeading &&
        (ratio >= 1.52 ||
          ln.fontSize >= 19.5 ||
          (ratio >= 1.25 && ln.fontSize >= 14) ||
          (ratio >= 1.12 && ln.isBold && ln.text.length <= 85))
      ) {
        const level: 1 | 2 | 3 =
          ratio >= 1.52 || ln.fontSize >= 19.5
            ? 1
            : ratio >= 1.25 || ln.fontSize >= 15
            ? 2
            : 3;
        blocks.push({ kind: 'heading', level, text: ln.text });
        headingCount++;
        wordCount += ln.text.split(/\s+/).filter(Boolean).length;
        i++;
        continue;
      }

      // 3. Bullet or Ordered List detection
      const bulletMatch = ln.text.match(BULLET_REGEX);
      const orderedMatch = !bulletMatch ? ln.text.match(ORDERED_LIST_REGEX) : null;
      if (bulletMatch || orderedMatch) {
        const ordered = Boolean(orderedMatch);
        const items: string[] = [(bulletMatch?.[1] || orderedMatch?.[1] || ln.text).trim()];
        let j = i + 1;
        while (j < nonEmptyLines.length) {
          const nextLn = nonEmptyLines[j];
          const prevLn = nonEmptyLines[j - 1];
          const gapY = nextLn.y - prevLn.y;
          if (gapY > prevLn.fontSize * 2.4) break;

          const bm = nextLn.text.match(BULLET_REGEX);
          const om = !bm ? nextLn.text.match(ORDERED_LIST_REGEX) : null;
          if ((ordered && om) || (!ordered && bm)) {
            items.push(((ordered ? om?.[1] : bm?.[1]) || nextLn.text).trim());
            j++;
          } else if (
            options.mergeWrappedLines &&
            !bm &&
            !om &&
            gapY <= prevLn.fontSize * 1.55 &&
            nextLn.xStart >= ln.xStart - 6 &&
            Math.abs(nextLn.fontSize - prevLn.fontSize) < 1.5
          ) {
            // Wrapped continuation line of current list item
            items[items.length - 1] = mergeLineStrings(items[items.length - 1], nextLn.text);
            j++;
          } else {
            break;
          }
        }
        blocks.push({ kind: 'list', ordered, items });
        listCount++;
        for (const it of items) {
          wordCount += it.split(/\s+/).filter(Boolean).length;
        }
        i = j;
        continue;
      }

      // 4. Flowing Paragraph reconstruction
      let paraText = ln.text;
      const centerOffset = Math.abs(ln.xStart + (ln.xEnd - ln.xStart) / 2 - pageWidth / 2);
      const isCentered =
        centerOffset < pageWidth * 0.06 && ln.xStart > pageWidth * 0.14;

      let j = i + 1;
      if (options.mergeWrappedLines) {
        while (j < nonEmptyLines.length) {
          const nextLn = nonEmptyLines[j];
          const prevLn = nonEmptyLines[j - 1];
          const gapY = nextLn.y - prevLn.y;

          // Stop merging if large vertical gap, font size jump, list item, or table row
          if (gapY > prevLn.fontSize * 1.72) break;
          if (Math.abs(nextLn.fontSize - prevLn.fontSize) > 1.6) break;
          if (BULLET_REGEX.test(nextLn.text) || ORDERED_LIST_REGEX.test(nextLn.text)) break;
          if (options.detectTables && splitLineIntoColumns(nextLn).length >= 2) break;
          if (Math.abs(nextLn.xStart - ln.xStart) > pageWidth * 0.12) break;

          paraText = mergeLineStrings(paraText, nextLn.text);
          j++;

          // If line ends with terminal punctuation and didn't reach right margin, likely end of paragraph
          if (
            /[.!?:»"]$/.test(nextLn.text) &&
            nextLn.xEnd < pageWidth * 0.72
          ) {
            break;
          }
        }
      }

      blocks.push({
        kind: 'paragraph',
        text: paraText,
        align: isCentered ? 'center' : 'left',
      });
      paragraphCount++;
      wordCount += paraText.split(/\s+/).filter(Boolean).length;
      i = j;
    }

    reconstructedPages.push({
      pageNumber: pIdx + 1,
      blocks,
    });
  }

  return {
    title: metadata.title || 'Document Kaona Files',
    author: metadata.author || 'Kaona Files',
    pages: reconstructedPages,
    stats: {
      pageCount: reconstructedPages.length,
      headingCount,
      paragraphCount,
      listCount,
      tableCount,
      wordCount,
    },
  };
}

function mergeLineStrings(a: string, b: string): string {
  // De-hyphenate wrapped words like "docu-" + "ment" -> "document"
  if (/[a-zà-ÿ]-$/i.test(a) && /^[a-zà-ÿ]/i.test(b)) {
    return a.slice(0, -1) + b;
  }
  return `${a} ${b}`.replace(/\s+/g, ' ').trim();
}

/**
 * 1. Export to Microsoft Word (.docx — OpenXML WordprocessingML)
 */
export async function exportToDocxBytes(
  doc: ReconstructedDocument,
  insertPageBreaks = true
): Promise<Uint8Array> {
  const zip = new JSZip();
  const nowIso = new Date().toISOString();

  zip.file(
    '[Content_Types].xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">
  <Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>
  <Default Extension="xml" ContentType="application/xml"/>
  <Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>
  <Override PartName="/word/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.styles+xml"/>
  <Override PartName="/docProps/core.xml" ContentType="application/vnd.openxmlformats-package.core-properties+xml"/>
</Types>`
  );

  zip.file(
    '_rels/.rels',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>
  <Relationship Id="rId2" Type="http://schemas.openxmlformats.org/package/2006/relationships/metadata/core-properties" Target="docProps/core.xml"/>
</Relationships>`
  );

  zip.file(
    'docProps/core.xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<cp:coreProperties xmlns:cp="http://schemas.openxmlformats.org/package/2006/metadata/core-properties" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:dcterms="http://purl.org/dc/terms/" xmlns:xsi="http://www.w3.org/2001/XMLSchema-instance">
  <dc:title>${escapeXml(doc.title)}</dc:title>
  <dc:creator>${escapeXml(doc.author)}</dc:creator>
  <dcterms:created xsi:type="dcterms:W3CDTF">${nowIso}</dcterms:created>
  <dcterms:modified xsi:type="dcterms:W3CDTF">${nowIso}</dcterms:modified>
</cp:coreProperties>`
  );

  zip.file(
    'word/_rels/document.xml.rels',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">
  <Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>
</Relationships>`
  );

  zip.file(
    'word/styles.xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:styles xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:docDefaults>
    <w:rPrDefault>
      <w:rPr>
        <w:rFonts w:ascii="Calibri" w:hAnsi="Calibri" w:cs="Calibri"/>
        <w:sz w:val="22"/>
        <w:szCs w:val="22"/>
        <w:color w:val="1E293B"/>
      </w:rPr>
    </w:rPrDefault>
  </w:docDefaults>
  <w:style w:type="paragraph" w:default="1" w:styleId="Normal">
    <w:name w:val="Normal"/>
    <w:pPr><w:spacing w:after="140" w:line="276" w:lineRule="auto"/></w:pPr>
  </w:style>
  <w:style w:type="paragraph" w:styleId="Heading1">
    <w:name w:val="heading 1"/>
    <w:basedOn w:val="Normal"/>
    <w:pPr><w:keepNext/><w:spacing w:before="280" w:after="120"/></w:pPr>
    <w:rPr><w:b/><w:sz w:val="40"/><w:color w:val="0F172A"/></w:rPr>
  </w:style>
  <w:style w:type="paragraph" w:styleId="Heading2">
    <w:name w:val="heading 2"/>
    <w:basedOn w:val="Normal"/>
    <w:pPr><w:keepNext/><w:spacing w:before="220" w:after="90"/></w:pPr>
    <w:rPr><w:b/><w:sz w:val="30"/><w:color w:val="1E3A8A"/></w:rPr>
  </w:style>
  <w:style w:type="paragraph" w:styleId="Heading3">
    <w:name w:val="heading 3"/>
    <w:basedOn w:val="Normal"/>
    <w:pPr><w:keepNext/><w:spacing w:before="160" w:after="60"/></w:pPr>
    <w:rPr><w:b/><w:sz w:val="25"/><w:color w:val="334155"/></w:rPr>
  </w:style>
</w:styles>`
  );

  const bodyParts: string[] = [];

  doc.pages.forEach((page, pIdx) => {
    if (pIdx > 0 && insertPageBreaks) {
      bodyParts.push(`<w:p><w:r><w:br w:type="page"/></w:r></w:p>`);
    }

    for (const blk of page.blocks) {
      if (blk.kind === 'heading') {
        const styleId = `Heading${blk.level}`;
        bodyParts.push(
          `<w:p><w:pPr><w:pStyle w:val="${styleId}"/></w:pPr><w:r><w:t xml:space="preserve">${escapeXml(
            blk.text
          )}</w:t></w:r></w:p>`
        );
      } else if (blk.kind === 'paragraph') {
        const jc = blk.align === 'center' ? '<w:jc w:val="center"/>' : '';
        bodyParts.push(
          `<w:p><w:pPr>${jc}</w:pPr><w:r><w:t xml:space="preserve">${escapeXml(
            blk.text
          )}</w:t></w:r></w:p>`
        );
      } else if (blk.kind === 'list') {
        blk.items.forEach((item, idx) => {
          const prefix = blk.ordered ? `${idx + 1}. ` : '• ';
          bodyParts.push(
            `<w:p><w:pPr><w:ind w:left="420" w:hanging="240"/><w:spacing w:after="80"/></w:pPr><w:r><w:t xml:space="preserve">${escapeXml(
              prefix + item
            )}</w:t></w:r></w:p>`
          );
        });
      } else if (blk.kind === 'table') {
        const colCount = Math.max(1, blk.rows[0]?.length || 1);
        const colWidthTwips = Math.floor(9000 / colCount);
        const rowsXml = blk.rows
          .map((row, rIdx) => {
            const cellsXml = row
              .map((cell) => {
                const shading =
                  rIdx === 0
                    ? '<w:shd w:val="clear" w:color="auto" w:fill="F1F5F9"/>'
                    : '';
                const rPr = rIdx === 0 ? '<w:rPr><w:b/></w:rPr>' : '';
                return `<w:tc>
                  <w:tcPr><w:tcW w:w="${colWidthTwips}" w:type="dxa"/>${shading}</w:tcPr>
                  <w:p><w:pPr><w:spacing w:after="60"/></w:pPr><w:r>${rPr}<w:t xml:space="preserve">${escapeXml(
                  cell
                )}</w:t></w:r></w:p>
                </w:tc>`;
              })
              .join('');
            return `<w:tr>${cellsXml}</w:tr>`;
          })
          .join('');

        bodyParts.push(
          `<w:tbl>
            <w:tblPr>
              <w:tblW w:w="9000" w:type="dxa"/>
              <w:tblBorders>
                <w:top w:val="single" w:sz="4" w:space="0" w:color="CBD5E1"/>
                <w:left w:val="single" w:sz="4" w:space="0" w:color="CBD5E1"/>
                <w:bottom w:val="single" w:sz="4" w:space="0" w:color="CBD5E1"/>
                <w:right w:val="single" w:sz="4" w:space="0" w:color="CBD5E1"/>
                <w:insideH w:val="single" w:sz="4" w:space="0" w:color="E2E8F0"/>
                <w:insideV w:val="single" w:sz="4" w:space="0" w:color="E2E8F0"/>
              </w:tblBorders>
            </w:tblPr>
            ${rowsXml}
          </w:tbl><w:p/>`
        );
      }
    }
  });

  if (bodyParts.length === 0) {
    bodyParts.push(`<w:p><w:r><w:t>${escapeXml(doc.title)}</w:t></w:r></w:p>`);
  }

  zip.file(
    'word/document.xml',
    `<?xml version="1.0" encoding="UTF-8" standalone="yes"?>
<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">
  <w:body>
    ${bodyParts.join('\n    ')}
    <w:sectPr>
      <w:pgSz w:w="11906" w:h="16838"/>
      <w:pgMar w:top="1134" w:right="1134" w:bottom="1134" w:left="1134" w:header="708" w:footer="708" w:gutter="0"/>
    </w:sectPr>
  </w:body>
</w:document>`
  );

  return zip.generateAsync({ type: 'uint8array', compression: 'DEFLATE' });
}

/**
 * 2. Export to LibreOffice Writer (.odt — OASIS OpenDocument 1.2)
 *    First entry MUST be uncompressed `mimetype` per ODF 1.2 specification.
 */
export async function exportToOdtBytes(
  doc: ReconstructedDocument,
  insertPageBreaks = true
): Promise<Uint8Array> {
  const zip = new JSZip();

  // ODF 1.2 requires `mimetype` first and uncompressed (STORE)
  zip.file('mimetype', 'application/vnd.oasis.opendocument.text', {
    compression: 'STORE',
  });

  zip.file(
    'META-INF/manifest.xml',
    `<?xml version="1.0" encoding="UTF-8"?>
<manifest:manifest xmlns:manifest="urn:oasis:names:tc:opendocument:xmlns:manifest:1.0" manifest:version="1.2">
  <manifest:file-entry manifest:full-path="/" manifest:version="1.2" manifest:media-type="application/vnd.oasis.opendocument.text"/>
  <manifest:file-entry manifest:full-path="content.xml" manifest:media-type="text/xml"/>
  <manifest:file-entry manifest:full-path="styles.xml" manifest:media-type="text/xml"/>
  <manifest:file-entry manifest:full-path="meta.xml" manifest:media-type="text/xml"/>
</manifest:manifest>`,
    { compression: 'DEFLATE' }
  );

  zip.file(
    'meta.xml',
    `<?xml version="1.0" encoding="UTF-8"?>
<office:document-meta xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:dc="http://purl.org/dc/elements/1.1/" xmlns:meta="urn:oasis:names:tc:opendocument:xmlns:meta:1.0" office:version="1.2">
  <office:meta>
    <dc:title>${escapeXml(doc.title)}</dc:title>
    <dc:creator>${escapeXml(doc.author)}</dc:creator>
    <meta:generator>Kaona Files 1.9</meta:generator>
  </office:meta>
</office:document-meta>`,
    { compression: 'DEFLATE' }
  );

  zip.file(
    'styles.xml',
    `<?xml version="1.0" encoding="UTF-8"?>
<office:document-styles xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:style="urn:oasis:names:tc:opendocument:xmlns:style:1.0" xmlns:fo="urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0" office:version="1.2">
  <office:styles>
    <style:default-style style:family="paragraph">
      <style:paragraph-properties fo:margin-bottom="0.22cm" fo:line-height="120%"/>
      <style:text-properties style:font-name="Liberation Sans" fo:font-family="Calibri, Arial, sans-serif" fo:font-size="11pt" fo:color="#1e293b"/>
    </style:default-style>
    <style:style style:name="Standard" style:family="paragraph" style:class="text"/>
    <style:style style:name="Heading_20_1" style:display-name="Heading 1" style:family="paragraph" style:parent-style-name="Standard">
      <style:paragraph-properties fo:margin-top="0.45cm" fo:margin-bottom="0.22cm" fo:keep-with-next="always"/>
      <style:text-properties fo:font-size="20pt" fo:font-weight="bold" fo:color="#0f172a"/>
    </style:style>
    <style:style style:name="Heading_20_2" style:display-name="Heading 2" style:family="paragraph" style:parent-style-name="Standard">
      <style:paragraph-properties fo:margin-top="0.35cm" fo:margin-bottom="0.18cm" fo:keep-with-next="always"/>
      <style:text-properties fo:font-size="15pt" fo:font-weight="bold" fo:color="#1e3a8a"/>
    </style:style>
    <style:style style:name="Heading_20_3" style:display-name="Heading 3" style:family="paragraph" style:parent-style-name="Standard">
      <style:paragraph-properties fo:margin-top="0.25cm" fo:margin-bottom="0.12cm" fo:keep-with-next="always"/>
      <style:text-properties fo:font-size="12.5pt" fo:font-weight="bold" fo:color="#334155"/>
    </style:style>
  </office:styles>
  <office:automatic-styles>
    <style:page-layout style:name="pm1">
      <style:page-layout-properties fo:page-width="21cm" fo:page-height="29.7cm" fo:margin-top="2cm" fo:margin-bottom="2cm" fo:margin-left="2cm" fo:margin-right="2cm"/>
    </style:page-layout>
  </office:automatic-styles>
  <office:master-styles>
    <style:master-page style:name="Standard" style:page-layout-name="pm1"/>
  </office:master-styles>
</office:document-styles>`,
    { compression: 'DEFLATE' }
  );

  const odtParts: string[] = [];

  doc.pages.forEach((page, pIdx) => {
    if (pIdx > 0 && insertPageBreaks) {
      odtParts.push(`<text:p text:style-name="PageBreak"/>`);
    }

    for (const blk of page.blocks) {
      if (blk.kind === 'heading') {
        odtParts.push(
          `<text:h text:style-name="Heading_20_${blk.level}" text:outline-level="${blk.level}">${escapeXml(
            blk.text
          )}</text:h>`
        );
      } else if (blk.kind === 'paragraph') {
        const styleName = blk.align === 'center' ? 'CenteredBody' : 'Standard';
        odtParts.push(
          `<text:p text:style-name="${styleName}">${escapeXml(blk.text)}</text:p>`
        );
      } else if (blk.kind === 'list') {
        const itemsXml = blk.items
          .map(
            (item, idx) =>
              `<text:p text:style-name="ListItem">${escapeXml(
                (blk.ordered ? `${idx + 1}. ` : '• ') + item
              )}</text:p>`
          )
          .join('');
        odtParts.push(itemsXml);
      } else if (blk.kind === 'table') {
        const colCount = Math.max(1, blk.rows[0]?.length || 1);
        const rowsXml = blk.rows
          .map((row, rIdx) => {
            const cellStyle = rIdx === 0 ? 'TableHeaderCell' : 'TableBodyCell';
            const textStyle = rIdx === 0 ? 'TableHeaderText' : 'Standard';
            const cellsXml = row
              .map(
                (cell) =>
                  `<table:table-cell table:style-name="${cellStyle}" office:value-type="string"><text:p text:style-name="${textStyle}">${escapeXml(
                    cell
                  )}</text:p></table:table-cell>`
              )
              .join('');
            return `<table:table-row>${cellsXml}</table:table-row>`;
          })
          .join('');

        odtParts.push(
          `<table:table table:style-name="KaonaTable">
            <table:table-column table:number-columns-repeated="${colCount}"/>
            ${rowsXml}
          </table:table><text:p text:style-name="Standard"/>`
        );
      }
    }
  });

  if (odtParts.length === 0) {
    odtParts.push(`<text:p text:style-name="Standard">${escapeXml(doc.title)}</text:p>`);
  }

  zip.file(
    'content.xml',
    `<?xml version="1.0" encoding="UTF-8"?>
<office:document-content
  xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0"
  xmlns:style="urn:oasis:names:tc:opendocument:xmlns:style:1.0"
  xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0"
  xmlns:table="urn:oasis:names:tc:opendocument:xmlns:table:1.0"
  xmlns:fo="urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0"
  office:version="1.2">
  <office:automatic-styles>
    <style:style style:name="PageBreak" style:family="paragraph" style:parent-style-name="Standard">
      <style:paragraph-properties fo:break-before="page"/>
    </style:style>
    <style:style style:name="CenteredBody" style:family="paragraph" style:parent-style-name="Standard">
      <style:paragraph-properties fo:text-align="center"/>
    </style:style>
    <style:style style:name="ListItem" style:family="paragraph" style:parent-style-name="Standard">
      <style:paragraph-properties fo:margin-left="0.6cm" fo:margin-bottom="0.12cm"/>
    </style:style>
    <style:style style:name="KaonaTable" style:family="table">
      <style:table-properties style:width="17cm" table:align="margins"/>
    </style:style>
    <style:style style:name="TableHeaderCell" style:family="table-cell">
      <style:table-cell-properties fo:background-color="#f1f5f9" fo:padding="0.16cm" fo:border="0.5pt solid #cbd5e1"/>
    </style:style>
    <style:style style:name="TableBodyCell" style:family="table-cell">
      <style:table-cell-properties fo:padding="0.16cm" fo:border="0.5pt solid #e2e8f0"/>
    </style:style>
    <style:style style:name="TableHeaderText" style:family="paragraph" style:parent-style-name="Standard">
      <style:text-properties fo:font-weight="bold"/>
    </style:style>
  </office:automatic-styles>
  <office:body>
    <office:text>
      ${odtParts.join('\n      ')}
    </office:text>
  </office:body>
</office:document-content>`,
    { compression: 'DEFLATE' }
  );

  return zip.generateAsync({ type: 'uint8array' });
}

/**
 * 3. Export to Universal Rich Text Format (.rtf — WordPad, LibreOffice, Pages, Word)
 */
function encodeRtfText(str: string): string {
  let out = '';
  for (let i = 0; i < str.length; i++) {
    const code = str.charCodeAt(i);
    if (code === 0x5c) out += '\\\\';
    else if (code === 0x7b) out += '\\{';
    else if (code === 0x7d) out += '\\}';
    else if (code === 0x0a) out += '\\line ';
    else if (code >= 0x20 && code <= 0x7e) {
      out += str[i];
    } else {
      // RTF signed 16-bit integer Unicode escape \uN?
      const signed = code > 32767 ? code - 65536 : code;
      out += `\\u${signed}?`;
    }
  }
  return out;
}

export function exportToRtfBytes(
  doc: ReconstructedDocument,
  insertPageBreaks = true
): Uint8Array {
  const parts: string[] = [
    '{\\rtf1\\ansi\\ansicpg1252\\uc1\\deff0',
    '{\\fonttbl{\\f0\\fswiss\\fcharset0 Calibri;}{\\f1\\fmodern\\fcharset0 Consolas;}}',
    '{\\colortbl ;\\red15\\green23\\blue42;\\red30\\green58\\blue138;\\red51\\green65\\blue85;}',
    `{\\info{\\title ${encodeRtfText(doc.title)}}{\\author ${encodeRtfText(doc.author)}}}`,
    '\\viewkind4\\uc1\\pard\\f0\\fs22\\cf1 ',
  ];

  doc.pages.forEach((page, pIdx) => {
    if (pIdx > 0 && insertPageBreaks) {
      parts.push('\\page ');
    }

    for (const blk of page.blocks) {
      if (blk.kind === 'heading') {
        const fs = blk.level === 1 ? 40 : blk.level === 2 ? 30 : 25;
        const cf = blk.level === 2 ? '\\cf2' : '\\cf1';
        parts.push(`\\pard\\sb240\\sa120\\b\\fs${fs}${cf} ${encodeRtfText(blk.text)}\\b0\\fs22\\cf1\\par\n`);
      } else if (blk.kind === 'paragraph') {
        const align = blk.align === 'center' ? '\\qc' : '\\ql';
        parts.push(`\\pard${align}\\sa140\\sl276\\slmult1 ${encodeRtfText(blk.text)}\\par\n`);
      } else if (blk.kind === 'list') {
        blk.items.forEach((it, idx) => {
          const prefix = blk.ordered ? `${idx + 1}. ` : '\\u8226? ';
          parts.push(`\\pard\\li360\\sa80 ${prefix}${encodeRtfText(it)}\\par\n`);
        });
      } else if (blk.kind === 'table') {
        const colCount = Math.max(1, blk.rows[0]?.length || 1);
        const colStep = Math.floor(9000 / colCount);
        for (let r = 0; r < blk.rows.length; r++) {
          const cellDefs = Array.from({ length: colCount }, (_, c) => `\\cellx${(c + 1) * colStep}`).join('');
          const rowCells = blk.rows[r]
            .map((cell) => `${r === 0 ? '\\b ' : ''}${encodeRtfText(cell)}${r === 0 ? '\\b0' : ''}\\cell `)
            .join('');
          parts.push(`\\trowd\\trgaph108${cellDefs}\\pard\\intbl ${rowCells}\\row\n`);
        }
        parts.push('\\pard\\sa100\\par\n');
      }
    }
  });

  parts.push('}');
  return new TextEncoder().encode(parts.join(''));
}

/**
 * 4. Export to GitHub-Flavored Markdown (.md)
 */
export function exportToMarkdownText(
  doc: ReconstructedDocument,
  insertPageBreaks = true
): string {
  const lines: string[] = [];

  doc.pages.forEach((page, pIdx) => {
    if (pIdx > 0 && insertPageBreaks) {
      lines.push('\n---\n');
    }

    for (const blk of page.blocks) {
      if (blk.kind === 'heading') {
        lines.push(`${'#'.repeat(blk.level)} ${blk.text}\n`);
      } else if (blk.kind === 'paragraph') {
        lines.push(`${blk.text}\n`);
      } else if (blk.kind === 'list') {
        blk.items.forEach((it, idx) => {
          lines.push(`${blk.ordered ? `${idx + 1}.` : '-'} ${it}`);
        });
        lines.push('');
      } else if (blk.kind === 'table' && blk.rows.length > 0) {
        const header = blk.rows[0];
        lines.push(`| ${header.map((c) => c.replace(/\|/g, '\\|')).join(' | ')} |`);
        lines.push(`| ${header.map(() => '---').join(' | ')} |`);
        for (let r = 1; r < blk.rows.length; r++) {
          lines.push(`| ${blk.rows[r].map((c) => c.replace(/\|/g, '\\|')).join(' | ')} |`);
        }
        lines.push('');
      }
    }
  });

  return lines.join('\n').trim() + '\n';
}

/**
 * 5. Export to Standalone Editable HTML5 (.html with live contenteditable mode)
 */
export function exportToEditableHtmlText(
  doc: ReconstructedDocument,
  insertPageBreaks = true
): string {
  const sectionsHtml = doc.pages
    .map((page, pIdx) => {
      const blocksHtml = page.blocks
        .map((blk) => {
          if (blk.kind === 'heading') {
            return `<h${blk.level}>${escapeHtml(blk.text)}</h${blk.level}>`;
          }
          if (blk.kind === 'paragraph') {
            const cls = blk.align === 'center' ? ' class="center"' : '';
            return `<p${cls}>${escapeHtml(blk.text)}</p>`;
          }
          if (blk.kind === 'list') {
            const tag = blk.ordered ? 'ol' : 'ul';
            const lis = blk.items.map((it) => `<li>${escapeHtml(it)}</li>`).join('');
            return `<${tag}>${lis}</${tag}>`;
          }
          if (blk.kind === 'table') {
            const trs = blk.rows
              .map((row, rIdx) => {
                const cellTag = rIdx === 0 ? 'th' : 'td';
                return `<tr>${row
                  .map((c) => `<${cellTag}>${escapeHtml(c)}</${cellTag}>`)
                  .join('')}</tr>`;
              })
              .join('');
            return `<table>${trs}</table>`;
          }
          return '';
        })
        .join('\n      ');

      return `<section class="page${pIdx > 0 && insertPageBreaks ? ' page-break' : ''}" data-page="${page.pageNumber}">
      ${blocksHtml}
    </section>`;
    })
    .join('\n    ');

  return `<!DOCTYPE html>
<html lang="fr">
<head>
  <meta charset="UTF-8" />
  <meta name="viewport" content="width=device-width, initial-scale=1.0" />
  <title>${escapeHtml(doc.title)}</title>
  <style>
    :root { color-scheme: light dark; }
    body {
      margin: 0;
      padding: 36px 16px 64px;
      font-family: 'Inter', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, sans-serif;
      background: #f1f5f9;
      color: #1e293b;
      line-height: 1.65;
    }
    .toolbar {
      position: fixed;
      top: 14px;
      right: 18px;
      display: flex;
      gap: 8px;
      z-index: 50;
    }
    .toolbar button {
      border: 1px solid #cbd5e1;
      background: rgba(255,255,255,0.92);
      backdrop-filter: blur(10px);
      color: #0f172a;
      padding: 7px 13px;
      border-radius: 999px;
      font-size: 12.5px;
      font-weight: 600;
      cursor: pointer;
      box-shadow: 0 6px 20px rgba(15,23,42,0.08);
    }
    .toolbar button.active { background: #1e40af; color: #fff; border-color: #1e40af; }
    main {
      max-width: 820px;
      margin: 0 auto;
      background: #ffffff;
      border-radius: 14px;
      padding: 52px 60px;
      box-shadow: 0 18px 50px rgba(15, 23, 42, 0.08);
    }
    main[contenteditable="true"] { outline: 2px dashed #3b82f6; outline-offset: 6px; }
    h1 { font-size: 1.85rem; color: #0f172a; margin: 1.4em 0 0.55em; line-height: 1.25; }
    h2 { font-size: 1.38rem; color: #1e3a8a; margin: 1.25em 0 0.45em; }
    h3 { font-size: 1.12rem; color: #334155; margin: 1.1em 0 0.4em; }
    p { margin: 0 0 0.85em; }
    p.center { text-align: center; }
    ul, ol { margin: 0 0 1em 1.4em; }
    li { margin-bottom: 0.3em; }
    table { width: 100%; border-collapse: collapse; margin: 1.1em 0; font-size: 0.94rem; }
    th, td { border: 1px solid #cbd5e1; padding: 8px 11px; text-align: left; }
    th { background: #f1f5f9; font-weight: 600; }
    .page-break { border-top: 1px dashed #cbd5e1; margin-top: 2.2em; padding-top: 2em; }
    @media print {
      body { background: #fff; padding: 0; }
      .toolbar { display: none; }
      main { box-shadow: none; padding: 0; max-width: none; }
      .page-break { border-top: 0; page-break-before: always; margin-top: 0; padding-top: 0; }
    }
  </style>
</head>
<body>
  <div class="toolbar">
    <button id="editBtn" onclick="const m=document.querySelector('main');const on=m.getAttribute('contenteditable')==='true';m.setAttribute('contenteditable',on?'false':'true');this.classList.toggle('active',!on);this.textContent=!on?'✅ Édition active':'✏️ Éditer le texte';">✏️ Éditer le texte</button>
    <button onclick="window.print()">🖨️ Imprimer / PDF</button>
  </div>
  <main contenteditable="false">
    ${sectionsHtml}
  </main>
</body>
</html>`;
}

/**
 * 6. Export to Structured UTF-8 Plain Text (.txt)
 */
export function exportToPlainText(
  doc: ReconstructedDocument,
  insertPageBreaks = true
): string {
  const lines: string[] = [];

  doc.pages.forEach((page, pIdx) => {
    if (pIdx > 0 && insertPageBreaks) {
      lines.push(`\n${'─'.repeat(48)} [Page ${page.pageNumber}] ${'─'.repeat(16)}\n`);
    }

    for (const blk of page.blocks) {
      if (blk.kind === 'heading') {
        lines.push(blk.level === 1 ? blk.text.toUpperCase() : blk.text);
        if (blk.level === 1) lines.push('═'.repeat(Math.min(60, blk.text.length)));
        lines.push('');
      } else if (blk.kind === 'paragraph') {
        lines.push(blk.text);
        lines.push('');
      } else if (blk.kind === 'list') {
        blk.items.forEach((it, idx) => {
          lines.push(`  ${blk.ordered ? `${idx + 1}.` : '•'} ${it}`);
        });
        lines.push('');
      } else if (blk.kind === 'table') {
        for (const row of blk.rows) {
          lines.push(row.join('\t|\t'));
        }
        lines.push('');
      }
    }
  });

  return lines.join('\n').trim() + '\n';
}

export function triggerBinaryDownload(
  bytes: Uint8Array,
  fileName: string,
  mimeType: string
): void {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const blob = new Blob([copy], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}

export function triggerTextDownload(
  content: string,
  fileName: string,
  mimeType = 'text/plain;charset=utf-8'
): void {
  const blob = new Blob([content], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 4000);
}
