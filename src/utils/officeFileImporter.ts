import type { ReadingComfortMode } from '../types/pdf';
import { convertMarkdownOrTextToPdfBytes } from './pdfProTools';
import { openSafeZipFile, type SafeZip } from './safeUnzip';

function escapeMdCell(raw: string): string {
  return raw.replace(/\|/g, '\\|').replace(/\r?\n+/g, ' ').trim();
}

function rowsToMarkdownTable(rows: string[][]): string {
  const nonEmpty = rows.filter((r) => r.some((c) => c.trim().length > 0));
  if (nonEmpty.length === 0) return '';
  const colCount = Math.min(
    12,
    Math.max(1, ...nonEmpty.map((r) => r.length))
  );

  const normalized = nonEmpty.map((r) => {
    const padded = [...r.slice(0, colCount)];
    while (padded.length < colCount) padded.push('');
    return padded.map(escapeMdCell);
  });

  const header = normalized[0];
  const sep = header.map(() => '---');
  const body = normalized.slice(1);

  const lines = [
    `| ${header.join(' | ')} |`,
    `| ${sep.join(' | ')} |`,
    ...body.map((r) => `| ${r.join(' | ')} |`),
  ];
  return lines.join('\n');
}

function parseCsvOrTsvText(raw: string, delimiter?: ',' | ';' | '\t'): string[][] {
  const sample = raw.slice(0, 4000);
  const sep =
    delimiter ||
    (sample.split('\t').length > sample.split(',').length &&
    sample.split('\t').length > sample.split(';').length
      ? '\t'
      : sample.split(';').length > sample.split(',').length
      ? ';'
      : ',');

  const rows: string[][] = [];
  let row: string[] = [];
  let cur = '';
  let inQuotes = false;

  for (let i = 0; i < raw.length; i++) {
    const ch = raw[i];
    if (ch === '"') {
      if (inQuotes && raw[i + 1] === '"') {
        cur += '"';
        i++;
      } else {
        inQuotes = !inQuotes;
      }
    } else if (ch === sep && !inQuotes) {
      row.push(cur);
      cur = '';
    } else if ((ch === '\n' || ch === '\r') && !inQuotes) {
      if (ch === '\r' && raw[i + 1] === '\n') i++;
      row.push(cur);
      rows.push(row);
      row = [];
      cur = '';
    } else {
      cur += ch;
    }
  }
  if (cur.length > 0 || row.length > 0) {
    row.push(cur);
    rows.push(row);
  }
  return rows;
}

async function extractDocxToMarkdown(zip: SafeZip): Promise<string> {
  if (!zip.has('word/document.xml')) {
    throw new Error('Fichier .docx invalide (word/document.xml introuvable)');
  }
  const xmlText = await zip.readText('word/document.xml');
  const xml = new DOMParser().parseFromString(xmlText, 'application/xml');
  const body = xml.getElementsByTagName('w:body')[0] || xml.documentElement;
  const mdBlocks: string[] = [];

  for (const node of Array.from(body.children)) {
    const local = node.localName || node.nodeName.replace(/^.*:/, '');
    if (local === 'p') {
      const pStyleEl = node.getElementsByTagName('w:pStyle')[0];
      const styleVal = (pStyleEl?.getAttribute('w:val') || '').toLowerCase();
      const isList = node.getElementsByTagName('w:numPr').length > 0;

      const runs = Array.from(node.getElementsByTagName('w:r'));
      let paraText = '';
      for (const r of runs) {
        const texts = Array.from(r.getElementsByTagName('w:t'))
          .map((t) => t.textContent || '')
          .join('');
        const brs = r.getElementsByTagName('w:br').length;
        const tabs = r.getElementsByTagName('w:tab').length;
        let chunk = texts + (tabs > 0 ? '    ' : '') + (brs > 0 ? '\n' : '');
        if (!chunk) continue;

        const isBold = r.getElementsByTagName('w:b').length > 0;
        const isItalic = r.getElementsByTagName('w:i').length > 0;
        if (isBold && chunk.trim()) chunk = `**${chunk.trim()}** `;
        else if (isItalic && chunk.trim()) chunk = `*${chunk.trim()}* `;
        paraText += chunk;
      }

      const clean = paraText.replace(/\s+\n/g, '\n').trim();
      if (!clean) continue;

      if (/^(heading1|titre1|title)$/.test(styleVal)) {
        mdBlocks.push(`# ${clean.replace(/\*\*/g, '')}`);
      } else if (/^(heading2|titre2|subtitle)$/.test(styleVal)) {
        mdBlocks.push(`## ${clean.replace(/\*\*/g, '')}`);
      } else if (/^(heading3|titre3)$/.test(styleVal)) {
        mdBlocks.push(`### ${clean.replace(/\*\*/g, '')}`);
      } else if (isList) {
        mdBlocks.push(`- ${clean}`);
      } else {
        mdBlocks.push(clean);
      }
    } else if (local === 'tbl') {
      const trList = Array.from(node.getElementsByTagName('w:tr'));
      const tableRows: string[][] = [];
      for (const tr of trList) {
        const cells = Array.from(tr.getElementsByTagName('w:tc')).map((tc) =>
          Array.from(tc.getElementsByTagName('w:t'))
            .map((t) => t.textContent || '')
            .join(' ')
            .trim()
        );
        if (cells.length > 0) tableRows.push(cells);
      }
      const mdTbl = rowsToMarkdownTable(tableRows);
      if (mdTbl) mdBlocks.push(mdTbl);
    }
  }

  return mdBlocks.join('\n\n') || '# Document Word (.docx)\n\n*(Document vide)*';
}

