import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { Loader2, Sparkles, Trash2, X } from 'lucide-react';
import { useI18n } from '../i18n/I18nContext';
import { cleanupCategoryLabel, cleanupString, type CleanupStringKey } from '../i18n/cleanupStrings';
import type { CleanupCategory } from '../types/pdf';
import { formatBytes } from '../utils/libraryModel';

interface CleanupModalProps {
  onClose: () => void;
  showToast?: (message: string) => void;
}

const GROUPS: Array<{ id: CleanupCategory['group']; label: CleanupStringKey }> = [
  { id: 'system', label: 'groupSystem' },
  { id: 'browsers', label: 'groupBrowsers' },
  { id: 'developer', label: 'groupDeveloper' },
];

/** "Free up space": temp files and caches of fixed places, moved to the Recycle Bin. */
export const CleanupModal: React.FC<CleanupModalProps> = ({ onClose, showToast }) => {
  const { language, localeBcp47 } = useI18n();
  const C = useCallback((k: CleanupStringKey, v?: Record<string, string | number>) => cleanupString(language, k, v), [language]);
  const api = window.kaonaDesktop?.library;
  const [cats, setCats] = useState<CleanupCategory[] | null>(null);
  const [chosen, setChosen] = useState<Set<string>>(new Set());
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);

  const scan = useCallback(async () => {
    if (!api) return;
    setCats(null);
    const res = await api.cleanupScan();
    const list = res.categories || [];
    setCats(list);
    setChosen(new Set(list.filter((c) => c.defaultOn && !c.busy && c.items > 0).map((c) => c.id)));
  }, [api]);

  useEffect(() => {
    scan();
  }, [scan]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && !progress && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, progress]);

  const total = useMemo(() => (cats || []).filter((c) => chosen.has(c.id)).reduce((n, c) => n + c.size, 0), [cats, chosen]);

  const run = async () => {
    if (!api || !chosen.size) return;
    setProgress({ done: 0, total: 0 });
    const off = api.onCleanupProgress(setProgress);
    try {
      const res = await api.cleanupRun([...chosen]);
      if (res.canceled) return;
      const moved = res.results.reduce((n, r) => n + r.moved, 0);
      const failed = res.results.reduce((n, r) => n + r.failed, 0);
      showToast?.(failed ? `${C('done', { count: moved })} · ${C('failed', { count: failed })}` : C('done', { count: moved }));
      await scan();
    } finally {
      off();
      setProgress(null);
    }
  };

  if (!api) return null;
  const nf = (n: number) => n.toLocaleString(localeBcp47);

  return createPortal(
    <div className="fixed inset-0 z-[120] bg-black/70 backdrop-blur-sm flex items-center justify-center p-6" role="dialog" aria-modal="true" aria-label={C('title')}>
      <div className="k-glass w-full max-w-[620px] max-h-[90vh] rounded-2xl border border-white/10 bg-[#0d1018] flex flex-col overflow-hidden" data-testid="cleanup-modal">
        <div className="flex items-center gap-3 px-5 py-3 border-b border-white/8">
          <Sparkles className="h-4 w-4 text-[var(--k-accent)]" />
          <div className="text-sm font-semibold text-white">{C('title')}</div>
          <div className="ml-auto flex items-center gap-1">
            {cats && !progress && (
              <button type="button" className="k-btn k-btn--ghost py-1 px-2 text-xs" onClick={scan}>
                {C('rescan')}
              </button>
            )}
            <button type="button" onClick={onClose} disabled={Boolean(progress)} className="k-btn k-btn k-btn--icon--ghost p-1.5" aria-label={C('close')} title={C('close')}>
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {!cats ? (
          <div className="flex items-center justify-center gap-3 py-16 text-sm text-white/60">
            <Loader2 className="h-4 w-4 animate-spin" />
            {C('scanning')}
          </div>
        ) : (
          <div className="flex-1 min-h-0 overflow-y-auto py-2" data-testid="cleanup-list">
            {!cats.some((c) => c.items > 0 || c.tooBig > 0 || c.busy) && <div className="px-5 py-8 text-center text-sm text-white/50">{C('nothing')}</div>}
            {GROUPS.map((g) => {
              const items = cats.filter((c) => c.group === g.id && (c.items > 0 || c.tooBig > 0 || c.busy));
              if (!items.length) return null;
              return (
                <div key={g.id} className="px-5 py-2">
                  <div className="text-[11px] uppercase tracking-wide text-white/40 mb-1">{C(g.label)}</div>
                  {items.map((c) => {
                    const off = c.busy || c.items === 0 || Boolean(progress);
                    return (
                      <label key={c.id} className={`flex items-center gap-3 py-1.5 text-xs ${off ? 'opacity-50' : 'cursor-pointer'}`} data-cleanup-item={c.id}>
                        <input
                          type="checkbox"
                          disabled={off}
                          checked={chosen.has(c.id)}
                          onChange={() =>
                            setChosen((s) => {
                              const n = new Set(s);
                              if (n.has(c.id)) n.delete(c.id);
                              else n.add(c.id);
                              return n;
                            })
                          }
                        />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate text-white/85">{cleanupCategoryLabel(language, c.id)}</span>
                          <span className="block text-[10px] text-white/40">
                            {c.busy ? C('busy') : C('files', { count: nf(c.files) })}
                            {c.tooBig ? ` · ${C('tooBig', { count: nf(c.tooBig) })}` : ''}
                          </span>
                        </span>
                        <span className="tabular-nums text-white/75 w-[80px] text-right">{formatBytes(c.size)}</span>
                      </label>
                    );
                  })}
                </div>
              );
            })}
          </div>
        )}

        <div className="flex items-center gap-3 px-5 py-3 border-t border-white/8 text-xs">
          <span className="text-white/45 flex-1">{progress ? C('running', { done: nf(progress.done), total: nf(progress.total) }) : C('note')}</span>
          <button type="button" className="k-btn k-btn--primary py-2 px-4 text-xs shrink-0" onClick={run} disabled={!cats || !chosen.size || Boolean(progress)} data-testid="cleanup-run">
            {progress ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Trash2 className="h-3.5 w-3.5" />}
            {C('start', { size: formatBytes(total) })}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
};
