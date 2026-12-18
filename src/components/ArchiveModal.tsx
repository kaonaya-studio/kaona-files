import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { AlertCircle, Archive, File as FileIcon, Folder, Loader2, Lock, X } from 'lucide-react';
import { useI18n } from '../i18n/I18nContext';
import { zipErrorKey, zipString, type ZipStringKey } from '../i18n/zipStrings';
import type { ZipEntryInfo } from '../types/pdf';
import { formatBytes, LIBRARY_OPENABLE_EXT } from '../utils/libraryModel';

type Props =
  | { mode: 'view'; archivePath: string; paths?: undefined; onClose: () => void; onDone?: () => void; onOpenPayload?: (p: unknown) => void; showToast?: (m: string) => void }
  | { mode: 'create'; paths: string[]; archivePath?: undefined; onClose: () => void; onDone?: () => void; onOpenPayload?: undefined; showToast?: (m: string) => void };

const baseName = (p: string) => p.replace(/[\\/]+$/, '').split(/[\\/]/).pop() || p;
const extOf = (n: string) => (n.includes('.') ? n.split('.').pop()!.toLowerCase() : '');

/** Browse a ZIP without extracting (and extract next to it), or create one from the selection. */
export const ArchiveModal: React.FC<Props> = (props) => {
  const { mode, onClose, onDone, showToast } = props;
  const { language, localeBcp47 } = useI18n();
  const Z = useCallback((key: ZipStringKey, vars?: Record<string, string | number>) => zipString(language, key, vars), [language]);
  const api = window.kaonaDesktop?.library;
  const [entries, setEntries] = useState<ZipEntryInfo[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [selected, setSelected] = useState<Set<string>>(new Set());
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [skipped, setSkipped] = useState<Array<{ name: string; error: string }>>([]);
  const defaultName = useMemo(() => {
    if (mode !== 'create') return '';
    return props.paths.length === 1 ? baseName(props.paths[0]).replace(/\.[^.]+$/, '') : baseName(props.paths[0].replace(/[\\/][^\\/]*$/, '')) || 'Archive';
  }, [mode, props.paths]);
  const [name, setName] = useState(defaultName);

  useEffect(() => {
    if (mode !== 'view' || !api) return;
    api.zipList(props.archivePath).then((res) => {
      if (res.ok) setEntries(res.entries || []);
      else setError(res.error || 'failed');
    });
  }, [api, mode, props.archivePath]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !progress) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, progress]);

  const dateFmt = useMemo(() => new Intl.DateTimeFormat(localeBcp47, { dateStyle: 'short', timeStyle: 'short' }), [localeBcp47]);
  const total = useMemo(() => (entries || []).reduce((n, e) => n + e.size, 0), [entries]);

  const runExtract = async (names?: string[]) => {
    if (!api || mode !== 'view') return;
    setProgress({ done: 0, total: names?.length || entries?.length || 0 });
    const off = api.onZipProgress(setProgress);
    try {
      const res = await api.zipExtract(props.archivePath, names);
      if (!res.ok) {
        // 'stopped': the user said no in the confirmation, or canceled before anything was written.
        if (res.error !== 'stopped') showToast?.(Z(zipErrorKey(res.error)));
        return;
      }
      setSkipped(res.skipped || []);
      if (res.stopped) {
        const stoppedMsg = Z('canceled', { count: res.written || 0 });
        showToast?.(res.stopped === 'no-space' ? `${Z('noSpace')} · ${stoppedMsg}` : stoppedMsg);
        onDone?.();
        return;
      }
      const msg = Z('extracted', { folder: baseName(res.target || ''), count: res.written || 0 });
      showToast?.(res.skipped?.length ? `${msg} · ${Z('skipped', { count: res.skipped.length })}` : msg);
      onDone?.();
    } finally {
      off();
      setProgress(null);
    }
  };

  const runCreate = async () => {
    if (!api || mode !== 'create') return;
    setProgress({ done: 0, total: 1 });
    const off = api.onZipProgress(setProgress);
    try {
      const res = await api.zipCreate(props.paths, name);
      if (!res.ok) {
        if (res.error !== 'stopped') setError(res.error === 'EEXIST' ? 'zip-exists' : res.error || 'failed');
        return;
      }
      showToast?.(Z('created', { name: baseName(res.path || '') }));
      onDone?.();
      onClose();
    } finally {
      off();
      setProgress(null);
    }
  };

  const openEntry = async (e: ZipEntryInfo) => {
    if (!api || mode !== 'view' || e.dir || !LIBRARY_OPENABLE_EXT.has(extOf(e.name))) return;
    const payload = await api.zipOpenEntry(props.archivePath, e.name);
    if (payload) {
      props.onOpenPayload?.(payload);
      onClose();
    } else showToast?.(Z('failed'));
  };

  if (!api) return null;
  const progressText = progress ? (mode === 'create' ? Z('creating', { done: formatBytes(progress.done), total: formatBytes(progress.total) }) : `${progress.done} / ${progress.total}`) : '';
  const skippedMap = new Map(skipped.map((s) => [s.name, s.error]));

  return createPortal(
    <div className="fixed inset-0 z-[120] bg-black/70 backdrop-blur-sm flex items-center justify-center p-6" role="dialog" aria-modal="true" aria-label={mode === 'view' ? baseName(props.archivePath) : Z('compress')}>
      <div className={`k-glass w-full ${mode === 'view' ? 'max-w-[980px] h-[min(780px,92vh)]' : 'max-w-[460px]'} rounded-2xl border border-white/10 bg-[#0d1018] flex flex-col overflow-hidden`}>
        <div className="flex items-center gap-3 px-5 py-3 border-b border-white/8">
          <Archive className="h-4 w-4 text-[var(--k-accent)]" />
          <div className="text-sm font-semibold text-white truncate">{mode === 'view' ? baseName(props.archivePath) : Z('compress')}</div>
          {mode === 'view' && entries && (
            <div className="text-xs text-white/45 shrink-0">{Z('entries', { count: entries.length, size: formatBytes(total) })}</div>
          )}
          <button type="button" onClick={onClose} disabled={Boolean(progress)} className="ml-auto k-btn k-btn k-btn--icon--ghost p-1.5" aria-label={Z('close')} title={Z('close')}>
            <X className="h-4 w-4" />
          </button>
        </div>

        {mode === 'create' ? (
          <div className="p-5 space-y-3 text-xs">
            <label className="block">
              <span className="text-white/50">{Z('zipName')}</span>
              <div className="flex items-center gap-2 mt-1">
                <input
                  value={name}
                  autoFocus
                  onChange={(e) => {
                    setName(e.target.value);
                    setError(null);
                  }}
                  onKeyDown={(e) => e.key === 'Enter' && runCreate()}
                  className="flex-1 h-8 rounded-lg bg-black/30 border border-white/10 px-2.5 text-white focus:outline-none focus:border-[var(--k-accent)]/60"
                  data-testid="zip-name"
                />
                <span className="text-white/45">.zip</span>
              </div>
            </label>
            {error && <div className="text-amber-200/90">{error === 'zip-exists' ? Z('zipExists') : Z(zipErrorKey(error))}</div>}
            <div className="flex items-center gap-2">
              {progress && <span className="text-white/60 flex items-center gap-2"><Loader2 className="h-3.5 w-3.5 animate-spin" />{progressText}</span>}
              {progress && (
                <button type="button" className="k-btn k-btn--ghost py-1 px-2 text-xs" onClick={() => api.zipCancel()} data-testid="zip-cancel">
                  {Z('cancel')}
                </button>
              )}
              <button type="button" className="ml-auto k-btn k-btn--primary py-2 px-4 text-xs" onClick={runCreate} disabled={Boolean(progress) || !name.trim()}>
                {Z('create')}
              </button>
            </div>
          </div>
        ) : (
          <>
            <div className="flex-1 min-h-0 overflow-auto">
              {error ? (
                <div className="p-8 text-sm text-amber-200/90 flex items-center gap-2"><AlertCircle className="h-4 w-4" />{Z(zipErrorKey(error))}</div>
              ) : !entries ? (
                <div className="p-8 text-sm text-white/50 flex items-center gap-2"><Loader2 className="h-4 w-4 animate-spin" /></div>
              ) : (
                <table className="w-full text-xs">
                  <thead className="sticky top-0 bg-[#0d1018] text-white/45 text-start">
                    <tr className="border-b border-white/8">
                      <th className="w-8" />
                      <th className="px-2 py-1.5 font-medium">{Z('colName')}</th>
                      <th className="px-2 py-1.5 font-medium text-right w-[90px]">{Z('colSize')}</th>
                      <th className="px-2 py-1.5 font-medium text-right w-[90px]">{Z('colPacked')}</th>
                      <th className="px-2 py-1.5 font-medium w-[140px]">{Z('colModified')}</th>
                    </tr>
                  </thead>
                  <tbody>
                    {entries.map((e) => {
                      const depth = e.name.replace(/[\\/]$/, '').split(/[\\/]/).length - 1;
                      const err = skippedMap.get(e.name) || (e.encrypted ? 'encrypted' : !e.supported ? 'method-unsupported' : '');
                      return (
                        <tr key={e.name} className="border-b border-white/[0.04] hover:bg-white/[0.03]" onDoubleClick={() => openEntry(e)} title={e.name} data-zip-entry={e.name}>
                          <td className="pl-3">
                            <input
                              type="checkbox"
                              checked={selected.has(e.name)}
                              onChange={() =>
                                setSelected((s) => {
                                  const n = new Set(s);
                                  if (n.has(e.name)) n.delete(e.name);
                                  else n.add(e.name);
                                  return n;
                                })
                              }
                              disabled={Boolean(progress)}
                            />
                          </td>
                          <td className="px-2 py-1.5 max-w-0">
                            <span className="flex items-center gap-1.5 min-w-0" style={{ paddingLeft: depth * 14 }}>
                              {e.dir ? <Folder className="h-3.5 w-3.5 text-[var(--k-accent)] shrink-0" /> : e.encrypted ? <Lock className="h-3.5 w-3.5 text-amber-300 shrink-0" /> : <FileIcon className="h-3.5 w-3.5 text-white/45 shrink-0" />}
                              <span className="truncate text-white/80">{baseName(e.name)}</span>
                            </span>
                            {err && <div className="text-[10px] text-amber-200/80 truncate" style={{ paddingLeft: depth * 14 + 20 }}>{Z(zipErrorKey(err))}</div>}
                          </td>
                          <td className="px-2 py-1.5 text-right text-white/55 tabular-nums">{e.dir ? '' : formatBytes(e.size)}</td>
                          <td className="px-2 py-1.5 text-right text-white/40 tabular-nums">{e.dir ? '' : formatBytes(e.compressedSize)}</td>
                          <td className="px-2 py-1.5 text-white/45 tabular-nums">{dateFmt.format(e.mtimeMs)}</td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              )}
            </div>
            <div className="flex items-center gap-3 px-5 py-3 border-t border-white/8 text-xs">
              {progress ? (
                <span className="text-white/60 flex items-center gap-2">
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  {progressText}
                  <button type="button" className="k-btn k-btn--ghost py-1 px-2 text-xs" onClick={() => api.zipCancel()} data-testid="zip-cancel">
                    {Z('cancel')}
                  </button>
                </span>
              ) : (
                <span className="text-white/40">{Z('openHint')}</span>
              )}
              <button type="button" className="ml-auto k-btn k-btn--ghost py-2 px-3 text-xs" onClick={() => runExtract([...selected])} disabled={Boolean(progress) || selected.size === 0 || !entries}>
                {Z('extractSel', { count: selected.size })}
              </button>
              <button type="button" className="k-btn k-btn--primary py-2 px-4 text-xs" onClick={() => runExtract()} disabled={Boolean(progress) || !entries || entries.length === 0}>
                {Z('extractAll')}
              </button>
            </div>
          </>
        )}
      </div>
    </div>,
    document.body
  );
};
