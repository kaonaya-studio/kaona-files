import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ArrowRight,
  ArrowUp,
  Archive,
  BookOpen,
  ChevronRight,
  Copy,
  Download,
  Eye,
  File as FileIcon,
  FileText,
  Film,
  Folder,
  FolderOpen,
  FolderPlus,
  Fingerprint,
  Globe,
  Settings2,
  HardDrive,
  Home,
  Image as ImageIcon,
  LayoutGrid,
  MapPinOff,
  List as ListIcon,
  Loader2,
  Monitor,
  Music,
  PenLine,
  PieChart,
  RefreshCw,
  Repeat,
  Search,
  Sparkles,
  Tags,
  Undo2,
  X,
} from 'lucide-react';
import { ArchiveModal } from './ArchiveModal';
import { ConvertModal, convertString, convertTargets } from './ConvertModal';
import { HashCheckModal, hashString } from './HashCheckModal';
import { BookMetaModal } from './BookMetaModal';
import { bookString } from '../i18n/bookStrings';
import { DiskMapModal } from './DiskMapModal';
import { CleanupModal } from './CleanupModal';
import { cleanupString } from '../i18n/cleanupStrings';
import { diskString } from '../i18n/diskStrings';
import { DuplicatesModal } from './DuplicatesModal';
import { zipString } from '../i18n/zipStrings';
import { PhotoMetaModal } from './PhotoMetaModal';
import { dupString } from '../i18n/dupStrings';
import { RenameModal } from './RenameModal';
import { photoMetaString } from '../i18n/photoMetaStrings';
import { TagEditorModal } from './TagEditorModal';
import { renameString } from '../i18n/renameStrings';
import { searchString, type SearchStringKey } from '../i18n/searchStrings';
import { tagString } from '../i18n/tagStrings';
import { TAGGABLE_EXT } from '../utils/audioTagModel';
import { useI18n } from '../i18n/I18nContext';
import { libraryString, type LibraryStringKey } from '../i18n/libraryStrings';
import type { LibraryEntry, LibraryIndexStatus, LibraryRoot } from '../types/pdf';
import {
  LIBRARY_OPENABLE_EXT,
  LIBRARY_THUMB_EXT,
  buildBreadcrumb,
  filterEntries,
  findRootFor,
  formatBytes,
  nextSelection,
  parentPath,
  sortEntries,
  type LibrarySortKey,
} from '../utils/libraryModel';

interface LibraryExplorerProps {
  /** Opens a supported file in Kaona Files (absolute path). */
  onOpenPath: (filePath: string) => Promise<boolean> | boolean;
  /** Opens a document read from inside an archive. */
  onOpenPayload?: (payload: unknown) => void;
  showToast?: (message: string) => void;
  /** Opens one clean-up function straight away (sidebar entries); `nonce` makes each request distinct. */
  launch?: { action: 'disk' | 'duplicates' | 'free'; nonce: number } | null;
}

type Roots = {
  home: LibraryRoot;
  standard: LibraryRoot[];
  drives: LibraryRoot[];
  added: LibraryRoot[];
  cleanup?: boolean;
};

const STORAGE_KEY = 'kaona:library:explorer';
const PHOTO_META_EXT = new Set(['jpg', 'jpeg', 'jpe', 'png', 'webp', 'heic', 'heif']);

function loadPrefs(): { lastDir?: string; view?: 'list' | 'grid'; preview?: boolean } {
  try {
    return JSON.parse(localStorage.getItem(STORAGE_KEY) || '{}');
  } catch {
    return {};
  }
}

function savePrefs(prefs: Record<string, unknown>) {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify({ ...loadPrefs(), ...prefs }));
  } catch {
    // Private mode or blocked storage: preferences are a convenience only.
  }
}

const STANDARD_ICON: Record<string, React.ComponentType<{ className?: string }>> = {
  desktop: Monitor,
  documents: FileText,
  downloads: Download,
  pictures: ImageIcon,
  music: Music,
  videos: Film,
};

/** Folder part of a path (shown under search results). */
function folderOf(p: string): string {
  return p.replace(/[\\/][^\\/]*$/, '');
}

function iconFor(entry: LibraryEntry) {
  if (entry.isDirectory) return Folder;
  if (/^(png|jpe?g|webp|bmp|gif|heic|tiff?|avif|svg)$/.test(entry.ext)) return ImageIcon;
  if (/^(mp3|flac|wav|m4a|aac|ogg|opus|aiff?)$/.test(entry.ext)) return Music;
  if (/^(mp4|mov|mkv|avi|webm)$/.test(entry.ext)) return Film;
  if (/^(pdf|epub|md|markdown|txt|docx?|odt|rtf|pptx|key|xlsx|csv)$/.test(entry.ext)) return FileText;
  return FileIcon;
}

