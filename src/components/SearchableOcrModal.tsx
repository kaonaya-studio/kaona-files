import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  Copy,
  Download,
  FileSearch,
  Loader2,
  ScanText,
  Sparkles,
  Square,
  X,
} from 'lucide-react';
import type { LoadedSourceDoc, PageAnnotation, PageDescriptor } from '../types/pdf';
import { workspaceHasRedactions } from '../utils/redactionGeometry';
import {
  OCR_LANGUAGE_OPTIONS,
  makeWorkspaceSearchableWithOcr,
  type SearchableOcrProgressInfo,
  type SearchableOcrRunResult,
} from '../utils/searchableOcrEngine';
import { KaonaSelect } from './KaonaSelect';

interface SearchableOcrModalProps {
  isOpen: boolean;
  onClose: () => void;
  sourceDocs: LoadedSourceDoc[];
  pages: PageDescriptor[];
  /**
   * Workspace annotations. OCR reads the source pages, under any redaction: with a redaction the
   * recognized text is applied to the workspace only (burnt in at export) and never copied or saved.
   */
  annotations: PageAnnotation[];
  activePageIndex: number;
  scannedPageIndices: number[];
  docTitle: string;
  onApplySearchableDocs: (updatedDocs: LoadedSourceDoc[], wordsCount: number, pagesCount: number) => void;
  onSaveExtractedMarkdown?: (bytes: Uint8Array, fileName: string) => void;
  onNotify: (msg: string) => void;
}

type OcrScopeMode = 'scanned-only' | 'all' | 'current' | 'custom';

function parsePageRangeInput(raw: string, totalPages: number): number[] {
  const indices = new Set<number>();
  const parts = raw
    .split(/[,;]+/)
    .map((p) => p.trim())
    .filter(Boolean);
  for (const part of parts) {
    const m = part.match(/^(\d+)\s*-\s*(\d+)$/);
    if (m) {
      const a = Math.max(1, parseInt(m[1], 10));
      const b = Math.min(totalPages, parseInt(m[2], 10));
      for (let k = Math.min(a, b); k <= Math.max(a, b); k++) {
        indices.add(k - 1);
      }
    } else {
      const n = parseInt(part, 10);
      if (!Number.isNaN(n) && n >= 1 && n <= totalPages) {
        indices.add(n - 1);
      }
    }
  }
  return Array.from(indices).sort((a, b) => a - b);
}