async function extractOdtToMarkdown(zip: SafeZip): Promise<string> {
  if (!zip.has('content.xml')) {
    throw new Error('Fichier LibreOffice .odt invalide (content.xml introuvable)');
  }
  const xmlText = await zip.readText('content.xml');
  const xml = new DOMParser().parseFromString(xmlText, 'application/xml');
  const officeText =
    xml.getElementsByTagName('office:text')[0] || xml.documentElement;
  const mdBlocks: string[] = [];

  for (const node of Array.from(officeText.children)) {
    const local = node.localName || node.nodeName.replace(/^.*:/, '');
    if (local === 'h') {
      const level = Math.max(
        1,
        Math.min(3, Number(node.getAttribute('text:outline-level') || 1))
      );
      const txt = (node.textContent || '').trim();
      if (txt) mdBlocks.push(`${'#'.repeat(level)} ${txt}`);
    } else if (local === 'p') {
      const txt = (node.textContent || '').trim();
      if (txt) mdBlocks.push(txt);
    } else if (local === 'list') {
      const items = Array.from(node.getElementsByTagName('text:list-item'));
      for (const it of items) {
        const txt = (it.textContent || '').trim();
        if (txt) mdBlocks.push(`- ${txt}`);
      }
    } else if (local === 'table') {
      const rows = Array.from(node.getElementsByTagName('table:table-row')).map(
        (tr) =>
          Array.from(tr.getElementsByTagName('table:table-cell')).map((tc) =>
            (tc.textContent || '').trim()
          )
      );
      const mdTbl = rowsToMarkdownTable(rows);
      if (mdTbl) mdBlocks.push(mdTbl);
    }
  }

  return mdBlocks.join('\n\n') || '# Document LibreOffice (.odt)\n\n*(Document vide)*';
}

function colRefToIndex(cellRef: string): number {
  const letters = (cellRef.match(/^[A-Z]+/i)?.[0] || 'A').toUpperCase();
  let col = 0;
  for (let i = 0; i < letters.length; i++) {
    col = col * 26 + (letters.charCodeAt(i) - 64);
  }
  return Math.max(0, col - 1);
}

async function extractXlsxToMarkdown(zip: SafeZip, fileTitle: string): Promise<string> {
  const sharedStrings: string[] = [];
  if (zip.has('xl/sharedStrings.xml')) {
    const sstXml = new DOMParser().parseFromString(
      await zip.readText('xl/sharedStrings.xml'),
      'application/xml'
    );
    for (const si of Array.from(sstXml.getElementsByTagName('si'))) {
      const tVal = Array.from(si.getElementsByTagName('t'))
        .map((t) => t.textContent || '')
        .join('');
      sharedStrings.push(tVal);
    }
  }

  const sheetPaths = zip
    .list()
    .filter((k) => /^xl\/worksheets\/sheet\d+\.xml$/i.test(k))
    .sort();

  const sections: string[] = [`# ${fileTitle}`];

  for (let sIdx = 0; sIdx < sheetPaths.length; sIdx++) {
    const sXml = new DOMParser().parseFromString(
      await zip.readText(sheetPaths[sIdx]),
      'application/xml'
    );
    const rowNodes = Array.from(sXml.getElementsByTagName('row')).slice(0, 250);
    const rows: string[][] = [];

    for (const rNode of rowNodes) {
      const cells = Array.from(rNode.getElementsByTagName('c'));
      const rowArr: string[] = [];
      for (const c of cells) {
        const ref = c.getAttribute('r') || 'A1';
        const colIdx = Math.min(15, colRefToIndex(ref));
        while (rowArr.length <= colIdx) rowArr.push('');

        const cType = c.getAttribute('t') || '';
        const vNode = c.getElementsByTagName('v')[0];
        const isNode = c.getElementsByTagName('is')[0];
        let val = '';
        if (cType === 's' && vNode) {
          const sstIdx = Number(vNode.textContent || 0);
          val = sharedStrings[sstIdx] ?? '';
        } else if (cType === 'inlineStr' && isNode) {
          val = isNode.textContent || '';
        } else if (vNode) {
          val = vNode.textContent || '';
        }
        rowArr[colIdx] = val.trim();
      }
      if (rowArr.some((x) => x.length > 0)) {
        rows.push(rowArr);
      }
    }

    if (rows.length > 0) {
      if (sheetPaths.length > 1) {
        sections.push(`## Feuille ${sIdx + 1}`);
      }
      sections.push(rowsToMarkdownTable(rows));
    }
  }

  return sections.join('\n\n');
}

