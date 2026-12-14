import React, { useState } from 'react';
import {
  X,
  Sparkles,
  Layers,
  Image as ImageIcon,
  Plus,
  ArrowUp,
  ArrowDown,
  Copy,
  Upload,
  Check,
  Sliders,
  Presentation,
  Film,
} from 'lucide-react';
import type {
  ActiveTool,
  PageAnnotation,
  PageBackdropStyle,
  PageDecorConfig,
  PageDescriptor,
  PageTextureOverlay,
  PresentationDeckState,
} from '../types/pdf';

interface PresentationDecorStudioModalProps {
  isOpen: boolean;
  onClose: () => void;
  pages: PageDescriptor[];
  activePageId: string | null;
  deckState: PresentationDeckState | null;
  onSelectPage: (pageId: string) => void;
  onApplyPageDecor: (decor: PageDecorConfig | undefined, applyToAll: boolean) => void;
  onAddAnnotationToActivePage: (ann: Omit<PageAnnotation, 'id' | 'pageId'>) => void;
  onActivateTool: (tool: ActiveTool) => void;
  onMovePage: (index: number, direction: -1 | 1) => void;
  onClonePage: (index: number) => void;
  onAddBlankSlide16x9: () => void;
  onOpenPresentationFilePicker: () => void;
  onOpenPresentationExport?: () => void;
  onNotify: (msg: string) => void;
}

const BACKDROP_PRESETS: Array<{
  id: PageBackdropStyle;
  label: string;
  previewCss: string;
}> = [
  { id: 'none', label: 'Plein bord (Aucun cadre)', previewCss: 'bg-white border-zinc-300' },
  {
    id: 'obsidian',
    label: 'Carbone Nuit',
    previewCss: 'bg-gradient-to-br from-[#0e1118] to-[#1b2234]',
  },
  {
    id: 'ivory-warm',
    label: 'Ivoire Galerie',
    previewCss: 'bg-gradient-to-br from-[#f6f1e7] to-[#e9dfd0]',
  },
  {
    id: 'violet-aura',
    label: 'Aura Violet',
    previewCss: 'bg-gradient-to-br from-[#19112e] via-[#2b1a54] to-[#12182b]',
  },
  {
    id: 'ocean-slate',
    label: 'Océan Ardoise',
    previewCss: 'bg-gradient-to-br from-[#0b192c] to-[#16324f]',
  },
  {
    id: 'sage-studio',
    label: 'Sauge Minérale',
    previewCss: 'bg-gradient-to-br from-[#e7efe9] to-[#cfe0d5]',
  },
];

const TEXTURE_PRESETS: Array<{
  id: PageTextureOverlay;
  label: string;
  desc: string;
}> = [
  { id: 'none', label: 'Aucune texture', desc: 'Rendu lisse original' },
  { id: 'film-grain', label: '🎞️ Grain Argentique', desc: 'Micro-grain éditorial subtil anti-banding' },
  { id: 'paper-linen', label: '🧶 Papier Lin', desc: 'Trame textile fine façon carnet d’art' },
  { id: 'dot-matrix', label: '⠿ Pointillés Studio', desc: 'Grille de points discrète' },
  { id: 'blueprint-grid', label: '📐 Grille Architecte', desc: 'Quadrillage technique fin' },
  { id: 'soft-vignette', label: '🌑 Vignette Douce', desc: 'Focus lumineux subtil au centre' },
];