export const SearchableOcrModal: React.FC<SearchableOcrModalProps> = ({
  isOpen,
  onClose,
  sourceDocs,
  pages,
  annotations,
  activePageIndex,
  scannedPageIndices,
  docTitle,
  onApplySearchableDocs,
  onSaveExtractedMarkdown,
  onNotify,
}) => {
  const [scope, setScope] = useState<OcrScopeMode>('scanned-only');
  const [customRange, setCustomRange] = useState<string>('1-5');
  const [lang, setLang] = useState<string>('fra+eng');
  const [enhanceContrast, setEnhanceContrast] = useState<boolean>(true);
  const [isRunning, setIsRunning] = useState<boolean>(false);
  const [progress, setProgress] = useState<SearchableOcrProgressInfo | null>(null);
  const [lastResult, setLastResult] = useState<SearchableOcrRunResult | null>(null);

  const abortRef = useRef<{ aborted: boolean }>({ aborted: false });

  useEffect(() => {
    if (isOpen) {
      setScope(scannedPageIndices.length > 0 ? 'scanned-only' : 'all');
      setLastResult(null);
      setProgress(null);
      abortRef.current = { aborted: false };
    }
  }, [isOpen, scannedPageIndices.length]);

  const targetIndices = useMemo(() => {
    if (pages.length === 0) return [];
    if (scope === 'scanned-only') {
      return scannedPageIndices.length > 0
        ? scannedPageIndices
        : pages.map((_, idx) => idx);
    }
    if (scope === 'current') {
      return [Math.max(0, Math.min(pages.length - 1, activePageIndex))];
    }
    if (scope === 'custom') {
      return parsePageRangeInput(customRange, pages.length);
    }
    return pages.map((_, idx) => idx);
  }, [scope, pages, scannedPageIndices, activePageIndex, customRange]);

  if (!isOpen) return null;

  const handleStartOcr = async () => {
    if (targetIndices.length === 0 || isRunning) return;
    setIsRunning(true);
    setLastResult(null);
    abortRef.current = { aborted: false };
    try {
      const res = await makeWorkspaceSearchableWithOcr({
        sourceDocs,
        pages,
        targetPageIndices: targetIndices,
        lang,
        enhanceContrast,
        signal: abortRef.current,
        onProgress: (info) => setProgress(info),
      });

      if (!abortRef.current.aborted && res.processedPagesCount > 0) {
        setLastResult(res);
        onApplySearchableDocs(
          res.updatedSourceDocs,
          res.recognizedWordsCount,
          res.processedPagesCount
        );
      } else if (abortRef.current.aborted) {
        onNotify('Reconnaissance OCR interrompue.');
      }
    } catch (err) {
      console.error('Multi-page Searchable OCR failed:', err);
      onNotify('Erreur lors de la reconnaissance OCR multipage.');
    } finally {
      setIsRunning(false);
    }
  };

  const handleCancel = () => {
    abortRef.current.aborted = true;
  };

  return (
    <div
      onClick={() => {
        if (!isRunning) onClose();
      }}
      className="fixed inset-0 z-[85] flex items-center justify-center bg-black/75 backdrop-blur-md p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="k-glass-modal w-full max-w-2xl p-6 space-y-5 border border-white/12 shadow-2xl max-h-[90vh] overflow-y-auto"
      >
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-white/10 pb-4">
          <div className="flex items-center gap-3">
            <div className="h-10 w-10 rounded-xl bg-[rgba(var(--k-accent-rgb),0.14)] border border-[var(--k-accent)]/35 flex items-center justify-center shrink-0">
              <FileSearch className="h-5 w-5 text-[var(--k-accent)]" />
            </div>
            <div>
              <h2 className="text-base font-semibold text-white flex items-center gap-2">
                OCR « PDF Cherchable » Multipage
                <span className="text-[10px] font-mono uppercase px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-400/25">
                  100% Local • PDF/A 3 Tr
                </span>
              </h2>
              <p className="text-xs text-[var(--k-muted)] mt-0.5">
                Injecte une couche texte vectorielle invisible sous vos pages scannées : sélection souris (Ctrl+C), recherche (Ctrl+F) et surlignage deviennent actifs sans altérer l’image du scan.
              </p>
            </div>
          </div>
          <button
            type="button"
            disabled={isRunning}
            onClick={onClose}
            className="k-btn k-btn k-btn--icon--ghost p-1.5"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Scanned detection summary pill */}
        <div className="rounded-xl border border-white/10 bg-white/[0.03] px-3.5 py-2.5 flex items-center justify-between gap-3 text-xs">
          <div className="flex items-center gap-2 text-[var(--k-muted)]">
            <ScanText className="h-4 w-4 text-[var(--k-accent)] shrink-0" />
            {scannedPageIndices.length > 0 ? (
              <span>
                <strong className="text-white">{scannedPageIndices.length}</strong> page
                {scannedPageIndices.length > 1 ? 's scannées' : ' scannée'} sans texte sélectionnable détectée
                {scannedPageIndices.length > 1 ? 's' : ''} sur {pages.length}.
              </span>
            ) : (
              <span>
                Ce document possède déjà du texte natif sur ses {pages.length} page
                {pages.length > 1 ? 's' : ''}, mais vous pouvez relancer un OCR complet si nécessaire.
              </span>
            )}
          </div>
          <span className="font-mono text-[11px] text-[var(--k-accent)] shrink-0">
            {targetIndices.length} p. ciblée{targetIndices.length > 1 ? 's' : ''}
          </span>
        </div>

        {/* Configuration Grid */}
        <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
          <div className="space-y-1.5">
            <label className="block text-[11px] font-semibold uppercase tracking-wider text-[var(--k-dim)]">
              Étendue des pages à indexer
            </label>
            <KaonaSelect
              disabled={isRunning}
              value={scope}
              onChange={(e) => setScope(e.target.value as OcrScopeMode)}
              className="k-input w-full py-2 px-3 text-xs"
            >
              <option value="scanned-only">
                Pages scannées uniquement ({scannedPageIndices.length || pages.length} p. — Recommandé)
              </option>
              <option value="all">Toutes les pages du document ({pages.length} p.)</option>
              <option value="current">Page active uniquement (Page {activePageIndex + 1})</option>
              <option value="custom">Plage personnalisée (ex. 1-4, 7)</option>
            </KaonaSelect>
            {scope === 'custom' && (
              <input
                type="text"
                disabled={isRunning}
                value={customRange}
                onChange={(e) => setCustomRange(e.target.value)}
                placeholder="Ex : 1-5, 8, 11-14"
                className="k-input w-full py-1.5 px-3 text-xs mt-1.5 font-mono"
              />
            )}
          </div>

          <div className="space-y-1.5">
            <label className="block text-[11px] font-semibold uppercase tracking-wider text-[var(--k-dim)]">
              Langue(s) du document scanné
            </label>
            <KaonaSelect
              disabled={isRunning}
              value={lang}
              onChange={(e) => setLang(e.target.value)}
              className="k-input w-full py-2 px-3 text-xs"
            >
              {OCR_LANGUAGE_OPTIONS.map((opt) => (
                <option key={opt.code} value={opt.code}>
                  {opt.label}
                </option>
              ))}
            </KaonaSelect>
          </div>
        </div>

        <label className="k-glass-card flex items-center justify-between p-3 cursor-pointer text-xs">
          <div className="pr-3">
            <div className="font-medium text-white flex items-center gap-1.5">
              <Sparkles className="h-3.5 w-3.5 text-[var(--k-accent)]" />
              Prétraitement de netteté & contraste (invisible sur le PDF final)
            </div>
            <div className="text-[11px] text-[var(--k-dim)] mt-0.5">
              Blanchit virtuellement le papier gris/jauni uniquement pour le moteur Tesseract afin de maximiser la précision sur les vieux scans.
            </div>
          </div>
          <input
            type="checkbox"
            disabled={isRunning}
            checked={enhanceContrast}
            onChange={(e) => setEnhanceContrast(e.target.checked)}
            className="h-4 w-4 accent-[var(--k-accent)] shrink-0"
          />
        </label>

        {/* Live Progress */}
        {isRunning && progress && (
          <div className="rounded-xl border border-[var(--k-accent)]/35 bg-[rgba(var(--k-accent-rgb),0.08)] p-4 space-y-2.5">
            <div className="flex items-center justify-between text-xs">
              <span className="text-white font-medium flex items-center gap-2">
                <Loader2 className="h-3.5 w-3.5 animate-spin text-[var(--k-accent)]" />
                {progress.statusText}
              </span>
              <span className="font-mono text-[11px] text-[var(--k-accent)]">
                Étape {progress.currentStepIndex}/{progress.totalSteps} • {progress.overallPercent}%
              </span>
            </div>
            <div className="h-2 w-full rounded-full bg-black/45 overflow-hidden">
              <div
                style={{ width: `${Math.max(4, progress.overallPercent)}%` }}
                className="h-full bg-[var(--k-accent)] transition-all duration-200"
              />
            </div>
          </div>
        )}

        {/* Result Banner + Optional Text Copy/Export */}
        {lastResult && !isRunning && (
          <div className="rounded-xl border border-emerald-400/35 bg-emerald-500/10 p-4 space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-xs text-emerald-200 font-semibold">
                <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0" />
                <span>
                  PDF rendu 100 % cherchable ! {lastResult.processedPagesCount} page
                  {lastResult.processedPagesCount > 1 ? 's' : ''} indexée
                  {lastResult.processedPagesCount > 1 ? 's' : ''} •{' '}
                  {lastResult.recognizedWordsCount.toLocaleString()} mots intégrés
                  {lastResult.averageConfidence > 0
                    ? ` (confiance ${lastResult.averageConfidence}%)`
                    : ''}
                </span>
              </div>
              <div className="flex items-center gap-1.5">
                {lastResult.extractedMarkdown && workspaceHasRedactions(annotations, pages) && (
                  <span className="text-[11px] text-[var(--k-muted)]">
                    Document caviardé : le texte reconnu n’est ni copié ni exporté ici. Utilisez
                    Utilitaires → Texte, qui lit le document caviardé.
                  </span>
                )}
                {lastResult.extractedMarkdown && !workspaceHasRedactions(annotations, pages) && (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard
                          .writeText(lastResult.extractedMarkdown)
                          .catch(() => {});
                        onNotify('Texte intégral OCR copié dans le presse-papiers');
                      }}
                      className="k-btn py-1 px-2.5 text-[11px]"
                    >
                      <Copy className="h-3 w-3" />
                      Copier le texte
                    </button>
                    {onSaveExtractedMarkdown && (
                      <button
                        type="button"
                        onClick={() => {
                          const bytes = new TextEncoder().encode(
                            `# ${docTitle}\n\n${lastResult.extractedMarkdown}`
                          );
                          const clean = (docTitle || 'ocr-document')
                            .replace(/[^a-zA-Z0-9_-]+/g, '-')
                            .replace(/^-|-$/g, '');
                          onSaveExtractedMarkdown(bytes, `${clean || 'scan'}-ocr.md`);
                        }}
                        className="k-btn py-1 px-2.5 text-[11px]"
                      >
                        <Download className="h-3 w-3" />
                        Exporter .md
                      </button>
                    )}
                  </>
                )}
              </div>
            </div>
            <p className="text-[11px] text-emerald-100/80">
              Vous pouvez maintenant fermer cette fenêtre : utilisez directement <strong>Ctrl+F</strong>, la sélection souris <strong>Ctrl+C</strong> ou le surligneur sur votre scan, et faites <strong>Ctrl+S</strong> pour enregistrer le PDF enrichi.
            </p>
          </div>
        )}

        {/* Footer Buttons */}
        <div className="flex items-center justify-end gap-2.5 pt-2 border-t border-white/10">
          {isRunning ? (
            <button
              type="button"
              onClick={handleCancel}
              className="k-btn py-2 px-4 text-xs text-rose-300 border-rose-400/30 hover:bg-rose-500/15"
            >
              <Square className="h-3.5 w-3.5" />
              Arrêter l’OCR
            </button>
          ) : (
            <>
              <button
                type="button"
                onClick={onClose}
                className="k-btn k-btn--ghost py-2 px-4 text-xs"
              >
                {lastResult ? 'Terminer' : 'Annuler'}
              </button>
              <button
                type="button"
                disabled={targetIndices.length === 0}
                onClick={handleStartOcr}
                className="k-btn k-btn--primary py-2 px-5 text-xs font-semibold"
              >
                <ScanText className="h-4 w-4" />
                <span>
                  {lastResult
                    ? 'Relancer l’OCR'
                    : `Rendre cherchable (${targetIndices.length} page${
                        targetIndices.length > 1 ? 's' : ''
                      })`}
                </span>
              </button>
            </>
          )}
        </div>
      </div>
    </div>
  );
};
