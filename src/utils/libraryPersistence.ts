import type {
  LibraryCollectionId,
  LibraryGlobalSearchHit,
  LoadedSourceDoc,
  PageDescriptor,
  ReadingComfortMode,
  VisualLibraryEntry,
} from '../types/pdf';
import { getPdfjsProxy, renderPageToCanvas } from './pdfEngine';

const DB_NAME = 'kaona_visual_library_db';
const DB_VERSION = 1;
const STORE_META = 'library_meta';
const STORE_TEXT = 'library_text_index';
const STORE_BYTES = 'library_offline_bytes';

interface StoredTextIndexRecord {
  id: string;
  pageTexts: string[];
  updatedAt: number;
}

interface StoredOfflineBytesRecord {
  id: string;
  fileName: string;
  ext: string;
  bytes: Uint8Array;
  updatedAt: number;
}

function openLibraryDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    if (typeof indexedDB === 'undefined') {
      reject(new Error('IndexedDB unavailable'));
      return;
    }
    const req = indexedDB.open(DB_NAME, DB_VERSION);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_META)) {
        db.createObjectStore(STORE_META, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_TEXT)) {
        db.createObjectStore(STORE_TEXT, { keyPath: 'id' });
      }
      if (!db.objectStoreNames.contains(STORE_BYTES)) {
        db.createObjectStore(STORE_BYTES, { keyPath: 'id' });
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error || new Error('Failed to open library DB'));
  });
}

export function inferDefaultCollection(
  fileName: string,
  ext: string
): Exclude<LibraryCollectionId, 'all'> {
  const lowerExt = (ext || '').toLowerCase();
  const lowerName = (fileName || '').toLowerCase();
  if (lowerExt === 'epub' || lowerExt === 'fb2' || lowerExt === 'cbz') {
    return 'books';
  }
  if (/facture|invoice|recu|reçu|avoir|quittance|urssaf|edf|impot|tva/i.test(lowerName)) {
    return 'invoices';
  }
  if (/contrat|bail|devis|mandat|compromis|avenant|cerfa|sign/i.test(lowerName)) {
    return 'to-sign';
  }
  return 'general';
}

