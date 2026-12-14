import { PDFDocument, rgb } from 'pdf-lib';
import type {
  DocumentMetadata,
  ExtractedPresentationAsset,
  LoadedSourceDoc,
  PageAnnotation,
  PageDescriptor,
  PresentationDeckState,
} from '../types/pdf';
import { inspectPdfBytes } from './pdfEngine';
import { openSafeZipFile, UnsafeArchiveError, type SafeZip } from './safeUnzip';

export interface ImportedPresentationResult {
  sourceDoc: LoadedSourceDoc;
  pages: PageDescriptor[];
  metadata: DocumentMetadata;
  initialAnnotationsByPage: Record<string, PageAnnotation[]>;
  deckState: PresentationDeckState;
}

/**
 * Pure-TS Snappy block decompressor for Apple iWork (.key / .pages / .numbers) .iwa files.
 */
function decompressSnappyBlock(src: Uint8Array): Uint8Array | null {
  try {
    let pos = 0;
    let uncompressedLen = 0;
    let shift = 0;
    while (pos < src.length) {
      const b = src[pos++];
      uncompressedLen |= (b & 0x7f) << shift;
      if ((b & 0x80) === 0) break;
      shift += 7;
      if (shift > 28) return null;
    }

    if (uncompressedLen <= 0 || uncompressedLen > 32 * 1024 * 1024) {
      return null;
    }

    const out = new Uint8Array(uncompressedLen);
    let outPos = 0;

    while (pos < src.length && outPos < uncompressedLen) {
      const tag = src[pos++];
      const tagType = tag & 0x03;

      if (tagType === 0) {
        // Literal
        let len = (tag >>> 2) + 1;
        if (len > 60) {
          const extraBytes = len - 60;
          len = 0;
          for (let i = 0; i < extraBytes && pos < src.length; i++) {
            len |= src[pos++] << (i * 8);
          }
          len += 1;
        }
        if (pos + len > src.length || outPos + len > uncompressedLen) break;
        out.set(src.subarray(pos, pos + len), outPos);
        pos += len;
        outPos += len;
      } else {
        // Copy with 1, 2, or 4-byte offset
        let len = 0;
        let offset = 0;
        if (tagType === 1) {
          len = ((tag >>> 2) & 0x07) + 4;
          if (pos >= src.length) break;
          offset = ((tag & 0xe0) << 3) | src[pos++];
        } else if (tagType === 2) {
          len = (tag >>> 2) + 1;
          if (pos + 2 > src.length) break;
          offset = src[pos] | (src[pos + 1] << 8);
          pos += 2;
        } else {
          len = (tag >>> 2) + 1;
          if (pos + 4 > src.length) break;
          offset =
            src[pos] |
            (src[pos + 1] << 8) |
            (src[pos + 2] << 16) |
            (src[pos + 3] << 24);
          pos += 4;
        }

        if (offset <= 0 || offset > outPos) break;
        for (let i = 0; i < len && outPos < uncompressedLen; i++) {
          out[outPos] = out[outPos - offset];
          outPos++;
        }
      }
    }

    return out.subarray(0, outPos);
  } catch {
    return null;
  }
}

/**
 * Unpacks an Apple iWork Framed-Snappy .iwa stream into concatenated raw Protobuf bytes.
 */
function unpackIwaStream(iwaBytes: Uint8Array): Uint8Array {
  const chunks: Uint8Array[] = [];
  let offset = 0;
  let totalLen = 0;

  while (offset + 4 <= iwaBytes.length) {
    const chunkType = iwaBytes[offset];
    const chunkLen =
      iwaBytes[offset + 1] |
      (iwaBytes[offset + 2] << 8) |
      (iwaBytes[offset + 3] << 16);
    offset += 4;

    if (chunkLen <= 0 || offset + chunkLen > iwaBytes.length) break;
    const slice = iwaBytes.subarray(offset, offset + chunkLen);
    offset += chunkLen;

    if (chunkType === 0) {
      const dec = decompressSnappyBlock(slice);
      if (dec && dec.length > 0) {
        chunks.push(dec);
        totalLen += dec.length;
      }
    } else if (chunkType === 1) {
      chunks.push(slice);
      totalLen += slice.length;
    }
  }

  if (chunks.length === 0) return iwaBytes;
  const merged = new Uint8Array(totalLen);
  let cursor = 0;
  for (const c of chunks) {
    merged.set(c, cursor);
    cursor += c.length;
  }
  return merged;
}

