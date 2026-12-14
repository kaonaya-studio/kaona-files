import React, { useState } from 'react';
import {
  X,
  FormInput,
  Users,
  GitMerge,
  Plus,
  CheckSquare,
  Calendar,
  PenTool,
  ListFilter,
  AlignLeft,
  Upload,
  Download,
  Sparkles,
  Trash2,
} from 'lucide-react';
import { PDFDocument, StandardFonts, rgb } from 'pdf-lib';
import type {
  ActiveTool,
  PageAnnotation,
  PageDescriptor,
} from '../types/pdf';
import { getPdfjsProxy, inspectPdfBytes } from '../utils/pdfEngine';
import { triggerBinaryDownload } from '../utils/documentExportEngine';

interface FormsAndSignersModalProps {
  isOpen: boolean;
  initialTab?: 'acroform' | 'multi-signer' | 'consolidate';
  onClose: () => void;
  pages: PageDescriptor[];
  activePageId: string | null;
  annotationsByPage: Record<string, PageAnnotation[]>;
  onAddAnnotationToPage: (pageId: string, ann: Omit<PageAnnotation, 'id' | 'pageId'>) => void;
  onDeleteAnnotationFromPage: (pageId: string, annId: string) => void;
  onActivateTool: (tool: ActiveTool) => void;
  onTriggerExportModal: () => void;
  onImportConsolidatedPdfBytes: (bytes: Uint8Array, fileName: string) => void;
  onNotify: (msg: string) => void;
}

interface SignerProfile {
  id: string;
  label: string;
  color: string;
}

const DEFAULT_SIGNERS: SignerProfile[] = [
  { id: 's1', label: 'Signataire 1 — Client', color: '#2563eb' },
  { id: 's2', label: 'Signataire 2 — Direction', color: '#059669' },
  { id: 's3', label: 'Signataire 3 — Partenaire', color: '#9333ea' },
];

