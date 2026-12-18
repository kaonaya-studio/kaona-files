// Position of the pointer on the compact .k-btn buttons (--mx, --my), for the light that follows it. One listener for the whole page.
document.addEventListener(
  'pointermove',
  (e) => {
    const t = (e.target as Element | null)?.closest?.('.k-btn, .k-btn-accent, .k-btn-ghost') as HTMLElement | null;
    if (!t) return;
    const r = t.getBoundingClientRect();
    t.style.setProperty('--mx', `${e.clientX - r.left}px`);
    t.style.setProperty('--my', `${e.clientY - r.top}px`);
  },
  { passive: true }
);
