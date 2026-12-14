import React, { useEffect, useState } from 'react';
import {
  X,
  LayoutTemplate,
  Sparkles,
  Plus,
  Trash2,
  UserCheck,
  FilePlus2,
  Layers,
  Presentation,
  FormInput,
} from 'lucide-react';
import type { AutofillProfile } from '../types/pdf';
import { loadAutofillProfile } from './AutofillVaultPanel';
import {
  type GeneratedTemplateResult,
  type TemplateCategory,
  type TemplateCustomVariables,
  type TemplateId,
  TEMPLATE_CATALOG,
  generateTemplateWorkspace,
  getDefaultTemplateVariables,
} from '../utils/templateLibraryEngine';
import { KaonaSelect } from './KaonaSelect';

interface TemplateGalleryModalProps {
  isOpen: boolean;
  hasActiveDocument: boolean;
  localeBcp47?: string;
  onClose: () => void;
  onOpenGeneratedTemplate: (
    result: GeneratedTemplateResult,
    mode: 'new-tab' | 'append'
  ) => void;
  onNotify: (msg: string) => void;
}

const ACCENT_PALETTES = [
  { hex: '#4f46e5', label: 'Indigo Kaona' },
  { hex: '#1d4ed8', label: 'Bleu Saphir' },
  { hex: '#059669', label: 'Émeraude' },
  { hex: '#0f172a', label: 'Carbone' },
  { hex: '#b45309', label: 'Ambre Cuivré' },
  { hex: '#be123c', label: 'Rubis' },
];

