import { PDFDocument } from 'pdf-lib';
import type {
  DocumentMetadata,
  LoadedSourceDoc,
  MarkdownSourceState,
  PageDescriptor,
  PdfBookmarkItem,
  ReadingComfortMode,
} from '../types/pdf';
import { inspectPdfBytes } from './pdfEngine';
import { convertMarkdownOrTextToPdfBytes } from './pdfProTools';
import { openSafeZipFile } from './safeUnzip';

export interface ImportedEbookResult {
  sourceDoc: LoadedSourceDoc;
  pages: PageDescriptor[];
  metadata: DocumentMetadata;
  bookmarks: PdfBookmarkItem[];
  markdownSource: MarkdownSourceState | null;
  isComicBook: boolean;
  chosenTheme: ReadingComfortMode;
}

export function isSupportedEbookOrComicFile(fileName: string): boolean {
  return /\.(epub|fb2|cbz)$/i.test(fileName);
}

function resolveRelativeZipPath(baseFilePath: string, relativeHref: string): string {
  const cleanHref = decodeURIComponent(relativeHref.split('#')[0].split('?')[0]).replace(
    /^\/+/,
    ''
  );
  if (!baseFilePath.includes('/')) return cleanHref;
  const baseParts = baseFilePath.split('/').slice(0, -1);
  const relParts = cleanHref.split('/');
  const stack = [...baseParts];
  for (const part of relParts) {
    if (!part || part === '.') continue;
    if (part === '..') {
      stack.pop();
    } else {
      stack.push(part);
    }
  }
  return stack.join('/');
}

