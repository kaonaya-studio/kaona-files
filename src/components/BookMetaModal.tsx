import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AlertCircle, BookOpen, Image as ImageIcon, Loader2, Save, X } from 'lucide-react';
import { useI18n } from '../i18n/I18nContext';
import { bookString, type BookStringKey } from '../i18n/bookStrings';
import type { BookFields, BookPatch } from '../types/pdf';

interface BookMetaModalProps {
  paths: string[];
  onClose: () => void;
  onSaved?: () => void;
  showToast?: (message: string) => void;
}

type Info = { path: string; ok: boolean; fields?: BookFields; hasCover?: boolean; error?: string };
type FieldKey = keyof BookPatch;

const LIST_FIELDS: FieldKey[] = ['authors', 'subjects'];
// Fields that only make sense one book at a time.
const SINGLE_FIELDS: FieldKey[] = ['title', 'date', 'description', 'seriesIndex'];
const ORDER: Array<{ key: FieldKey; label: BookStringKey; multiline?: boolean }> = [
  { key: 'title', label: 'bookTitle' },
  { key: 'authors', label: 'authors', multiline: true },
  { key: 'series', label: 'series' },
  { key: 'seriesIndex', label: 'seriesIndex' },
  { key: 'publisher', label: 'publisher' },
  { key: 'language', label: 'language' },
  { key: 'date', label: 'date' },
  { key: 'subjects', label: 'subjects', multiline: true },
  { key: 'description', label: 'description', multiline: true },
];

const baseName = (p: string) => p.split(/[\\/]/).pop() || p;
const asText = (v: string | string[] | undefined) => (Array.isArray(v) ? v.join('\n') : v || '');
const toValue = (key: FieldKey, text: string): string | string[] =>
  LIST_FIELDS.includes(key) ? text.split('\n').map((s) => s.trim()).filter(Boolean) : text;

