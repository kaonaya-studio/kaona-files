import React, { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { AlertCircle, CaseSensitive, Image as ImageIcon, ListOrdered, Loader2, Music, Save, Tags, Wand2, X } from 'lucide-react';
import { useI18n } from '../i18n/I18nContext';
import { tagString, type TagStringKey } from '../i18n/tagStrings';
import type { AudioTagField, AudioTagInfo } from '../types/pdf';
import {
  TAG_FIELDS,
  buildWriteItems,
  cleanSpaces,
  fieldsFromFilename,
  mergeFields,
  numberTracks,
  titleCase,
  type FieldPatch,
} from '../utils/audioTagModel';

interface TagEditorModalProps {
  /** Files to edit, in the explorer's order (MP3 / FLAC). */
  paths: string[];
  onClose: () => void;
  /** Called after a save that changed at least one file. */
  onSaved?: () => void;
  showToast?: (message: string) => void;
}

const FIELD_LABEL: Record<AudioTagField, TagStringKey> = {
  title: 'title_',
  artist: 'artist',
  album: 'album',
  albumArtist: 'albumArtist',
  year: 'year',
  track: 'track',
  disc: 'disc',
  genre: 'genre',
  composer: 'composer',
  comment: 'comment',
};

const baseName = (p: string) => p.split(/[\\/]/).pop() || p;

type CoverEdit = { kind: 'replace'; data: Uint8Array; url: string } | { kind: 'remove' } | null;

export const TagEditorModal: React.FC<TagEditorModalProps> = ({ paths, onClose, onSaved, showToast }) => {
  const { language } = useI18n();
  const T = useCallback(
    (key: TagStringKey, vars?: Record<string, string | number>) => tagString(language, key, vars),
    [language]
  );
  const api = window.kaonaDesktop?.tags;

  const [infos, setInfos] = useState<AudioTagInfo[] | null>(null);
  const [common, setCommon] = useState<FieldPatch>({});
  const [perFile, setPerFile] = useState<Record<string, FieldPatch>>({});
  const [focus, setFocus] = useState<string | null>(paths[0] || null);
  const [focusCover, setFocusCover] = useState<string | null>(null);
  const [coverEdit, setCoverEdit] = useState<CoverEdit>(null);
  const [pattern, setPattern] = useState('%track% - %artist% - %title%');
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const coverInput = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    if (!api) return;
    setInfos(null);
    const res = await api.read(paths);
    setInfos(res);
  }, [api, paths]);

  useEffect(() => {
    load();
  }, [load]);

  useEffect(() => {
    if (!api || !focus) {
      setFocusCover(null);
      return;
    }
    let cancelled = false;
    api.cover(focus).then((url) => {
      if (!cancelled) setFocusCover(url);
    });
    return () => {
      cancelled = true;
    };
  }, [api, focus, infos]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !progress) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, progress]);

  const okInfos = useMemo(() => (infos || []).filter((i) => i.ok), [infos]);
  const merged = useMemo(() => mergeFields(okInfos), [okInfos]);
  const items = useMemo(() => buildWriteItems(okInfos, perFile, common), [okInfos, perFile, common]);
  const pendingCount = coverEdit ? okInfos.length : items.length;

  const shown = (info: AudioTagInfo, f: AudioTagField) =>
    common[f] ?? perFile[info.path]?.[f] ?? info.fields?.[f] ?? '';
  const isPending = (info: AudioTagInfo, f: AudioTagField) =>
    (common[f] !== undefined || perFile[info.path]?.[f] !== undefined) && shown(info, f) !== (info.fields?.[f] ?? '');

  const errorText = (code?: string) => {
    if (!code) return '';
    if (/^(id3v22|id3-version|id3-unsync|id3-frame-flags|not-flac|flac-corrupt|id3-corrupt|bad-encoding)$/.test(code)) return T('errUnsupported');
    if (/^(EBUSY|EPERM|EACCES|EROFS)$/.test(code)) return T('errLocked');
    return T('errGeneric');
  };

  const applyTool = (fn: (info: AudioTagInfo) => FieldPatch | null) => {
    setPerFile((prev) => {
      const next = { ...prev };
      for (const info of okInfos) {
        const patch = fn(info);
        if (patch) next[info.path] = { ...(next[info.path] || {}), ...patch };
      }
      return next;
    });
  };

  const doTitleCase = () =>
    applyTool((info) => {
      const patch: FieldPatch = {};
      for (const f of ['title', 'artist', 'album', 'albumArtist'] as AudioTagField[]) {
        const v = shown(info, f);
        if (v) patch[f] = titleCase(cleanSpaces(v));
      }
      return patch;
    });

  const doNumber = () => {
    const numbered = numberTracks(okInfos.map((i) => i.path));
    applyTool((info) => numbered[info.path] || null);
  };

  const fromNameResults = useMemo(() => {
    const out: Record<string, FieldPatch | null> = {};
    for (const info of okInfos) out[info.path] = fieldsFromFilename(baseName(info.path), pattern);
    return out;
  }, [okInfos, pattern]);
  const fromNameMisses = Object.values(fromNameResults).filter((r) => !r).length;
  const doFromName = () => applyTool((info) => fromNameResults[info.path]);

  const onPickCover = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const data = new Uint8Array(await file.arrayBuffer());
    setCoverEdit({ kind: 'replace', data, url: URL.createObjectURL(file) });
  };

  const discard = () => {
    setCommon({});
    setPerFile({});
    setCoverEdit(null);
    setErrors({});
  };

  const save = async () => {
    if (!api || !infos) return;
    const byPath = new Map(items.map((i) => [i.path, i.fields]));
    const writeItems = okInfos
      .filter((i) => byPath.has(i.path) || coverEdit)
      .map((i) => ({
        path: i.path,
        patch: {
          fields: byPath.get(i.path) || {},
          ...(coverEdit ? { cover: coverEdit.kind === 'remove' ? null : { data: coverEdit.data } } : {}),
        },
      }));
    if (writeItems.length === 0) {
      showToast?.(T('nothing'));
      return;
    }
    setProgress({ done: 0, total: writeItems.length });
    const unsub = api.onProgress((p) => setProgress(p));
    try {
      const res = await api.write(writeItems);
      if (res.canceled) return;
      const failed: Record<string, string> = {};
      for (const r of res.results) if (!r.ok) failed[r.path] = errorText(r.error);
      setErrors(failed);
      const okCount = res.results.filter((r) => r.ok).length;
      const failCount = res.results.length - okCount;
      showToast?.(failCount ? `${T('saved', { count: okCount })} · ${T('failed', { count: failCount })}` : T('saved', { count: okCount }));
      setCommon({});
      setPerFile({});
      setCoverEdit(null);
      if (okCount > 0) onSaved?.();
      await load();
    } finally {
      unsub();
      setProgress(null);
    }
  };

  if (!api) return null;

  const coverPreview = coverEdit?.kind === 'replace' ? coverEdit.url : coverEdit?.kind === 'remove' ? null : focusCover;

  return createPortal(
    <div className="fixed inset-0 z-[120] bg-black/70 backdrop-blur-sm flex items-center justify-center p-6" role="dialog" aria-modal="true" aria-label={T('title')}>
      <div className="k-glass w-full max-w-[1180px] h-[min(820px,92vh)] rounded-2xl border border-white/10 bg-[#0d1018] flex flex-col overflow-hidden">
        {/* Header */}
        <div className="flex items-center gap-3 px-5 py-3 border-b border-white/8">
          <Tags className="h-4 w-4 text-[var(--k-accent)]" />
          <div className="text-sm font-semibold text-white">{T('title')}</div>
          <div className="text-xs text-white/45">{T('files', { count: paths.length })} · {T('onlyFormats')}</div>
          <button type="button" onClick={onClose} disabled={Boolean(progress)} className="ml-auto k-btn k-btn k-btn--icon--ghost p-1.5" aria-label={T('close')} title={T('close')}>
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 min-h-0 flex">
          {/* Files table */}
          <div className="flex-1 min-w-0 overflow-auto">
            {!infos ? (
              <div className="p-8 text-sm text-white/50 flex items-center gap-2"><Loader2 className="h-4 w-4 animate-spin" />{T('reading')}</div>
            ) : (
              <table className="w-full text-xs">
                <thead className="sticky top-0 bg-[#0d1018] text-white/45 text-start">
                  <tr className="border-b border-white/8">
                    <th className="px-3 py-1.5 font-medium">{T('colFile')}</th>
                    <th className="px-2 py-1.5 font-medium w-[64px]">{T('track')}</th>
                    <th className="px-2 py-1.5 font-medium">{T('title_')}</th>
                    <th className="px-2 py-1.5 font-medium">{T('artist')}</th>
                    <th className="px-2 py-1.5 font-medium">{T('album')}</th>
                    <th className="px-2 py-1.5 font-medium w-[52px]">{T('year')}</th>
                  </tr>
                </thead>
                <tbody>
                  {infos.map((info) => {
                    const err = !info.ok ? errorText(info.error) : errors[info.path];
                    return (
                      <tr
                        key={info.path}
                        onClick={() => setFocus(info.path)}
                        className={`border-b border-white/[0.04] cursor-default ${focus === info.path ? 'bg-[rgba(var(--k-accent-rgb),0.14)]' : 'hover:bg-white/[0.03]'}`}
                        title={info.path}
                      >
                        <td className="px-3 py-1.5 max-w-[260px]">
                          <span className="flex items-center gap-1.5 min-w-0">
                            {err ? <AlertCircle className="h-3.5 w-3.5 text-amber-300 shrink-0" /> : <Music className="h-3.5 w-3.5 text-white/40 shrink-0" />}
                            <span className="truncate text-white/80">{baseName(info.path)}</span>
                          </span>
                          {err && <div className="text-[10px] text-amber-200/80 pl-5 truncate">{err}</div>}
                        </td>
                        {(['track', 'title', 'artist', 'album', 'year'] as AudioTagField[]).map((f) => (
                          <td key={f} className={`px-2 py-1.5 max-w-[200px] truncate ${info.ok && isPending(info, f) ? 'text-[var(--k-accent)] italic' : 'text-white/70'}`}>
                            {info.ok ? shown(info, f) : ''}
                          </td>
                        ))}
                      </tr>
                    );
                  })}
                </tbody>
              </table>
            )}
          </div>

          {/* Editor */}
          <aside className="w-[340px] shrink-0 border-l border-white/8 overflow-y-auto p-4 space-y-4">
            <div className="flex gap-3">
              <div className="h-[112px] w-[112px] shrink-0 rounded-xl bg-black/40 border border-white/10 flex items-center justify-center overflow-hidden">
                {coverPreview ? <img src={coverPreview} alt="" className="h-full w-full object-cover" draggable={false} /> : <ImageIcon className="h-8 w-8 text-white/25" />}
              </div>
              <div className="flex flex-col gap-1.5 min-w-0">
                <div className="text-[11px] uppercase tracking-wider text-white/40">{T('cover')}</div>
                <button type="button" className="k-btn k-btn--soft py-1.5 px-2.5 text-xs justify-start" onClick={() => coverInput.current?.click()} disabled={!okInfos.length}>
                  {T('replaceCover')}
                </button>
                <button type="button" className="k-btn k-btn--ghost py-1.5 px-2.5 text-xs justify-start" onClick={() => setCoverEdit({ kind: 'remove' })} disabled={!okInfos.length}>
                  {T('removeCover')}
                </button>
                <div className="text-[10px] text-white/45">
                  {coverEdit?.kind === 'replace' ? T('coverPending') : coverEdit?.kind === 'remove' ? T('coverRemovePending') : !focusCover ? T('noCover') : ''}
                </div>
                <input ref={coverInput} type="file" accept="image/jpeg,image/png" className="hidden" onChange={onPickCover} />
              </div>
            </div>

            <div className="space-y-2">
              {TAG_FIELDS.map((f) => {
                const edited = common[f] !== undefined;
                const value = edited ? common[f]! : merged[f].value;
                return (
                  <label key={f} className="block">
                    <span className="text-[11px] text-white/45">{T(FIELD_LABEL[f])}</span>
                    <div className="relative">
                      <input
                        value={value}
                        placeholder={merged[f].mixed && !edited ? T('mixed') : ''}
                        onChange={(e) => setCommon((c) => ({ ...c, [f]: e.target.value }))}
                        disabled={!okInfos.length || Boolean(progress)}
                        className={`w-full h-8 rounded-lg bg-black/30 border px-2.5 pr-7 text-xs text-white placeholder:text-white/30 focus:outline-none ${
                          edited ? 'border-[var(--k-accent)]/60' : 'border-white/10 focus:border-[var(--k-accent)]/50'
                        }`}
                      />
                      {(value || merged[f].mixed) && (
                        <button
                          type="button"
                          onClick={() => setCommon((c) => ({ ...c, [f]: '' }))}
                          className="absolute right-2 top-1/2 -translate-y-1/2 text-white/35 hover:text-white"
                          title={T('clearField')}
                          aria-label={T('clearField')}
                        >
                          <X className="h-3 w-3" />
                        </button>
                      )}
                    </div>
                  </label>
                );
              })}
            </div>

            <div className="space-y-2 pt-1">
              <div className="text-[11px] uppercase tracking-wider text-white/40">{T('tools')}</div>
              <button type="button" className="k-btn k-btn--ghost w-full justify-start py-1.5 px-2.5 text-xs" onClick={doTitleCase} disabled={!okInfos.length}>
                <CaseSensitive className="h-3.5 w-3.5" />{T('titleCase')}
              </button>
              <button type="button" className="k-btn k-btn--ghost w-full justify-start py-1.5 px-2.5 text-xs" onClick={doNumber} disabled={!okInfos.length}>
                <ListOrdered className="h-3.5 w-3.5" />{T('numberTracks')}
              </button>
              <div className="rounded-lg border border-white/8 p-2 space-y-1.5">
                <div className="text-[11px] text-white/55 flex items-center gap-1.5"><Wand2 className="h-3.5 w-3.5" />{T('fromName')}</div>
                <input
                  value={pattern}
                  onChange={(e) => setPattern(e.target.value)}
                  aria-label={T('pattern')}
                  className="w-full h-8 rounded-lg bg-black/30 border border-white/10 px-2.5 text-xs font-mono text-white focus:outline-none focus:border-[var(--k-accent)]/50"
                />
                <div className="text-[10px] text-white/40 font-mono">%track% %artist% %title% %album% %year% %disc% %genre% %skip%</div>
                {fromNameMisses > 0 && <div className="text-[10px] text-amber-200/80">{T('noMatchName', { count: fromNameMisses })}</div>}
                <button type="button" className="k-btn k-btn--soft w-full justify-center py-1.5 text-xs" onClick={doFromName} disabled={!okInfos.length || fromNameMisses === okInfos.length}>
                  {T('apply')}
                </button>
              </div>
            </div>
          </aside>
        </div>

        {/* Footer */}
        <div className="flex items-center gap-3 px-5 py-3 border-t border-white/8">
          {progress ? (
            <span className="text-xs text-white/60 flex items-center gap-2"><Loader2 className="h-3.5 w-3.5 animate-spin" />{T('saving', progress)}</span>
          ) : (
            <span className="text-xs text-white/45">{pendingCount === 0 ? T('nothing') : ''}</span>
          )}
          <button type="button" className="ml-auto k-btn k-btn--ghost py-2 px-3 text-xs" onClick={discard} disabled={Boolean(progress) || pendingCount === 0}>
            {T('discard')}
          </button>
          <button type="button" className="k-btn k-btn--primary py-2 px-4 text-xs" onClick={save} disabled={Boolean(progress) || pendingCount === 0}>
            <Save className="h-3.5 w-3.5" />{T('save', { count: pendingCount })}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
};
