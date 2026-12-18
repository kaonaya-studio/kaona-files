import React from 'react';

interface EdgeGripProps {
  /** Which edge of the panel the grip sits on. */
  edge: 'start' | 'end';
  width: number;
  min: number;
  max: number;
  initial: number;
  onChange: (next: number) => void;
  label?: string;
}

/** Drag the edge of a side panel to resize it; double click restores the original width. Mirrors in RTL. */
export const EdgeGrip: React.FC<EdgeGripProps> = ({ edge, width, min, max, initial, onChange, label }) => {
  const onPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.button !== 0) return;
    e.preventDefault();
    const rtl = document.documentElement.dir === 'rtl';
    // Dragging towards the panel's inside shrinks it; the end edge grows to the right in LTR.
    const sign = (edge === 'end' ? 1 : -1) * (rtl ? -1 : 1);
    const startX = e.clientX;
    const startW = width;
    const target = e.currentTarget;
    target.setPointerCapture?.(e.pointerId);
    document.documentElement.classList.add('k-resizing');
    const onMove = (ev: PointerEvent) =>
      onChange(Math.max(min, Math.min(max, Math.round(startW + sign * (ev.clientX - startX)))));
    const onUp = () => {
      target.removeEventListener('pointermove', onMove);
      target.removeEventListener('pointerup', onUp);
      target.removeEventListener('pointercancel', onUp);
      document.documentElement.classList.remove('k-resizing');
    };
    target.addEventListener('pointermove', onMove);
    target.addEventListener('pointerup', onUp);
    target.addEventListener('pointercancel', onUp);
  };
  return (
    <div
      className={`k-grip k-grip--${edge}`}
      role="separator"
      aria-orientation="vertical"
      aria-label={label}
      onPointerDown={onPointerDown}
      onDoubleClick={() => onChange(initial)}
    />
  );
};

/** A width kept between openings. */
export function readStoredWidth(key: string, fallback: number, min: number, max: number): number {
  try {
    const n = Number(localStorage.getItem(key));
    if (Number.isFinite(n) && n >= min && n <= max) return n;
  } catch {
    /* storage unavailable */
  }
  return fallback;
}
export function storeWidth(key: string, value: number): void {
  try {
    localStorage.setItem(key, String(value));
  } catch {
    /* storage unavailable */
  }
}