/** EPUB metadata, one book or several at once. */
export const BookMetaModal: React.FC<BookMetaModalProps> = ({ paths, onClose, onSaved, showToast }) => {
  const { language } = useI18n();
  const B = useCallback((key: BookStringKey, vars?: Record<string, string | number>) => bookString(language, key, vars), [language]);
  const api = window.kaonaDesktop?.books;
  const [infos, setInfos] = useState<Info[] | null>(null);
  const [edits, setEdits] = useState<Partial<Record<FieldKey, string>>>({});
  const [cover, setCover] = useState<{ data: Uint8Array; url: string } | null>(null);
  const [coverUrl, setCoverUrl] = useState<string | null>(null);
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const coverInput = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    if (!api) return;
    setInfos(null);
    setInfos(await api.read(paths));
  }, [api, paths]);
  useEffect(() => {
    load();
  }, [load]);

  const ok = useMemo(() => (infos || []).filter((i) => i.ok && i.fields), [infos]);
  const single = ok.length === 1;

  useEffect(() => {
    if (!api || !ok.length) return;
    let cancelled = false;
    api.cover(ok[0].path).then((u) => !cancelled && setCoverUrl(u));
    return () => {
      cancelled = true;
    };
  }, [api, ok]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !progress) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, progress]);

  /** The shared value of a field, or null when the books differ. */
  const shared = (key: FieldKey): string | null => {
    const values = ok.map((i) => asText(i.fields![key as keyof BookFields] as string | string[]));
    return values.every((v) => v === values[0]) ? values[0] ?? '' : null;
  };

  const save = async () => {
    if (!api) return;
    const patch: BookPatch = {};
    for (const [k, text] of Object.entries(edits) as Array<[FieldKey, string]>) (patch as Record<string, unknown>)[k] = toValue(k, text);
    if (!Object.keys(patch).length && !cover) {
      showToast?.(B('nothing'));
      return;
    }
    setProgress({ done: 0, total: ok.length });
    const off = api.onProgress(setProgress);
    try {
      const res = await api.write(ok.map((i) => ({ path: i.path, patch, ...(cover ? { cover: { data: cover.data } } : {}) })));
      if (res.canceled) return;
      const failed: Record<string, string> = {};
      for (const r of res.results) if (!r.ok) failed[r.path] = r.error || 'failed';
      setErrors(failed);
      const okCount = res.results.length - Object.keys(failed).length;
      const n = Object.keys(failed).length;
      showToast?.(n ? `${B('saved', { count: okCount })} · ${B('failed', { count: n })}` : B('saved', { count: okCount }));
      setEdits({});
      setCover(null);
      if (okCount) onSaved?.();
      await load();
    } finally {
      off();
      setProgress(null);
    }
  };

  if (!api) return null;
  const changed = Object.keys(edits).length + (cover ? 1 : 0);

  return createPortal(
    <div className="fixed inset-0 z-[120] bg-black/70 backdrop-blur-sm flex items-center justify-center p-6" role="dialog" aria-modal="true" aria-label={B('title')}>
      <div className="k-glass w-full max-w-[1080px] h-[min(820px,92vh)] rounded-2xl border border-white/10 bg-[#0d1018] flex flex-col overflow-hidden">
        <div className="flex items-center gap-3 px-5 py-3 border-b border-white/8">
          <BookOpen className="h-4 w-4 text-[var(--k-accent)]" />
          <div className="text-sm font-semibold text-white">{B('title')}</div>
          <div className="text-xs text-white/45">{B('books', { count: paths.length })}</div>
          <button type="button" onClick={onClose} disabled={Boolean(progress)} className="ml-auto k-btn k-btn k-btn--icon--ghost p-1.5" aria-label={B('close')} title={B('close')}>
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="flex-1 min-h-0 flex">
          <div className="w-[42%] min-w-[300px] overflow-y-auto border-r border-white/8">
            {!infos ? (
              <div className="p-6 text-sm text-white/50 flex items-center gap-2"><Loader2 className="h-4 w-4 animate-spin" />{B('reading')}</div>
            ) : (
              infos.map((i) => {
                const err = !i.ok ? B('errRead') : errors[i.path];
                return (
                  <div key={i.path} className="px-4 py-2 border-b border-white/[0.04] text-xs" title={i.path} data-book={baseName(i.path)}>
                    <div className="text-white/85 truncate">{i.fields?.title || baseName(i.path)}</div>
                    <div className="text-white/45 truncate">{(i.fields?.authors || []).join(', ')}{i.fields?.series ? ` · ${i.fields.series}${i.fields.seriesIndex ? ` #${i.fields.seriesIndex}` : ''}` : ''}</div>
                    {err && <div className="text-[10px] text-amber-200/85 flex items-center gap-1"><AlertCircle className="h-3 w-3" />{err}</div>}
                  </div>
                );
              })
            )}
          </div>
          <aside className="flex-1 min-w-0 overflow-y-auto p-4 space-y-3 text-xs">
            <div className="flex gap-3 items-start">
              <div className="h-[132px] w-[92px] shrink-0 rounded-lg bg-black/40 border border-white/10 flex items-center justify-center overflow-hidden">
                {cover ? <img src={cover.url} alt="" className="h-full w-full object-cover" /> : coverUrl ? <img src={coverUrl} alt="" className="h-full w-full object-cover" /> : <ImageIcon className="h-6 w-6 text-white/25" />}
              </div>
              <div className="space-y-1.5">
                <div className="text-[11px] uppercase tracking-wider text-white/40">{B('cover')}</div>
                <button type="button" className="k-btn k-btn--soft py-1.5 px-2.5 text-xs" onClick={() => coverInput.current?.click()} disabled={!ok.length || Boolean(progress)}>
                  {B('replaceCover')}
                </button>
                <div className="text-[10px] text-white/45">{cover ? B('coverPending') : !coverUrl ? B('noCover') : ''}</div>
                {!single && ok.length > 1 && <div className="text-[10px] text-white/40 max-w-[260px]">{B('onlyOne')}</div>}
                <input
                  ref={coverInput}
                  type="file"
                  accept="image/jpeg,image/png"
                  className="hidden"
                  onChange={async (e) => {
                    const f = e.target.files?.[0];
                    e.target.value = '';
                    if (f) setCover({ data: new Uint8Array(await f.arrayBuffer()), url: URL.createObjectURL(f) });
                  }}
                />
              </div>
            </div>
            {ORDER.filter((f) => single || !SINGLE_FIELDS.includes(f.key)).map((f) => {
              const sharedValue = ok.length ? shared(f.key) : '';
              const edited = edits[f.key] !== undefined;
              const value = edited ? edits[f.key]! : sharedValue ?? '';
              const props = {
                value,
                placeholder: sharedValue === null && !edited ? B('mixed') : '',
                disabled: !ok.length || Boolean(progress),
                onChange: (e: React.ChangeEvent<HTMLInputElement | HTMLTextAreaElement>) => setEdits((x) => ({ ...x, [f.key]: e.target.value })),
                className: `w-full rounded-lg bg-black/30 border px-2.5 py-1.5 text-xs text-white placeholder:text-white/30 focus:outline-none ${edited ? 'border-[var(--k-accent)]/60' : 'border-white/10 focus:border-[var(--k-accent)]/50'}`,
                'data-field': f.key,
              };
              return (
                <label key={f.key} className="block">
                  <span className="text-[11px] text-white/45">{B(f.label)}</span>
                  {f.multiline ? <textarea rows={f.key === 'description' ? 5 : 3} {...props} /> : <input {...props} />}
                </label>
              );
            })}
          </aside>
        </div>
        <div className="flex items-center gap-3 px-5 py-3 border-t border-white/8 text-xs">
          {progress ? (
            <span className="text-white/60 flex items-center gap-2"><Loader2 className="h-3.5 w-3.5 animate-spin" />{B('saving', progress)}</span>
          ) : (
            <span className="text-white/45">{changed === 0 ? B('nothing') : ''}</span>
          )}
          <button type="button" className="ml-auto k-btn k-btn--primary py-2 px-4 text-xs" onClick={save} disabled={Boolean(progress) || changed === 0 || !ok.length}>
            <Save className="h-3.5 w-3.5" />
            {B('save', { count: ok.length })}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
};