function htmlDomToCleanBookMarkdown(xhtmlText: string, fallbackHeading?: string): {
  chapterTitle: string;
  markdown: string;
} {
  const parser = new DOMParser();
  let doc = parser.parseFromString(xhtmlText, 'application/xhtml+xml');
  if (doc.querySelector('parsererror')) {
    doc = parser.parseFromString(xhtmlText, 'text/html');
  }

  // Remove non-readable elements
  doc.querySelectorAll('script, style, svg, nav[epub\\:type="page-list"]').forEach((el) => {
    el.remove();
  });

  const firstHeading =
    doc.querySelector('h1, h2, h3, title')?.textContent?.replace(/\s+/g, ' ').trim() ||
    fallbackHeading ||
    '';

  const lines: string[] = [];

  const extractInlineText = (node: Node): string => {
    if (node.nodeType === Node.TEXT_NODE) {
      return (node.nodeValue || '').replace(/\s+/g, ' ');
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return '';
    const el = node as Element;
    const tag = el.tagName.toLowerCase();
    if (tag === 'br') return '\n';
    const inner = Array.from(el.childNodes).map(extractInlineText).join('');
    if (!inner.trim()) return inner;
    if (tag === 'strong' || tag === 'b') return `**${inner.trim()}** `;
    if (tag === 'em' || tag === 'i') return `*${inner.trim()}* `;
    if (tag === 'code' || tag === 'tt') return `\`${inner.trim()}\` `;
    return inner;
  };

  const walkBlock = (root: ParentNode) => {
    for (const child of Array.from(root.childNodes)) {
      if (child.nodeType === Node.TEXT_NODE) {
        const t = (child.nodeValue || '').replace(/\s+/g, ' ').trim();
        if (t.length > 1) lines.push(t, '');
        continue;
      }
      if (child.nodeType !== Node.ELEMENT_NODE) continue;
      const el = child as Element;
      const tag = el.tagName.toLowerCase();

      if (tag === 'h1') {
        const t = el.textContent?.replace(/\s+/g, ' ').trim();
        if (t) lines.push(`# ${t}`, '');
      } else if (tag === 'h2') {
        const t = el.textContent?.replace(/\s+/g, ' ').trim();
        if (t) lines.push(`## ${t}`, '');
      } else if (tag === 'h3' || tag === 'h4' || tag === 'h5') {
        const t = el.textContent?.replace(/\s+/g, ' ').trim();
        if (t) lines.push(`### ${t}`, '');
      } else if (tag === 'p') {
        const txt = extractInlineText(el).replace(/[ \t]+/g, ' ').trim();
        if (txt) lines.push(txt, '');
      } else if (tag === 'blockquote') {
        const txt = el.textContent?.replace(/\s+/g, ' ').trim();
        if (txt) lines.push(`> ${txt}`, '');
      } else if (tag === 'pre') {
        const codeTxt = (el.textContent || '').trimEnd();
        if (codeTxt) lines.push('```', codeTxt, '```', '');
      } else if (tag === 'ul' || tag === 'ol') {
        const items = Array.from(el.querySelectorAll(':scope > li'));
        items.forEach((li, idx) => {
          const t = extractInlineText(li).replace(/\s+/g, ' ').trim();
          if (t) {
            lines.push(tag === 'ol' ? `${idx + 1}. ${t}` : `- ${t}`);
          }
        });
        lines.push('');
      } else if (tag === 'hr') {
        lines.push('---', '');
      } else {
        walkBlock(el);
      }
    }
  };

  const body = doc.querySelector('body') || doc.documentElement;
  if (body) walkBlock(body);

  const md = lines.join('\n').replace(/\n{3,}/g, '\n\n').trim();
  return {
    chapterTitle: firstHeading,
    markdown: md,
  };
}

async function imageBytesToNormalizedBookPageJpeg(
  rawBytes: Uint8Array,
  mimeType: string
): Promise<{ jpegBytes: Uint8Array; widthPts: number; heightPts: number } | null> {
  try {
    const copy = new Uint8Array(rawBytes.byteLength);
    copy.set(rawBytes);
    const blob = new Blob([copy.buffer], { type: mimeType || 'image/jpeg' });
    const url = URL.createObjectURL(blob);
    try {
      const img = await new Promise<HTMLImageElement>((resolve, reject) => {
        const el = new Image();
        el.onload = () => resolve(el);
        el.onerror = reject;
        el.src = url;
      });
      const natW = Math.max(1, img.naturalWidth || img.width);
      const natH = Math.max(1, img.naturalHeight || img.height);
      const targetHeightPts = 841.89; // Standard A4 / Book height in pts
      const aspect = natW / natH;
      const widthPts = Math.max(260, Math.min(1300, Number((targetHeightPts * aspect).toFixed(2))));

      // Render cleanly at up to 2200px tall
      const maxPxH = Math.min(2200, natH);
      const scale = maxPxH / natH;
      const canvas = document.createElement('canvas');
      canvas.width = Math.max(1, Math.round(natW * scale));
      canvas.height = Math.max(1, Math.round(natH * scale));
      const ctx = canvas.getContext('2d')!;
      ctx.fillStyle = '#ffffff';
      ctx.fillRect(0, 0, canvas.width, canvas.height);
      ctx.drawImage(img, 0, 0, canvas.width, canvas.height);

      const dataUrl = canvas.toDataURL('image/jpeg', 0.9);
      const b64 = dataUrl.split(',')[1] || '';
      const bin = atob(b64);
      const jpegBytes = new Uint8Array(bin.length);
      for (let i = 0; i < bin.length; i++) jpegBytes[i] = bin.charCodeAt(i);
      return { jpegBytes, widthPts, heightPts: targetHeightPts };
    } finally {
      URL.revokeObjectURL(url);
    }
  } catch {
    return null;
  }
}

async function importCbzComicArchive(file: File): Promise<ImportedEbookResult> {
  const zip = await openSafeZipFile(file);
  const imageEntries = zip
    .list()
    .filter(
      (name) =>
        !/(__MACOSX|\.DS_Store|Thumbs\.db)/i.test(name) &&
        /\.(jpe?g|png|webp|bmp|gif)$/i.test(name)
    )
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true, sensitivity: 'base' }));

  if (imageEntries.length === 0) {
    throw new Error('Aucune planche image trouvée dans cette archive .cbz');
  }

  const outPdf = await PDFDocument.create();
  const cleanTitle = file.name.replace(/\.cbz$/i, '');
  outPdf.setTitle(cleanTitle);
  outPdf.setCreator('Kaona Book & Comic Reader');

  for (const entryName of imageEntries) {
    const raw = await zip.readBytes(entryName);
    const ext = (entryName.split('.').pop() || 'jpg').toLowerCase();
    const mime =
      ext === 'png' ? 'image/png' : ext === 'webp' ? 'image/webp' : 'image/jpeg';
    const converted = await imageBytesToNormalizedBookPageJpeg(raw, mime);
    if (!converted) continue;
    const jpg = await outPdf.embedJpg(converted.jpegBytes);
    const page = outPdf.addPage([converted.widthPts, converted.heightPts]);
    page.drawImage(jpg, {
      x: 0,
      y: 0,
      width: converted.widthPts,
      height: converted.heightPts,
    });
  }

  const pdfBytes = await outPdf.save({ useObjectStreams: true });
  const { sourceDoc, pages, metadata } = await inspectPdfBytes(pdfBytes, file.name);
  return {
    sourceDoc,
    pages,
    metadata: { ...metadata, title: cleanTitle },
    bookmarks: [],
    markdownSource: null,
    isComicBook: true,
    chosenTheme: 'normal',
  };
}

