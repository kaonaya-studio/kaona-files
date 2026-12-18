import React, { useState } from 'react';
import {
  X,
  FilePlus2,
  Copy,
  Scissors,
  RotateCw,
  Trash2,
  FileSpreadsheet,
  CheckSquare,
  Square,
  Sparkles,
  FileOutput,
  ArrowUpDown,
} from 'lucide-react';
import type { LoadedSourceDoc, PageAnnotation, PageDescriptor } from '../types/pdf';
import { PageThumbnail } from './PageThumbnail';

interface PageOrganizerModalProps {
  isOpen: boolean;
  pages: PageDescriptor[];
  sourceDocs: LoadedSourceDoc[];
  annotations: PageAnnotation[];
  activePageIndex: number;
  onClose: () => void;
  onSelectPage: (index: number) => void;
  onClonePage: (index: number) => void;
  onCloneEntireDocument: () => void;
  onRotatePage: (index: number) => void;
  onDeletePage: (index: number) => void;
  onMovePage: (fromIndex: number, toIndex: number) => void;
  onReversePages: () => void;
  onInsertBlankPage: (afterIndex: number) => void;
  onMergeFiles: (files: FileList) => void;
  onExtractPagesToPdf: (pageIndices: number[], label: string) => void;
  onSplitAllPagesToZip: () => void;
}

