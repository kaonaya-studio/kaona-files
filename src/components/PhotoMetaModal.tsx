import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { AlertCircle, CheckCircle2, Image as ImageIcon, Loader2, MapPinOff, X } from 'lucide-react';
import { useI18n } from '../i18n/I18nContext';
import { photoMetaErrorKey, photoMetaString, type PhotoMetaStringKey } from '../i18n/photoMetaStrings';
import type { PhotoMetadataReport } from '../types/pdf';

interface PhotoMetaModalProps {
  /** Photos to inspect (JPEG, PNG, WebP, HEIC), in the explorer's order. */
  paths: string[];
  onClose: () => void;
  /** Called after a run that wrote at least one file (to reload the listing). */
  onDone?: () => void;
  showToast?: (message: string) => void;
}

type Info = { path: string; ok: boolean; report?: PhotoMetadataReport; error?: string };
type Mode = 'location' | 'all';

const PREFS_KEY = 'kaona:photometa';
const baseName = (p: string) => p.split(/[\\/]/).pop() || p;

function loadPrefs(): { mode: Mode; output: 'copy' | 'replace'; keepDate: boolean } {
  try {
    const raw = JSON.parse(localStorage.getItem(PREFS_KEY) || '{}');
    return {
      mode: raw.mode === 'all' ? 'all' : 'location',
      // Replacing originals is never remembered: each session starts on copies.
      output: 'copy',
      keepDate: raw.keepDate !== false,
    };
  } catch {
    return { mode: 'location', output: 'copy', keepDate: true };
  }
}

/** True when cleaning in this mode would remove something from this photo. */
export function hasSomethingToRemove(r: PhotoMetadataReport, mode: Mode, keepDate: boolean): boolean {
  if (r.hasLocation || r.trailer) return true;
  if (mode === 'location') return false;
  return Boolean(r.camera || r.xmp || r.iptc || r.comment || r.other || (!keepDate && r.dateTaken));
}

function formatExifDate(s: string, locale: string): string {
  const m = /^(\d{4}):(\d{2}):(\d{2})[ T](\d{2}):(\d{2})/.exec(s);
  if (!m) return s;
  const d = new Date(Number(m[1]), Number(m[2]) - 1, Number(m[3]), Number(m[4]), Number(m[5]));
  return Number.isNaN(d.getTime()) ? s : new Intl.DateTimeFormat(locale, { dateStyle: 'short', timeStyle: 'short' }).format(d);
}

