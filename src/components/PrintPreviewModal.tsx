import React, { useEffect, useMemo, useState } from 'react';
import {
  CheckSquare,
  Columns2,
  Copy,
  FileText,
  Loader2,
  Maximize2,
  Minimize2,
  Printer,
  RefreshCw,
  Square,
  X,
} from 'lucide-react';
import type {
  ColorFilterMode,
  DocumentMetadata,
  LoadedSourceDoc,
  MagicEnhancementConfig,
  PageAnnotation,
  PageDescriptor,
  WatermarkConfig,
} from '../types/pdf';
import {
  applyColorFilterToCanvas,
  clearPdfjsCache,
  exportWorkspaceToPdfBytes,
  inspectPdfBytes,
  renderPageToCanvas,
} from '../utils/pdfEngine';
import { KaonaSelect } from './KaonaSelect';

interface PrintPreviewModalProps {
  isOpen: boolean;
  onClose: () => void;
  sourceDocs: LoadedSourceDoc[];
  pages: PageDescriptor[];
  annotations: PageAnnotation[];
  watermark: WatermarkConfig;
  metadata: DocumentMetadata;
  magic: MagicEnhancementConfig;
  activePageIndex: number;
  onNotify: (msg: string, kind?: 'success' | 'info' | 'error') => void;
}

type PageRangeMode = 'all' | 'current' | 'odd' | 'even' | 'custom';
type PrintScaleMode = 'fit' | 'actual-100';
type PrintOrientationMode = 'auto' | 'portrait' | 'landscape';

function parseCustomPageRange(raw: string, maxPages: number): number[] {
  const indices = new Set<number>();
  const parts = raw
    .split(/[,;]+/)
    .map((s) => s.trim())
    .filter(Boolean);

  for (const part of parts) {
    const rangeMatch = part.match(/^(\d+)\s*-\s*(\d+)$/);
    if (rangeMatch) {
      const a = Math.max(1, parseInt(rangeMatch[1], 10));
      const b = Math.min(maxPages, parseInt(rangeMatch[2], 10));
      const start = Math.min(a, b);
      const end = Math.max(a, b);
      for (let p = start; p <= end; p++) {
        indices.add(p - 1);
      }
    } else {
      const single = parseInt(part, 10);
      if (!isNaN(single) && single >= 1 && single <= maxPages) {
        indices.add(single - 1);
      }
    }
  }
  return Array.from(indices).sort((a, b) => a - b);
}

function combineTwoSheetsSideBySide(
  leftDataUrl: string,
  rightDataUrl: string | null,
  targetDpiWidth = 1754,
  targetDpiHeight = 1240
): Promise<string> {
  return new Promise((resolve) => {
    const canvas = document.createElement('canvas');
    canvas.width = targetDpiWidth;
    canvas.height = targetDpiHeight;
    const ctx = canvas.getContext('2d')!;
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, canvas.width, canvas.height);

    const loadImg = (src: string) =>
      new Promise<HTMLImageElement | null>((res) => {
        const img = new Image();
        img.onload = () => res(img);
        img.onerror = () => res(null);
        img.src = src;
      });

    Promise.all([loadImg(leftDataUrl), rightDataUrl ? loadImg(rightDataUrl) : Promise.resolve(null)]).then(
      ([leftImg, rightImg]) => {
        const pad = Math.round(targetDpiWidth * 0.02);
        const slotW = Math.round((targetDpiWidth - pad * 3) / 2);
        const slotH = targetDpiHeight - pad * 2;

        const drawContained = (img: HTMLImageElement | null, slotX: number) => {
          if (!img) return;
          const ratio = Math.min(slotW / Math.max(1, img.width), slotH / Math.max(1, img.height));
          const w = img.width * ratio;
          const h = img.height * ratio;
          const dx = slotX + (slotW - w) / 2;
          const dy = pad + (slotH - h) / 2;
          ctx.drawImage(img, dx, dy, w, h);
          ctx.strokeStyle = '#e2e8f0';
          ctx.lineWidth = 1.5;
          ctx.strokeRect(dx, dy, w, h);
        };

        drawContained(leftImg, pad);
        drawContained(rightImg, pad * 2 + slotW);

        // Subtle center fold guide
        ctx.strokeStyle = '#cbd5e1';
        ctx.setLineDash([6, 6]);
        ctx.beginPath();
        ctx.moveTo(targetDpiWidth / 2, pad);
        ctx.lineTo(targetDpiWidth / 2, targetDpiHeight - pad);
        ctx.stroke();

        resolve(canvas.toDataURL('image/png'));
      }
    );
  });
}