async function sha256Hex(bytes: Uint8Array): Promise<string> {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const hashBuf = await crypto.subtle.digest('SHA-256', copy);
  return Array.from(new Uint8Array(hashBuf))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export const FormsAndSignersModal: React.FC<FormsAndSignersModalProps> = ({
  isOpen,
  initialTab = 'acroform',
  onClose,
  pages,
  activePageId,
  annotationsByPage,
  onAddAnnotationToPage,
  onDeleteAnnotationFromPage,
  onActivateTool,
  onTriggerExportModal,
  onImportConsolidatedPdfBytes,
  onNotify,
}) => {
  const [tab, setTab] = useState<'acroform' | 'multi-signer' | 'consolidate'>(initialTab);
  const [signers, setSigners] = useState<SignerProfile[]>(DEFAULT_SIGNERS);
  const [activeSignerId, setActiveSignerId] = useState<string>('s1');
  const [newSignerName, setNewSignerName] = useState('');

  // Consolidation state
  const [signedFiles, setSignedFiles] = useState<File[]>([]);
  const [isConsolidating, setIsConsolidating] = useState(false);

  React.useEffect(() => {
    if (isOpen) setTab(initialTab);
  }, [isOpen, initialTab]);

  if (!isOpen) return null;

  const targetPage = pages.find((p) => p.id === activePageId) || pages[0];
  const activeSigner = signers.find((s) => s.id === activeSignerId) || signers[0];

  // Collect all placed AcroForm fields across pages
  const allFormFields: Array<{ pageIndex: number; pageId: string; ann: PageAnnotation }> = [];
  pages.forEach((pg, idx) => {
    const anns = annotationsByPage[pg.id] || [];
    anns.forEach((a) => {
      if (a.type === 'form-field') {
        allFormFields.push({ pageIndex: idx, pageId: pg.id, ann: a });
      }
    });
  });

  const addQuickAcroField = (
    fieldType: NonNullable<PageAnnotation['formFieldType']>,
    labelName: string,
    placeholder: string
  ) => {
    if (!targetPage) return;
    const existingCount = allFormFields.length;
    const offsetY = Math.min(0.82, 0.18 + (existingCount % 7) * 0.065);

    onAddAnnotationToPage(targetPage.id, {
      type: 'form-field',
      x: 0.12,
      y: offsetY,
      width: fieldType === 'checkbox' ? 0.032 : fieldType === 'multiline' ? 0.52 : 0.34,
      height:
        fieldType === 'checkbox'
          ? 0.024
          : fieldType === 'multiline'
          ? 0.11
          : fieldType === 'signature'
          ? 0.075
          : 0.036,
      formFieldType: fieldType,
      formFieldName: `${labelName}_${existingCount + 1}`,
      formFieldPlaceholder: placeholder,
      formFieldOptions:
        fieldType === 'dropdown' ? ['Choix 1', 'Choix 2', 'Choix 3'] : undefined,
      formFieldRequired: false,
      signerColor: '#2563eb',
      fontSize: 11.5,
      color: '#0f172a',
      text: '',
    });
    onNotify(`📋 Champ AcroForm « ${labelName} » ajouté sur la Page ${pages.indexOf(targetPage) + 1}`);
  };

  const insertClientContactTemplate = () => {
    if (!targetPage) return;
    const rows: Array<{
      label: string;
      name: string;
      type: NonNullable<PageAnnotation['formFieldType']>;
      placeholder: string;
    }> = [
      { label: 'Nom & Prénom :', name: 'nom_complet', type: 'text', placeholder: 'Ex: Jean Dupont' },
      { label: 'Société / Organisation :', name: 'societe', type: 'text', placeholder: 'Raison sociale' },
      { label: 'Adresse e-mail :', name: 'email', type: 'text', placeholder: 'contact@domaine.fr' },
      { label: 'Date de signature :', name: 'date_signature', type: 'date', placeholder: 'JJ/MM/AAAA' },
    ];

    rows.forEach((r, idx) => {
      const y = 0.2 + idx * 0.058;
      onAddAnnotationToPage(targetPage.id, {
        type: 'text',
        x: 0.08,
        y: y + 0.006,
        width: 0.24,
        height: 0.03,
        text: r.label,
        fontSize: 11,
        fontWeight: 'bold',
        fontFamily: 'Inter',
        color: '#1e293b',
      });
      onAddAnnotationToPage(targetPage.id, {
        type: 'form-field',
        x: 0.33,
        y,
        width: 0.44,
        height: 0.034,
        formFieldType: r.type,
        formFieldName: r.name,
        formFieldPlaceholder: r.placeholder,
        formFieldRequired: idx === 0,
        signerColor: '#2563eb',
        fontSize: 11,
        color: '#0f172a',
      });
    });

    onNotify('✨ Bloc formulaire interactif (4 champs AcroForm + libellés) inséré sur la page !');
    onClose();
  };

  const placeSignerBlock = (kind: 'signature-box' | 'paraphe-all' | 'date-field' | 'approval-check') => {
    if (!targetPage || !activeSigner) return;

    if (kind === 'paraphe-all') {
      const signerIdx = signers.findIndex((s) => s.id === activeSigner.id);
      pages.forEach((pg, pIdx) => {
        if (pages.length > 1 && pIdx === pages.length - 1) return;
        onAddAnnotationToPage(pg.id, {
          type: 'form-field',
          x: Math.max(0.55, 0.86 - signerIdx * 0.11),
          y: 0.92,
          width: 0.095,
          height: 0.038,
          formFieldType: 'text',
          formFieldName: `paraphe_${activeSigner.id}_p${pIdx + 1}`,
          formFieldPlaceholder: 'Paraphe',
          signerRoleLabel: activeSigner.label,
          signerColor: activeSigner.color,
          fontSize: 10,
        });
      });
      onNotify(`🅿️ Zones de paraphe ajoutées pour « ${activeSigner.label} » !`);
      return;
    }

    if (kind === 'signature-box') {
      const signerIdx = signers.findIndex((s) => s.id === activeSigner.id);
      const baseX = signerIdx % 2 === 0 ? 0.08 : 0.54;
      const baseY = 0.74 + Math.floor(signerIdx / 2) * 0.12;

      onAddAnnotationToPage(targetPage.id, {
        type: 'form-field',
        x: baseX,
        y: Math.min(0.86, baseY),
        width: 0.38,
        height: 0.085,
        formFieldType: 'signature',
        formFieldName: `signature_${activeSigner.id}`,
        formFieldPlaceholder: `Signer ici (${activeSigner.label})`,
        formFieldRequired: true,
        signerRoleLabel: `✍️ ${activeSigner.label}`,
        signerColor: activeSigner.color,
        fontSize: 11,
      });
      onNotify(`✍️ Cartouche signature ajouté pour « ${activeSigner.label} » !`);
    } else if (kind === 'date-field') {
      onAddAnnotationToPage(targetPage.id, {
        type: 'form-field',
        x: 0.12,
        y: 0.68,
        width: 0.26,
        height: 0.035,
        formFieldType: 'date',
        formFieldName: `date_${activeSigner.id}`,
        formFieldPlaceholder: 'Fait à … le JJ/MM/AAAA',
        signerRoleLabel: `📅 ${activeSigner.label}`,
        signerColor: activeSigner.color,
        fontSize: 10.5,
      });
      onNotify(`📅 Champ Date ajouté pour « ${activeSigner.label} » !`);
    } else {
      onAddAnnotationToPage(targetPage.id, {
        type: 'form-field',
        x: 0.08,
        y: 0.63,
        width: 0.03,
        height: 0.024,
        formFieldType: 'checkbox',
        formFieldName: `accord_${activeSigner.id}`,
        signerRoleLabel: activeSigner.label,
        signerColor: activeSigner.color,
      });
      onAddAnnotationToPage(targetPage.id, {
        type: 'text',
        x: 0.12,
        y: 0.632,
        width: 0.52,
        height: 0.028,
        text: `Bon pour accord (${activeSigner.label})`,
        fontSize: 10.5,
        color: activeSigner.color,
        fontWeight: 'bold',
      });
      onNotify(`☑️ Case d’approbation ajoutée pour « ${activeSigner.label} » !`);
    }
  };

  /**
   * Consolidate 2+ separately signed PDF copies into 1 unified PDF + SHA-256 certificate page
   */
  const handleConsolidateCopies = async (openInTab: boolean) => {
    if (signedFiles.length < 2) {
      onNotify('Sélectionnez au moins 2 copies PDF signées séparément à consolider.');
      return;
    }

    setIsConsolidating(true);
    try {
      const fileEntries: Array<{
        name: string;
        bytes: Uint8Array;
        sha256: string;
      }> = [];

      for (const f of signedFiles) {
        const buf = new Uint8Array(await f.arrayBuffer());
        const hash = await sha256Hex(buf);
        fileEntries.push({ name: f.name, bytes: buf, sha256: hash });
      }

      // Inspect first PDF as base geometry, render & merge ink differences from copies 2..K
      const baseInspected = await inspectPdfBytes(fileEntries[0].bytes, fileEntries[0].name);
      const baseProxy = await getPdfjsProxy(baseInspected.sourceDoc);

      const extraProxies = await Promise.all(
        fileEntries.slice(1).map(async (entry) => {
          const insp = await inspectPdfBytes(entry.bytes, entry.name);
          return getPdfjsProxy(insp.sourceDoc);
        })
      );

      const outPdf = await PDFDocument.create();
      const renderScale = 2.0;

      for (let pNum = 1; pNum <= baseProxy.numPages; pNum++) {
        const basePage = await baseProxy.getPage(pNum);
        const vp = basePage.getViewport({ scale: renderScale });
        const origVp = basePage.getViewport({ scale: 1 });

        const baseCanvas = document.createElement('canvas');
        baseCanvas.width = Math.floor(vp.width);
        baseCanvas.height = Math.floor(vp.height);
        const baseCtx = baseCanvas.getContext('2d')!;
        baseCtx.fillStyle = '#ffffff';
        baseCtx.fillRect(0, 0, baseCanvas.width, baseCanvas.height);
        await basePage.render({ canvasContext: baseCtx, viewport: vp }).promise;

        const mergedImgData = baseCtx.getImageData(0, 0, baseCanvas.width, baseCanvas.height);
        const mData = mergedImgData.data;

        // Composite newly added ink/signatures from each additional copy
        for (const extProxy of extraProxies) {
          if (pNum > extProxy.numPages) continue;
          const extPage = await extProxy.getPage(pNum);
          const extVp = extPage.getViewport({ scale: renderScale });

          const extCanvas = document.createElement('canvas');
          extCanvas.width = baseCanvas.width;
          extCanvas.height = baseCanvas.height;
          const extCtx = extCanvas.getContext('2d')!;
          extCtx.fillStyle = '#ffffff';
          extCtx.fillRect(0, 0, extCanvas.width, extCanvas.height);
          await extPage.render({ canvasContext: extCtx, viewport: extVp }).promise;

          const eData = extCtx.getImageData(0, 0, extCanvas.width, extCanvas.height).data;
          for (let i = 0; i < mData.length; i += 4) {
            const baseLum = (mData[i] + mData[i + 1] + mData[i + 2]) / 3;
            const extLum = (eData[i] + eData[i + 1] + eData[i + 2]) / 3;
            const colorDiff =
              Math.abs(mData[i] - eData[i]) +
              Math.abs(mData[i + 1] - eData[i + 1]) +
              Math.abs(mData[i + 2] - eData[i + 2]);

            // If extra copy has darker ink or distinct colored stamp where base was lighter
            if (colorDiff > 42 && extLum < baseLum - 12) {
              mData[i] = eData[i];
              mData[i + 1] = eData[i + 1];
              mData[i + 2] = eData[i + 2];
              mData[i + 3] = 255;
            }
          }
        }

        baseCtx.putImageData(mergedImgData, 0, 0);
        const jpegDataUrl = baseCanvas.toDataURL('image/jpeg', 0.92);
        const jpegBase64 = jpegDataUrl.split(',')[1];
        const jpegBytes = Uint8Array.from(atob(jpegBase64), (c) => c.charCodeAt(0));
        const embeddedImg = await outPdf.embedJpg(jpegBytes);

        const pdfPage = outPdf.addPage([origVp.width, origVp.height]);
        pdfPage.drawImage(embeddedImg, {
          x: 0,
          y: 0,
          width: origVp.width,
          height: origVp.height,
        });
      }

      // Append SHA-256 Multi-Signer Consolidation Certificate Page
      const certPage = outPdf.addPage([595.28, 841.89]);
      const fontBold = await outPdf.embedFont(StandardFonts.HelveticaBold);
      const fontReg = await outPdf.embedFont(StandardFonts.Helvetica);
      const fontMono = await outPdf.embedFont(StandardFonts.Courier);

      certPage.drawRectangle({
        x: 36,
        y: 740,
        width: 523,
        height: 66,
        color: rgb(0.06, 0.09, 0.16),
      });
      certPage.drawText('CERTIFICAT DE CONSOLIDATION MULTI-SIGNATAIRES', {
        x: 54,
        y: 776,
        size: 14,
        font: fontBold,
        color: rgb(1, 1, 1),
      });
      certPage.drawText(
        `Kaona Files Studio • Généré le ${new Date().toISOString().replace('T', ' ').slice(0, 19)} UTC`,
        {
          x: 54,
          y: 756,
          size: 9.5,
          font: fontReg,
          color: rgb(0.72, 0.8, 0.95),
        }
      );

      certPage.drawText(
        `Ce document fusionne les signatures et paraphes apposés sur ${fileEntries.length} exemplaires distincts :`,
        {
          x: 42,
          y: 710,
          size: 10.5,
          font: fontReg,
          color: rgb(0.15, 0.2, 0.28),
        }
      );

      let cursorY = 678;
      fileEntries.forEach((entry, idx) => {
        if (cursorY < 90) return;
        certPage.drawRectangle({
          x: 42,
          y: cursorY - 38,
          width: 511,
          height: 52,
          color: rgb(0.96, 0.97, 0.99),
          borderColor: rgb(0.82, 0.86, 0.92),
          borderWidth: 1,
        });
        const cleanName = entry.name.replace(/[^\x20-\x7E\xA0-\xFF]/g, '?');
        certPage.drawText(`Exemplaire #${idx + 1} : ${cleanName}`, {
          x: 54,
          y: cursorY - 6,
          size: 10,
          font: fontBold,
          color: rgb(0.08, 0.12, 0.2),
        });
        certPage.drawText(`SHA-256 : ${entry.sha256}`, {
          x: 54,
          y: cursorY - 24,
          size: 8,
          font: fontMono,
          color: rgb(0.28, 0.35, 0.45),
        });
        cursorY -= 64;
      });

      const finalBytes = await outPdf.save();
      const outName = `${fileEntries[0].name.replace(/\.pdf$/i, '')}-consolide-multisignataires.pdf`;

      if (openInTab) {
        onImportConsolidatedPdfBytes(finalBytes, outName);
        onNotify(`🤝 ${fileEntries.length} copies signées consolidées dans un nouvel onglet + certificat SHA-256 !`);
        onClose();
      } else {
        triggerBinaryDownload(finalBytes, outName, 'application/pdf');
        onNotify(`🤝 PDF consolidé téléchargé : ${outName}`);
      }
    } catch (err) {
      onNotify(`Erreur consolidation : ${err instanceof Error ? err.message : String(err)}`);
    } finally {
      setIsConsolidating(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-md p-4">
      <div className="k-glass-modal relative w-full max-w-4xl max-h-[90vh] flex flex-col rounded-2xl border border-white/15 shadow-2xl overflow-hidden text-white">
        {/* Header */}
        <div className="flex items-start justify-between gap-3 px-4 sm:px-6 py-3.5 sm:py-4 border-b border-white/10 bg-white/[0.02] shrink-0">
          <div className="flex items-center gap-3 min-w-0">
            <div className="h-10 w-10 shrink-0 rounded-xl bg-sky-500/20 border border-sky-400/40 flex items-center justify-center">
              <FormInput className="h-5 w-5 text-sky-300" />
            </div>
            <div className="min-w-0">
              <h2 className="text-base font-bold tracking-tight flex flex-wrap items-center gap-2">
                <span>Formulaires Interactifs AcroForm &amp; Multi-Signataires</span>
                <span className="rounded-full bg-sky-500/20 border border-sky-400/40 px-2 py-0.5 text-[10px] font-semibold text-sky-200">
                  Standard ISO PDF
                </span>
              </h2>
              <p className="text-xs text-white/60">
                Créez de vrais champs PDF remplissables dans tous les lecteurs, préparez des contrats multi-signataires ou consolidez des copies signées.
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

        {/* Tabs */}
        <div className="flex items-center gap-2 px-4 sm:px-6 pt-3 pb-2 border-b border-white/10 bg-black/20 overflow-x-auto no-scrollbar shrink-0">
          <button
            type="button"
            onClick={() => setTab('acroform')}
            className={`flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold transition ${
              tab === 'acroform'
                ? 'bg-[var(--k-accent)] text-black shadow'
                : 'text-white/75 hover:bg-white/10'
            }`}
          >
            <FormInput className="h-3.5 w-3.5" />
            Créateur AcroForm ({allFormFields.length})
          </button>
          <button
            type="button"
            onClick={() => setTab('multi-signer')}
            className={`flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold transition ${
              tab === 'multi-signer'
                ? 'bg-[var(--k-accent)] text-black shadow'
                : 'text-white/75 hover:bg-white/10'
            }`}
          >
            <Users className="h-3.5 w-3.5" />
            Préparation Multi-Signataires
          </button>
          <button
            type="button"
            onClick={() => setTab('consolidate')}
            className={`flex items-center gap-1.5 rounded-xl px-3.5 py-2 text-xs font-semibold transition ${
              tab === 'consolidate'
                ? 'bg-[var(--k-accent)] text-black shadow'
                : 'text-white/75 hover:bg-white/10'
            }`}
          >
            <GitMerge className="h-3.5 w-3.5" />
            Consolider Copies Signées
          </button>
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-6">
          {tab === 'acroform' && (
            <div className="space-y-5">
              <div className="rounded-xl border border-sky-400/30 bg-sky-500/10 p-4 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="text-sm font-bold">Tracer des champs AcroForm à la souris</h3>
                  <p className="text-xs text-white/70">
                    Dessinez directement des zones remplissables sur la page PDF. Lors de l’export (sans aplatissement), elles deviennent de vrais champs PDF interactifs compatibles Adobe, Chrome, Edge et Aperçu macOS.
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={insertClientContactTemplate}
                    className="k-btn py-2 px-3 text-xs flex items-center gap-1.5"
                  >
                    <Sparkles className="h-3.5 w-3.5 text-[var(--k-accent)]" />
                    Bloc Coordonnées Complet
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      onActivateTool('form-field');
                      onNotify('📋 Outil Champ PDF actif : glissez sur la page pour dessiner un champ remplissable !');
                      onClose();
                    }}
                    className="k-btn k-btn--primary py-2 px-4 text-xs font-bold"
                  >
                    Tracer sur la page
                  </button>
                </div>
              </div>

              <div>
                <div className="text-xs font-semibold uppercase tracking-wider text-white/55 mb-2.5">
                  Ajouter un champ en 1 clic sur la page active
                </div>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                  <button
                    type="button"
                    onClick={() => addQuickAcroField('text', 'texte', 'Saisir votre texte…')}
                    className="flex items-center gap-2.5 rounded-xl border border-white/12 bg-white/[0.04] hover:bg-white/[0.08] p-3 text-left transition"
                  >
                    <FormInput className="h-4 w-4 text-sky-300 shrink-0" />
                    <div>
                      <div className="text-xs font-bold">Zone de Texte</div>
                      <div className="text-[10.5px] text-white/55">Nom, société, e-mail…</div>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => addQuickAcroField('multiline', 'commentaire', 'Observations détaillées…')}
                    className="flex items-center gap-2.5 rounded-xl border border-white/12 bg-white/[0.04] hover:bg-white/[0.08] p-3 text-left transition"
                  >
                    <AlignLeft className="h-4 w-4 text-emerald-300 shrink-0" />
                    <div>
                      <div className="text-xs font-bold">Paragraphe Multiligne</div>
                      <div className="text-[10.5px] text-white/55">Commentaires libres</div>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => addQuickAcroField('checkbox', 'case', '')}
                    className="flex items-center gap-2.5 rounded-xl border border-white/12 bg-white/[0.04] hover:bg-white/[0.08] p-3 text-left transition"
                  >
                    <CheckSquare className="h-4 w-4 text-amber-300 shrink-0" />
                    <div>
                      <div className="text-xs font-bold">Case à cocher</div>
                      <div className="text-[10.5px] text-white/55">Option Oui / Non</div>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => addQuickAcroField('dropdown', 'liste', 'Choisir…')}
                    className="flex items-center gap-2.5 rounded-xl border border-white/12 bg-white/[0.04] hover:bg-white/[0.08] p-3 text-left transition"
                  >
                    <ListFilter className="h-4 w-4 text-violet-300 shrink-0" />
                    <div>
                      <div className="text-xs font-bold">Liste déroulante</div>
                      <div className="text-[10.5px] text-white/55">Menu de choix</div>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => addQuickAcroField('date', 'date', 'JJ/MM/AAAA')}
                    className="flex items-center gap-2.5 rounded-xl border border-white/12 bg-white/[0.04] hover:bg-white/[0.08] p-3 text-left transition"
                  >
                    <Calendar className="h-4 w-4 text-rose-300 shrink-0" />
                    <div>
                      <div className="text-xs font-bold">Champ Date</div>
                      <div className="text-[10.5px] text-white/55">Format JJ/MM/AAAA</div>
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => addQuickAcroField('signature', 'signature', 'Signer ici')}
                    className="flex items-center gap-2.5 rounded-xl border border-white/12 bg-white/[0.04] hover:bg-white/[0.08] p-3 text-left transition"
                  >
                    <PenTool className="h-4 w-4 text-[var(--k-accent)] shrink-0" />
                    <div>
                      <div className="text-xs font-bold">Zone Signature</div>
                      <div className="text-[10.5px] text-white/55">Cadre X Signer ici</div>
                    </div>
                  </button>
                </div>
              </div>

              {/* Placed fields inventory */}
              <div>
                <div className="flex items-center justify-between mb-2">
                  <span className="text-xs font-semibold uppercase tracking-wider text-white/55">
                    Champs interactifs placés dans le document ({allFormFields.length})
                  </span>
                  {allFormFields.length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onTriggerExportModal();
                      }}
                      className="text-xs font-semibold text-[var(--k-accent)] hover:underline"
                    >
                      Exporter le formulaire PDF remplissable →
                    </button>
                  )}
                </div>

                {allFormFields.length === 0 ? (
                  <div className="rounded-xl border border-dashed border-white/12 p-5 text-center text-xs text-white/50">
                    Aucun champ AcroForm placé pour l’instant. Cliquez sur l’un des boutons ci-dessus pour commencer.
                  </div>
                ) : (
                  <div className="space-y-1.5 max-h-44 overflow-y-auto pr-1">
                    {allFormFields.map(({ pageIndex, pageId, ann }) => (
                      <div
                        key={ann.id}
                        className="flex items-center justify-between rounded-lg border border-white/10 bg-white/[0.03] px-3 py-1.5 text-xs"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="rounded bg-blue-500/20 px-1.5 py-0.5 text-[10px] font-mono text-blue-200">
                            P.{pageIndex + 1}
                          </span>
                          <span className="font-mono font-semibold text-white truncate">
                            {ann.formFieldName || 'champ'}
                          </span>
                          <span className="text-white/50 text-[11px]">
                            ({ann.formFieldType || 'text'})
                          </span>
                          {ann.signerRoleLabel && (
                            <span
                              style={{ backgroundColor: ann.signerColor || '#2563eb' }}
                              className="rounded px-1.5 py-0.2 text-[9.5px] font-bold text-white"
                            >
                              {ann.signerRoleLabel}
                            </span>
                          )}
                        </div>
                        <button
                          type="button"
                          onClick={() => onDeleteAnnotationFromPage(pageId, ann.id)}
                          className="p-1 text-rose-400 hover:bg-rose-500/20 rounded"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {tab === 'multi-signer' && (
            <div className="grid grid-cols-1 md:grid-cols-12 gap-5">
              {/* Left: Signer roster */}
              <div className="md:col-span-5 space-y-3">
                <div className="text-xs font-semibold uppercase tracking-wider text-white/60">
                  1. Signataires du dossier
                </div>
                <div className="space-y-2">
                  {signers.map((s) => (
                    <button
                      key={s.id}
                      type="button"
                      onClick={() => setActiveSignerId(s.id)}
                      className={`w-full flex items-center justify-between rounded-xl px-3 py-2.5 border text-left transition ${
                        activeSignerId === s.id
                          ? 'border-white/40 bg-white/12 shadow'
                          : 'border-white/10 bg-white/[0.03] hover:bg-white/[0.06]'
                      }`}
                    >
                      <div className="flex items-center gap-2.5">
                        <span
                          style={{ backgroundColor: s.color }}
                          className="h-3.5 w-3.5 rounded-full shrink-0"
                        />
                        <span className="text-xs font-semibold">{s.label}</span>
                      </div>
                      {activeSignerId === s.id && (
                        <span className="text-[10px] font-bold text-[var(--k-accent)]">Actif</span>
                      )}
                    </button>
                  ))}
                </div>

                <div className="flex items-center gap-2 pt-1">
                  <input
                    type="text"
                    value={newSignerName}
                    onChange={(e) => setNewSignerName(e.target.value)}
                    placeholder="Ajouter un signataire (ex: Garant)…"
                    className="flex-1 rounded-lg bg-black/40 border border-white/15 px-2.5 py-1.5 text-xs text-white"
                  />
                  <button
                    type="button"
                    onClick={() => {
                      if (!newSignerName.trim()) return;
                      const palette = ['#d97706', '#e11d48', '#0891b2', '#4f46e5'];
                      const nextId = `s${Date.now()}`;
                      setSigners((prev) => [
                        ...prev,
                        {
                          id: nextId,
                          label: newSignerName.trim(),
                          color: palette[prev.length % palette.length],
                        },
                      ]);
                      setActiveSignerId(nextId);
                      setNewSignerName('');
                    }}
                    className="k-btn py-1.5 px-2.5 text-xs"
                  >
                    <Plus className="h-3.5 w-3.5" />
                  </button>
                </div>
              </div>

              {/* Right: Quick callouts for selected signer */}
              <div className="md:col-span-7 space-y-3">
                <div className="text-xs font-semibold uppercase tracking-wider text-white/60">
                  2. Déposer les balises pour « {activeSigner?.label} »
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  <button
                    type="button"
                    onClick={() => placeSignerBlock('signature-box')}
                    className="rounded-xl border border-white/12 bg-white/[0.04] hover:bg-white/[0.09] p-3.5 text-left transition"
                  >
                    <div className="text-xs font-bold flex items-center gap-1.5 mb-1">
                      <span
                        style={{ backgroundColor: activeSigner?.color }}
                        className="h-2.5 w-2.5 rounded-full"
                      />
                      ✍️ Cartouche « Signer ici »
                    </div>
                    <p className="text-[11px] text-white/60">
                      Ajoute un encadré codé par couleur sur la page active pour ce signataire.
                    </p>
                  </button>

                  <button
                    type="button"
                    onClick={() => placeSignerBlock('paraphe-all')}
                    className="rounded-xl border border-white/12 bg-white/[0.04] hover:bg-white/[0.09] p-3.5 text-left transition"
                  >
                    <div className="text-xs font-bold flex items-center gap-1.5 mb-1">
                      <span
                        style={{ backgroundColor: activeSigner?.color }}
                        className="h-2.5 w-2.5 rounded-full"
                      />
                      🅿️ Cases Paraphe (toutes pages)
                    </div>
                    <p className="text-[11px] text-white/60">
                      Réserve un emplacement de paraphe en bas de chaque page sans chevaucher les autres signataires.
                    </p>
                  </button>

                  <button
                    type="button"
                    onClick={() => placeSignerBlock('date-field')}
                    className="rounded-xl border border-white/12 bg-white/[0.04] hover:bg-white/[0.09] p-3.5 text-left transition"
                  >
                    <div className="text-xs font-bold flex items-center gap-1.5 mb-1">
                      📅 Champ Date & Lieu
                    </div>
                    <p className="text-[11px] text-white/60">
                      Champ AcroForm interactif attribué à ce signataire.
                    </p>
                  </button>

                  <button
                    type="button"
                    onClick={() => placeSignerBlock('approval-check')}
                    className="rounded-xl border border-white/12 bg-white/[0.04] hover:bg-white/[0.09] p-3.5 text-left transition"
                  >
                    <div className="text-xs font-bold flex items-center gap-1.5 mb-1">
                      ☑️ Case « Bon pour accord »
                    </div>
                    <p className="text-[11px] text-white/60">
                      Case à cocher accompagnée du nom du signataire.
                    </p>
                  </button>
                </div>
              </div>
            </div>
          )}

          {tab === 'consolidate' && (
            <div className="space-y-4">
              <div className="rounded-xl border border-emerald-400/30 bg-emerald-500/10 p-4">
                <h3 className="text-sm font-bold text-emerald-200 mb-1">
                  Consolidation Locale de Copies Signées Séparément
                </h3>
                <p className="text-xs text-white/75 leading-relaxed">
                  Deux parties vous ont renvoyé chacune leur propre exemplaire PDF signé du même contrat ? Importez les 2 (ou plus) fichiers ci-dessous : Kaona Files isole automatiquement les signatures/paraphes/tampons de chaque partie, les réunit sur un exemplaire unique et génère un <strong>Certificat de Consolidation SHA-256</strong> en annexe.
                </p>
              </div>

              <label className="flex flex-col items-center justify-center rounded-2xl border-2 border-dashed border-white/20 hover:border-[var(--k-accent)] bg-white/[0.02] hover:bg-white/[0.05] p-6 cursor-pointer transition">
                <Upload className="h-7 w-7 text-[var(--k-accent)] mb-2" />
                <span className="text-xs font-bold">
                  Sélectionner 2 copies PDF signées ou plus
                </span>
                <span className="text-[11px] text-white/50 mt-0.5">
                  Traitement 100 % hors-ligne sur votre machine
                </span>
                <input
                  type="file"
                  accept=".pdf"
                  multiple
                  className="hidden"
                  onChange={(e) => {
                    const list = Array.from(e.target.files || []);
                    if (list.length > 0) {
                      setSignedFiles((prev) => [...prev, ...list]);
                    }
                    e.target.value = '';
                  }}
                />
              </label>

              {signedFiles.length > 0 && (
                <div className="space-y-2">
                  <div className="flex items-center justify-between text-xs text-white/60">
                    <span>{signedFiles.length} exemplaire(s) prêt(s) à fusionner :</span>
                    <button
                      type="button"
                      onClick={() => setSignedFiles([])}
                      className="text-rose-300 hover:underline text-[11px]"
                    >
                      Vider la liste
                    </button>
                  </div>

                  <div className="space-y-1.5 max-h-36 overflow-y-auto">
                    {signedFiles.map((f, idx) => (
                      <div
                        key={`${f.name}_${idx}`}
                        className="flex items-center justify-between rounded-lg border border-white/10 bg-white/[0.04] px-3 py-1.5 text-xs"
                      >
                        <span className="truncate">
                          <strong>Copie #{idx + 1} :</strong> {f.name}
                        </span>
                        <button
                          type="button"
                          onClick={() =>
                            setSignedFiles((prev) => prev.filter((_, i) => i !== idx))
                          }
                          className="text-rose-400 hover:bg-rose-500/20 p-1 rounded"
                        >
                          <Trash2 className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    ))}
                  </div>

                  <div className="flex flex-wrap items-center justify-end gap-2 pt-2">
                    <button
                      type="button"
                      disabled={isConsolidating || signedFiles.length < 2}
                      onClick={() => handleConsolidateCopies(false)}
                      className="k-btn py-2 px-4 text-xs flex items-center gap-1.5"
                    >
                      <Download className="h-3.5 w-3.5" />
                      Télécharger le PDF consolidé
                    </button>
                    <button
                      type="button"
                      disabled={isConsolidating || signedFiles.length < 2}
                      onClick={() => handleConsolidateCopies(true)}
                      className="k-btn k-btn--primary py-2 px-4 text-xs font-bold flex items-center gap-1.5"
                    >
                      <GitMerge className="h-3.5 w-3.5" />
                      {isConsolidating
                        ? 'Fusion des encres & SHA-256…'
                        : 'Consolider & Ouvrir dans Kaona Files'}
                    </button>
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