export function computeLibraryEntryId(name: string, filePath?: string): string {
  const raw = (filePath || name || 'doc').trim().toLowerCase();
  let hash = 2166136261;
  for (let i = 0; i < raw.length; i++) {
    hash ^= raw.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return `lib_${(hash >>> 0).toString(16)}_${raw.replace(/[^a-z0-9]+/g, '').slice(-14)}`;
}

/**
 * Generates a crisp cover thumbnail DataURL (JPEG) from Page 1 of the opened workspace.
 */
export async function generateCoverThumbnailDataUrl(
  sourceDoc: LoadedSourceDoc | undefined,
  firstPage: PageDescriptor | undefined
): Promise<string | undefined> {
  if (!sourceDoc || !firstPage) return undefined;
  try {
    const cv = document.createElement('canvas');
    const baseW = Math.max(100, firstPage.width || 595);
    const scale = Math.max(0.28, Math.min(0.65, 240 / baseW));
    await renderPageToCanvas(sourceDoc, firstPage, cv, scale, false);
    return cv.toDataURL('image/jpeg', 0.8);
  } catch {
    return undefined;
  }
}

/**
 * Extracts per-page plain text in the background (up to 400 pages) for instant global cross-document search.
 */
export async function extractDocumentSearchIndex(
  sourceDocs: LoadedSourceDoc[],
  pages: PageDescriptor[]
): Promise<string[]> {
  const pageTexts: string[] = [];
  const maxPages = Math.min(pages.length, 400);
  for (let i = 0; i < maxPages; i++) {
    const p = pages[i];
    const src = sourceDocs.find((s) => s.id === p.sourceDocId);
    if (!src) {
      pageTexts.push('');
      continue;
    }
    try {
      const proxy = await getPdfjsProxy(src);
      const pNum = p.sourcePageIndex + 1;
      if (pNum < 1 || pNum > proxy.numPages) {
        pageTexts.push('');
        continue;
      }
      const pdfPage = await proxy.getPage(pNum);
      const tc = await pdfPage.getTextContent();
      const joined = (tc.items as Array<Record<string, unknown>>)
        .map((it) => (typeof it.str === 'string' ? it.str : ''))
        .join(' ')
        .replace(/\s+/g, ' ')
        .trim()
        .slice(0, 6000);
      pageTexts.push(joined);
    } catch {
      pageTexts.push('');
    }
  }
  return pageTexts;
}

export async function loadAllVisualLibraryEntries(): Promise<VisualLibraryEntry[]> {
  try {
    const db = await openLibraryDb();
    return await new Promise<VisualLibraryEntry[]>((resolve) => {
      const tx = db.transaction(STORE_META, 'readonly');
      const req = tx.objectStore(STORE_META).getAll();
      req.onsuccess = () => {
        const list = Array.isArray(req.result)
          ? (req.result as VisualLibraryEntry[])
          : [];
        list.sort((a, b) => b.lastOpenedAt - a.lastOpenedAt);
        resolve(list);
      };
      req.onerror = () => resolve([]);
    });
  } catch {
    return [];
  }
}

export async function findVisualLibraryEntry(
  entryId: string
): Promise<VisualLibraryEntry | null> {
  try {
    const db = await openLibraryDb();
    return await new Promise<VisualLibraryEntry | null>((resolve) => {
      const tx = db.transaction(STORE_META, 'readonly');
      const req = tx.objectStore(STORE_META).get(entryId);
      req.onsuccess = () => resolve((req.result as VisualLibraryEntry) || null);
      req.onerror = () => resolve(null);
    });
  } catch {
    return null;
  }
}

export async function upsertVisualLibraryEntry(options: {
  entry: VisualLibraryEntry;
  pageTexts?: string[];
  offlineBytes?: Uint8Array;
}): Promise<void> {
  try {
    const db = await openLibraryDb();
    const { entry, pageTexts, offlineBytes } = options;
    const canCacheBytes =
      offlineBytes && offlineBytes.byteLength > 0 && offlineBytes.byteLength <= 38 * 1024 * 1024;

    await new Promise<void>((resolve, reject) => {
      const stores = [STORE_META];
      if (pageTexts) stores.push(STORE_TEXT);
      if (canCacheBytes) stores.push(STORE_BYTES);

      const tx = db.transaction(stores, 'readwrite');
      const existingReq = tx.objectStore(STORE_META).get(entry.id);
      existingReq.onsuccess = () => {
        const prev = existingReq.result as VisualLibraryEntry | undefined;
        const merged: VisualLibraryEntry = {
          ...prev,
          ...entry,
          // Preserve user-chosen collection & favorite flag if already categorized!
          collection: prev?.collection || entry.collection,
          isFavorite: prev?.isFavorite ?? entry.isFavorite ?? false,
          coverDataUrl: entry.coverDataUrl || prev?.coverDataUrl,
          hasOfflineBytes: Boolean(canCacheBytes || prev?.hasOfflineBytes),
        };
        tx.objectStore(STORE_META).put(merged);
      };

      if (pageTexts) {
        const textRec: StoredTextIndexRecord = {
          id: entry.id,
          pageTexts,
          updatedAt: Date.now(),
        };
        tx.objectStore(STORE_TEXT).put(textRec);
      }

      if (canCacheBytes && offlineBytes) {
        const copy = new Uint8Array(offlineBytes.byteLength);
        copy.set(offlineBytes);
        const bytesRec: StoredOfflineBytesRecord = {
          id: entry.id,
          fileName: entry.name,
          ext: entry.ext,
          bytes: copy,
          updatedAt: Date.now(),
        };
        tx.objectStore(STORE_BYTES).put(bytesRec);
      }

      tx.oncomplete = () => resolve();
      tx.onerror = () => reject(tx.error);
    });
  } catch {
    // ignore IndexedDB quota errors gracefully
  }
}

export async function updateLibraryReadingProgress(
  entryId: string,
  lastPageIndex: number,
  pageCount: number,
  readingTheme?: ReadingComfortMode
): Promise<void> {
  if (!entryId) return;
  try {
    const db = await openLibraryDb();
    await new Promise<void>((resolve) => {
      const tx = db.transaction(STORE_META, 'readwrite');
      const store = tx.objectStore(STORE_META);
      const getReq = store.get(entryId);
      getReq.onsuccess = () => {
        const cur = getReq.result as VisualLibraryEntry | undefined;
        if (cur) {
          store.put({
            ...cur,
            lastPageIndex: Math.max(0, Math.min(Math.max(0, pageCount - 1), lastPageIndex)),
            pageCount: pageCount || cur.pageCount,
            readingTheme: readingTheme || cur.readingTheme,
            lastOpenedAt: Date.now(),
          });
        }
      };
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    // ignore
  }
}

export async function updateLibraryEntryMetadata(
  entryId: string,
  patch: Partial<Pick<VisualLibraryEntry, 'collection' | 'isFavorite'>>
): Promise<VisualLibraryEntry[]> {
  try {
    const db = await openLibraryDb();
    await new Promise<void>((resolve) => {
      const tx = db.transaction(STORE_META, 'readwrite');
      const store = tx.objectStore(STORE_META);
      const req = store.get(entryId);
      req.onsuccess = () => {
        const cur = req.result as VisualLibraryEntry | undefined;
        if (cur) {
          store.put({ ...cur, ...patch });
        }
      };
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    // ignore
  }
  return loadAllVisualLibraryEntries();
}

export async function loadOfflineBytesFromLibrary(
  entryId: string
): Promise<StoredOfflineBytesRecord | null> {
  try {
    const db = await openLibraryDb();
    return await new Promise<StoredOfflineBytesRecord | null>((resolve) => {
      const tx = db.transaction(STORE_BYTES, 'readonly');
      const req = tx.objectStore(STORE_BYTES).get(entryId);
      req.onsuccess = () => resolve((req.result as StoredOfflineBytesRecord) || null);
      req.onerror = () => resolve(null);
    });
  } catch {
    return null;
  }
}

export async function removeVisualLibraryEntry(entryId: string): Promise<VisualLibraryEntry[]> {
  try {
    const db = await openLibraryDb();
    await new Promise<void>((resolve) => {
      const tx = db.transaction([STORE_META, STORE_TEXT, STORE_BYTES], 'readwrite');
      tx.objectStore(STORE_META).delete(entryId);
      tx.objectStore(STORE_TEXT).delete(entryId);
      tx.objectStore(STORE_BYTES).delete(entryId);
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    // ignore
  }
  return loadAllVisualLibraryEntries();
}

export async function clearAllVisualLibrary(): Promise<void> {
  try {
    const db = await openLibraryDb();
    await new Promise<void>((resolve) => {
      const tx = db.transaction([STORE_META, STORE_TEXT, STORE_BYTES], 'readwrite');
      tx.objectStore(STORE_META).clear();
      tx.objectStore(STORE_TEXT).clear();
      tx.objectStore(STORE_BYTES).clear();
      tx.oncomplete = () => resolve();
      tx.onerror = () => resolve();
    });
  } catch {
    // ignore
  }
}

/**
 * Instant Global Full-Text Search across EVERY indexed PDF, EPUB, CBZ, FB2 & Markdown document in the library!
 */
export async function searchAcrossEntireLibrary(
  query: string,
  entries: VisualLibraryEntry[],
  maxHits = 32
): Promise<LibraryGlobalSearchHit[]> {
  const q = query.trim().toLowerCase();
  if (q.length < 2) return [];

  const entryMap = new Map<string, VisualLibraryEntry>();
  for (const e of entries) entryMap.set(e.id, e);

  const hits: LibraryGlobalSearchHit[] = [];

  // 1. Check title matches first
  for (const e of entries) {
    if (
      e.title.toLowerCase().includes(q) ||
      e.name.toLowerCase().includes(q)
    ) {
      hits.push({
        entryId: e.id,
        title: e.title || e.name,
        ext: e.ext,
        pageIndex: e.lastPageIndex || 0,
        snippet: `Titre du document correspondant (« ${e.name} »)`,
        coverDataUrl: e.coverDataUrl,
      });
      if (hits.length >= maxHits) return hits;
    }
  }

  // 2. Scan full-text page index in IndexedDB
  try {
    const db = await openLibraryDb();
    const allTextRecords = await new Promise<StoredTextIndexRecord[]>((resolve) => {
      const tx = db.transaction(STORE_TEXT, 'readonly');
      const req = tx.objectStore(STORE_TEXT).getAll();
      req.onsuccess = () =>
        resolve(Array.isArray(req.result) ? (req.result as StoredTextIndexRecord[]) : []);
      req.onerror = () => resolve([]);
    });

    for (const rec of allTextRecords) {
      const meta = entryMap.get(rec.id);
      if (!meta || !Array.isArray(rec.pageTexts)) continue;
      for (let pIdx = 0; pIdx < rec.pageTexts.length; pIdx++) {
        const pageStr = rec.pageTexts[pIdx];
        if (!pageStr) continue;
        const pos = pageStr.toLowerCase().indexOf(q);
        if (pos !== -1) {
          const start = Math.max(0, pos - 48);
          const end = Math.min(pageStr.length, pos + q.length + 72);
          const snippet =
            (start > 0 ? '…' : '') +
            pageStr.slice(start, end).trim() +
            (end < pageStr.length ? '…' : '');
          hits.push({
            entryId: meta.id,
            title: meta.title || meta.name,
            ext: meta.ext,
            pageIndex: pIdx,
            snippet,
            coverDataUrl: meta.coverDataUrl,
          });
          if (hits.length >= maxHits) return hits;
        }
      }
    }
  } catch {
    // ignore
  }

  return hits;
}
