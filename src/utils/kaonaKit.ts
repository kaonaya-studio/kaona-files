import React, { useEffect, useRef } from 'react';
import { flushSync } from 'react-dom';
import { Capacitor } from '@capacitor/core';
import '../../vendor/kaona-kit/1.3.0/kaona-motion.css';
import '../../vendor/kaona-kit/1.3.0/kaona-sons.js';
import '../../vendor/kaona-kit/1.3.0/kaona-motion.js';

export type KaonaSoundId =
  | 'hover'
  | 'click'
  | 'notify'
  | 'message'
  | 'chime'
  | 'done'
  | 'cancel'
  | 'error'
  | 'copy'
  | 'toggle-on'
  | 'toggle-off'
  | 'open'
  | 'close'
  | 'drop'
  | 'shutter';

export interface KaonaSonsApi {
  jouer: (id: KaonaSoundId | string, opts?: { volume?: number; pan?: number }) => boolean;
  couper: (muted?: boolean) => boolean;
  volume: (v?: number) => number;
  ecouter: (root?: Document | Element) => () => void;
  liste: () => Array<{ id: string; fr: string; famille: string; nom: string; pour: string; survol?: boolean }>;
  etat: () => 'aucun' | 'running' | 'suspended';
  session?: (mode: 'ambient' | 'playback' | '') => void;
  /** Kit 1.3.0 (kaona-sons 1.1.0): sound types, each one muted on its own. */
  version?: string;
  groupes?: () => Array<{ id: KaonaSoundGroupId; sons: string[]; coupe: boolean }>;
  groupeCoupe?: (id: string) => boolean;
  couperGroupe?: (id: string, coupe?: boolean) => boolean;
  groupeDe?: (id: string) => KaonaSoundGroupId | null;
  jouerBrut?: (id: KaonaSoundId | string, opts?: { volume?: number; pan?: number }) => boolean;
}

/** The six sound types of Kaona Kit 1.3.0, in the kit's order. */
export type KaonaSoundGroupId = 'hover' | 'click' | 'toggles' | 'notify' | 'feedback' | 'windows';

export interface KaonaToastOptions {
  title?: string;
  text: string;
  when?: string;
  timeout?: number;
  sound?: KaonaSoundId | false | null;
  icon?: SVGElement | HTMLElement | null;
  actions?: Array<{ label: string; run: () => void }>;
}

export interface KaonaSelectInstance {
  el: HTMLElement;
  getValue: () => string;
  setValue: (v: string) => void;
  refresh: () => void;
  close: () => void;
  destroy: () => void;
}

export interface KaonaMotionApi {
  swap: (el: Element | null, content: string, opts?: { html?: boolean }) => void;
  check: (opts?: { draw?: boolean }) => SVGSVGElement;
  drawCheck: (svg: SVGSVGElement | null) => void;
  shake: (el: Element | null) => void;
  invalid: (el: Element | null) => void;
  valid: (el: Element | null) => void;
  flash: (el: Element | null, cb?: () => void, event?: Event) => void;
  flip: (
    target: Element | Element[] | (() => Element[]),
    mutate: () => void,
    opts?: { stagger?: number; duration?: number }
  ) => void;
  leave: (el: Element | null, cb?: () => void) => void;
  closeShrink: (el: Element | null, cb?: () => void) => void;
  openGrow: (el: Element | null) => void;
  toast: (opts: KaonaToastOptions) => string | undefined;
  /** Kit 1.2.0 (wave 2). Final state is set at once; motion only starts from the old look. */
  version?: string;
  like?: ((btn: Element, on: boolean, opts?: { target?: Element | null; counter?: { el: Element; value: number }; sound?: boolean | string }) => void) & {
    icon: (opts?: Record<string, unknown>) => SVGSVGElement;
  };
  flyTo?: (source: Element, target: Element, opts?: { onArrive?: () => void; el?: Element; scale?: number; arc?: number; duration?: number; bump?: boolean; sound?: boolean | string }) => void;
  counter?: (el: Element, value: number, opts?: { hideZero?: boolean }) => void;
  bump?: (el: Element, opts?: { scale?: number }) => void;
  pill?: (host: Element, active: Element | null, opts?: { instant?: boolean; duration?: number; className?: string }) => HTMLElement | null;
  toggle?: {
    create: (opts: { checked?: boolean; label?: string; labelledBy?: string; disabled?: boolean; className?: string; sound?: boolean | string; onChange?: (on: boolean) => void }) => KaonaToggleInstance;
  };
  themeRipple?: (origin: Element | Event, apply: () => void, opts?: { mode?: 'cover' | 'wave'; color?: string }) => boolean;
  confirm?: (btn: HTMLElement, opts?: { label?: string; doneLabel?: string | ((r: unknown) => string); failLabel?: string; work?: (api: KaonaConfirmInstance) => unknown; sound?: boolean | string; hold?: number }) => KaonaConfirmInstance | null;
  cascade?: (items: Element | Element[], opts?: { key?: (el: Element) => string; stagger?: number; distance?: number; max?: number }) => number;
  highlight?: ((root: Element, query: string, opts?: { min?: number; limit?: number; stagger?: number; max?: number }) => number) & { clear: (root: Element) => void };
  undoBar?: (opts: { text: string; actionLabel?: string; label?: string; timeout?: number; sound?: boolean | string; onUndo?: () => void; onCommit?: () => void }) => { el: HTMLElement | null; undo: () => void; commit: () => void; close: () => void };
  enterFolder?: (view: Element, change: () => void, opts?: { from?: Element; back?: boolean; to?: Element | (() => Element | null) }) => unknown;
  slide?: (el: Element, change: () => void, opts?: { dir?: number; axis?: 'x' | 'y' }) => unknown;
  dissolve?: (target: Element | Element[], then: () => void, opts?: { mode?: 'tiles' | 'sink' | 'pop'; sound?: boolean | string; stagger?: number }) => boolean;
  /** Kit 1.1.0: frosted-glass dropdowns (see src/components/KaonaSelect.tsx). */
  select?: {
    enhance: (
      selectEl: HTMLSelectElement,
      opts?: {
        label?: string;
        className?: string;
        align?: 'left' | 'right';
        maxHeight?: number;
        onChange?: (value: string) => void;
      }
    ) => KaonaSelectInstance | null;
  };
  toasts: {
    configure: (opts: { label?: string; closeLabel?: string }) => void;
    silence: (silent?: boolean) => boolean;
    close: (id: string) => void;
    closeAll: () => void;
    list: () => unknown[];
  };
}

