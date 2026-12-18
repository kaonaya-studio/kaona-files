import React, { useCallback, useEffect, useState } from 'react';
import { ExternalLink, Loader2, LogIn, LogOut, X } from 'lucide-react';
import { useI18n } from '../i18n/I18nContext';
import { accountString, type AccountStringKey } from '../i18n/accountStrings';
import type { BackgroundPrefs, KaonaAccountState } from '../types/pdf';
import { KaonaToggle } from '../utils/kaonaKit';
import {
  isAdminView,
  readPreviewNonAdmin,
  showsAdminPreviewSwitch,
  writePreviewNonAdmin,
} from '../utils/adminPreview';

const ERROR_KEYS: Record<NonNullable<KaonaAccountState['browserSignInError']>, AccountStringKey> = {
  unavailable: 'errUnavailable',
  rate_limited: 'errRateLimited',
  expired: 'errExpired',
  failed: 'errFailed',
};

const sectionLabel = 'block text-xs font-semibold uppercase tracking-wider text-[var(--k-dim)]';

/**
 * Kaona ID account: sign in with the browser, the code on screen while
 * waiting, sign-out that closes the session on the server. The tokens never reach this window.
 */
export const KaonaAccountSection: React.FC = () => {
  const { language } = useI18n();
  const A = useCallback(
    (key: AccountStringKey, vars?: Record<string, string | number>) => accountString(language, key, vars),
    [language]
  );
  const api = window.kaonaDesktop?.account;
  const [state, setState] = useState<KaonaAccountState | null>(null);
  const [busy, setBusy] = useState(false);
  const [previewNonAdmin, setPreviewNonAdmin] = useState<boolean>(() =>
    readPreviewNonAdmin(typeof localStorage !== 'undefined' ? localStorage : null)
  );

  useEffect(() => {
    if (!api) return;
    let alive = true;
    const off = api.onChange((next) => {
      if (alive) setState(next);
    });
    api
      .getState()
      .then((s) => {
        if (!alive) return;
        setState(s);
        // Opening the account settings is the person's own action: the account's details
        // (admin flag) are asked now, without waiting for the automatic refresh.
        if (s.signedIn) api.refresh().then((r) => alive && setState(r)).catch(() => {});
      })
      .catch(() => {});
    return () => {
      alive = false;
      off();
    };
  }, [api]);

  if (!api || !state || !state.available) return null;

  const run = async (fn: () => Promise<{ state: KaonaAccountState }>) => {
    setBusy(true);
    try {
      const res = await fn();
      setState(res.state);
    } catch {
      // the state event says what happened
    } finally {
      setBusy(false);
    }
  };

  const waiting = state.browserSignIn;
  const name = state.user ? state.user.email || state.user.handle : '';
  const adminView = isAdminView(state.isAdmin, previewNonAdmin);

  return (
    <div className="border-t border-white/10 pt-5 space-y-3">
      <label className={sectionLabel}>{A('accountTitle')}</label>
      <div className="k-glass-card p-4 space-y-3">
        {state.signedIn ? (
          <>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="text-xs font-semibold text-white flex items-center gap-2 min-w-0">
                  <span className="break-all">{A('signedInAs', { name })}</span>
                  {adminView && (
                    <span className="text-[10.5px] font-semibold px-2 py-0.5 rounded-full bg-[rgba(var(--k-accent-rgb),0.2)] text-[var(--k-accent)] border border-[rgba(var(--k-accent-rgb),0.4)] shrink-0">
                      {A('adminBadge')}
                    </span>
                  )}
                </div>
                {!state.persisted && (
                  <div className="text-[11px] text-amber-200/90 mt-1">{A('memoryOnly')}</div>
                )}
              </div>
              <button
                type="button"
                disabled={busy}
                onClick={() => run(() => api.signOut())}
                className="k-btn k-btn--ghost py-1.5 px-3 text-xs"
              >
                {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <LogOut className="h-3.5 w-3.5" />}
                <span>{A('signOut')}</span>
              </button>
            </div>

            {showsAdminPreviewSwitch(state.isAdmin) && (
              <div className="border-t border-white/8 pt-3">
                <label className="flex items-start gap-2.5 text-xs text-white/90 cursor-pointer">
                  <KaonaToggle
                    checked={previewNonAdmin}
                    onChange={(on) => {
                      setPreviewNonAdmin(on);
                      writePreviewNonAdmin(typeof localStorage !== 'undefined' ? localStorage : null, on);
                    }}
                    label={A('previewTitle')}
                    className="mt-0.5"
                  />
                  <div>
                    <div className="font-medium">{A('previewTitle')}</div>
                    <div className="text-[11px] text-[var(--k-dim)]">{A('previewDesc')}</div>
                  </div>
                </label>
              </div>
            )}
          </>
        ) : waiting ? (
          <div className="space-y-3">
            <div className="text-xs font-semibold text-white">{A('waitingTitle')}</div>
            <div className="text-[11px] text-[var(--k-dim)]">{A('waitingCode')}</div>
            <div
              className="font-mono text-2xl font-semibold tracking-[0.25em] text-white select-all"
              dir="ltr"
              aria-live="polite"
            >
              {waiting.code}
            </div>
            {waiting.browserOpened === false && (
              <div className="text-[11px] text-amber-200/90">{A('waitingManual', { page: waiting.page })}</div>
            )}
            <div className="flex flex-wrap items-center gap-2">
              <button
                type="button"
                disabled={busy}
                onClick={() => run(() => api.reopenBrowserSignIn())}
                className="k-btn k-btn--soft py-1.5 px-3 text-xs"
              >
                <ExternalLink className="h-3.5 w-3.5" />
                <span>{A('reopen')}</span>
              </button>
              <button
                type="button"
                onClick={() => run(() => api.cancelBrowserSignIn())}
                className="k-btn k-btn--ghost py-1.5 px-3 text-xs"
              >
                <X className="h-3.5 w-3.5" />
                <span>{A('cancel')}</span>
              </button>
              <Loader2 className="h-3.5 w-3.5 animate-spin text-[var(--k-dim)]" aria-hidden="true" />
            </div>
          </div>
        ) : (
          <div className="space-y-3">
            <div className="text-[11px] text-[var(--k-dim)]">{A('accountDesc')}</div>
            {state.lastSignOut && (
              <div
                className={`text-[11px] ${state.lastSignOut.revoked ? 'text-emerald-300' : 'text-amber-200/90'}`}
              >
                {state.lastSignOut.revoked ? A('signedOutRevoked') : A('signedOutOffline')}
              </div>
            )}
            {state.browserSignInError && (
              <div className="text-[11px] text-amber-200/90">{A(ERROR_KEYS[state.browserSignInError])}</div>
            )}
            <button
              type="button"
              disabled={busy}
              onClick={() => run(() => api.startBrowserSignIn(language))}
              className="k-btn k-btn--primary py-2 px-3.5 text-xs"
            >
              {busy ? <Loader2 className="h-3.5 w-3.5 animate-spin" /> : <LogIn className="h-3.5 w-3.5" />}
              <span>{A('signInBrowser')}</span>
            </button>
          </div>
        )}
      </div>
    </div>
  );
};

