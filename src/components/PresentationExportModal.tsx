import React, { useEffect, useRef, useState } from 'react';
import {
  X,
  Presentation,
  Film,
  Download,
  Sparkles,
  Mic,
  Play,
  Square,
  Check,
  Layers,
  FileText,
} from 'lucide-react';
import type {
  DocumentMetadata,
  LoadedSourceDoc,
  MagicEnhancementConfig,
  PageAnnotation,
  PageDescriptor,
  PresentationDeckState,
  WatermarkConfig,
} from '../types/pdf';
import {
  type PptxAspectPreset,
  type PptxExportMode,
  type VideoResolutionPreset,
  type VideoTransitionStyle,
  exportWorkspaceToPptxBytes,
  exportWorkspaceToWebmVideo,
  renderSlideVideoFrame,
  renderSlidesToCanvases,
} from '../utils/presentationVideoExporter';
import { formatBytes } from '../utils/pdfEngine';
import { KaonaSelect } from './KaonaSelect';

interface PresentationExportModalProps {
  isOpen: boolean;
  initialTab?: 'pptx' | 'video';
  onClose: () => void;
  sourceDocs: LoadedSourceDoc[];
  pages: PageDescriptor[];
  annotations: PageAnnotation[];
  watermark: WatermarkConfig;
  metadata: DocumentMetadata;
  magic?: MagicEnhancementConfig;
  deckState?: PresentationDeckState | null;
  onSaveBytesToDisk: (
    bytes: Uint8Array,
    suggestedName: string,
    mimeType: string,
    ext: string
  ) => Promise<void>;
  onNotify: (msg: string) => void;
}

const TRANSITION_CARDS: Array<{
  id: VideoTransitionStyle;
  label: string;
  desc: string;
}> = [
  {
    id: 'push-slide',
    label: 'Glissement doux',
    desc: 'Translation fluide avec parallaxe douce',
  },
  {
    id: 'crossfade',
    label: 'Fondu Croisé',
    desc: 'Transition éditoriale sobre et continue',
  },
  {
    id: 'ken-burns',
    label: 'Zoom Cinématique',
    desc: 'Léger mouvement de caméra lent + fondu',
  },
  {
    id: 'card-3d',
    label: 'Carte Flottante 3D',
    desc: 'Effet de profondeur sur fond studio Kaona',
  },
  {
    id: 'none',
    label: 'Coupure Franche',
    desc: 'Passage direct sans animation',
  },
];

