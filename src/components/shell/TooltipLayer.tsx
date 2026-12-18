import { useEffect } from 'react';

const SHOW_DELAY_MS = 450;
const GAP_PX = 8;
const EDGE_PX = 6;

/**
 * One tooltip for the whole page, drawn in a layer at the end of <body> so its blur reaches what
 * lies behind it and no scrolling parent can cut it. It reads the existing `title` attributes
 * (moved aside while hovered so the browser does not show its own) and `data-k-tip`, plus
 * `data-k-tip-kbd` for a shortcut and `data-k-tip-side="end"` to open beside a rail button.
 * Mouse only: touch keeps its own behaviour.
 */
export function useTooltipLayer(enabled: boolean): void {
  useEffect(() => {
    if (!enabled || typeof document === 'undefined') return;

    const layer = document.createElement('div');
    layer.className = 'k-tip';
    layer.setAttribute('role', 'tooltip');
    layer.setAttribute('aria-hidden', 'true');
    const text = document.createElement('span');
    const kbd = document.createElement('kbd');
    kbd.className = 'k-keys';
    layer.append(text, kbd);
    document.body.appendChild(layer);

    let target: HTMLElement | null = null;
    let timer: number | null = null;

    const restoreTitle = (el: HTMLElement) => {
      const saved = el.getAttribute('data-k-tip-title');
      if (saved !== null) {
        el.setAttribute('title', saved);
        el.removeAttribute('data-k-tip-title');
      }
    };

    const hide = () => {
      if (timer !== null) window.clearTimeout(timer);
      timer = null;
      layer.classList.remove('is-on');
      if (target) restoreTitle(target);
      target = null;
    };

    const place = (el: HTMLElement) => {
      const r = el.getBoundingClientRect();
      const tw = layer.offsetWidth;
      const th = layer.offsetHeight;
      const vw = window.innerWidth;
      const vh = window.innerHeight;
      const rtl = document.documentElement.dir === 'rtl';
      let x: number;
      let y: number;
      if (el.getAttribute('data-k-tip-side') === 'end') {
        x = rtl ? r.left - GAP_PX - tw : r.right + GAP_PX;
        y = r.top + (r.height - th) / 2;
      } else {
        x = r.left + (r.width - tw) / 2;
        y = r.bottom + GAP_PX;
        if (y + th > vh - EDGE_PX) y = r.top - GAP_PX - th;
      }
      x = Math.max(EDGE_PX, Math.min(vw - tw - EDGE_PX, x));
      y = Math.max(EDGE_PX, Math.min(vh - th - EDGE_PX, y));
      layer.style.transform = `translate(${Math.round(x)}px, ${Math.round(y)}px)`;
    };

    const show = (el: HTMLElement) => {
      if (!el.isConnected || target !== el) return;
      const label =
        el.getAttribute('data-k-tip') || el.getAttribute('data-k-tip-title') || '';
      if (!label.trim()) return;
      text.textContent = label;
      const shortcut = el.getAttribute('data-k-tip-kbd');
      kbd.replaceChildren(
        ...(shortcut ? shortcut.split(/\s*\+\s*|\s+/).filter(Boolean) : []).map((part) => {
          const key = document.createElement('span');
          key.className = 'k-key';
          key.textContent = part;
          return key;
        })
      );
      kbd.hidden = !shortcut;
      layer.classList.add('is-measuring');
      place(el);
      layer.classList.remove('is-measuring');
      layer.classList.add('is-on');
    };

    const onOver = (e: PointerEvent) => {
      if (e.pointerType !== 'mouse') return;
      const el = (e.target as Element | null)?.closest?.('[title], [data-k-tip], [data-k-tip-title]') as HTMLElement | null;
      if (el === target) return;
      hide();
      if (!el || el.closest('.k-tip')) return;
      target = el;
      const native = el.getAttribute('title');
      if (native !== null) {
        el.setAttribute('data-k-tip-title', native);
        el.removeAttribute('title');
      }
      timer = window.setTimeout(() => show(el), SHOW_DELAY_MS);
    };

    const onOut = (e: PointerEvent) => {
      if (!target) return;
      const to = e.relatedTarget as Node | null;
      if (to && target.contains(to)) return;
      hide();
    };

    document.addEventListener('pointerover', onOver, true);
    document.addEventListener('pointerout', onOut, true);
    document.addEventListener('pointerdown', hide, true);
    document.addEventListener('keydown', hide, true);
    window.addEventListener('scroll', hide, true);
    window.addEventListener('blur', hide);

    return () => {
      hide();
      document.removeEventListener('pointerover', onOver, true);
      document.removeEventListener('pointerout', onOut, true);
      document.removeEventListener('pointerdown', hide, true);
      document.removeEventListener('keydown', hide, true);
      window.removeEventListener('scroll', hide, true);
      window.removeEventListener('blur', hide);
      layer.remove();
    };
  }, [enabled]);
}
