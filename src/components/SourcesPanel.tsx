import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import {
  ArrowLeft,
  ChevronRight,
  Cloud,
  File as FileIcon,
  FileText,
  Fingerprint,
  Folder,
  FolderPlus,
  HardDrive,
  Image as ImageIcon,
  Loader2,
  MoreHorizontal,
  Plus,
  RefreshCw,
  Search,
  Server,
  Smartphone,
  X,
} from 'lucide-react';
import { Capacitor } from '@capacitor/core';
import { useI18n } from '../i18n/I18nContext';
import { mobileString } from '../i18n/mobileStrings';
import {
  addFolderSource,
  joinSourcePath,
  listFileSources,
  releaseSourceReadCopies,
  removeFileSource,
  type FileSource,
  type SourceEntry,
} from '../sources/folderSources';

/** Where a source folder usually comes from (product names, not translated). */
const PROVIDERS = [
  { name: 'iCloud Drive', Icon: Cloud },
  { name: 'Nextcloud', Icon: Cloud },
  { name: 'Storage Box', Icon: Server },
] as const;

/** On Android the folder picker shows the phone storage, SD cards and DocumentsProviders. */
const IS_ANDROID = (() => {
  try {
    return Capacitor.getPlatform() === 'android';
  } catch {
    return false;
  }
})();

/** Extensions Kaona Files opens (same set as the "Open with" bridge). */
const OPENABLE_EXT = new Set([
  'pdf', 'epub', 'cbz', 'fb2', 'key', 'pptx', 'docx', 'odt', 'xlsx',
  'md', 'markdown', 'mdx', 'html', 'htm', 'csv', 'tsv', 'txt',
  'png', 'jpg', 'jpeg', 'webp',
]);
const IMAGE_EXT = new Set(['png', 'jpg', 'jpeg', 'webp', 'heic', 'gif']);

function extOf(name: string): string {
  const i = name.lastIndexOf('.');
  return i > 0 ? name.slice(i + 1).toLowerCase() : '';
}

