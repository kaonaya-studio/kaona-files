import React, { useEffect, useRef, useState } from 'react';
import {
  Copy,
  RotateCw,
  Trash2,
  ArrowUp,
  ArrowDown,
  CheckSquare,
  Square,
} from 'lucide-react';
import type { LoadedSourceDoc, MagicEnhancementConfig, PageDescriptor } from '../types/pdf';
import { renderPageToCanvas } from '../utils/pdfEngine';
import { useI18n } from '../i18n/I18nContext';
import { viewerString } from '../i18n/viewerStrings';

interface PageThumbnailProps {
  index: number;
  total: number;
  page: PageDescriptor;
  sourceDoc: LoadedSourceDoc | undefined;
  magic?: MagicEnhancementConfig;
  isActive: boolean;
  isSelected?: boolean;
  annotationCount: number;
  compact?: boolean;
  onSelect: () => void;
  onToggleCheck?: () => void;
  onClone: () => void;
  onRotate: () => void;
  onDelete: () => void;
  onMoveUp: () => void;
  onMoveDown: () => void;
  onContextMenu?: (e: React.MouseEvent<HTMLDivElement>) => void;
}

export const PageThumbnail: React.FC<PageThumbnailProps> = ({
  index,
  total,
  page,
  sourceDoc,
  magic,
  isActive,
  isSelected = false,
  annotationCount,
  compact = true,
  onSelect,
  onToggleCheck,
  onClone,
  onRotate,
  onDelete,
  onMoveUp,
  onMoveDown,
  onContextMenu,
}) => {
  const { t, language } = useI18n();
  const cardRef = useRef<HTMLDivElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const [hasEnteredViewport, setHasEnteredViewport] = useState<boolean>(
    total <= 20 || isActive || index < 8
  );

  useEffect(() => {
    if (hasEnteredViewport || total <= 20 || isActive) {
      if (!hasEnteredViewport) setHasEnteredViewport(true);
      return;
    }
    const el = cardRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') {
      setHasEnteredViewport(true);
      return;
    }
    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setHasEnteredViewport(true);
          observer.disconnect();
        }
      },
      { rootMargin: '480px 0px' }
    );
    observer.observe(el);
    return () => observer.disconnect();
  }, [hasEnteredViewport, total, isActive]);

  useEffect(() => {
    let cancelled = false;
    if (!hasEnteredViewport || !sourceDoc || !canvasRef.current) return;

    const thumbScale = compact ? 0.22 : 0.35;
    renderPageToCanvas(sourceDoc, page, canvasRef.current, thumbScale, true, magic).catch(() => {
      if (!cancelled) {
        // ignore transient render cancellation
      }
    });

    return () => {
      cancelled = true;
    };
  }, [
    hasEnteredViewport,
    sourceDoc,
    page.id,
    page.sourcePageIndex,
    page.rotation,
    page.cropBox,
    page.deskewAngle,
    page.pageDecor,
    magic,
    compact,
  ]);

  return (
    <div
      ref={cardRef}
      onClick={onSelect}
      onContextMenu={onContextMenu}
      className={`k-glass-card group relative p-2 transition cursor-pointer select-none overflow-hidden ${
        isActive
          ? 'border-[var(--k-accent)] bg-[rgba(var(--k-accent-rgb),0.11)]'
          : isSelected
          ? 'border-[var(--k-accent)]/60 bg-[rgba(var(--k-accent-rgb),0.07)]'
          : ''
      }`}
    >
      {/* Top row: Page # + Optional Checkbox + Status Pills (never overlapping) */}
      <div className="flex items-center justify-between gap-1 mb-1.5 min-w-0">
        <div className="flex items-center gap-1.5 min-w-0">
          {onToggleCheck && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                onToggleCheck();
              }}
              className="text-[var(--k-muted)] hover:text-[var(--k-accent)] transition shrink-0"
              title="Sélectionner cette page"
            >
              {isSelected ? (
                <CheckSquare className="h-3.5 w-3.5 text-[var(--k-accent)]" />
              ) : (
                <Square className="h-3.5 w-3.5" />
              )}
            </button>
          )}
          <span
            className={`text-[11px] font-semibold px-1.5 py-0.5 rounded shrink-0 ${
              isActive
                ? 'bg-[var(--k-accent)] text-[#0b0c10]'
                : 'bg-white/7 text-[var(--k-muted)]'
            }`}
          >
            {viewerString(language, 'pageN', { n: index + 1 })}
          </span>
          {page.isCloned && (
            <span className="text-[9.5px] font-medium px-1.5 py-0.5 rounded bg-white/6 text-[var(--k-dim)] truncate">
              Clonée
            </span>
          )}
        </div>

        <div className="flex items-center gap-1 shrink-0">
          {page.rotation > 0 && (
            <span className="text-[9.5px] font-mono text-[var(--k-dim)]">
              {page.rotation}°
            </span>
          )}
          {annotationCount > 0 && (
            <span
              title={`${annotationCount} élément(s) sur cette page`}
              className="text-[10px] font-semibold px-1.5 py-0.5 rounded-full bg-[rgba(var(--k-accent-rgb),0.16)] text-[var(--k-accent)]"
            >
              {annotationCount}
            </span>
          )}
        </div>
      </div>

      {/* Rendered Page Canvas */}
      <div className="relative flex items-center justify-center rounded-md bg-black/35 p-1.5 overflow-hidden min-h-[108px] border border-white/5">
        <canvas
          ref={canvasRef}
          className="rounded-sm shadow-sm max-w-full h-auto pointer-events-none"
        />
      </div>

      {/* Source filename label only in wide Grid organizer view */}
      {!compact && (
        <div className="mt-1.5 flex items-center justify-between text-[10px] text-[var(--k-dim)] truncate">
          <span className="truncate" title={page.sourceName}>
            {page.sourceName} (#{page.originalPageNumber})
          </span>
        </div>
      )}

      {/* Clean, Non-Overlapping Footer Action Bar */}
      <div
        onClick={(e) => e.stopPropagation()}
        className="mt-1.5 flex items-center justify-between gap-1 border-t border-white/6 pt-1.5 min-w-0"
      >
        <button
          type="button"
          onClick={onClone}
          title={t('sidebar.clone')}
          className="flex items-center gap-1 rounded px-1.5 py-0.5 text-[10.5px] font-medium text-[var(--k-muted)] hover:bg-white/10 hover:text-[var(--k-fg)] transition shrink-0"
        >
          <Copy className="h-3 w-3 text-[var(--k-accent)] shrink-0" />
          <span>{t('sidebar.clone')}</span>
        </button>

        <div className="flex items-center gap-0.5 shrink-0">
          <button
            type="button"
            onClick={onRotate}
            title={t('sidebar.rotate')}
            className="rounded p-1 text-[var(--k-dim)] hover:bg-white/10 hover:text-[var(--k-fg)] transition"
          >
            <RotateCw className="h-3 w-3" />
          </button>
          <button
            type="button"
            onClick={onMoveUp}
            disabled={index === 0}
            title="↑"
            className="rounded p-1 text-[var(--k-dim)] hover:bg-white/10 hover:text-[var(--k-fg)] disabled:opacity-20 transition"
          >
            <ArrowUp className="h-3 w-3" />
          </button>
          <button
            type="button"
            onClick={onMoveDown}
            disabled={index === total - 1}
            title="↓"
            className="rounded p-1 text-[var(--k-dim)] hover:bg-white/10 hover:text-[var(--k-fg)] disabled:opacity-20 transition"
          >
            <ArrowDown className="h-3 w-3" />
          </button>
          <button
            type="button"
            onClick={onDelete}
            disabled={total <= 1}
            title={t('sidebar.delete')}
            className="rounded p-1 text-[var(--k-dim)] hover:bg-rose-500/20 hover:text-rose-300 disabled:opacity-20 transition"
          >
            <Trash2 className="h-3 w-3" />
          </button>
        </div>
      </div>
    </div>
  );
};
