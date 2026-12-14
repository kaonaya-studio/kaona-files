import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ChevronRight, File as FileIcon, Folder, FolderOpen, Loader2, PieChart, Trash2, X } from 'lucide-react';
import { useI18n } from '../i18n/I18nContext';
import { diskString, type DiskStringKey } from '../i18n/diskStrings';
import type { DiskUsageItem, DiskUsageLevel } from '../types/pdf';
import { formatBytes } from '../utils/libraryModel';
import { squarify } from '../utils/treemap';

interface DiskMapModalProps {
  dirPath: string;
  onClose: () => void;
  onDone?: () => void;
  showToast?: (message: string) => void;
}

type Largest = Array<{ id: number; size: number; path: string; mtimeMs: number; protected?: boolean }>;

const baseName = (p: string) => p.replace(/[\\/]+$/, '').split(/[\\/]/).pop() || p;
const folderOf = (p: string) => p.replace(/[\\/][^\\/]*$/, '');

/** Disk usage of a folder: a list with bars, a squarified map, and the largest files. */
export const DiskMapModal: React.FC<DiskMapModalProps> = ({ dirPath, onClose, onDone, showToast }) => {
  const { language, localeBcp47 } = useI18n();
  const K = useCallback((key: DiskStringKey, vars?: Record<string, string | number>) => diskString(language, key, vars), [language]);
  const api = window.kaonaDesktop?.library;
  const [progress, setProgress] = useState<{ files: number; bytes: number } | null>(null);
  const [scanning, setScanning] = useState(true);
  const [level, setLevel] = useState<DiskUsageLevel | null>(null);
  const [root, setRoot] = useState<DiskUsageLevel | null>(null);
  const [largest, setLargest] = useState<Largest>([]);
  const scanId = useRef(0);
  const [meta, setMeta] = useState<{ errors: number; seconds: number }>({ errors: 0, seconds: 0 });
  const [tab, setTab] = useState<'folders' | 'largest'>('folders');
  const [marked, setMarked] = useState<Set<string>>(new Set());
  const [trashed, setTrashed] = useState<Set<string>>(new Set());
  const [busy, setBusy] = useState(false);
  const mapRef = useRef<HTMLDivElement>(null);
  const [mapSize, setMapSize] = useState({ w: 0, h: 0 });

  const scan = useCallback(async () => {
    if (!api) return;
    setScanning(true);
    setLevel(null);
    setTrashed(new Set());
    setMarked(new Set());
    const off = api.onUsageProgress(setProgress);
    try {
      const res = await api.usageScan(dirPath);
      if (res.ok && res.level) {
        setLevel(res.level);
        setRoot(res.level);
        setLargest(res.largest || []);
        scanId.current = res.scanId || 0;
        setMeta({ errors: res.errors || 0, seconds: res.seconds || 0 });
      }
    } finally {
      off();
      setScanning(false);
      setProgress(null);
    }
  }, [api, dirPath]);

  useEffect(() => {
    scan();
    return () => {
      api?.usageCancel();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, busy]);

  useEffect(() => {
    const el = mapRef.current;
    if (!el) return;
    const ro = new ResizeObserver(() => setMapSize({ w: el.clientWidth, h: el.clientHeight }));
    ro.observe(el);
    setMapSize({ w: el.clientWidth, h: el.clientHeight });
    return () => ro.disconnect();
  }, [level, tab]);

  const open = async (item: DiskUsageItem) => {
    if (!api || !item.dir || item.id < 0) return;
    const next = await api.usageLevel(item.id);
    if (next) setLevel(next);
  };
  const goTo = async (id: number) => {
    if (!api) return;
    const next = await api.usageLevel(id);
    if (next) setLevel(next);
  };

  const rects = useMemo(() => {
    if (!level || !mapSize.w || !mapSize.h) return [];
    const kids = level.children.filter((c) => c.size > 0);
    return squarify(kids.map((c) => c.size), 0, 0, mapSize.w, mapSize.h).map((r) => ({ ...r, item: kids[r.index] }));
  }, [level, mapSize]);

  const trash = async () => {
    if (!api || !marked.size) return;
    setBusy(true);
    try {
      // Identifiers of this scan, not paths: the main process knows where each one is.
      const ids = largest.filter((f) => marked.has(f.path)).map((f) => f.id);
      const res = await api.usageTrash(scanId.current, ids);
      if (res.canceled) return;
      const ok = res.results.filter((r) => r.ok).map((r) => r.path);
      const failed = res.results.length - ok.length;
      setTrashed((t) => new Set([...t, ...ok]));
      setMarked(new Set());
      showToast?.(failed ? `${K('trashed', { count: ok.length })} · ${K('failed', { count: failed })}` : K('trashed', { count: ok.length }));
      if (ok.length) onDone?.();
    } finally {
      setBusy(false);
    }
  };

  if (!api) return null;
  const nf = (n: number) => n.toLocaleString(localeBcp47);
  const label = (c: DiskUsageItem) => (c.small ? K('smallFiles', { count: nf(c.files) }) : c.name);

  return createPortal(
    <div className="fixed inset-0 z-[120] bg-black/70 backdrop-blur-sm flex items-center justify-center p-6" role="dialog" aria-modal="true" aria-label={K('title')}>
      <div className="k-glass w-full max-w-[1240px] h-[min(860px,94vh)] rounded-2xl border border-white/10 bg-[#0d1018] flex flex-col overflow-hidden">
        <div className="flex items-center gap-3 px-5 py-3 border-b border-white/8">
          <PieChart className="h-4 w-4 text-[var(--k-accent)]" />
          <div className="text-sm font-semibold text-white">{K('title')}</div>
          {root && (
            <div className="text-xs text-white/45 truncate">
              {K('summary', { size: formatBytes(root.node.size), files: nf(root.node.files), dirs: nf(root.node.dirs), seconds: meta.seconds.toFixed(1) })}
              {meta.errors > 0 ? ` · ${K('unreadable', { count: nf(meta.errors) })}` : ''}
            </div>
          )}
          <div className="ml-auto flex items-center gap-1">
            {!scanning && (
              <button type="button" className="k-btn k-btn--ghost py-1 px-2 text-xs" onClick={scan} disabled={busy}>
                {K('rescan')}
              </button>
            )}
            <button type="button" onClick={onClose} disabled={busy} className="k-btn k-btn--ghost p-1.5" aria-label={K('close')} title={K('close')}>
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {scanning ? (
          <div className="flex-1 flex items-center justify-center gap-3 text-sm text-white/60">
            <Loader2 className="h-4 w-4 animate-spin" />
            {K('scanning', { files: nf(progress?.files || 0), size: formatBytes(progress?.bytes || 0) })}
            <button type="button" className="k-btn k-btn--ghost py-1 px-2 text-xs" onClick={() => api.usageCancel()}>
              {K('stop')}
            </button>
          </div>
        ) : level ? (
          <>
            <div className="flex items-center gap-2 px-5 py-2 border-b border-white/8 text-xs">
              <div className="flex items-center gap-1 min-w-0 flex-1 overflow-x-auto" aria-label="breadcrumb">
                {level.crumbs.map((c, i) => (
                  <React.Fragment key={c.id}>
                    {i > 0 && <ChevronRight className="h-3 w-3 text-white/30 shrink-0" />}
                    <button type="button" className={`shrink-0 max-w-[200px] truncate px-1.5 py-0.5 rounded hover:bg-white/10 ${i === level.crumbs.length - 1 ? 'text-white font-semibold' : 'text-white/70'}`} onClick={() => goTo(c.id)} title={c.name}>
                      {c.name}
                    </button>
                  </React.Fragment>
                ))}
              </div>
              <div role="tablist" className="flex items-center gap-1 shrink-0">
                {(['folders', 'largest'] as const).map((t) => (
                  <button key={t} type="button" role="tab" aria-selected={tab === t} onClick={() => setTab(t)} className={`rounded-lg px-2.5 py-1 border ${tab === t ? 'border-[var(--k-accent)]/40 text-white bg-white/[0.06]' : 'border-white/10 text-white/60 hover:text-white'}`}>
                    {K(t === 'folders' ? 'folders' : 'largest')}
                  </button>
                ))}
              </div>
            </div>

            {tab === 'folders' ? (
              <div className="flex-1 min-h-0 flex">
                <div className="w-[46%] min-w-[360px] overflow-y-auto border-r border-white/8" data-testid="usage-list">
                  {level.children.map((c) => {
                    const share = level.node.size ? c.size / level.node.size : 0;
                    return (
                      <div
                        key={`${c.id}-${c.name}`}
                        className={`px-4 py-1.5 text-xs ${c.dir ? 'cursor-pointer hover:bg-white/[0.04]' : ''}`}
                        onClick={() => c.dir && open(c)}
                        data-usage-item={c.small ? '(small)' : c.name}
                      >
                        <div className="flex items-center gap-2">
                          {c.dir ? <Folder className="h-3.5 w-3.5 text-[var(--k-accent)] shrink-0" /> : <FileIcon className="h-3.5 w-3.5 text-white/40 shrink-0" />}
                          <span className={`truncate flex-1 ${c.small ? 'text-white/45 italic' : 'text-white/85'}`}>{label(c)}</span>
                          <span className="tabular-nums text-white/70 w-[78px] text-right">{formatBytes(c.size)}</span>
                          <span className="tabular-nums text-white/45 w-[44px] text-right">{(share * 100).toFixed(share < 0.1 ? 1 : 0)} %</span>
                        </div>
                        <div className="mt-1 h-1 rounded-full bg-white/[0.06] overflow-hidden ml-5">
                          <div className="h-full bg-[var(--k-accent)]/70" style={{ width: `${Math.max(0.5, share * 100)}%` }} />
                        </div>
                      </div>
                    );
                  })}
                </div>
                <div ref={mapRef} className="flex-1 min-w-0 relative m-3" data-testid="usage-map">
                  {rects.map((r) => {
                    const c = r.item;
                    const big = r.w > 70 && r.h > 28;
                    return (
                      <button
                        key={`${c.id}-${c.name}`}
                        type="button"
                        onClick={() => open(c)}
                        title={`${label(c)} · ${formatBytes(c.size)}`}
                        className={`absolute flex items-start justify-start rounded-md border border-[#0d1018] text-left overflow-hidden ${c.dir ? 'bg-[rgba(var(--k-accent-rgb),0.32)] hover:bg-[rgba(var(--k-accent-rgb),0.5)]' : c.small ? 'bg-white/[0.06]' : 'bg-white/[0.14] hover:bg-white/[0.2]'}`}
                        style={{ left: r.x, top: r.y, width: Math.max(0, r.w - 2), height: Math.max(0, r.h - 2) }}
                      >
                        {big && (
                          <span className="block px-1.5 py-1 text-[10px] leading-tight text-white/90">
                            <span className="block truncate font-semibold">{label(c)}</span>
                            <span className="block text-white/60">{formatBytes(c.size)}</span>
                          </span>
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>
            ) : (
              <div className="flex-1 min-h-0 overflow-y-auto" data-testid="usage-largest">
                {largest.map((f) => {
                  const gone = trashed.has(f.path);
                  return (
                    <label key={f.path} className={`flex items-center gap-3 px-5 py-1.5 text-xs ${gone ? 'opacity-40' : 'hover:bg-white/[0.03]'}`} title={f.path}>
                      <input
                        type="checkbox"
                        disabled={gone || busy || f.protected}
                        checked={marked.has(f.path) && !f.protected}
                        onChange={() =>
                          setMarked((m) => {
                            const n = new Set(m);
                            if (n.has(f.path)) n.delete(f.path);
                            else n.add(f.path);
                            return n;
                          })
                        }
                      />
                      <span className="min-w-0 flex-1">
                        <span className={`block truncate text-white/85 ${gone ? 'line-through' : ''}`}>{baseName(f.path)}</span>
                        <span className="block truncate text-[10px] text-white/40">{folderOf(f.path)}</span>
                        {f.protected && <span className="block truncate text-[10px] text-amber-200/80">{K('protected')}</span>}
                      </span>
                      <span className="tabular-nums text-white/75 w-[80px] text-right">{formatBytes(f.size)}</span>
                      <button
                        type="button"
                        className="k-btn k-btn--ghost p-1"
                        onClick={(e) => {
                          e.preventDefault();
                          api.reveal(f.path);
                        }}
                        title={K('reveal')}
                        aria-label={K('reveal')}
                      >
                        <FolderOpen className="h-3.5 w-3.5" />
                      </button>
                    </label>
                  );
                })}
              </div>
            )}

            <div className="flex items-center gap-3 px-5 py-3 border-t border-white/8 text-xs">
              <span className="text-white/40 flex-1">{trashed.size ? K('stale') : ''}</span>
              {tab === 'largest' && (
                <button type="button" className="k-btn k-btn--primary py-2 px-4 text-xs" onClick={trash} disabled={busy || marked.size === 0}>
                  <Trash2 className="h-3.5 w-3.5" />
                  {K('trash', { count: marked.size })}
                </button>
              )}
            </div>
          </>
        ) : null}
      </div>
    </div>,
    document.body
  );
};