export const PrintPreviewModal: React.FC<PrintPreviewModalProps> = ({
  isOpen,
  onClose,
  sourceDocs,
  pages,
  annotations,
  watermark,
  metadata,
  magic,
  activePageIndex,
  onNotify,
}) => {
  const [rangeMode, setRangeMode] = useState<PageRangeMode>('all');
  const [customRange, setCustomRange] = useState<string>(`1-${Math.max(1, pages.length)}`);
  const [scaleMode, setScaleMode] = useState<PrintScaleMode>('fit');
  const [orientation, setOrientation] = useState<PrintOrientationMode>('auto');
  const [colorMode, setColorMode] = useState<ColorFilterMode>('normal');
  const [includeAnnotations, setIncludeAnnotations] = useState<boolean>(true);
  const [twoUp, setTwoUp] = useState<boolean>(false);
  const [copies, setCopies] = useState<number>(1);

  const [previewSheets, setPreviewSheets] = useState<string[]>([]);
  const [previewLoading, setPreviewLoading] = useState<boolean>(false);
  const [printing, setPrinting] = useState<boolean>(false);

  useEffect(() => {
    if (isOpen) {
      setCustomRange(`1-${Math.max(1, pages.length)}`);
    }
  }, [isOpen, pages.length]);

  const selectedPageIndices = useMemo(() => {
    const total = pages.length;
    if (total === 0) return [];
    if (rangeMode === 'all') {
      return Array.from({ length: total }, (_, i) => i);
    }
    if (rangeMode === 'current') {
      return [Math.max(0, Math.min(total - 1, activePageIndex))];
    }
    if (rangeMode === 'odd') {
      return Array.from({ length: total }, (_, i) => i).filter((i) => (i + 1) % 2 === 1);
    }
    if (rangeMode === 'even') {
      return Array.from({ length: total }, (_, i) => i).filter((i) => (i + 1) % 2 === 0);
    }
    return parseCustomPageRange(customRange, total);
  }, [rangeMode, customRange, pages.length, activePageIndex]);

  const selectedPages = useMemo(
    () => selectedPageIndices.map((idx) => pages[idx]).filter(Boolean),
    [selectedPageIndices, pages]
  );

  const effectiveOrientation = useMemo<'portrait' | 'landscape'>(() => {
    if (twoUp) return 'landscape';
    if (orientation === 'portrait' || orientation === 'landscape') return orientation;
    const first = selectedPages[0];
    if (!first) return 'portrait';
    const rot = ((first.rotation % 360) + 360) % 360;
    const w = rot === 90 || rot === 270 ? first.height : first.width;
    const h = rot === 90 || rot === 270 ? first.width : first.height;
    return w > h * 1.05 ? 'landscape' : 'portrait';
  }, [twoUp, orientation, selectedPages]);

  // Render live sheet previews (capped to first 24 pages for instant snappy feedback)
  useEffect(() => {
    if (!isOpen || selectedPages.length === 0) {
      setPreviewSheets([]);
      return;
    }

    let cancelled = false;
    let tempSourceDocId: string | null = null;

    const timer = window.setTimeout(async () => {
      setPreviewLoading(true);
      try {
        const previewSubset = selectedPages.slice(0, 24);
        const subsetIds = new Set(previewSubset.map((p) => p.id));
        const compiledBytes = await exportWorkspaceToPdfBytes({
          sourceDocs,
          pages: previewSubset,
          annotations: includeAnnotations
            ? annotations.filter((a) => subsetIds.has(a.pageId))
            : [],
          watermark,
          metadata,
          magic,
          exportSettings: {
            format: 'pdf',
            compressionPreset: 'balanced',
            imageQuality: 0.85,
            dpiScale: 1.5,
            flattenSignatures: true,
            pageNumbering: 'none',
          },
        });

        if (cancelled) return;
        const inspected = await inspectPdfBytes(compiledBytes, 'print_preview.pdf');
        tempSourceDocId = inspected.sourceDoc.id;

        const rawSheetUrls: string[] = [];
        for (const p of inspected.pages) {
          if (cancelled) break;
          const canvas = document.createElement('canvas');
          await renderPageToCanvas(inspected.sourceDoc, p, canvas, 0.72, false);
          if (colorMode !== 'normal') {
            applyColorFilterToCanvas(canvas, colorMode);
          }
          rawSheetUrls.push(canvas.toDataURL('image/png'));
        }

        if (cancelled) return;

        if (twoUp) {
          const combined: string[] = [];
          for (let i = 0; i < rawSheetUrls.length; i += 2) {
            const sheet = await combineTwoSheetsSideBySide(
              rawSheetUrls[i],
              rawSheetUrls[i + 1] || null,
              960,
              680
            );
            combined.push(sheet);
          }
          if (!cancelled) setPreviewSheets(combined);
        } else {
          if (!cancelled) setPreviewSheets(rawSheetUrls);
        }
      } catch (err) {
        console.error('Print preview render failed:', err);
      } finally {
        if (tempSourceDocId) clearPdfjsCache(tempSourceDocId);
        if (!cancelled) setPreviewLoading(false);
      }
    }, 180);

    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      if (tempSourceDocId) clearPdfjsCache(tempSourceDocId);
    };
  }, [
    isOpen,
    selectedPages,
    includeAnnotations,
    colorMode,
    twoUp,
    sourceDocs,
    annotations,
    watermark,
    metadata,
    magic,
  ]);

  if (!isOpen) return null;

  const handleTriggerSystemPrint = async () => {
    if (selectedPages.length === 0) {
      onNotify('Aucune page sélectionnée pour l’impression.', 'error');
      return;
    }
    setPrinting(true);
    let tempSourceDocId: string | null = null;
    try {
      const subsetIds = new Set(selectedPages.map((p) => p.id));
      const compiledBytes = await exportWorkspaceToPdfBytes({
        sourceDocs,
        pages: selectedPages,
        annotations: includeAnnotations
          ? annotations.filter((a) => subsetIds.has(a.pageId))
          : [],
        watermark,
        metadata,
        magic,
        exportSettings: {
          format: 'pdf',
          compressionPreset: 'lossless',
          imageQuality: 0.94,
          dpiScale: 2.4,
          flattenSignatures: true,
          pageNumbering: 'none',
        },
      });

      const inspected = await inspectPdfBytes(compiledBytes, 'kaona_print_job.pdf');
      tempSourceDocId = inspected.sourceDoc.id;

      // High-DPI sheet rendering (~220 DPI for crisp typography & vectors)
      const hiResUrls: string[] = [];
      for (const p of inspected.pages) {
        const canvas = document.createElement('canvas');
        await renderPageToCanvas(inspected.sourceDoc, p, canvas, 2.35, false);
        if (colorMode !== 'normal') {
          applyColorFilterToCanvas(canvas, colorMode);
        }
        hiResUrls.push(canvas.toDataURL('image/png'));
      }

      let finalSheets = hiResUrls;
      if (twoUp) {
        finalSheets = [];
        for (let i = 0; i < hiResUrls.length; i += 2) {
          const combined = await combineTwoSheetsSideBySide(
            hiResUrls[i],
            hiResUrls[i + 1] || null,
            2339,
            1654
          );
          finalSheets.push(combined);
        }
      }

      if (window.kaonaDesktop?.printPages) {
        const res = await window.kaonaDesktop.printPages({
          pageDataUrls: finalSheets,
          copies: Math.max(1, Math.min(99, copies)),
          landscape: effectiveOrientation === 'landscape',
          scaleMode,
          title: metadata.title || 'Kaona Files',
        });
        if (res.ok) {
          onNotify(`Impression lancée (${finalSheets.length} feuille(s)).`, 'success');
          onClose();
        } else if (!res.canceled && res.error) {
          onNotify(`Impression interrompue : ${res.error}`, 'info');
        }
      } else {
        // Web fallback via hidden print iframe
        const iframe = document.createElement('iframe');
        iframe.style.position = 'fixed';
        iframe.style.right = '0';
        iframe.style.bottom = '0';
        iframe.style.width = '0';
        iframe.style.height = '0';
        iframe.style.border = '0';
        document.body.appendChild(iframe);

        const doc = iframe.contentWindow?.document;
        if (doc) {
          const isLandscape = effectiveOrientation === 'landscape';
          const fitCss =
            scaleMode === 'actual-100'
              ? 'width: auto; height: auto; max-width: none; max-height: none;'
              : 'max-width: 100%; max-height: 100vh; object-fit: contain;';
          const imgs = finalSheets
            .map((u) => `<div class="sheet"><img src="${u}" /></div>`)
            .join('');
          doc.open();
          doc.write(`<!DOCTYPE html><html><head><title>${metadata.title || 'Kaona Files'}</title>
            <style>
              @page { size: ${isLandscape ? 'landscape' : 'portrait'}; margin: 0mm; }
              html, body { margin: 0; padding: 0; background: #fff; }
              .sheet { page-break-after: always; break-after: page; display: flex; align-items: center; justify-content: center; width: 100vw; height: 100vh; overflow: hidden; }
              .sheet:last-child { page-break-after: auto; break-after: auto; }
              img { display: block; ${fitCss} }
            </style></head><body>${imgs}</body></html>`);
          doc.close();
          window.setTimeout(() => {
            iframe.contentWindow?.focus();
            iframe.contentWindow?.print();
            window.setTimeout(() => iframe.remove(), 4000);
          }, 300);
          onClose();
        }
      }
    } catch (err) {
      console.error(err);
      onNotify("Erreur lors de la préparation de l'impression.", 'error');
    } finally {
      if (tempSourceDocId) clearPdfjsCache(tempSourceDocId);
      setPrinting(false);
    }
  };

  const totalPrintedSheets = twoUp
    ? Math.ceil(selectedPages.length / 2)
    : selectedPages.length;

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-md p-4"
      onClick={onClose}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="k-glass-card flex h-[88vh] w-full max-w-6xl flex-col overflow-hidden rounded-2xl border border-white/12 bg-[#0d1017] shadow-2xl"
      >
        {/* Header */}
        <div className="flex items-center justify-between border-b border-white/8 px-5 py-3.5 bg-white/[0.02]">
          <div className="flex items-center gap-3">
            <div className="flex h-9 w-9 items-center justify-center rounded-xl bg-[rgba(var(--k-accent-rgb),0.15)] text-[var(--k-accent)] border border-[var(--k-accent)]/25">
              <Printer className="h-4.5 w-4.5" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-white flex items-center gap-2">
                Aperçu avant impression & Studio d’impression
                <span className="rounded-md bg-white/8 px-1.5 py-0.5 text-[10px] font-mono text-[var(--k-muted)]">
                  Ctrl+P
                </span>
              </h2>
              <p className="text-xs text-[var(--k-muted)]">
                {selectedPages.length} page(s) sélectionnée(s) • {totalPrintedSheets} feuille(s) à imprimer ({effectiveOrientation === 'landscape' ? 'Paysage' : 'Portrait'})
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-[var(--k-muted)] hover:bg-white/10 hover:text-white transition"
          >
            <X className="h-4.5 w-4.5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex flex-1 min-h-0 overflow-hidden">
          {/* Left: Live Sheet Preview */}
          <div className="flex-1 overflow-y-auto bg-[#07090e] p-6">
            <div className="mb-3 flex items-center justify-between">
              <span className="text-xs font-medium text-[var(--k-muted)] flex items-center gap-1.5">
                <FileText className="h-3.5 w-3.5 text-[var(--k-accent)]" />
                Aperçu fidèle des feuilles ({twoUp ? '2 pages par feuille' : scaleMode === 'actual-100' ? 'Échelle réelle 100 %' : 'Ajusté à la feuille'})
              </span>
              {previewLoading && (
                <span className="inline-flex items-center gap-1.5 text-[11px] text-[var(--k-accent)]">
                  <RefreshCw className="h-3 w-3 animate-spin" />
                  Actualisation de l’aperçu…
                </span>
              )}
            </div>

            {selectedPages.length === 0 ? (
              <div className="flex h-64 items-center justify-center rounded-xl border border-dashed border-white/10 text-xs text-[var(--k-muted)]">
                Aucune page ne correspond à la plage saisie.
              </div>
            ) : (
              <div
                className={`grid gap-5 ${
                  effectiveOrientation === 'landscape'
                    ? 'grid-cols-1 md:grid-cols-2'
                    : 'grid-cols-2 md:grid-cols-3'
                }`}
              >
                {previewSheets.map((url, idx) => (
                  <div
                    key={idx}
                    className="group flex flex-col items-center rounded-xl border border-white/10 bg-white/[0.03] p-3 transition hover:border-[var(--k-accent)]/40"
                  >
                    <div className="relative flex w-full items-center justify-center overflow-hidden rounded-lg bg-white shadow-lg">
                      <img
                        src={url}
                        alt={`Feuille ${idx + 1}`}
                        className={`block max-h-[300px] w-auto object-contain transition ${
                          scaleMode === 'fit' ? 'p-1.5' : 'p-0'
                        }`}
                      />
                    </div>
                    <span className="mt-2 text-[11px] font-medium text-[var(--k-muted)]">
                      {twoUp
                        ? `Feuille ${idx + 1} (Pages ${selectedPageIndices[idx * 2] + 1}${
                            selectedPageIndices[idx * 2 + 1] !== undefined
                              ? ` & ${selectedPageIndices[idx * 2 + 1] + 1}`
                              : ''
                          })`
                        : `Feuille ${idx + 1} • Page ${(selectedPageIndices[idx] ?? idx) + 1}`}
                    </span>
                  </div>
                ))}
              </div>
            )}

            {selectedPages.length > 24 && (
              <p className="mt-4 text-center text-[11px] text-[var(--k-dim)]">
                Aperçu limité aux 24 premières pages pour une fluidité immédiate — les {selectedPages.length} pages seront bien envoyées à l’imprimante.
              </p>
            )}
          </div>

          {/* Right: Print Settings Controls */}
          <div className="w-[340px] shrink-0 overflow-y-auto border-l border-white/8 bg-[#0f131c] p-5 space-y-5">
            {/* Pages Range */}
            <div>
              <label className="block text-[11px] font-semibold uppercase tracking-wider text-[var(--k-muted)] mb-2">
                Pages à imprimer
              </label>
              <div className="grid grid-cols-2 gap-1.5">
                {[
                  { id: 'all', label: `Toutes (${pages.length})` },
                  { id: 'current', label: `Page active (${activePageIndex + 1})` },
                  { id: 'odd', label: 'Pages impaires' },
                  { id: 'even', label: 'Pages paires' },
                  { id: 'custom', label: 'Plage personnalisée' },
                ].map((opt) => (
                  <button
                    key={opt.id}
                    type="button"
                    onClick={() => setRangeMode(opt.id as PageRangeMode)}
                    className={`rounded-lg border px-2.5 py-1.5 text-left text-xs font-medium transition ${
                      opt.id === 'custom' ? 'col-span-2' : ''
                    } ${
                      rangeMode === opt.id
                        ? 'border-[var(--k-accent)] bg-[rgba(var(--k-accent-rgb),0.14)] text-white'
                        : 'border-white/8 bg-white/[0.03] text-[var(--k-muted)] hover:bg-white/[0.07]'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
              {rangeMode === 'custom' && (
                <input
                  type="text"
                  value={customRange}
                  onChange={(e) => setCustomRange(e.target.value)}
                  placeholder="Ex: 1-3, 5, 8-12"
                  className="mt-2 w-full rounded-lg border border-white/12 bg-black/40 px-3 py-1.5 text-xs text-white focus:border-[var(--k-accent)] focus:outline-none"
                />
              )}
            </div>

            {/* Copies & Orientation */}
            <div className="grid grid-cols-2 gap-3">
              <div>
                <label className="block text-[11px] font-semibold uppercase tracking-wider text-[var(--k-muted)] mb-1.5">
                  Copies
                </label>
                <div className="flex items-center gap-1.5 rounded-lg border border-white/10 bg-black/35 px-2.5 py-1">
                  <Copy className="h-3.5 w-3.5 text-[var(--k-muted)]" />
                  <input
                    type="number"
                    min={1}
                    max={99}
                    value={copies}
                    onChange={(e) => setCopies(Math.max(1, Math.min(99, Number(e.target.value) || 1)))}
                    className="w-full bg-transparent text-xs font-semibold text-white focus:outline-none"
                  />
                </div>
              </div>

              <div>
                <label className="block text-[11px] font-semibold uppercase tracking-wider text-[var(--k-muted)] mb-1.5">
                  Orientation
                </label>
                <KaonaSelect
                  value={twoUp ? 'landscape' : orientation}
                  disabled={twoUp}
                  onChange={(e) => setOrientation(e.target.value as PrintOrientationMode)}
                  className="w-full rounded-lg border border-white/10 bg-[#141925] px-2.5 py-1.5 text-xs text-white focus:border-[var(--k-accent)] focus:outline-none disabled:opacity-60"
                >
                  <option value="auto">Automatique</option>
                  <option value="portrait">Portrait</option>
                  <option value="landscape">Paysage</option>
                </KaonaSelect>
              </div>
            </div>

            {/* Scale Mode */}
            <div>
              <label className="block text-[11px] font-semibold uppercase tracking-wider text-[var(--k-muted)] mb-2">
                Mise à l’échelle
              </label>
              <div className="grid grid-cols-2 gap-2">
                <button
                  type="button"
                  onClick={() => setScaleMode('fit')}
                  className={`flex items-center gap-2 rounded-lg border px-2.5 py-2 text-xs font-medium transition ${
                    scaleMode === 'fit'
                      ? 'border-[var(--k-accent)] bg-[rgba(var(--k-accent-rgb),0.14)] text-white'
                      : 'border-white/8 bg-white/[0.03] text-[var(--k-muted)] hover:bg-white/[0.07]'
                  }`}
                >
                  <Minimize2 className="h-3.5 w-3.5 text-[var(--k-accent)] shrink-0" />
                  <span>Ajuster</span>
                </button>
                <button
                  type="button"
                  onClick={() => setScaleMode('actual-100')}
                  className={`flex items-center gap-2 rounded-lg border px-2.5 py-2 text-xs font-medium transition ${
                    scaleMode === 'actual-100'
                      ? 'border-[var(--k-accent)] bg-[rgba(var(--k-accent-rgb),0.14)] text-white'
                      : 'border-white/8 bg-white/[0.03] text-[var(--k-muted)] hover:bg-white/[0.07]'
                  }`}
                >
                  <Maximize2 className="h-3.5 w-3.5 text-[var(--k-accent)] shrink-0" />
                  <span>100 % Réel</span>
                </button>
              </div>
              <p className="mt-1 text-[10.5px] text-[var(--k-dim)]">
                {scaleMode === 'actual-100'
                  ? 'Idéal pour formulaires Cerfa, plans cotés, patrons et étiquettes d’expédition.'
                  : 'Adapte proprement la page aux marges physiques de votre imprimante.'}
              </p>
            </div>

            {/* Color / Eco-Toner Mode */}
            <div>
              <label className="block text-[11px] font-semibold uppercase tracking-wider text-[var(--k-muted)] mb-2">
                Couleur & Économie d’encre
              </label>
              <div className="grid grid-cols-2 gap-1.5">
                {(
                  [
                    { id: 'normal', label: 'Couleur originale' },
                    { id: 'grayscale', label: 'Niveaux de gris' },
                    { id: 'eco-ink', label: 'Éco-Toner (-45%)' },
                    { id: 'scanner-bw', label: 'Noir & Blanc net' },
                  ] as const
                ).map((m) => (
                  <button
                    key={m.id}
                    type="button"
                    onClick={() => setColorMode(m.id)}
                    className={`rounded-lg border px-2.5 py-1.5 text-left text-xs font-medium transition ${
                      colorMode === m.id
                        ? 'border-[var(--k-accent)] bg-[rgba(var(--k-accent-rgb),0.14)] text-white'
                        : 'border-white/8 bg-white/[0.03] text-[var(--k-muted)] hover:bg-white/[0.07]'
                    }`}
                  >
                    {m.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Toggles: Annotations + 2-Up */}
            <div className="space-y-2 border-t border-white/8 pt-3.5">
              <button
                type="button"
                onClick={() => setIncludeAnnotations((v) => !v)}
                className="flex w-full items-center justify-between rounded-lg border border-white/8 bg-white/[0.03] px-3 py-2 text-xs text-white hover:bg-white/[0.06] transition"
              >
                <span className="font-medium">Imprimer annotations & signatures</span>
                {includeAnnotations ? (
                  <CheckSquare className="h-4 w-4 text-[var(--k-accent)] shrink-0" />
                ) : (
                  <Square className="h-4 w-4 text-[var(--k-muted)] shrink-0" />
                )}
              </button>

              <button
                type="button"
                onClick={() => setTwoUp((v) => !v)}
                className="flex w-full items-center justify-between rounded-lg border border-white/8 bg-white/[0.03] px-3 py-2 text-xs text-white hover:bg-white/[0.06] transition"
              >
                <span className="flex items-center gap-1.5 font-medium">
                  <Columns2 className="h-3.5 w-3.5 text-[var(--k-accent)]" />
                  2 pages par feuille (2-Up)
                </span>
                {twoUp ? (
                  <CheckSquare className="h-4 w-4 text-[var(--k-accent)] shrink-0" />
                ) : (
                  <Square className="h-4 w-4 text-[var(--k-muted)] shrink-0" />
                )}
              </button>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between border-t border-white/8 bg-white/[0.02] px-5 py-3">
          <span className="text-xs text-[var(--k-muted)]">
            Le dialogue système vous permettra de choisir l’imprimante finale ou le recto-verso matériel.
          </span>
          <div className="flex items-center gap-2.5">
            <button
              type="button"
              onClick={onClose}
              className="k-btn-ghost px-3.5 py-1.5 text-xs"
            >
              Annuler
            </button>
            <button
              type="button"
              disabled={printing || selectedPages.length === 0}
              onClick={handleTriggerSystemPrint}
              className="k-btn-primary flex items-center gap-2 px-4 py-2 text-xs font-semibold disabled:opacity-50"
            >
              {printing ? (
                <>
                  <Loader2 className="h-3.5 w-3.5 animate-spin" />
                  <span>Préparation haute définition…</span>
                </>
              ) : (
                <>
                  <Printer className="h-3.5 w-3.5" />
                  <span>Imprimer ({totalPrintedSheets} feuille{totalPrintedSheets > 1 ? 's' : ''})</span>
                </>
              )}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
