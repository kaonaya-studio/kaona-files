import React, { useEffect, useMemo, useState } from 'react';
import { redactionSafeWorkspace } from '../utils/redactionSafeWorkspace';
import {
  X,
  FileText,
  Download,
  Copy,
  Check,
  Table2,
  List,
  Heading1,
  AlignLeft,
  Sparkles,
  RefreshCw,
} from 'lucide-react';
import type {
  DocumentMetadata,
  LoadedSourceDoc,
  PageAnnotation,
  PageDescriptor,
} from '../types/pdf';
import {
  type OfficeExportFormat,
  type ReconstructedDocument,
  reconstructStructuredDocument,
  exportToDocxBytes,
  exportToOdtBytes,
  exportToRtfBytes,
  exportToMarkdownText,
  exportToEditableHtmlText,
  exportToPlainText,
  triggerBinaryDownload,
  triggerTextDownload,
} from '../utils/documentExportEngine';

interface OfficeExportModalProps {
  isOpen: boolean;
  onClose: () => void;
  pages: PageDescriptor[];
  sourceDocsMap: Map<string, LoadedSourceDoc>;
  annotationsByPage: Record<string, PageAnnotation[]>;
  metadata: DocumentMetadata;
  onNotify: (msg: string) => void;
}

const FORMAT_CARDS: Array<{
  id: OfficeExportFormat;
  title: string;
  ext: string;
  badge: string;
  desc: string;
  accent: string;
}> = [
  {
    id: 'docx',
    title: 'Microsoft Word',
    ext: '.docx',
    badge: 'Word / Pages / Docs',
    desc: 'OpenXML natif avec styles Titre 1–3, paragraphes fluides et tableaux structurés.',
    accent: 'border-blue-400/50 bg-blue-500/12 text-blue-200',
  },
  {
    id: 'odt',
    title: 'LibreOffice Writer',
    ext: '.odt',
    badge: 'ODF 1.2 Standard',
    desc: 'Format ouvert OASIS OpenDocument 1.2 natif pour LibreOffice, OpenOffice et Collabora.',
    accent: 'border-emerald-400/50 bg-emerald-500/12 text-emerald-200',
  },
  {
    id: 'rtf',
    title: 'Rich Text Universel',
    ext: '.rtf',
    badge: 'Universel',
    desc: 'Compatible WordPad, macOS TextEdit, LibreOffice et tout traitement de texte.',
    accent: 'border-violet-400/50 bg-violet-500/12 text-violet-200',
  },
  {
    id: 'md',
    title: 'Markdown Structuré',
    ext: '.md',
    badge: 'GFM / Notion / Obsidian',
    desc: 'Titres #, listes, tableaux | pipe | et séparateurs — réouvrable dans Kaona Files.',
    accent: 'border-amber-400/50 bg-amber-500/12 text-amber-200',
  },
  {
    id: 'html',
    title: 'HTML5 Éditable',
    ext: '.html',
    badge: 'Web + Édition Directe',
    desc: 'Page autonome responsive avec bouton intégré « Éditer le texte » dans le navigateur.',
    accent: 'border-sky-400/50 bg-sky-500/12 text-sky-200',
  },
  {
    id: 'txt',
    title: 'Texte Brut UTF-8',
    ext: '.txt',
    badge: 'Texte pur',
    desc: 'Paragraphes nettoyés sans césures cassées, listes indentées et colonnes alignées.',
    accent: 'border-zinc-400/40 bg-white/8 text-zinc-200',
  },
];