export const PhotoMetaModal: React.FC<PhotoMetaModalProps> = ({ paths, onClose, onDone, showToast }) => {
  const { language, localeBcp47 } = useI18n();
  const P = useCallback(
    (key: PhotoMetaStringKey, vars?: Record<string, string | number>) => photoMetaString(language, key, vars),
    [language]
  );
  const api = window.kaonaDesktop?.photos;
  const initial = useMemo(loadPrefs, []);
  const [infos, setInfos] = useState<Info[] | null>(null);
  const [mode, setMode] = useState<Mode>(initial.mode);
  const [output, setOutput] = useState<'copy' | 'replace'>(initial.output);
  const [keepDate, setKeepDate] = useState(initial.keepDate);
  const [suffix, setSuffix] = useState<string>(() => (initial.mode === 'all' ? P('suffixAll') : P('suffixLocation')));
  const [suffixEdited, setSuffixEdited] = useState(false);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [results, setResults] = useState<Record<string, { ok: boolean; error?: string }>>({});

  const load = useCallback(async () => {
    if (!api) return;
    setInfos(null);
    setInfos(await api.inspect(paths));
  }, [api, paths]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    try {
      localStorage.setItem(PREFS_KEY, JSON.stringify({ mode, keepDate }));
    } catch {
      // Preferences are a convenience only.
    }
    if (!suffixEdited) setSuffix(mode === 'all' ? P('suffixAll') : P('suffixLocation'));
  }, [mode, keepDate, suffixEdited, P]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !progress) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, progress]);

  const okInfos = useMemo(() => (infos || []).filter((i) => i.ok && i.report), [infos]);
  const targets = useMemo(
    () => okInfos.filter((i) => hasSomethingToRemove(i.report!, mode, keepDate)).map((i) => i.path),
    [okInfos, mode, keepDate]
  );
  const withLocation = okInfos.filter((i) => i.report!.hasLocation).length;
  const suffixInvalid = output === 'copy' && (!suffix.trim() || /[<>:"/\\|?*\u0000-\u001F]/.test(suffix) || /[. ]$/.test(suffix));

  const run = async () => {
    if (!api || targets.length === 0 || suffixInvalid) return;
    setProgress({ done: 0, total: targets.length });
    const unsub = api.onProgress((p) => setProgress(p));
    try {
      const res = await api.clean({ paths: targets, mode, output, suffix, keepDate });
      if (res.canceled) return;
      const map: Record<string, { ok: boolean; error?: string }> = {};
      for (const r of res.results) map[r.path] = { ok: r.ok, error: r.error };
      setResults(map);
      const okCount = res.results.filter((r) => r.ok).length;
      const failCount = res.results.length - okCount;
      showToast?.(failCount ? `${P('done', { count: okCount })} · ${P('failed', { count: failCount })}` : P('done', { count: okCount }));
      if (okCount > 0) onDone?.();
      if (output === 'replace') await load();
    } finally {
      unsub();
      setProgress(null);
    }
  };

  if (!api) return null;

  const badge = (text: string, warn = false) => (
    <span key={text} className={`px-1.5 py-0.5 rounded text-[10px] ${warn ? 'bg-amber-400/15 text-amber-200' : 'bg-white/[0.06] text-white/60'}`}>
      {text}
    </span>
  );

  return createPortal(
    <div className="fixed inset-0 z-[120] bg-black/70 backdrop-blur-sm flex items-center justify-center p-6" role="dialog" aria-modal="true" aria-label={P('title')}>
      <div className="k-glass w-full max-w-[1180px] h-[min(820px,92vh)] rounded-2xl border border-white/10 bg-[#0d1018] flex flex-col overflow-hidden">
        <div className="flex items-center gap-3 px-5 py-3 border-b border-white/8">
          <MapPinOff className="h-4 w-4 text-[var(--k-accent)]" />
          <div className="text-sm font-semibold text-white">{P('title')}</div>
          <div className="text-xs text-white/45">
            {P('items', { count: paths.length })} · {P('onlyFormats')}
            {infos && <span className={withLocation ? 'text-amber-200/90' : ''}> · {P('withLocation', { count: withLocation })}</span>}
          </div>
          <button type="button" onClick={onClose} disabled={Boolean(progress)} className="ml-auto k-btn k-btn k-btn--icon--ghost p-1.5" aria-label={P('close')} title={P('close')}>
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 min-h-0 flex">
          <div className="flex-1 min-w-0 overflow-auto">
            {!infos ? (
              <div className="p-8 text-sm text-white/50 flex items-center gap-2"><Loader2 className="h-4 w-4 animate-spin" />{P('reading')}</div>
            ) : (
              <table className="w-full text-xs">
                <thead className="sticky top-0 bg-[#0d1018] text-white/45 text-start">
                  <tr className="border-b border-white/8">
                    <th className="px-3 py-1.5 font-medium">{P('colFile')}</th>
                    <th className="px-2 py-1.5 font-medium w-[80px]">{P('colLocation')}</th>
                    <th className="px-2 py-1.5 font-medium">{P('colCamera')}</th>
                    <th className="px-2 py-1.5 font-medium w-[150px]">{P('colDate')}</th>
                    <th className="px-2 py-1.5 font-medium">{P('colOther')}</th>
                  </tr>
                </thead>
                <tbody>
                  {infos.map((info) => {
                    const r = info.report;
                    const result = results[info.path];
                    const err = !info.ok ? info.error : result && !result.ok ? result.error : undefined;
                    const others: React.ReactNode[] = [];
                    if (r?.xmp) others.push(badge('XMP'));
                    if (r?.iptc) others.push(badge('IPTC'));
                    if (r?.comment) others.push(badge('Comment'));
                    if (r && r.secondaryImages > 0) others.push(badge(P('secondary', { count: r.secondaryImages })));
                    if (r?.trailer) others.push(badge(P('trailer'), true));
                    return (
                      <tr key={info.path} className="border-b border-white/[0.04]" title={info.path} data-photo={baseName(info.path)}>
                        <td className="px-3 py-1.5 max-w-[260px]">
                          <span className="flex items-center gap-1.5 min-w-0">
                            {err ? (
                              <AlertCircle className="h-3.5 w-3.5 text-amber-300 shrink-0" />
                            ) : result?.ok ? (
                              <CheckCircle2 className="h-3.5 w-3.5 text-emerald-300 shrink-0" />
                            ) : (
                              <ImageIcon className="h-3.5 w-3.5 text-white/40 shrink-0" />
                            )}
                            <span className="truncate text-white/80">{baseName(info.path)}</span>
                          </span>
                          {err && <div className="text-[10px] text-amber-200/80 pl-5 truncate">{P(photoMetaErrorKey(err))}</div>}
                        </td>
                        <td className="px-2 py-1.5">
                          {r?.hasLocation ? <span className="text-amber-200 font-semibold">{P('yes')}</span> : <span className="text-white/30">—</span>}
                        </td>
                        <td className="px-2 py-1.5 max-w-[180px] truncate text-white/65">{r?.camera || ''}</td>
                        <td className="px-2 py-1.5 text-white/65 tabular-nums whitespace-nowrap">{r?.dateTaken ? formatExifDate(r.dateTaken, localeBcp47) : ''}</td>
                        <td className="px-2 py-1.5"><span className="flex flex-wrap gap-1">{others}</span></td>
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>

          <aside className="w-[320px] shrink-0 border-l border-white/8 overflow-y-auto p-4 space-y-4 text-xs">
            <fieldset className="space-y-2">
              <legend className="text-[11px] uppercase tracking-wider text-white/40 pb-1">{P('modeTitle')}</legend>
              {(['location', 'all'] as Mode[]).map((m) => (
                <label key={m} className={`block rounded-xl border p-2.5 cursor-pointer ${mode === m ? 'border-[var(--k-accent)]/60 bg-[rgba(var(--k-accent-rgb),0.08)]' : 'border-white/10'}`}>
                  <span className="flex items-center gap-2 text-white/90 font-semibold">
                    <input type="radio" name="photometa-mode" checked={mode === m} onChange={() => setMode(m)} disabled={Boolean(progress)} />
                    {P(m === 'location' ? 'modeLocation' : 'modeAll')}
                  </span>
                  <span className="block pl-5 pt-1 text-[11px] text-white/50">{P(m === 'location' ? 'modeLocationHelp' : 'modeAllHelp')}</span>
                  {m === 'all' && mode === 'all' && (
                    <span className="flex items-center gap-1.5 pl-5 pt-1.5 text-white/70">
                      <input type="checkbox" checked={keepDate} onChange={(e) => setKeepDate(e.target.checked)} disabled={Boolean(progress)} />
                      {P('keepDate')}
                    </span>
                  )}
                </label>
              ))}
            </fieldset>

            <fieldset className="space-y-2">
              <legend className="text-[11px] uppercase tracking-wider text-white/40 pb-1">{P('outputTitle')}</legend>
              <label className="flex items-center gap-2 text-white/80">
                <input type="radio" name="photometa-output" checked={output === 'copy'} onChange={() => setOutput('copy')} disabled={Boolean(progress)} />
                {P('outputCopy')}
              </label>
              {output === 'copy' && (
                <label className="block pl-5">
                  <span className="text-[11px] text-white/45">{P('suffix')}</span>
                  <input
                    value={suffix}
                    onChange={(e) => {
                      setSuffix(e.target.value);
                      setSuffixEdited(true);
                    }}
                    className={`w-full h-8 rounded-lg bg-black/30 border px-2.5 text-xs text-white focus:outline-none ${suffixInvalid ? 'border-amber-300/70' : 'border-white/10 focus:border-[var(--k-accent)]/50'}`}
                    aria-label={P('suffix')}
                  />
                </label>
              )}
              <label className="flex items-center gap-2 text-white/80">
                <input type="radio" name="photometa-output" checked={output === 'replace'} onChange={() => setOutput('replace')} disabled={Boolean(progress)} />
                {P('outputReplace')}
              </label>
            </fieldset>
          </aside>
        </div>

        <div className="flex items-center gap-3 px-5 py-3 border-t border-white/8 text-xs">
          {progress ? (
            <span className="text-white/60 flex items-center gap-2"><Loader2 className="h-3.5 w-3.5 animate-spin" />{P('running', progress)}</span>
          ) : (
            <span className="text-white/45">{infos && targets.length === 0 ? P('nothing') : ''}</span>
          )}
          <button type="button" className="ml-auto k-btn k-btn--primary py-2 px-4 text-xs" onClick={run} disabled={Boolean(progress) || !infos || targets.length === 0 || suffixInvalid}>
            <MapPinOff className="h-3.5 w-3.5" />
            {P('apply', { count: targets.length })}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
};
