import React, { useCallback, useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { Keyboard } from 'lucide-react';
import { ShortcutKeys } from '../ShortcutKeys';
import { shortcutString } from '../../i18n/shortcutStrings';
import type { AppLanguageCode } from '../../i18n/translations';
import {
  RECORD_EVENT,
  comboFromEvent,
  commandForCombo,
  displayCombo,
  findConflict,
  getAll,
  getCatalog,
  getGlobalStatus,
  hasGlobalSupport,
  heldModifiers,
  openRecorder,
  refusalFor,
  removeShortcut,
  setShortcut,
  startGlobalShortcuts,
  type Conflict,
  type RefusalCode,
} from '../../core/userShortcuts';

type Tr = (key: Parameters<typeof shortcutString>[1], vars?: Record<string, string>) => string;

const REFUSAL_KEY: Record<RefusalCode, Parameters<typeof shortcutString>[1]> = {
  needMod: 'errNeedMod',
  needModGlobal: 'errNeedModGlobal',
  altGr: 'errAltGr',
  option: 'errOption',
  reserved: 'errReserved',
  escape: 'errEscape',
};

export function conflictText(c: Conflict, tr: Tr): string {
  if (c.kind === 'app') return tr('conflictApp', { name: c.name });
  if (c.kind === 'suite') return tr('conflictSuite', { app: c.app, action: c.action });
  return tr('conflictCustom', { name: c.name });
}

interface MenuState {
  id: string;
  x: number;
  y: number;
}

/**
 * Runs the shortcuts the user attached to commands, shows the right-click entry on elements
 * marked with data-k-cmd, and owns the recording window.
 */
export const ShortcutsHost: React.FC<{ language: AppLanguageCode }> = ({ language }) => {
  const tr = useCallback<Tr>((key, vars) => shortcutString(language, key, vars), [language]);
  const [menu, setMenu] = useState<MenuState | null>(null);
  const [recordId, setRecordId] = useState<string | null>(null);

  // Registers the saved global shortcuts with the desktop shell.
  useEffect(() => {
    startGlobalShortcuts();
  }, []);

  // In-app shortcuts: capture phase, so a custom combo wins over the page's own handlers.
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (recordId) return;
      const combo = comboFromEvent(e);
      if (!combo) return;
      const cmd = commandForCombo(combo);
      if (!cmd || cmd.disabled) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      cmd.run();
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [recordId]);

  // One right-click listener for every marked element; other handlers and text fields keep their menus.
  useEffect(() => {
    const onContext = (e: MouseEvent) => {
      if (e.defaultPrevented) return;
      const target = e.target as HTMLElement | null;
      if (!target?.closest) return;
      if (target.closest('input, textarea, select, [contenteditable="true"]')) return;
      const host = target.closest<HTMLElement>('[data-k-cmd]');
      const id = host?.getAttribute('data-k-cmd');
      if (!id || !getCatalog().some((c) => c.id === id)) return;
      e.preventDefault();
      setMenu({ id, x: e.clientX, y: e.clientY });
    };
    document.addEventListener('contextmenu', onContext);
    return () => document.removeEventListener('contextmenu', onContext);
  }, []);

  useEffect(() => {
    const onOpen = (e: Event) => {
      const id = (e as CustomEvent<string>).detail;
      if (typeof id === 'string') {
        setMenu(null);
        setRecordId(id);
      }
    };
    window.addEventListener(RECORD_EVENT, onOpen);
    return () => window.removeEventListener(RECORD_EVENT, onOpen);
  }, []);

  return (
    <>
      {menu && <ContextEntry menu={menu} tr={tr} onClose={() => setMenu(null)} />}
      {recordId && <Recorder id={recordId} tr={tr} onClose={() => setRecordId(null)} />}
    </>
  );
};

const ContextEntry: React.FC<{ menu: MenuState; tr: Tr; onClose: () => void }> = ({ menu, tr, onClose }) => {
  const ref = useRef<HTMLDivElement | null>(null);
  const has = Boolean(getAll()[menu.id]);

  useEffect(() => {
    const close = (e?: Event) => {
      if (e && ref.current && e.target instanceof Node && ref.current.contains(e.target)) return;
      onClose();
    };
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
    };
    window.addEventListener('pointerdown', close, true);
    window.addEventListener('blur', close);
    window.addEventListener('resize', close);
    window.addEventListener('keydown', onKey, true);
    return () => {
      window.removeEventListener('pointerdown', close, true);
      window.removeEventListener('blur', close);
      window.removeEventListener('resize', close);
      window.removeEventListener('keydown', onKey, true);
    };
  }, [onClose]);

  useEffect(() => {
    ref.current?.querySelector<HTMLButtonElement>('button')?.focus();
  }, []);

  const left = Math.min(menu.x, window.innerWidth - 240);
  const top = Math.min(menu.y, window.innerHeight - 56);
  return createPortal(
    <div ref={ref} className="k-ctx" role="menu" style={{ left, top }}>
      <button
        type="button"
        role="menuitem"
        className="k-ctx__i"
        onClick={() => {
          onClose();
          openRecorder(menu.id);
        }}
      >
        <Keyboard aria-hidden="true" />
        <span>{has ? tr('edit') : tr('add')}</span>
      </button>
    </div>,
    document.body
  );
};

