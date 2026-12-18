import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { AlertCircle, Copy, FolderOpen, Loader2, Trash2, X } from 'lucide-react';
import { useI18n } from '../i18n/I18nContext';
import { dupString, type DupStringKey } from '../i18n/dupStrings';
import { formatBytes } from '../utils/libraryModel';
import { freedBytes, selectionFor, toggleFile, trashPlan, type DupGroup, type KeepRule } from '../utils/duplicatesModel';

interface DuplicatesModalProps {
  /** Folder scanned with its subfolders. */
  dirPath: string;
  onClose: () => void;
  /** Called after files went to the Recycle Bin (to reload the listing). */
  onDone?: () => void;
  showToast?: (message: string) => void;
}

const baseName = (p: string) => p.split(/[\\/]/).pop() || p;
const folderOf = (p: string) => p.replace(/[\\/][^\\/]*$/, '');

export const DuplicatesModal: React.FC<DuplicatesModalProps> = ({ dirPath, onClose, onDone, showToast }) => {
  const { language, localeBcp47 } = useI18n();
  const D = useCallback(
    (key: DupStringKey, vars?: Record<string, string | number>) => dupString(language, key, vars),
    [language]
  );
  const api = window.kaonaDesktop?.library;
  const [progress, setProgress] = useState<{ phase: 'list' | 'hash'; files: number; hashed?: number; toHash?: number } | null>(null);
  const [scanning, setScanning] = useState(true);
  const [groups, setGroups] = useState<DupGroup[] | null>(null);
  const [scanned, setScanned] = useState(0);
  const [selection, setSelection] = useState<Set<string>>(new Set());
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [busy, setBusy] = useState(false);
  const [refused, setRefused] = useState(false);

  const scan = useCallback(async () => {
    if (!api) return;
    setScanning(true);
    setGroups(null);
    setErrors({});
    const off = api.onDuplicatesProgress(setProgress);
    try {
      const res = await api.duplicates(dirPath);
      if (res.ok && res.groups) {
        setGroups(res.groups);
        setScanned(res.scanned || 0);
        // Nothing is ticked in advance: the user picks a rule ("keep the oldest"…) or ticks files.
        setSelection(new Set());
      } else if (res.error !== 'stopped') {
        setRefused(res.error === 'protected');
        setGroups([]);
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
      api?.cancelDuplicates();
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

  const dateFmt = useMemo(() => new Intl.DateTimeFormat(localeBcp47, { dateStyle: 'short', timeStyle: 'short' }), [localeBcp47]);
  const wasted = useMemo(() => (groups || []).reduce((n, g) => n + g.wasted, 0), [groups]);
  const freed = useMemo(() => freedBytes(groups || [], selection), [groups, selection]);

  const apply = async () => {
    if (!api || !groups) return;
    const plan = trashPlan(groups, selection);
    if (!plan.length) return;
    setBusy(true);
    try {
      const res = await api.trashDuplicates(plan);
      if (res.canceled) return;
      const failed: Record<string, string> = {};
      for (const r of res.results) if (!r.ok) failed[r.path] = r.error || 'failed';
      const okCount = res.results.length - Object.keys(failed).length;
      const moved = new Set(res.results.filter((r) => r.ok).map((r) => r.path));
      // Moved files leave their group; a group with one file left is done.
      setGroups((gs) =>
        (gs || [])
          .map((g) => ({ ...g, files: g.files.filter((f) => !moved.has(f.path)) }))
          .filter((g) => g.files.length > 1)
          .map((g) => ({ ...g, wasted: g.size * (g.files.length - 1) }))
      );
      setSelection((s) => new Set([...s].filter((p) => !moved.has(p) && failed[p] === undefined)));
      setErrors(failed);
      const n = Object.keys(failed).length;
      showToast?.(n ? `${D('done', { count: okCount })} · ${D('failed', { count: n })}` : D('done', { count: okCount }));
      if (okCount) onDone?.();
    } finally {
      setBusy(false);
    }
  };

  if (!api) return null;
  const markedCount = selection.size;

  return createPortal(
    <div className="fixed inset-0 z-[120] bg-black/70 backdrop-blur-sm flex items-center justify-center p-6" role="dialog" aria-modal="true" aria-label={D('title')}>
      <div className="k-glass w-full max-w-[1100px] h-[min(820px,92vh)] rounded-2xl border border-white/10 bg-[#0d1018] flex flex-col overflow-hidden">
        <div className="flex items-center gap-3 px-5 py-3 border-b border-white/8">
          <Copy className="h-4 w-4 text-[var(--k-accent)]" />
          <div className="text-sm font-semibold text-white">{D('title')}</div>
          <div className="text-xs text-white/45 truncate" title={dirPath}>{D('scope', { folder: baseName(dirPath) || dirPath })}</div>
          <button type="button" onClick={onClose} disabled={busy} className="ml-auto k-btn k-btn k-btn--icon--ghost p-1.5" aria-label={D('close')} title={D('close')}>
            <X className="h-4 w-4" />
          </button>
        </div>

        {groups && groups.length > 0 && (
          <div className="flex flex-wrap items-center gap-2 px-5 py-2 border-b border-white/8 text-xs" data-testid="dup-toolbar">
            <span className="text-white/60">
              {D('summary', { groups: groups.length, wasted: formatBytes(wasted), scanned: scanned.toLocaleString(localeBcp47) })}
            </span>
            <span className="flex-1" />
            {(['oldest', 'newest', 'shortest'] as KeepRule[]).map((r) => (
              <button key={r} type="button" className="k-btn k-btn--ghost py-1 px-2 text-xs" onClick={() => setSelection(selectionFor(groups, r))} disabled={busy}>
                {D(r === 'oldest' ? 'keepOldest' : r === 'newest' ? 'keepNewest' : 'keepShortest')}
              </button>
            ))}
            <button type="button" className="k-btn k-btn--ghost py-1 px-2 text-xs" onClick={() => setSelection(new Set())} disabled={busy}>
              {D('clear')}
            </button>
          </div>
        )}

        <div className="flex-1 min-h-0 overflow-y-auto px-5 py-3 space-y-3">
          {scanning && (
            <div className="flex items-center gap-3 text-sm text-white/60 pt-6 justify-center">
              <Loader2 className="h-4 w-4 animate-spin" />
              {progress?.phase === 'hash'
                ? D('hashing', { done: (progress.hashed || 0).toLocaleString(localeBcp47), total: (progress.toHash || 0).toLocaleString(localeBcp47) })
                : D('listing', { count: (progress?.files || 0).toLocaleString(localeBcp47) })}
              <button type="button" className="k-btn k-btn--ghost py-1 px-2 text-xs" onClick={() => api.cancelDuplicates()}>
                {D('stop')}
              </button>
            </div>
          )}
          {!scanning && groups && groups.length === 0 && (
            <div className="text-sm text-white/55 text-center pt-10" data-testid="dup-empty">{D(refused ? 'protected' : 'none')}</div>
          )}
          {!scanning &&
            groups?.map((g) => (
              <div key={g.hash} className="rounded-xl border border-white/10 bg-white/[0.02]" data-dup-group={g.hash.slice(0, 12)}>
                <div className="px-3 py-1.5 text-[11px] text-white/50 border-b border-white/8">
                  {D('copies', { count: g.files.length, size: formatBytes(g.size) })}
                </div>
                {g.files.map((f) => {
                  const marked = selection.has(f.path);
                  const err = errors[f.path];
                  return (
                    <label key={f.path} className={`flex items-center gap-3 px-3 py-1.5 text-xs cursor-pointer ${marked ? 'bg-amber-400/[0.06]' : ''}`} title={f.path}>
                      <input type="checkbox" checked={marked} onChange={() => setSelection((s) => toggleFile(s, g, f.path))} disabled={busy} />
                      <span className="min-w-0 flex-1">
                        <span className="block truncate text-white/85">{baseName(f.path)}</span>
                        <span className="block truncate text-[10px] text-white/40">{folderOf(f.path)}</span>
                        {err && (
                          <span className="flex items-center gap-1 text-[10px] text-amber-200/85">
                            <AlertCircle className="h-3 w-3" />
                            {err === 'changed' ? D('changed') : err === 'protected' ? D('protected') : err}
                          </span>
                        )}
                      </span>
                      <span className="text-white/45 tabular-nums shrink-0">{dateFmt.format(f.mtimeMs)}</span>
                      <span className={`w-[110px] shrink-0 text-right text-[11px] ${marked ? 'text-amber-200' : 'text-emerald-300/80'}`}>
                        {marked ? D('toRecycle') : D('kept')}
                      </span>
                      <button
                        type="button"
                        className="k-btn k-btn k-btn--icon--ghost p-1 shrink-0"
                        onClick={(e) => {
                          e.preventDefault();
                          api.reveal(f.path);
                        }}
                        title={D('reveal')}
                        aria-label={D('reveal')}
                      >
                        <FolderOpen className="h-3.5 w-3.5" />
                      </button>
                    </label>
                  );
                })}
              </div>
            ))}
        </div>

        <div className="flex items-center gap-3 px-5 py-3 border-t border-white/8 text-xs">
          <span className="text-white/45 flex-1">{groups && groups.length > 0 && markedCount === 0 ? D('choose') : D('safety')}</span>
          <button type="button" className="k-btn k-btn--primary py-2 px-4 text-xs" onClick={apply} disabled={busy || scanning || markedCount === 0}>
            {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <Trash2 className="h-3.5 w-3.5" />}
            {D('apply', { count: markedCount })}
            {markedCount > 0 && <span className="opacity-75">· {D('frees', { size: formatBytes(freed) })}</span>}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
};
