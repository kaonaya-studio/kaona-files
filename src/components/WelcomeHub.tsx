import React, { useEffect, useRef, useState } from 'react';
import {
  FileUp,
  FilePlus2,
  Files,
  ScanLine,
  FileCode2,
  Sparkles,
  Clock,
  Trash2,
  ArrowUpRight,
  Layers,
  Smartphone,
  Presentation,
  LayoutTemplate,
  RotateCcw,
  X,
  ShieldAlert,
  Receipt,
  BookOpen,
  Search,
  Star,
  Play,
  Minimize2,
  PieChart,
  Copy,
  LayoutGrid,
  List,
  ChevronDown,
} from 'lucide-react';
import type {
  LibraryCollectionId,
  LibraryGlobalSearchHit,
  RecentDocumentEntry,
  VisualLibraryEntry,
} from '../types/pdf';
import { formatBytes } from '../utils/pdfEngine';
import { searchAcrossEntireLibrary } from '../utils/libraryPersistence';
import { useI18n } from '../i18n/I18nContext';
import { diskString } from '../i18n/diskStrings';
import { dupString } from '../i18n/dupStrings';
import { cleanupString } from '../i18n/cleanupStrings';
import { viewerString } from '../i18n/viewerStrings';
import type { TranslationKey } from '../i18n/translations';
import { flipWith, getKaonaMotion, playKaonaSound } from '../utils/kaonaKit';

interface WelcomeHubProps {
  recentDocs: RecentDocumentEntry[];
  libraryEntries?: VisualLibraryEntry[];
  onOpenFile: () => void;
  onCreateBlankPdf: () => void;
  onMergeFiles: () => void;
  onOpenSmartphoneScan: () => void;
  onOpenMarkdownStudio: () => void;
  onLoadDemoContract: () => void;
  onReopenRecent: (entry: RecentDocumentEntry) => void;
  onReopenLibraryEntry?: (entry: VisualLibraryEntry, targetPageIndex?: number) => void;
  onToggleLibraryFavorite?: (entryId: string, nextFav: boolean) => void;
  onRemoveLibraryEntry?: (entryId: string) => void;
  onClearRecents: () => void;
  onOpenCommandPalette: () => void;
  onOpenLanguageSettings: () => void;
  onOpenBatchStudio?: () => void;
  onOpenQrBridge?: () => void;
  onOpenKeynoteFile?: () => void;
  onOpenTemplateGallery?: () => void;
  onOpenAntiUsurpation?: () => void;
  onOpenInvoiceAccounting?: () => void;
  onOpenMediaCompressor?: () => void;
  /** Clean-up tools (desktop library only): each opens its function directly. */
  onOpenDiskMap?: () => void;
  onOpenDuplicates?: () => void;
  onOpenFreeSpace?: () => void;
  /** Native document scanner (iOS VisionKit / Android ML Kit); only passed when the device can scan. */
  onScanDocument?: () => void;
  /** "Sources" explorer (iOS folder access), rendered under the primary actions when available. */
  sourcesSlot?: React.ReactNode;
  /** The phone shows its tools in the Tools tab of the tab bar, so the home leaves them out. */
  hideQuickTools?: boolean;
  resumableSession?: {
    tabCount: number;
    savedAt: number;
    hasUnsaved: boolean;
    tabTitles: string[];
  } | null;
  onResumeSession?: () => void;
  onDismissSession?: () => void;
  /** Desktop window shell: action tiles, and a click on a recent selects it for the details panel. */
  desktopShell?: boolean;
  selectedRecentId?: string | null;
  onSelectRecent?: (entry: RecentDocumentEntry) => void;
}

const COLLECTION_TABS: Array<{ id: LibraryCollectionId; labelKey: TranslationKey }> = [
  { id: 'all', labelKey: 'lib.all' },
  { id: 'books', labelKey: 'lib.books' },
  { id: 'to-sign', labelKey: 'lib.toSign' },
  { id: 'invoices', labelKey: 'lib.invoices' },
  { id: 'favorites', labelKey: 'lib.favorites' },
];