async function importFb2Book(
  file: File,
  chosenTheme: ReadingComfortMode
): Promise<ImportedEbookResult> {
  const rawXml = await file.text();
  const parser = new DOMParser();
  const xml = parser.parseFromString(rawXml, 'application/xml');

  const bookTitle =
    xml.querySelector('description > title-info > book-title')?.textContent?.trim() ||
    file.name.replace(/\.fb2$/i, '');
  const firstName =
    xml.querySelector('description > title-info > author > first-name')?.textContent?.trim() || '';
  const lastName =
    xml.querySelector('description > title-info > author > last-name')?.textContent?.trim() || '';
  const author = `${firstName} ${lastName}`.trim();

  // Extract optional binary cover image
  let coverBytes: Uint8Array | null = null;
  let coverMime = 'image/jpeg';
  const coverImageEl = xml.querySelector('description > title-info > coverpage > image');
  const hrefAttr =
    coverImageEl?.getAttribute('l:href') ||
    coverImageEl?.getAttribute('xlink:href') ||
    coverImageEl?.getAttribute('href') ||
    '';
  if (hrefAttr.startsWith('#')) {
    const binId = hrefAttr.slice(1);
    const binEl = Array.from(xml.querySelectorAll('binary')).find(
      (b) => b.getAttribute('id') === binId
    );
    if (binEl?.textContent) {
      coverMime = binEl.getAttribute('content-type') || 'image/jpeg';
      try {
        const cleanB64 = binEl.textContent.replace(/\s+/g, '');
        const binStr = atob(cleanB64);
        coverBytes = new Uint8Array(binStr.length);
        for (let i = 0; i < binStr.length; i++) coverBytes[i] = binStr.charCodeAt(i);
      } catch {
        coverBytes = null;
      }
    }
  }

  const chapterChunks: Array<{ title: string; markdown: string }> = [];
  const topSections = Array.from(xml.querySelectorAll('body > section'));
  for (let i = 0; i < topSections.length; i++) {
    const sec = topSections[i];
    const secTitle =
      sec.querySelector(':scope > title')?.textContent?.replace(/\s+/g, ' ').trim() ||
      `Chapitre ${i + 1}`;
    const pList = Array.from(sec.querySelectorAll('p'))
      .map((p) => p.textContent?.replace(/\s+/g, ' ').trim() || '')
      .filter(Boolean);
    if (pList.length > 0) {
      chapterChunks.push({
        title: secTitle,
        markdown: `# ${secTitle}\n\n${pList.join('\n\n')}`,
      });
    }
  }

  return assembleBookPdfWithChaptersAndCover({
    fileName: file.name,
    bookTitle,
    author,
    chapters:
      chapterChunks.length > 0
        ? chapterChunks
        : [{ title: bookTitle, markdown: xml.documentElement.textContent || bookTitle }],
    coverBytes,
    coverMime,
    chosenTheme,
  });
}