export const OfficeExportModal: React.FC<OfficeExportModalProps> = ({
  isOpen,
  onClose,
  pages,
  sourceDocsMap,
  annotationsByPage,
  metadata,
  onNotify,
}) => {
  const [selectedFormat, setSelectedFormat] = useState<OfficeExportFormat>('docx');
  const [includeUserAnnotations, setIncludeUserAnnotations] = useState(true);
  const [detectTables, setDetectTables] = useState(true);
  const [mergeWrappedLines, setMergeWrappedLines] = useState(true);
  const [insertPageBreaks, setInsertPageBreaks] = useState(true);

  const [reconstructed, setReconstructed] = useState<ReconstructedDocument | null>(null);
  const [isAnalyzing, setIsAnalyzing] = useState(false);
  const [isExporting, setIsExporting] = useState(false);
  const [copied, setCopied] = useState(false);
  const sourceDocs = useMemo(() => Array.from(sourceDocsMap.values()), [sourceDocsMap]);

  useEffect(() => {
    if (!isOpen || pages.length === 0) return;
    let cancelled = false;
    setIsAnalyzing(true);
    // With a redaction, read the compiled PDF (redacted pages are flat images there): the source
    // text under a redaction box must never reach Word, ODT, RTF, Markdown, HTML or text.
    redactionSafeWorkspace({ sourceDocs, pages, annotations: annotationsByPage, metadata })
      .then((view) => {
        const viewAnnotationsByPage: Record<string, PageAnnotation[]> = view.compiled
          ? {}
          : annotationsByPage;
        return reconstructStructuredDocument(
          view.pages,
          view.compiled ? new Map(view.sourceDocs.map((d) => [d.id, d])) : sourceDocsMap,
          viewAnnotationsByPage,
          metadata,
          {
            includeUserAnnotations,
            detectTables,
            mergeWrappedLines,
            insertPageBreaks,
          }
        );
      })
      .then((doc) => {
        if (!cancelled) setReconstructed(doc);
      })
      .catch(() => {
        if (cancelled) return;
        setReconstructed(null);
        onNotify('Export impossible : le document caviardé n’a pas pu être préparé.');
      })
      .finally(() => {
        if (!cancelled) setIsAnalyzing(false);
      });

    return () => {
      cancelled = true;
    };
  }, [
    isOpen,
    pages,
    sourceDocs,
    sourceDocsMap,
    annotationsByPage,
    metadata,
    includeUserAnnotations,
    detectTables,
    mergeWrappedLines,
    insertPageBreaks,
  ]);

  if (!isOpen) return null;

  const baseFileName = (metadata.title || 'document-kaona')
    .replace(/[<>:"/\\|?*]+/g, '-')
    .trim() || 'document-kaona';

  const handleExportFormat = async (fmt: OfficeExportFormat) => {
    if (!reconstructed) return;
    setIsExporting(true);
    try {
      if (fmt === 'docx') {
        const bytes = await exportToDocxBytes(reconstructed, insertPageBreaks);
        triggerBinaryDownload(
          bytes,
          `${baseFileName}.docx`,
          'application/vnd.openxmlformats-officedocument.wordprocessingml.document'
        );
        onNotify(`📄 Export Microsoft Word terminé : ${baseFileName}.docx`);
      } else if (fmt === 'odt') {
        const bytes = await exportToOdtBytes(reconstructed, insertPageBreaks);
        triggerBinaryDownload(
          bytes,
          `${baseFileName}.odt`,
          'application/vnd.oasis.opendocument.text'
        );
        onNotify(`📄 Export LibreOffice Writer terminé : ${baseFileName}.odt`);
      } else if (fmt === 'rtf') {
        const bytes = exportToRtfBytes(reconstructed, insertPageBreaks);
        triggerBinaryDownload(bytes, `${baseFileName}.rtf`, 'application/rtf');
        onNotify(`📄 Export Rich Text terminé : ${baseFileName}.rtf`);
      } else if (fmt === 'md') {
        const md = exportToMarkdownText(reconstructed, insertPageBreaks);
        triggerTextDownload(md, `${baseFileName}.md`, 'text/markdown;charset=utf-8');
        onNotify(`📝 Export Markdown terminé : ${baseFileName}.md`);
      } else if (fmt === 'html') {
        const html = exportToEditableHtmlText(reconstructed, insertPageBreaks);
        triggerTextDownload(html, `${baseFileName}.html`, 'text/html;charset=utf-8');
        onNotify(`🌐 Export HTML5 éditable terminé : ${baseFileName}.html`);
      } else {
        const txt = exportToPlainText(reconstructed, insertPageBreaks);
        triggerTextDownload(txt, `${baseFileName}.txt`, 'text/plain;charset=utf-8');
        onNotify(`📃 Export Texte Brut terminé : ${baseFileName}.txt`);
      }
    } catch (err) {
      onNotify(`Erreur lors de l’export : ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setIsExporting(false);
    }
  };

  const handleCopyPreview = () => {
    if (!reconstructed) return;
    const text =
      selectedFormat === 'md'
        ? exportToMarkdownText(reconstructed, insertPageBreaks)
        : exportToPlainText(reconstructed, insertPageBreaks);
    navigator.clipboard.writeText(text).catch(() => {});
    setCopied(true);
    setTimeout(() => setCopied(false), 1800);
    onNotify('📋 Contenu reconstruit copié dans le presse-papiers !');
  };

  const activeCard = FORMAT_CARDS.find((c) => c.id === selectedFormat) || FORMAT_CARDS[0];

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-md p-4">
      <div className="k-glass-modal relative w-full max-w-5xl max-h-[90vh] flex flex-col rounded-2xl border border-white/15 shadow-2xl overflow-hidden text-white">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-white/10 bg-white/[0.02]">
          <div className="flex items-center gap-3">
            <div className="h-10 w-10 rounded-xl bg-blue-500/20 border border-blue-400/40 flex items-center justify-center">
              <FileText className="h-5 w-5 text-blue-300" />
            </div>
            <div>
              <h2 className="text-base font-bold tracking-tight flex items-center gap-2">
                Reconstruction & Export Bureautique
                <span className="rounded-full bg-[var(--k-accent)]/20 border border-[var(--k-accent)]/40 px-2 py-0.5 text-[10px] font-semibold text-[var(--k-accent)]">
                  Word • LibreOffice • RTF • MD • HTML • TXT
                </span>
              </h2>
              <p className="text-xs text-white/60">
                Reconstitue les vrais paragraphes fluides, titres hiérarchiques, listes et tableaux multi-colonnes sans boîtes figées.
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-xl p-2 text-white/60 hover:text-white hover:bg-white/10 transition"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto grid grid-cols-1 lg:grid-cols-12 gap-5 p-6">
          {/* Left column: Format chooser + Reconstruction options */}
          <div className="lg:col-span-6 flex flex-col gap-4">
            <div className="text-xs font-semibold uppercase tracking-wider text-white/55">
              1. Choisir le format cible
            </div>

            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {FORMAT_CARDS.map((fmt) => {
                const active = fmt.id === selectedFormat;
                return (
                  <button
                    key={fmt.id}
                    type="button"
                    onClick={() => setSelectedFormat(fmt.id)}
                    className={`text-left rounded-xl p-3 border transition-all ${
                      active
                        ? `${fmt.accent} ring-1 ring-white/30 shadow-lg`
                        : 'border-white/10 bg-white/[0.03] hover:bg-white/[0.06] text-white/80'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-1 mb-1">
                      <span className="font-bold text-xs text-white">
                        {fmt.title}{' '}
                        <span className="font-mono text-[11px] opacity-80">{fmt.ext}</span>
                      </span>
                      <span className="rounded-full bg-black/30 border border-white/15 px-1.5 py-0.5 text-[9.5px] font-medium">
                        {fmt.badge}
                      </span>
                    </div>
                    <p className="text-[11px] text-white/65 leading-snug">{fmt.desc}</p>
                  </button>
                );
              })}
            </div>

            {/* Reconstruction intelligence toggles */}
            <div className="rounded-xl border border-white/10 bg-white/[0.03] p-3.5 space-y-2.5">
              <div className="text-[11px] font-semibold uppercase tracking-wider text-white/55 flex items-center gap-1.5">
                <Sparkles className="h-3.5 w-3.5 text-[var(--k-accent)]" />
                2. Intelligence de reconstruction géométrique
              </div>

              <label className="flex items-center justify-between gap-2 text-xs cursor-pointer">
                <span className="text-white/85">Fusionner les lignes coupées en vrais paragraphes fluides</span>
                <input
                  type="checkbox"
                  checked={mergeWrappedLines}
                  onChange={(e) => setMergeWrappedLines(e.target.checked)}
                  className="accent-[var(--k-accent)] h-4 w-4"
                />
              </label>

              <label className="flex items-center justify-between gap-2 text-xs cursor-pointer">
                <span className="text-white/85">Détecter et reconstruire les tableaux multi-colonnes</span>
                <input
                  type="checkbox"
                  checked={detectTables}
                  onChange={(e) => setDetectTables(e.target.checked)}
                  className="accent-[var(--k-accent)] h-4 w-4"
                />
              </label>

              <label className="flex items-center justify-between gap-2 text-xs cursor-pointer">
                <span className="text-white/85">Inclure vos modifications & textes ajoutés sur le PDF</span>
                <input
                  type="checkbox"
                  checked={includeUserAnnotations}
                  onChange={(e) => setIncludeUserAnnotations(e.target.checked)}
                  className="accent-[var(--k-accent)] h-4 w-4"
                />
              </label>

              <label className="flex items-center justify-between gap-2 text-xs cursor-pointer">
                <span className="text-white/85">Insérer des sauts de page entre les pages du PDF</span>
                <input
                  type="checkbox"
                  checked={insertPageBreaks}
                  onChange={(e) => setInsertPageBreaks(e.target.checked)}
                  className="accent-[var(--k-accent)] h-4 w-4"
                />
              </label>
            </div>
          </div>

          {/* Right column: Structural stats & live reconstructed preview */}
          <div className="lg:col-span-6 flex flex-col gap-3 min-h-[340px]">
            <div className="flex items-center justify-between">
              <span className="text-xs font-semibold uppercase tracking-wider text-white/55">
                Aperçu de la structure reconstruite
              </span>
              <button
                type="button"
                onClick={handleCopyPreview}
                disabled={!reconstructed}
                className="flex items-center gap-1.5 rounded-lg bg-white/8 hover:bg-white/15 border border-white/12 px-2.5 py-1 text-[11px] font-medium transition"
              >
                {copied ? (
                  <>
                    <Check className="h-3.5 w-3.5 text-emerald-400" />
                    Copié !
                  </>
                ) : (
                  <>
                    <Copy className="h-3.5 w-3.5 text-[var(--k-accent)]" />
                    Copier le texte
                  </>
                )}
              </button>
            </div>

            {/* Stats badges */}
            {reconstructed && (
              <div className="grid grid-cols-4 gap-2">
                <div className="rounded-lg bg-white/[0.04] border border-white/10 px-2.5 py-2">
                  <div className="flex items-center gap-1 text-[10px] text-white/55">
                    <Heading1 className="h-3 w-3 text-blue-300" />
                    Titres
                  </div>
                  <div className="text-sm font-bold">{reconstructed.stats.headingCount}</div>
                </div>
                <div className="rounded-lg bg-white/[0.04] border border-white/10 px-2.5 py-2">
                  <div className="flex items-center gap-1 text-[10px] text-white/55">
                    <AlignLeft className="h-3 w-3 text-emerald-300" />
                    Paragraphes
                  </div>
                  <div className="text-sm font-bold">{reconstructed.stats.paragraphCount}</div>
                </div>
                <div className="rounded-lg bg-white/[0.04] border border-white/10 px-2.5 py-2">
                  <div className="flex items-center gap-1 text-[10px] text-white/55">
                    <List className="h-3 w-3 text-amber-300" />
                    Listes
                  </div>
                  <div className="text-sm font-bold">{reconstructed.stats.listCount}</div>
                </div>
                <div className="rounded-lg bg-white/[0.04] border border-white/10 px-2.5 py-2">
                  <div className="flex items-center gap-1 text-[10px] text-white/55">
                    <Table2 className="h-3 w-3 text-violet-300" />
                    Tableaux
                  </div>
                  <div className="text-sm font-bold">{reconstructed.stats.tableCount}</div>
                </div>
              </div>
            )}

            {/* Document preview pane */}
            <div className="flex-1 rounded-xl border border-white/12 bg-[#0c0e14] p-4 overflow-y-auto max-h-[340px] space-y-3 text-xs">
              {isAnalyzing ? (
                <div className="h-44 flex flex-col items-center justify-center gap-2 text-white/60">
                  <RefreshCw className="h-5 w-5 animate-spin text-[var(--k-accent)]" />
                  <span>Analyse géométrique des paragraphes et tableaux…</span>
                </div>
              ) : !reconstructed ||
                reconstructed.pages.every((p) => p.blocks.length === 0) ? (
                <div className="h-44 flex flex-col items-center justify-center text-center px-4 text-white/55">
                  <p className="font-semibold text-white/80 mb-1">
                    Aucun texte vectoriel détecté sur ces pages
                  </p>
                  <p className="text-[11px]">
                    S’il s’agit d’un document scanné, lancez d’abord l’outil{' '}
                    <strong>OCR Multilingue Local</strong> pour extraire le texte avant l’export Word / LibreOffice.
                  </p>
                </div>
              ) : (
                reconstructed.pages.slice(0, 6).map((pg) => (
                  <div key={pg.pageNumber} className="space-y-2 pb-3 border-b border-white/10 last:border-b-0">
                    <div className="text-[10px] font-mono uppercase tracking-wider text-white/40">
                      Page {pg.pageNumber}
                    </div>
                    {pg.blocks.map((blk, idx) => {
                      if (blk.kind === 'heading') {
                        return (
                          <div
                            key={idx}
                            className={`font-bold text-white ${
                              blk.level === 1
                                ? 'text-sm'
                                : blk.level === 2
                                ? 'text-xs text-blue-200'
                                : 'text-xs text-white/90'
                            }`}
                          >
                            <span className="mr-1.5 rounded bg-blue-500/20 px-1 py-0.2 text-[9px] font-mono text-blue-300">
                              H{blk.level}
                            </span>
                            {blk.text}
                          </div>
                        );
                      }
                      if (blk.kind === 'paragraph') {
                        return (
                          <p key={idx} className="text-white/80 leading-relaxed">
                            {blk.text}
                          </p>
                        );
                      }
                      if (blk.kind === 'list') {
                        return (
                          <ul key={idx} className="pl-4 space-y-0.5 text-white/80">
                            {blk.items.map((it, k) => (
                              <li key={k}>
                                {blk.ordered ? `${k + 1}. ` : '• '}
                                {it}
                              </li>
                            ))}
                          </ul>
                        );
                      }
                      if (blk.kind === 'table') {
                        return (
                          <div key={idx} className="overflow-x-auto rounded border border-white/15">
                            <table className="w-full text-[11px] border-collapse">
                              <tbody>
                                {blk.rows.map((r, rIdx) => (
                                  <tr
                                    key={rIdx}
                                    className={rIdx === 0 ? 'bg-white/10 font-semibold' : 'border-t border-white/10'}
                                  >
                                    {r.map((c, cIdx) => (
                                      <td key={cIdx} className="px-2 py-1 border-r border-white/10 last:border-r-0">
                                        {c}
                                      </td>
                                    ))}
                                  </tr>
                                ))}
                              </tbody>
                            </table>
                          </div>
                        );
                      }
                      return null;
                    })}
                  </div>
                ))
              )}
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-3 px-6 py-4 border-t border-white/10 bg-white/[0.02]">
          <div className="text-xs text-white/60">
            {reconstructed ? (
              <>
                <strong>{reconstructed.stats.wordCount}</strong> mots sur{' '}
                <strong>{reconstructed.stats.pageCount}</strong> page(s) • Prêt pour{' '}
                <strong className="text-white">{activeCard.title}</strong> ({activeCard.ext})
              </>
            ) : (
              'Préparation du document…'
            )}
          </div>

          <div className="flex items-center gap-2">
            <button
              type="button"
              onClick={onClose}
              className="k-btn px-4 py-2 text-xs"
            >
              Fermer
            </button>
            <button
              type="button"
              disabled={isExporting || isAnalyzing || !reconstructed}
              onClick={() => handleExportFormat(selectedFormat)}
              className="k-btn k-btn--primary px-5 py-2 text-xs font-bold flex items-center gap-2"
            >
              <Download className="h-4 w-4" />
              {isExporting
                ? 'Génération…'
                : `Exporter en ${activeCard.title} (${activeCard.ext})`}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