export const PresentationDecorStudioModal: React.FC<PresentationDecorStudioModalProps> = ({
  isOpen,
  onClose,
  pages,
  activePageId,
  deckState,
  onSelectPage,
  onApplyPageDecor,
  onAddAnnotationToActivePage,
  onActivateTool,
  onMovePage,
  onClonePage,
  onAddBlankSlide16x9,
  onOpenPresentationFilePicker,
  onOpenPresentationExport,
  onNotify,
}) => {
  const activePage = pages.find((p) => p.id === activePageId) || pages[0];
  const currentDecor = activePage?.pageDecor;

  const [tab, setTab] = useState<'frame-textures' | 'blur-elements' | 'keynote-deck'>(
    deckState ? 'keynote-deck' : 'frame-textures'
  );

  const [backdropStyle, setBackdropStyle] = useState<PageBackdropStyle>(
    currentDecor?.backdropStyle || 'obsidian'
  );
  const [contentScale, setContentScale] = useState<number>(
    currentDecor?.contentScale ?? 0.9
  );
  const [cornerRadius, setCornerRadius] = useState<number>(
    currentDecor?.cornerRadius ?? 18
  );
  const [shadow, setShadow] = useState<boolean>(currentDecor?.shadow ?? true);
  const [textureOverlay, setTextureOverlay] = useState<PageTextureOverlay>(
    currentDecor?.textureOverlay || 'film-grain'
  );
  const [textureOpacity, setTextureOpacity] = useState<number>(
    currentDecor?.textureOpacity ?? 0.24
  );

  if (!isOpen) return null;

  const buildDecorPayload = (): PageDecorConfig => ({
    backdropStyle,
    contentScale: backdropStyle === 'none' ? 1 : contentScale,
    cornerRadius: backdropStyle === 'none' ? 0 : cornerRadius,
    shadow: backdropStyle === 'none' ? false : shadow,
    textureOverlay,
    textureOpacity,
  });

  const handleInsertBlurPreset = (preset: 'light' | 'dark' | 'violet' | 'callout') => {
    if (preset === 'light') {
      onAddAnnotationToActivePage({
        type: 'blur-card',
        x: 0.1,
        y: 0.14,
        width: 0.46,
        height: 0.22,
        text: 'Titre ou point clé\nAjoutez votre texte sur verre dépoli…',
        fontSize: 16,
        fontFamily: 'Inter',
        fontWeight: 'bold',
        color: '#0f172a',
        backgroundColor: 'rgba(255, 255, 255, 0.42)',
        borderColor: 'rgba(255, 255, 255, 0.72)',
        blurRadius: 16,
        borderRadius: 18,
        padding: 14,
        shadowIntensity: 0.35,
      });
    } else if (preset === 'dark') {
      onAddAnnotationToActivePage({
        type: 'blur-card',
        x: 0.08,
        y: 0.72,
        width: 0.84,
        height: 0.16,
        text: 'Bandeau Verre Fumé — Sous-titre ou synthèse exécutive',
        fontSize: 15,
        fontFamily: 'Inter',
        fontWeight: 'bold',
        color: '#f8fafc',
        backgroundColor: 'rgba(15, 23, 42, 0.62)',
        borderColor: 'rgba(255, 255, 255, 0.24)',
        blurRadius: 18,
        borderRadius: 16,
        padding: 14,
        shadowIntensity: 0.45,
        textureType: 'grain',
      });
    } else if (preset === 'violet') {
      onAddAnnotationToActivePage({
        type: 'blur-card',
        x: 0.54,
        y: 0.16,
        width: 0.38,
        height: 0.34,
        text: '✨ Encart Focus\n• Espacement aéré\n• Flou dynamique intégré au PDF',
        fontSize: 14,
        fontFamily: 'Inter',
        color: '#f8fafc',
        backgroundColor: 'rgba(30, 18, 60, 0.56)',
        borderColor: 'rgba(196, 181, 253, 0.45)',
        blurRadius: 16,
        borderRadius: 20,
        padding: 16,
        lineHeight: 1.4,
        shadowIntensity: 0.42,
      });
    } else {
      onAddAnnotationToActivePage({
        type: 'blur-card',
        x: 0.62,
        y: 0.08,
        width: 0.3,
        height: 0.12,
        text: '📌 À retenir • +42 %',
        fontSize: 15,
        fontFamily: 'Inter',
        fontWeight: 'bold',
        textAlign: 'center',
        color: '#78350f',
        backgroundColor: 'rgba(254, 243, 199, 0.58)',
        borderColor: 'rgba(251, 191, 36, 0.65)',
        blurRadius: 14,
        borderRadius: 24,
        padding: 12,
        shadowIntensity: 0.28,
      });
    }
    onNotify('✨ Carte Verre Dépoli ajoutée sur la page — déplacez ou redimensionnez-la librement !');
    onClose();
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-md p-4">
      <div className="k-glass-modal relative w-full max-w-4xl max-h-[90vh] flex flex-col rounded-2xl border border-white/15 shadow-2xl overflow-hidden text-white">
        {/* Header */}
        <div className="flex items-start justify-between gap-3 px-4 sm:px-6 py-3.5 sm:py-4 border-b border-white/10 bg-white/[0.02] shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="h-10 w-10 shrink-0 rounded-xl bg-violet-500/20 border border-violet-400/40 flex items-center justify-center">
              <Presentation className="h-5 w-5 text-violet-300" />
            </div>
            <div className="min-w-0">
              <h2 className="text-base font-bold tracking-tight flex flex-wrap items-center gap-2">
                <span>Présentations &amp; Studio Décoratif PDF</span>
                <span className="rounded-full bg-violet-500/20 border border-violet-400/40 px-2 py-0.5 text-[10px] font-semibold text-violet-200">
                  macOS .key • .pptx • Effets PDF
                </span>
              </h2>
              <p className="text-xs text-white/60">
                Gérez vos présentations Apple Keynote / PowerPoint et ajoutez marges, textures, arrondis et flou verre dépoli sur n’importe quel PDF.
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="rounded-xl p-2 text-white/60 hover:text-white hover:bg-white/10 transition shrink-0"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Navigation Tabs */}
        <div className="flex items-center gap-2 px-4 sm:px-6 pt-3 pb-2 border-b border-white/10 bg-black/20 overflow-x-auto no-scrollbar shrink-0">
          <button
            type="button"
            onClick={() => setTab('frame-textures')}
            className={`flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold transition ${
              tab === 'frame-textures'
                ? 'bg-[var(--k-accent)] text-black shadow'
                : 'text-white/75 hover:bg-white/10'
            }`}
          >
            <Sliders className="h-3.5 w-3.5" />
            Cadre, Espacements & Textures
          </button>
          <button
            type="button"
            onClick={() => setTab('blur-elements')}
            className={`flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold transition ${
              tab === 'blur-elements'
                ? 'bg-[var(--k-accent)] text-black shadow'
                : 'text-white/75 hover:bg-white/10'
            }`}
          >
            <Sparkles className="h-3.5 w-3.5" />
            Flou Verre Dépoli & Styles
          </button>
          <button
            type="button"
            onClick={() => setTab('keynote-deck')}
            className={`flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold transition ${
              tab === 'keynote-deck'
                ? 'bg-[var(--k-accent)] text-black shadow'
                : 'text-white/75 hover:bg-white/10'
            }`}
          >
            <Layers className="h-3.5 w-3.5" />
            Slides (.key / .pptx)
            {deckState && (
              <span className="rounded-full bg-black/25 px-1.5 py-0.2 text-[10px]">
                {deckState.extractedAssets.length} médias
              </span>
            )}
          </button>
        </div>

        {/* Content */}
        <div className="flex-1 overflow-y-auto p-6">
          {tab === 'frame-textures' && (
            <div className="grid grid-cols-1 md:grid-cols-2 gap-6">
              {/* Backdrop & Spacing */}
              <div className="space-y-4">
                <div className="text-xs font-semibold uppercase tracking-wider text-white/60">
                  1. Fond de scène & Espacement autour de la page
                </div>

                <div className="grid grid-cols-2 gap-2.5">
                  {BACKDROP_PRESETS.map((bp) => (
                    <button
                      key={bp.id}
                      type="button"
                      onClick={() => setBackdropStyle(bp.id)}
                      className={`flex items-center gap-2.5 rounded-xl p-2.5 border text-left transition ${
                        backdropStyle === bp.id
                          ? 'border-[var(--k-accent)] bg-[var(--k-accent)]/12 ring-1 ring-[var(--k-accent)]/40'
                          : 'border-white/10 bg-white/[0.03] hover:bg-white/[0.06]'
                      }`}
                    >
                      <span
                        className={`h-7 w-9 rounded-md border border-white/20 shrink-0 ${bp.previewCss}`}
                      />
                      <span className="text-xs font-medium leading-tight">{bp.label}</span>
                    </button>
                  ))}
                </div>

                {backdropStyle !== 'none' && (
                  <div className="rounded-xl border border-white/10 bg-white/[0.03] p-4 space-y-3">
                    <div>
                      <div className="flex justify-between text-xs mb-1">
                        <span className="text-white/80">Respiration / Marge extérieure</span>
                        <span className="font-mono text-[var(--k-accent)]">
                          {Math.round((1 - contentScale) * 100)}% marge
                        </span>
                      </div>
                      <input
                        type="range"
                        min={0.74}
                        max={0.98}
                        step={0.02}
                        value={contentScale}
                        onChange={(e) => setContentScale(Number(e.target.value))}
                        className="w-full accent-[var(--k-accent)]"
                      />
                    </div>

                    <div>
                      <div className="flex justify-between text-xs mb-1">
                        <span className="text-white/80">Arrondi de la carte / slide</span>
                        <span className="font-mono text-[var(--k-accent)]">{cornerRadius} pt</span>
                      </div>
                      <input
                        type="range"
                        min={0}
                        max={36}
                        step={2}
                        value={cornerRadius}
                        onChange={(e) => setCornerRadius(Number(e.target.value))}
                        className="w-full accent-[var(--k-accent)]"
                      />
                    </div>

                    <label className="flex items-center justify-between text-xs cursor-pointer pt-1">
                      <span className="text-white/85">Ombre portée profonde</span>
                      <input
                        type="checkbox"
                        checked={shadow}
                        onChange={(e) => setShadow(e.target.checked)}
                        className="accent-[var(--k-accent)] h-4 w-4"
                      />
                    </label>
                  </div>
                )}
              </div>

              {/* Surface Texture */}
              <div className="space-y-4">
                <div className="text-xs font-semibold uppercase tracking-wider text-white/60">
                  2. Texture de surface (anti-banding & cachet visuel)
                </div>

                <div className="space-y-2">
                  {TEXTURE_PRESETS.map((tx) => (
                    <button
                      key={tx.id}
                      type="button"
                      onClick={() => setTextureOverlay(tx.id)}
                      className={`w-full flex items-center justify-between rounded-xl px-3.5 py-2.5 border text-left transition ${
                        textureOverlay === tx.id
                          ? 'border-violet-400 bg-violet-500/15'
                          : 'border-white/10 bg-white/[0.03] hover:bg-white/[0.06]'
                      }`}
                    >
                      <div>
                        <div className="text-xs font-semibold text-white">{tx.label}</div>
                        <div className="text-[11px] text-white/55">{tx.desc}</div>
                      </div>
                      {textureOverlay === tx.id && (
                        <Check className="h-4 w-4 text-violet-300 shrink-0" />
                      )}
                    </button>
                  ))}
                </div>

                {textureOverlay !== 'none' && (
                  <div className="rounded-xl border border-white/10 bg-white/[0.03] p-3.5">
                    <div className="flex justify-between text-xs mb-1">
                      <span className="text-white/80">Intensité de la texture</span>
                      <span className="font-mono text-violet-300">
                        {Math.round(textureOpacity * 100)}%
                      </span>
                    </div>
                    <input
                      type="range"
                      min={0.08}
                      max={0.75}
                      step={0.04}
                      value={textureOpacity}
                      onChange={(e) => setTextureOpacity(Number(e.target.value))}
                      className="w-full accent-violet-400"
                    />
                  </div>
                )}

                <div className="flex flex-wrap items-center gap-2 pt-2">
                  <button
                    type="button"
                    onClick={() => {
                      onApplyPageDecor(buildDecorPayload(), false);
                      onNotify('🎨 Décor appliqué à la page / slide active !');
                      onClose();
                    }}
                    className="k-btn k-btn--primary flex-1 py-2.5 text-xs font-bold justify-center"
                  >
                    Appliquer à cette page
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onApplyPageDecor(buildDecorPayload(), true);
                      onNotify('🎨 Décor appliqué à toutes les pages / slides !');
                      onClose();
                    }}
                    className="k-btn k-btn--soft flex-1 py-2.5 text-xs font-semibold justify-center"
                  >
                    Toutes les pages ({pages.length})
                  </button>
                  {currentDecor && (
                    <button
                      type="button"
                      onClick={() => {
                        onApplyPageDecor(undefined, true);
                        onNotify('Décor de page réinitialisé.');
                        onClose();
                      }}
                      className="k-btn py-2 px-3 text-xs text-rose-300"
                    >
                      Réinitialiser
                    </button>
                  )}
                </div>
              </div>
            </div>
          )}

          {tab === 'blur-elements' && (
            <div className="space-y-5">
              <div className="rounded-xl border border-violet-400/30 bg-violet-500/10 p-4 flex flex-wrap items-center justify-between gap-4">
                <div>
                  <h3 className="text-sm font-bold text-white">
                    Outil Zone de Flou / Verre Dépoli sur mesure
                  </h3>
                  <p className="text-xs text-white/70 mt-0.5">
                    Tracez un rectangle n’importe où sur une page ou slide pour flouter l’arrière-plan avec arrondis, ombre, grain et texte intégré (gravé proprement à l’export PDF).
                  </p>
                </div>
                <button
                  type="button"
                  onClick={() => {
                    onActivateTool('blur-card');
                    onNotify('🔮 Outil Verre Dépoli activé : glissez sur la page pour tracer une carte floutée !');
                    onClose();
                  }}
                  className="k-btn k-btn--primary px-4 py-2.5 text-xs font-bold"
                >
                  <Sparkles className="h-4 w-4" />
                  Tracer à la souris (Raccourci B)
                </button>
              </div>

              <div>
                <div className="text-xs font-semibold uppercase tracking-wider text-white/60 mb-3">
                  Ou insérer un bloc décoratif prêt à l’emploi en 1 clic
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <button
                    type="button"
                    onClick={() => handleInsertBlurPreset('light')}
                    className="rounded-xl p-4 border border-white/15 bg-white/10 hover:bg-white/15 text-left transition"
                  >
                    <div className="text-xs font-bold text-white mb-1">
                      ❄️ Carte Verre Dépoli Clair
                    </div>
                    <p className="text-[11px] text-white/65">
                      Flou lumineux avec bordure cristalline, arrondi 18pt et ombre douce.
                    </p>
                  </button>

                  <button
                    type="button"
                    onClick={() => handleInsertBlurPreset('dark')}
                    className="rounded-xl p-4 border border-slate-500/40 bg-slate-900/75 hover:bg-slate-900 text-left transition"
                  >
                    <div className="text-xs font-bold text-white mb-1">
                      🌑 Bandeau Verre Fumé + Grain
                    </div>
                    <p className="text-[11px] text-white/65">
                      Idéal par-dessus une photo ou couverture PDF pour faire ressortir un titre blanc.
                    </p>
                  </button>

                  <button
                    type="button"
                    onClick={() => handleInsertBlurPreset('violet')}
                    className="rounded-xl p-4 border border-violet-400/40 bg-violet-950/60 hover:bg-violet-950/80 text-left transition"
                  >
                    <div className="text-xs font-bold text-violet-200 mb-1">
                      🔮 Encart Focus Aura Violette
                    </div>
                    <p className="text-[11px] text-white/65">
                      Carte d’arguments à interligne aéré et teinte améthyste translucide.
                    </p>
                  </button>

                  <button
                    type="button"
                    onClick={() => handleInsertBlurPreset('callout')}
                    className="rounded-xl p-4 border border-amber-400/40 bg-amber-950/40 hover:bg-amber-950/60 text-left transition"
                  >
                    <div className="text-xs font-bold text-amber-200 mb-1">
                      ✨ Pastille Chiffre-Clé / Callout
                    </div>
                    <p className="text-[11px] text-white/65">
                      Badge pilule arrondi pour mettre en valeur un KPI ou une note importante.
                    </p>
                  </button>
                </div>
              </div>
            </div>
          )}

          {tab === 'keynote-deck' && (
            <div className="space-y-5">
              {/* Top deck bar */}
              <div className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-white/10 bg-white/[0.03] p-4">
                <div>
                  <div className="text-sm font-bold">
                    {deckState
                      ? `Présentation ouverte : ${deckState.originalFileName}`
                      : 'Ouvrir un fichier Apple Keynote (.key) ou PowerPoint (.pptx)'}
                  </div>
                  <div className="text-xs text-white/60 mt-0.5">
                    {deckState
                      ? deckState.hasEmbeddedPreviewPdf
                        ? `Rendu vectoriel Apple haute fidélité + ${deckState.extractedAssets.length} image(s) haute résolution extraites.`
                        : `Slides 16:9 reconstruites avec calques texte & images éditables (${deckState.extractedAssets.length} média(s)).`
                      : 'Importez directement vos fichiers .key générés sur MacBook pour réorganiser les slides, éditer le texte et récupérer les images.'}
                  </div>
                </div>
                <div className="flex flex-wrap items-center gap-2">
                  {onOpenPresentationExport && pages.length > 0 && (
                    <button
                      type="button"
                      onClick={onOpenPresentationExport}
                      className="k-btn py-2 px-3 text-xs flex items-center gap-1.5 border-[var(--k-accent)]/40 bg-[var(--k-accent)]/12 text-white"
                      title="Exporter vers PowerPoint (.pptx) éditable ou capsule vidéo animée (.webm)"
                    >
                      <Film className="h-3.5 w-3.5 text-[var(--k-accent)]" />
                      Export .pptx / Vidéo .webm
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={onAddBlankSlide16x9}
                    className="k-btn py-2 px-3 text-xs flex items-center gap-1.5"
                  >
                    <Plus className="h-3.5 w-3.5 text-[var(--k-accent)]" />
                    Nouvelle Slide 16:9
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onOpenPresentationFilePicker();
                    }}
                    className="k-btn k-btn--primary py-2 px-3.5 text-xs font-bold flex items-center gap-1.5"
                  >
                    <Upload className="h-3.5 w-3.5" />
                    Importer .key / .pptx
                  </button>
                </div>
              </div>

              {/* Slide organizer list */}
              <div>
                <div className="text-xs font-semibold uppercase tracking-wider text-white/55 mb-2">
                  Réorganisation rapide des slides / pages ({pages.length})
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 max-h-52 overflow-y-auto pr-1">
                  {pages.map((pg, idx) => {
                    const note = deckState?.slideNotes?.[pg.id];
                    const isCur = pg.id === activePage?.id;
                    return (
                      <div
                        key={pg.id}
                        onClick={() => onSelectPage(pg.id)}
                        className={`flex items-center justify-between gap-2 rounded-xl px-3 py-2 border cursor-pointer transition ${
                          isCur
                            ? 'border-[var(--k-accent)] bg-[var(--k-accent)]/12'
                            : 'border-white/10 bg-white/[0.03] hover:bg-white/[0.06]'
                        }`}
                      >
                        <div className="min-w-0">
                          <div className="text-xs font-bold text-white">
                            Slide / Page {idx + 1}
                          </div>
                          <div className="text-[10.5px] text-white/55 truncate">
                            {note ? note.split('\n')[0] : `${Math.round(pg.width)} × ${Math.round(pg.height)} pt`}
                          </div>
                        </div>
                        <div
                          className="flex items-center gap-1 shrink-0"
                          onClick={(e) => e.stopPropagation()}
                        >
                          <button
                            type="button"
                            disabled={idx === 0}
                            onClick={() => onMovePage(idx, -1)}
                            title="Monter la slide"
                            className="rounded p-1 hover:bg-white/10 disabled:opacity-30"
                          >
                            <ArrowUp className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            disabled={idx === pages.length - 1}
                            onClick={() => onMovePage(idx, 1)}
                            title="Descendre la slide"
                            className="rounded p-1 hover:bg-white/10 disabled:opacity-30"
                          >
                            <ArrowDown className="h-3.5 w-3.5" />
                          </button>
                          <button
                            type="button"
                            onClick={() => onClonePage(idx)}
                            title="Dupliquer la slide"
                            className="rounded p-1 hover:bg-white/10 text-[var(--k-accent)]"
                          >
                            <Copy className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Extracted Keynote/PPTX Media Assets */}
              {deckState && deckState.extractedAssets.length > 0 && (
                <div>
                  <div className="text-xs font-semibold uppercase tracking-wider text-white/55 mb-2 flex items-center gap-1.5">
                    <ImageIcon className="h-3.5 w-3.5 text-violet-300" />
                    Médias haute résolution extraits du paquet ({deckState.extractedAssets.length}) — cliquer pour placer sur la slide active
                  </div>
                  <div className="grid grid-cols-3 sm:grid-cols-4 gap-2.5 max-h-56 overflow-y-auto pr-1">
                    {deckState.extractedAssets.map((asset) => (
                      <button
                        key={asset.id}
                        type="button"
                        onClick={() => {
                          onAddAnnotationToActivePage({
                            type: 'image',
                            x: 0.28,
                            y: 0.2,
                            width: 0.42,
                            height: 0.46,
                            imageDataUrl: asset.dataUrl,
                            borderRadius: 12,
                            shadowIntensity: 0.35,
                          });
                          onNotify(`🖼️ Image « ${asset.name} » placée sur la slide active !`);
                          onClose();
                        }}
                        className="group rounded-xl border border-white/12 bg-black/40 p-1.5 hover:border-[var(--k-accent)] transition text-left"
                      >
                        <div className="aspect-video rounded-lg overflow-hidden bg-zinc-900 flex items-center justify-center mb-1">
                          <img
                            src={asset.dataUrl}
                            alt={asset.name}
                            className="max-w-full max-h-full object-contain group-hover:scale-105 transition"
                          />
                        </div>
                        <div className="text-[10px] text-white/75 truncate">{asset.name}</div>
                        <div className="text-[9px] text-white/45">
                          {asset.width}×{asset.height}
                        </div>
                      </button>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