export const TemplateGalleryModal: React.FC<TemplateGalleryModalProps> = ({
  isOpen,
  hasActiveDocument,
  localeBcp47 = 'fr-FR',
  onClose,
  onOpenGeneratedTemplate,
  onNotify,
}) => {
  const [category, setCategory] = useState<TemplateCategory>('all');
  const [selectedId, setSelectedId] = useState<TemplateId>('quote-pro');
  const [profile, setProfile] = useState<AutofillProfile>(() => loadAutofillProfile());
  const [editingIssuerInline, setEditingIssuerInline] = useState<boolean>(false);
  const [vars, setVars] = useState<TemplateCustomVariables>(() =>
    getDefaultTemplateVariables('quote-pro')
  );
  const [isGenerating, setIsGenerating] = useState<boolean>(false);

  useEffect(() => {
    if (isOpen) {
      const loaded = loadAutofillProfile();
      setProfile(loaded);
    }
  }, [isOpen]);

  const handleSelectTemplate = (id: TemplateId) => {
    setSelectedId(id);
    setVars((prev) => {
      const fresh = getDefaultTemplateVariables(id);
      return {
        ...fresh,
        accentHex: prev.accentHex,
        counterpartyName: prev.counterpartyName,
        counterpartyCompany: prev.counterpartyCompany,
        counterpartyAddress: prev.counterpartyAddress,
        counterpartyEmail: prev.counterpartyEmail,
      };
    });
  };

  if (!isOpen) return null;

  const filteredTemplates = TEMPLATE_CATALOG.filter(
    (t) => category === 'all' || t.category === category
  );
  const activeEntry =
    TEMPLATE_CATALOG.find((t) => t.id === selectedId) || TEMPLATE_CATALOG[0];

  const showLineItems =
    selectedId === 'quote-pro' ||
    selectedId === 'invoice-pro' ||
    selectedId === 'freelance-contract' ||
    selectedId === 'meeting-minutes';

  const showCounterparty =
    selectedId !== 'keynote-deck-16x9' && selectedId !== 'sworn-statement';

  const totalHt = vars.lineItems.reduce(
    (acc, it) => acc + (Number(it.quantity) || 0) * (Number(it.unitPriceHt) || 0),
    0
  );
  const totalTtc = totalHt * (1 + vars.vatRatePercent / 100);

  const handleCreate = async (mode: 'new-tab' | 'append') => {
    setIsGenerating(true);
    try {
      const result = await generateTemplateWorkspace(
        selectedId,
        profile,
        vars,
        localeBcp47
      );
      onOpenGeneratedTemplate(result, mode);
      onClose();
      onNotify(
        mode === 'new-tab'
          ? `Modèle « ${activeEntry.title} » généré dans un nouvel onglet !`
          : `Modèle « ${activeEntry.title} » ajouté au document actif !`
      );
    } catch (err) {
      console.error('Template generation failed:', err);
      onNotify('Erreur lors de la génération du modèle');
    } finally {
      setIsGenerating(false);
    }
  };

  const hasVaultData = Boolean(
    profile.fullName.trim() || profile.company.trim() || profile.email.trim()
  );

  return (
    <div
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-md p-4"
      onClick={onClose}
    >
      <div
        className="k-glass-modal w-full max-w-5xl rounded-2xl border border-white/12 shadow-2xl overflow-hidden flex flex-col max-h-[92vh]"
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-white/10">
          <div className="flex items-center gap-3">
            <div className="h-9 w-9 rounded-xl bg-[rgba(var(--k-accent-rgb),0.16)] border border-[rgba(var(--k-accent-rgb),0.35)] flex items-center justify-center text-[var(--k-accent)]">
              <LayoutTemplate className="h-4 w-4" />
            </div>
            <div>
              <h2 className="text-sm font-bold text-white">
                Bibliothèque de Modèles A4 &amp; Slides 16:9 Prêts à l’Emploi
              </h2>
              <p className="text-xs text-white/55">
                Devis, factures, NDA, contrats, couvertures éditoriales et présentations pré-remplis avec votre Coffre d’Auto-Remplissage
              </p>
            </div>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="k-btn p-1.5 rounded-lg text-white/60 hover:text-white"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Category Filter Bar */}
        <div className="flex flex-wrap items-center gap-1.5 px-6 py-2.5 border-b border-white/8 bg-black/20">
          {(
            [
              { id: 'all', label: 'Tous les modèles (8)' },
              { id: 'commercial', label: 'Devis & Factures' },
              { id: 'legal', label: 'Contrats & NDA' },
              { id: 'presentation', label: 'Slides 16:9 & Couvertures' },
              { id: 'admin', label: 'Réunion & Attestations' },
            ] as const
          ).map((cat) => (
            <button
              key={cat.id}
              type="button"
              onClick={() => setCategory(cat.id)}
              className={`px-3 py-1.5 rounded-xl text-xs font-medium transition ${
                category === cat.id
                  ? 'bg-[var(--k-accent)] text-[#090b10] font-semibold'
                  : 'text-white/70 hover:bg-white/8'
              }`}
            >
              {cat.label}
            </button>
          ))}
        </div>

        {/* Split Content */}
        <div className="grid grid-cols-1 lg:grid-cols-12 flex-1 overflow-hidden">
          {/* Left: Template Cards List */}
          <div className="lg:col-span-5 border-b lg:border-b-0 lg:border-r border-white/10 p-4 overflow-y-auto space-y-2 max-h-[38vh] lg:max-h-none">
            {filteredTemplates.map((tpl) => {
              const active = tpl.id === selectedId;
              return (
                <button
                  key={tpl.id}
                  type="button"
                  onClick={() => handleSelectTemplate(tpl.id)}
                  className={`w-full p-3.5 rounded-xl border text-left transition ${
                    active
                      ? 'border-[var(--k-accent)] bg-[rgba(var(--k-accent-rgb),0.13)]'
                      : 'border-white/10 bg-white/[0.02] hover:bg-white/[0.05]'
                  }`}
                >
                  <div className="flex items-center justify-between gap-2 mb-1">
                    <span className="text-xs font-bold text-white flex items-center gap-1.5">
                      {tpl.isPresentationDeck ? (
                        <Presentation className="h-3.5 w-3.5 text-[var(--k-accent)]" />
                      ) : (
                        <Sparkles className="h-3.5 w-3.5 text-[var(--k-accent)]" />
                      )}
                      {tpl.title}
                    </span>
                    <div className="flex items-center gap-1 shrink-0">
                      <span className="rounded-md bg-white/10 px-1.5 py-0.5 text-[10px] font-mono font-bold text-[var(--k-accent)]">
                        {tpl.formatBadge}
                      </span>
                      <span className="rounded-md bg-white/6 px-1.5 py-0.5 text-[10px] text-white/65">
                        {tpl.pageCountLabel}
                      </span>
                    </div>
                  </div>
                  <p className="text-[11px] text-white/55 leading-snug">
                    {tpl.subtitle}
                  </p>
                  {tpl.hasInteractiveFields && (
                    <div className="mt-2 inline-flex items-center gap-1 rounded-md bg-emerald-500/12 border border-emerald-500/25 px-2 py-0.5 text-[10px] text-emerald-300">
                      <FormInput className="h-2.5 w-2.5" />
                      Champs AcroForm remplissables inclus
                    </div>
                  )}
                </button>
              );
            })}
          </div>

          {/* Right: Live Autofill Sync & Variable Customizer */}
          <div className="lg:col-span-7 p-5 overflow-y-auto space-y-4">
            {/* Autofill Vault Sync Banner */}
            <div className="rounded-xl border border-emerald-500/25 bg-emerald-500/[0.06] p-3.5 space-y-2.5">
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-xs font-semibold text-emerald-200">
                  <UserCheck className="h-4 w-4 text-emerald-400 shrink-0" />
                  <span>
                    {hasVaultData
                      ? `Pré-rempli avec votre Coffre : ${profile.company || profile.fullName}`
                      : 'Coordonnées émetteur (personnalisables à la volée)'}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setEditingIssuerInline((v) => !v)}
                  className="text-[11px] font-medium text-emerald-300 hover:underline"
                >
                  {editingIssuerInline ? 'Masquer' : 'Ajuster mes infos'}
                </button>
              </div>

              {(editingIssuerInline || !hasVaultData) && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2 pt-1">
                  <input
                    type="text"
                    placeholder="Votre nom complet (ex: Marie Dupont)"
                    value={profile.fullName}
                    onChange={(e) =>
                      setProfile((p) => ({ ...p, fullName: e.target.value }))
                    }
                    className="k-input py-1.5 px-2.5 text-xs"
                  />
                  <input
                    type="text"
                    placeholder="Société / Studio"
                    value={profile.company}
                    onChange={(e) =>
                      setProfile((p) => ({ ...p, company: e.target.value }))
                    }
                    className="k-input py-1.5 px-2.5 text-xs"
                  />
                  <input
                    type="text"
                    placeholder="Fonction (ex: Fondateur)"
                    value={profile.role}
                    onChange={(e) =>
                      setProfile((p) => ({ ...p, role: e.target.value }))
                    }
                    className="k-input py-1.5 px-2.5 text-xs"
                  />
                  <input
                    type="text"
                    placeholder="Ville (ex: Paris)"
                    value={profile.city}
                    onChange={(e) =>
                      setProfile((p) => ({ ...p, city: e.target.value }))
                    }
                    className="k-input py-1.5 px-2.5 text-xs"
                  />
                  <input
                    type="text"
                    placeholder="Adresse professionnelle"
                    value={profile.address}
                    onChange={(e) =>
                      setProfile((p) => ({ ...p, address: e.target.value }))
                    }
                    className="k-input py-1.5 px-2.5 text-xs"
                  />
                  <input
                    type="text"
                    placeholder="E-mail de contact"
                    value={profile.email}
                    onChange={(e) =>
                      setProfile((p) => ({ ...p, email: e.target.value }))
                    }
                    className="k-input py-1.5 px-2.5 text-xs"
                  />
                </div>
              )}
            </div>

            {/* Accent Color Swatches */}
            <div className="flex flex-wrap items-center justify-between gap-2">
              <span className="text-[11px] font-semibold uppercase tracking-wider text-white/55">
                Couleur d’accentuation :
              </span>
              <div className="flex items-center gap-1.5">
                {ACCENT_PALETTES.map((sw) => (
                  <button
                    key={sw.hex}
                    type="button"
                    title={sw.label}
                    onClick={() => setVars((v) => ({ ...v, accentHex: sw.hex }))}
                    className={`h-6 w-6 rounded-full border-2 transition ${
                      vars.accentHex === sw.hex
                        ? 'border-white scale-110'
                        : 'border-white/20 opacity-75 hover:opacity-100'
                    }`}
                    style={{ backgroundColor: sw.hex }}
                  />
                ))}
              </div>
            </div>

            {/* Title & Reference */}
            <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
              <div className="sm:col-span-2">
                <label className="block text-[11px] text-white/60 mb-1">
                  Titre / Objet du document
                </label>
                <input
                  type="text"
                  value={vars.documentTitle}
                  onChange={(e) =>
                    setVars((v) => ({ ...v, documentTitle: e.target.value }))
                  }
                  className="k-input w-full py-1.5 px-2.5 text-xs"
                />
              </div>

              <div>
                <label className="block text-[11px] text-white/60 mb-1">
                  Référence / N°
                </label>
                <input
                  type="text"
                  value={vars.documentNumber}
                  onChange={(e) =>
                    setVars((v) => ({ ...v, documentNumber: e.target.value }))
                  }
                  className="k-input w-full py-1.5 px-2.5 text-xs font-mono"
                />
              </div>
            </div>

            {(selectedId === 'keynote-deck-16x9' ||
              selectedId === 'executive-cover') && (
              <div>
                <label className="block text-[11px] text-white/60 mb-1">
                  Sous-titre éditorial
                </label>
                <input
                  type="text"
                  value={vars.documentSubtitle}
                  onChange={(e) =>
                    setVars((v) => ({ ...v, documentSubtitle: e.target.value }))
                  }
                  className="k-input w-full py-1.5 px-2.5 text-xs"
                />
              </div>
            )}

            {selectedId === 'sworn-statement' && (
              <div>
                <label className="block text-[11px] text-white/60 mb-1">
                  Fait attesté sur l’honneur
                </label>
                <textarea
                  rows={3}
                  value={vars.customBodyNote}
                  onChange={(e) =>
                    setVars((v) => ({ ...v, customBodyNote: e.target.value }))
                  }
                  className="k-input w-full py-1.5 px-2.5 text-xs"
                />
              </div>
            )}

            {/* Counterparty / Client */}
            {showCounterparty && (
              <div className="rounded-xl border border-white/10 bg-white/[0.02] p-3.5 space-y-2">
                <div className="text-[11px] font-semibold uppercase tracking-wider text-white/55">
                  Destinataire / Client / Contrepartie
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  <input
                    type="text"
                    placeholder="Société cliente"
                    value={vars.counterpartyCompany}
                    onChange={(e) =>
                      setVars((v) => ({ ...v, counterpartyCompany: e.target.value }))
                    }
                    className="k-input py-1.5 px-2.5 text-xs"
                  />
                  <input
                    type="text"
                    placeholder="Interlocuteur (ex: Camille Exemple)"
                    value={vars.counterpartyName}
                    onChange={(e) =>
                      setVars((v) => ({ ...v, counterpartyName: e.target.value }))
                    }
                    className="k-input py-1.5 px-2.5 text-xs"
                  />
                  <input
                    type="text"
                    placeholder="Adresse du client"
                    value={vars.counterpartyAddress}
                    onChange={(e) =>
                      setVars((v) => ({ ...v, counterpartyAddress: e.target.value }))
                    }
                    className="k-input py-1.5 px-2.5 text-xs"
                  />
                  <input
                    type="text"
                    placeholder="E-mail du client"
                    value={vars.counterpartyEmail}
                    onChange={(e) =>
                      setVars((v) => ({ ...v, counterpartyEmail: e.target.value }))
                    }
                    className="k-input py-1.5 px-2.5 text-xs"
                  />
                </div>
              </div>
            )}

            {/* Line Items Table Editor */}
            {showLineItems && (
              <div className="rounded-xl border border-white/10 bg-white/[0.02] p-3.5 space-y-2.5">
                <div className="flex items-center justify-between">
                  <span className="text-[11px] font-semibold uppercase tracking-wider text-white/55">
                    {selectedId === 'meeting-minutes'
                      ? 'Actions à mener'
                      : 'Lignes de prestations & Calcul automatique'}
                  </span>
                  {selectedId !== 'meeting-minutes' && (
                    <div className="flex items-center gap-2 text-xs">
                      <span className="text-white/55">TVA :</span>
                      <KaonaSelect
                        value={vars.vatRatePercent}
                        onChange={(e) =>
                          setVars((v) => ({
                            ...v,
                            vatRatePercent: Number(e.target.value),
                          }))
                        }
                        className="k-input py-0.5 px-2 text-[11px]"
                      >
                        <option value={20}>20 %</option>
                        <option value={10}>10 %</option>
                        <option value={5.5}>5,5 %</option>
                        <option value={0}>0 % (Franchise art. 293 B)</option>
                      </KaonaSelect>
                    </div>
                  )}
                </div>

                <div className="space-y-1.5">
                  {vars.lineItems.map((it, idx) => (
                    <div key={idx} className="flex items-center gap-1.5">
                      <input
                        type="text"
                        placeholder="Désignation"
                        value={it.description}
                        onChange={(e) => {
                          const val = e.target.value;
                          setVars((v) => ({
                            ...v,
                            lineItems: v.lineItems.map((row, rIdx) =>
                              rIdx === idx ? { ...row, description: val } : row
                            ),
                          }));
                        }}
                        className="k-input flex-1 py-1 px-2 text-xs"
                      />
                      {selectedId !== 'meeting-minutes' && (
                        <>
                          <input
                            type="number"
                            min={1}
                            step={1}
                            value={it.quantity}
                            onChange={(e) => {
                              const val = Number(e.target.value);
                              setVars((v) => ({
                                ...v,
                                lineItems: v.lineItems.map((row, rIdx) =>
                                  rIdx === idx ? { ...row, quantity: val } : row
                                ),
                              }));
                            }}
                            className="k-input w-14 py-1 px-2 text-xs text-center font-mono"
                            title="Quantité"
                          />
                          <input
                            type="number"
                            min={0}
                            step={10}
                            value={it.unitPriceHt}
                            onChange={(e) => {
                              const val = Number(e.target.value);
                              setVars((v) => ({
                                ...v,
                                lineItems: v.lineItems.map((row, rIdx) =>
                                  rIdx === idx ? { ...row, unitPriceHt: val } : row
                                ),
                              }));
                            }}
                            className="k-input w-24 py-1 px-2 text-xs text-right font-mono"
                            title="Prix Unitaire HT (€)"
                          />
                        </>
                      )}
                      {vars.lineItems.length > 1 && (
                        <button
                          type="button"
                          onClick={() =>
                            setVars((v) => ({
                              ...v,
                              lineItems: v.lineItems.filter((_, rIdx) => rIdx !== idx),
                            }))
                          }
                          className="p-1 text-white/40 hover:text-rose-300"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      )}
                    </div>
                  ))}
                </div>

                <div className="flex items-center justify-between pt-1">
                  {vars.lineItems.length < 7 ? (
                    <button
                      type="button"
                      onClick={() =>
                        setVars((v) => ({
                          ...v,
                          lineItems: [
                            ...v.lineItems,
                            {
                              description: 'Prestation complémentaire',
                              quantity: 1,
                              unitPriceHt: 450,
                            },
                          ],
                        }))
                      }
                      className="text-xs text-[var(--k-accent)] hover:underline flex items-center gap-1"
                    >
                      <Plus className="h-3.5 w-3.5" />
                      Ajouter une ligne
                    </button>
                  ) : (
                    <span />
                  )}

                  {selectedId !== 'meeting-minutes' && (
                    <div className="text-xs text-white/80 font-mono">
                      HT : <strong>{totalHt.toFixed(2)} €</strong> • TTC :{' '}
                      <strong className="text-[var(--k-accent)]">
                        {totalTtc.toFixed(2)} €
                      </strong>
                    </div>
                  )}
                </div>
              </div>
            )}

            {/* Action Buttons */}
            <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-white/10">
              {hasActiveDocument && !activeEntry.isPresentationDeck && (
                <button
                  type="button"
                  disabled={isGenerating}
                  onClick={() => handleCreate('append')}
                  className="k-btn py-2.5 px-4 text-xs font-semibold flex items-center gap-2"
                >
                  <Layers className="h-3.5 w-3.5 text-[var(--k-accent)]" />
                  Ajouter au document actif
                </button>
              )}

              <button
                type="button"
                disabled={isGenerating}
                onClick={() => handleCreate('new-tab')}
                className="k-btn k-btn--primary py-2.5 px-5 text-xs font-bold flex items-center gap-2"
              >
                <FilePlus2 className="h-4 w-4" />
                {isGenerating
                  ? 'Génération en cours…'
                  : `Générer « ${activeEntry.title} »`}
              </button>
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