export interface KaonaToggleInstance {
  el: HTMLButtonElement;
  checked: () => boolean;
  set: (on: boolean) => void;
  toggle: () => boolean;
  destroy: () => void;
}

export interface KaonaConfirmInstance {
  busy: () => boolean;
  progress: (p: number) => void;
  done: (text?: string) => void;
  fail: (text?: string) => void;
  reset: () => void;
}

declare global {
  interface Window {
    KaonaSons?: KaonaSonsApi;
    KaonaMotion?: KaonaMotionApi;
  }
}

export function getKaonaSons(): KaonaSonsApi | null {
  return (globalThis as unknown as { KaonaSons?: KaonaSonsApi }).KaonaSons ?? null;
}

export function getKaonaMotion(): KaonaMotionApi | null {
  return (globalThis as unknown as { KaonaMotion?: KaonaMotionApi }).KaonaMotion ?? null;
}

export function isKaonaMotionReduced(): boolean {
  if (typeof document === 'undefined' || typeof window === 'undefined') return true;
  const html = document.documentElement;
  if (
    html.classList.contains('kaona-calm') ||
    html.classList.contains('kaona-lite') ||
    html.getAttribute('data-perf') === 'low'
  ) {
    return true;
  }
  return Boolean(window.matchMedia?.('(prefers-reduced-motion: reduce)')?.matches);
}

export function playKaonaSound(
  id: KaonaSoundId,
  opts?: { volume?: number; pan?: number }
): boolean {
  try {
    return Boolean(getKaonaSons()?.jouer(id, opts));
  } catch {
    return false;
  }
}

export function isKaonaSoundsMuted(): boolean {
  try {
    const api = getKaonaSons();
    if (api) return Boolean(api.couper());
    return localStorage.getItem('kaona:sons') === 'off';
  } catch {
    return false;
  }
}

export function setKaonaSoundsMuted(muted: boolean): boolean {
  try {
    const api = getKaonaSons();
    if (api) return Boolean(api.couper(muted));
    if (muted) localStorage.setItem('kaona:sons', 'off');
    else localStorage.removeItem('kaona:sons');
    return muted;
  } catch {
    return muted;
  }
}

/** The sound types and whether each one is muted (empty without the kit). */
export function getKaonaSoundGroups(): Array<{ id: KaonaSoundGroupId; sons: string[]; coupe: boolean }> {
  try {
    return getKaonaSons()?.groupes?.() ?? [];
  } catch {
    return [];
  }
}

/**
 * Mutes or unmutes one sound type (stored by the kit in localStorage 'kaona:sons:off').
 * Turning a type back on plays its first sound, so the user hears what it is.
 */
export function setKaonaSoundGroupMuted(id: KaonaSoundGroupId, muted: boolean): void {
  try {
    const api = getKaonaSons();
    if (!api?.couperGroupe) return;
    api.couperGroupe(id, muted);
    if (!muted) {
      const first = api.groupes?.().find((g) => g.id === id)?.sons[0];
      if (first) api.jouer(first);
    }
  } catch {
    // ignore
  }
}

/** Calls back when sounds are muted or a type changes (this window or another one). */
export function onKaonaSoundsChange(cb: () => void): () => void {
  if (typeof window === 'undefined') return () => {};
  window.addEventListener('kaona-sons', cb);
  return () => window.removeEventListener('kaona-sons', cb);
}

/** Phones and tablets (Capacitor apps): no mouse, so no "Hover" sound type. */
export function hasMousePointer(): boolean {
  try {
    if (Capacitor.isNativePlatform()) return false;
  } catch {
    // web build without Capacitor runtime
  }
  return Boolean(window.matchMedia?.('(any-pointer: fine)')?.matches);
}

