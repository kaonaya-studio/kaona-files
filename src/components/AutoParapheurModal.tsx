import React, { useState } from 'react';
import {
  X,
  Stamp,
  PenTool,
  ShieldCheck,
  Sparkles,
  Calendar,
  MapPin,
  Check,
} from 'lucide-react';
import type {
  LoadedSourceDoc,
  PageAnnotation,
  PageDescriptor,
  SignatureItem,
} from '../types/pdf';
import { renderLetteredSignature, renderStampBadge } from '../utils/signatureRenderer';
import { extractNormalizedTextSpansForPage } from '../utils/pdfPrecisionTools';
import { KaonaSelect } from './KaonaSelect';

interface AutoParapheurModalProps {
  isOpen: boolean;
  onClose: () => void;
  pages: PageDescriptor[];
  sourceDocsMap: Map<string, LoadedSourceDoc>;
  signatures: SignatureItem[];
  onApplyBatchAnnotations: (byPage: Record<string, PageAnnotation[]>) => void;
  onOpenSignatureVault: () => void;
  onNotify: (msg: string) => void;
}

type ParaphePageScope = 'all-except-last' | 'all' | 'odd' | 'even';
type ParapheCorner = 'bottom-right' | 'bottom-left' | 'top-right';

export const AutoParapheurModal: React.FC<AutoParapheurModalProps> = ({
  isOpen,
  onClose,
  pages,
  sourceDocsMap,
  signatures,
  onApplyBatchAnnotations,
  onOpenSignatureVault,
  onNotify,
}) => {
  const initialsVault = signatures.filter((s) => s.category === 'initials');
  const fullSigsVault = signatures.filter((s) => s.category === 'signature');

  const [enableParaphe, setEnableParaphe] = useState(true);
  const [selectedInitialsId, setSelectedInitialsId] = useState<string>(
    initialsVault[0]?.id || 'auto-monogram'
  );
  const [customMonogram, setCustomMonogram] = useState('LM');
  const [inkColor, setInkColor] = useState('#1e3a8a');
  const [pageScope, setPageScope] = useState<ParaphePageScope>(
    pages.length > 1 ? 'all-except-last' : 'all'
  );
  const [corner, setCorner] = useState<ParapheCorner>('bottom-right');
  const [smartCollisionAvoidance, setSmartCollisionAvoidance] = useState(true);

  const [enableFinalSignature, setEnableFinalSignature] = useState(true);
  const [selectedFullSigId, setSelectedFullSigId] = useState<string>(
    fullSigsVault[0]?.id || signatures[0]?.id || 'auto-cursive'
  );
  const [customFullName, setCustomFullName] = useState('');
  const [includeLegalMention, setIncludeLegalMention] = useState(true);
  const [legalPrefix, setLegalPrefix] = useState('Lu et approuvé — Bon pour accord');
  const [city, setCity] = useState('Paris');
  const [dateStr, setDateStr] = useState(() =>
    new Date().toLocaleDateString('fr-FR', {
      day: '2-digit',
      month: '2-digit',
      year: 'numeric',
    })
  );

  const [enableDaterStamp, setEnableDaterStamp] = useState(false);
  const [stampLabel, setStampLabel] = useState('BON POUR ACCORD');
  const [stampColor, setStampColor] = useState('#1d4ed8');
  const [isApplying, setIsApplying] = useState(false);

  if (!isOpen) return null;

  const findCleanSlot = (
    spans: Array<{ x: number; y: number; width: number; height: number }>,
    baseX: number,
    baseY: number,
    w: number,
    h: number
  ): { x: number; y: number; shifted: boolean } => {
    const overlaps = (cx: number, cy: number) =>
      spans.some((sp) => {
        const ox = Math.min(cx + w, sp.x + sp.width) - Math.max(cx, sp.x);
        const oy = Math.min(cy + h, sp.y + sp.height) - Math.max(cy, sp.y);
        return ox > 0.004 && oy > 0.004;
      });

    if (!overlaps(baseX, baseY)) {
      return { x: baseX, y: baseY, shifted: false };
    }

    // Try progressive shifts into clean margin whitespace
    const candidates = [
      { x: baseX, y: Math.max(0.02, baseY - 0.045) },
      { x: Math.max(0.02, baseX - 0.09), y: baseY },
      { x: baseX, y: Math.max(0.02, baseY - 0.085) },
      { x: Math.min(0.95 - w, baseX + 0.04), y: Math.max(0.02, baseY - 0.04) },
    ];

    for (const c of candidates) {
      if (!overlaps(c.x, c.y)) {
        return { x: c.x, y: c.y, shifted: true };
      }
    }
    return { x: baseX, y: Math.max(0.02, baseY - 0.035), shifted: true };
  };

  const handleRunAutoParapheur = async () => {
    if (pages.length === 0) return;
    setIsApplying(true);

    try {
      const batchByPage: Record<string, PageAnnotation[]> = {};
      let parapheCount = 0;
      let avoidedCollisions = 0;

      // 1. Resolve Paraphe PNG DataURL
      let initialsDataUrl = '';
      if (enableParaphe) {
        const foundInit = signatures.find((s) => s.id === selectedInitialsId);
        if (foundInit) {
          initialsDataUrl = foundInit.dataUrl;
        } else {
          initialsDataUrl = await renderLetteredSignature({
            text: customMonogram.trim() || 'LM',
            fontCss: "'Great Vibes', 'Dancing Script', Georgia, cursive",
            color: inkColor,
            slantDeg: -6,
            withFlourish: false,
          });
        }
      }

      // 2. Place Paraphes across selected page range
      if (enableParaphe && initialsDataUrl) {
        for (let i = 0; i < pages.length; i++) {
          const pageNum = i + 1;
          const isLast = i === pages.length - 1;
          const matchScope =
            pageScope === 'all' ||
            (pageScope === 'all-except-last' && (!isLast || pages.length === 1)) ||
            (pageScope === 'odd' && pageNum % 2 === 1) ||
            (pageScope === 'even' && pageNum % 2 === 0);

          if (!matchScope) continue;

          const pg = pages[i];
          const w = 0.085;
          const h = 0.042;
          let baseX = corner === 'bottom-left' ? 0.055 : 0.865;
          let baseY = corner === 'top-right' ? 0.04 : 0.918;

          if (smartCollisionAvoidance) {
            const srcDoc = sourceDocsMap.get(pg.sourceDocId);
            const spans = await extractNormalizedTextSpansForPage(srcDoc, pg);
            const slot = findCleanSlot(spans, baseX, baseY, w, h);
            baseX = slot.x;
            baseY = slot.y;
            if (slot.shifted) avoidedCollisions++;
          }

          if (!batchByPage[pg.id]) batchByPage[pg.id] = [];
          batchByPage[pg.id].push({
            id: `ann_paraphe_${i}_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
            pageId: pg.id,
            type: 'initials',
            x: baseX,
            y: baseY,
            width: w,
            height: h,
            imageDataUrl: initialsDataUrl,
          });
          parapheCount++;
        }
      }

      // 3. Place Final Signature + Legal Dated Mention + Optional Dater Stamp on Last Page
      const lastPage = pages[pages.length - 1];
      if (lastPage && (enableFinalSignature || enableDaterStamp)) {
        if (!batchByPage[lastPage.id]) batchByPage[lastPage.id] = [];
        const srcDoc = sourceDocsMap.get(lastPage.sourceDocId);
        const lastSpans = smartCollisionAvoidance
          ? await extractNormalizedTextSpansForPage(srcDoc, lastPage)
          : [];

        if (enableFinalSignature) {
          const foundFull = signatures.find((s) => s.id === selectedFullSigId);
          const fullSigUrl = foundFull
            ? foundFull.dataUrl
            : await renderLetteredSignature({
                text: customFullName.trim() || 'Signature',
                fontCss: "'Great Vibes', 'Dancing Script', Georgia, cursive",
                color: inkColor,
                slantDeg: -5,
                withFlourish: true,
              });

          if (includeLegalMention) {
            const mentionLines = [
              legalPrefix.trim(),
              city.trim() ? `Fait à ${city.trim()}, le ${dateStr}` : `Le ${dateStr}`,
            ]
              .filter(Boolean)
              .join('\n');

            const mentionSlot = smartCollisionAvoidance
              ? findCleanSlot(lastSpans, 0.54, 0.755, 0.38, 0.052)
              : { x: 0.54, y: 0.755, shifted: false };

            batchByPage[lastPage.id].push({
              id: `ann_mention_${Date.now()}`,
              pageId: lastPage.id,
              type: 'text',
              x: mentionSlot.x,
              y: mentionSlot.y,
              width: 0.39,
              height: 0.055,
              text: mentionLines,
              fontSize: 10.5,
              fontFamily: 'Inter',
              color: inkColor,
              lineHeight: 1.28,
            });

            batchByPage[lastPage.id].push({
              id: `ann_finalsig_${Date.now()}`,
              pageId: lastPage.id,
              type: 'signature',
              x: mentionSlot.x + 0.02,
              y: Math.min(0.89, mentionSlot.y + 0.056),
              width: 0.25,
              height: 0.085,
              imageDataUrl: fullSigUrl,
            });
          } else {
            const sigSlot = smartCollisionAvoidance
              ? findCleanSlot(lastSpans, 0.62, 0.81, 0.25, 0.085)
              : { x: 0.62, y: 0.81, shifted: false };

            batchByPage[lastPage.id].push({
              id: `ann_finalsig_${Date.now()}`,
              pageId: lastPage.id,
              type: 'signature',
              x: sigSlot.x,
              y: sigSlot.y,
              width: 0.25,
              height: 0.085,
              imageDataUrl: fullSigUrl,
            });
          }
        }

        if (enableDaterStamp) {
          const stampPng = renderStampBadge({
            label: stampLabel.trim() || 'BON POUR ACCORD',
            subtext: city.trim() ? `${city.trim()} • ${dateStr}` : dateStr,
            color: stampColor,
            includeDate: false,
          });

          batchByPage[lastPage.id].push({
            id: `ann_dater_${Date.now()}`,
            pageId: lastPage.id,
            type: 'stamp',
            x: 0.08,
            y: 0.8,
            width: 0.26,
            height: 0.085,
            imageDataUrl: stampPng,
            stampText: stampLabel,
            color: stampColor,
          });
        }
      }

      onApplyBatchAnnotations(batchByPage);
      onNotify(
        `✍️ Parapheur appliqué (${parapheCount} paraphe(s)${
          avoidedCollisions > 0
            ? `, ${avoidedCollisions} pied(s) de page évité(s) automatiquement`
            : ''
        }${enableFinalSignature ? ' + signature finale' : ''}) — annulable en 1 seul Ctrl+Z !`
      );
      onClose();
    } finally {
      setIsApplying(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-md p-4">
      <div className="k-glass-modal relative w-full max-w-3xl max-h-[90vh] flex flex-col rounded-2xl border border-white/15 shadow-2xl overflow-hidden text-white">
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-white/10 bg-white/[0.02]">
          <div className="flex items-center gap-3">
            <div className="h-10 w-10 rounded-xl bg-amber-500/20 border border-amber-400/40 flex items-center justify-center">
              <Stamp className="h-5 w-5 text-amber-300" />
            </div>
            <div>
              <h2 className="text-base font-bold tracking-tight flex items-center gap-2">
                Parapheur & Tampon Dateur Automatique
                <span className="rounded-full bg-emerald-500/20 border border-emerald-400/40 px-2 py-0.5 text-[10px] font-semibold text-emerald-200">
                  Anti-Chevauchement Intelligent
                </span>
              </h2>
              <p className="text-xs text-white/60">
                Paraphez toutes vos pages en 1 clic sans jamais mordre sur les numéros de page, avec signature datée finale.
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
        <div className="flex-1 overflow-y-auto p-6 space-y-5">
          {/* Section 1: Multi-page Initials (Paraphes) */}
          <div className="rounded-xl border border-white/12 bg-white/[0.03] p-4 space-y-3.5">
            <div className="flex items-center justify-between">
              <label className="flex items-center gap-2.5 text-sm font-bold cursor-pointer">
                <input
                  type="checkbox"
                  checked={enableParaphe}
                  onChange={(e) => setEnableParaphe(e.target.checked)}
                  className="accent-[var(--k-accent)] h-4 w-4"
                />
                <PenTool className="h-4 w-4 text-[var(--k-accent)]" />
                1. Parapher automatiquement les pages (Initiales)
              </label>

              <button
                type="button"
                onClick={() => {
                  onClose();
                  onOpenSignatureVault();
                }}
                className="text-[11px] text-[var(--k-accent)] hover:underline"
              >
                Dessiner mes initiales dans le Coffre →
              </button>
            </div>

            {enableParaphe && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                <div>
                  <label className="block text-[11px] text-white/60 mb-1">
                    Source du paraphe
                  </label>
                  <KaonaSelect
                    value={selectedInitialsId}
                    onChange={(e) => setSelectedInitialsId(e.target.value)}
                    className="w-full rounded-lg bg-black/40 border border-white/15 px-2.5 py-1.5 text-xs text-white"
                  >
                    <option value="auto-monogram">
                      ✨ Monogramme manuscrit instantané ({customMonogram || 'LM'})
                    </option>
                    {signatures.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.category === 'initials' ? '🅿️ ' : '✍️ '}
                        {s.name}
                      </option>
                    ))}
                  </KaonaSelect>
                </div>

                {selectedInitialsId === 'auto-monogram' && (
                  <div className="flex items-end gap-2">
                    <div className="flex-1">
                      <label className="block text-[11px] text-white/60 mb-1">
                        Vos initiales (2 à 4 lettres)
                      </label>
                      <input
                        type="text"
                        maxLength={5}
                        value={customMonogram}
                        onChange={(e) => setCustomMonogram(e.target.value.toUpperCase())}
                        className="w-full rounded-lg bg-black/40 border border-white/15 px-2.5 py-1.5 text-xs font-bold tracking-wider text-white"
                      />
                    </div>
                    <div>
                      <label className="block text-[11px] text-white/60 mb-1">Encre</label>
                      <input
                        type="color"
                        value={inkColor}
                        onChange={(e) => setInkColor(e.target.value)}
                        className="h-8 w-10 rounded cursor-pointer bg-transparent border border-white/15"
                      />
                    </div>
                  </div>
                )}

                <div>
                  <label className="block text-[11px] text-white/60 mb-1">
                    Pages à parapher ({pages.length} page(s) au total)
                  </label>
                  <KaonaSelect
                    value={pageScope}
                    onChange={(e) => setPageScope(e.target.value as ParaphePageScope)}
                    className="w-full rounded-lg bg-black/40 border border-white/15 px-2.5 py-1.5 text-xs text-white"
                  >
                    <option value="all-except-last">
                      Pages 1 à {Math.max(1, pages.length - 1)} (contrat standard)
                    </option>
                    <option value="all">Toutes les pages (1 à {pages.length})</option>
                    <option value="odd">Pages impaires uniquement</option>
                    <option value="even">Pages paires uniquement</option>
                  </KaonaSelect>
                </div>

                <div>
                  <label className="block text-[11px] text-white/60 mb-1">
                    Coin de placement
                  </label>
                  <KaonaSelect
                    value={corner}
                    onChange={(e) => setCorner(e.target.value as ParapheCorner)}
                    className="w-full rounded-lg bg-black/40 border border-white/15 px-2.5 py-1.5 text-xs text-white"
                  >
                    <option value="bottom-right">Bas à droite (recommandé)</option>
                    <option value="bottom-left">Bas à gauche</option>
                    <option value="top-right">Haut à droite</option>
                  </KaonaSelect>
                </div>

                <label className="sm:col-span-2 flex items-center gap-2 rounded-lg bg-emerald-500/10 border border-emerald-400/25 px-3 py-2 text-xs text-emerald-200 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={smartCollisionAvoidance}
                    onChange={(e) => setSmartCollisionAvoidance(e.target.checked)}
                    className="accent-emerald-400 h-4 w-4"
                  />
                  <Sparkles className="h-3.5 w-3.5 shrink-0" />
                  <span>
                    <strong>Évitement intelligent des pieds de page :</strong> décale automatiquement le paraphe dans une marge blanche si un numéro de page ou texte légal occupe déjà le coin.
                  </span>
                </label>
              </div>
            )}
          </div>

          {/* Section 2: Last-page Final Signature + Legal Dated Mention */}
          <div className="rounded-xl border border-white/12 bg-white/[0.03] p-4 space-y-3.5">
            <label className="flex items-center gap-2.5 text-sm font-bold cursor-pointer">
              <input
                type="checkbox"
                checked={enableFinalSignature}
                onChange={(e) => setEnableFinalSignature(e.target.checked)}
                className="accent-[var(--k-accent)] h-4 w-4"
              />
              <ShieldCheck className="h-4 w-4 text-sky-300" />
              2. Signature complète & mention datée en dernière page (Page {pages.length})
            </label>

            {enableFinalSignature && (
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3 pt-1">
                <div>
                  <label className="block text-[11px] text-white/60 mb-1">
                    Signature à apposer
                  </label>
                  <KaonaSelect
                    value={selectedFullSigId}
                    onChange={(e) => setSelectedFullSigId(e.target.value)}
                    className="w-full rounded-lg bg-black/40 border border-white/15 px-2.5 py-1.5 text-xs text-white"
                  >
                    <option value="auto-cursive">
                      ✍️ Signature manuscrite ({customFullName || 'Nom'})
                    </option>
                    {signatures.map((s) => (
                      <option key={s.id} value={s.id}>
                        {s.name}
                      </option>
                    ))}
                  </KaonaSelect>
                </div>

                {selectedFullSigId === 'auto-cursive' && (
                  <div>
                    <label className="block text-[11px] text-white/60 mb-1">
                      Nom complet du signataire
                    </label>
                    <input
                      type="text"
                      value={customFullName}
                      onChange={(e) => setCustomFullName(e.target.value)}
                      className="w-full rounded-lg bg-black/40 border border-white/15 px-2.5 py-1.5 text-xs text-white"
                    />
                  </div>
                )}

                <label className="sm:col-span-2 flex items-center gap-2 text-xs text-white/85 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={includeLegalMention}
                    onChange={(e) => setIncludeLegalMention(e.target.checked)}
                    className="accent-[var(--k-accent)] h-4 w-4"
                  />
                  Ajouter automatiquement la mention légale datée au-dessus de la signature
                </label>

                {includeLegalMention && (
                  <>
                    <div className="sm:col-span-2">
                      <label className="block text-[11px] text-white/60 mb-1">
                        Mention manuscrite / d’accord
                      </label>
                      <input
                        type="text"
                        value={legalPrefix}
                        onChange={(e) => setLegalPrefix(e.target.value)}
                        className="w-full rounded-lg bg-black/40 border border-white/15 px-2.5 py-1.5 text-xs text-white"
                      />
                    </div>
                    <div>
                      <label className="flex items-center gap-1 text-[11px] text-white/60 mb-1">
                        <MapPin className="h-3 w-3" /> Lieu (« Fait à… »)
                      </label>
                      <input
                        type="text"
                        value={city}
                        onChange={(e) => setCity(e.target.value)}
                        placeholder="Ex: Paris"
                        className="w-full rounded-lg bg-black/40 border border-white/15 px-2.5 py-1.5 text-xs text-white"
                      />
                    </div>
                    <div>
                      <label className="flex items-center gap-1 text-[11px] text-white/60 mb-1">
                        <Calendar className="h-3 w-3" /> Date du jour
                      </label>
                      <input
                        type="text"
                        value={dateStr}
                        onChange={(e) => setDateStr(e.target.value)}
                        className="w-full rounded-lg bg-black/40 border border-white/15 px-2.5 py-1.5 text-xs text-white"
                      />
                    </div>
                  </>
                )}
              </div>
            )}
          </div>

          {/* Section 3: Optional Official Dater Stamp */}
          <div className="rounded-xl border border-white/12 bg-white/[0.03] p-4 space-y-3">
            <label className="flex items-center gap-2.5 text-sm font-bold cursor-pointer">
              <input
                type="checkbox"
                checked={enableDaterStamp}
                onChange={(e) => setEnableDaterStamp(e.target.checked)}
                className="accent-[var(--k-accent)] h-4 w-4"
              />
              <Stamp className="h-4 w-4 text-amber-300" />
              3. Apposer également un Tampon Dateur Officiel en dernière page
            </label>

            {enableDaterStamp && (
              <div className="flex flex-wrap items-end gap-3 pt-1">
                <div className="flex-1 min-w-[200px]">
                  <label className="block text-[11px] text-white/60 mb-1">
                    Intitulé du cachet dateur
                  </label>
                  <KaonaSelect
                    value={stampLabel}
                    onChange={(e) => setStampLabel(e.target.value)}
                    className="w-full rounded-lg bg-black/40 border border-white/15 px-2.5 py-1.5 text-xs text-white"
                  >
                    <option value="BON POUR ACCORD">BON POUR ACCORD</option>
                    <option value="SIGNÉ & VALIDÉ">SIGNÉ & VALIDÉ</option>
                    <option value="CERTIFIÉ CONFORME">CERTIFIÉ CONFORME</option>
                    <option value="REÇU LE">REÇU LE</option>
                    <option value="PAYÉ LE">PAYÉ LE</option>
                  </KaonaSelect>
                </div>

                <div>
                  <label className="block text-[11px] text-white/60 mb-1">Couleur tampon</label>
                  <input
                    type="color"
                    value={stampColor}
                    onChange={(e) => setStampColor(e.target.value)}
                    className="h-8 w-12 rounded cursor-pointer bg-transparent border border-white/15"
                  />
                </div>
              </div>
            )}
          </div>
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between px-6 py-4 border-t border-white/10 bg-white/[0.02]">
          <span className="text-xs text-white/55">
            Réversible en 1 seul clic via <kbd className="rounded bg-white/10 px-1.5 py-0.5">Ctrl+Z</kbd>
          </span>
          <div className="flex items-center gap-2">
            <button type="button" onClick={onClose} className="k-btn px-4 py-2 text-xs">
              Annuler
            </button>
            <button
              type="button"
              disabled={isApplying || (!enableParaphe && !enableFinalSignature && !enableDaterStamp)}
              onClick={handleRunAutoParapheur}
              className="k-btn k-btn--primary px-5 py-2 text-xs font-bold flex items-center gap-2"
            >
              <Check className="h-4 w-4" />
              {isApplying ? 'Placement intelligent…' : 'Parapher & Dater le document'}
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