async function importEpubBook(
  file: File,
  chosenTheme: ReadingComfortMode
): Promise<ImportedEbookResult> {
  const zip = await openSafeZipFile(file);
  const parser = new DOMParser();

  // 1. Locate OPF package via META-INF/container.xml
  let opfPath = '';
  if (zip.has('META-INF/container.xml')) {
    const containerXml = parser.parseFromString(
      await zip.readText('META-INF/container.xml'),
      'application/xml'
    );
    opfPath = containerXml.querySelector('rootfile')?.getAttribute('full-path') || '';
  }
  if (!opfPath) {
    const fallbackOpf = zip.list().find((k) => /\.opf$/i.test(k));
    if (!fallbackOpf) {
      throw new Error('Fichier package .opf introuvable dans cet EPUB');
    }
    opfPath = fallbackOpf;
  }

  if (!zip.has(opfPath)) {
    throw new Error('Impossible de lire le manifeste OPF de cet EPUB');
  }
  const opfXml = parser.parseFromString(await zip.readText(opfPath), 'application/xml');

  const getMetaText = (localName: string): string => {
    const byTag = opfXml.getElementsByTagName(`dc:${localName}`)[0] || opfXml.getElementsByTagName(localName)[0];
    return byTag?.textContent?.replace(/\s+/g, ' ').trim() || '';
  };

  const bookTitle = getMetaText('title') || file.name.replace(/\.epub$/i, '');
  const author = getMetaText('creator') || '';

  // 2. Parse Manifest items
  const manifest = new Map<
    string,
    { id: string; href: string; zipPath: string; mediaType: string; properties: string }
  >();
  for (const itemEl of Array.from(opfXml.getElementsByTagName('item'))) {
    const id = itemEl.getAttribute('id') || '';
    const href = itemEl.getAttribute('href') || '';
    const mediaType = itemEl.getAttribute('media-type') || '';
    const properties = itemEl.getAttribute('properties') || '';
    if (id && href) {
      manifest.set(id, {
        id,
        href,
        zipPath: resolveRelativeZipPath(opfPath, href),
        mediaType,
        properties,
      });
    }
  }

  // 3. Parse NCX / EPUB3 Nav Table of Contents labels by zipPath
  const tocTitleByZipPath = new Map<string, string>();
  const navItem = Array.from(manifest.values()).find((m) =>
    m.properties.split(/\s+/).includes('nav')
  );
  if (navItem && zip.has(navItem.zipPath)) {
    const navHtml = parser.parseFromString(
      await zip.readText(navItem.zipPath),
      'text/html'
    );
    for (const a of Array.from(navHtml.querySelectorAll('nav a[href]'))) {
      const href = a.getAttribute('href') || '';
      const label = a.textContent?.replace(/\s+/g, ' ').trim() || '';
      if (href && label) {
        tocTitleByZipPath.set(resolveRelativeZipPath(navItem.zipPath, href), label);
      }
    }
  } else {
    const ncxItem = Array.from(manifest.values()).find((m) =>
      /ncx/i.test(m.mediaType) || /\.ncx$/i.test(m.href)
    );
    if (ncxItem && zip.has(ncxItem.zipPath)) {
      const ncxXml = parser.parseFromString(
        await zip.readText(ncxItem.zipPath),
        'application/xml'
      );
      for (const np of Array.from(ncxXml.getElementsByTagName('navPoint'))) {
        const label = np.getElementsByTagName('text')[0]?.textContent?.replace(/\s+/g, ' ').trim() || '';
        const src = np.getElementsByTagName('content')[0]?.getAttribute('src') || '';
        if (label && src) {
          tocTitleByZipPath.set(resolveRelativeZipPath(ncxItem.zipPath, src), label);
        }
      }
    }
  }

  // 4. Detect Cover Image in Manifest
  let coverBytes: Uint8Array | null = null;
  let coverMime = 'image/jpeg';
  const coverMetaId =
    Array.from(opfXml.getElementsByTagName('meta'))
      .find((m) => m.getAttribute('name') === 'cover')
      ?.getAttribute('content') || '';
  const coverManifestItem =
    Array.from(manifest.values()).find((m) =>
      m.properties.split(/\s+/).includes('cover-image')
    ) ||
    (coverMetaId ? manifest.get(coverMetaId) : undefined) ||
    Array.from(manifest.values()).find(
      (m) => /^image\//i.test(m.mediaType) && /cover/i.test(m.href)
    );

  if (coverManifestItem) {
    const zEntry = zip.find(coverManifestItem.zipPath, true);
    if (zEntry) {
      coverBytes = await zip.readBytes(zEntry);
      coverMime = coverManifestItem.mediaType || 'image/jpeg';
    }
  }

  // 5. Read Spine chapters in reading order
  const spineRefs = Array.from(opfXml.getElementsByTagName('itemref'));
  const chapters: Array<{ title: string; markdown: string }> = [];

  for (let sIdx = 0; sIdx < spineRefs.length; sIdx++) {
    const idref = spineRefs[sIdx].getAttribute('idref') || '';
    const item = manifest.get(idref);
    if (!item) continue;
    if (!/(html|xml)/i.test(item.mediaType) && !/\.(x?html?|xml)$/i.test(item.href)) {
      continue;
    }

    const zEntry = zip.find(item.zipPath, true);
    if (!zEntry) continue;

    const rawXhtml = await zip.readText(zEntry);
    const tocLabel = tocTitleByZipPath.get(item.zipPath);
    const parsed = htmlDomToCleanBookMarkdown(rawXhtml, tocLabel);
    if (!parsed.markdown || parsed.markdown.length < 6) continue;

    const chTitle = parsed.chapterTitle || tocLabel || `Chapitre ${chapters.length + 1}`;
    const hasTopH1 = /^#\s+/m.test(parsed.markdown.slice(0, 120));
    chapters.push({
      title: chTitle,
      markdown: hasTopH1 ? parsed.markdown : `# ${chTitle}\n\n${parsed.markdown}`,
    });
  }

  if (chapters.length === 0) {
    chapters.push({
      title: bookTitle,
      markdown: `# ${bookTitle}\n\n*(Ce livre EPUB contient une mise en page fixe ou uniquement des illustrations.)*`,
    });
  }

  return assembleBookPdfWithChaptersAndCover({
    fileName: file.name,
    bookTitle,
    author,
    chapters,
    coverBytes,
    coverMime,
    chosenTheme,
  });
}

