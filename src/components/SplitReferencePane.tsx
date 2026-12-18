import React, { useEffect, useRef, useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  Columns2,
  X,
  ZoomIn,
  ZoomOut,
  FileText,
  ArrowLeftRight,
} from 'lucide-react';
import type {
  LoadedSourceDoc,
  MagicEnhancementConfig,
  PageDescriptor,
  ReadingComfortMode,
} from '../types/pdf';
import { renderPageToCanvas } from '../utils/pdfEngine';
import { KaonaSelect } from './KaonaSelect';

export interface SplitSecondaryDocOption {
  id: string;
  label: string;
  sourceDocs: LoadedSourceDoc[];
  pages: PageDescriptor[];
}

interface SplitReferencePaneProps {
  currentDocLabel: string;
  currentSourceDocs: LoadedSourceDoc[];
  currentPages: PageDescriptor[];
  otherTabOptions: SplitSecondaryDocOption[];
  initialPageIndex?: number;
  readingComfortMode?: ReadingComfortMode;
  magic?: MagicEnhancementConfig;
  onSyncJumpMainToPage?: (pageIndex: number) => void;
  onClose: () => void;
}

export const SplitReferencePane: React.FC<SplitReferencePaneProps> = ({
  currentDocLabel,
  currentSourceDocs,
  currentPages,
  otherTabOptions,
  initialPageIndex = 0,
  readingComfortMode = 'normal',
  magic,
  onSyncJumpMainToPage,
  onClose,
}) => {
  const [selectedSourceId, setSelectedSourceId] = useState<string>('__same__');
  const [pageIdx, setPageIdx] = useState<number>(() =>
    Math.min(
      Math.max(0, currentPages.length > 1 ? Math.min(currentPages.length - 1, initialPageIndex + 1) : 0),
      Math.max(0, currentPages.length - 1)
    )
  );
  const [zoom, setZoom] = useState<number>(0.88);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [canvasDims, setCanvasDims] = useState<{ width: number; height: number }>({
    width: 520,
    height: 735,
  });

  const activeData = React.useMemo(() => {
    if (selectedSourceId === '__same__') {
      return {
        label: `${currentDocLabel} (Référence / Annexe)`,
        sourceDocs: currentSourceDocs,
        pages: currentPages,
      };
    }
    const found = otherTabOptions.find((o) => o.id === selectedSourceId);
    if (found) return found;
    return {
      label: currentDocLabel,
      sourceDocs: currentSourceDocs,
      pages: currentPages,
    };
  }, [selectedSourceId, currentDocLabel, currentSourceDocs, currentPages, otherTabOptions]);

  const safeIdx = Math.max(0, Math.min(pageIdx, Math.max(0, activeData.pages.length - 1)));
  const activePage = activeData.pages[safeIdx];
  const activeSourceDoc = activePage
    ? activeData.sourceDocs.find((d) => d.id === activePage.sourceDocId)
    : undefined;

  useEffect(() => {
    if (pageIdx >= activeData.pages.length && activeData.pages.length > 0) {
      setPageIdx(activeData.pages.length - 1);
    }
  }, [activeData.pages.length, pageIdx]);

  useEffect(() => {
    let cancelled = false;
    if (!activeSourceDoc || !activePage || !canvasRef.current) return;
    renderPageToCanvas(activeSourceDoc, activePage, canvasRef.current, zoom, true, magic)
      .then((dims) => {
        if (!cancelled) setCanvasDims(dims);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [
    activeSourceDoc,
    activePage?.id,
    activePage?.sourcePageIndex,
    activePage?.rotation,
    activePage?.cropBox,
    zoom,
    magic,
  ]);

  const canvasFilterStyle =
    readingComfortMode === 'dark-paper' ||
    readingComfortMode === 'oled-black' ||
    readingComfortMode === 'ocean-midnight'
      ? 'invert(0.91) hue-rotate(180deg) contrast(1.04)'
      : readingComfortMode === 'violet-kaona'
      ? 'invert(0.91) hue-rotate(210deg) saturate(1.15)'
      : readingComfortMode === 'emerald-cyber'
      ? 'invert(0.91) hue-rotate(145deg) saturate(1.1)'
      : readingComfortMode === 'sepia' || readingComfortMode === 'claude-warm'
      ? 'sepia(0.28) brightness(0.97) contrast(1.02)'
      : readingComfortMode === 'rose-dawn'
      ? 'sepia(0.18) hue-rotate(315deg) brightness(0.98)'
      : undefined;

  return (
    <aside className="flex flex-col h-full w-full lg:w-[46%] xl:w-[48%] shrink-0 border-l border-white/12 bg-[#0b0d14]/95 backdrop-blur-xl">
      {/* Split View Header Bar */}
      <div className="flex flex-wrap items-center justify-between gap-2 px-3 py-2 border-b border-white/10 bg-black/40">
        <div className="flex items-center gap-2 min-w-0 flex-1">
          <Columns2 className="h-4 w-4 text-[var(--k-accent)] shrink-0" />
          <KaonaSelect
            value={selectedSourceId}
            onChange={(e) => {
              setSelectedSourceId(e.target.value);
              setPageIdx(0);
            }}
            className="rounded-lg border border-white/15 bg-black/60 px-2.5 py-1 text-xs font-medium text-white max-w-[230px] truncate focus:border-[var(--k-accent)] focus:outline-none"
            title="Choisir le document affiché dans le volet secondaire"
          >
            <option value="__same__">Même PDF : {currentDocLabel}</option>
            {otherTabOptions.map((opt) => (
              <option key={opt.id} value={opt.id}>
                Onglet : {opt.label} ({opt.pages.length} p.)
              </option>
            ))}
          </KaonaSelect>
        </div>

        {/* Independent Page Stepper & Zoom */}
        <div className="flex items-center gap-1">
          <button
            type="button"
            disabled={safeIdx <= 0}
            onClick={() => setPageIdx((p) => Math.max(0, p - 1))}
            className="k-btn k-btn k-btn--icon--ghost p-1 rounded-lg disabled:opacity-35"
            title="Page précédente (Volet Référence)"
          >
            <ChevronLeft className="h-3.5 w-3.5" />
          </button>

          <div className="flex items-center gap-1 text-[11px] font-mono text-slate-300 px-1">
            <input
              type="number"
              min={1}
              max={Math.max(1, activeData.pages.length)}
              value={safeIdx + 1}
              onChange={(e) => {
                const v = Math.max(
                  1,
                  Math.min(activeData.pages.length, Number(e.target.value) || 1)
                );
                setPageIdx(v - 1);
              }}
              className="w-11 rounded bg-white/8 border border-white/12 px-1 py-0.5 text-center text-[11px] text-white"
            />
            <span className="text-slate-500">/ {activeData.pages.length}</span>
          </div>

          <button
            type="button"
            disabled={safeIdx >= activeData.pages.length - 1}
            onClick={() =>
              setPageIdx((p) => Math.min(activeData.pages.length - 1, p + 1))
            }
            className="k-btn k-btn k-btn--icon--ghost p-1 rounded-lg disabled:opacity-35"
            title="Page suivante (Volet Référence)"
          >
            <ChevronRight className="h-3.5 w-3.5" />
          </button>

          <div className="h-3.5 w-px bg-white/10 mx-0.5" />

          <button
            type="button"
            onClick={() => setZoom((z) => Math.max(0.45, Number((z - 0.12).toFixed(2))))}
            className="k-btn k-btn k-btn--icon--ghost p-1 rounded-lg"
            title="Dézoomer le volet droit"
          >
            <ZoomOut className="h-3.5 w-3.5" />
          </button>
          <span className="text-[10.5px] font-mono text-slate-400 w-9 text-center">
            {Math.round(zoom * 100)}%
          </span>
          <button
            type="button"
            onClick={() => setZoom((z) => Math.min(2.4, Number((z + 0.12).toFixed(2))))}
            className="k-btn k-btn k-btn--icon--ghost p-1 rounded-lg"
            title="Zoomer le volet droit"
          >
            <ZoomIn className="h-3.5 w-3.5" />
          </button>

          {selectedSourceId === '__same__' && onSyncJumpMainToPage && (
            <button
              type="button"
              onClick={() => onSyncJumpMainToPage(safeIdx)}
              className="k-btn k-btn k-btn--icon--ghost p-1 rounded-lg text-[var(--k-accent)]"
              title="Envoyer cette page vers l'éditeur principal à gauche"
            >
              <ArrowLeftRight className="h-3.5 w-3.5" />
            </button>
          )}

          <button
            type="button"
            onClick={onClose}
            className="k-btn k-btn k-btn--icon--ghost p-1 rounded-lg text-slate-400 hover:text-white ml-0.5"
            title="Fermer la Vue Scindée (Split View)"
          >
            <X className="h-4 w-4" />
          </button>
        </div>
      </div>

      {/* Independent Scrollable Canvas Viewport */}
      <div className="flex-1 overflow-auto p-5 flex justify-center items-start">
        {activePage && activeSourceDoc ? (
          <div
            style={{
              width: `${canvasDims.width}px`,
              height: `${canvasDims.height}px`,
            }}
            className="relative rounded-lg bg-white shadow-[0_20px_55px_rgba(0,0,0,0.75)] ring-1 ring-white/15 shrink-0"
          >
            <canvas
              ref={canvasRef}
              style={{ filter: canvasFilterStyle }}
              className="block rounded-lg"
            />
            <div className="pointer-events-none absolute bottom-2 right-2 rounded-full bg-black/70 border border-white/15 px-2.5 py-0.5 text-[10px] font-mono text-slate-200">
              Réf. p. {safeIdx + 1} / {activeData.pages.length}
            </div>
          </div>
        ) : (
          <div className="my-auto text-center text-xs text-slate-400 space-y-2">
            <FileText className="h-7 w-7 mx-auto text-slate-500" />
            <div>Aucune page à afficher dans la vue scindée.</div>
          </div>
        )}
      </div>
    </aside>
  );
};