export function configureKaonaToasts(label: string, closeLabel: string): void {
  try {
    getKaonaMotion()?.toasts?.configure({ label, closeLabel });
  } catch {
    // ignore
  }
}

export function showKaonaToast(opts: KaonaToastOptions): void {
  try {
    getKaonaMotion()?.toast(opts);
  } catch {
    // ignore
  }
}

export function setupKaonaSoundListeners(root: Document | Element = document): () => void {
  try {
    const api = getKaonaSons();
    if (api?.ecouter) {
      return api.ecouter(root);
    }
  } catch {
    // ignore
  }
  return () => {};
}

/**
 * Drawn SVG checkmark (s3·c2) using the exact Kaona Kit path (never U+2713).
 * When `animate` is true, traces once via KaonaMotion.drawCheck() in 320 ms.
 */
export const KaonaDrawnCheck: React.FC<{
  className?: string;
  animate?: boolean;
}> = ({ className = 'h-3.5 w-3.5', animate = true }) => {
  const svgRef = useRef<SVGSVGElement | null>(null);

  useEffect(() => {
    if (!animate || !svgRef.current) return;
    try {
      getKaonaMotion()?.drawCheck(svgRef.current);
    } catch {
      // ignore
    }
  }, [animate]);

  return React.createElement(
    'svg',
    {
      ref: svgRef,
      viewBox: '0 0 24 24',
      fill: 'none',
      stroke: 'currentColor',
      strokeWidth: 2.4,
      strokeLinecap: 'round',
      strokeLinejoin: 'round',
      'aria-hidden': 'true',
      className: `kaona-check ${className}`,
    },
    React.createElement('path', { d: 'M5.5 12.5 L9.7 16.7 L18.5 7.3' })
  );
};

/**
 * Runs a React state change inside a kit gesture that measures the DOM right after its callback
 * (flip, pill, enterFolder, slide): flushSync makes React commit before the kit reads positions.
 */
export function flushNow(mutate: () => void): void {
  flushSync(mutate);
}

/** FLIP a container around a React state change (the change is committed synchronously). */
export function flipWith(container: Element | null, mutate: () => void): void {
  const motion = getKaonaMotion();
  if (!motion || !container) {
    // Still committed synchronously: callers may look up the new DOM right after
    flushSync(mutate);
    return;
  }
  motion.flip(container, () => flushSync(mutate));
}

/** Moves (or places) the sliding pill of a segmented control onto its active child. */
export function placePill(host: Element | null, active: Element | null, instant = false): void {
  if (!host) return;
  try {
    getKaonaMotion()?.pill?.(host, active, { instant });
  } catch {
    // ignore
  }
}

/**
 * Kit 1.2.0 `confirm` on a button whose children stay the same while the work runs: the kit moves
 * them into its own label span and puts them back afterwards. Without the kit, the work just runs.
 */
export async function confirmWork<T>(
  btn: HTMLElement | null,
  work: (api: KaonaConfirmInstance | null) => Promise<T>,
  labels: { busy?: string; done?: string; fail?: string; sound?: boolean } = {}
): Promise<T> {
  const motion = getKaonaMotion();
  const c = btn && motion?.confirm ? motion.confirm(btn, { label: labels.busy, sound: labels.sound ?? true }) : null;
  try {
    const r = await work(c);
    c?.done(labels.done);
    return r;
  } catch (err) {
    c?.fail(labels.fail);
    throw err;
  }
}

/** Kit 1.2.0 "drop" switch, controlled by React (the kit button is mounted into a span). */
export const KaonaToggle: React.FC<{
  checked: boolean;
  onChange: (on: boolean) => void;
  label?: string;
  labelledBy?: string;
  disabled?: boolean;
  className?: string;
}> = ({ checked, onChange, label, labelledBy, disabled, className }) => {
  const hostRef = useRef<HTMLSpanElement | null>(null);
  const instRef = useRef<KaonaToggleInstance | null>(null);
  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;

  useEffect(() => {
    const motion = getKaonaMotion();
    if (!motion?.toggle || !hostRef.current) return;
    const inst = motion.toggle.create({
      checked,
      label,
      labelledBy,
      disabled,
      sound: true,
      onChange: (on) => onChangeRef.current(on),
    });
    hostRef.current.appendChild(inst.el);
    instRef.current = inst;
    return () => {
      inst.destroy();
      instRef.current = null;
    };
    // created once; `checked` is synced below
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    instRef.current?.set(checked);
  }, [checked]);

  useEffect(() => {
    if (instRef.current) instRef.current.el.disabled = Boolean(disabled);
  }, [disabled]);

  if (!getKaonaMotion()?.toggle) {
    return React.createElement('input', {
      type: 'checkbox',
      checked,
      disabled,
      'aria-label': label,
      'aria-labelledby': labelledBy,
      onChange: (e: React.ChangeEvent<HTMLInputElement>) => onChange(e.target.checked),
      className: className ?? 'h-4 w-4 rounded accent-[var(--k-accent)]',
    });
  }
  return React.createElement('span', { ref: hostRef, className: `inline-flex shrink-0 ${className ?? ''}` });
};
