import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  CheckCircle2,
  Download,
  FileCheck2,
  FolderPlus,
  Loader2,
  Plus,
  ShieldAlert,
  Sparkles,
  Trash2,
  X,
} from 'lucide-react';
import type { LoadedSourceDoc, PageAnnotation, PageDescriptor } from '../types/pdf';
import { redactionSafeWorkspace } from '../utils/redactionSafeWorkspace';
import { formatBytes } from '../utils/pdfEngine';
import {
  ANTI_USURPATION_COLORS,
  ANTI_USURPATION_PRESETS,
  buildAntiUsurpationDossierPdf,
  renderAntiUsurpationPreviewDataUrl,
  type AntiUsurpationConfig,
  type DossierInputPiece,
} from '../utils/antiUsurpationEngine';

interface AntiUsurpationModalProps {
  isOpen: boolean;
  onClose: () => void;
  sourceDocs: LoadedSourceDoc[];
  pages: PageDescriptor[];
  /** Workspace annotations: with a redaction, the dossier is built from the compiled PDF. */
  annotations: PageAnnotation[];
  docTitle: string;
  defaultApplicantName?: string;
  onOpenGeneratedPdfInWorkspace: (bytes: Uint8Array, title: string) => void;
  onSavePdfToDisk: (bytes: Uint8Array, fileName: string) => Promise<void>;
  onNotify: (msg: string) => void;
}

