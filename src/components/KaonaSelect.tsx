import React, { useCallback, useLayoutEffect, useRef } from 'react';
import { getKaonaMotion, type KaonaSelectInstance } from '../utils/kaonaKit';

/**
 * A native <select> dressed as a Kaona Kit 1.1.0 frosted-glass dropdown (KaonaMotion.select.enhance).
 *
 * The native element stays in the DOM (hidden, still the source of truth): React keeps driving its
 * value, options and onChange exactly as before, and a choice in the glass menu is written back to
 * it with a real `change` event. React updates a controlled <select> without firing any event, so
 * after every render the glass menu is resynchronised from the native element (options, value,
 * disabled). Without the kit (extension service worker, tests) the plain <select> is shown.
 */

type KaonaSelectProps = React.SelectHTMLAttributes<HTMLSelectElement>;

// Classes that place the control in its parent (width, flex, margins, visibility) belong on the
// wrapper; the look (background, border, padding) only applied to the native element.
const LAYOUT_CLASS =
  /^(?:[a-z0-9-]+:)*(?:w-|min-w-|max-w-|h-full|flex-|grow|shrink|basis-|col-span|row-span|self-|justify-self-|order-|m[trblxy]?-|-m[trblxy]?-|hidden$|block$|inline-block$|inline-flex$|flex$)/;
const COMPACT_CLASS = /^(?:text-xs|text-\[(?:9|10|10\.5|11|11\.5|12)px\]|py-0|py-0\.5|py-1|h-6|h-7)$/;

function splitClasses(className?: string): { layout: string; compact: boolean } {
  const tokens = (className || '').split(/\s+/).filter(Boolean);
  return {
    layout: tokens.filter((t) => LAYOUT_CLASS.test(t)).join(' '),
    compact: tokens.some((t) => COMPACT_CLASS.test(t)),
  };
}

function optionsSignature(sel: HTMLSelectElement): string {
  return Array.from(sel.options)
    .map((op) => `${op.value}\u0001${op.textContent || ''}\u0001${op.disabled ? 1 : 0}`)
    .join('\u0002');
}

/**
 * The kit draws the menu `position: absolute` inside its `.kselect`. In Kaona Files that is not
 * enough: modal bodies and mobile toolbars scroll (they would cut the menu), and the glass toolbars
 * have a backdrop-filter, which makes them a stacking context, so the menu ends up under the page.
 * So the menu lives in a `.kselect` layer of its own at the end of <body>, `position: fixed` at the
 * place the kit chose (below or above, left or right edge), mirroring the kit's state classes, and
 * follows scrolling / resizing while open. A pointerdown inside it does not reach the kit's
 * document listener, which would otherwise take it for a click outside (`root.contains`).
 */
