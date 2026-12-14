import React, { useEffect, useRef, useState } from 'react';
import {
  X,
  ChevronLeft,
  ChevronRight,
  Disc,
  Focus,
  PenTool,
  Eraser,
  Pin,
  Clock,
  Smartphone,
  FileText,
  Maximize2,
} from 'lucide-react';
import type {
  LoadedSourceDoc,
  MagicEnhancementConfig,
  PageAnnotation,
  PageDescriptor,
  PresentationDeckState,
} from '../types/pdf';
import { renderPageToCanvas } from '../utils/pdfEngine';

interface PresentationStageModalProps {
  isOpen: boolean;
  onClose: () => void;
  pages: PageDescriptor[];
  activePageIndex: number;
  onChangePageIndex: (nextIndex: number) => void;
  sourceDocsMap: Map<string, LoadedSourceDoc>;
  annotationsByPage: Record<string, PageAnnotation[]>;
  magic?: MagicEnhancementConfig;
  deckState?: PresentationDeckState | null;
  onCommitWhiteboardStrokesToPdf: (byPage: Record<string, PageAnnotation[]>) => void;
  onOpenQrRemoteBridge?: () => void;
  onNotify: (msg: string) => void;
}

type StagePointerMode = 'laser' | 'spotlight' | 'pen';

interface EphemeralStroke {
  color: string;
  width: number;
  points: Array<{ x: number; y: number }>; // normalized 0..1
}