export const LibraryExplorer: React.FC<LibraryExplorerProps> = ({ onOpenPath, onOpenPayload, showToast, launch }) => {
  const { language, localeBcp47 } = useI18n();
  const L = useCallback(
    (key: LibraryStringKey, vars?: Record<string, string | number>) => libraryString(language, key, vars),
    [language]
  );
  const api = window.kaonaDesktop?.library;

  const [roots, setRoots] = useState<Roots | null>(null);
  const [dirPath, setDirPath] = useState<string | null>(null);
  const [entries, setEntries] = useState<LibraryEntry[]>([]);
  const [truncated, setTruncated] = useState(false);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [history, setHistory] = useState<{ stack: string[]; index: number }>({ stack: [], index: -1 });
  const [filter, setFilter] = useState('');
  const [searchResults, setSearchResults] = useState<{ entries: LibraryEntry[]; truncated: boolean } | null>(null);
  const [searching, setSearching] = useState(false);
  // "Search everywhere": the name index of the Library (electron/name-index.cjs).
  const [everywhere, setEverywhere] = useState(false);
  const [indexStatus, setIndexStatus] = useState<LibraryIndexStatus | null>(null);
  const [indexTotal, setIndexTotal] = useState(0);
  const [showScope, setShowScope] = useState(false);
  const [scope, setScope] = useState<{ always: string[]; drives: Array<{ path: string; name: string; enabled: boolean }>; skipped: string[] } | null>(null);
  const indexSeq = useRef(0);
  const [sortKey, setSortKey] = useState<LibrarySortKey>('name');
  const [sortDesc, setSortDesc] = useState(false);
  const [view, setView] = useState<'list' | 'grid'>(() => loadPrefs().view || 'list');
  const [showPreview, setShowPreview] = useState<boolean>(() => loadPrefs().preview !== false);
  const [selection, setSelection] = useState<Set<string>>(new Set());
  const [anchor, setAnchor] = useState<string | null>(null);
  const [thumbs, setThumbs] = useState<Record<string, string | null>>({});
  const listRef = useRef<HTMLDivElement>(null);
  const loadSeq = useRef(0);

  const allRoots = useMemo<LibraryRoot[]>(() => {
    if (!roots) return [];
    const base = [roots.home, ...roots.drives, ...roots.added];
    // A known folder outside every other root (Music redirected to a network drive) is a root of its own.
    const detached = roots.standard
      .filter((s) => !findRootFor(s.path, base))
      .map((s) => ({ ...s, kind: 'folder' as const, name: libraryString(language, (s.key || 'documents') as LibraryStringKey) }));
    return [...base, ...detached];
  }, [roots, language]);
  const currentRoot = useMemo(
    () => (dirPath ? findRootFor(dirPath, allRoots) : null),
    [dirPath, allRoots]
  );

  const rootLabel = useCallback(
    (root: LibraryRoot | null) => {
      if (!root) return '';
      if (root.kind === 'home') return L('home');
      return root.name || root.path;
    },
    [L]
  );

  const loadDir = useCallback(
    async (target: string, pushHistory = true) => {
      if (!api) return;
      const seq = ++loadSeq.current;
      setLoading(true);
      setError(null);
      const res = await api.list(target);
      if (seq !== loadSeq.current) return;
      setLoading(false);
      if (!res.ok || !res.dirPath) {
        setError(res.error === 'no-access' ? L('noAccess') : res.error === 'not-allowed' ? L('notAllowed') : L('noAccess'));
        return;
      }
      setDirPath(res.dirPath);
      setEntries(res.entries || []);
      setTruncated(Boolean(res.truncated));
      setSelection(new Set());
      setAnchor(null);
      setFilter('');
      setSearchResults(null);
      setEverywhere(false);
      savePrefs({ lastDir: res.dirPath });
      if (pushHistory) {
        setHistory((h) => {
          const stack = [...h.stack.slice(0, h.index + 1), res.dirPath!];
          return { stack, index: stack.length - 1 };
        });
      }
      listRef.current?.focus();
    },
    [api, L]
  );

  const refreshRoots = useCallback(async () => {
    if (!api) return null;
    const r = await api.roots();
    setRoots(r);
    return r;
  }, [api]);

  useEffect(() => {
    (async () => {
      const r = await refreshRoots();
      if (!r) return;
      const last = loadPrefs().lastDir;
      const start = last || r.standard.find((s) => s.key === 'documents')?.path || r.home.path;
      await loadDir(start);
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // A saved folder that no longer opens: go home once.
  useEffect(() => {
    if (error && dirPath === null && roots) loadDir(roots.home.path);
  }, [error, dirPath, roots, loadDir]);

  // Search in subfolders (debounced) when asked.
  const runSearch = useCallback(async () => {
    if (!api || !dirPath || !filter.trim()) return;
    setSearching(true);
    const res = await api.search(dirPath, filter);
    if (res.error === 'superseded') return;
    setSearching(false);
    setSearchResults(res.ok ? { entries: res.entries || [], truncated: Boolean(res.truncated) } : { entries: [], truncated: false });
  }, [api, dirPath, filter]);

  useEffect(() => {
    if (everywhere) return;
    setSearchResults(null);
    setSearching(false);
  }, [filter, everywhere]);

  const S = useCallback(
    (key: SearchStringKey, vars?: Record<string, string | number>) => searchString(language, key, vars),
    [language]
  );

  const runIndexSearch = useCallback(async () => {
    if (!api) return;
    const seq = ++indexSeq.current;
    if (!filter.trim()) {
      setSearchResults({ entries: [], truncated: false });
      setIndexTotal(0);
      return;
    }
    setSearching(true);
    const res = await api.indexSearch(filter, 500);
    if (seq !== indexSeq.current) return;
    setSearching(false);
    setSearchResults({ entries: res.entries || [], truncated: Boolean(res.truncated) });
    setIndexTotal(res.total || 0);
  }, [api, filter]);

  // Live results while typing (the index answers in tens of milliseconds).
  useEffect(() => {
    if (!everywhere) return;
    const t = setTimeout(runIndexSearch, 150);
    return () => clearTimeout(t);
  }, [everywhere, runIndexSearch]);

  // Index status while in "everywhere" mode; a finished build refreshes the results.
  const runIndexSearchRef = useRef(runIndexSearch);
  runIndexSearchRef.current = runIndexSearch;
  useEffect(() => {
    if (!everywhere || !api?.indexStatus) return;
    let wasBuilding = false;
    api.indexStatus().then((st) => {
      setIndexStatus(st);
      wasBuilding = st.building;
    });
    const off = api.onIndexProgress((st) => {
      setIndexStatus(st);
      if (wasBuilding && !st.building) runIndexSearchRef.current();
      wasBuilding = st.building;
    });
    return off;
  }, [everywhere, api]);

  const toggleEverywhere = () => {
    setSelection(new Set());
    setShowScope(false);
    if (everywhere) {
      setEverywhere(false);
      setSearchResults(null);
    } else {
      setEverywhere(true);
    }
  };

  const openScope = async () => {
    if (!api) return;
    setShowScope((v) => !v);
    setScope(await api.indexScope());
  };

  const toggleDrive = async (drivePath: string, on: boolean) => {
    if (!api || !scope) return;
    const drives = scope.drives.map((d) => (d.path === drivePath ? { ...d, enabled: on } : d));
    setScope({ ...scope, drives });
    await api.setIndexScope(drives.filter((d) => d.enabled).map((d) => d.path));
    setIndexStatus(await api.indexStatus());
  };

  const relTime = useMemo(() => {
    const rtf = new Intl.RelativeTimeFormat(localeBcp47, { numeric: 'auto' });
    return (ms: number) => {
      const min = Math.round((ms - Date.now()) / 60000);
      if (Math.abs(min) < 60) return rtf.format(min, 'minute');
      const h = Math.round(min / 60);
      if (Math.abs(h) < 48) return rtf.format(h, 'hour');
      return rtf.format(Math.round(h / 24), 'day');
    };
  }, [localeBcp47]);

  const visible = useMemo(() => {
    const base = searchResults ? searchResults.entries : filterEntries(entries, filter);
    return sortEntries(base, sortKey, sortDesc);
  }, [entries, filter, searchResults, sortKey, sortDesc]);
  const orderedPaths = useMemo(() => visible.map((e) => e.path), [visible]);
  const selectedEntries = useMemo(() => visible.filter((e) => selection.has(e.path)), [visible, selection]);
  const focused = selectedEntries.length === 1 ? selectedEntries[0] : null;
  // Audio files for the tag editor: the selected ones, or every one in view when none is selected.
  const tagPaths = useMemo(() => {
    const pool = selectedEntries.length > 0 ? selectedEntries : visible;
    return pool.filter((e) => !e.isDirectory && TAGGABLE_EXT.has(e.ext)).map((e) => e.path);
  }, [selectedEntries, visible]);
  const [tagEditorPaths, setTagEditorPaths] = useState<string[] | null>(null);
  const hasTags = Boolean(window.kaonaDesktop?.tags);
  // Batch rename: the selected items (folders too), or every file in view when none is selected.
  const renameEntries = useMemo(
    () => (selectedEntries.length > 0 ? selectedEntries : visible.filter((e) => !e.isDirectory)),
    [selectedEntries, visible]
  );
  const [renameOpen, setRenameOpen] = useState<LibraryEntry[] | null>(null);
  // Photo privacy: the selected photos, or every photo in view when none is selected.
  const photoPaths = useMemo(() => {
    const pool = selectedEntries.length > 0 ? selectedEntries : visible;
    return pool.filter((e) => !e.isDirectory && PHOTO_META_EXT.has(e.ext)).map((e) => e.path);
  }, [selectedEntries, visible]);
  const [photoMetaPaths, setPhotoMetaPaths] = useState<string[] | null>(null);
  const [dupDir, setDupDir] = useState<string | null>(null);
  const [usageDir, setUsageDir] = useState<string | null>(null);
  // Books: the selected EPUBs, or every EPUB in view when none is selected.
  const bookPaths = useMemo(() => {
    const pool = selectedEntries.length > 0 ? selectedEntries : visible;
    return pool.filter((e) => !e.isDirectory && e.ext === 'epub').map((e) => e.path);
  }, [selectedEntries, visible]);
  const [bookEditorPaths, setBookEditorPaths] = useState<string[] | null>(null);
  const [hashPath, setHashPath] = useState<string | null>(null);
  // Converter: the selected files that ffmpeg can turn into something else.
  const convertPaths = useMemo(
    () => selectedEntries.filter((e) => !e.isDirectory && convertTargets(e.ext).length > 0).map((e) => e.path),
    [selectedEntries]
  );
  const [convertOpen, setConvertOpen] = useState<string[] | null>(null);
  const canConvert = typeof api?.convert === 'function' && convertPaths.length > 0;
  const canHash = typeof api?.hashFile === 'function' && selectedEntries.length === 1 && !selectedEntries[0].isDirectory;
  const hasBooks = Boolean(window.kaonaDesktop?.books);
  const [cleanupOpen, setCleanupOpen] = useState(false);
  // Free up space: Windows places only (temp, browser caches…), see electron/cleanup.cjs.
  // Hidden in the Store package (roots.cleanup is false there).
  const canCleanup = typeof api?.cleanupScan === 'function' && roots?.cleanup === true && /Windows/i.test(navigator.userAgent);
  const [archive, setArchive] = useState<{ mode: 'view'; path: string } | { mode: 'create'; paths: string[] } | null>(null);
  const canZip = typeof api?.zipCreate === 'function' && selectedEntries.length > 0;
  const canFindDuplicates = typeof api?.duplicates === 'function' && Boolean(dirPath) && !searchResults;
  // A request from the sidebar waits for the folder (or the roots) to be known, then opens its function once.
  const handledLaunch = useRef(0);
  useEffect(() => {
    if (!launch || launch.nonce === handledLaunch.current) return;
    if (launch.action === 'free') {
      if (!roots) return;
      handledLaunch.current = launch.nonce;
      if (canCleanup) setCleanupOpen(true);
      return;
    }
    const target = dirPath || roots?.home.path || null;
    if (!target) return;
    handledLaunch.current = launch.nonce;
    if (launch.action === 'disk' && typeof api?.usageScan === 'function') setUsageDir(target);
    if (launch.action === 'duplicates' && typeof api?.duplicates === 'function') setDupDir(target);
  }, [launch, dirPath, roots, canCleanup, api]);
  const hasPhotoMeta = Boolean(window.kaonaDesktop?.photos);
  const [lastRenameCount, setLastRenameCount] = useState(0);
  const hasRename = Boolean(api?.rename);
  useEffect(() => {
    api?.renameLast?.().then((r) => setLastRenameCount(r.count));
  }, [api]);
  const existingByDir = useMemo(
    () => (dirPath && !searchResults ? new Map([[dirPath, entries.map((e) => e.name)]]) : undefined),
    [dirPath, entries, searchResults]
  );

  // Thumbnails: grid view for visible files, and the previewed file.
  useEffect(() => {
    if (!api) return;
    const wanted = (view === 'grid' ? visible.slice(0, 120) : [])
      .concat(focused ? [focused] : [])
      .filter((e) => !e.isDirectory && LIBRARY_THUMB_EXT.has(e.ext) && !(e.path in thumbs));
    if (wanted.length === 0) return;
    let cancelled = false;
    (async () => {
      for (const e of wanted) {
        if (cancelled) return;
        const url = await api.thumbnail(e.path, 256);
        if (cancelled) return;
        setThumbs((t) => ({ ...t, [e.path]: url }));
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [api, view, visible, focused, thumbs]);

  const reloadAfterChange = useCallback(() => {
    setSelection(new Set());
    if (everywhere) {
      // Renamed or new files: refresh the index in the background, show what is still there.
      api?.indexRebuild();
      runIndexSearch();
    } else if (searchResults) runSearch();
    else if (dirPath) loadDir(dirPath, false);
  }, [everywhere, api, runIndexSearch, searchResults, runSearch, dirPath, loadDir]);

  const undoRename = async () => {
    if (!api) return;
    const res = await api.renameUndo();
    if (res.canceled) return;
    if (res.ok) {
      showToast?.(renameString(language, 'undone'));
      setLastRenameCount(0);
    } else if (res.conflicts?.length) {
      showToast?.(`${renameString(language, 'failed')} (${res.conflicts.length})`);
    } else {
      showToast?.(renameString(language, 'failed'));
    }
    reloadAfterChange();
  };

  const openEntry = useCallback(
    async (entry: LibraryEntry) => {
      if (entry.isDirectory) {
        await loadDir(entry.path);
        return;
      }
      if (entry.ext === 'zip' && api?.zipList) {
        setArchive({ mode: 'view', path: entry.path });
        return;
      }
      if (['7z', 'rar', 'tar', 'gz', 'tgz', 'bz2', 'xz'].includes(entry.ext)) {
        showToast?.(zipString(language, 'otherArchive', { ext: entry.ext }));
        return;
      }
      if (LIBRARY_OPENABLE_EXT.has(entry.ext)) {
        const ok = await onOpenPath(entry.path);
        if (!ok) showToast?.(L('openFailed'));
        return;
      }
      await api?.reveal(entry.path);
      showToast?.(L('notSupported'));
    },
    [api, loadDir, onOpenPath, showToast, L, language]
  );

  const goBack = () => {
    if (history.index <= 0) return;
    const index = history.index - 1;
    setHistory((h) => ({ ...h, index }));
    loadDir(history.stack[index], false);
  };
  const goForward = () => {
    if (history.index >= history.stack.length - 1) return;
    const index = history.index + 1;
    setHistory((h) => ({ ...h, index }));
    loadDir(history.stack[index], false);
  };
  const up = dirPath ? parentPath(dirPath, currentRoot) : null;

  const onRowClick = (e: React.MouseEvent, entry: LibraryEntry) => {
    const res = nextSelection(orderedPaths, selection, anchor, entry.path, {
      toggle: e.ctrlKey || e.metaKey,
      range: e.shiftKey,
    });
    setSelection(res.selection);
    setAnchor(res.anchor);
  };

  const onKeyDown = (e: React.KeyboardEvent) => {
    if ((e.target as HTMLElement).tagName === 'INPUT') return;
    const idx = anchor ? orderedPaths.indexOf(anchor) : -1;
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      if (orderedPaths.length === 0) return;
      const step = e.key === 'ArrowDown' ? 1 : -1;
      const next = Math.max(0, Math.min(orderedPaths.length - 1, idx < 0 ? 0 : idx + step));
      const target = orderedPaths[next];
      if (e.shiftKey) {
        const res = nextSelection(orderedPaths, selection, anchor, target, { toggle: false, range: true });
        setSelection(res.selection);
      } else {
        setSelection(new Set([target]));
        setAnchor(target);
      }
      listRef.current?.querySelector(`[data-idx="${next}"]`)?.scrollIntoView({ block: 'nearest' });
    } else if (e.key === 'Enter' && focused) {
      e.preventDefault();
      openEntry(focused);
    } else if (e.key === 'Backspace' && up) {
      e.preventDefault();
      loadDir(up);
    } else if (e.key === ' ') {
      e.preventDefault();
      setShowPreview((v) => {
        savePrefs({ preview: !v });
        return !v;
      });
    } else if (e.key === 'a' && (e.ctrlKey || e.metaKey)) {
      e.preventDefault();
      setSelection(new Set(orderedPaths));
    } else if (e.key === 'F5') {
      e.preventDefault();
      if (dirPath) loadDir(dirPath, false);
    } else if (e.key === 'Escape') {
      setSelection(new Set());
    }
  };

  const addFolder = async () => {
    if (!api) return;
    const res = await api.addFolder();
    if (res.canceled || !res.folder) return;
    await refreshRoots();
    loadDir(res.folder.path);
  };

  const removeFolder = async (root: LibraryRoot) => {
    if (!api) return;
    await api.removeFolder(root.path);
    const r = await refreshRoots();
    if (r && dirPath && findRootFor(dirPath, [r.home, ...r.drives, ...r.added]) === null) {
      loadDir(r.home.path);
    }
  };

  const dateFmt = useMemo(
    () => new Intl.DateTimeFormat(localeBcp47, { dateStyle: 'short', timeStyle: 'short' }),
    [localeBcp47]
  );

  if (!api) return null;

  const crumbs = dirPath ? buildBreadcrumb(dirPath, currentRoot, rootLabel(currentRoot)) : [];
  const navItem = (active: boolean) =>
    `w-full flex items-center gap-2 px-2.5 py-1.5 rounded-lg text-xs text-start transition ${
      active ? 'bg-white/10 text-white' : 'text-white/70 hover:bg-white/[0.06] hover:text-white'
    }`;
  const isActive = (p: string) => Boolean(dirPath && dirPath.toLowerCase() === p.toLowerCase());

  const sortHeader = (key: LibrarySortKey, label: string, className: string) => (
    <button
      type="button"
      onClick={() => {
        if (sortKey === key) setSortDesc((d) => !d);
        else {
          setSortKey(key);
          setSortDesc(false);
        }
      }}
      className={`${className} text-start hover:text-white truncate`}
    >
      {label}
      {sortKey === key ? (sortDesc ? ' ↓' : ' ↑') : ''}
    </button>
  );

  return (
    <div className="flex-1 min-h-0 flex overflow-hidden" data-testid="library-explorer">
      {/* Places */}
      <nav className="w-[196px] shrink-0 border-r border-white/8 overflow-y-auto px-2 py-3 space-y-3">
        {roots && (
          <>
            <div className="space-y-0.5">
              <div className="px-2.5 pb-1 text-[10px] uppercase tracking-wider text-white/40">{L('places')}</div>
              <button type="button" className={navItem(isActive(roots.home.path))} onClick={() => loadDir(roots.home.path)}>
                <Home className="h-3.5 w-3.5 text-[var(--k-accent)] shrink-0" />
                <span className="truncate">{L('home')}</span>
              </button>
              {roots.standard.map((s) => {
                const Icon = STANDARD_ICON[s.key || ''] || Folder;
                return (
                  <button key={s.id} type="button" className={navItem(isActive(s.path))} onClick={() => loadDir(s.path)}>
                    <Icon className="h-3.5 w-3.5 text-[var(--k-accent)] shrink-0" />
                    <span className="truncate">{L((s.key || 'documents') as LibraryStringKey)}</span>
                  </button>
                );
              })}
            </div>
            <div className="space-y-0.5">
              <div className="px-2.5 pb-1 text-[10px] uppercase tracking-wider text-white/40">{L('drives')}</div>
              {roots.drives.map((d) => (
                <button key={d.id} type="button" className={navItem(isActive(d.path))} onClick={() => loadDir(d.path)} title={d.path}>
                  <HardDrive className="h-3.5 w-3.5 text-white/60 shrink-0" />
                  <span className="truncate">{d.name}</span>
                </button>
              ))}
            </div>
            <div className="space-y-0.5">
              <div className="px-2.5 pb-1 text-[10px] uppercase tracking-wider text-white/40">{L('folders')}</div>
              {roots.added.map((f) => (
                <div key={f.id} className="group flex items-center">
                  <button type="button" className={navItem(isActive(f.path))} onClick={() => loadDir(f.path)} title={f.path}>
                    <FolderOpen className="h-3.5 w-3.5 text-[var(--k-accent)] shrink-0" />
                    <span className="truncate">{f.name}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => removeFolder(f)}
                    className="opacity-0 group-hover:opacity-100 p-1 text-white/50 hover:text-white"
                    title={L('removeFolder')}
                    aria-label={L('removeFolder')}
                  >
                    <X className="h-3 w-3" />
                  </button>
                </div>
              ))}
              <button type="button" className={navItem(false)} onClick={addFolder}>
                <FolderPlus className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate">{L('addFolder')}</span>
              </button>
            </div>
          </>
        )}
      </nav>

      {/* Main column */}
      <div className="flex-1 min-w-0 flex flex-col">
        {/* Toolbar */}
        <div className="flex items-center gap-1.5 px-3 py-2 border-b border-white/8">
          <button type="button" className="k-btn k-btn k-btn--icon--ghost p-1.5" onClick={goBack} disabled={history.index <= 0} title={L('back')} aria-label={L('back')}>
            <ArrowLeft className="rtl-flip h-3.5 w-3.5" />
          </button>
          <button type="button" className="k-btn k-btn k-btn--icon--ghost p-1.5" onClick={goForward} disabled={history.index >= history.stack.length - 1} title={L('forward')} aria-label={L('forward')}>
            <ArrowRight className="rtl-flip h-3.5 w-3.5" />
          </button>
          <button type="button" className="k-btn k-btn k-btn--icon--ghost p-1.5" onClick={() => up && loadDir(up)} disabled={!up} title={L('up')} aria-label={L('up')}>
            <ArrowUp className="h-3.5 w-3.5" />
          </button>
          <button type="button" className="k-btn k-btn--ghost p-1.5" onClick={() => dirPath && loadDir(dirPath, false)} title={L('refresh')} aria-label={L('refresh')}>
            {loading ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <RefreshCw className="h-3.5 w-3.5" />}
          </button>

          <div className="flex-1 min-w-0 flex items-center gap-0.5 overflow-x-auto text-xs text-white/75 px-1" aria-label="breadcrumb">
            {crumbs.map((c, i) => (
              <React.Fragment key={c.path}>
                {i > 0 && <ChevronRight className="rtl-flip h-3 w-3 shrink-0 text-white/30" />}
                <button
                  type="button"
                  onClick={() => loadDir(c.path)}
                  className={`shrink-0 max-w-[180px] truncate px-1.5 py-0.5 rounded hover:bg-white/10 ${i === crumbs.length - 1 ? 'text-white font-semibold' : ''}`}
                  title={c.path}
                >
                  {c.label}
                </button>
              </React.Fragment>
            ))}
          </div>

          <div className="relative w-[220px] shrink-0">
            <Search className="h-3.5 w-3.5 absolute left-2.5 top-1/2 -translate-y-1/2 text-white/40" />
            <input
              value={filter}
              onChange={(e) => setFilter(e.target.value)}
              onKeyDown={(e) => {
                if (e.key === 'Enter' && !everywhere) runSearch();
                if (e.key === 'Escape') setFilter('');
              }}
              placeholder={everywhere ? S('placeholder') : L('filter')}
              data-testid="library-filter"
              className="w-full h-8 rounded-lg bg-black/30 border border-white/10 pl-8 pr-7 text-xs text-white placeholder:text-white/35 focus:outline-none focus:border-[var(--k-accent)]/60"
            />
            {filter && (
              <button type="button" onClick={() => setFilter('')} className="absolute right-2 top-1/2 -translate-y-1/2 text-white/40 hover:text-white" aria-label="clear">
                <X className="h-3 w-3" />
              </button>
            )}
          </div>
          {typeof api.indexSearch === "function" && (
            <button
              type="button"
              className={`k-btn ${everywhere ? 'k-btn--primary' : 'k-btn--ghost'} py-1.5 px-2.5 text-xs shrink-0`}
              onClick={toggleEverywhere}
              title={everywhere ? S('backToFolder') : S('everywhere')}
              aria-pressed={everywhere}
              data-testid="search-everywhere"
            >
              <Globe className="h-3.5 w-3.5" />
              <span className="hidden xl:inline">{everywhere ? S('backToFolder') : S('everywhere')}</span>
            </button>
          )}
          {!everywhere && filter.trim() && !searchResults && (
            <button type="button" className="k-btn k-btn--soft py-1.5 px-2.5 text-xs shrink-0" onClick={runSearch} disabled={searching}>
              {searching ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Search className="h-3.5 w-3.5" />}
              <span>{searching ? L('searching') : L('searchSub')}</span>
            </button>
          )}

          <div className="flex items-center gap-1.5 shrink-0 ml-1">
            <div className="k-seg k-seg--sm k-seg--icons" role="group">
              <span className="k-seg__th" />
              <button
                type="button"
                onClick={() => { setView('list'); savePrefs({ view: 'list' }); }}
                title={L('listView')}
                aria-label={L('listView')}
                aria-pressed={view === 'list'}
              >
                <ListIcon className="h-3.5 w-3.5" />
              </button>
              <button
                type="button"
                onClick={() => { setView('grid'); savePrefs({ view: 'grid' }); }}
                title={L('gridView')}
                aria-label={L('gridView')}
                aria-pressed={view === 'grid'}
              >
                <LayoutGrid className="h-3.5 w-3.5" />
              </button>
            </div>
            <button
              type="button"
              className={`k-btn k-btn k-btn--icon--ghost p-1.5 ${showPreview ? 'is-active' : ''}`}
              onClick={() => setShowPreview((v) => { savePrefs({ preview: !v }); return !v; })}
              title={L('preview')}
              aria-label={L('preview')}
            >
              <Eye className="h-3.5 w-3.5" />
            </button>
          </div>
        </div>

        {everywhere && (
          <div className="relative flex flex-wrap items-center gap-x-3 gap-y-1 px-4 py-1.5 border-b border-white/8 text-[11px] text-white/50" data-testid="index-status">
            {indexStatus?.building ? (
              <span className="flex items-center gap-1.5 text-white/70">
                <Loader2 className="h-3 w-3 animate-spin" />
                {indexStatus.count === 0 ? S('firstBuild') : S('building', { count: indexStatus.progress.toLocaleString(localeBcp47) })}
              </span>
            ) : indexStatus ? (
              <span>
                {S('indexed', { count: indexStatus.count.toLocaleString(localeBcp47) })}
                {indexStatus.builtAt ? ` · ${S('updated', { ago: relTime(indexStatus.builtAt) })}` : ''}
              </span>
            ) : null}
            {filter.trim() && searchResults && (
              <span className="text-white/70">
                {S('results', { count: indexTotal.toLocaleString(localeBcp47) })}
                {indexTotal > searchResults.entries.length
                  ? ` (${S('best', { shown: searchResults.entries.length, total: indexTotal.toLocaleString(localeBcp47) })})`
                  : ''}
              </span>
            )}
            <button
              type="button"
              className="hover:text-white hover:underline underline-offset-2"
              onClick={async () => setIndexStatus(await api.indexRebuild())}
              disabled={indexStatus?.building}
            >
              {S('rebuild')}
            </button>
            <button type="button" className="flex items-center gap-1 hover:text-white" onClick={openScope} aria-expanded={showScope}>
              <Settings2 className="h-3 w-3" />
              {S('scope')}
            </button>
            <span className="text-white/35 hidden lg:inline">{S('tips')}</span>
            {showScope && scope && (
              <div className="absolute z-30 top-full left-4 mt-1 w-[360px] rounded-xl border border-white/10 bg-[var(--k-modal-bg)] shadow-xl p-3 space-y-2 text-xs text-white/75">
                <div className="text-white/55">{S('always')}</div>
                <ul className="text-[11px] text-white/45 space-y-0.5 max-h-[96px] overflow-y-auto">
                  {scope.always.map((p) => (
                    <li key={p} className="truncate" title={p}>
                      {p}
                    </li>
                  ))}
                </ul>
                <div className="text-white/55 pt-1">{S('drives')}</div>
                <div className="grid grid-cols-3 gap-1">
                  {scope.drives.map((d) => (
                    <label key={d.path} className="flex items-center gap-1.5">
                      <input type="checkbox" checked={d.enabled} onChange={(e) => toggleDrive(d.path, e.target.checked)} />
                      {d.name}
                    </label>
                  ))}
                </div>
                <div className="text-[10px] text-white/40">{S('skipped', { list: scope.skipped.join(', ') })}</div>
                <div className="text-[10px] text-white/40">{S('localOnly')}</div>
              </div>
            )}
          </div>
        )}

        {/* Action bar: what can be done with the selection (or the files in view) */}

        {((hasTags && tagPaths.length > 0) ||
          (hasRename && (renameEntries.length > 0 || lastRenameCount > 0)) ||
          (hasPhotoMeta && photoPaths.length > 0) ||
          canFindDuplicates ||
          canZip ||
          canHash ||
          canConvert ||
          (hasBooks && bookPaths.length > 0)) && (
          <div className="flex items-center gap-1.5 px-3 py-1.5 border-b border-white/8 overflow-x-auto" data-testid="library-actions">
            <span className="text-[11px] text-white/40 pr-1 shrink-0">
              {selectedEntries.length > 0 ? L('selected', { count: selectedEntries.length }) : L('items', { count: visible.length })}
            </span>
            {hasTags && tagPaths.length > 0 && (
              <button
                type="button"
                className="k-btn k-btn--soft py-1.5 px-2.5 text-xs shrink-0"
                onClick={() => setTagEditorPaths(tagPaths)}
                title={`${tagString(language, 'button')} (${tagPaths.length})`}
              >
                <Tags className="h-3.5 w-3.5 text-[var(--k-accent)]" />
                <span>{tagString(language, 'button')} ({tagPaths.length})</span>
              </button>
            )}

            {hasRename && renameEntries.length > 0 && (
              <button
                type="button"
                className="k-btn k-btn--soft py-1.5 px-2.5 text-xs shrink-0"
                onClick={() => setRenameOpen(renameEntries)}
                title={`${renameString(language, 'button')} (${renameEntries.length})`}
              >
                <PenLine className="h-3.5 w-3.5 text-[var(--k-accent)]" />
                <span>{renameString(language, 'button')} ({renameEntries.length})</span>
              </button>
            )}
            {hasPhotoMeta && photoPaths.length > 0 && (
              <button
                type="button"
                className="k-btn k-btn--soft py-1.5 px-2.5 text-xs shrink-0"
                onClick={() => setPhotoMetaPaths(photoPaths)}
                title={`${photoMetaString(language, 'button')} (${photoPaths.length})`}
              >
                <MapPinOff className="h-3.5 w-3.5 text-[var(--k-accent)]" />
                <span>{photoMetaString(language, 'button')} ({photoPaths.length})</span>
              </button>
            )}
            {hasBooks && bookPaths.length > 0 && (
            <button
              type="button"
              className="k-btn k-btn--soft py-1.5 px-2.5 text-xs shrink-0"
              onClick={() => setBookEditorPaths(bookPaths)}
              data-testid="book-info"
            >
              <BookOpen className="h-3.5 w-3.5 text-[var(--k-accent)]" />
              <span>{bookString(language, 'button')} ({bookPaths.length})</span>
            </button>
          )}
          {canConvert && (
            <button
              type="button"
              className="k-btn k-btn--soft py-1.5 px-2.5 text-xs shrink-0"
              onClick={() => setConvertOpen(convertPaths)}
              data-testid="convert"
            >
              <Repeat className="h-3.5 w-3.5 text-[var(--k-accent)]" />
              <span>{convertString(language, 'button')} ({convertPaths.length})</span>
            </button>
          )}
          {canHash && (
            <button
              type="button"
              className="k-btn k-btn--soft py-1.5 px-2.5 text-xs shrink-0"
              onClick={() => setHashPath(selectedEntries[0].path)}
              data-testid="hash-check"
            >
              <Fingerprint className="h-3.5 w-3.5 text-[var(--k-accent)]" />
              <span>{hashString(language, 'button')}</span>
            </button>
          )}
          {canZip && (
            <button
              type="button"
              className="k-btn k-btn--soft py-1.5 px-2.5 text-xs shrink-0"
              onClick={() => setArchive({ mode: 'create', paths: selectedEntries.map((e) => e.path) })}
              data-testid="compress-zip"
            >
              <Archive className="h-3.5 w-3.5 text-[var(--k-accent)]" />
              <span>{zipString(language, 'compress')} ({selectedEntries.length})</span>
            </button>
          )}
          {canFindDuplicates && typeof api?.usageScan === 'function' && (
            <button
              type="button"
              className="k-btn k-btn--soft py-1.5 px-2.5 text-xs shrink-0"
              onClick={() => setUsageDir(dirPath)}
              data-testid="disk-map"
            >
              <PieChart className="h-3.5 w-3.5 text-[var(--k-accent)]" />
              <span>{diskString(language, 'button')}</span>
            </button>
          )}
          {canCleanup && (
            <button
              type="button"
              className="k-btn k-btn--soft py-1.5 px-2.5 text-xs shrink-0"
              onClick={() => setCleanupOpen(true)}
              data-testid="free-space"
            >
              <Sparkles className="h-3.5 w-3.5 text-[var(--k-accent)]" />
              <span>{cleanupString(language, 'button')}</span>
            </button>
          )}
          {canFindDuplicates && (
            <button
              type="button"
              className="k-btn k-btn--soft py-1.5 px-2.5 text-xs shrink-0"
              onClick={() => setDupDir(dirPath)}
              data-testid="find-duplicates"
            >
              <Copy className="h-3.5 w-3.5 text-[var(--k-accent)]" />
              <span>{dupString(language, 'button')}</span>
            </button>
          )}
          {hasRename && lastRenameCount > 0 && (
              <button
                type="button"
                className="k-btn k-btn k-btn--icon--ghost p-1.5 shrink-0"
                onClick={undoRename}
                title={renameString(language, 'undo', { count: lastRenameCount })}
                aria-label={renameString(language, 'undo', { count: lastRenameCount })}
              >
                <Undo2 className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        )}

        <div className="flex-1 min-h-0 flex">
          {/* Listing */}
          <div
            ref={listRef}
            tabIndex={0}
            onKeyDown={onKeyDown}
            className="flex-1 min-w-0 overflow-y-auto focus:outline-none"
            role="listbox"
            aria-multiselectable="true"
          >
            {error && <div className="p-6 text-sm text-amber-200/90">{error}</div>}
            {!error && view === 'list' && (
              <div className="text-xs">
                <div className="sticky top-0 z-10 grid grid-cols-[minmax(0,1fr)_90px_140px_70px] gap-3 px-4 py-1.5 bg-[var(--k-bg-raised)]/95 border-b border-white/8 text-white/45">
                  {sortHeader('name', L('colName'), '')}
                  {sortHeader('size', L('colSize'), 'text-right')}
                  {sortHeader('modified', L('colModified'), '')}
                  {sortHeader('type', L('colType'), '')}
                </div>
                {visible.map((entry, i) => {
                  const Icon = iconFor(entry);
                  const selected = selection.has(entry.path);
                  return (
                    <div
                      key={entry.path}
                      data-idx={i}
                      role="option"
                      aria-selected={selected}
                      onClick={(e) => onRowClick(e, entry)}
                      onDoubleClick={() => openEntry(entry)}
                      className={`grid grid-cols-[minmax(0,1fr)_90px_140px_70px] gap-3 px-4 py-1.5 cursor-default select-none ${
                        selected ? 'bg-[rgba(var(--k-accent-rgb),0.18)] text-white' : 'text-white/80 hover:bg-white/[0.04]'
                      }`}
                      title={searchResults ? entry.path : undefined}
                    >
                      <span className="flex items-center gap-2 min-w-0">
                        <Icon className={`h-4 w-4 shrink-0 ${entry.isDirectory ? 'text-[var(--k-accent)]' : 'text-white/55'}`} />
                        {searchResults ? (
                          <span className="min-w-0 flex flex-col">
                            <span className="truncate">{entry.name}</span>
                            <span className="truncate text-[10px] text-white/40">{folderOf(entry.path)}</span>
                          </span>
                        ) : (
                          <span className="truncate">{entry.name}</span>
                        )}
                      </span>
                      <span className="text-right text-white/50 tabular-nums">{entry.isDirectory ? '' : formatBytes(entry.size)}</span>
                      <span className="text-white/50 tabular-nums truncate">{entry.modified ? dateFmt.format(entry.modified) : ''}</span>
                      <span className="text-white/45 uppercase truncate">{entry.isDirectory ? L('folder') : entry.ext}</span>
                    </div>
                  );
                })}
              </div>
            )}
            {!error && view === 'grid' && (
              <div className="grid grid-cols-[repeat(auto-fill,minmax(118px,1fr))] gap-2 p-3">
                {visible.map((entry, i) => {
                  const Icon = iconFor(entry);
                  const selected = selection.has(entry.path);
                  const thumb = thumbs[entry.path];
                  return (
                    <div
                      key={entry.path}
                      data-idx={i}
                      role="option"
                      aria-selected={selected}
                      onClick={(e) => onRowClick(e, entry)}
                      onDoubleClick={() => openEntry(entry)}
                      className={`flex flex-col items-center gap-1.5 p-2 rounded-xl cursor-default select-none ${
                        selected ? 'bg-[rgba(var(--k-accent-rgb),0.18)]' : 'hover:bg-white/[0.05]'
                      }`}
                    >
                      <div className="h-[84px] w-full flex items-center justify-center">
                        {thumb ? (
                          <img src={thumb} alt="" className="max-h-full max-w-full object-contain rounded" draggable={false} />
                        ) : (
                          <Icon className={`h-10 w-10 ${entry.isDirectory ? 'text-[var(--k-accent)]' : 'text-white/45'}`} />
                        )}
                      </div>
                      <span className="w-full text-center text-[11px] text-white/80 line-clamp-2 break-all">{entry.name}</span>
                    </div>
                  );
                })}
              </div>
            )}
            {!error && !loading && visible.length === 0 && (
              <div className="p-8 text-center text-sm text-white/45">
                {everywhere ? (filter.trim() && !searching ? S('noResult') : '') : filter ? L('noMatch') : L('empty')}
              </div>
            )}
          </div>

          {/* Preview */}
          {showPreview && (
            <aside className="w-[260px] shrink-0 border-l border-white/8 p-4 overflow-y-auto text-xs">
              {focused ? (
                <div className="space-y-3">
                  <div className="h-[180px] rounded-xl bg-black/30 border border-white/8 flex items-center justify-center overflow-hidden">
                    {thumbs[focused.path] ? (
                      <img src={thumbs[focused.path]!} alt="" className="max-h-full max-w-full object-contain" draggable={false} />
                    ) : (
                      React.createElement(iconFor(focused), {
                        className: `h-14 w-14 ${focused.isDirectory ? 'text-[var(--k-accent)]' : 'text-white/40'}`,
                      })
                    )}
                  </div>
                  <div className="text-sm font-semibold text-white break-words">{focused.name}</div>
                  <dl className="space-y-1 text-white/60">
                    {!focused.isDirectory && (
                      <div className="flex justify-between gap-2"><dt>{L('colSize')}</dt><dd className="tabular-nums text-white/80">{formatBytes(focused.size)}</dd></div>
                    )}
                    {focused.modified && (
                      <div className="flex justify-between gap-2"><dt>{L('colModified')}</dt><dd className="tabular-nums text-white/80">{dateFmt.format(focused.modified)}</dd></div>
                    )}
                    <div className="flex justify-between gap-2"><dt>{L('colType')}</dt><dd className="uppercase text-white/80">{focused.isDirectory ? L('folder') : focused.ext || '—'}</dd></div>
                  </dl>
                  <div className="text-[11px] text-white/40 break-all">{focused.path}</div>
                  <div className="flex flex-col gap-1.5">
                    <button type="button" className="k-btn k-btn--primary justify-center py-2 text-xs" onClick={() => openEntry(focused)}>
                      {L('open')}
                    </button>
                    <button type="button" className="k-btn k-btn--ghost justify-center py-2 text-xs" onClick={() => api.reveal(focused.path)}>
                      {L('reveal')}
                    </button>
                  </div>
                </div>
              ) : (
                <div className="text-white/40 text-center pt-10">
                  {selectedEntries.length > 1 ? L('selected', { count: selectedEntries.length }) : ''}
                </div>
              )}
            </aside>
          )}
        </div>

        {tagEditorPaths && (
          <TagEditorModal
            paths={tagEditorPaths}
            onClose={() => setTagEditorPaths(null)}
            onSaved={() => dirPath && !searchResults && loadDir(dirPath, false)}
            showToast={showToast}
          />
        )}

        {archive?.mode === 'view' && (
          <ArchiveModal
            mode="view"
            archivePath={archive.path}
            onClose={() => setArchive(null)}
            onDone={reloadAfterChange}
            onOpenPayload={onOpenPayload}
            showToast={showToast}
          />
        )}
        {archive?.mode === 'create' && (
          <ArchiveModal mode="create" paths={archive.paths} onClose={() => setArchive(null)} onDone={reloadAfterChange} showToast={showToast} />
        )}

        {convertOpen && <ConvertModal paths={convertOpen} onClose={() => setConvertOpen(null)} onDone={reloadAfterChange} showToast={showToast} />}

        {hashPath && <HashCheckModal filePath={hashPath} onClose={() => setHashPath(null)} showToast={showToast} />}

        {bookEditorPaths && (
          <BookMetaModal paths={bookEditorPaths} onClose={() => setBookEditorPaths(null)} onSaved={reloadAfterChange} showToast={showToast} />
        )}

        {cleanupOpen && <CleanupModal onClose={() => setCleanupOpen(false)} showToast={showToast} />}
        {usageDir && <DiskMapModal dirPath={usageDir} onClose={() => setUsageDir(null)} onDone={reloadAfterChange} showToast={showToast} />}

        {dupDir && (
          <DuplicatesModal dirPath={dupDir} onClose={() => setDupDir(null)} onDone={reloadAfterChange} showToast={showToast} />
        )}

        {photoMetaPaths && (
          <PhotoMetaModal
            paths={photoMetaPaths}
            onClose={() => setPhotoMetaPaths(null)}
            onDone={reloadAfterChange}
            showToast={showToast}
          />
        )}

        {renameOpen && (
          <RenameModal
            entries={renameOpen}
            existingByDir={existingByDir}
            onClose={() => setRenameOpen(null)}
            onRenamed={(count) => {
              if (count > 0) setLastRenameCount(count);
              reloadAfterChange();
            }}
            showToast={showToast}
          />
        )}

        {/* Status bar */}
        <div className="flex items-center gap-3 px-4 py-1.5 border-t border-white/8 text-[11px] text-white/45">
          <span>{L('items', { count: visible.length })}</span>
          {selection.size > 0 && <span>{L('selected', { count: selection.size })}</span>}
          {searchResults && !everywhere && <span>{L('results', { count: searchResults.entries.length })}</span>}
          {(truncated || searchResults?.truncated) && (
            <span className="text-amber-200/80">{L('truncated', { count: searchResults ? searchResults.entries.length : entries.length })}</span>
          )}
        </div>
      </div>
    </div>
  );
};