async function assembleBookPdfWithChaptersAndCover(params: {
  fileName: string;
  bookTitle: string;
  author: string;
  chapters: Array<{ title: string; markdown: string }>;
  coverBytes: Uint8Array | null;
  coverMime: string;
  chosenTheme: ReadingComfortMode;
}): Promise<ImportedEbookResult> {
  const { fileName, bookTitle, author, chapters, coverBytes, coverMime } = params;
  const effectiveTheme: ReadingComfortMode =
    params.chosenTheme === 'normal' ? 'claude-warm' : params.chosenTheme;

  const headerAuthorLine = author ? `> **Auteur :** ${author}\n\n` : '';
  const combinedMarkdown =
    headerAuthorLine +
    chapters.map((ch) => ch.markdown).join('\n\n---\n\n');

  // Render each chapter or build combined themed PDF + approximate/exact chapter bookmarks!
  // Even better: render chapters into one PDF so chapter page starts are 100% exact!
  const finalPdf = await PDFDocument.create();
  finalPdf.setTitle(bookTitle);
  if (author) finalPdf.setAuthor(author);
  finalPdf.setCreator('Kaona eBook & PDF Studio');

  const bookmarks: PdfBookmarkItem[] = [];
  let pageCursor = 0;

  // 1. Optional Front Cover Page (Page 1 -> Cover Solo in 2-Page Book Spread!)
  if (coverBytes) {
    const convCover = await imageBytesToNormalizedBookPageJpeg(coverBytes, coverMime);
    if (convCover) {
      const jpg = await finalPdf.embedJpg(convCover.jpegBytes);
      const coverPage = finalPdf.addPage([595.28, 841.89]);
      // Fill subtle dark/ivory background and fit cover cleanly
      const scale = Math.max(595.28 / convCover.widthPts, 841.89 / convCover.heightPts);
      const drawW = convCover.widthPts * scale;
      const drawH = convCover.heightPts * scale;
      coverPage.drawImage(jpg, {
        x: (595.28 - drawW) / 2,
        y: (841.89 - drawH) / 2,
        width: drawW,
        height: drawH,
      });
      bookmarks.push({
        id: `ebm_cover`,
        title: 'Couverture',
        pageIndex: 0,
        level: 0,
      });
      pageCursor = 1;
    }
  }

  // 2. Render chapters (group if > 35 micro-chapters so opening a 120-file EPUB stays instant < 1.2s!)
  const maxSeparateSections = 32;
  const groupedChapters: Array<{ title: string; markdown: string }> = [];
  if (chapters.length <= maxSeparateSections) {
    groupedChapters.push(...chapters);
  } else {
    const chunkSize = Math.ceil(chapters.length / maxSeparateSections);
    for (let i = 0; i < chapters.length; i += chunkSize) {
      const slice = chapters.slice(i, i + chunkSize);
      groupedChapters.push({
        title: slice[0].title,
        markdown: slice.map((s) => s.markdown).join('\n\n---\n\n'),
      });
    }
  }

  for (let cIdx = 0; cIdx < groupedChapters.length; cIdx++) {
    const ch = groupedChapters[cIdx];
    const chMd = cIdx === 0 && author ? `> **${author}**\n\n${ch.markdown}` : ch.markdown;
    const chBytes = await convertMarkdownOrTextToPdfBytes(chMd, `${bookTitle} — ${ch.title}`, {
      theme: effectiveTheme,
      fontScale: 'normal',
      orientation: 'portrait',
    });
    const chDoc = await PDFDocument.load(chBytes);
    const copied = await finalPdf.copyPages(chDoc, chDoc.getPageIndices());
    bookmarks.push({
      id: `ebm_ch_${cIdx}`,
      title: ch.title.slice(0, 80),
      pageIndex: pageCursor,
      level: 0,
    });
    for (const p of copied) {
      finalPdf.addPage(p);
      pageCursor++;
    }
  }

  const finalBytes = await finalPdf.save({ useObjectStreams: true });
  const { sourceDoc, pages, metadata } = await inspectPdfBytes(finalBytes, fileName);
  sourceDoc.isNativeThemedMarkdown = true;
  sourceDoc.markdownTheme = effectiveTheme;

  return {
    sourceDoc,
    pages,
    metadata: {
      ...metadata,
      title: bookTitle,
      author: author || metadata.author,
    },
    bookmarks,
    markdownSource: {
      rawText: combinedMarkdown,
      title: bookTitle,
      fontScale: 'normal',
      orientation: 'portrait',
    },
    isComicBook: false,
    chosenTheme: effectiveTheme,
  };
}

export async function importEbookOrComicFile(
  file: File,
  preferredTheme: ReadingComfortMode = 'claude-warm'
): Promise<ImportedEbookResult> {
  if (/\.cbz$/i.test(file.name)) {
    return importCbzComicArchive(file);
  }
  if (/\.fb2$/i.test(file.name)) {
    return importFb2Book(file, preferredTheme);
  }
  return importEpubBook(file, preferredTheme);
}
