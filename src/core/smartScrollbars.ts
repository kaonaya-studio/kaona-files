// Smart scrollbars: thin, in the colours of the theme, and only visible while an area scrolls
// (src/index.css, `.k-scrolling`). One listener for the whole window: scroll events do not bubble,
// but they reach the document in the capture phase, whatever element scrolled.

export const SCROLLING_CLASS = 'k-scrolling';
export const SCROLLBAR_LINGER_MS = 900;

interface ScrollableLike {
  classList?: { add(name: string): void; remove(name: string): void };
}
interface DocumentLike {
  documentElement: ScrollableLike;
  addEventListener(type: string, fn: (e: { target: unknown }) => void, opts?: unknown): void;
  removeEventListener(type: string, fn: (e: { target: unknown }) => void, opts?: unknown): void;
}

export function installSmartScrollbars(doc: DocumentLike): () => void {
  const pending = new Map<ScrollableLike, ReturnType<typeof setTimeout>>();
  const onScroll = (e: { target: unknown }) => {
    const target = (e.target === doc ? doc.documentElement : e.target) as ScrollableLike | null;
    if (!target || !target.classList) return;
    target.classList.add(SCROLLING_CLASS);
    const prev = pending.get(target);
    if (prev !== undefined) clearTimeout(prev);
    pending.set(
      target,
      setTimeout(() => {
        target.classList?.remove(SCROLLING_CLASS);
        pending.delete(target);
      }, SCROLLBAR_LINGER_MS)
    );
  };
  const opts = { capture: true, passive: true };
  doc.addEventListener('scroll', onScroll, opts);
  return () => {
    doc.removeEventListener('scroll', onScroll, opts);
    for (const id of pending.values()) clearTimeout(id);
    pending.clear();
  };
}