const Recorder: React.FC<{ id: string; tr: Tr; onClose: () => void }> = ({ id, tr, onClose }) => {
  const cmd = getCatalog().find((c) => c.id === id);
  const existing = getAll()[id];
  const [combo, setCombo] = useState<string | null>(existing?.combo ?? null);
  const [held, setHeld] = useState<string[]>([]);
  const [global, setGlobal] = useState<boolean>(existing?.global ?? false);
  const canGlobal = hasGlobalSupport();

  useEffect(() => {
    const onDown = (e: KeyboardEvent) => {
      const t = e.target as HTMLElement | null;
      // Tab, Enter and Space keep working on the dialog's own buttons.
      if (t && t.closest('[data-k-rec-actions]') && (e.key === 'Tab' || e.key === 'Enter' || e.key === ' ')) return;
      e.preventDefault();
      e.stopImmediatePropagation();
      if (e.key === 'Escape' && !e.ctrlKey && !e.altKey && !e.metaKey && !e.shiftKey) {
        onClose();
        return;
      }
      const c = comboFromEvent(e);
      setHeld(c ? [] : heldModifiers(e));
      if (c) setCombo(c);
    };
    const onUp = (e: KeyboardEvent) => {
      e.preventDefault();
      setHeld(heldModifiers(e));
    };
    window.addEventListener('keydown', onDown, true);
    window.addEventListener('keyup', onUp, true);
    return () => {
      window.removeEventListener('keydown', onDown, true);
      window.removeEventListener('keyup', onUp, true);
    };
  }, [onClose]);

  const refusal = combo ? refusalFor(combo, global) : null;
  const conflict = combo && !refusal ? findConflict(combo, id, getCatalog()) : null;
  const status = existing && existing.global && combo === existing.combo ? getGlobalStatus()[id] : undefined;
  const message = refusal
    ? tr(REFUSAL_KEY[refusal])
    : conflict
    ? conflictText(conflict, tr)
    : status === 'taken'
    ? tr('taken')
    : status === 'invalid'
    ? tr('invalid')
    : '';
  const blocked = !combo || Boolean(refusal) || Boolean(conflict);

  const shown = combo ? displayCombo(combo) : held.length ? displayCombo(held.join('+') + '+…').replace('+…', '') : '';

  const save = async () => {
    if (!combo || blocked) return;
    setShortcut(id, { combo, global: global && canGlobal });
    onClose();
  };

  return createPortal(
    <div className="k-rec" role="dialog" aria-modal="true" aria-label={tr('title', { name: cmd?.title ?? id })}>
      <div className="k-rec__box k-island">
        <h2 className="k-rec__t">{tr('title', { name: cmd?.title ?? id })}</h2>
        <p className="k-rec__p">{tr('prompt')}</p>
        <div className="k-rec__pad" aria-live="polite">
          {shown ? <ShortcutKeys value={shown} /> : <span className="k-rec__ph">…</span>}
        </div>
        <p className={`k-rec__msg${message ? ' is-on' : ''}`} role="alert">
          {message}
        </p>
        {canGlobal && (
          <label className="k-rec__chk">
            <input type="checkbox" checked={global} onChange={(e) => setGlobal(e.target.checked)} />
            <span className="k-rec__box-mark" aria-hidden="true" />
            <span>
              <span className="k-rec__chk-t">{tr('everywhere')}</span>
              <span className="k-rec__chk-d">{tr('everywhereHint')}</span>
            </span>
          </label>
        )}
        <p className="k-rec__h">{tr('hint')}</p>
        <div className="k-rec__act" data-k-rec-actions>
          {existing && (
            <button
              type="button"
              className="k-liquid k-liquid--sm"
              onClick={() => {
                removeShortcut(id);
                onClose();
              }}
            >
              <span className="k-lab">{tr('remove')}</span>
            </button>
          )}
          <span className="k-rec__sp" />
          <button type="button" className="k-liquid k-liquid--sm" onClick={onClose}>
            <span className="k-lab">{tr('cancel')}</span>
          </button>
          <button type="button" className="k-liquid k-liquid--sm k-liquid--accent" disabled={blocked} onClick={save}>
            <span className="k-lab">{tr('save')}</span>
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
};
