import React, { useEffect, useRef, useState } from 'react';
import {
  X,
  Columns2,
  SplitSquareHorizontal,
  Layers,
  Sparkles,
  Upload,
  ChevronLeft,
  ChevronRight,
} from 'lucide-react';
import type { LoadedSourceDoc, PageDescriptor } from '../types/pdf';
import { inspectPdfBytes, renderPageToCanvas, clearPdfjsCache } from '../utils/pdfEngine';

export type CompareViewMode = 'side-by-side' | 'split' | 'overlay' | 'diff';

interface ComparePdfModalProps {
  isOpen: boolean;
  docASources: LoadedSourceDoc[];
  docAPages: PageDescriptor[];
  docATitle: string;
  initialPageIndex: number;
  onClose: () => void;
}

export const ComparePdfModal: React.FC<ComparePdfModalProps> = ({
  isOpen,
  docASources,
  docAPages,
  docATitle,
  initialPageIndex,
  onClose,
}) => {
  const [viewMode, setViewMode] = useState<CompareViewMode>('split');
  const [pageIdx, setPageIdx] = useState<number>(initialPageIndex);
  const [splitPos, setSplitPos] = useState<number>(50); // 0..100%
  const [overlayOpacity, setOverlayOpacity] = useState<number>(0.5);

  const [docBSource, setDocBSource] = useState<LoadedSourceDoc | null>(null);
  const [docBPages, setDocBPages] = useState<PageDescriptor[]>([]);
  const [docBName, setDocBName] = useState<string>('');

  const [imgADataUrl, setImgADataUrl] = useState<string>('');
  const [imgBDataUrl, setImgBDataUrl] = useState<string>('');
  const [diffDataUrl, setDiffDataUrl] = useState<string>('');
  const [diffRatioPercent, setDiffRatioPercent] = useState<number>(0);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setPageIdx(initialPageIndex);
  }, [initialPageIndex, isOpen]);

  // Render Page A and Page B into dataURLs + compute pixel diff canvas
  useEffect(() => {
    if (!isOpen) return;
    let active = true;

    async function renderComparison() {
      const pageA = docAPages[pageIdx] || docAPages[0];
      if (!pageA) return;
      const srcA = docASources.find((s) => s.id === pageA.sourceDocId);
      if (!srcA) return;

      const canvasA = document.createElement('canvas');
      await renderPageToCanvas(srcA, pageA, canvasA, 1.35, false);
      if (!active) return;
      setImgADataUrl(canvasA.toDataURL('image/png'));

      const canvasB = document.createElement('canvas');
      if (docBSource && docBPages.length > 0) {
        const pageB = docBPages[Math.min(pageIdx, docBPages.length - 1)];
        await renderPageToCanvas(docBSource, pageB, canvasB, 1.35, false);
      } else {
        // Default demo comparison if user hasn't uploaded Document B yet:
        // compare Page A against next page or a slightly annotated preview so the user can test immediately
        const fallbackPage =
          docAPages[Math.min(pageIdx + 1, docAPages.length - 1)] || pageA;
        const fallbackSrc =
          docASources.find((s) => s.id === fallbackPage.sourceDocId) || srcA;
        await renderPageToCanvas(fallbackSrc, fallbackPage, canvasB, 1.35, false);
      }

      if (!active) return;
      setImgBDataUrl(canvasB.toDataURL('image/png'));

      // Compute pixel difference image
      const w = canvasA.width;
      const h = canvasA.height;
      const normB = document.createElement('canvas');
      normB.width = w;
      normB.height = h;
      const nbCtx = normB.getContext('2d')!;
      nbCtx.fillStyle = '#ffffff';
      nbCtx.fillRect(0, 0, w, h);
      nbCtx.drawImage(canvasB, 0, 0, w, h);

      const diffCanvas = document.createElement('canvas');
      diffCanvas.width = w;
      diffCanvas.height = h;
      const dCtx = diffCanvas.getContext('2d')!;

      const dataA = canvasA.getContext('2d')!.getImageData(0, 0, w, h).data;
      const dataB = nbCtx.getImageData(0, 0, w, h).data;
      const outImg = dCtx.createImageData(w, h);
      const out = outImg.data;

      let changedPixels = 0;
      const totalPixels = w * h;

      for (let i = 0; i < dataA.length; i += 4) {
        const dr = Math.abs(dataA[i] - dataB[i]);
        const dg = Math.abs(dataA[i + 1] - dataB[i + 1]);
        const db = Math.abs(dataA[i + 2] - dataB[i + 2]);
        const delta = (dr + dg + db) / 3;

        if (delta > 24) {
          changedPixels++;
          // Highlight differences in vivid neon crimson/magenta over faded page A
          out[i] = 239;
          out[i + 1] = 35;
          out[i + 2] = 95;
          out[i + 3] = 255;
        } else {
          // Faded grayscale context of original page
          const lum = Math.round(
            (dataA[i] * 0.3 + dataA[i + 1] * 0.59 + dataA[i + 2] * 0.11) * 0.35 +
              255 * 0.65
          );
          out[i] = lum;
          out[i + 1] = lum;
          out[i + 2] = lum;
          out[i + 3] = 255;
        }
      }

      dCtx.putImageData(outImg, 0, 0);
      setDiffDataUrl(diffCanvas.toDataURL('image/png'));
      setDiffRatioPercent(Number(((changedPixels / Math.max(1, totalPixels)) * 100).toFixed(2)));
    }

    renderComparison();
    return () => {
      active = false;
    };
  }, [isOpen, pageIdx, docASources, docAPages, docBSource, docBPages]);

  if (!isOpen) return null;

  const handleLoadSecondPdf = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    if (!file) return;
    e.target.value = '';
    try {
      if (docBSource) clearPdfjsCache(docBSource.id);
      const buf = await file.arrayBuffer();
      const { sourceDoc, pages } = await inspectPdfBytes(new Uint8Array(buf), file.name);
      setDocBSource(sourceDoc);
      setDocBPages(pages);
      setDocBName(file.name);
    } catch {
      // ignore
    }
  };

  const maxPages = Math.max(docAPages.length, docBPages.length || 1);

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-md p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="k-glass-modal w-full max-w-6xl h-[90vh] flex flex-col overflow-hidden"
      >
        {/* Top Bar */}
        <div className="flex flex-wrap items-center justify-between gap-3 px-6 py-4 border-b border-white/10">
          <div className="flex items-center gap-3">
            <div className="h-9 w-9 rounded-xl bg-white/5 border border-white/10 flex items-center justify-center text-[var(--k-accent)]">
              <SplitSquareHorizontal className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-white flex items-center gap-2">
                Comparateur Visuel de 2 PDF (A / B • Split • Superposition • Différences)
              </h2>
              <p className="text-xs text-[var(--k-dim)]">
                Doc A : <strong className="text-white/90">{docATitle}</strong> vs Doc B :{' '}
                <strong className="text-[var(--k-accent)]">
                  {docBName || `Page suivante (importez un 2e PDF à droite)`}
                </strong>
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            {/* 4 Comparison Modes */}
            <div className="flex rounded-xl bg-black/40 p-1 border border-white/10 gap-1">
              <button
                type="button"
                onClick={() => setViewMode('split')}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition ${
                  viewMode === 'split'
                    ? 'bg-[var(--k-accent)] text-[#0b0c10] font-semibold'
                    : 'text-[var(--k-muted)] hover:text-white'
                }`}
              >
                <SplitSquareHorizontal className="h-3.5 w-3.5" />
                Rideau A / B (Split)
              </button>
              <button
                type="button"
                onClick={() => setViewMode('side-by-side')}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition ${
                  viewMode === 'side-by-side'
                    ? 'bg-[var(--k-accent)] text-[#0b0c10] font-semibold'
                    : 'text-[var(--k-muted)] hover:text-white'
                }`}
              >
                <Columns2 className="h-3.5 w-3.5" />
                Côte à côte
              </button>
              <button
                type="button"
                onClick={() => setViewMode('overlay')}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition ${
                  viewMode === 'overlay'
                    ? 'bg-[var(--k-accent)] text-[#0b0c10] font-semibold'
                    : 'text-[var(--k-muted)] hover:text-white'
                }`}
              >
                <Layers className="h-3.5 w-3.5" />
                Superposition
              </button>
              <button
                type="button"
                onClick={() => setViewMode('diff')}
                className={`flex items-center gap-1.5 px-3 py-1.5 rounded-lg text-xs font-medium transition ${
                  viewMode === 'diff'
                    ? 'bg-[var(--k-accent)] text-[#0b0c10] font-semibold'
                    : 'text-[var(--k-muted)] hover:text-white'
                }`}
              >
                <Sparkles className="h-3.5 w-3.5" />
                Différences ({diffRatioPercent}%)
              </button>
            </div>

            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="k-btn k-btn--primary text-xs py-1.5 px-3"
            >
              <Upload className="h-3.5 w-3.5" />
              Choisir le PDF B à comparer…
            </button>
            <input
              ref={fileInputRef}
              type="file"
              accept=".pdf"
              onChange={handleLoadSecondPdf}
              className="hidden"
            />

            <button
              type="button"
              onClick={onClose}
              className="k-btn k-btn--ghost p-2 rounded-lg"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Sub-toolbar for sliders & page navigation */}
        <div className="flex flex-wrap items-center justify-between gap-4 px-6 py-2.5 bg-black/30 border-b border-white/8 text-xs">
          <div className="flex items-center gap-3">
            <button
              type="button"
              disabled={pageIdx === 0}
              onClick={() => setPageIdx((p) => Math.max(0, p - 1))}
              className="k-btn py-1 px-2"
            >
              <ChevronLeft className="h-3.5 w-3.5" />
            </button>
            <span className="font-mono text-white">
              Page {pageIdx + 1} / {maxPages}
            </span>
            <button
              type="button"
              disabled={pageIdx >= maxPages - 1}
              onClick={() => setPageIdx((p) => Math.min(maxPages - 1, p + 1))}
              className="k-btn py-1 px-2"
            >
              <ChevronRight className="h-3.5 w-3.5" />
            </button>
          </div>

          {viewMode === 'split' && (
            <div className="flex items-center gap-3">
              <span className="text-[var(--k-muted)]">Position du rideau A / B :</span>
              <input
                type="range"
                min={5}
                max={95}
                value={splitPos}
                onChange={(e) => setSplitPos(Number(e.target.value))}
                className="w-48 accent-[var(--k-accent)]"
              />
              <span className="font-mono text-[var(--k-accent)]">{splitPos}%</span>
            </div>
          )}

          {viewMode === 'overlay' && (
            <div className="flex items-center gap-3">
              <span className="text-[var(--k-muted)]">Transparence Avant / Après :</span>
              <input
                type="range"
                min={0}
                max={1}
                step={0.05}
                value={overlayOpacity}
                onChange={(e) => setOverlayOpacity(Number(e.target.value))}
                className="w-48 accent-[var(--k-accent)]"
              />
              <span className="font-mono text-[var(--k-accent)]">
                {Math.round(overlayOpacity * 100)}%
              </span>
            </div>
          )}

          {viewMode === 'diff' && (
            <div className="flex items-center gap-2">
              <span className="inline-block h-2.5 w-2.5 rounded-full bg-rose-500" />
              <span className="text-rose-300 font-medium">
                Zones modifiées mises en évidence en rouge ({diffRatioPercent}% d’écart détecté)
              </span>
            </div>
          )}
        </div>

        {/* Viewport */}
        <div className="flex-1 overflow-auto p-6 flex items-center justify-center bg-black/40">
          {viewMode === 'side-by-side' && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6 w-full max-w-5xl items-start">
              <div className="space-y-2 text-center">
                <div className="text-xs font-semibold uppercase tracking-wider text-white/75">
                  Document A — {docATitle} (P.{pageIdx + 1})
                </div>
                <div className="rounded-xl overflow-hidden border border-white/15 bg-white shadow-2xl">
                  {imgADataUrl && (
                    <img
                      src={imgADataUrl}
                      alt="Document A"
                      draggable={false}
                      className="w-full h-auto block pointer-events-none"
                    />
                  )}
                </div>
              </div>

              <div className="space-y-2 text-center">
                <div className="text-xs font-semibold uppercase tracking-wider text-[var(--k-accent)]">
                  Document B — {docBName || `Comparaison`}
                </div>
                <div className="rounded-xl overflow-hidden border border-[var(--k-accent)]/40 bg-white shadow-2xl">
                  {imgBDataUrl && (
                    <img
                      src={imgBDataUrl}
                      alt="Document B"
                      draggable={false}
                      className="w-full h-auto block pointer-events-none"
                    />
                  )}
                </div>
              </div>
            </div>
          )}

          {viewMode === 'split' && (
            <div
              onPointerMove={(e) => {
                if (e.buttons !== 1) return;
                const rect = e.currentTarget.getBoundingClientRect();
                const pct = ((e.clientX - rect.left) / rect.width) * 100;
                setSplitPos(Math.max(2, Math.min(98, Math.round(pct))));
              }}
              className="relative max-w-xl w-full rounded-xl overflow-hidden border border-white/20 bg-white shadow-2xl cursor-ew-resize select-none"
            >
              {imgBDataUrl && (
                <img
                  src={imgBDataUrl}
                  alt="Doc B"
                  draggable={false}
                  className="w-full h-auto block pointer-events-none"
                />
              )}
              {imgADataUrl && (
                <div
                  style={{ clipPath: `inset(0 ${100 - splitPos}% 0 0)` }}
                  className="absolute inset-0 pointer-events-none"
                >
                  <img
                    src={imgADataUrl}
                    alt="Doc A"
                    draggable={false}
                    className="w-full h-auto block"
                  />
                </div>
              )}
              {/* Vertical Split Handle */}
              <div
                style={{ left: `${splitPos}%` }}
                className="absolute top-0 bottom-0 w-0.5 bg-[var(--k-accent)] shadow-[0_0_12px_rgba(0,0,0,0.8)] pointer-events-none"
              >
                <div className="absolute top-1/2 -translate-y-1/2 -translate-x-1/2 h-8 w-8 rounded-full bg-[#0b0c10] border-2 border-[var(--k-accent)] flex items-center justify-center text-[10px] font-bold text-[var(--k-accent)]">
                  A|B
                </div>
              </div>
            </div>
          )}

          {viewMode === 'overlay' && (
            <div className="relative max-w-xl w-full rounded-xl overflow-hidden border border-white/20 bg-white shadow-2xl">
              {imgADataUrl && (
                <img
                  src={imgADataUrl}
                  alt="Doc A"
                  draggable={false}
                  className="w-full h-auto block pointer-events-none"
                />
              )}
              {imgBDataUrl && (
                <img
                  src={imgBDataUrl}
                  alt="Doc B"
                  draggable={false}
                  style={{ opacity: overlayOpacity }}
                  className="absolute inset-0 w-full h-full object-contain pointer-events-none mix-blend-multiply"
                />
              )}
            </div>
          )}

          {viewMode === 'diff' && (
            <div className="relative max-w-xl w-full rounded-xl overflow-hidden border border-rose-500/40 bg-white shadow-2xl">
              {diffDataUrl && (
                <img
                  src={diffDataUrl}
                  alt="Différences"
                  draggable={false}
                  className="w-full h-auto block pointer-events-none"
                />
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
