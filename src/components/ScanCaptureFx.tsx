import React, { useEffect, useRef } from 'react';

interface ScanCaptureFxProps {
  /** First scanned page, JPEG as base64 (no data: prefix). */
  base64: string;
  width: number;
  height: number;
  /** Called once the animation has played (right away with reduced motion). */
  onDone: () => void;
}

/** Duration of the whole sequence, kept in step with the CSS (.k-scanfx). */
export const SCAN_FX_MS = 1500;

/**
 * Capture effect shown between the native scanner returning and the « scan ready » sheet:
 * the page settles on a dimmed backdrop, four corner marks close in on it, a light sweep crosses
 * it top to bottom, a short flash confirms the capture, then the sheet takes over. Pure CSS
 * animation; this component only mounts it and reports its end.
 */
export const ScanCaptureFx: React.FC<ScanCaptureFxProps> = ({ base64, width, height, onDone }) => {
  const doneRef = useRef(onDone);
  doneRef.current = onDone;

  useEffect(() => {
    const reduce = window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
    const timer = window.setTimeout(() => doneRef.current(), reduce ? 250 : SCAN_FX_MS);
    return () => window.clearTimeout(timer);
  }, []);

  const ratio = width > 0 && height > 0 ? width / height : 0.72;

  return (
    <div className="k-scanfx" role="status" aria-live="polite" aria-label="Scan">
      <div className="k-scanfx__stage" style={{ aspectRatio: String(ratio) }}>
        <img className="k-scanfx__page" src={`data:image/jpeg;base64,${base64}`} alt="" draggable={false} />
        <span className="k-scanfx__sweep" />
        <span className="k-scanfx__flash" />
        <span className="k-scanfx__corner k-scanfx__corner--tl" />
        <span className="k-scanfx__corner k-scanfx__corner--tr" />
        <span className="k-scanfx__corner k-scanfx__corner--bl" />
        <span className="k-scanfx__corner k-scanfx__corner--br" />
      </div>
    </div>
  );
};