const IWORK_INTERNAL_TOKEN_RE =
  /^(?:TS[A-Z]{2,}|KN[A-Z]{2,}|SFNS|Helvetica|Arial|Avenir|Futura|GillSans|Palatino|Menlo|Monaco|[0-9A-Fa-f]{8}-[0-9A-Fa-f]{4}|Data\/|Index\/|Metadata\/|theme-|paragraph-style|character-style|list-style)/;

/**
 * Extracts clean human-readable UTF-8 text blocks from decompressed iWork Protobuf bytes.
 */
function extractCleanStringsFromProtobuf(raw: Uint8Array): string[] {
  const decoder = new TextDecoder('utf-8', { fatal: true });
  const results: string[] = [];
  const seen = new Set<string>();

  // Scan length-delimited Protobuf wire type 2 fields (tag & 0x07 === 2)
  for (let i = 0; i < raw.length - 3; i++) {
    const wireType = raw[i] & 0x07;
    const fieldNum = raw[i] >>> 3;
    if (wireType !== 2 || fieldNum === 0 || fieldNum > 64) continue;

    // Read varint length
    let pos = i + 1;
    let strLen = 0;
    let shift = 0;
    let validVarint = true;
    while (pos < raw.length && shift <= 21) {
      const b = raw[pos++];
      strLen |= (b & 0x7f) << shift;
      if ((b & 0x80) === 0) break;
      shift += 7;
      if (pos >= raw.length) validVarint = false;
    }

    if (!validVarint || strLen < 3 || strLen > 2400 || pos + strLen > raw.length) {
      continue;
    }

    const candidateBytes = raw.subarray(pos, pos + strLen);
    // Reject if contains binary control characters (except \n, \r, \t)
    let binaryFound = false;
    for (let k = 0; k < candidateBytes.length; k++) {
      const c = candidateBytes[k];
      if (c < 0x20 && c !== 0x0a && c !== 0x0d && c !== 0x09) {
        binaryFound = true;
        break;
      }
    }
    if (binaryFound) continue;

    try {
      const decoded = decoder.decode(candidateBytes).trim();
      if (
        decoded.length >= 3 &&
        /[A-Za-zÀ-ÿ0-9]{2,}/.test(decoded) &&
        !IWORK_INTERNAL_TOKEN_RE.test(decoded) &&
        !/\.(?:png|jpe?g|pdf|iwa|plist|xml)$/i.test(decoded) &&
        !/^[A-Za-z0-9+/=_-]{24,}$/.test(decoded)
      ) {
        const normalized = decoded.replace(/\r\n/g, '\n').trim();
        if (!seen.has(normalized)) {
          seen.add(normalized);
          results.push(normalized);
        }
        i = pos + strLen - 1;
      }
    } catch {
      // Not valid UTF-8 string
    }
  }

  return results;
}

function uint8ToBase64DataUrl(bytes: Uint8Array, mime: string): string {
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const sub = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...sub);
  }
  return `data:${mime};base64,${btoa(binary)}`;
}

async function measureImageDataUrl(
  dataUrl: string
): Promise<{ width: number; height: number }> {
  return new Promise((resolve) => {
    const img = new Image();
    img.onload = () =>
      resolve({
        width: img.naturalWidth || 800,
        height: img.naturalHeight || 600,
      });
    img.onerror = () => resolve({ width: 800, height: 600 });
    img.src = dataUrl;
  });
}

function getMimeFromFileName(name: string): string | null {
  const lower = name.toLowerCase();
  if (lower.endsWith('.png')) return 'image/png';
  if (lower.endsWith('.jpg') || lower.endsWith('.jpeg')) return 'image/jpeg';
  if (lower.endsWith('.webp')) return 'image/webp';
  return null;
}