/** Start minimized, keep in the background, hide from the Dock / taskbar when minimized. */
export const BackgroundSection: React.FC<{ launchRow?: React.ReactNode }> = ({ launchRow }) => {
  const { language } = useI18n();
  const A = useCallback((key: AccountStringKey) => accountString(language, key), [language]);
  const desktop = window.kaonaDesktop;
  const [prefs, setPrefs] = useState<BackgroundPrefs | null>(null);
  const [platform, setPlatform] = useState<string>('');
  const [supportsBackground, setSupportsBackground] = useState<boolean>(true);

  useEffect(() => {
    if (!desktop?.getBackgroundPrefs) return;
    let alive = true;
    desktop
      .getBackgroundPrefs()
      .then((res) => {
        if (!alive || !res?.ok) return;
        setPrefs(res.prefs);
        setPlatform(res.platform);
        setSupportsBackground(res.supportsBackground !== false);
      })
      .catch(() => {});
    return () => {
      alive = false;
    };
  }, [desktop]);

  if (!desktop?.setBackgroundPrefs || !prefs) return null;

  const update = async (patch: Partial<BackgroundPrefs>) => {
    setPrefs((p) => (p ? { ...p, ...patch } : p));
    try {
      const res = await desktop.setBackgroundPrefs!(patch);
      if (res?.prefs) setPrefs(res.prefs);
    } catch {
      // the next read shows what was kept
    }
  };

  const allRows: Array<{ key: keyof BackgroundPrefs; title: AccountStringKey; desc: AccountStringKey }> = [
    { key: 'startMinimized', title: 'startMinimized', desc: 'startMinimizedDesc' },
    { key: 'closeToBackground', title: 'closeToBackground', desc: 'closeToBackgroundDesc' },
    {
      key: 'hideDockWhenMinimized',
      title: platform === 'darwin' ? 'hideDock' : 'hideTaskbar',
      desc: 'hideDockDesc',
    },
  ];
  // Linux: no hiding without a tray that is sure to show; start minimized stays.
  const rows = supportsBackground ? allRows : allRows.slice(0, 1);

  return (
    <div className="border-t border-white/10 pt-5 space-y-3">
      <label className={sectionLabel}>{A('bgTitle')}</label>
      <div className="k-glass-card p-4 space-y-2.5">
        {launchRow}
        {rows.map((row) => (
          <label key={row.key} className="flex items-start gap-2.5 text-xs text-white/90 cursor-pointer">
            <KaonaToggle
              checked={prefs[row.key]}
              onChange={(on) => update({ [row.key]: on } as Partial<BackgroundPrefs>)}
              label={A(row.title)}
              className="mt-0.5"
            />
            <div>
              <div className="font-medium">{A(row.title)}</div>
              <div className="text-[11px] text-[var(--k-dim)]">{A(row.desc)}</div>
            </div>
          </label>
        ))}
      </div>
    </div>
  );
};
