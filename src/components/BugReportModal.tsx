import React, { useState } from 'react';
import { Bug, CheckCircle2, AlertCircle, Send, X } from 'lucide-react';
import { useI18n } from '../i18n/I18nContext';
import { SERVICES } from '../config/services';

export type BugReportCategory = 'bug' | 'crash' | 'ui' | 'performance' | 'other';

interface BugReportModalProps {
  isOpen: boolean;
  onClose: () => void;
  appVersion: string;
  platformLabel?: string;
  diagnosticsSummary?: Record<string, unknown>;
}

// Empty when the relay is not configured: the report is then only kept on this computer.
const BUG_RELAY_ENDPOINT = SERVICES.bugRelay;

export const BugReportModal: React.FC<BugReportModalProps> = ({
  isOpen,
  onClose,
  appVersion,
  platformLabel,
  diagnosticsSummary,
}) => {
  const { t, language } = useI18n();
  const [category, setCategory] = useState<BugReportCategory>('bug');
  const [message, setMessage] = useState('');
  const [contact, setContact] = useState('');
  const [isSending, setIsSending] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [sentSuccess, setSentSuccess] = useState(false);

  if (!isOpen) return null;

  const categories: Array<{ id: BugReportCategory; label: string }> = [
    { id: 'bug', label: t('bugReport.cat.bug') },
    { id: 'crash', label: t('bugReport.cat.crash') },
    { id: 'ui', label: t('bugReport.cat.ui') },
    { id: 'performance', label: t('bugReport.cat.performance') },
    { id: 'other', label: t('bugReport.cat.other') },
  ];

  const trimmedLen = message.trim().length;

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setErrorMsg(null);

    if (trimmedLen < 8 || trimmedLen > 2000) {
      setErrorMsg(t('bugReport.errorMinLength'));
      return;
    }

    setIsSending(true);
    try {
      const payload = {
        app: 'kaona-files',
        version: appVersion || __KAONA_APP_VERSION__,
        platform:
          platformLabel ||
          (typeof navigator !== 'undefined' ? navigator.platform || navigator.userAgent : 'desktop'),
        locale: language,
        category,
        message: message.trim().slice(0, 2000),
        contact: contact.trim().slice(0, 180) || undefined,
        diagnostics: {
          viewport:
            typeof window !== 'undefined' ? `${window.innerWidth}x${window.innerHeight}` : undefined,
          timestamp: new Date().toISOString(),
          ...(diagnosticsSummary || {}),
        },
      };

      if (!BUG_RELAY_ENDPOINT) throw new Error('service not configured');
      const res = await fetch(BUG_RELAY_ENDPOINT, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(payload),
      });

      if (!res.ok) {
        const errData = await res.json().catch(() => null);
        throw new Error(
          (errData && (errData.error || errData.message)) || `HTTP ${res.status}`
        );
      }

      setSentSuccess(true);
      setMessage('');
      setTimeout(() => {
        setSentSuccess(false);
        onClose();
      }, 1700);
    } catch (err) {
      const raw = err instanceof Error ? err.message : '';
      setErrorMsg(raw ? `${t('bugReport.errorNetwork')} (${raw})` : t('bugReport.errorNetwork'));
    } finally {
      setIsSending(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[130] flex items-center justify-center bg-black/90 sm:bg-black/75 backdrop-blur-md px-3 sm:px-4 animate-fade-in"
      style={{
        paddingTop: 'max(16px, calc(var(--k-safe-top, 0px) + 10px))',
        paddingBottom: 'max(16px, calc(var(--k-safe-bottom, 0px) + 10px))',
      }}
      onClick={onClose}
    >
      <div
        className="w-full max-w-lg rounded-2xl border overflow-hidden shadow-2xl flex flex-col max-h-full sm:max-h-[88vh]"
        style={{
          background: 'var(--k-bg-raised)',
          borderColor: 'var(--k-border-strong)',
          color: 'var(--k-fg)',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div
          className="flex items-center justify-between px-5 py-4 border-b shrink-0"
          style={{ borderColor: 'var(--k-border)' }}
        >
          <div className="flex items-center gap-3">
            <div
              className="w-9 h-9 rounded-xl flex items-center justify-center border"
              style={{
                background: 'var(--k-surface-2)',
                borderColor: 'var(--k-border-strong)',
                color: 'var(--k-accent)',
              }}
            >
              <Bug className="w-4 h-4" />
            </div>
            <div>
              <h2 className="text-sm font-semibold tracking-tight">{t('bugReport.title')}</h2>
              <p className="text-[11px]" style={{ color: 'var(--k-fg-muted)' }}>
                {t('bugReport.subtitle')}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="k-btn k-btn--icon-ghost w-8 h-8 rounded-lg flex items-center justify-center"
            title={t('settings.close')}
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Body */}
        <form onSubmit={handleSubmit} className="p-5 space-y-4 overflow-y-auto">
          {sentSuccess ? (
            <div
              className="rounded-xl p-5 border flex flex-col items-center text-center gap-2.5"
              style={{
                background: 'var(--k-accent-soft)',
                borderColor: 'var(--k-accent-border)',
              }}
            >
              <CheckCircle2 className="w-7 h-7" style={{ color: 'var(--k-accent)' }} />
              <p className="text-xs font-medium">{t('bugReport.success')}</p>
            </div>
          ) : (
            <>
              <div>
                <label
                  className="block text-[11px] font-medium mb-2"
                  style={{ color: 'var(--k-fg-muted)' }}
                >
                  {t('bugReport.categoryLabel')}
                </label>
                <div className="flex flex-wrap gap-1.5">
                  {categories.map((cat) => {
                    const active = category === cat.id;
                    return (
                      <button
                        key={cat.id}
                        type="button"
                        onClick={() => setCategory(cat.id)}
                        className="px-2.5 py-1.5 rounded-lg text-[11px] font-medium border transition-all"
                        style={{
                          background: active ? 'var(--k-accent-soft)' : 'var(--k-surface)',
                          borderColor: active ? 'var(--k-accent-border)' : 'var(--k-border)',
                          color: active ? 'var(--k-fg)' : 'var(--k-fg-muted)',
                        }}
                      >
                        {cat.label}
                      </button>
                    );
                  })}
                </div>
              </div>

              <div>
                <div className="flex items-center justify-between mb-1.5">
                  <label
                    className="text-[11px] font-medium"
                    style={{ color: 'var(--k-fg-muted)' }}
                  >
                    {t('bugReport.messageLabel')}
                  </label>
                  <span
                    className="text-[10px] tabular-nums"
                    style={{
                      color:
                        trimmedLen > 0 && trimmedLen < 8
                          ? '#f59e0b'
                          : 'var(--k-fg-subtle)',
                    }}
                  >
                    {trimmedLen} / 2000
                  </span>
                </div>
                <textarea
                  rows={4}
                  maxLength={2000}
                  value={message}
                  onChange={(e) => setMessage(e.target.value)}
                  placeholder={t('bugReport.messagePlaceholder')}
                  className="k-input w-full rounded-xl px-3 py-2.5 text-xs resize-none"
                  autoFocus
                />
              </div>

              <div>
                <label
                  className="block text-[11px] font-medium mb-1.5"
                  style={{ color: 'var(--k-fg-muted)' }}
                >
                  {t('bugReport.contactLabel')}
                </label>
                <input
                  type="text"
                  maxLength={180}
                  value={contact}
                  onChange={(e) => setContact(e.target.value)}
                  placeholder={t('bugReport.contactPlaceholder')}
                  className="k-input w-full rounded-xl px-3 py-2 text-xs"
                />
              </div>

              {errorMsg && (
                <div
                  className="flex items-start gap-2 rounded-xl px-3 py-2.5 text-[11px] border"
                  style={{
                    background: 'rgba(239, 68, 68, 0.09)',
                    borderColor: 'rgba(239, 68, 68, 0.28)',
                    color: '#fca5a5',
                  }}
                >
                  <AlertCircle className="w-3.5 h-3.5 shrink-0 mt-0.5" />
                  <span>{errorMsg}</span>
                </div>
              )}

              <div
                className="flex items-center justify-between pt-2 border-t"
                style={{ borderColor: 'var(--k-border)' }}
              >
                <span className="text-[10px]" style={{ color: 'var(--k-fg-subtle)' }}>
                  Kaona Files v{appVersion} · {language.toUpperCase()}
                </span>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={onClose}
                    className="k-btn px-3 py-1.5 rounded-lg text-xs"
                  >
                    {t('common.cancel')}
                  </button>
                  <button
                    type="submit"
                    disabled={isSending || trimmedLen < 8}
                    className="k-btn-accent px-3.5 py-1.5 rounded-lg text-xs font-medium flex items-center gap-1.5 disabled:opacity-45"
                  >
                    <Send className="w-3.5 h-3.5" />
                    {isSending ? t('bugReport.sending') : t('bugReport.send')}
                  </button>
                </div>
              </div>
            </>
          )}
        </form>
      </div>
    </div>
  );
};