export const PageOrganizerModal: React.FC<PageOrganizerModalProps> = ({
  isOpen,
  pages,
  sourceDocs,
  annotations,
  activePageIndex,
  onClose,
  onSelectPage,
  onClonePage,
  onCloneEntireDocument,
  onRotatePage,
  onDeletePage,
  onMovePage,
  onReversePages,
  onInsertBlankPage,
  onMergeFiles,
  onExtractPagesToPdf,
  onSplitAllPagesToZip,
}) => {
  const [selectedIds, setSelectedIds] = useState<Set<string>>(new Set());
  const [rangeInput, setRangeInput] = useState<string>('');

  if (!isOpen) return null;

  const toggleSelect = (id: string) => {
    setSelectedIds((prev) => {
      const next = new Set(prev);
      if (next.has(id)) next.delete(id);
      else next.add(id);
      return next;
    });
  };

  const selectAll = () => {
    if (selectedIds.size === pages.length) {
      setSelectedIds(new Set());
    } else {
      setSelectedIds(new Set(pages.map((p) => p.id)));
    }
  };

  const getSelectedIndices = (): number[] => {
    const out: number[] = [];
    pages.forEach((p, idx) => {
      if (selectedIds.has(p.id)) out.push(idx);
    });
    return out;
  };

  const handleBatchCloneSelected = () => {
    const indices = getSelectedIndices();
    if (indices.length === 0) return;
    [...indices].reverse().forEach((idx) => onClonePage(idx));
  };

  const handleBatchRotateSelected = () => {
    const indices = getSelectedIndices();
    indices.forEach((idx) => onRotatePage(idx));
  };

  const handleBatchDeleteSelected = () => {
    const indices = getSelectedIndices();
    if (indices.length === 0 || indices.length >= pages.length) return;
    [...indices].reverse().forEach((idx) => onDeletePage(idx));
    setSelectedIds(new Set());
  };

  const handleExtractByRange = () => {
    if (!rangeInput.trim()) return;
    const indices = new Set<number>();
    const parts = rangeInput.split(',');
    for (const part of parts) {
      const trimmed = part.trim();
      if (trimmed.includes('-')) {
        const [startStr, endStr] = trimmed.split('-');
        const start = parseInt(startStr, 10);
        const end = parseInt(endStr, 10);
        if (!isNaN(start) && !isNaN(end)) {
          for (let i = Math.min(start, end); i <= Math.max(start, end); i++) {
            if (i >= 1 && i <= pages.length) indices.add(i - 1);
          }
        }
      } else {
        const num = parseInt(trimmed, 10);
        if (!isNaN(num) && num >= 1 && num <= pages.length) {
          indices.add(num - 1);
        }
      }
    }
    const sorted = Array.from(indices).sort((a, b) => a - b);
    if (sorted.length > 0) {
      onExtractPagesToPdf(sorted, `extrait-p${rangeInput.replace(/\s+/g, '')}`);
    }
  };

  const selectedIndices = getSelectedIndices();

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-md p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="k-glass-modal w-full max-w-6xl flex flex-col max-h-[92vh] overflow-hidden"
      >
        {/* Top Bar */}
        <div className="flex flex-wrap items-center justify-between gap-4 px-6 py-4 border-b border-white/10">
          <div>
            <h2 className="text-base font-semibold text-white flex items-center gap-2">
              Organiseur Visuel — Fusionner, Cloner, Découper & Réordonner
              <span className="text-xs font-medium px-2.5 py-0.5 rounded-full bg-white/10 text-[var(--k-accent)] border border-white/10">
                {pages.length} {pages.length === 1 ? 'page' : 'pages'}
              </span>
            </h2>
            <p className="text-xs text-[var(--k-dim)]">
              Combinez plusieurs PDF ou images, dupliquez des pages avec leurs signatures ou extrayez une sélection
            </p>
          </div>

          <div className="flex items-center gap-2">
            <label className="k-btn k-btn--primary cursor-pointer">
              <FilePlus2 className="h-3.5 w-3.5" />
              Fusionner PDF / Images
              <input
                type="file"
                multiple
                accept=".pdf,image/*"
                onChange={(e) => {
                  if (e.target.files && e.target.files.length > 0) {
                    onMergeFiles(e.target.files);
                    e.target.value = '';
                  }
                }}
                className="hidden"
              />
            </label>

            <button
              type="button"
              onClick={onCloneEntireDocument}
              className="k-btn k-btn--soft"
              title="Dupliquer toutes les pages du document (2×)"
            >
              <Sparkles className="h-3.5 w-3.5 text-[var(--k-accent)]" />
              Cloner tout le PDF (2×)
            </button>

            <button
              type="button"
              onClick={() => onInsertBlankPage(pages.length - 1)}
              className="k-btn"
            >
              <FileSpreadsheet className="h-3.5 w-3.5" />
              + Page vierge
            </button>

            <button
              type="button"
              onClick={onClose}
              className="k-btn k-btn k-btn--icon--ghost p-2 rounded-lg"
            >
              <X className="h-4 w-4" />
            </button>
          </div>
        </div>

        {/* Batch Selection & Split/Extract Toolbar */}
        <div className="flex flex-wrap items-center justify-between gap-3 px-6 py-3 border-b border-white/10 bg-black/35">
          <div className="flex flex-wrap items-center gap-2">
            <button type="button" onClick={selectAll} className="k-btn text-xs">
              {selectedIds.size === pages.length ? (
                <CheckSquare className="h-3.5 w-3.5 text-emerald-400" />
              ) : (
                <Square className="h-3.5 w-3.5 text-white/50" />
              )}
              {selectedIds.size === pages.length ? 'Tout désélectionner' : 'Tout sélectionner'}
            </button>

            <button type="button" onClick={onReversePages} className="k-btn text-xs">
              <ArrowUpDown className="h-3.5 w-3.5 text-[var(--k-accent)]" />
              Inverser l’ordre
            </button>

            {selectedIndices.length > 0 && (
              <div className="flex items-center gap-1.5 pl-2 border-l border-white/10">
                <span className="text-xs font-semibold text-emerald-400 mr-1">
                  {selectedIndices.length} sélectionnée(s) :
                </span>
                <button
                  type="button"
                  onClick={handleBatchCloneSelected}
                  className="k-btn text-xs"
                >
                  <Copy className="h-3.5 w-3.5 text-[var(--k-accent)]" />
                  Cloner
                </button>
                <button
                  type="button"
                  onClick={handleBatchRotateSelected}
                  className="k-btn text-xs"
                >
                  <RotateCw className="h-3.5 w-3.5" />
                  Pivoter
                </button>
                <button
                  type="button"
                  onClick={() =>
                    onExtractPagesToPdf(
                      selectedIndices,
                      `selection-${selectedIndices.length}-pages`
                    )
                  }
                  className="k-btn k-btn--soft text-xs"
                >
                  <FileOutput className="h-3.5 w-3.5 text-emerald-400" />
                  Extraire en PDF
                </button>
                <button
                  type="button"
                  onClick={handleBatchDeleteSelected}
                  disabled={selectedIndices.length >= pages.length}
                  className="k-btn text-xs text-rose-300"
                >
                  <Trash2 className="h-3.5 w-3.5" />
                  Supprimer
                </button>
              </div>
            )}
          </div>

          {/* Range Split / Burst Split */}
          <div className="flex flex-wrap items-center gap-2">
            <div className="flex items-center rounded-xl border border-white/12 bg-black/40 overflow-hidden">
              <span className="px-2.5 text-xs text-[var(--k-muted)] flex items-center gap-1">
                <Scissors className="h-3.5 w-3.5 text-[var(--k-accent)]" />
                Pages :
              </span>
              <input
                type="text"
                value={rangeInput}
                onChange={(e) => setRangeInput(e.target.value)}
                placeholder="ex: 1-2, 4"
                className="w-24 bg-transparent px-2 py-1.5 text-xs text-white placeholder-white/35 focus:outline-none"
              />
              <button
                type="button"
                onClick={handleExtractByRange}
                disabled={!rangeInput.trim()}
                className="bg-[var(--k-accent)] text-[#0b0c10] disabled:opacity-35 px-3 py-1.5 text-xs font-semibold transition"
              >
                Extraire
              </button>
            </div>

            <button
              type="button"
              onClick={onSplitAllPagesToZip}
              className="k-btn text-xs"
              title="Exporter chaque page dans un fichier PDF individuel au sein d'une archive ZIP"
            >
              <Scissors className="h-3.5 w-3.5 text-[var(--k-accent-2)]" />
              Séparer toutes les pages (.ZIP)
            </button>
          </div>
        </div>

        {/* Grid of Pages */}
        <div className="flex-1 overflow-y-auto p-6 bg-black/25">
          <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5 gap-4">
            {pages.map((p, idx) => {
              const srcDoc = sourceDocs.find((s) => s.id === p.sourceDocId);
              const annCount = annotations.filter((a) => a.pageId === p.id).length;
              return (
                <PageThumbnail
                  key={p.id}
                  index={idx}
                  total={pages.length}
                  page={p}
                  sourceDoc={srcDoc}
                  isActive={idx === activePageIndex}
                  isSelected={selectedIds.has(p.id)}
                  annotationCount={annCount}
                  compact={false}
                  onSelect={() => {
                    onSelectPage(idx);
                    onClose();
                  }}
                  onToggleCheck={() => toggleSelect(p.id)}
                  onClone={() => onClonePage(idx)}
                  onRotate={() => onRotatePage(idx)}
                  onDelete={() => onDeletePage(idx)}
                  onMoveUp={() => idx > 0 && onMovePage(idx, idx - 1)}
                  onMoveDown={() =>
                    idx < pages.length - 1 && onMovePage(idx, idx + 1)
                  }
                />
              );
            })}
          </div>
        </div>
      </div>
    </div>
  );
};