export const PresentationExportModal: React.FC<PresentationExportModalProps> = ({
  isOpen,
  initialTab = 'pptx',
  onClose,
  sourceDocs,
  pages,
  annotations,
  watermark,
  metadata,
  magic,
  deckState,
  onSaveBytesToDisk,
  onNotify,
}) => {
  const [tab, setTab] = useState<'pptx' | 'video'>(initialTab);

  // PPTX state
  const [pptxMode, setPptxMode] = useState<PptxExportMode>('editable-hybrid');
  const [pptxAspect, setPptxAspect] = useState<PptxAspectPreset>(
    pages[0] && pages[0].width > pages[0].height ? 'widescreen-16x9' : 'match-first-page'
  );
  const [includeNotes, setIncludeNotes] = useState<boolean>(true);
  const [isExportingPptx, setIsExportingPptx] = useState<boolean>(false);
  const [pptxProgress, setPptxProgress] = useState<{ pct: number; label: string } | null>(
    null
  );

  // Video .webm state
  const [transition, setTransition] = useState<VideoTransitionStyle>('push-slide');
  const [slideDurationSec, setSlideDurationSec] = useState<number>(3.5);
  const [transitionDurationSec, setTransitionDurationSec] = useState<number>(0.75);
  const [resolution, setResolution] = useState<VideoResolutionPreset>('1080p');
  const [fps, setFps] = useState<30 | 60>(30);
  const [ambientBackdrop, setAmbientBackdrop] = useState<
    'obsidian' | 'violet-aura' | 'ivory-warm'
  >('obsidian');
  const [includeMic, setIncludeMic] = useState<boolean>(false);

  const [previewSlides, setPreviewSlides] = useState<HTMLCanvasElement[]>([]);
  const [isLoadingPreview, setIsLoadingPreview] = useState<boolean>(false);
  const [isRecordingVideo, setIsRecordingVideo] = useState<boolean>(false);
  const [videoProgress, setVideoProgress] = useState<{
    pct: number;
    slideIdx: number;
  } | null>(null);

  const previewCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const abortControllerRef = useRef<AbortController | null>(null);

  useEffect(() => {
    if (isOpen) {
      setTab(initialTab);
      setPptxAspect(
        pages[0] && pages[0].width > pages[0].height
          ? 'widescreen-16x9'
          : 'match-first-page'
      );
    }
  }, [isOpen, initialTab, pages]);

  // Pre-render first 3 slides at medium DPI for live interactive transition preview when Video tab opens
  useEffect(() => {
    if (!isOpen || tab !== 'video' || pages.length === 0 || isRecordingVideo) return;
    let cancelled = false;
    setIsLoadingPreview(true);
    renderSlidesToCanvases({
      sourceDocs,
      pages: pages.slice(0, Math.min(3, pages.length)),
      annotations,
      watermark,
      metadata,
      magic,
      dpiScale: 1.15,
    })
      .then((canvases) => {
        if (!cancelled) {
          setPreviewSlides(canvases);
          setIsLoadingPreview(false);
        }
      })
      .catch(() => {
        if (!cancelled) setIsLoadingPreview(false);
      });
    return () => {
      cancelled = true;
    };
  }, [isOpen, tab, pages, sourceDocs, annotations, watermark, metadata, magic, isRecordingVideo]);

  // Animate preview canvas when idle on Video tab
  useEffect(() => {
    if (!isOpen || tab !== 'video' || isRecordingVideo || previewSlides.length === 0) {
      return;
    }
    let rafId = 0;
    const start = performance.now();

    const loop = (now: number) => {
      const cv = previewCanvasRef.current;
      if (cv) {
        const ctx = cv.getContext('2d');
        if (ctx) {
          const cycleMs = 3200;
          const phase = ((now - start) % (cycleMs * previewSlides.length)) / cycleMs;
          const idx = Math.floor(phase) % previewSlides.length;
          const local = phase - Math.floor(phase);
          const holdEnd = 0.68;
          const holdProg = Math.min(1, local / holdEnd);
          const transProg =
            previewSlides.length > 1 && local > holdEnd
              ? (local - holdEnd) / (1 - holdEnd)
              : 0;
          const nextIdx = (idx + 1) % previewSlides.length;

          renderSlideVideoFrame(
            ctx,
            cv.width,
            cv.height,
            previewSlides[idx],
            previewSlides.length > 1 ? previewSlides[nextIdx] : null,
            holdProg,
            transProg,
            transition,
            ambientBackdrop
          );
        }
      }
      rafId = requestAnimationFrame(loop);
    };

    rafId = requestAnimationFrame(loop);
    return () => cancelAnimationFrame(rafId);
  }, [isOpen, tab, isRecordingVideo, previewSlides, transition, ambientBackdrop]);

  if (!isOpen) return null;

  const baseFileName =
    (metadata.title || 'presentation-kaona')
      .replace(/[^a-zA-Z0-9_\u00C0-\u017F-]+/g, '-')
      .replace(/^-+|-+$/g, '') || 'presentation-kaona';

  const handleExportPptx = async () => {
    if (pages.length === 0) return;
    setIsExportingPptx(true);
    setPptxProgress({ pct: 5, label: 'Initialisation OpenXML…' });
    try {
      const bytes = await exportWorkspaceToPptxBytes({
        sourceDocs,
        pages,
        annotations,
        watermark,
        metadata,
        magic,
        deckState,
        options: {
          mode: pptxMode,
          aspectPreset: pptxAspect,
          includeSpeakerNotes: includeNotes,
          dpiScale: 2.0,
          onProgress: (pct, label) => setPptxProgress({ pct, label }),
        },
      });
      await onSaveBytesToDisk(
        bytes,
        `${baseFileName}.pptx`,
        'application/vnd.openxmlformats-officedocument.presentationml.presentation',
        'pptx'
      );
      onNotify(`Présentation PowerPoint .pptx générée (${formatBytes(bytes.byteLength)}) !`);
    } catch (err) {
      console.error('PPTX export failed:', err);
      onNotify('Erreur lors de la génération du fichier .pptx');
    } finally {
      setIsExportingPptx(false);
      setPptxProgress(null);
    }
  };

  const handleStartVideoExport = async () => {
    if (pages.length === 0) return;
    const ctrl = new AbortController();
    abortControllerRef.current = ctrl;
    setIsRecordingVideo(true);
    setVideoProgress({ pct: 2, slideIdx: 0 });

    try {
      const hdSlides = await renderSlidesToCanvases({
        sourceDocs,
        pages,
        annotations,
        watermark,
        metadata,
        magic,
        dpiScale: resolution === '1080p' ? 2.1 : 1.5,
      });

      if (ctrl.signal.aborted) return;

      const result = await exportWorkspaceToWebmVideo({
        slideCanvases: hdSlides,
        options: {
          transition,
          slideDurationSec,
          transitionDurationSec,
          resolution,
          fps,
          ambientBackdrop,
          includeMicrophoneAudio: includeMic,
          signal: ctrl.signal,
          onProgress: (pct, slideIdx, liveCanvas) => {
            setVideoProgress({ pct, slideIdx });
            const prevCv = previewCanvasRef.current;
            if (prevCv) {
              const pctx = prevCv.getContext('2d');
              if (pctx) {
                pctx.clearRect(0, 0, prevCv.width, prevCv.height);
                pctx.drawImage(liveCanvas, 0, 0, prevCv.width, prevCv.height);
              }
            }
          },
        },
      });

      await onSaveBytesToDisk(
        result.bytes,
        `${baseFileName}.webm`,
        result.mimeType,
        'webm'
      );
      onNotify(
        `Capsule vidéo .webm exportée (${result.durationSec}s • ${formatBytes(result.bytes.byteLength)}) !`
      );
    } catch (err) {
      if (!ctrl.signal.aborted) {
        console.error('Video export error:', err);
        onNotify('Erreur lors de l’encodage de la capsule vidéo .webm');
      } else {
        onNotify('Encodage vidéo annulé');
      }
    } finally {
      setIsRecordingVideo(false);
      setVideoProgress(null);
      abortControllerRef.current = null;
    }
  };

  const estimatedTotalVideoSec =
    Math.round(
      (pages.length *
        Math.max(
          0.5,
          slideDurationSec -
            (transition === 'none' || pages.length <= 1 ? 0 : transitionDurationSec)
        ) +
        Math.max(0, pages.length - 1) *
          (transition === 'none' || pages.length <= 1 ? 0 : transitionDurationSec) +
        0.35) *
        10
    ) / 10;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-md p-4"
      onClick={() => {
        if (!isRecordingVideo && !isExportingPptx) onClose();
      }}
    >
      <div
        className="k-glass-modal w-full max-w-4xl rounded-2xl border border-white/12 shadow-2xl overflow-hidden flex flex-col max-h-[90vh]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-white/10">
          <div className="flex items-center gap-3">
            <div className="h-9 w-9 rounded-xl bg-[rgba(var(--k-accent-rgb),0.16)] border border-[rgba(var(--k-accent-rgb),0.35)] flex items-center justify-center text-[var(--k-accent)]">
              {tab === 'pptx' ? (
                <Presentation className="h-4 w-4" />
              ) : (
                <Film className="h-4 w-4" />
              )}
            </div>
            <div>
              <h2 className="text-sm font-bold text-white">
                Export Présentation PowerPoint (.pptx) &amp; Capsule Vidéo (.webm)
              </h2>
              <p className="text-xs text-white/55">
                Transformez vos slides Keynote ou PDF décorés en présentation éditable ou en vidéo fluide animée ({pages.length} page{pages.length > 1 ? 's' : ''})
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={isRecordingVideo || isExportingPptx}
            onClick={onClose}
            className="k-btn p-1.5 rounded-lg text-white/60 hover:text-white disabled:opacity-40"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Mode Tabs */}
        <div className="flex items-center gap-2 px-6 pt-3 pb-2 border-b border-white/8 bg-black/20">
          <button
            type="button"
            disabled={isRecordingVideo}
            onClick={() => setTab('pptx')}
            className={`px-3.5 py-2 rounded-xl text-xs font-semibold flex items-center gap-2 transition ${
              tab === 'pptx'
                ? 'bg-[var(--k-accent)] text-[#090b10]'
                : 'text-white/70 hover:bg-white/8'
            }`}
          >
            <Presentation className="h-3.5 w-3.5" />
            PowerPoint / Keynote (.pptx)
          </button>

          <button
            type="button"
            disabled={isExportingPptx}
            onClick={() => setTab('video')}
            className={`px-3.5 py-2 rounded-xl text-xs font-semibold flex items-center gap-2 transition ${
              tab === 'video'
                ? 'bg-[var(--k-accent)] text-[#090b10]'
                : 'text-white/70 hover:bg-white/8'
            }`}
          >
            <Film className="h-3.5 w-3.5" />
            Capsule Vidéo Animée (.webm)
          </button>
        </div>

        {/* Body */}
        <div className="p-6 overflow-y-auto space-y-5 flex-1">
          {tab === 'pptx' ? (
            <>
              <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                <button
                  type="button"
                  onClick={() => setPptxMode('editable-hybrid')}
                  className={`p-4 rounded-xl border text-left transition ${
                    pptxMode === 'editable-hybrid'
                      ? 'border-[var(--k-accent)] bg-[rgba(var(--k-accent-rgb),0.12)]'
                      : 'border-white/10 bg-white/[0.03] hover:bg-white/[0.06]'
                  }`}
                >
                  <div className="flex items-center justify-between mb-1.5">
                    <span className="text-xs font-bold text-white flex items-center gap-1.5">
                      <Sparkles className="h-3.5 w-3.5 text-[var(--k-accent)]" />
                      Slides Éditables Hybrides (Recommandé)
                    </span>
                    {pptxMode === 'editable-hybrid' && (
                      <Check className="h-4 w-4 text-[var(--k-accent)]" />
                    )}
                  </div>
                  <p className="text-[11.5px] text-white/60 leading-relaxed">
                    Extrait tous les titres et paragraphes en vraies zones de texte PowerPoint déplaçables et modifiables (en effaçant proprement le texte sous-jacent du décor HD, des cadres et des images).
                  </p>
                </button>

                <button
                  type="button"
                  onClick={() => setPptxMode('visual-fidelity')}
                  className={`p-4 rounded-xl border text-left transition ${
                    pptxMode === 'visual-fidelity'
                      ? 'border-[var(--k-accent)] bg-[rgba(var(--k-accent-rgb),0.12)]'
                      : 'border-white/10 bg-white/[0.03] hover:bg-white/[0.06]'
                  }`}
                >
                  <div className="flex items-center justify-between mb-1.5">
                    <span className="text-xs font-bold text-white flex items-center gap-1.5">
                      <Layers className="h-3.5 w-3.5 text-[var(--k-accent)]" />
                      Fidélité Visuelle Absolue (2K)
                    </span>
                    {pptxMode === 'visual-fidelity' && (
                      <Check className="h-4 w-4 text-[var(--k-accent)]" />
                    )}
                  </div>
                  <p className="text-[11.5px] text-white/60 leading-relaxed">
                    Préserve 100 % des polices, effets de verre dépoli, textures grainées et signatures au pixel près, tout en gardant vos zones de texte Kaona éditables par-dessus.
                  </p>
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4 rounded-xl border border-white/10 bg-white/[0.02] p-4">
                <div>
                  <label className="block text-[11px] font-semibold uppercase tracking-wider text-white/55 mb-1.5">
                    Format des diapositives
                  </label>
                  <KaonaSelect
                    value={pptxAspect}
                    onChange={(e) => setPptxAspect(e.target.value as PptxAspectPreset)}
                    className="k-input w-full py-2 px-3 text-xs"
                  >
                    <option value="widescreen-16x9">
                      Grand Écran 16:9 (Standard Keynote / PowerPoint)
                    </option>
                    <option value="match-first-page">
                      Conserver le ratio exact du document ({Math.round(pages[0]?.width || 595)} × {Math.round(pages[0]?.height || 842)} pt)
                    </option>
                  </KaonaSelect>
                </div>

                <div className="flex flex-col justify-center">
                  <label className="flex items-center gap-2.5 cursor-pointer select-none text-xs text-white/85 mt-3 sm:mt-5">
                    <input
                      type="checkbox"
                      checked={includeNotes}
                      onChange={(e) => setIncludeNotes(e.target.checked)}
                      className="h-4 w-4 accent-[var(--k-accent)]"
                    />
                    <span className="flex items-center gap-1.5">
                      <FileText className="h-3.5 w-3.5 text-[var(--k-accent)]" />
                      Inclure les notes de l’orateur (si présentes)
                    </span>
                  </label>
                  <p className="text-[11px] text-white/45 mt-1 pl-6">
                    Compatible Microsoft PowerPoint, Apple Keynote, LibreOffice Impress &amp; Google Slides.
                  </p>
                </div>
              </div>

              {pptxProgress && (
                <div className="rounded-xl border border-[rgba(var(--k-accent-rgb),0.35)] bg-[rgba(var(--k-accent-rgb),0.08)] p-3.5 space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="text-white font-medium">{pptxProgress.label}</span>
                    <span className="font-mono text-[var(--k-accent)]">
                      {pptxProgress.pct}%
                    </span>
                  </div>
                  <div className="h-1.5 w-full rounded-full bg-white/10 overflow-hidden">
                    <div
                      className="h-full bg-[var(--k-accent)] transition-all duration-200"
                      style={{ width: `${pptxProgress.pct}%` }}
                    />
                  </div>
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  disabled={isExportingPptx}
                  onClick={onClose}
                  className="k-btn py-2 px-4 text-xs"
                >
                  Fermer
                </button>
                <button
                  type="button"
                  disabled={isExportingPptx || pages.length === 0}
                  onClick={handleExportPptx}
                  className="k-btn k-btn--primary py-2.5 px-5 text-xs font-bold flex items-center gap-2"
                >
                  <Download className="h-4 w-4" />
                  {isExportingPptx
                    ? 'Génération .pptx en cours…'
                    : `Exporter en PowerPoint (.pptx)`}
                </button>
              </div>
            </>
          ) : (
            <>
              <div className="grid grid-cols-1 lg:grid-cols-12 gap-5">
                {/* Live Animated Preview Stage */}
                <div className="lg:col-span-6 flex flex-col gap-2">
                  <div className="flex items-center justify-between">
                    <span className="text-[11px] font-semibold uppercase tracking-wider text-white/55 flex items-center gap-1.5">
                      <Play className="h-3 w-3 text-[var(--k-accent)]" />
                      {isRecordingVideo
                        ? `Encodage en direct — Slide ${(videoProgress?.slideIdx ?? 0) + 1} / ${pages.length}`
                        : 'Aperçu temps réel de la transition'}
                    </span>
                    <span className="text-[11px] font-mono text-[var(--k-accent)]">
                      ~{estimatedTotalVideoSec}s • {resolution} • {fps} fps
                    </span>
                  </div>

                  <div className="relative rounded-xl overflow-hidden border border-white/12 bg-[#090b10] aspect-video flex items-center justify-center shadow-inner">
                    <canvas
                      ref={previewCanvasRef}
                      width={640}
                      height={360}
                      className="w-full h-full object-contain"
                    />
                    {isLoadingPreview && !isRecordingVideo && (
                      <div className="absolute inset-0 flex items-center justify-center bg-black/55 text-xs text-white/70">
                        Préparation de l’aperçu animé…
                      </div>
                    )}
                    {isRecordingVideo && (
                      <div className="absolute top-2.5 left-2.5 flex items-center gap-1.5 rounded-full bg-rose-600/90 px-2.5 py-0.5 text-[10.5px] font-bold text-white shadow">
                        <span className="h-2 w-2 rounded-full bg-white animate-ping" />
                        REC {videoProgress?.pct ?? 0}%
                      </div>
                    )}
                  </div>

                  <div className="flex items-center justify-between gap-2 rounded-xl border border-white/10 bg-white/[0.02] px-3 py-2">
                    <span className="text-[11px] text-white/65">Fond studio ambiant :</span>
                    <div className="flex items-center gap-1.5">
                      {(
                        [
                          { id: 'obsidian', label: 'Carbone' },
                          { id: 'violet-aura', label: 'Aura Violette' },
                          { id: 'ivory-warm', label: 'Ivoire' },
                        ] as const
                      ).map((b) => (
                        <button
                          key={b.id}
                          type="button"
                          disabled={isRecordingVideo}
                          onClick={() => setAmbientBackdrop(b.id)}
                          className={`px-2.5 py-1 rounded-lg text-[11px] transition ${
                            ambientBackdrop === b.id
                              ? 'bg-[var(--k-accent)] text-[#090b10] font-semibold'
                              : 'bg-white/6 text-white/70 hover:bg-white/12'
                          }`}
                        >
                          {b.label}
                        </button>
                      ))}
                    </div>
                  </div>
                </div>

                {/* Controls */}
                <div className="lg:col-span-6 space-y-3.5">
                  <div>
                    <label className="block text-[11px] font-semibold uppercase tracking-wider text-white/55 mb-1.5">
                      Transition animée entre les slides
                    </label>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-1.5">
                      {TRANSITION_CARDS.map((tr) => (
                        <button
                          key={tr.id}
                          type="button"
                          disabled={isRecordingVideo}
                          onClick={() => setTransition(tr.id)}
                          className={`p-2.5 rounded-xl border text-left transition ${
                            transition === tr.id
                              ? 'border-[var(--k-accent)] bg-[rgba(var(--k-accent-rgb),0.13)]'
                              : 'border-white/10 bg-white/[0.02] hover:bg-white/[0.05]'
                          }`}
                        >
                          <div className="text-xs font-semibold text-white">
                            {tr.label}
                          </div>
                          <div className="text-[10.5px] text-white/50 leading-tight mt-0.5">
                            {tr.desc}
                          </div>
                        </button>
                      ))}
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <div className="flex justify-between text-[11px] text-white/70 mb-1">
                        <span>Durée / slide</span>
                        <span className="font-mono text-[var(--k-accent)]">
                          {slideDurationSec.toFixed(1)}s
                        </span>
                      </div>
                      <input
                        type="range"
                        min={1.5}
                        max={10}
                        step={0.5}
                        disabled={isRecordingVideo}
                        value={slideDurationSec}
                        onChange={(e) => setSlideDurationSec(Number(e.target.value))}
                        className="w-full accent-[var(--k-accent)]"
                      />
                    </div>

                    <div>
                      <div className="flex justify-between text-[11px] text-white/70 mb-1">
                        <span>Durée transition</span>
                        <span className="font-mono text-[var(--k-accent)]">
                          {transitionDurationSec.toFixed(2)}s
                        </span>
                      </div>
                      <input
                        type="range"
                        min={0.3}
                        max={1.5}
                        step={0.05}
                        disabled={isRecordingVideo || transition === 'none'}
                        value={transitionDurationSec}
                        onChange={(e) => setTransitionDurationSec(Number(e.target.value))}
                        className="w-full accent-[var(--k-accent)]"
                      />
                    </div>
                  </div>

                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-[11px] text-white/65 mb-1">
                        Résolution vidéo
                      </label>
                      <KaonaSelect
                        disabled={isRecordingVideo}
                        value={resolution}
                        onChange={(e) =>
                          setResolution(e.target.value as VideoResolutionPreset)
                        }
                        className="k-input w-full py-1.5 px-2.5 text-xs"
                      >
                        <option value="1080p">Full HD 1080p (1920×1080)</option>
                        <option value="720p">HD 720p Compact (1280×720)</option>
                        <option value="native-aspect">Ratio Natif des pages</option>
                      </KaonaSelect>
                    </div>

                    <div>
                      <label className="block text-[11px] text-white/65 mb-1">
                        Cadence d’images
                      </label>
                      <KaonaSelect
                        disabled={isRecordingVideo}
                        value={fps}
                        onChange={(e) => setFps(Number(e.target.value) as 30 | 60)}
                        className="k-input w-full py-1.5 px-2.5 text-xs"
                      >
                        <option value={30}>30 fps (Standard fluide)</option>
                        <option value={60}>60 fps (Ultra-fluide)</option>
                      </KaonaSelect>
                    </div>
                  </div>

                  <label className="flex items-center gap-2.5 rounded-xl border border-white/10 bg-white/[0.02] p-2.5 cursor-pointer select-none">
                    <input
                      type="checkbox"
                      disabled={isRecordingVideo}
                      checked={includeMic}
                      onChange={(e) => setIncludeMic(e.target.checked)}
                      className="h-4 w-4 accent-[var(--k-accent)]"
                    />
                    <Mic className="h-4 w-4 text-[var(--k-accent)] shrink-0" />
                    <div className="text-[11.5px] text-white/80 leading-snug">
                      Enregistrer ma voix au microphone pendant l’export (narration pitch en direct)
                    </div>
                  </label>
                </div>
              </div>

              {isRecordingVideo && videoProgress && (
                <div className="rounded-xl border border-[rgba(var(--k-accent-rgb),0.4)] bg-[rgba(var(--k-accent-rgb),0.09)] p-3.5 space-y-2">
                  <div className="flex items-center justify-between text-xs">
                    <span className="font-medium text-white">
                      Encodage temps réel de la capsule vidéo (Slide {videoProgress.slideIdx + 1} sur {pages.length})…
                    </span>
                    <span className="font-mono text-[var(--k-accent)]">
                      {videoProgress.pct}%
                    </span>
                  </div>
                  <div className="h-1.5 w-full rounded-full bg-white/10 overflow-hidden">
                    <div
                      className="h-full bg-[var(--k-accent)] transition-all duration-150"
                      style={{ width: `${videoProgress.pct}%` }}
                    />
                  </div>
                </div>
              )}

              <div className="flex items-center justify-end gap-2 pt-1">
                {isRecordingVideo ? (
                  <button
                    type="button"
                    onClick={() => abortControllerRef.current?.abort()}
                    className="k-btn border-rose-500/40 bg-rose-500/15 text-rose-200 py-2.5 px-4 text-xs font-semibold flex items-center gap-2"
                  >
                    <Square className="h-3.5 w-3.5 fill-current" />
                    Annuler l’encodage
                  </button>
                ) : (
                  <>
                    <button
                      type="button"
                      onClick={onClose}
                      className="k-btn py-2 px-4 text-xs"
                    >
                      Fermer
                    </button>
                    <button
                      type="button"
                      disabled={pages.length === 0}
                      onClick={handleStartVideoExport}
                      className="k-btn k-btn--primary py-2.5 px-5 text-xs font-bold flex items-center gap-2"
                    >
                      <Film className="h-4 w-4" />
                      Générer la Capsule Vidéo (.webm • ~{estimatedTotalVideoSec}s)
                    </button>
                  </>
                )}
              </div>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