function pinOpenMenu(root: HTMLElement, compact: boolean): () => void {
  const menu = root.querySelector<HTMLElement>('.kselect__menu');
  const btn = root.querySelector<HTMLElement>('.kselect__btn');
  if (!menu || !btn || typeof document === 'undefined') return () => {};

  const layer = document.createElement('div');
  layer.className = `kselect kaona-select-layer${compact ? ' kaona-select--compact' : ''}`;
  const stop = (e: Event) => e.stopPropagation();
  layer.addEventListener('pointerdown', stop);
  layer.addEventListener('mousedown', stop);
  layer.addEventListener('touchstart', stop, { passive: true });

  const mirror = () => {
    for (const c of ['is-open', 'is-up', 'is-right']) layer.classList.toggle(c, root.classList.contains(c));
  };

  const place = () => {
    const r = btn.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    menu.style.minWidth = `${Math.max(Math.round(r.width), 190)}px`;
    const w = menu.offsetWidth;
    const h = menu.offsetHeight;
    let top = root.classList.contains('is-up') ? r.top - 6 - h : r.bottom + 6;
    let left = root.classList.contains('is-right') ? r.right - w : r.left;
    top = Math.max(8, Math.min(top, vh - h - 8));
    left = Math.max(8, Math.min(left, vw - w - 8));
    menu.style.top = `${Math.round(top)}px`;
    menu.style.left = `${Math.round(left)}px`;
  };

  let listening = false;
  const onMove = (e: Event) => {
    if (e.target instanceof Node && menu.contains(e.target)) return; // scrolling the list itself
    if (root.classList.contains('is-open')) place();
  };
  const observer = new MutationObserver(() => {
    const open = root.classList.contains('is-open');
    if (open && menu.parentElement !== layer) {
      // first opening: move the menu to the layer, entering from the closed state
      layer.appendChild(menu);
      document.body.appendChild(layer);
      menu.style.position = 'fixed';
      menu.style.right = 'auto';
      menu.style.bottom = 'auto';
      place();
      void menu.getBoundingClientRect();
    }
    if (open) place();
    mirror();
    if (open && !listening) {
      window.addEventListener('scroll', onMove, true);
      window.addEventListener('resize', onMove);
      listening = true;
    } else if (!open && listening) {
      window.removeEventListener('scroll', onMove, true);
      window.removeEventListener('resize', onMove);
      listening = false;
    }
  });
  observer.observe(root, { attributes: true, attributeFilter: ['class'] });
  return () => {
    observer.disconnect();
    window.removeEventListener('scroll', onMove, true);
    window.removeEventListener('resize', onMove);
    layer.remove();
  };
}

export const KaonaSelect = React.forwardRef<HTMLSelectElement, KaonaSelectProps>(function KaonaSelect(
  { className, ...rest },
  forwardedRef
) {
  const selectRef = useRef<HTMLSelectElement | null>(null);
  const instRef = useRef<KaonaSelectInstance | null>(null);
  const lastSig = useRef('');
  const { layout, compact } = splitClasses(className);

  const setRefs = useCallback(
    (node: HTMLSelectElement | null) => {
      selectRef.current = node;
      if (typeof forwardedRef === 'function') forwardedRef(node);
      else if (forwardedRef) forwardedRef.current = node;
    },
    [forwardedRef]
  );

  // Mount: dress the native select once.
  useLayoutEffect(() => {
    const sel = selectRef.current;
    const motion = getKaonaMotion();
    if (!sel || !motion?.select?.enhance) return undefined;
    const inst = motion.select.enhance(sel, {
      label: rest['aria-label'] || rest.title || '',
      className: compact ? 'kaona-select--compact' : undefined,
      // A controlled select whose owner refuses the new value is restored by React right after
      // the change event, without a render: put the glass button back on the real value.
      onChange: () => {
        queueMicrotask(() => {
          const live = instRef.current;
          if (live && selectRef.current && live.getValue() !== selectRef.current.value) {
            live.setValue(selectRef.current.value);
          }
        });
      },
    });
    instRef.current = inst;
    lastSig.current = optionsSignature(sel);
    const unpin = inst ? pinOpenMenu(inst.el, compact) : () => {};
    return () => {
      unpin();
      instRef.current = null;
      inst?.destroy();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  // Every render: React may have changed the value, the options or `disabled` silently.
  useLayoutEffect(() => {
    const sel = selectRef.current;
    const inst = instRef.current;
    if (!sel || !inst) return;
    const sig = optionsSignature(sel);
    if (sig !== lastSig.current) {
      lastSig.current = sig;
      inst.refresh();
    } else if (inst.getValue() !== sel.value) {
      inst.setValue(sel.value);
    }
    const btn = inst.el.querySelector<HTMLButtonElement>('.kselect__btn');
    if (btn && btn.disabled !== sel.disabled) btn.disabled = sel.disabled;
  });

  return (
    <span className={`kaona-select-host${layout ? ` ${layout}` : ''}`}>
      <select ref={setRefs} className={className} {...rest} />
    </span>
  );
});

export default KaonaSelect;