export const PresentationStageModal: React.FC<PresentationStageModalProps> = ({
  isOpen,
  onClose,
  pages,
  activePageIndex,
  onChangePageIndex,
  sourceDocsMap,
  annotationsByPage,
  magic,
  deckState,
  onCommitWhiteboardStrokesToPdf,
  onOpenQrRemoteBridge,
  onNotify,
}) => {
  const stageRootRef = useRef<HTMLDivElement | null>(null);
  const slideCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const laserCanvasRef = useRef<HTMLCanvasElement | null>(null);

  const [pointerMode, setPointerMode] = useState<StagePointerMode>('laser');
  const [penColor, setPenColor] = useState('#ef4444');
  const [spotlightRadius, setSpotlightRadius] = useState(155);
  const [cursorPx, setCursorPx] = useState<{ x: number; y: number } | null>(null);
  const [showSpeakerNotes, setShowSpeakerNotes] = useState(false);
  const [elapsedSec, setElapsedSec] = useState(0);
  const [slideBoxSize, setSlideBoxSize] = useState<{ width: number; height: number }>({
    width: 960,
    height: 540,
  });

  // Ephemeral meeting whiteboard strokes keyed by pageId
  const [strokesByPage, setStrokesByPage] = useState<Record<string, EphemeralStroke[]>>({});
  const [activeStroke, setActiveStroke] = useState<EphemeralStroke | null>(null);

  const laserTrailRef = useRef<Array<{ x: number; y: number; t: number }>>([]);

  const currentPage = pages[activePageIndex] || pages[0];
  const currentSourceDoc = currentPage ? sourceDocsMap.get(currentPage.sourceDocId) : undefined;
  const currentAnnotations = currentPage ? annotationsByPage[currentPage.id] || [] : [];
  const currentStrokes = currentPage ? strokesByPage[currentPage.id] || [] : [];

  // Meeting timer
  useEffect(() => {
    if (!isOpen) return;
    setElapsedSec(0);
    setStrokesByPage({});
    const timer = window.setInterval(() => {
      setElapsedSec((s) => s + 1);
    }, 1000);
    return () => window.clearInterval(timer);
  }, [isOpen]);

  // Enter fullscreen gently when opened
  useEffect(() => {
    if (!isOpen) return;
    const el = stageRootRef.current;
    if (el && !document.fullscreenElement && el.requestFullscreen) {
      el.requestFullscreen().catch(() => {});
    }
    return () => {
      if (document.fullscreenElement && document.exitFullscreen) {
        document.exitFullscreen().catch(() => {});
      }
    };
  }, [isOpen]);

  // Keyboard shortcuts during presentation
  useEffect(() => {
    if (!isOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        onClose();
      } else if (e.key === 'ArrowRight' || e.key === ' ' || e.key === 'PageDown') {
        e.preventDefault();
        onChangePageIndex(Math.min(pages.length - 1, activePageIndex + 1));
      } else if (e.key === 'ArrowLeft' || e.key === 'PageUp') {
        e.preventDefault();
        onChangePageIndex(Math.max(0, activePageIndex - 1));
      } else if (e.key.toLowerCase() === 'l') {
        setPointerMode('laser');
      } else if (e.key.toLowerCase() === 's') {
        setPointerMode('spotlight');
      } else if (e.key.toLowerCase() === 'p') {
        setPointerMode('pen');
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [isOpen, activePageIndex, pages.length, onChangePageIndex, onClose]);

  // Render active slide/page scaled to fit viewport
  useEffect(() => {
    if (!isOpen || !currentPage || !currentSourceDoc || !slideCanvasRef.current) return;
    let cancelled = false;

    const computeAndRender = () => {
      if (!slideCanvasRef.current) return;
      const availW = Math.max(320, window.innerWidth - 96);
      const availH = Math.max(240, window.innerHeight - 136);
      const isRotated90 = currentPage.rotation % 180 !== 0;
      const baseW = isRotated90 ? currentPage.height : currentPage.width;
      const baseH = isRotated90 ? currentPage.width : currentPage.height;
      const fitScale = Math.min(availW / Math.max(1, baseW), availH / Math.max(1, baseH));

      renderPageToCanvas(
        currentSourceDoc,
        currentPage,
        slideCanvasRef.current,
        fitScale,
        true,
        magic
      )
        .then((dims) => {
          if (!cancelled) setSlideBoxSize(dims);
        })
        .catch(() => {});
    };

    computeAndRender();
    window.addEventListener('resize', computeAndRender);
    return () => {
      cancelled = true;
      window.removeEventListener('resize', computeAndRender);
    };
  }, [isOpen, currentPage, currentSourceDoc, magic]);

  // 60fps Laser Trail animation loop
  useEffect(() => {
    if (!isOpen) return;
    let rafId = 0;

    const renderLaser = () => {
      const canvas = laserCanvasRef.current;
      if (canvas) {
        if (canvas.width !== slideBoxSize.width) canvas.width = slideBoxSize.width;
        if (canvas.height !== slideBoxSize.height) canvas.height = slideBoxSize.height;
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.clearRect(0, 0, canvas.width, canvas.height);
          const now = performance.now();
          laserTrailRef.current = laserTrailRef.current.filter((p) => now - p.t < 420);

          if (pointerMode === 'laser' && laserTrailRef.current.length > 0) {
            const pts = laserTrailRef.current;
            for (let i = 1; i < pts.length; i++) {
              const age = (now - pts[i].t) / 420;
              const alpha = Math.max(0, 1 - age);
              ctx.beginPath();
              ctx.strokeStyle = `rgba(239, 68, 68, ${alpha * 0.85})`;
              ctx.lineWidth = Math.max(2, 7 * alpha);
              ctx.lineCap = 'round';
              ctx.moveTo(pts[i - 1].x, pts[i - 1].y);
              ctx.lineTo(pts[i].x, pts[i].y);
              ctx.stroke();
            }

            const head = pts[pts.length - 1];
            const grad = ctx.createRadialGradient(head.x, head.y, 1, head.x, head.y, 16);
            grad.addColorStop(0, 'rgba(255, 255, 255, 1)');
            grad.addColorStop(0.35, 'rgba(239, 68, 68, 0.95)');
            grad.addColorStop(1, 'rgba(239, 68, 68, 0)');
            ctx.fillStyle = grad;
            ctx.beginPath();
            ctx.arc(head.x, head.y, 16, 0, Math.PI * 2);
            ctx.fill();
          }
        }
      }
      rafId = requestAnimationFrame(renderLaser);
    };

    rafId = requestAnimationFrame(renderLaser);
    return () => cancelAnimationFrame(rafId);
  }, [isOpen, pointerMode, slideBoxSize]);

  if (!isOpen || !currentPage) return null;

  const totalStrokesCount = Object.values(strokesByPage).reduce(
    (acc, arr) => acc + arr.length,
    0
  );

  const handleSaveStrokesToPdf = () => {
    if (totalStrokesCount === 0) return;
    const toCommit: Record<string, PageAnnotation[]> = {};

    for (const [pageId, strokes] of Object.entries(strokesByPage)) {
      if (!strokes.length) continue;
      toCommit[pageId] = strokes.map((st, idx) => {
        let minX = 1;
        let minY = 1;
        let maxX = 0;
        let maxY = 0;
        for (const pt of st.points) {
          if (pt.x < minX) minX = pt.x;
          if (pt.y < minY) minY = pt.y;
          if (pt.x > maxX) maxX = pt.x;
          if (pt.y > maxY) maxY = pt.y;
        }
        const pad = 0.012;
        const bx = Math.max(0, minX - pad);
        const by = Math.max(0, minY - pad);
        return {
          id: `ann_stage_${Date.now()}_${idx}`,
          pageId,
          type: 'freehand',
          x: bx,
          y: by,
          width: Math.max(0.03, Math.min(1 - bx, maxX - minX + pad * 2)),
          height: Math.max(0.03, Math.min(1 - by, maxY - minY + pad * 2)),
          color: st.color,
          borderWidth: st.width,
          points: st.points,
        };
      });
    }

    onCommitWhiteboardStrokesToPdf(toCommit);
    setStrokesByPage({});
    onNotify(`📌 ${totalStrokesCount} annotation(s) de réunion conservée(s) sur le PDF !`);
  };

  const mm = String(Math.floor(elapsedSec / 60)).padStart(2, '0');
  const ss = String(elapsedSec % 60).padStart(2, '0');
  const currentNotes = deckState?.slideNotes?.[currentPage.id];

  return (
    <div
      ref={stageRootRef}
      className="fixed inset-0 z-[90] flex flex-col items-center justify-between bg-[#06070b] text-white select-none overflow-hidden"
    >
      {/* Top subtle meeting bar */}
      <div className="w-full flex items-center justify-between px-6 py-3 bg-gradient-to-b from-black/80 to-transparent z-30">
        <div className="flex items-center gap-3">
          <span className="rounded-full bg-rose-500/20 border border-rose-400/40 px-2.5 py-0.5 text-[11px] font-bold text-rose-200 flex items-center gap-1.5">
            <span className="h-2 w-2 rounded-full bg-rose-500 animate-pulse" />
            SCÈNE PRÉSENTATION
          </span>
          <span className="text-xs text-white/70 font-mono flex items-center gap-1">
            <Clock className="h-3.5 w-3.5 text-[var(--k-accent)]" />
            {mm}:{ss}
          </span>
          <span className="text-xs text-white/50">
            Slide {activePageIndex + 1} / {pages.length}
          </span>
        </div>

        <div className="flex items-center gap-2">
          {currentNotes && (
            <button
              type="button"
              onClick={() => setShowSpeakerNotes((v) => !v)}
              className={`rounded-xl px-3 py-1.5 text-xs font-medium border transition flex items-center gap-1.5 ${
                showSpeakerNotes
                  ? 'bg-violet-500/25 border-violet-400/50 text-violet-200'
                  : 'bg-white/8 border-white/12 text-white/80 hover:bg-white/15'
              }`}
            >
              <FileText className="h-3.5 w-3.5" />
              Notes de l’orateur
            </button>
          )}

          {onOpenQrRemoteBridge && (
            <button
              type="button"
              onClick={onOpenQrRemoteBridge}
              title="Piloter les slides à distance avec votre smartphone via QR Code"
              className="rounded-xl px-3 py-1.5 text-xs font-medium bg-white/8 hover:bg-white/15 border border-white/12 flex items-center gap-1.5 transition"
            >
              <Smartphone className="h-3.5 w-3.5 text-[var(--k-accent)]" />
              Télécommande QR
            </button>
          )}

          <button
            type="button"
            onClick={() => {
              if (!document.fullscreenElement && stageRootRef.current?.requestFullscreen) {
                stageRootRef.current.requestFullscreen().catch(() => {});
              }
            }}
            title="Plein écran (F11)"
            className="rounded-xl p-1.5 bg-white/8 hover:bg-white/15 border border-white/12 text-white/80"
          >
            <Maximize2 className="h-4 w-4" />
          </button>

          <button
            type="button"
            onClick={onClose}
            className="rounded-xl px-3 py-1.5 text-xs font-semibold bg-rose-500/20 hover:bg-rose-500/35 border border-rose-400/40 text-rose-200 flex items-center gap-1"
          >
            <X className="h-3.5 w-3.5" />
            Quitter (Échap)
          </button>
        </div>
      </div>

      {/* Center Stage */}
      <div className="relative flex-1 w-full flex items-center justify-center px-12">
        <div
          onWheel={(e) => {
            if (pointerMode === 'spotlight') {
              setSpotlightRadius((r) =>
                Math.max(70, Math.min(360, r + (e.deltaY < 0 ? 18 : -18)))
              );
            }
          }}
          onPointerDown={(e) => {
            if (pointerMode !== 'pen') return;
            const rect = e.currentTarget.getBoundingClientRect();
            const nx = (e.clientX - rect.left) / Math.max(1, rect.width);
            const ny = (e.clientY - rect.top) / Math.max(1, rect.height);
            e.currentTarget.setPointerCapture(e.pointerId);
            setActiveStroke({
              color: penColor,
              width: 3.5,
              points: [{ x: nx, y: ny }],
            });
          }}
          onPointerMove={(e) => {
            const rect = e.currentTarget.getBoundingClientRect();
            const px = e.clientX - rect.left;
            const py = e.clientY - rect.top;
            setCursorPx({ x: px, y: py });

            if (pointerMode === 'laser') {
              laserTrailRef.current.push({ x: px, y: py, t: performance.now() });
            } else if (pointerMode === 'pen' && activeStroke) {
              const nx = Math.max(0, Math.min(1, px / Math.max(1, rect.width)));
              const ny = Math.max(0, Math.min(1, py / Math.max(1, rect.height)));
              setActiveStroke((prev) =>
                prev ? { ...prev, points: [...prev.points, { x: nx, y: ny }] } : null
              );
            }
          }}
          onPointerUp={() => {
            if (pointerMode === 'pen' && activeStroke && activeStroke.points.length > 1) {
              setStrokesByPage((prev) => ({
                ...prev,
                [currentPage.id]: [...(prev[currentPage.id] || []), activeStroke],
              }));
            }
            setActiveStroke(null);
          }}
          onPointerLeave={() => {
            setCursorPx(null);
          }}
          style={{
            width: `${slideBoxSize.width}px`,
            height: `${slideBoxSize.height}px`,
          }}
          className={`relative rounded-xl shadow-[0_30px_90px_rgba(0,0,0,0.92)] overflow-hidden bg-white ${
            pointerMode === 'laser' ? 'cursor-none' : 'cursor-crosshair'
          }`}
        >
          {/* Base PDF / Keynote Slide Canvas */}
          <canvas ref={slideCanvasRef} className="block pointer-events-none" />

          {/* Read-only placed annotations on this slide */}
          <div className="pointer-events-none absolute inset-0">
            {currentAnnotations.map((ann) => {
              const lx = ann.x * slideBoxSize.width;
              const ty = ann.y * slideBoxSize.height;
              const w = ann.width * slideBoxSize.width;
              const h = ann.height * slideBoxSize.height;
              return (
                <div
                  key={ann.id}
                  style={{
                    left: `${lx}px`,
                    top: `${ty}px`,
                    width: `${w}px`,
                    height: `${h}px`,
                    opacity: ann.opacity ?? 1,
                  }}
                  className="absolute"
                >
                  {ann.imageDataUrl && (
                    <img
                      src={ann.imageDataUrl}
                      alt=""
                      style={{
                        borderRadius: ann.borderRadius ? `${ann.borderRadius}px` : undefined,
                      }}
                      className="w-full h-full object-contain"
                    />
                  )}
                  {(ann.type === 'text' || ann.type === 'date' || ann.type === 'blur-card') && (
                    <div
                      style={{
                        fontSize: `${(ann.fontSize || 15) * (slideBoxSize.width / Math.max(1, currentPage.width))}px`,
                        color: ann.color || '#0f172a',
                        backgroundColor: ann.backgroundColor || 'transparent',
                        fontWeight: ann.fontWeight || '500',
                        backdropFilter:
                          ann.type === 'blur-card'
                            ? `blur(${ann.blurRadius ?? 14}px)`
                            : undefined,
                        borderRadius: ann.borderRadius ? `${ann.borderRadius}px` : undefined,
                        padding: ann.padding ? `${ann.padding}px` : '4px',
                        whiteSpace: 'pre-wrap',
                      }}
                      className="w-full h-full overflow-hidden"
                    >
                      {ann.text}
                    </div>
                  )}
                  {ann.type === 'highlight' && (
                    <div
                      style={{
                        backgroundColor: ann.color || '#facc15',
                        opacity: ann.opacity ?? 0.38,
                      }}
                      className="w-full h-full"
                    />
                  )}
                </div>
              );
            })}
          </div>

          {/* Ephemeral Meeting Whiteboard SVG Layer */}
          <svg className="pointer-events-none absolute inset-0 w-full h-full">
            {[...currentStrokes, ...(activeStroke ? [activeStroke] : [])].map((st, idx) => (
              <polyline
                key={idx}
                fill="none"
                stroke={st.color}
                strokeWidth={st.width}
                strokeLinecap="round"
                strokeLinejoin="round"
                points={st.points
                  .map((p) => `${p.x * slideBoxSize.width},${p.y * slideBoxSize.height}`)
                  .join(' ')}
              />
            ))}
          </svg>

          {/* Spotlight Focus Dimmer Mask */}
          {pointerMode === 'spotlight' && cursorPx && (
            <div
              style={{
                background: `radial-gradient(circle ${spotlightRadius}px at ${cursorPx.x}px ${cursorPx.y}px, transparent 0%, transparent 78%, rgba(4, 6, 14, 0.78) 100%)`,
              }}
              className="pointer-events-none absolute inset-0 transition-opacity"
            />
          )}

          {/* Laser Pointer Canvas */}
          <canvas
            ref={laserCanvasRef}
            className="pointer-events-none absolute inset-0 w-full h-full"
          />
        </div>

        {/* Optional Keynote Speaker Notes Card */}
        {showSpeakerNotes && currentNotes && (
          <div className="absolute right-6 top-4 w-80 max-h-[70vh] overflow-y-auto rounded-2xl bg-[#0d1018]/95 border border-violet-400/35 p-4 shadow-2xl z-30">
            <div className="text-[11px] font-bold uppercase tracking-wider text-violet-300 mb-2">
              Notes extraites de la Slide {activePageIndex + 1}
            </div>
            <div className="text-xs text-white/85 whitespace-pre-wrap leading-relaxed">
              {currentNotes}
            </div>
          </div>
        )}
      </div>

      {/* Bottom Floating Stage Control Dock */}
      <div className="mb-5 z-30 flex flex-wrap items-center gap-2 rounded-2xl bg-[#0e111a]/92 border border-white/15 px-4 py-2 shadow-2xl backdrop-blur-xl">
        <button
          type="button"
          disabled={activePageIndex <= 0}
          onClick={() => onChangePageIndex(Math.max(0, activePageIndex - 1))}
          className="rounded-xl p-2 hover:bg-white/10 disabled:opacity-30 transition"
          title="Slide précédente (←)"
        >
          <ChevronLeft className="h-4 w-4" />
        </button>

        <span className="text-xs font-mono font-bold px-2">
          {activePageIndex + 1} / {pages.length}
        </span>

        <button
          type="button"
          disabled={activePageIndex >= pages.length - 1}
          onClick={() => onChangePageIndex(Math.min(pages.length - 1, activePageIndex + 1))}
          className="rounded-xl p-2 hover:bg-white/10 disabled:opacity-30 transition"
          title="Slide suivante (→ / Espace)"
        >
          <ChevronRight className="h-4 w-4" />
        </button>

        <div className="h-5 w-px bg-white/15 mx-1" />

        <button
          type="button"
          onClick={() => setPointerMode('laser')}
          className={`flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold transition ${
            pointerMode === 'laser'
              ? 'bg-rose-500 text-white shadow'
              : 'text-white/75 hover:bg-white/10'
          }`}
        >
          <Disc className="h-3.5 w-3.5" />
          Laser (L)
        </button>

        <button
          type="button"
          onClick={() => setPointerMode('spotlight')}
          className={`flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold transition ${
            pointerMode === 'spotlight'
              ? 'bg-amber-400 text-black shadow'
              : 'text-white/75 hover:bg-white/10'
          }`}
          title="Molette souris pour ajuster le rayon du projecteur"
        >
          <Focus className="h-3.5 w-3.5" />
          Projecteur (S)
        </button>

        <button
          type="button"
          onClick={() => setPointerMode('pen')}
          className={`flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-semibold transition ${
            pointerMode === 'pen'
              ? 'bg-[var(--k-accent)] text-black shadow'
              : 'text-white/75 hover:bg-white/10'
          }`}
        >
          <PenTool className="h-3.5 w-3.5" />
          Feutre Réunion (P)
        </button>

        {pointerMode === 'pen' && (
          <div className="flex items-center gap-1 pl-1">
            {['#ef4444', '#facc15', '#22c55e', '#38bdf8'].map((c) => (
              <button
                key={c}
                type="button"
                onClick={() => setPenColor(c)}
                style={{ backgroundColor: c }}
                className={`h-5 w-5 rounded-full border-2 transition ${
                  penColor === c ? 'border-white scale-110' : 'border-transparent opacity-70'
                }`}
              />
            ))}
          </div>
        )}

        {totalStrokesCount > 0 && (
          <>
            <div className="h-5 w-px bg-white/15 mx-1" />
            <button
              type="button"
              onClick={() => setStrokesByPage({})}
              className="flex items-center gap-1 rounded-xl px-2.5 py-1.5 text-xs text-white/75 hover:bg-white/10"
              title="Effacer les traits du tableau blanc"
            >
              <Eraser className="h-3.5 w-3.5 text-rose-300" />
              Effacer
            </button>

            <button
              type="button"
              onClick={handleSaveStrokesToPdf}
              className="flex items-center gap-1.5 rounded-xl px-3 py-1.5 text-xs font-bold bg-emerald-500/20 border border-emerald-400/40 text-emerald-200 hover:bg-emerald-500/30 transition"
            >
              <Pin className="h-3.5 w-3.5" />
              Conserver sur le PDF ({totalStrokesCount})
            </button>
          </>
        )}
      </div>
    </div>
  );
};