export const AntiUsurpationModal: React.FC<AntiUsurpationModalProps> = ({
  isOpen,
  onClose,
  sourceDocs,
  pages,
  annotations,
  docTitle,
  defaultApplicantName = '',
  onOpenGeneratedPdfInWorkspace,
  onSavePdfToDisk,
  onNotify,
}) => {
  const hasActiveDoc = pages.length > 0 && sourceDocs.length > 0;
  const [mode, setMode] = useState<'active-workspace' | 'multi-pieces'>(
    hasActiveDoc ? 'active-workspace' : 'multi-pieces'
  );

  const [config, setConfig] = useState<AntiUsurpationConfig>(() => ({
    presetId: 'rental',
    recipient: '',
    purpose: ANTI_USURPATION_PRESETS[0].defaultPurpose,
    dateStr: new Date().toLocaleDateString('fr-FR'),
    applicantName: defaultApplicantName,
    colorId: 'marianne-blue',
    density: 'dense',
    opacity: 0.22,
    angleDeg: -30,
    includeGuillocheWaves: true,
    includeBottomLegalBanner: true,
    generateCoverSummaryPage: false,
    dossierTitle: docTitle || 'Dossier Justificatif Protégé',
    targetMaxSizeMb: 2,
  }));

  const [pieces, setPieces] = useState<DossierInputPiece[]>([]);
  const [isProcessing, setIsProcessing] = useState<boolean>(false);
  const [progressMsg, setProgressMsg] = useState<string>('');
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    if (isOpen) {
      setMode(pages.length > 0 ? 'active-workspace' : 'multi-pieces');
      setConfig((prev) => ({
        ...prev,
        applicantName: prev.applicantName || defaultApplicantName,
        dossierTitle: docTitle || prev.dossierTitle,
      }));
    }
  }, [isOpen, pages.length, defaultApplicantName, docTitle]);

  const previewUrl = useMemo(() => {
    if (!isOpen) return '';
    return renderAntiUsurpationPreviewDataUrl(config, 520, 320);
  }, [isOpen, config]);

  if (!isOpen) return null;

  const activePreset =
    ANTI_USURPATION_PRESETS.find((p) => p.id === config.presetId) ||
    ANTI_USURPATION_PRESETS[0];

  const handleAddPieceFiles = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    const incoming: DossierInputPiece[] = [];
    for (let i = 0; i < fileList.length; i++) {
      const f = fileList[i];
      const buf = new Uint8Array(await f.arrayBuffer());
      const cleanLabel = f.name
        .replace(/\.[^.]+$/, '')
        .replace(/[_-]+/g, ' ')
        .trim();
      incoming.push({
        id: `piece_${Date.now()}_${i}_${Math.random().toString(36).slice(2, 6)}`,
        fileName: f.name,
        pieceLabel: cleanLabel || `Pièce justificative ${pieces.length + i + 1}`,
        bytes: buf,
        mimeOrExt: f.type || f.name.split('.').pop() || 'pdf',
      });
    }
    setPieces((prev) => [...prev, ...incoming]);
  };

  const handleGenerate = async (action: 'open-tab' | 'save-disk') => {
    if (mode === 'active-workspace' && !hasActiveDoc) {
      onNotify('Ouvrez d’abord un PDF ou passez en mode « Assembler plusieurs pièces ».');
      return;
    }
    if (mode === 'multi-pieces' && pieces.length === 0) {
      onNotify('Ajoutez au moins une pièce justificative (PDF, JPG ou PNG).');
      return;
    }

    setIsProcessing(true);
    setProgressMsg('Démarrage de la protection anti-usurpation…');
    try {
      const view = await redactionSafeWorkspace({ sourceDocs, pages, annotations });
      const res = await buildAntiUsurpationDossierPdf({
        config: {
          ...config,
          generateCoverSummaryPage:
            mode === 'multi-pieces' ? config.generateCoverSummaryPage : false,
        },
        mode,
        sourceDocs: view.sourceDocs,
        pages: view.pages,
        uploadedPieces: pieces,
        onProgress: setProgressMsg,
      });

      const safeTitle = (config.dossierTitle || 'Document-Protege')
        .replace(/[^a-zA-Z0-9À-ÿ_-]+/g, '-')
        .replace(/^-|-$/g, '');
      const outName = `${safeTitle}-AntiUsurpation.pdf`;

      if (action === 'open-tab') {
        onOpenGeneratedPdfInWorkspace(res.pdfBytes, `${config.dossierTitle || 'Document'} (Protégé)`);
        onNotify(
          `Filigrane anti-usurpation appliqué (${res.pageCount} p. • ${formatBytes(
            res.pdfBytes.byteLength
          )})`
        );
        onClose();
      } else {
        await onSavePdfToDisk(res.pdfBytes, outName);
        onNotify(
          `PDF protégé enregistré (${formatBytes(res.pdfBytes.byteLength)}${
            res.wasSizeCompressed ? ` • Garanti ≤ ${config.targetMaxSizeMb} Mo` : ''
          })`
        );
      }
    } catch (err) {
      console.error('Anti-usurpation error:', err);
      onNotify('Erreur lors de la génération du document protégé.');
    } finally {
      setIsProcessing(false);
      setProgressMsg('');
    }
  };

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-md p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="k-glass-modal w-full max-w-4xl max-h-[90vh] flex flex-col overflow-hidden rounded-2xl border border-white/15 shadow-2xl"
      >
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-white/10">
          <div className="flex items-center gap-3">
            <div className="h-9 w-9 rounded-xl bg-blue-500/15 border border-blue-400/35 flex items-center justify-center text-blue-300">
              <ShieldAlert className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-white">
                Filigrane Officiel Anti-Usurpation &amp; Dossier Justificatifs
              </h2>
              <p className="text-[11.5px] text-[var(--k-muted)]">
                100 % hors-ligne, sans cloud • Trame quinconce anti-rognage &amp; taille garantie ≤ 2 Mo / 5 Mo
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="k-btn k-btn--ghost p-1.5"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-6 grid grid-cols-1 lg:grid-cols-12 gap-6 text-xs">
          {/* Left Column: Settings & Pieces */}
          <div className="lg:col-span-7 space-y-4">
            {/* Mode Switcher */}
            <div className="grid grid-cols-2 gap-2 rounded-xl bg-black/35 p-1 border border-white/10">
              <button
                type="button"
                disabled={!hasActiveDoc}
                onClick={() => setMode('active-workspace')}
                className={`flex items-center justify-center gap-2 rounded-lg py-2 px-3 font-semibold transition ${
                  mode === 'active-workspace'
                    ? 'bg-[rgba(var(--k-accent-rgb),0.18)] text-[var(--k-accent)] border border-[var(--k-accent)]/40'
                    : 'text-[var(--k-muted)] hover:text-white disabled:opacity-35'
                }`}
              >
                <FileCheck2 className="h-3.5 w-3.5" />
                <span>PDF ouvert ({pages.length} p.)</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setMode('multi-pieces');
                  setConfig((prev) => ({ ...prev, generateCoverSummaryPage: true }));
                }}
                className={`flex items-center justify-center gap-2 rounded-lg py-2 px-3 font-semibold transition ${
                  mode === 'multi-pieces'
                    ? 'bg-[rgba(var(--k-accent-rgb),0.18)] text-[var(--k-accent)] border border-[var(--k-accent)]/40'
                    : 'text-[var(--k-muted)] hover:text-white'
                }`}
              >
                <FolderPlus className="h-3.5 w-3.5" />
                <span>Assembler un dossier (CNI, Paies…)</span>
              </button>
            </div>

            {/* Context Presets */}
            <div className="space-y-1.5">
              <label className="block text-[10.5px] font-semibold uppercase tracking-wider text-[var(--k-dim)]">
                Usage du justificatif
              </label>
              <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5">
                {ANTI_USURPATION_PRESETS.map((pr) => (
                  <button
                    key={pr.id}
                    type="button"
                    onClick={() =>
                      setConfig((prev) => ({
                        ...prev,
                        presetId: pr.id,
                        purpose: pr.defaultPurpose,
                      }))
                    }
                    className={`rounded-lg px-2.5 py-1.5 text-left text-[11px] font-medium border transition ${
                      config.presetId === pr.id
                        ? 'bg-white/12 border-[var(--k-accent)]/50 text-white'
                        : 'bg-black/25 border-white/8 text-[var(--k-muted)] hover:text-white'
                    }`}
                  >
                    {pr.label}
                  </button>
                ))}
              </div>
            </div>

            {/* Recipient & Date */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
              <div className="sm:col-span-2 space-y-1">
                <label className="block text-[10.5px] font-semibold uppercase tracking-wider text-[var(--k-dim)]">
                  Destinataire exclusif autorisé *
                </label>
                <input
                  type="text"
                  value={config.recipient}
                  onChange={(e) =>
                    setConfig((prev) => ({ ...prev, recipient: e.target.value }))
                  }
                  placeholder={activePreset.recipientPlaceholder}
                  className="k-input w-full py-1.5 px-3 text-xs"
                  autoFocus
                />
              </div>
              <div className="space-y-1">
                <label className="block text-[10.5px] font-semibold uppercase tracking-wider text-[var(--k-dim)]">
                  Date d’envoi
                </label>
                <input
                  type="text"
                  value={config.dateStr}
                  onChange={(e) =>
                    setConfig((prev) => ({ ...prev, dateStr: e.target.value }))
                  }
                  className="k-input w-full py-1.5 px-3 text-xs font-mono"
                />
              </div>
            </div>

            {/* Secondary legal purpose */}
            <div className="space-y-1">
              <label className="block text-[10.5px] font-semibold uppercase tracking-wider text-[var(--k-dim)]">
                Sous-mention légale répétée
              </label>
              <input
                type="text"
                value={config.purpose}
                onChange={(e) =>
                  setConfig((prev) => ({ ...prev, purpose: e.target.value }))
                }
                className="k-input w-full py-1.5 px-3 text-xs"
              />
            </div>

            {/* Multi-pieces uploader if mode === 'multi-pieces' */}
            {mode === 'multi-pieces' && (
              <div className="k-glass-card p-3.5 space-y-3 border border-white/10">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <div className="font-semibold text-white">
                      Pièces du dossier ({pieces.length})
                    </div>
                    <div className="text-[10.5px] text-[var(--k-dim)]">
                      Ajoutez CNI, passeport, avis d’impôt, 3 fiches de paie, RIB (PDF ou photos JPG/PNG)
                    </div>
                  </div>
                  <input
                    ref={fileInputRef}
                    type="file"
                    multiple
                    accept=".pdf,.png,.jpg,.jpeg,.webp"
                    onChange={(e) => {
                      handleAddPieceFiles(e.target.files);
                      e.currentTarget.value = '';
                    }}
                    className="hidden"
                  />
                  <button
                    type="button"
                    onClick={() => fileInputRef.current?.click()}
                    className="k-btn k-btn--soft py-1.5 px-3 text-xs shrink-0"
                  >
                    <Plus className="h-3.5 w-3.5" />
                    <span>Ajouter des pièces</span>
                  </button>
                </div>

                {pieces.length > 0 && (
                  <div className="space-y-1.5 max-h-40 overflow-y-auto pr-1">
                    {pieces.map((p, idx) => (
                      <div
                        key={p.id}
                        className="flex items-center gap-2 rounded-lg bg-black/30 px-2.5 py-1.5 border border-white/8"
                      >
                        <span className="font-mono text-[10.5px] text-[var(--k-accent)] w-5">
                          {idx + 1}.
                        </span>
                        <input
                          type="text"
                          value={p.pieceLabel}
                          onChange={(e) => {
                            const val = e.target.value;
                            setPieces((prev) =>
                              prev.map((it) =>
                                it.id === p.id ? { ...it, pieceLabel: val } : it
                              )
                            );
                          }}
                          className="bg-transparent text-xs text-white flex-1 focus:outline-none border-b border-transparent focus:border-[var(--k-accent)]"
                        />
                        <span className="text-[10px] font-mono text-[var(--k-dim)]">
                          {formatBytes(p.bytes.byteLength)}
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            setPieces((prev) => prev.filter((it) => it.id !== p.id))
                          }
                          className="text-white/40 hover:text-rose-300 p-1"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1 border-t border-white/8">
                  <input
                    type="text"
                    value={config.dossierTitle}
                    onChange={(e) =>
                      setConfig((prev) => ({ ...prev, dossierTitle: e.target.value }))
                    }
                    placeholder="Titre de la page de garde (ex: Dossier Location)"
                    className="k-input py-1 px-2.5 text-xs"
                  />
                  <label className="flex items-center gap-2 cursor-pointer text-[11px] text-white/85">
                    <input
                      type="checkbox"
                      checked={config.generateCoverSummaryPage}
                      onChange={(e) =>
                        setConfig((prev) => ({
                          ...prev,
                          generateCoverSummaryPage: e.target.checked,
                        }))
                      }
                      className="h-3.5 w-3.5 accent-[var(--k-accent)]"
                    />
                    <span>Générer une page de garde avec sommaire</span>
                  </label>
                </div>
              </div>
            )}

            {/* Guaranteed Target Size (Portails Administratifs <= 2 Mo / 5 Mo) */}
            <div className="k-glass-card p-3 space-y-2 border border-white/10">
              <div className="flex items-center justify-between">
                <span className="font-semibold text-white">
                  Taille maximale garantie (Portails CAF / Impôts / Banques)
                </span>
                <span className="text-[10.5px] font-mono text-[var(--k-accent)]">
                  {config.targetMaxSizeMb ? `Garanti ≤ ${config.targetMaxSizeMb} Mo` : 'Sans limite'}
                </span>
              </div>
              <div className="flex flex-wrap gap-1.5">
                {[
                  { val: null, label: 'Aucune limite' },
                  { val: 1, label: '≤ 1 Mo (Strict)' },
                  { val: 2, label: '≤ 2 Mo (Standard Admin)' },
                  { val: 4, label: '≤ 4 Mo' },
                  { val: 5, label: '≤ 5 Mo (Dossier complet)' },
                  { val: 10, label: '≤ 10 Mo' },
                ].map((opt) => (
                  <button
                    key={String(opt.val)}
                    type="button"
                    onClick={() =>
                      setConfig((prev) => ({ ...prev, targetMaxSizeMb: opt.val }))
                    }
                    className={`rounded-lg px-2.5 py-1 text-[11px] font-medium border transition ${
                      config.targetMaxSizeMb === opt.val
                        ? 'bg-[rgba(var(--k-accent-rgb),0.18)] border-[var(--k-accent)]/50 text-[var(--k-accent)]'
                        : 'bg-black/30 border-white/8 text-[var(--k-muted)] hover:text-white'
                    }`}
                  >
                    {opt.label}
                  </button>
                ))}
              </div>
            </div>
          </div>

          {/* Right Column: Live Anti-Usurpation Visual Preview & Fine Controls */}
          <div className="lg:col-span-5 space-y-4">
            <div className="space-y-1.5">
              <span className="block text-[10.5px] font-semibold uppercase tracking-wider text-[var(--k-dim)]">
                Aperçu temps réel de la trame anti-rognage
              </span>
              <div className="rounded-xl overflow-hidden border border-white/15 bg-black/40 shadow-inner">
                {previewUrl && (
                  <img
                    src={previewUrl}
                    alt="Aperçu filigrane anti-usurpation"
                    className="w-full h-auto block"
                  />
                )}
              </div>
            </div>

            {/* Color, Density & Opacity */}
            <div className="k-glass-card p-3.5 space-y-3 border border-white/10">
              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] text-[var(--k-muted)]">Teinte d’encre :</span>
                <div className="flex items-center gap-1.5">
                  {ANTI_USURPATION_COLORS.map((c) => (
                    <button
                      key={c.id}
                      type="button"
                      onClick={() =>
                        setConfig((prev) => ({ ...prev, colorId: c.id }))
                      }
                      className={`flex items-center gap-1.5 rounded-lg px-2 py-1 text-[10.5px] border transition ${
                        config.colorId === c.id
                          ? 'bg-white/12 border-white/40 text-white'
                          : 'bg-black/25 border-white/8 text-[var(--k-dim)] hover:text-white'
                      }`}
                    >
                      <span
                        style={{ backgroundColor: c.hex }}
                        className="h-2.5 w-2.5 rounded-full"
                      />
                      <span>{c.label}</span>
                    </button>
                  ))}
                </div>
              </div>

              <div className="flex items-center justify-between gap-2">
                <span className="text-[11px] text-[var(--k-muted)]">Maillage :</span>
                <div className="flex rounded-lg bg-black/35 p-0.5 border border-white/8">
                  {(
                    [
                      { id: 'balanced', label: 'Aéré' },
                      { id: 'dense', label: 'Serré' },
                      { id: 'maximum', label: 'Haute Sécurité' },
                    ] as const
                  ).map((d) => (
                    <button
                      key={d.id}
                      type="button"
                      onClick={() =>
                        setConfig((prev) => ({ ...prev, density: d.id }))
                      }
                      className={`rounded-md px-2.5 py-0.5 text-[11px] font-medium transition ${
                        config.density === d.id
                          ? 'bg-white/15 text-white'
                          : 'text-[var(--k-dim)] hover:text-white'
                      }`}
                    >
                      {d.label}
                    </button>
                  ))}
                </div>
              </div>

              <div className="space-y-1">
                <div className="flex justify-between text-[11px]">
                  <span className="text-[var(--k-muted)]">Intensité (lisible mais indélébile)</span>
                  <span className="font-mono text-white">
                    {Math.round(config.opacity * 100)}%
                  </span>
                </div>
                <input
                  type="range"
                  min={12}
                  max={38}
                  value={Math.round(config.opacity * 100)}
                  onChange={(e) =>
                    setConfig((prev) => ({
                      ...prev,
                      opacity: Number(e.target.value) / 100,
                    }))
                  }
                  className="w-full accent-[var(--k-accent)]"
                />
              </div>

              <div className="space-y-1.5 pt-1 border-t border-white/8">
                <label className="flex items-center justify-between cursor-pointer">
                  <span className="text-[11px] text-white/85">
                    Micro-lignes guillochées anti-gommage IA
                  </span>
                  <input
                    type="checkbox"
                    checked={config.includeGuillocheWaves}
                    onChange={(e) =>
                      setConfig((prev) => ({
                        ...prev,
                        includeGuillocheWaves: e.target.checked,
                      }))
                    }
                    className="h-3.5 w-3.5 accent-[var(--k-accent)]"
                  />
                </label>
                <label className="flex items-center justify-between cursor-pointer">
                  <span className="text-[11px] text-white/85">
                    Bandeau juridique de pied de page
                  </span>
                  <input
                    type="checkbox"
                    checked={config.includeBottomLegalBanner}
                    onChange={(e) =>
                      setConfig((prev) => ({
                        ...prev,
                        includeBottomLegalBanner: e.target.checked,
                      }))
                    }
                    className="h-3.5 w-3.5 accent-[var(--k-accent)]"
                  />
                </label>
              </div>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="flex flex-wrap items-center justify-between gap-3 px-6 py-3.5 border-t border-white/10 bg-black/30">
          <div className="flex items-center gap-2 text-xs text-emerald-300/90">
            {isProcessing ? (
              <>
                <Loader2 className="h-4 w-4 animate-spin" />
                <span>{progressMsg}</span>
              </>
            ) : (
              <>
                <CheckCircle2 className="h-4 w-4 shrink-0" />
                <span>Traitement 100 % local sur votre appareil — Zéro transfert réseau</span>
              </>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={isProcessing}
              onClick={() => handleGenerate('open-tab')}
              className="k-btn k-btn--soft py-2 px-3.5 text-xs font-medium"
            >
              <Sparkles className="h-3.5 w-3.5" />
              <span>Ouvrir dans un nouvel onglet</span>
            </button>

            <button
              type="button"
              disabled={isProcessing}
              onClick={() => handleGenerate('save-disk')}
              className="k-btn k-btn--primary py-2 px-4 text-xs font-semibold"
            >
              <Download className="h-3.5 w-3.5" />
              <span>Exporter le PDF protégé</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
