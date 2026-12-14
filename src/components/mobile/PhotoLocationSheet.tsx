import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { ArrowDownToLine, Check, FolderOpen, Image as ImageIcon, Loader2, MapPinOff, Share2, X } from 'lucide-react';
import { useI18n } from '../../i18n/I18nContext';
import { mobileString, type MobileStringKey } from '../../i18n/mobileStrings';
import {
  cleanupIosMediaCache,
  nativeMediaPlatform,
  pickIosCameraRollMedia,
  pickIosFilesMedia,
  saveIosCompressedToPhotos,
  shareIosCompressedFiles,
  stripPhotoMetadataNative,
  type PhotoPrivacyMode,
} from '../../utils/mediaCompressor';
import { formatBytes } from '../../utils/pdfEngine';

interface PhotoLocationSheetProps {
  onClose: () => void;
  showToast?: (message: string) => void;
}

interface Row {
  id: string;
  name: string;
  thumb?: string;
  inputPath: string;
  status: 'working' | 'done' | 'refused';
  outputPath?: string;
  outputName?: string;
  bytes?: number;
  hadLocation?: boolean;
  error?: string;
  saved?: boolean;
}

/**
 * "Remove photo location" (the phone side of the desktop feature): a copy of each photo without its position,
 * or without any metadata, made natively without re-encoding (ImageIO on iOS, ExifInterface plus a
 * JPEG segment pass on Android). The native side re-reads each copy and refuses it if a position is
 * still there, so a photo is never shown as clean when it is not.
 */