/**
 * Imports an Apple Keynote (.key) or PowerPoint (.pptx) archive into Kaona Files's
 * interactive workspace + PresentationDeckState.
 */
export async function importKeynoteOrPptxFile(
  file: File
): Promise<ImportedPresentationResult> {
  const isPptx = /\.pptx$/i.test(file.name);

  let zip: SafeZip;
  try {
    zip = await openSafeZipFile(file);
  } catch (err) {
    if (err instanceof UnsafeArchiveError) throw err;
    throw new Error(
      `Impossible de décompresser l’archive ${file.name}. Vérifiez que le fichier Keynote (.key) a été enregistré en tant que fichier unique (et non dossier non compressé).`
    );
  }

  if (isPptx) {
    return importPptxZip(zip, file.name);
  }
  return importKeynoteZip(zip, file.name);
}

async function importKeynoteZip(
  zip: SafeZip,
  fileName: string
): Promise<ImportedPresentationResult> {
  const entryNames = zip.list();

  // 1. Extract high-res media assets from Data/* (skipping tiny -small thumbnails when full version exists)
  const extractedAssets: ExtractedPresentationAsset[] = [];
  const dataImageEntries = entryNames
    .filter((p) => getMimeFromFileName(p) !== null)
    .filter((p) => !/thumbnail|preview-micro|-small\./i.test(p))
    .slice(0, 48);

  for (const path of dataImageEntries) {
    const mime = getMimeFromFileName(path)!;
    const imgBytes = await zip.readBytes(path);
    if (imgBytes.length < 400) continue;
    const dataUrl = uint8ToBase64DataUrl(imgBytes, mime);
    const dims = await measureImageDataUrl(dataUrl);
    const cleanName = path.split('/').pop() || path;
    extractedAssets.push({
      id: `kasset_${extractedAssets.length}_${Math.random().toString(36).slice(2, 6)}`,
      name: cleanName,
      mimeType: mime,
      dataUrl,
      width: dims.width,
      height: dims.height,
    });
  }

  // 2. Extract slide texts from Index/Slide*.iwa (modern Keynote) or index.apxl (Keynote '09)
  const slideIwaPaths = entryNames
    .filter((p) => /^Index\/Slide[^/]*\.iwa$/i.test(p))
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));

  const slideTextsList: string[][] = [];
  for (const sPath of slideIwaPaths) {
    const rawIwa = await zip.readBytes(sPath);
    const unpacked = unpackIwaStream(rawIwa);
    const texts = extractCleanStringsFromProtobuf(unpacked);
    if (texts.length > 0) {
      slideTextsList.push(texts);
    }
  }

  // Fallback: check legacy index.apxl XML if no .iwa slide texts
  if (slideTextsList.length === 0) {
    const apxlEntry = entryNames.find((p) => /index\.apxl$/i.test(p));
    if (apxlEntry) {
      const xmlStr = await zip.readText(apxlEntry);
      const parser = new DOMParser();
      const xmlDoc = parser.parseFromString(xmlStr, 'application/xml');
      const slideNodes = Array.from(xmlDoc.getElementsByTagNameNS('*', 'slide'));
      for (const sn of slideNodes) {
        const paras = Array.from(sn.getElementsByTagNameNS('*', 'p'))
          .map((n) => (n.textContent || '').trim())
          .filter(Boolean);
        if (paras.length > 0) slideTextsList.push(paras);
      }
    }
  }

  // 3. Check if Keynote embedded `QuickLook/Preview.pdf` (lossless vector slides!)
  const previewPdfEntry = entryNames.find((p) => /Preview\.pdf$/i.test(p));
  if (previewPdfEntry) {
    const pdfBytes = await zip.readBytes(previewPdfEntry);
    const inspected = await inspectPdfBytes(pdfBytes, fileName);
    const slideNotes: Record<string, string> = {};
    inspected.pages.forEach((pg, idx) => {
      if (slideTextsList[idx] && slideTextsList[idx].length > 0) {
        slideNotes[pg.id] = slideTextsList[idx].join('\n• ');
      }
    });

    return {
      sourceDoc: inspected.sourceDoc,
      pages: inspected.pages,
      metadata: {
        ...inspected.metadata,
        title: fileName.replace(/\.key$/i, ''),
      },
      initialAnnotationsByPage: {},
      deckState: {
        sourceFormat: 'keynote',
        originalFileName: fileName,
        hasEmbeddedPreviewPdf: true,
        extractedAssets,
        slideNotes,
      },
    };
  }

  // 4. Reconstruct editable 16:9 Keynote slides when QuickLook/Preview.pdf was omitted
  const slideCount = Math.max(
    1,
    slideTextsList.length || Math.min(20, Math.max(1, extractedAssets.length))
  );

  const pdfDoc = await PDFDocument.create();
  pdfDoc.setTitle(fileName.replace(/\.key$/i, ''));
  pdfDoc.setCreator('Kaona Files Presentation Studio');

  const slideW = 960;
  const slideH = 540;

  for (let s = 0; s < slideCount; s++) {
    const p = pdfDoc.addPage([slideW, slideH]);
    // Clean modern off-white Keynote canvas background
    p.drawRectangle({
      x: 0,
      y: 0,
      width: slideW,
      height: slideH,
      color: rgb(0.985, 0.988, 0.995),
    });
  }

  const synthBytes = await pdfDoc.save();
  const inspected = await inspectPdfBytes(synthBytes, fileName);
  const initialAnnotationsByPage: Record<string, PageAnnotation[]> = {};
  const slideNotes: Record<string, string> = {};

  inspected.pages.forEach((pg, idx) => {
    const anns: PageAnnotation[] = [];
    const texts = slideTextsList[idx] || [];
    const asset = extractedAssets[idx];

    if (texts.length > 0) {
      slideNotes[pg.id] = texts.join('\n');
    }

    const hasImage = Boolean(asset);
    const textColWidth = hasImage ? 0.48 : 0.84;

    // Title block
    const titleText =
      texts[0] || (idx === 0 ? fileName.replace(/\.key$/i, '') : `Slide ${idx + 1}`);
    anns.push({
      id: `ann_key_title_${idx}_${Date.now()}`,
      pageId: pg.id,
      type: 'text',
      x: 0.07,
      y: 0.11,
      width: textColWidth,
      height: 0.16,
      text: titleText,
      fontSize: 28,
      fontFamily: 'Inter',
      fontWeight: 'bold',
      color: '#0f172a',
      lineHeight: 1.18,
    });

    // Body / Bullet block inside a subtle frosted card
    if (texts.length > 1) {
      const bodyStr = texts
        .slice(1, 8)
        .map((t) => `• ${t}`)
        .join('\n');
      anns.push({
        id: `ann_key_body_${idx}_${Date.now()}`,
        pageId: pg.id,
        type: 'blur-card',
        x: 0.07,
        y: 0.31,
        width: textColWidth,
        height: 0.54,
        text: bodyStr,
        fontSize: 15,
        fontFamily: 'Inter',
        color: '#1e293b',
        backgroundColor: 'rgba(241, 245, 249, 0.75)',
        borderColor: 'rgba(203, 213, 225, 0.8)',
        blurRadius: 10,
        borderRadius: 16,
        padding: 14,
        shadowIntensity: 0.18,
        lineHeight: 1.38,
      });
    }

    // Slide media image on the right side
    if (asset) {
      anns.push({
        id: `ann_key_img_${idx}_${Date.now()}`,
        pageId: pg.id,
        type: 'image',
        x: texts.length > 0 ? 0.58 : 0.15,
        y: 0.12,
        width: texts.length > 0 ? 0.36 : 0.7,
        height: 0.74,
        imageDataUrl: asset.dataUrl,
        borderRadius: 14,
        shadowIntensity: 0.32,
      });
    }

    initialAnnotationsByPage[pg.id] = anns;
  });

  return {
    sourceDoc: inspected.sourceDoc,
    pages: inspected.pages,
    metadata: {
      ...inspected.metadata,
      title: fileName.replace(/\.key$/i, ''),
    },
    initialAnnotationsByPage,
    deckState: {
      sourceFormat: 'keynote',
      originalFileName: fileName,
      hasEmbeddedPreviewPdf: false,
      extractedAssets,
      slideNotes,
    },
  };
}

