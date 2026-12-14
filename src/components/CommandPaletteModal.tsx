import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Search, CornerDownLeft } from 'lucide-react';
import { useI18n } from '../i18n/I18nContext';

export interface CommandPaletteAction {
  id: string;
  title: string;
  subtitle?: string;
  category: string;
  keywords?: string;
  shortcut?: string;
  icon: React.ComponentType<{ className?: string }>;
  disabled?: boolean;
  onExecute: () => void;
}

interface CommandPaletteModalProps {
  isOpen: boolean;
  actions: CommandPaletteAction[];
  onClose: () => void;
}

export const CommandPaletteModal: React.FC<CommandPaletteModalProps> = ({
  isOpen,
  actions,
  onClose,
}) => {
  const { t } = useI18n();
  const [query, setQuery] = useState('');
  const [selectedIndex, setSelectedIndex] = useState(0);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const listRef = useRef<HTMLDivElement | null>(null);

  useEffect(() => {
    if (isOpen) {
      setQuery('');
      setSelectedIndex(0);
      requestAnimationFrame(() => {
        inputRef.current?.focus();
      });
    }
  }, [isOpen]);

  const filtered = useMemo(() => {
    const available = actions.filter((a) => !a.disabled);
    const q = query.trim().toLowerCase();
    if (!q) return available;
    const terms = q.split(/\s+/);
    return available.filter((item) => {
      const hay = `${item.title} ${item.subtitle || ''} ${item.category} ${item.keywords || ''}`.toLowerCase();
      return terms.every((term) => hay.includes(term));
    });
  }, [actions, query]);

  useEffect(() => {
    setSelectedIndex(0);
  }, [query]);

  useEffect(() => {
    if (!listRef.current) return;
    const activeEl = listRef.current.querySelector<HTMLElement>(
      `[data-palette-idx="${selectedIndex}"]`
    );
    activeEl?.scrollIntoView({ block: 'nearest' });
  }, [selectedIndex]);

  if (!isOpen) return null;

  const handleKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === 'Escape') {
      e.preventDefault();
      e.stopPropagation();
      onClose();
      return;
    }
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setSelectedIndex((prev) => (filtered.length > 0 ? (prev + 1) % filtered.length : 0));
      return;
    }
    if (e.key === 'ArrowUp') {
      e.preventDefault();
      setSelectedIndex((prev) =>
        filtered.length > 0 ? (prev - 1 + filtered.length) % filtered.length : 0
      );
      return;
    }
    if (e.key === 'Enter') {
      e.preventDefault();
      const target = filtered[selectedIndex];
      if (target) {
        onClose();
        target.onExecute();
      }
    }
  };

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-[125] flex items-start justify-center bg-black/90 sm:bg-black/70 backdrop-blur-md px-3 sm:px-4"
      style={{
        paddingTop: 'max(11vh, calc(var(--k-safe-top, 0px) + 14px))',
        paddingBottom: 'max(16px, calc(var(--k-safe-bottom, 0px) + 10px))',
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        onKeyDown={handleKeyDown}
        className="k-glass-modal w-full max-w-xl overflow-hidden shadow-[0_32px_90px_rgba(0,0,0,0.85)] border border-white/15"
      >
        {/* Search Input Bar */}
        <div className="flex items-center gap-3 px-4 py-3.5 border-b border-white/10">
          <Search className="h-4 w-4 text-[var(--k-accent)] shrink-0" />
          <input
            ref={inputRef}
            type="text"
            value={query}
            onChange={(e) => setQuery(e.target.value)}
            placeholder={t('palette.placeholder')}
            className="flex-1 bg-transparent text-sm text-white placeholder-[var(--k-dim)] focus:outline-none"
          />
          <kbd className="rounded bg-white/8 px-1.5 py-0.5 text-[10px] font-mono text-[var(--k-dim)] border border-white/10">
            Esc
          </kbd>
        </div>

        {/* Results */}
        <div ref={listRef} className="max-h-[54vh] overflow-y-auto p-2 space-y-0.5">
          {filtered.length === 0 ? (
            <div className="py-10 text-center text-xs text-[var(--k-dim)]">
              {t('palette.noResults')}
            </div>
          ) : (
            filtered.map((action, idx) => {
              const Icon = action.icon;
              const isSelected = idx === selectedIndex;
              return (
                <button
                  key={action.id}
                  type="button"
                  data-palette-idx={idx}
                  onMouseEnter={() => setSelectedIndex(idx)}
                  onClick={() => {
                    onClose();
                    action.onExecute();
                  }}
                  className={`w-full flex items-center justify-between gap-3 rounded-xl px-3 py-2.5 text-left transition ${
                    isSelected
                      ? 'bg-[rgba(var(--k-accent-rgb),0.15)] border border-[rgba(var(--k-accent-rgb),0.4)]'
                      : 'border border-transparent hover:bg-white/[0.04]'
                  }`}
                >
                  <div className="flex items-center gap-3 min-w-0">
                    <div
                      className={`h-8 w-8 rounded-lg flex items-center justify-center shrink-0 border ${
                        isSelected
                          ? 'bg-[var(--k-accent)] text-[#0b0c10] border-transparent'
                          : 'bg-white/[0.04] text-[var(--k-muted)] border-white/8'
                      }`}
                    >
                      <Icon className="h-4 w-4" />
                    </div>
                    <div className="min-w-0">
                      <div className="flex items-center gap-2">
                        <span className="text-xs font-semibold text-white truncate">
                          {action.title}
                        </span>
                        <span className="text-[9.5px] uppercase tracking-wider px-1.5 py-0.2 rounded bg-white/6 text-[var(--k-dim)] shrink-0">
                          {action.category}
                        </span>
                      </div>
                      {action.subtitle && (
                        <div className="text-[11px] text-[var(--k-dim)] truncate mt-0.5">
                          {action.subtitle}
                        </div>
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-2 shrink-0">
                    {action.shortcut && (
                      <kbd className="rounded bg-white/8 px-1.5 py-0.5 text-[10px] font-mono text-[var(--k-muted)] border border-white/10">
                        {action.shortcut}
                      </kbd>
                    )}
                    {isSelected && (
                      <CornerDownLeft className="h-3.5 w-3.5 text-[var(--k-accent)]" />
                    )}
                  </div>
                </button>
              );
            })
          )}
        </div>

        {/* Footer Hints */}
        <div className="flex items-center justify-between px-4 py-2 border-t border-white/8 bg-black/30 text-[10.5px] text-[var(--k-dim)]">
          <div className="flex items-center gap-3">
            <span>{t('palette.hintNavigate')}</span>
            <span>{t('palette.hintRun')}</span>
            <span>{t('palette.hintClose')}</span>
          </div>
          <span className="font-mono text-[10px]">Ctrl+K</span>
        </div>
      </div>
    </div>
  );
};