export const PhotoLocationSheet: React.FC<PhotoLocationSheetProps> = ({ onClose, showToast }) => {
  const { language } = useI18n();
  const m = useCallback(
    (key: MobileStringKey, vars?: Record<string, string | number>) => mobileString(language, key, vars),
    [language]
  );
  const isAndroid = nativeMediaPlatform() === 'android';
  const [mode, setMode] = useState<PhotoPrivacyMode>('location');
  const [rows, setRows] = useState<Row[]>([]);
  const [picking, setPicking] = useState(false);
  const pathsRef = useRef<string[]>([]);

  // Copies and outputs live in the plugin's cache folder: cleared when the sheet closes
  useEffect(
    () => () => {
      if (pathsRef.current.length) void cleanupIosMediaCache(pathsRef.current);
    },
    []
  );

  const process = async (source: 'photos' | 'files') => {
    if (picking) return;
    setPicking(true);
    try {
      const picked = source === 'photos' ? await pickIosCameraRollMedia('images') : await pickIosFilesMedia('images');
      const images = picked.filter((p) => p.kind === 'image');
      if (images.length === 0) return;
      const fresh: Row[] = images.map((p) => ({
        id: p.id,
        name: p.fileName,
        thumb: p.thumbnailDataUrl || undefined,
        inputPath: p.localPath,
        status: 'working',
      }));
      pathsRef.current.push(...images.map((p) => p.localPath));
      setRows((prev) => [...fresh, ...prev]);
      for (const row of fresh) {
        try {
          const res = await stripPhotoMetadataNative(row.inputPath, mode);
          pathsRef.current.push(res.outputPath);
          setRows((prev) =>
            prev.map((r) =>
              r.id === row.id
                ? {
                    ...r,
                    status: 'done',
                    outputPath: res.outputPath,
                    outputName: res.outputFileName,
                    bytes: res.compressedBytes,
                    hadLocation: res.hadLocation,
                  }
                : r
            )
          );
        } catch (err) {
          setRows((prev) =>
            prev.map((r) =>
              r.id === row.id ? { ...r, status: 'refused', error: err instanceof Error ? err.message : String(err) } : r
            )
          );
        }
      }
    } catch (err) {
      showToast?.(err instanceof Error ? err.message : String(err));
    } finally {
      setPicking(false);
    }
  };

  const share = async (paths: string[]) => {
    if (paths.length === 0) return;
    try {
      await shareIosCompressedFiles(paths);
    } catch (err) {
      showToast?.(err instanceof Error ? err.message : String(err));
    }
  };

  const save = async (row: Row) => {
    if (!row.outputPath) return;
    try {
      await saveIosCompressedToPhotos(row.outputPath, 'image');
      setRows((prev) => prev.map((r) => (r.id === row.id ? { ...r, saved: true } : r)));
    } catch (err) {
      showToast?.(err instanceof Error ? err.message : String(err));
    }
  };

  const donePaths = rows.filter((r) => r.status === 'done' && r.outputPath).map((r) => r.outputPath!);

  return createPortal(
    <div
      className="fixed inset-0 z-[120] flex items-end sm:items-center justify-center bg-black/70 backdrop-blur-sm"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={m('locTitle')}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="k-glass-modal w-full max-w-lg max-h-[88dvh] rounded-b-none sm:rounded-b-2xl flex flex-col"
        style={{ paddingBottom: 'calc(var(--k-safe-bottom, 0px) + 12px)' }}
      >
        <div className="p-4 pb-3 space-y-3 shrink-0">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="h-9 w-9 rounded-xl bg-[rgba(var(--k-accent-rgb),0.15)] border border-[rgba(var(--k-accent-rgb),0.35)] flex items-center justify-center text-[var(--k-accent)] shrink-0">
                <MapPinOff className="h-4 w-4" />
              </div>
              <h2 className="text-[15px] font-semibold text-white truncate">{m('locTitle')}</h2>
            </div>
            <button
              type="button"
              onClick={onClose}
              aria-label={m('close')}
              className="h-8 w-8 rounded-full bg-white/[0.06] border border-white/10 flex items-center justify-center text-[var(--k-muted)] shrink-0"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <p className="text-[12px] text-[var(--k-muted)] leading-snug">{m('locIntro')}</p>

          <div className="grid grid-cols-2 gap-1.5" role="radiogroup">
            {(
              [
                { id: 'location', title: m('locModeLocation'), sub: m('locModeLocationSub') },
                { id: 'all', title: m('locModeAll'), sub: m('locModeAllSub') },
              ] as const
            ).map((opt) => (
              <button
                key={opt.id}
                type="button"
                role="radio"
                aria-checked={mode === opt.id}
                onClick={() => setMode(opt.id)}
                className={`rounded-xl px-2.5 py-2 text-left border transition ${
                  mode === opt.id
                    ? 'bg-[rgba(var(--k-accent-rgb),0.16)] border-[var(--k-accent)]/55 text-white'
                    : 'bg-white/[0.03] border-white/10 text-[var(--k-muted)]'
                }`}
              >
                <div className="text-[12px] font-semibold">{opt.title}</div>
                <div className="text-[10.5px] opacity-75 leading-snug">{opt.sub}</div>
              </button>
            ))}
          </div>

          <div className="grid grid-cols-2 gap-2">
            <button
              type="button"
              disabled={picking}
              onClick={() => void process('photos')}
              className="k-btn k-btn--primary py-2.5 justify-center text-xs font-semibold gap-2"
            >
              {picking ? <Loader2 className="h-4 w-4 animate-spin" /> : <ImageIcon className="h-4 w-4" />}
              <span className="truncate">{m('locPickPhotos')}</span>
            </button>
            <button
              type="button"
              disabled={picking}
              onClick={() => void process('files')}
              className="k-btn py-2.5 justify-center text-xs font-semibold gap-2"
            >
              <FolderOpen className="h-4 w-4 text-[var(--k-accent)]" />
              <span className="truncate">{m('locPickFiles')}</span>
            </button>
          </div>
          <p className="text-[10.5px] text-[var(--k-dim)] leading-snug">
            {isAndroid ? `${m('locFormatsAndroid')} · ${m('locPickerNoteAndroid')}` : m('locFormatsIos')}
          </p>
        </div>

        {rows.length > 0 && (
          <div className="flex-1 min-h-0 overflow-y-auto px-4 space-y-1.5">
            {rows.map((row) => (
              <div key={row.id} className="k-glass-card p-2 flex items-center gap-2.5">
                <div className="h-11 w-11 rounded-lg bg-black/50 border border-white/10 overflow-hidden flex items-center justify-center shrink-0">
                  {row.thumb ? (
                    <img src={row.thumb} alt="" className="h-full w-full object-cover" />
                  ) : (
                    <ImageIcon className="h-4 w-4 text-[var(--k-dim)]" />
                  )}
                </div>
                <div className="min-w-0 flex-1">
                  <div className="text-[12px] font-medium text-white truncate">{row.outputName || row.name}</div>
                  <div
                    className={`text-[10.5px] leading-snug ${
                      row.status === 'refused'
                        ? 'text-rose-300'
                        : row.status === 'done'
                          ? row.hadLocation
                            ? 'text-emerald-300'
                            : 'text-[var(--k-dim)]'
                          : 'text-[var(--k-accent)]'
                    }`}
                  >
                    {row.status === 'working'
                      ? m('locWorking')
                      : row.status === 'refused'
                        ? m('locRefused', { error: row.error || '' })
                        : `${row.hadLocation ? m('locRemoved') : m('locNone')}${row.bytes ? ` · ${formatBytes(row.bytes)}` : ''}`}
                  </div>
                </div>
                {row.status === 'done' && row.outputPath && (
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => void save(row)}
                      aria-label={isAndroid ? m('saveGallery') : m('save')}
                      className={`h-8 w-8 rounded-lg border flex items-center justify-center ${
                        row.saved
                          ? 'bg-emerald-500/20 border-emerald-400/50 text-emerald-300'
                          : 'bg-white/[0.05] border-white/10 text-white/85'
                      }`}
                    >
                      {row.saved ? <Check className="h-3.5 w-3.5" /> : <ArrowDownToLine className="h-3.5 w-3.5" />}
                    </button>
                    <button
                      type="button"
                      onClick={() => void share([row.outputPath!])}
                      aria-label={m('share')}
                      className="h-8 w-8 rounded-lg bg-[rgba(var(--k-accent-rgb),0.16)] border border-[rgba(var(--k-accent-rgb),0.4)] flex items-center justify-center text-[var(--k-accent)]"
                    >
                      <Share2 className="h-3.5 w-3.5" />
                    </button>
                  </div>
                )}
                {row.status === 'working' && <Loader2 className="h-4 w-4 animate-spin text-[var(--k-accent)] shrink-0" />}
              </div>
            ))}
          </div>
        )}

        {donePaths.length > 1 && (
          <div className="px-4 pt-3 shrink-0">
            <button
              type="button"
              onClick={() => void share(donePaths)}
              className="k-btn w-full py-2.5 justify-center text-xs font-semibold gap-2"
            >
              <Share2 className="h-4 w-4 text-[var(--k-accent)]" />
              <span>{`${m('locShareAll')} (${donePaths.length})`}</span>
            </button>
          </div>
        )}
      </div>
    </div>,
    document.body
  );
};
