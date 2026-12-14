import type {
  DocumentMetadata,
  LoadedSourceDoc,
  MarkdownSourceState,
  PageAnnotation,
  PageDescriptor,
  PdfBookmarkItem,
  PresentationDeckState,
  WatermarkConfig,
} from '../types/pdf';

const DB_NAME = 'kaona_pdf_session_db_v1';
const STORE_NAME = 'workspace_sessions';
const SESSION_KEY = 'active_session';

export interface PersistedWorkspaceTab {
  id: string;
  title: string;
  sourceDocs: LoadedSourceDoc[];
  pages: PageDescriptor[];
  annotations: PageAnnotation[];
  activePageIndex: number;
  metadata: DocumentMetadata;
  watermark: WatermarkConfig;
  markdownSource?: MarkdownSourceState | null;
  presentationDeck?: PresentationDeckState | null;
  customBookmarks?: PdfBookmarkItem[];
  originFilePath?: string;
  isDirty?: boolean;
}

export interface PersistedWorkspaceSession {
  activeTabId: string;
  tabs: PersistedWorkspaceTab[];
  savedAt: number;
}

function openSessionDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const req = indexedDB.open(DB_NAME, 1);
    req.onupgradeneeded = () => {
      const db = req.result;
      if (!db.objectStoreNames.contains(STORE_NAME)) {
        db.createObjectStore(STORE_NAME);
      }
    };
    req.onsuccess = () => resolve(req.result);
    req.onerror = () => reject(req.error);
  });
}

export async function saveWorkspaceSessionToIndexedDb(
  session: PersistedWorkspaceSession
): Promise<void> {
  try {
    const db = await openSessionDb();
    await new Promise<void>((resolve, reject) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      const store = tx.objectStore(STORE_NAME);
      if (!session.tabs || session.tabs.length === 0) {
        store.delete(SESSION_KEY);
      } else {
        store.put(session, SESSION_KEY);
      }
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        reject(tx.error);
      };
    });
  } catch {
    // IndexedDB unavailable in private sandbox; ignore gracefully
  }
}

export async function loadWorkspaceSessionFromIndexedDb(): Promise<PersistedWorkspaceSession | null> {
  try {
    const db = await openSessionDb();
    return await new Promise<PersistedWorkspaceSession | null>((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readonly');
      const store = tx.objectStore(STORE_NAME);
      const req = store.get(SESSION_KEY);
      req.onsuccess = () => {
        const res = req.result as PersistedWorkspaceSession | undefined;
        db.close();
        if (res && Array.isArray(res.tabs) && res.tabs.length > 0) {
          resolve(res);
        } else {
          resolve(null);
        }
      };
      req.onerror = () => {
        db.close();
        resolve(null);
      };
    });
  } catch {
    return null;
  }
}

export async function clearWorkspaceSessionInIndexedDb(): Promise<void> {
  try {
    const db = await openSessionDb();
    await new Promise<void>((resolve) => {
      const tx = db.transaction(STORE_NAME, 'readwrite');
      tx.objectStore(STORE_NAME).delete(SESSION_KEY);
      tx.oncomplete = () => {
        db.close();
        resolve();
      };
      tx.onerror = () => {
        db.close();
        resolve();
      };
    });
  } catch {
    // ignore
  }
}