function extractHtmlToMarkdown(rawHtml: string, fallbackTitle: string): string {
  const doc = new DOMParser().parseFromString(rawHtml, 'text/html');
  doc.querySelectorAll('script, style, noscript').forEach((el) => el.remove());

  const blocks: string[] = [];
  const pageTitle = doc.title?.trim() || fallbackTitle;
  if (pageTitle) blocks.push(`# ${pageTitle}`);

  const walk = (root: ParentNode) => {
    for (const el of Array.from(root.children)) {
      const tag = el.tagName.toLowerCase();
      if (tag === 'h1') blocks.push(`# ${(el.textContent || '').trim()}`);
      else if (tag === 'h2') blocks.push(`## ${(el.textContent || '').trim()}`);
      else if (tag === 'h3' || tag === 'h4') blocks.push(`### ${(el.textContent || '').trim()}`);
      else if (tag === 'p' || tag === 'blockquote') {
        const txt = (el.textContent || '').trim();
        if (txt) blocks.push(tag === 'blockquote' ? `> ${txt}` : txt);
      } else if (tag === 'ul' || tag === 'ol') {
        Array.from(el.querySelectorAll(':scope > li')).forEach((li, idx) => {
          const txt = (li.textContent || '').trim();
          if (txt) blocks.push(tag === 'ol' ? `${idx + 1}. ${txt}` : `- ${txt}`);
        });
      } else if (tag === 'table') {
        const rows = Array.from(el.querySelectorAll('tr')).map((tr) =>
          Array.from(tr.querySelectorAll('th, td')).map((td) =>
            (td.textContent || '').trim()
          )
        );
        const mdTbl = rowsToMarkdownTable(rows);
        if (mdTbl) blocks.push(mdTbl);
      } else if (tag === 'pre') {
        const code = (el.textContent || '').trim();
        if (code) blocks.push(`\`\`\`\n${code}\n\`\`\``);
      } else {
        walk(el);
      }
    }
  };

  if (doc.body) walk(doc.body);
  if (blocks.length <= 1) {
    const rawBody = (doc.body?.textContent || '').trim();
    if (rawBody) blocks.push(rawBody);
  }
  return blocks.filter(Boolean).join('\n\n');
}

export function isSupportedIncomingOfficeOrWebFile(fileName: string): boolean {
  return /\.(docx|odt|xlsx|csv|tsv|html?)$/i.test(fileName);
}

export async function convertIncomingOfficeOrWebFileToPdf(
  file: File,
  theme: ReadingComfortMode = 'normal'
): Promise<{
  pdfBytes: Uint8Array;
  extractedMarkdown: string;
  orientation: 'portrait' | 'landscape';
  title: string;
}> {
  const ext = (file.name.split('.').pop() || '').toLowerCase();
  const title = file.name.replace(/\.[^.]+$/, '');
  let markdown = '';
  let orientation: 'portrait' | 'landscape' = 'portrait';

  if (ext === 'docx') {
    markdown = await extractDocxToMarkdown(await openSafeZipFile(file));
  } else if (ext === 'odt') {
    markdown = await extractOdtToMarkdown(await openSafeZipFile(file));
  } else if (ext === 'xlsx') {
    markdown = await extractXlsxToMarkdown(await openSafeZipFile(file), title);
    orientation = 'landscape';
  } else if (ext === 'csv' || ext === 'tsv') {
    const raw = await file.text();
    const rows = parseCsvOrTsvText(raw, ext === 'tsv' ? '\t' : undefined).slice(0, 300);
    markdown = `# ${title}\n\n${rowsToMarkdownTable(rows)}`;
    if ((rows[0]?.length || 0) >= 6) {
      orientation = 'landscape';
    }
  } else if (ext === 'html' || ext === 'htm') {
    const raw = await file.text();
    markdown = extractHtmlToMarkdown(raw, title);
  } else {
    throw new Error(`Format non supporté : .${ext}`);
  }

  const pdfBytes = await convertMarkdownOrTextToPdfBytes(markdown, title, {
    theme,
    fontScale: 'normal',
    orientation,
  });

  return {
    pdfBytes,
    extractedMarkdown: markdown,
    orientation,
    title,
  };
}
