import React, { useState } from 'react';
import {
  Pin,
  Copy,
  FileText,
  Download,
  Trash2,
  ChevronDown,
  ChevronUp,
  Check,
  Sparkles,
  ExternalLink,
  X,
} from 'lucide-react';
import type { PinnedSnippetItem } from '../types/pdf';

interface PinnedSnippetsDockProps {
  snippets: PinnedSnippetItem[];
  onJumpToPage: (pageNumber: number) => void;
  onRemoveSnippet: (id: string) => void;
  onUpdateSnippet: (id: string, patch: Partial<PinnedSnippetItem>) => void;
  onClearAll: () => void;
  onToast?: (msg: string) => void;
}

export const PinnedSnippetsDock: React.FC<PinnedSnippetsDockProps> = ({
  snippets,
  onJumpToPage,
  onRemoveSnippet,
  onUpdateSnippet,
  onClearAll,
  onToast,
}) => {
  const [dockCollapsed, setDockCollapsed] = useState(false);
  const [copiedId, setCopiedId] = useState<string | null>(null);
  const [ocrBusyId, setOcrBusyId] = useState<string | null>(null);

  if (snippets.length === 0) return null;

  const copySnippetImage = async (snip: PinnedSnippetItem) => {
    try {
      const resp = await fetch(snip.dataUrl);
      const blob = await resp.blob();
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
      setCopiedId(`${snip.id}_img`);
      setTimeout(() => setCopiedId(null), 1800);
      onToast?.('Image de l’extrait copiée dans le presse-papiers !');
    } catch {
      onToast?.('Impossible de copier l’image dans ce contexte navigateur.');
    }
  };

  const copyOrOcrSnippetText = async (snip: PinnedSnippetItem) => {
    if (snip.extractedText && snip.extractedText.trim().length > 2) {
      await navigator.clipboard.writeText(snip.extractedText.trim());
      setCopiedId(`${snip.id}_txt`);
      setTimeout(() => setCopiedId(null), 1800);
      onToast?.('Texte de l’extrait copié !');
      return;
    }

    // Run on-demand local OCR via Tesseract.js if the snippet came from a scan/image
    setOcrBusyId(snip.id);
    try {
      const Tesseract = await import('tesseract.js');
      const res = await Tesseract.recognize(snip.dataUrl, 'fra+eng');
      const txt = (res.data?.text || '').trim();
      if (txt) {
        onUpdateSnippet(snip.id, { extractedText: txt });
        await navigator.clipboard.writeText(txt);
        setCopiedId(`${snip.id}_txt`);
        setTimeout(() => setCopiedId(null), 1800);
        onToast?.('Texte extrait par OCR local et copié !');
      } else {
        onToast?.('Aucun texte lisible détecté dans cet extrait.');
      }
    } catch {
      onToast?.('Échec de la reconnaissance OCR sur cet extrait.');
    } finally {
      setOcrBusyId(null);
    }
  };

  const downloadSnippetPng = (snip: PinnedSnippetItem) => {
    const a = document.createElement('a');
    a.href = snip.dataUrl;
    a.download = `Extrait_p${snip.pageNumber}_${snip.id.slice(-4)}.png`;
    a.click();
  };

  return (
    <div className="fixed bottom-16 right-5 z-40 w-80 max-w-[90vw] k-glass-modal rounded-2xl border border-[rgba(var(--k-accent-rgb),0.4)] bg-[#0b0e16]/95 shadow-[0_22px_60px_rgba(0,0,0,0.85)] overflow-hidden">
      {/* Header */}
      <div className="flex items-center justify-between px-3.5 py-2.5 border-b border-white/10 bg-black/40">
        <button
          type="button"
          onClick={() => setDockCollapsed((v) => !v)}
          className="flex items-center gap-2 text-xs font-bold text-white hover:text-[var(--k-accent)] transition"
        >
          <Pin className="h-3.5 w-3.5 text-[var(--k-accent)]" />
          <span>Extraits Épinglés ({snippets.length})</span>
          {dockCollapsed ? (
            <ChevronUp className="h-3.5 w-3.5 text-slate-400" />
          ) : (
            <ChevronDown className="h-3.5 w-3.5 text-slate-400" />
          )}
        </button>

        <button
          type="button"
          onClick={onClearAll}
          className="text-[10.5px] text-slate-400 hover:text-rose-300 flex items-center gap-1 transition"
          title="Tout désépingler"
        >
          <Trash2 className="h-3 w-3" />
          Vider
        </button>
      </div>

      {/* Cards */}
      {!dockCollapsed && (
        <div className="max-h-[55vh] overflow-y-auto p-2.5 space-y-2.5">
          {snippets.map((snip) => (
            <div
              key={snip.id}
              className="rounded-xl border border-white/12 bg-white/[0.03] p-2.5 space-y-2"
            >
              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => onJumpToPage(snip.pageNumber)}
                  className="inline-flex items-center gap-1 rounded-full bg-[var(--k-accent)]/20 text-[var(--k-accent)] border border-[var(--k-accent)]/35 px-2 py-0.5 text-[10.5px] font-semibold hover:bg-[var(--k-accent)]/30 transition"
                  title="Revenir directement à la page source de cet extrait"
                >
                  <span>Page {snip.pageNumber}</span>
                  <ExternalLink className="h-2.5 w-2.5" />
                </button>
                <span className="text-[10px] text-slate-400 truncate flex-1">
                  {snip.docTitle}
                </span>
                <button
                  type="button"
                  onClick={() => onRemoveSnippet(snip.id)}
                  className="text-slate-400 hover:text-white p-0.5"
                  title="Désépingler"
                >
                  <X className="h-3.5 w-3.5" />
                </button>
              </div>

              {!snip.minimized && (
                <div className="rounded-lg bg-white p-1.5 max-h-44 overflow-auto flex items-center justify-center">
                  <img
                    src={snip.dataUrl}
                    alt={`Extrait p.${snip.pageNumber}`}
                    className="max-w-full max-h-40 object-contain rounded"
                  />
                </div>
              )}

              {snip.extractedText && !snip.minimized && (
                <div className="rounded-lg bg-black/50 border border-white/8 px-2.5 py-1.5 text-[10.5px] text-slate-300 line-clamp-2">
                  {snip.extractedText}
                </div>
              )}

              <div className="flex items-center justify-between gap-1 pt-0.5">
                <button
                  type="button"
                  onClick={() => copySnippetImage(snip)}
                  className="k-btn py-1 px-2 text-[10.5px] flex-1 justify-center"
                  title="Copier l'image HD dans le presse-papiers"
                >
                  {copiedId === `${snip.id}_img` ? (
                    <Check className="h-3 w-3 text-emerald-400" />
                  ) : (
                    <Copy className="h-3 w-3 text-[var(--k-accent)]" />
                  )}
                  Image
                </button>

                <button
                  type="button"
                  disabled={ocrBusyId === snip.id}
                  onClick={() => copyOrOcrSnippetText(snip)}
                  className="k-btn py-1 px-2 text-[10.5px] flex-1 justify-center"
                  title="Copier le texte (ou lancer l'OCR local si scan)"
                >
                  {copiedId === `${snip.id}_txt` ? (
                    <Check className="h-3 w-3 text-emerald-400" />
                  ) : ocrBusyId === snip.id ? (
                    <Sparkles className="h-3 w-3 animate-spin text-amber-300" />
                  ) : (
                    <FileText className="h-3 w-3 text-sky-400" />
                  )}
                  {ocrBusyId === snip.id ? 'OCR…' : 'Texte'}
                </button>

                <button
                  type="button"
                  onClick={() => downloadSnippetPng(snip)}
                  className="k-btn k-btn--icon py-1 px-2 text-[10.5px]"
                  title="Enregistrer l'extrait en PNG"
                >
                  <Download className="h-3 w-3" />
                </button>
              </div>
            </div>
          ))}
        </div>
      )}
    </div>
  );
};
