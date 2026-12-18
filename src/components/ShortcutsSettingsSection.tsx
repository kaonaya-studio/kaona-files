import React, { useSyncExternalStore } from 'react';
import { Keyboard } from 'lucide-react';
import { ShortcutKeys } from './ShortcutKeys';
import { conflictText } from './shell/ShortcutsHost';
import { useI18n } from '../i18n/I18nContext';
import { shortcutString } from '../i18n/shortcutStrings';
import {
  displayCombo,
  getAll,
  getCatalog,
  getGlobalStatus,
  getVersion,
  normaliseCombo,
  openRecorder,
  removeShortcut,
  subscribe,
} from '../core/userShortcuts';

/** Settings > Shortcuts: every shortcut of the app, with a reset on each row. */
export const ShortcutsSettingsSection: React.FC = () => {
  const { language } = useI18n();
  useSyncExternalStore(subscribe, getVersion);
  const tr = (key: Parameters<typeof shortcutString>[1], vars?: Record<string, string>) =>
    shortcutString(language, key, vars);
  const all = getAll();
  const status = getGlobalStatus();
  const rows = getCatalog().filter((c) => c.shortcut || all[c.id]);

  return (
    <div className="border-t border-white/10 pt-5 space-y-3">
      <div className="flex items-center gap-2">
        <Keyboard className="h-4 w-4 text-[var(--k-accent)]" aria-hidden="true" />
        <span className="block text-xs font-semibold uppercase tracking-wider text-[var(--k-dim)]">
          {tr('section')}
        </span>
      </div>
      <p className="text-[11px] text-[var(--k-dim)]">{tr('sectionDesc')}</p>
      <div className="k-glass-card divide-y divide-white/8" data-testid="shortcuts-list">
        {rows.length === 0 && <div className="p-3 text-xs text-[var(--k-dim)]">{tr('empty')}</div>}
        {rows.map((c) => {
          const custom = all[c.id];
          const builtIn = c.shortcut
            ? c.shortcut
                .split(' / ')
                .map((p) => normaliseCombo(p))
                .filter((p): p is string => Boolean(p))
            : [];
          const st = custom?.global ? status[c.id] : undefined;
          return (
            <div key={c.id} className="flex items-center gap-3 px-3.5 py-2.5 text-xs" data-k-cmd={c.id}>
              <button
                type="button"
                className="min-w-0 flex-1 truncate text-start text-white/90 hover:text-white"
                onClick={() => openRecorder(c.id)}
              >
                {c.title}
              </button>
              <div className="flex flex-wrap items-center justify-end gap-2">
                {builtIn.map((b) => (
                  <ShortcutKeys key={b} value={displayCombo(b)} />
                ))}
                {custom && (
                  <>
                    <ShortcutKeys value={displayCombo(custom.combo)} />
                    {custom.global && (
                      <span
                        className={`k-dot-word${st && st !== 'ok' ? ' is-bad' : ''}`}
                        title={st === 'taken' ? tr('taken') : st === 'invalid' ? tr('invalid') : undefined}
                      >
                        <i aria-hidden="true" />
                        {st === 'taken' ? tr('taken') : st === 'invalid' ? tr('invalid') : tr('globalBadge')}
                      </span>
                    )}
                  </>
                )}
                {!builtIn.length && !custom && <span className="text-[var(--k-dim)]">{tr('none')}</span>}
              </div>
              {custom ? (
                <button type="button" className="k-aura k-aura--sm k-aura--ghost" onClick={() => removeShortcut(c.id)}>
                  <span className="k-lab">{tr('reset')}</span>
                </button>
              ) : (
                <span className="k-rec__reset-gap" aria-hidden="true" />
              )}
            </div>
          );
        })}
      </div>
    </div>
  );
};

export { conflictText };