export const WelcomeHub: React.FC<WelcomeHubProps> = ({
  recentDocs,
  libraryEntries = [],
  onOpenFile,
  onCreateBlankPdf,
  onMergeFiles,
  onOpenSmartphoneScan,
  onOpenMarkdownStudio,
  onLoadDemoContract,
  onReopenRecent,
  onReopenLibraryEntry,
  onToggleLibraryFavorite,
  onRemoveLibraryEntry,
  onClearRecents,
  onOpenBatchStudio,
  onOpenQrBridge,
  onOpenKeynoteFile,
  onOpenTemplateGallery,
  onOpenAntiUsurpation,
  onOpenInvoiceAccounting,
  onOpenMediaCompressor,
  onOpenDiskMap,
  onOpenDuplicates,
  onOpenFreeSpace,
  onScanDocument,
  sourcesSlot,
  hideQuickTools = false,
  resumableSession,
  onResumeSession,
  onDismissSession,
  desktopShell = false,
  selectedRecentId = null,
  onSelectRecent,
}) => {
  const { t, localeBcp47, language } = useI18n();

  const [activeCollection, setActiveCollection] = useState<LibraryCollectionId>('all');
  const [libraryViewMode, setLibraryViewMode] = useState<'grid' | 'list'>('grid');
  const [librarySortBy, setLibrarySortBy] = useState<'recent' | 'title' | 'pages'>('recent');
  const [librarySortAsc, setLibrarySortAsc] = useState<boolean>(false);
  const libraryContainerRef = useRef<HTMLDivElement | null>(null);
  const collectionTabsRef = useRef<HTMLDivElement | null>(null);
  const sortTabsRef = useRef<HTMLDivElement | null>(null);
  const viewTabsRef = useRef<HTMLDivElement | null>(null);
  const favoritesTabRef = useRef<HTMLButtonElement | null>(null);
  const searchHitsRef = useRef<HTMLDivElement | null>(null);
  const recentListRef = useRef<HTMLDivElement | null>(null);
  // Kit 1.2.0 undoBar: a removal only reaches storage when its "Undo" window closes
  const [pendingRemovals, setPendingRemovals] = useState<Set<string>>(() => new Set());
  const [recentsCleared, setRecentsCleared] = useState(false);
  const pendingCommitsRef = useRef<Map<string, () => void>>(new Map());
  const [globalQuery, setGlobalQuery] = useState<string>('');
  const [globalHits, setGlobalHits] = useState<LibraryGlobalSearchHit[]>([]);
  const [isSearchingLibrary, setIsSearchingLibrary] = useState<boolean>(false);

  const handleCycleSort = (nextSort: 'recent' | 'title' | 'pages') => {
    playKaonaSound('click');
    flipWith(libraryContainerRef.current, () => {
      if (librarySortBy === nextSort) {
        setLibrarySortAsc((prev) => !prev);
      } else {
        setLibrarySortBy(nextSort);
        setLibrarySortAsc(nextSort === 'title');
      }
    });
  };

  const handleToggleViewMode = (nextMode: 'grid' | 'list') => {
    if (nextMode === libraryViewMode) return;
    playKaonaSound('click');
    flipWith(libraryContainerRef.current, () => setLibraryViewMode(nextMode));
  };

  const handleRemoveWithMotion = (entryId: string, cardEl: HTMLElement | null) => {
    if (!onRemoveLibraryEntry) return;
    const motion = getKaonaMotion();
    const entry = libraryEntries.find((e) => e.id === entryId);
    const hide = () =>
      flipWith(libraryContainerRef.current, () =>
        setPendingRemovals((prev) => new Set(prev).add(entryId))
      );
    if (!motion?.undoBar) {
      // No kit: remove straight away, as before
      if (motion?.dissolve && cardEl) motion.dissolve(cardEl, () => onRemoveLibraryEntry(entryId), { mode: 'sink', sound: true });
      else onRemoveLibraryEntry(entryId);
      return;
    }
    const commit = () => {
      pendingCommitsRef.current.delete(entryId);
      onRemoveLibraryEntry(entryId);
      setPendingRemovals((prev) => {
        const next = new Set(prev);
        next.delete(entryId);
        return next;
      });
    };
    pendingCommitsRef.current.set(entryId, commit);
    if (motion.dissolve && cardEl) motion.dissolve(cardEl, hide, { mode: 'sink', sound: true });
    else hide();
    const bar = motion.undoBar({
      text: t('lib.removed', { name: entry?.title || entry?.name || '' }),
      actionLabel: t('lib.undo'),
      sound: true,
      onUndo: () => {
        pendingCommitsRef.current.delete(entryId);
        const from = bar.el;
        flipWith(libraryContainerRef.current, () =>
          setPendingRemovals((prev) => {
            const next = new Set(prev);
            next.delete(entryId);
            return next;
          })
        );
        const card = document.querySelector(`[data-entry-id="${CSS.escape(entryId)}"]`);
        if (from && card) motion.flyTo?.(from, card, { scale: 0.35, arc: 40 });
      },
      onCommit: commit,
    });
  };

  const handleClearRecentsWithMotion = (listEl: HTMLElement | null) => {
    const motion = getKaonaMotion();
    if (!motion?.undoBar) {
      onClearRecents();
      return;
    }
    const rows = listEl ? Array.from(listEl.children) : [];
    const hide = () => setRecentsCleared(true);
    const commit = () => {
      pendingCommitsRef.current.delete('__recents__');
      onClearRecents();
      setRecentsCleared(false);
    };
    pendingCommitsRef.current.set('__recents__', commit);
    if (motion.dissolve && rows.length) motion.dissolve(rows, hide, { mode: 'sink', sound: true });
    else hide();
    motion.undoBar({
      text: t('lib.recentCleared'),
      actionLabel: t('lib.undo'),
      sound: true,
      onUndo: () => {
        pendingCommitsRef.current.delete('__recents__');
        setRecentsCleared(false);
      },
      onCommit: commit,
    });
  };

  // Leaving the home screen while an "Undo" window is open: the removal goes through
  useEffect(() => {
    const pending = pendingCommitsRef.current;
    return () => {
      Array.from(pending.values()).forEach((commit) => commit());
      pending.clear();
    };
  }, []);

  useEffect(() => {
    const trimmed = globalQuery.trim();
    if (trimmed.length < 2) {
      setGlobalHits([]);
      setIsSearchingLibrary(false);
      return;
    }
    let cancelled = false;
    setIsSearchingLibrary(true);
    const timer = window.setTimeout(async () => {
      const res = await searchAcrossEntireLibrary(trimmed, libraryEntries, 24);
      if (!cancelled) {
        setGlobalHits(res);
        setIsSearchingLibrary(false);
      }
    }, 160);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
    };
  }, [globalQuery, libraryEntries]);

  const filteredLibrary = React.useMemo(() => {
    let list: VisualLibraryEntry[];
    const visibleEntries = libraryEntries.filter((e) => !pendingRemovals.has(e.id));
    if (activeCollection === 'all') {
      list = [...visibleEntries];
    } else if (activeCollection === 'favorites') {
      list = visibleEntries.filter((e) => e.isFavorite);
    } else if (activeCollection === 'books') {
      list = visibleEntries.filter(
        (e) =>
          e.collection === 'books' ||
          ['epub', 'fb2', 'cbz'].includes((e.ext || '').toLowerCase())
      );
    } else {
      list = visibleEntries.filter((e) => e.collection === activeCollection);
    }
    const dir = librarySortAsc ? 1 : -1;
    list.sort((a, b) => {
      if (librarySortBy === 'title') {
        return (a.title || a.name).localeCompare(b.title || b.name) * dir;
      }
      if (librarySortBy === 'pages') {
        return ((a.pageCount || 0) - (b.pageCount || 0)) * dir;
      }
      return ((a.lastOpenedAt || 0) - (b.lastOpenedAt || 0)) * dir;
    });
    return list;
  }, [libraryEntries, pendingRemovals, activeCollection, librarySortBy, librarySortAsc]);

  // Each collection shows how many documents it holds; the number
  // moves one notch when a document joins or leaves it (counter sets the final text at once).
  const collectionCounts = React.useMemo(() => {
    const visibleEntries = libraryEntries.filter((e) => !pendingRemovals.has(e.id));
    const counts: Record<string, number> = {};
    for (const tab of COLLECTION_TABS) {
      if (tab.id === 'all') counts[tab.id] = visibleEntries.length;
      else if (tab.id === 'favorites') counts[tab.id] = visibleEntries.filter((e) => e.isFavorite).length;
      else if (tab.id === 'books')
        counts[tab.id] = visibleEntries.filter(
          (e) => e.collection === 'books' || ['epub', 'fb2', 'cbz'].includes((e.ext || '').toLowerCase())
        ).length;
      else counts[tab.id] = visibleEntries.filter((e) => e.collection === tab.id).length;
    }
    return counts;
  }, [libraryEntries, pendingRemovals]);
  const countRefs = useRef<Record<string, HTMLSpanElement | null>>({});
  useEffect(() => {
    const motion = getKaonaMotion();
    for (const tab of COLLECTION_TABS) {
      const el = countRefs.current[tab.id];
      if (!el) continue;
      const value = collectionCounts[tab.id] || 0;
      if (motion?.counter) motion.counter(el, value, { hideZero: true });
      else el.textContent = value ? String(value) : '';
    }
  }, [collectionCounts]);

  // The library filling up. New documents cascade in; the ones
  // already shown never move (the first pass only records them).
  const seededCascade = useRef(false);
  useEffect(() => {
    const root = libraryContainerRef.current;
    const motion = getKaonaMotion();
    if (!root || !motion?.cascade) return;
    const key = (el: Element) => (el as HTMLElement).dataset.entryId || '';
    if (!seededCascade.current) {
      seededCascade.current = true;
      motion.cascade(root, { key, max: 0 });
      return;
    }
    motion.cascade(root, { key });
  }, [libraryEntries.length]);

  // Kit 1.2.0 search: new results cascade in, the query is highlighted (accents and case ignored)
  useEffect(() => {
    const root = searchHitsRef.current;
    const motion = getKaonaMotion();
    if (!root || !motion) return;
    motion.highlight?.clear(root);
    motion.cascade?.(root, { key: (el) => (el as HTMLElement).dataset.hitKey || '' });
    motion.highlight?.(root, globalQuery.trim(), { min: 2, stagger: 40, max: 12 });
    return () => {
      motion.highlight?.clear(root);
    };
  }, [globalHits, globalQuery]);

  const studioTools = [
    ...(onOpenAntiUsurpation
      ? [
          {
            id: 'anti-usurpation',
            shortTitle: t('welcome.idWatermark'),
            desc: t('welcome.idWatermarkDesc'),
            icon: ShieldAlert,
            onClick: onOpenAntiUsurpation,
          },
        ]
      : []),
    ...(onOpenMediaCompressor
      ? [
          {
            id: 'media-compressor',
            shortTitle: t('mediaComp.shortTitle'),
            desc: t('mediaComp.desc'),
            icon: Minimize2,
            onClick: onOpenMediaCompressor,
          },
        ]
      : []),
    ...(onOpenDiskMap
      ? [
          {
            id: 'disk-map',
            shortTitle: diskString(language, 'button'),
            desc: diskString(language, 'title'),
            icon: PieChart,
            onClick: onOpenDiskMap,
          },
        ]
      : []),
    ...(onOpenDuplicates
      ? [
          {
            id: 'duplicates',
            shortTitle: dupString(language, 'button'),
            desc: dupString(language, 'title'),
            icon: Copy,
            onClick: onOpenDuplicates,
          },
        ]
      : []),
    ...(onOpenFreeSpace
      ? [
          {
            id: 'free-space',
            shortTitle: cleanupString(language, 'button'),
            desc: cleanupString(language, 'button'),
            icon: Sparkles,
            onClick: onOpenFreeSpace,
          },
        ]
      : []),
    ...(onOpenInvoiceAccounting
      ? [
          {
            id: 'invoices-compta',
            shortTitle: t('welcome.invoices'),
            desc: t('welcome.invoicesDesc'),
            icon: Receipt,
            onClick: onOpenInvoiceAccounting,
          },
        ]
      : []),
    ...(onOpenTemplateGallery
      ? [
          {
            id: 'templates',
            shortTitle: t('welcome.templatesShort'),
            desc: t('welcome.templateGalleryDesc'),
            icon: LayoutTemplate,
            onClick: onOpenTemplateGallery,
          },
        ]
      : []),
    {
      id: 'markdown',
      shortTitle: 'Markdown .MD',
      desc: t('welcome.markdownDesc'),
      icon: FileCode2,
      onClick: onOpenMarkdownStudio,
    },
    ...(onOpenKeynoteFile
      ? [
          {
            id: 'keynote',
            shortTitle: 'Slides .key / .pptx',
            desc: t('welcome.keynoteDecorDesc'),
            icon: Presentation,
            onClick: onOpenKeynoteFile,
          },
        ]
      : []),
    ...(onOpenBatchStudio
      ? [
          {
            id: 'batch',
            shortTitle: t('welcome.batchShort'),
            desc: t('welcome.batchStudioDesc'),
            icon: Layers,
            onClick: onOpenBatchStudio,
          },
        ]
      : []),
    ...(onOpenQrBridge
      ? [
          {
            id: 'qrbridge',
            shortTitle: t('welcome.qrBridgeShort'),
            desc: t('welcome.qrBridgeDesc'),
            icon: Smartphone,
            onClick: onOpenQrBridge,
          },
        ]
      : []),
    {
      id: 'demo',
      shortTitle: t('welcome.demoContract'),
      desc: t('welcome.demoContractDesc'),
      icon: Sparkles,
      onClick: onLoadDemoContract,
    },
  ];

  return (
    <div
      className={
        desktopShell
          ? 'k-hub w-full select-none space-y-4'
          : 'w-full max-w-5xl mx-auto py-2 sm:py-5 px-3.5 sm:px-6 select-none space-y-3.5 sm:space-y-4'
      }
    >
      {/* Compact Intro Header (no duplicate app name badge or duplicate header pills) */}
      <div className={desktopShell ? 'pt-5' : undefined}>
        <h1 className="text-lg sm:text-2xl font-bold tracking-tight text-white">
          {t('welcome.title')}
        </h1>
        <p className="text-xs text-[var(--k-muted)] mt-0.5 line-clamp-2 sm:line-clamp-none max-w-2xl">
          <span className="hidden sm:inline">{t('welcome.subtitle')}</span>
          <span className="sm:hidden">{t('welcome.subtitleMobile')}</span>
        </p>
      </div>

      {/* Resumable Previous Session Banner (IndexedDB Auto-Recovery) */}
      {resumableSession && resumableSession.tabCount > 0 && onResumeSession && (
        <div className="flex flex-wrap items-center justify-between gap-2.5 rounded-xl border border-[rgba(var(--k-accent-rgb),0.45)] bg-[rgba(var(--k-accent-rgb),0.1)] px-3.5 py-2.5 shadow-md">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-lg bg-[rgba(var(--k-accent-rgb),0.2)] text-[var(--k-accent)]">
              <RotateCcw className="h-4 w-4" />
            </div>
            <div className="min-w-0">
              <div className="text-xs font-semibold text-white flex items-center gap-2">
                <span className="truncate">
                  {resumableSession.tabCount > 1
                    ? t('lib.resumeMany', { count: resumableSession.tabCount })
                    : t('lib.resumeOne')}
                </span>
                {resumableSession.hasUnsaved && (
                  <span className="rounded-full bg-amber-500/25 border border-amber-400/40 px-1.5 py-0.2 text-[9.5px] font-semibold text-amber-200 shrink-0">
                    {t('lib.unsaved')}
                  </span>
                )}
              </div>
              <p className="text-[10.5px] text-[var(--k-muted)] truncate">
                {resumableSession.tabTitles.slice(0, 3).join(' • ')} —{' '}
                {new Date(resumableSession.savedAt).toLocaleTimeString(localeBcp47, {
                  hour: '2-digit',
                  minute: '2-digit',
                })}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              onClick={onResumeSession}
              className="k-btn k-btn--primary text-xs py-1.5 px-3"
            >
              {t('lib.restore')}
            </button>
            {onDismissSession && (
              <button
                type="button"
                onClick={onDismissSession}
                title="Ignorer la session sauvegardée"
                className="inline-flex items-center justify-center rounded-lg p-1.5 max-sm:h-11 max-sm:w-11 text-[var(--k-muted)] hover:bg-white/10 hover:text-white transition"
              >
                <X className="h-3.5 w-3.5" />
              </button>
            )}
          </div>
        </div>
      )}

      {/* Desktop shell: four action tiles */}
      {desktopShell ? (
        <div className="k-tiles">
          <button type="button" onClick={onOpenFile} className="k-tile is-main" title={t('welcome.openFileDesc')}>
            <span className="k-tile__ic"><FileUp aria-hidden="true" /></span>
            <b>{t('welcome.openFile')}</b>
          </button>
          <button type="button" onClick={onCreateBlankPdf} className="k-tile" title={t('welcome.newBlankDesc')}>
            <span className="k-tile__ic"><FilePlus2 aria-hidden="true" /></span>
            <b>{t('welcome.blankShort')}</b>
          </button>
          <button type="button" onClick={onMergeFiles} className="k-tile" title={t('welcome.mergeDesc')}>
            <span className="k-tile__ic"><Files aria-hidden="true" /></span>
            <b>{t('welcome.mergeShort')}</b>
          </button>
          <button type="button" onClick={onScanDocument || onOpenSmartphoneScan} className="k-tile" title={t('welcome.scanA4Desc')}>
            <span className="k-tile__ic"><ScanLine aria-hidden="true" /></span>
            <b>Scan A4</b>
          </button>
        </div>
      ) : (
      <>
      {/* Compact Primary Action Strip: Open Document + Quick Create / Merge / Scan */}
      <div className="k-glass-card p-3 sm:p-3.5 border-white/14 flex flex-col sm:flex-row sm:items-center justify-between gap-2.5">
        <button
          type="button"
          onClick={onOpenFile}
          className="k-btn k-btn--primary py-2.5 sm:py-2 px-4 text-xs font-semibold justify-center sm:justify-start gap-2 cursor-pointer"
        >
          <FileUp className="h-4 w-4 shrink-0" />
          <span>{t('welcome.openFile')}</span>
          <span className="text-[10px] opacity-70 font-normal hidden lg:inline">
            (PDF, EPUB, DOCX, MD, {viewerString(language, 'images')})
          </span>
        </button>

        {onScanDocument && (
          <button
            type="button"
            onClick={onScanDocument}
            className="k-btn py-2.5 sm:py-2 px-4 text-xs font-semibold justify-center sm:justify-start gap-2 cursor-pointer border-[var(--k-accent)]/45"
            title={t('scan.hint')}
          >
            <ScanLine className="h-4 w-4 shrink-0 text-[var(--k-accent)]" />
            <span>{t('scan.button')}</span>
          </button>
        )}

        <div className="grid grid-cols-3 sm:flex items-center gap-1.5">
          <button
            type="button"
            onClick={onCreateBlankPdf}
            className="k-btn py-2 sm:py-1.5 px-2 sm:px-2.5 text-[11.5px] justify-center max-sm:flex-col max-sm:gap-1"
            title={t('welcome.newBlankDesc')}
          >
            <FilePlus2 className="h-3.5 w-3.5 text-[var(--k-accent)]" />
            <span className="sm:truncate max-sm:text-center max-sm:leading-tight">{t('welcome.blankShort')}</span>
          </button>

          <button
            type="button"
            onClick={onMergeFiles}
            className="k-btn py-2 sm:py-1.5 px-2 sm:px-2.5 text-[11.5px] justify-center max-sm:flex-col max-sm:gap-1"
            title={t('welcome.mergeDesc')}
          >
            <Files className="h-3.5 w-3.5 text-[var(--k-accent)]" />
            <span className="sm:truncate max-sm:text-center max-sm:leading-tight">{t('welcome.mergeShort')}</span>
          </button>

          <button
            type="button"
            // On a phone that can scan natively, "Scan A4" opens the native scanner instead
            onClick={onScanDocument || onOpenSmartphoneScan}
            className="k-btn py-2 sm:py-1.5 px-2 sm:px-2.5 text-[11.5px] justify-center max-sm:flex-col max-sm:gap-1"
            title={t('welcome.scanA4Desc')}
          >
            <ScanLine className="h-3.5 w-3.5 text-[var(--k-accent)]" />
            <span className="sm:truncate max-sm:text-center max-sm:leading-tight">Scan A4</span>
          </button>
        </div>
      </div>
      </>
      )}

      {sourcesSlot}

      {/* VISUAL COVER LIBRARY + EXACT READING RESUME (.EPUB / .PDF) + GLOBAL SEARCH */}
      {libraryEntries.length > 0 && onReopenLibraryEntry && (
        <div className="k-glass-card p-3 sm:p-4 space-y-3">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <div className="flex items-center gap-2">
              <BookOpen className="h-3.5 w-3.5 text-[var(--k-accent)]" />
              <h2 className="text-[11px] font-bold uppercase tracking-wider text-white">
                {t('lib.title', { count: libraryEntries.length })}
              </h2>
            </div>

            {/* Global Full-Text Search Bar across ALL Indexed Books & PDFs */}
            <div className="relative w-full sm:w-72">
              <Search className="h-3.5 w-3.5 text-slate-400 absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
              <input
                type="text"
                value={globalQuery}
                onChange={(e) => setGlobalQuery(e.target.value)}
                placeholder={t('lib.search')}
                className="w-full rounded-lg border border-white/12 bg-black/45 pl-8 pr-7 py-1 text-xs text-white placeholder:text-slate-500 focus:border-[var(--k-accent)] focus:outline-none"
              />
              {globalQuery && (
                <button
                  type="button"
                  onClick={() => setGlobalQuery('')}
                  className="absolute right-2 top-1/2 -translate-y-1/2 text-slate-400 hover:text-white"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              )}
            </div>
          </div>

          {globalQuery.trim().length >= 2 ? (
            <div ref={searchHitsRef} className="space-y-1.5 max-h-64 overflow-y-auto pr-1">
              {isSearchingLibrary && globalHits.length === 0 ? (
                <div className="py-4 text-center text-xs text-slate-400" data-kaona-nohl>
                  {t('lib.searching')}
                </div>
              ) : globalHits.length === 0 ? (
                <div className="py-4 text-center text-xs text-slate-400" data-kaona-nohl>
                  {t('lib.noResults', { query: globalQuery })}
                </div>
              ) : (
                globalHits.map((hit, idx) => {
                  const matchedEntry = libraryEntries.find((e) => e.id === hit.entryId);
                  if (!matchedEntry) return null;
                  return (
                    <button
                      key={`${hit.entryId}_${hit.pageIndex}_${idx}`}
                      data-hit-key={`${hit.entryId}_${hit.pageIndex}`}
                      type="button"
                      onClick={() => {
                        playKaonaSound('open');
                        onReopenLibraryEntry(matchedEntry, hit.pageIndex);
                      }}
                      data-kaona-survol="hover"
                      className="w-full rounded-xl border border-white/10 bg-black/40 hover:border-[var(--k-accent)]/50 hover:bg-white/[0.05] p-2.5 flex items-center gap-2.5 text-start transition cursor-pointer"
                    >
                      {hit.coverDataUrl ? (
                        <img
                          src={hit.coverDataUrl}
                          alt={hit.title}
                          className="h-10 w-8 rounded object-cover border border-white/15 shrink-0 bg-white"
                        />
                      ) : (
                        <div className="h-10 w-8 rounded bg-white/8 border border-white/15 flex items-center justify-center text-[9px] font-mono font-bold text-[var(--k-accent)] shrink-0">
                          {(hit.ext || 'PDF').toUpperCase()}
                        </div>
                      )}
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-2">
                          <span className="text-xs font-semibold text-white truncate">
                            {hit.title}
                          </span>
                          <span data-kaona-nohl className="rounded-full bg-[var(--k-accent)]/20 text-[var(--k-accent)] px-1.5 py-0 text-[9.5px] font-mono font-semibold shrink-0">
                            p.{hit.pageIndex + 1}
                          </span>
                        </div>
                        <p className="text-[10.5px] text-slate-400 line-clamp-1 mt-0.5">
                          {hit.snippet}
                        </p>
                      </div>
                      <ArrowUpRight className="h-3.5 w-3.5 text-[var(--k-accent)] shrink-0" />
                    </button>
                  );
                })
              )}
            </div>
          ) : (
            <>
              {/* Collection Filter Pills + Sort (s14·k1) + Grid/List Toggle (s11·g4) */}
              <div className="flex flex-wrap items-center justify-between gap-2 pb-0.5">
                <div
                  ref={collectionTabsRef}
                  role="radiogroup"
                  className="k-seg k-seg--sm"
                >
                  <span className="k-seg__th" />
                  {COLLECTION_TABS.map((tab) => {
                    const active = activeCollection === tab.id;
                    return (
                      <button
                        key={tab.id}
                        ref={tab.id === 'favorites' ? favoritesTabRef : undefined}
                        type="button"
                        role="radio"
                        aria-checked={active}
                        onClick={() => {
                          playKaonaSound('click');
                          flipWith(libraryContainerRef.current, () => setActiveCollection(tab.id));
                        }}
                        data-kaona-survol="hover"
                      >
                        <span className="k-lab">
                          {t(tab.labelKey)}
                          <span
                            ref={(el) => {
                              countRefs.current[tab.id] = el;
                            }}
                            className="ml-1 tabular-nums opacity-70 empty:hidden"
                            data-collection-count={tab.id}
                          />
                        </span>
                      </button>
                    );
                  })}
                </div>

                <div className="flex items-center gap-1.5 shrink-0">
                  <div ref={sortTabsRef} className="k-seg k-seg--sm" role="group" aria-label={t('lib.sortRecent')}>
                  <span className="k-seg__th" />
                  {(
                    [
                      { id: 'recent', label: t('lib.sortRecent') },
                      { id: 'title', label: t('lib.sortTitle') },
                      { id: 'pages', label: t('lib.sortPages') },
                    ] as const
                  ).map((sortOpt) => {
                    const isCurrent = librarySortBy === sortOpt.id;
                    return (
                      <button
                        key={sortOpt.id}
                        type="button"
                        onClick={() => handleCycleSort(sortOpt.id)}
                        aria-pressed={isCurrent}
                      >
                        <span className="k-lab">{sortOpt.label}</span>
                        {isCurrent && (
                          <ChevronDown
                            className={`h-3 w-3 k-sort-chevron ${
                              librarySortAsc ? 'k-sort-chevron--asc' : ''
                            }`}
                          />
                        )}
                      </button>
                    );
                  })}
                  </div>

                  <div ref={viewTabsRef} className="k-seg k-seg--sm k-seg--icons" role="group">
                    <span className="k-seg__th" />
                    <button
                      type="button"
                      onClick={() => handleToggleViewMode('grid')}
                      title={t('lib.viewGrid')}
                      aria-label={t('lib.viewGrid')}
                      aria-pressed={libraryViewMode === 'grid'}
                    >
                      <LayoutGrid className="h-3 w-3" />
                    </button>
                    <button
                      type="button"
                      onClick={() => handleToggleViewMode('list')}
                      title={t('lib.viewList')}
                      aria-label={t('lib.viewList')}
                      aria-pressed={libraryViewMode === 'list'}
                    >
                      <List className="h-3 w-3" />
                    </button>
                  </div>
                </div>
              </div>

              {/* Compact Cover Grid or List View (s11·g4 FLIP) */}
              {filteredLibrary.length === 0 ? (
                <div className="py-4 text-center text-xs text-slate-400">
                  {t('lib.emptyCollection')}
                </div>
              ) : (
                <div
                  ref={libraryContainerRef}
                  className={
                    libraryViewMode === 'grid'
                      ? 'grid grid-cols-3 sm:grid-cols-4 md:grid-cols-5 lg:grid-cols-6 gap-2.5'
                      : 'flex flex-col gap-1.5'
                  }
                >
                  {filteredLibrary.slice(0, 12).map((entry) => {
                    const isEbook = ['epub', 'fb2', 'cbz'].includes(
                      (entry.ext || '').toLowerCase()
                    );
                    const hasProgress = entry.lastPageIndex > 0 && entry.pageCount > 1;
                    const progressPercent =
                      entry.pageCount > 1
                        ? Math.min(
                            100,
                            Math.round(((entry.lastPageIndex + 1) / entry.pageCount) * 100)
                          )
                        : 100;
                    return (
                      <div
                        key={entry.id}
                        data-entry-id={entry.id}
                        className="group relative rounded-xl border border-white/10 bg-black/35 hover:border-[var(--k-accent)]/55 transition overflow-hidden flex flex-col"
                      >
                        <button
                          type="button"
                          onClick={() => onReopenLibraryEntry(entry, entry.lastPageIndex)}
                          className="relative aspect-[3/4] w-full bg-gradient-to-br from-slate-800 to-slate-950 overflow-hidden flex items-center justify-center text-start cursor-pointer"
                        >
                          {entry.coverDataUrl ? (
                            <img
                              src={entry.coverDataUrl}
                              alt={entry.title}
                              className="h-full w-full object-cover group-hover:scale-[1.03] transition duration-300"
                            />
                          ) : (
                            <div className="p-2 text-center space-y-1">
                              <BookOpen className="h-5 w-5 mx-auto text-[var(--k-accent)]/80" />
                              <div className="text-[10px] font-semibold text-white/90 line-clamp-2">
                                {entry.title}
                              </div>
                            </div>
                          )}

                          <span
                            className={`absolute top-1.5 left-1.5 rounded px-1 py-0.2 text-[8.5px] font-mono font-bold uppercase shadow ${
                              isEbook
                                ? 'bg-indigo-500/90 text-white'
                                : 'bg-black/75 text-[var(--k-accent)] border border-white/15'
                            }`}
                          >
                            {entry.ext || 'PDF'}
                          </span>

                          {hasProgress && (
                            <span className="absolute bottom-1.5 left-1.5 right-1.5 rounded-md bg-black/80 backdrop-blur-md border border-white/15 px-1.5 py-0.5 text-[9px] font-semibold text-white flex items-center justify-between">
                              <Play className="h-2.5 w-2.5 text-[var(--k-accent)] fill-current shrink-0" />
                              <span className="font-mono text-slate-200 truncate">
                                p.{entry.lastPageIndex + 1}/{entry.pageCount}
                              </span>
                            </span>
                          )}
                        </button>

                        <div className="absolute top-1 right-1 flex items-center gap-0.5 opacity-90 sm:opacity-0 sm:group-hover:opacity-100 transition">
                          {onToggleLibraryFavorite && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                const next = !entry.isFavorite;
                                getKaonaMotion()?.like?.(e.currentTarget, next, {
                                  target: next ? favoritesTabRef.current : null,
                                  sound: true,
                                });
                                onToggleLibraryFavorite(entry.id, next);
                              }}
                              aria-pressed={Boolean(entry.isFavorite)}
                              className={`h-5 w-5 rounded-full flex items-center justify-center backdrop-blur-md border ${
                                entry.isFavorite
                                  ? 'bg-black/65 text-[var(--k-accent)] border-[var(--k-accent)]/60'
                                  : 'bg-black/65 text-white/80 border-white/15 hover:text-[var(--k-accent)]'
                              }`}
                              title={t('lib.favorite')}
                              aria-label={t('lib.favorite')}
                            >
                              <Star className={`h-2.5 w-2.5 ${entry.isFavorite ? 'fill-current' : ''}`} />
                            </button>
                          )}
                          {onRemoveLibraryEntry && (
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                const card = (e.currentTarget as HTMLElement).closest('.group') as HTMLElement | null;
                                handleRemoveWithMotion(entry.id, card);
                              }}
                              className="h-5 w-5 rounded-full bg-black/65 text-white/75 hover:text-rose-300 border border-white/15 flex items-center justify-center backdrop-blur-md"
                              title={t('lib.removeFromLibrary')}
                              aria-label={t('lib.removeFromLibrary')}
                            >
                              <X className="h-2.5 w-2.5" />
                            </button>
                          )}
                        </div>

                        <div className="h-0.5 w-full bg-white/8">
                          <div
                            style={{ width: `${Math.max(4, progressPercent)}%` }}
                            className="h-full bg-[var(--k-accent)] transition-all"
                          />
                        </div>
                        <button
                          type="button"
                          onClick={() => onReopenLibraryEntry(entry, entry.lastPageIndex)}
                          className="p-2 text-start cursor-pointer"
                        >
                          <div className="text-[11px] font-semibold text-white truncate">
                            {entry.title || entry.name}
                          </div>
                          <div className="text-[9.5px] text-slate-400 flex items-center justify-between mt-0.5">
                            <span>{entry.pageCount} p.</span>
                            <span>{progressPercent}%</span>
                          </div>
                        </button>
                      </div>
                    );
                  })}
                </div>
              )}
            </>
          )}
        </div>
      )}

      {/* Slim 2-Col (Mobile) / 4-Col (Desktop) Studio Tool Pills */}
      {!hideQuickTools && (
      <div>
        <div className="text-[10.5px] font-semibold uppercase tracking-wider text-[var(--k-dim)] mb-2 px-0.5">
          {t('welcome.quickTools')}
        </div>
        <div className="grid grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 gap-2">
          {studioTools.map((tool) => {
            const Icon = tool.icon;
            return (
              <button
                key={tool.id}
                type="button"
                onClick={tool.onClick}
                title={tool.desc}
                data-kaona-survol="hover"
                data-kaona-son="click"
                className="k-glass-card group px-2.5 py-2 text-start flex items-center gap-2.5 transition hover:border-[rgba(var(--k-accent-rgb),0.55)] hover:bg-white/[0.05] active:bg-white/[0.08] cursor-pointer min-w-0"
              >
                <div className="h-7 w-7 rounded-lg bg-white/[0.04] text-[var(--k-accent)] border border-white/10 group-hover:bg-[rgba(var(--k-accent-rgb),0.15)] flex items-center justify-center shrink-0 transition">
                  <Icon className="h-3.5 w-3.5" />
                </div>
                <div className="min-w-0 flex-1">
                  <div className="text-[11.5px] font-semibold text-white leading-tight line-clamp-2 sm:truncate">
                    {tool.shortTitle}
                  </div>
                  {!desktopShell && (
                    <div className="text-[10px] text-[var(--k-dim)] truncate hidden sm:block">
                      {tool.desc}
                    </div>
                  )}
                </div>
              </button>
            );
          })}
        </div>
      </div>
      )}

      {/* Compact Recent Documents */}
      <div className="k-glass-card p-3 sm:p-3.5">
        <div className="flex items-center justify-between mb-2">
          <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-[var(--k-muted)]">
            <Clock className="h-3.5 w-3.5 text-[var(--k-accent)]" />
            <span>{t('welcome.recentTitle')}</span>
          </div>
          {recentDocs.length > 0 && !recentsCleared && (
            <button
              type="button"
              onClick={() => handleClearRecentsWithMotion(recentListRef.current)}
              className="flex items-center gap-1 text-[10.5px] text-[var(--k-dim)] hover:text-rose-300 transition"
            >
              <Trash2 className="h-3 w-3" />
              <span>{t('welcome.recentClear')}</span>
            </button>
          )}
        </div>

        {recentDocs.length === 0 || recentsCleared ? (
          <div className="py-3 text-center text-xs text-[var(--k-dim)]">
            <span className="hidden sm:inline">{t('welcome.recentEmpty')}</span>
            <span className="sm:hidden">{t('welcome.recentEmptyMobile')}</span>
          </div>
        ) : (
          <div ref={recentListRef} className="divide-y divide-white/6">
            {recentDocs.slice(0, 5).map((item) => {
              const canReopenFromDisk = Boolean(
                item.filePath && window.kaonaDesktop?.readFileFromPath
              );
              const dateLabel = new Date(item.lastOpenedAt).toLocaleDateString(localeBcp47, {
                day: '2-digit',
                month: 'short',
                hour: '2-digit',
                minute: '2-digit',
              });
              return (
                <button
                  key={item.id}
                  type="button"
                  onClick={() => (onSelectRecent ? onSelectRecent(item) : onReopenRecent(item))}
                  onDoubleClick={onSelectRecent ? () => onReopenRecent(item) : undefined}
                  onKeyDown={
                    onSelectRecent
                      ? (e) => {
                          if (e.key === 'Enter') {
                            e.preventDefault();
                            onReopenRecent(item);
                          }
                        }
                      : undefined
                  }
                  aria-pressed={onSelectRecent ? selectedRecentId === item.id : undefined}
                  className={`k-recent w-full py-2 px-1.5 flex items-center justify-between gap-2.5 text-start rounded-lg hover:bg-white/[0.04] transition${
                    selectedRecentId === item.id ? ' is-sel' : ''
                  }`}
                >
                  <div className="flex items-center gap-2.5 min-w-0">
                    <span className="inline-flex h-6 w-8 items-center justify-center rounded bg-white/[0.06] border border-white/10 text-[9.5px] font-mono font-bold uppercase text-[var(--k-accent)] shrink-0">
                      {item.ext || 'PDF'}
                    </span>
                    <div className="min-w-0">
                      <div className="text-xs font-medium text-white truncate">
                        {item.name}
                      </div>
                      <div className="text-[10px] text-[var(--k-dim)] truncate">
                        {item.pageCount} p.
                        {item.sizeBytes ? ` • ${formatBytes(item.sizeBytes)}` : ''}
                      </div>
                    </div>
                  </div>

                  <div className="flex items-center gap-1.5 shrink-0 text-[10px] text-[var(--k-dim)]">
                    <span>{dateLabel}</span>
                    {canReopenFromDisk && (
                      <ArrowUpRight className="h-3 w-3 text-[var(--k-accent)]" />
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        )}
      </div>
    </div>
  );
};