function formatSize(bytes?: number): string {
  if (bytes == null) return '';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(0)} KB`;
  if (bytes < 1024 * 1024 * 1024) return `${(bytes / 1024 / 1024).toFixed(1)} MB`;
  return `${(bytes / 1024 / 1024 / 1024).toFixed(2)} GB`;
}

interface SourcesPanelProps {
  /** Opens a file read from a source in Kaona Files (same path as "Open with"). */
  onOpenFile: (bytes: Uint8Array, name: string, ext: string) => Promise<void> | void;
  showToast?: (message: string) => void;
  /** Fingerprint (SHA-256) of a file read from a source; shows a button on each file row. */
  onHashFile?: (bytes: Uint8Array, name: string) => void;
}

/**
 * "Sources" section of the mobile Library: the app's own folder plus folders added from the system
 * picker (iCloud Drive, Nextcloud, an SMB server connected in Files such as the Storage Box), and a
 * full-screen explorer to browse them and open documents.
 */
export const SourcesPanel: React.FC<SourcesPanelProps> = ({ onOpenFile, showToast, onHashFile }) => {
  const { t, localeBcp47: locale, language } = useI18n();
  const providers = useMemo(
    () =>
      IS_ANDROID
        ? [
            { name: mobileString(language, 'providerPhone'), Icon: Smartphone },
            { name: 'Nextcloud', Icon: Cloud },
            { name: 'Google Drive', Icon: Cloud },
          ]
        : PROVIDERS,
    [language]
  );
  const [sources, setSources] = useState<FileSource[]>([]);
  const [loaded, setLoaded] = useState(false);
  const [menuFor, setMenuFor] = useState<string | null>(null);
  const [explorer, setExplorer] = useState<{ source: FileSource; path: string } | null>(null);

  const refreshSources = useCallback(async () => {
    try {
      setSources(await listFileSources());
    } catch (err) {
      showToast?.(t('sources.listFailed', { error: err instanceof Error ? err.message : String(err) }));
    } finally {
      setLoaded(true);
    }
  }, [showToast, t]);

  useEffect(() => {
    void refreshSources();
  }, [refreshSources]);

  const sourceName = useCallback(
    (s: FileSource) =>
      s.info.kind === 'local'
        ? IS_ANDROID
          ? mobileString(language, 'thisDeviceAndroid')
          : t('sources.thisDevice')
        : s.info.name,
    [t, language]
  );

  const handleAdd = async () => {
    try {
      const added = await addFolderSource();
      if (added) {
        await refreshSources();
        setExplorer({ source: added, path: '' });
      }
    } catch (err) {
      showToast?.(err instanceof Error ? err.message : String(err));
    }
  };

  const handleRemove = async (s: FileSource) => {
    setMenuFor(null);
    if (!window.confirm(t('sources.removeConfirm', { name: s.info.name }))) return;
    try {
      await removeFileSource(s.info.id);
      await refreshSources();
    } catch (err) {
      showToast?.(err instanceof Error ? err.message : String(err));
    }
  };

  return (
    <>
      <div className="k-glass-card p-3 sm:p-3.5">
        <div className="flex items-center justify-between mb-2">
          <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-[var(--k-muted)]">
            <HardDrive className="h-3.5 w-3.5 text-[var(--k-accent)]" />
            <span>{t('sources.title')}</span>
          </div>
          <button
            type="button"
            onClick={handleAdd}
            data-kaona-son="click"
            className="flex items-center gap-1 text-[11px] font-medium text-[var(--k-accent)] active:opacity-70"
          >
            <Plus className="h-3.5 w-3.5" />
            <span>{t('sources.add')}</span>
          </button>
        </div>

        <div className="divide-y divide-white/6">
          {sources.map((s) => {
            const Icon = s.info.kind === 'local' ? Smartphone : Folder;
            return (
              <div key={s.info.id} className="relative flex items-center">
                <button
                  type="button"
                  onClick={() => setExplorer({ source: s, path: '' })}
                  data-kaona-son="click"
                  className="flex-1 min-w-0 flex items-center gap-3 py-2.5 text-start active:bg-white/[0.04] rounded-lg"
                >
                  <div className="h-9 w-9 rounded-xl bg-white/[0.05] border border-white/10 flex items-center justify-center shrink-0 text-[var(--k-accent)]">
                    <Icon className="h-4 w-4" />
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="text-[13px] font-semibold text-white truncate">{sourceName(s)}</div>
                    {!s.info.available && (
                      <div className="text-[11px] text-amber-200/90">{t('sources.unavailable')}</div>
                    )}
                  </div>
                  <ChevronRight className="rtl-flip h-4 w-4 text-[var(--k-dim)] shrink-0" />
                </button>
                {s.info.kind !== 'local' && (
                  <button
                    type="button"
                    onClick={() => setMenuFor(menuFor === s.info.id ? null : s.info.id)}
                    aria-label={t('sources.remove')}
                    className="h-9 w-9 ml-1 rounded-full flex items-center justify-center text-[var(--k-dim)] active:bg-white/[0.08] shrink-0"
                  >
                    <MoreHorizontal className="h-4 w-4" />
                  </button>
                )}
                {menuFor === s.info.id && (
                  <div className="absolute right-0 top-11 z-20 k-glass-card p-1 shadow-xl">
                    <button
                      type="button"
                      onClick={() => handleRemove(s)}
                      className="px-3 py-2 text-[12.5px] text-rose-300 whitespace-nowrap rounded-lg active:bg-white/[0.06]"
                    >
                      {t('sources.remove')}
                    </button>
                  </div>
                )}
              </div>
            );
          })}
        </div>

        {/* The places a folder can come from, always in view: iOS cannot list the Files providers, so
            each one opens the same system picker, where the user picks the folder. */}
        <div className="mt-2 pt-2.5 border-t border-white/6">
          <div className="text-[10.5px] font-semibold uppercase tracking-wider text-[var(--k-dim)] mb-1.5">
            {t('sources.addFrom')}
          </div>
          <div className="grid grid-cols-3 gap-1.5">
            {providers.map(({ name, Icon }) => (
              <button
                key={name}
                type="button"
                onClick={handleAdd}
                data-kaona-son="click"
                className="min-w-0 flex flex-col items-center gap-1 rounded-xl border border-white/10 bg-white/[0.03] px-1.5 py-2 active:bg-white/[0.08]"
              >
                <span className="relative text-[var(--k-accent)]">
                  <Icon className="h-4 w-4" />
                  <Plus className="absolute -right-2 -top-1.5 h-2.5 w-2.5" strokeWidth={3} />
                </span>
                <span className="w-full truncate text-center text-[11.5px] font-medium text-white">{name}</span>
              </button>
            ))}
          </div>
        </div>

        {loaded && sources.length <= 1 && (
          <p className="text-[11.5px] text-[var(--k-dim)] leading-snug mt-2">{t('sources.addHint')}</p>
        )}
      </div>

      {/* Portal to <body>: the app's native header lives in its own stacking context and would
          otherwise cover the explorer's top bar on iOS. */}
      {explorer && createPortal(
        <SourceExplorer
          source={explorer.source}
          title={sourceName(explorer.source)}
          initialPath={explorer.path}
          locale={locale}
          onClose={() => setExplorer(null)}
          onOpenFile={onOpenFile}
          showToast={showToast}
          onHashFile={onHashFile}
        />,
        document.body
      )}
    </>
  );
};

interface SourceExplorerProps {
  source: FileSource;
  title: string;
  initialPath: string;
  locale: string;
  onClose: () => void;
  onOpenFile: SourcesPanelProps['onOpenFile'];
  showToast?: (message: string) => void;
  onHashFile?: SourcesPanelProps['onHashFile'];
}

const SourceExplorer: React.FC<SourceExplorerProps> = ({
  source,
  title,
  initialPath,
  locale,
  onClose,
  onOpenFile,
  showToast,
  onHashFile,
}) => {
  const { t, language } = useI18n();
  const [path, setPath] = useState(initialPath);
  const [entries, setEntries] = useState<SourceEntry[]>([]);
  const [truncated, setTruncated] = useState(false);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [query, setQuery] = useState('');
  const [opening, setOpening] = useState<string | null>(null);
  const requestRef = useRef(0);

  const load = useCallback(
    async (target: string) => {
      const req = ++requestRef.current;
      setLoading(true);
      setError('');
      try {
        const res = await source.list(target);
        if (req !== requestRef.current) return;
        setEntries(res.entries);
        setTruncated(res.truncated);
      } catch (err) {
        if (req !== requestRef.current) return;
        setEntries([]);
        setError(err instanceof Error ? err.message : String(err));
      } finally {
        if (req === requestRef.current) setLoading(false);
      }
    },
    [source]
  );

  useEffect(() => {
    setQuery('');
    void load(path);
  }, [load, path]);

  const collator = useMemo(() => new Intl.Collator(locale, { numeric: true, sensitivity: 'base' }), [locale]);
  const visible = useMemo(() => {
    const q = query.trim().toLowerCase();
    return entries
      .filter((e) => !q || e.name.toLowerCase().includes(q))
      .sort((a, b) => (a.isDirectory !== b.isDirectory ? (a.isDirectory ? -1 : 1) : collator.compare(a.name, b.name)));
  }, [entries, query, collator]);

  const crumbs = path ? path.split('/') : [];

  const openEntry = async (entry: SourceEntry) => {
    if (entry.isDirectory) {
      setPath(joinSourcePath(path, entry.name));
      return;
    }
    const ext = extOf(entry.name);
    if (!OPENABLE_EXT.has(ext)) {
      showToast?.(t('sources.unsupported'));
      return;
    }
    if (opening) return;
    setOpening(entry.name);
    try {
      const bytes = await source.read(joinSourcePath(path, entry.name));
      await onOpenFile(bytes, entry.name, ext);
      onClose();
    } catch (err) {
      showToast?.(t('sources.failed', { error: err instanceof Error ? err.message : String(err) }));
    } finally {
      releaseSourceReadCopies();
      setOpening(null);
    }
  };

  const hashEntry = async (entry: SourceEntry) => {
    if (!onHashFile || opening) return;
    setOpening(entry.name);
    try {
      const bytes = await source.read(joinSourcePath(path, entry.name));
      onHashFile(bytes, entry.name);
    } catch (err) {
      showToast?.(t('sources.failed', { error: err instanceof Error ? err.message : String(err) }));
    } finally {
      releaseSourceReadCopies();
      setOpening(null);
    }
  };

  const handleNewFolder = async () => {
    const name = window.prompt(t('sources.newFolderPrompt'));
    if (!name || !name.trim()) return;
    try {
      await source.createFolder(path, name.trim());
      await load(path);
    } catch (err) {
      showToast?.(err instanceof Error ? err.message : String(err));
    }
  };

  const goUp = () => {
    if (!path) {
      onClose();
      return;
    }
    setPath(crumbs.slice(0, -1).join('/'));
  };

  return (
    <div
      className="fixed inset-0 z-[1000] flex flex-col bg-[var(--k-bg,#090b10)]"
      style={{
        paddingTop: 'calc(var(--k-safe-top, 0px) + 6px)',
        paddingBottom: 'var(--k-safe-bottom, 0px)',
      }}
      role="dialog"
      aria-modal="true"
      aria-label={title}
    >
      {/* Header: back + current folder + actions */}
      <div className="flex items-center gap-2 px-3 pb-2 shrink-0">
        <button
          type="button"
          onClick={goUp}
          aria-label={t('sources.back')}
          className="h-9 w-9 rounded-full bg-white/[0.05] border border-white/10 flex items-center justify-center text-white/85 active:bg-white/12 shrink-0"
        >
          <ArrowLeft className="rtl-flip h-4 w-4" />
        </button>
        <div className="min-w-0 flex-1">
          <div className="text-[16px] font-bold tracking-[-0.02em] text-white truncate">
            {crumbs.length ? crumbs[crumbs.length - 1] : title}
          </div>
        </div>
        <button
          type="button"
          onClick={() => load(path)}
          aria-label={t('sources.refresh')}
          className="h-9 w-9 rounded-full flex items-center justify-center text-white/75 active:bg-white/10 shrink-0"
        >
          <RefreshCw className={`h-4 w-4 ${loading ? 'animate-spin' : ''}`} />
        </button>
        <button
          type="button"
          onClick={handleNewFolder}
          aria-label={t('sources.newFolder')}
          className="h-9 w-9 rounded-full flex items-center justify-center text-white/75 active:bg-white/10 shrink-0"
        >
          <FolderPlus className="h-4 w-4" />
        </button>
        <button
          type="button"
          onClick={onClose}
          aria-label={t('scan.cancel')}
          className="h-9 w-9 rounded-full flex items-center justify-center text-white/75 active:bg-white/10 shrink-0"
        >
          <X className="h-4 w-4" />
        </button>
      </div>

      {/* Breadcrumb (only inside a sub-folder: at the root it would repeat the title) */}
      {crumbs.length > 0 && (
      <div className="flex items-center gap-1 px-4 pb-2 text-[11.5px] text-[var(--k-dim)] overflow-x-auto whitespace-nowrap shrink-0">
        <button type="button" onClick={() => setPath('')} className={crumbs.length ? 'active:text-white' : 'text-white font-medium'}>
          {title}
        </button>
        {crumbs.map((c, i) => (
          <React.Fragment key={`${i}-${c}`}>
            <ChevronRight className="rtl-flip h-3 w-3 shrink-0" />
            <button
              type="button"
              onClick={() => setPath(crumbs.slice(0, i + 1).join('/'))}
              className={i === crumbs.length - 1 ? 'text-white font-medium' : 'active:text-white'}
            >
              {c}
            </button>
          </React.Fragment>
        ))}
      </div>
      )}

      {/* Search */}
      <div className="px-3 pb-2 shrink-0">
        <div className="flex items-center gap-2 rounded-xl bg-white/[0.05] border border-white/10 px-3 py-2">
          <Search className="h-3.5 w-3.5 text-[var(--k-dim)] shrink-0" />
          <input
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t('sources.search')}
            className="flex-1 min-w-0 bg-transparent text-[13px] text-white placeholder:text-[var(--k-dim)] outline-none"
          />
        </div>
      </div>

      {/* Entries */}
      <div className="flex-1 min-h-0 overflow-y-auto px-3 pb-4">
        {loading && entries.length === 0 ? (
          <div className="flex items-center justify-center gap-2 py-10 text-[12.5px] text-[var(--k-dim)]">
            <Loader2 className="h-4 w-4 animate-spin" />
            {t('sources.loading')}
          </div>
        ) : error ? (
          <div className="py-10 px-4 text-center text-[12.5px] text-amber-200/90">
            {t('sources.listFailed', { error })}
          </div>
        ) : visible.length === 0 ? (
          <div className="py-10 text-center text-[12.5px] text-[var(--k-dim)]">{t('sources.empty')}</div>
        ) : (
          <div className="k-glass-card divide-y divide-white/6 px-1">
            {visible.map((entry) => {
              const ext = extOf(entry.name);
              const openable = entry.isDirectory || OPENABLE_EXT.has(ext);
              const Icon = entry.isDirectory
                ? Folder
                : IMAGE_EXT.has(ext)
                ? ImageIcon
                : openable
                ? FileText
                : FileIcon;
              const isOpening = opening === entry.name;
              return (
                <div key={entry.name} className="flex items-center">
                <button
                  type="button"
                  onClick={() => openEntry(entry)}
                  disabled={Boolean(opening)}
                  data-kaona-son="click"
                  className={`flex-1 min-w-0 flex items-center gap-3 px-2.5 py-2.5 text-start active:bg-white/[0.05] ${
                    openable ? '' : 'opacity-50'
                  }`}
                >
                  <div
                    className={`h-9 w-9 rounded-xl flex items-center justify-center shrink-0 border ${
                      entry.isDirectory
                        ? 'bg-[rgba(var(--k-accent-rgb),0.14)] border-[rgba(var(--k-accent-rgb),0.3)] text-[var(--k-accent)]'
                        : 'bg-white/[0.04] border-white/10 text-white/80'
                    }`}
                  >
                    {isOpening ? <Loader2 className="h-4 w-4 animate-spin" /> : <Icon className="h-4 w-4" />}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="text-[13px] font-medium text-white truncate">{entry.name}</div>
                    <div className="flex items-center gap-1.5 text-[11px] text-[var(--k-dim)]">
                      {!entry.isDirectory && <span>{formatSize(entry.size)}</span>}
                      {entry.modified && (
                        <span>
                          {!entry.isDirectory && '· '}
                          {new Date(entry.modified).toLocaleDateString(locale)}
                        </span>
                      )}
                      {!entry.downloaded && (
                        <span className="inline-flex items-center gap-0.5">
                          <Cloud className="h-3 w-3" />
                          {t('sources.notDownloaded')}
                        </span>
                      )}
                    </div>
                  </div>
                  {entry.isDirectory && <ChevronRight className="rtl-flip h-4 w-4 text-[var(--k-dim)] shrink-0" />}
                </button>
                {onHashFile && !entry.isDirectory && (
                  <button
                    type="button"
                    onClick={() => void hashEntry(entry)}
                    disabled={Boolean(opening)}
                    aria-label={mobileString(language, 'hashAction')}
                    title={mobileString(language, 'hashAction')}
                    className="h-9 w-9 mr-1 rounded-full flex items-center justify-center text-[var(--k-dim)] active:bg-white/[0.08] shrink-0"
                  >
                    <Fingerprint className="h-4 w-4" />
                  </button>
                )}
                </div>
              );
            })}
          </div>
        )}
        {truncated && <p className="text-center text-[11px] text-[var(--k-dim)] mt-2">{t('sources.truncated')}</p>}
      </div>
    </div>
  );
};
