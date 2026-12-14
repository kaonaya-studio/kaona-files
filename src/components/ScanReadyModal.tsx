import React, { useMemo, useRef, useState } from 'react';
import { CheckCircle2, FileSearch, FolderDown, Loader2, ScanLine, X } from 'lucide-react';
import { useI18n } from '../i18n/I18nContext';
import {
  buildPdfFromScannedPages,
  defaultScanFileName,
  exportPdfWithNativePicker,
  makeScannedPdfSearchable,
  sanitizeScanFileName,
  type ScannedPage,
} from '../utils/documentScanner';

interface ScanReadyModalProps {
  pages: ScannedPage[];
  truncated: boolean;
  onClose: () => void;
  /** Opens the scanned PDF as a new document in Kaona Files. */
  onOpenPdf: (bytes: Uint8Array, fileName: string) => void;
  onNotify: (msg: string) => void;
}

/** Only French and English OCR data are bundled with the app (public/tesseract/lang-data). */
const SCAN_OCR_LANG = 'fra+eng';

export const ScanReadyModal: React.FC<ScanReadyModalProps> = ({ pages, truncated, onClose, onOpenPdf, onNotify }) => {
  const { t } = useI18n();
  const [fileName, setFileName] = useState<string>(() => defaultScanFileName());
  const [withOcr, setWithOcr] = useState<boolean>(false);
  const [busy, setBusy] = useState<null | 'build' | 'ocr' | 'save'>(null);
  const [ocrPercent, setOcrPercent] = useState<number>(0);
  const [savedName, setSavedName] = useState<string>('');
  // The built PDF is kept per OCR choice, so "Save to…" then "Open" does not run the OCR twice
  const builtRef = useRef<{ plain?: Uint8Array; ocr?: Uint8Array }>({});

  const thumbnails = useMemo(
    () => pages.slice(0, 12).map((p, idx) => ({ key: idx, src: `data:image/jpeg;base64,${p.base64}` })),
    [pages]
  );

  const finalName = sanitizeScanFileName(fileName);

  const buildPdf = async (): Promise<Uint8Array> => {
    const cache = builtRef.current;
    if (!cache.plain) {
      setBusy('build');
      cache.plain = await buildPdfFromScannedPages(pages, finalName);
    }
    if (!withOcr) return cache.plain;
    if (!cache.ocr) {
      setBusy('ocr');
      setOcrPercent(0);
      cache.ocr = await makeScannedPdfSearchable(cache.plain, finalName, SCAN_OCR_LANG, (pct) => setOcrPercent(pct));
    }
    return cache.ocr;
  };

  const run = async (action: 'open' | 'save') => {
    if (busy) return;
    try {
      const bytes = await buildPdf();
      if (action === 'open') {
        onOpenPdf(bytes, finalName);
        onClose();
        return;
      }
      setBusy('save');
      const saved = await exportPdfWithNativePicker(bytes, finalName);
      if (saved) {
        setSavedName(finalName);
        onNotify(t('scan.saved'));
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      onNotify(t('scan.failed', { error: message }));
    } finally {
      setBusy(null);
    }
  };

  const statusText =
    busy === 'ocr'
      ? t('scan.ocrProgress', { percent: ocrPercent })
      : busy === 'build'
      ? t('scan.working')
      : busy === 'save'
      ? t('scan.saving')
      : '';

  return (
    <div
      onClick={() => {
        if (!busy) onClose();
      }}
      className="fixed inset-0 z-[85] flex items-end sm:items-center justify-center bg-black/75 backdrop-blur-md p-3 sm:p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        role="dialog"
        aria-modal="true"
        aria-labelledby="kaona-scan-ready-title"
        className="k-glass-modal w-full max-w-lg p-5 space-y-4 border border-white/12 shadow-2xl max-h-[88dvh] overflow-y-auto"
        style={{ marginBottom: 'var(--k-safe-bottom, 0px)' }}
      >
        <div className="flex items-start justify-between gap-3">
          <div className="flex items-center gap-3">
            <div className="h-10 w-10 rounded-xl bg-[rgba(var(--k-accent-rgb),0.14)] border border-[var(--k-accent)]/35 flex items-center justify-center shrink-0">
              <ScanLine className="h-5 w-5 text-[var(--k-accent)]" />
            </div>
            <div>
              <h2 id="kaona-scan-ready-title" className="text-base font-semibold text-white">
                {t('scan.readyTitle')}
              </h2>
              <p className="text-xs text-[var(--k-muted)]">{t('scan.pagesCount', { count: pages.length })}</p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            disabled={Boolean(busy)}
            aria-label={t('scan.cancel')}
            className="p-2 rounded-lg text-white/70 hover:bg-white/10 disabled:opacity-40"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex gap-2 overflow-x-auto no-scrollbar pb-1">
          {thumbnails.map((thumb) => (
            <img
              key={thumb.key}
              src={thumb.src}
              alt=""
              className="h-28 w-auto rounded-lg border border-white/12 bg-white object-contain shrink-0"
            />
          ))}
          {pages.length > thumbnails.length && (
            <div className="h-28 px-3 rounded-lg border border-white/12 flex items-center text-xs text-white/70 shrink-0">
              +{pages.length - thumbnails.length}
            </div>
          )}
        </div>

        {truncated && <p className="text-xs text-amber-300">{t('scan.truncated', { count: pages.length })}</p>}

        <label className="block space-y-1.5">
          <span className="text-xs text-[var(--k-muted)]">{t('scan.fileName')}</span>
          <input
            type="text"
            value={fileName}
            onChange={(e) => {
              setFileName(e.target.value);
              setSavedName('');
              builtRef.current = {}; // the PDF title follows the file name
            }}
            disabled={Boolean(busy)}
            autoCapitalize="sentences"
            className="w-full rounded-xl bg-black/30 border border-white/14 px-3 py-2.5 text-sm text-white outline-none focus:border-[var(--k-accent)]"
          />
        </label>

        <label className="flex items-start gap-3 rounded-xl border border-white/10 bg-white/[0.03] p-3 cursor-pointer">
          <input
            type="checkbox"
            checked={withOcr}
            onChange={(e) => setWithOcr(e.target.checked)}
            disabled={Boolean(busy)}
            className="mt-0.5 h-4 w-4 accent-[var(--k-accent)]"
          />
          <span className="text-sm text-white/90">
            <span className="flex items-center gap-1.5">
              <FileSearch className="h-4 w-4 text-[var(--k-accent)]" />
              {t('scan.ocr')}
            </span>
            <span className="block text-xs text-[var(--k-muted)] mt-0.5">{t('scan.ocrHint')}</span>
          </span>
        </label>

        {statusText && (
          <p className="flex items-center gap-2 text-xs text-white/80" aria-live="polite">
            <Loader2 className="h-3.5 w-3.5 animate-spin" />
            {statusText}
          </p>
        )}
        {savedName && !busy && (
          <p className="flex items-center gap-2 text-xs text-emerald-300" aria-live="polite">
            <CheckCircle2 className="h-3.5 w-3.5" />
            {t('scan.savedAs', { name: savedName })}
          </p>
        )}

        <div className="grid grid-cols-2 gap-2 pt-1">
          <button
            type="button"
            onClick={() => run('save')}
            disabled={Boolean(busy)}
            className="flex items-center justify-center gap-2 rounded-xl border border-white/14 bg-white/[0.06] px-3 py-3 text-sm text-white active:bg-white/10 disabled:opacity-50"
          >
            <FolderDown className="h-4 w-4" />
            {t('scan.saveTo')}
          </button>
          <button
            type="button"
            onClick={() => run('open')}
            disabled={Boolean(busy)}
            className="flex items-center justify-center gap-2 rounded-xl bg-[var(--k-accent)] px-3 py-3 text-sm font-semibold text-white active:opacity-90 disabled:opacity-50"
          >
            {t('scan.open')}
          </button>
        </div>
      </div>
    </div>
  );
};

export default ScanReadyModal;