/**
 * Imports a PowerPoint / Keynote-exported .pptx presentation into editable 16:9 slides.
 */
async function importPptxZip(
  zip: SafeZip,
  fileName: string
): Promise<ImportedPresentationResult> {
  const entryNames = zip.list();

  // Extract media assets from ppt/media/*
  const mediaByPath = new Map<string, ExtractedPresentationAsset>();
  const extractedAssets: ExtractedPresentationAsset[] = [];

  for (const path of entryNames) {
    if (!path.startsWith('ppt/media/')) continue;
    const mime = getMimeFromFileName(path);
    if (!mime) continue;
    const bytes = await zip.readBytes(path);
    const dataUrl = uint8ToBase64DataUrl(bytes, mime);
    const dims = await measureImageDataUrl(dataUrl);
    const asset: ExtractedPresentationAsset = {
      id: `passet_${extractedAssets.length}_${Math.random().toString(36).slice(2, 6)}`,
      name: path.split('/').pop() || path,
      mimeType: mime,
      dataUrl,
      width: dims.width,
      height: dims.height,
    };
    extractedAssets.push(asset);
    mediaByPath.set(path, asset);
  }

  // Read presentation slide size in EMUs (default 16:9 = 12192000 x 6858000)
  let slideEmuW = 12192000;
  let slideEmuH = 6858000;
  if (zip.has('ppt/presentation.xml')) {
    const presXml = await zip.readText('ppt/presentation.xml');
    const sldSzMatch = presXml.match(/<p:sldSz[^>]*cx="(\d+)"[^>]*cy="(\d+)"/);
    if (sldSzMatch) {
      slideEmuW = Math.max(1000000, Number(sldSzMatch[1]));
      slideEmuH = Math.max(1000000, Number(sldSzMatch[2]));
    }
  }

  const slidePaths = entryNames
    .filter((p) => /^ppt\/slides\/slide\d+\.xml$/i.test(p))
    .sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));

  const slideCount = Math.max(1, slidePaths.length);
  const pdfDoc = await PDFDocument.create();
  const slideW = 960;
  const slideH = Math.round((960 * slideEmuH) / slideEmuW) || 540;

  for (let i = 0; i < slideCount; i++) {
    const p = pdfDoc.addPage([slideW, slideH]);
    p.drawRectangle({
      x: 0,
      y: 0,
      width: slideW,
      height: slideH,
      color: rgb(1, 1, 1),
    });
  }

  const synthBytes = await pdfDoc.save();
  const inspected = await inspectPdfBytes(synthBytes, fileName);
  const initialAnnotationsByPage: Record<string, PageAnnotation[]> = {};
  const slideNotes: Record<string, string> = {};
  const parser = new DOMParser();

  for (let sIdx = 0; sIdx < slidePaths.length; sIdx++) {
    const slidePath = slidePaths[sIdx];
    const pageDesc = inspected.pages[sIdx];
    if (!pageDesc) continue;

    // Map rId -> ppt/media/* from ppt/slides/_rels/slideN.xml.rels
    const relPath = slidePath.replace(
      'ppt/slides/',
      'ppt/slides/_rels/'
    ) + '.rels';
    const relMap = new Map<string, ExtractedPresentationAsset>();
    if (zip.has(relPath)) {
      const relXml = await zip.readText(relPath);
      const relDoc = parser.parseFromString(relXml, 'application/xml');
      const relNodes = Array.from(relDoc.getElementsByTagName('Relationship'));
      for (const rn of relNodes) {
        const id = rn.getAttribute('Id') || '';
        const target = (rn.getAttribute('Target') || '').replace(/^\.\.\//, 'ppt/');
        const asset = mediaByPath.get(target);
        if (id && asset) relMap.set(id, asset);
      }
    }

    const slideXml = await zip.readText(slidePath);
    const xmlDoc = parser.parseFromString(slideXml, 'application/xml');
    const anns: PageAnnotation[] = [];
    const collectedTexts: string[] = [];

    // Extract pictures (<p:pic>)
    const picNodes = Array.from(xmlDoc.getElementsByTagNameNS('*', 'pic'));
    picNodes.forEach((pic, pIdx) => {
      const blip = pic.getElementsByTagNameNS('*', 'blip')[0];
      const embedId =
        blip?.getAttribute('r:embed') ||
        blip?.getAttributeNS(
          'http://schemas.openxmlformats.org/officeDocument/2006/relationships',
          'embed'
        ) ||
        '';
      const asset = relMap.get(embedId);
      if (!asset) return;

      const off = pic.getElementsByTagNameNS('*', 'off')[0];
      const ext = pic.getElementsByTagNameNS('*', 'ext')[0];
      const xNorm = off ? Number(off.getAttribute('x') || 0) / slideEmuW : 0.55;
      const yNorm = off ? Number(off.getAttribute('y') || 0) / slideEmuH : 0.15;
      const wNorm = ext ? Number(ext.getAttribute('cx') || 0) / slideEmuW : 0.35;
      const hNorm = ext ? Number(ext.getAttribute('cy') || 0) / slideEmuH : 0.6;

      anns.push({
        id: `ann_pptx_pic_${sIdx}_${pIdx}_${Date.now()}`,
        pageId: pageDesc.id,
        type: 'image',
        x: Math.max(0, Math.min(0.92, xNorm)),
        y: Math.max(0, Math.min(0.92, yNorm)),
        width: Math.max(0.06, Math.min(1, wNorm)),
        height: Math.max(0.06, Math.min(1, hNorm)),
        imageDataUrl: asset.dataUrl,
      });
    });

    // Extract text shapes (<p:sp>)
    const spNodes = Array.from(xmlDoc.getElementsByTagNameNS('*', 'sp'));
    spNodes.forEach((sp, spIdx) => {
      const pNodes = Array.from(sp.getElementsByTagNameNS('*', 'p'));
      const paraLines = pNodes
        .map((pNode) =>
          Array.from(pNode.getElementsByTagNameNS('*', 't'))
            .map((t) => t.textContent || '')
            .join('')
            .trim()
        )
        .filter(Boolean);

      if (paraLines.length === 0) return;
      const fullText = paraLines.join('\n');
      collectedTexts.push(fullText);

      const off = sp.getElementsByTagNameNS('*', 'off')[0];
      const ext = sp.getElementsByTagNameNS('*', 'ext')[0];
      const xNorm = off ? Number(off.getAttribute('x') || 0) / slideEmuW : 0.08;
      const yNorm = off
        ? Number(off.getAttribute('y') || 0) / slideEmuH
        : 0.12 + spIdx * 0.18;
      const wNorm = ext ? Number(ext.getAttribute('cx') || 0) / slideEmuW : 0.82;
      const hNorm = ext ? Number(ext.getAttribute('cy') || 0) / slideEmuH : 0.16;

      const isTitle = spIdx === 0 && fullText.length < 110;
      anns.push({
        id: `ann_pptx_txt_${sIdx}_${spIdx}_${Date.now()}`,
        pageId: pageDesc.id,
        type: 'text',
        x: Math.max(0.02, Math.min(0.9, xNorm)),
        y: Math.max(0.02, Math.min(0.9, yNorm)),
        width: Math.max(0.14, Math.min(0.95, wNorm)),
        height: Math.max(0.06, Math.min(0.85, hNorm)),
        text: fullText,
        fontSize: isTitle ? 26 : 15,
        fontWeight: isTitle ? 'bold' : 'normal',
        fontFamily: 'Inter',
        color: '#0f172a',
      });
    });

    if (collectedTexts.length > 0) {
      slideNotes[pageDesc.id] = collectedTexts.join('\n');
    }
    initialAnnotationsByPage[pageDesc.id] = anns;
  }

  return {
    sourceDoc: inspected.sourceDoc,
    pages: inspected.pages,
    metadata: {
      ...inspected.metadata,
      title: fileName.replace(/\.pptx$/i, ''),
    },
    initialAnnotationsByPage,
    deckState: {
      sourceFormat: 'pptx',
      originalFileName: fileName,
      hasEmbeddedPreviewPdf: false,
      extractedAssets,
      slideNotes,
    },
  };
}
