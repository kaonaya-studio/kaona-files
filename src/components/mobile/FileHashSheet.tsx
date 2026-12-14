import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Copy, ExternalLink, Fingerprint, Loader2, X } from 'lucide-react';
import { useI18n } from '../../i18n/I18nContext';
import { mobileString, type MobileStringKey } from '../../i18n/mobileStrings';
import { hashLookupUrl, MAX_HASH_BYTES, sha256Hex } from '../../utils/fileHash';
import { formatBytes } from '../../utils/pdfEngine';

interface FileHashSheetProps {
  onClose: () => void;
  showToast?: (message: string) => void;
  /** A file already read (from the Explore tab): its fingerprint is computed right away. */
  initial?: { bytes: Uint8Array; name: string } | null;
}

/**
 * SHA-256 of a file, on the device, with the two lookup pages of the desktop version.
 * The file never leaves the phone: only the fingerprint goes into the page address.
 */
export const FileHashSheet: React.FC<FileHashSheetProps> = ({ onClose, showToast, initial }) => {
  const { language } = useI18n();
  const m = useCallback(
    (key: MobileStringKey, vars?: Record<string, string | number>) => mobileString(language, key, vars),
    [language]
  );
  const inputRef = useRef<HTMLInputElement | null>(null);
  const [name, setName] = useState('');
  const [size, setSize] = useState<number | null>(null);
  const [hash, setHash] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState('');

  const run = useCallback(
    async (fileName: string, byteLength: number, read: () => Promise<ArrayBuffer | Uint8Array>) => {
      setName(fileName);
      setSize(byteLength);
      setHash('');
      setError('');
      if (byteLength > MAX_HASH_BYTES) {
        setError(m('hashTooLarge', { max: formatBytes(MAX_HASH_BYTES) }));
        return;
      }
      setBusy(true);
      try {
        setHash(await sha256Hex(await read()));
      } catch (err) {
        setError(err instanceof Error ? err.message : String(err));
      } finally {
        setBusy(false);
      }
    },
    [m]
  );

  useEffect(() => {
    if (initial) void run(initial.name, initial.bytes.byteLength, async () => initial.bytes);
  }, [initial, run]);

  const copy = async () => {
    try {
      await navigator.clipboard.writeText(hash);
      showToast?.(m('hashCopied'));
    } catch {
      // Clipboard refused: the fingerprint stays selectable on screen
    }
  };

  const vt = hash ? hashLookupUrl('virustotal', hash) : null;
  const ha = hash ? hashLookupUrl('hybrid-analysis', hash) : null;

  return createPortal(
    <div
      className="fixed inset-0 z-[1100] flex items-end sm:items-center justify-center bg-black/70 backdrop-blur-sm"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label={m('hashTitle')}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="k-glass-modal w-full max-w-lg rounded-b-none sm:rounded-b-2xl p-4 space-y-3.5"
        style={{ paddingBottom: 'calc(var(--k-safe-bottom, 0px) + 16px)' }}
      >
        <div className="flex items-center justify-between gap-3">
          <div className="flex items-center gap-2.5 min-w-0">
            <div className="h-9 w-9 rounded-xl bg-[rgba(var(--k-accent-rgb),0.15)] border border-[rgba(var(--k-accent-rgb),0.35)] flex items-center justify-center text-[var(--k-accent)] shrink-0">
              <Fingerprint className="h-4 w-4" />
            </div>
            <h2 className="text-[15px] font-semibold text-white truncate">{m('hashTitle')}</h2>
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

        <p className="text-[12px] text-[var(--k-muted)] leading-snug">{m('hashIntro')}</p>

        <input
          ref={inputRef}
          type="file"
          className="hidden"
          onChange={(e) => {
            const file = e.target.files?.[0];
            e.target.value = '';
            if (file) void run(file.name, file.size, () => file.arrayBuffer());
          }}
        />
        <button
          type="button"
          disabled={busy}
          onClick={() => inputRef.current?.click()}
          className="k-btn k-btn--primary w-full py-2.5 justify-center text-xs font-semibold gap-2"
        >
          {busy ? <Loader2 className="h-4 w-4 animate-spin" /> : <Fingerprint className="h-4 w-4" />}
          <span>{busy ? m('hashComputing') : m('hashPick')}</span>
        </button>

        {name && (
          <div className="k-glass-card p-3 space-y-2">
            <div className="flex items-center justify-between gap-2 text-[12px]">
              <span className="font-medium text-white truncate">{name}</span>
              {size !== null && <span className="text-[var(--k-dim)] shrink-0">{formatBytes(size)}</span>}
            </div>
            {error ? (
              <p className="text-[12px] text-amber-200/90">{error}</p>
            ) : hash ? (
              <>
                <div className="flex items-start gap-2">
                  <code className="flex-1 min-w-0 break-all select-all font-mono text-[11.5px] leading-relaxed text-[var(--k-fg)]">
                    {hash}
                  </code>
                  <button
                    type="button"
                    onClick={() => void copy()}
                    aria-label={m('hashCopy')}
                    className="h-8 w-8 rounded-lg bg-white/[0.05] border border-white/10 flex items-center justify-center text-white/80 shrink-0"
                  >
                    <Copy className="h-3.5 w-3.5" />
                  </button>
                </div>
                <div className="grid grid-cols-1 gap-1.5 pt-1">
                  {vt && (
                    <a href={vt} target="_blank" rel="noopener noreferrer" className="k-btn py-2 justify-center text-xs gap-1.5">
                      <ExternalLink className="h-3.5 w-3.5 text-[var(--k-accent)]" />
                      <span>{m('hashOpenVt')}</span>
                    </a>
                  )}
                  {ha && (
                    <a href={ha} target="_blank" rel="noopener noreferrer" className="k-btn py-2 justify-center text-xs gap-1.5">
                      <ExternalLink className="h-3.5 w-3.5 text-[var(--k-accent)]" />
                      <span>{m('hashOpenHa')}</span>
                    </a>
                  )}
                </div>
                <p className="text-[11px] text-[var(--k-dim)] leading-snug">{m('hashNote')}</p>
              </>
            ) : (
              <div className="flex items-center gap-2 text-[12px] text-[var(--k-dim)]">
                <Loader2 className="h-3.5 w-3.5 animate-spin" />
                {m('hashComputing')}
              </div>
            )}
          </div>
        )}
      </div>
    </div>,
    document.body
  );
};
