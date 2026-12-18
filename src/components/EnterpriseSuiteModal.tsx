import React, { useRef, useState } from 'react';
import {
  X,
  ShieldCheck,
  FileCheck2,
  Scale,
  Check,
  Copy,
  Sparkles,
  Download,
  QrCode,
  Lock,
  CheckSquare,
  FileSpreadsheet,
  Award,
  AlertCircle,
  KeyRound,
  Upload,
  BadgeCheck,
  Loader2,
} from 'lucide-react';
import type {
  CryptoSealConfig,
  DigitalSignatureEntry,
  DocumentSignatureVerification,
  LegalHeaderFooterConfig,
  PdfFormFieldItem,
  SignatureCheckStatus,
} from '../types/pdf';
import { formatBytes } from '../utils/pdfEngine';
import {
  generateLocalPadesCertificateKeystore,
  loadPkcs12Credentials,
  type LoadedPadesCredentials,
  type SignPdfPadesOptions,
} from '../utils/pdfPadesSigner';
import { KaonaSelect } from './KaonaSelect';
import { useI18n } from '../i18n/I18nContext';
import { getKaonaMotion } from '../utils/kaonaKit';

function downloadBytes(bytes: Uint8Array, fileName: string, mimeType: string): void {
  const buf = new ArrayBuffer(bytes.byteLength);
  new Uint8Array(buf).set(bytes);
  const blob = new Blob([buf], { type: mimeType });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  a.click();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

export type EnterpriseTab = 'crypto-seal' | 'forms' | 'legal-bates';

// Présentation des états de vérification : vert UNIQUEMENT quand l'intégrité a été recalculée.
const SIGNATURE_STATUS_UI: Record<
  SignatureCheckStatus,
  { label: string; card: string; badge: string; title: string }
> = {
  'integrity-ok': {
    label: 'Intégrité vérifiée — émetteur non vérifié (aucun magasin de confiance)',
    card: 'border-emerald-500/30',
    badge: 'bg-emerald-500/20 text-emerald-300',
    title: 'text-emerald-300',
  },
  'revision-ok': {
    label: 'Version signée intacte — le document a été complété après cette signature',
    card: 'border-amber-500/40',
    badge: 'bg-amber-500/20 text-amber-200',
    title: 'text-amber-200',
  },
  modified: {
    label: 'Document modifié après signature',
    card: 'border-red-500/45',
    badge: 'bg-red-500/20 text-red-300',
    title: 'text-red-300',
  },
  unreadable: {
    label: 'Signature illisible ou format non pris en charge',
    card: 'border-white/15',
    badge: 'bg-white/10 text-slate-300',
    title: 'text-slate-300',
  },
  'seal-unverified': {
    label: 'Sceau Kaona détecté, non vérifié',
    card: 'border-white/15',
    badge: 'bg-white/10 text-slate-300',
    title: 'text-slate-300',
  },
};

function summarizeSignatures(signatures: DigitalSignatureEntry[]): {
  tone: 'ok' | 'bad' | 'neutral' | 'none';
  title: string;
} {
  if (signatures.length === 0) {
    return { tone: 'none', title: 'Aucune signature détectée — Prêt pour scellement Kaona SHA-256' };
  }
  if (signatures.some((s) => s.status === 'modified')) {
    return { tone: 'bad', title: 'Document modifié après signature' };
  }
  if (signatures.every((s) => s.status === 'integrity-ok')) {
    return {
      tone: 'ok',
      title: `${signatures.length} signature(s) : intégrité vérifiée — émetteur non vérifié`,
    };
  }
  // Several signers: earlier signatures cover earlier revisions, the last one covers the whole file.
  if (
    signatures.every((s) => s.status === 'integrity-ok' || s.status === 'revision-ok') &&
    signatures.some((s) => s.status === 'integrity-ok')
  ) {
    return {
      tone: 'ok',
      title: `${signatures.length} signature(s) : versions signées intactes, la dernière couvre tout le document — émetteurs non vérifiés`,
    };
  }
  if (signatures.some((s) => s.status === 'revision-ok')) {
    return {
      tone: 'neutral',
      title: 'Document complété après la dernière signature : l’ajout n’est couvert par aucune signature',
    };
  }
  return { tone: 'neutral', title: `${signatures.length} signature(s) détectée(s), non vérifiée(s)` };
}

interface EnterpriseSuiteModalProps {
  isOpen: boolean;
  initialTab: EnterpriseTab;
  docTitle: string;
  verification: DocumentSignatureVerification | null;
  formFields: PdfFormFieldItem[];
  cryptoSeal: CryptoSealConfig;
  legalBates: LegalHeaderFooterConfig;
  onClose: () => void;
  onUpdateCryptoSeal: (next: CryptoSealConfig) => void;
  onPlaceVisualCryptoSealOnPage: () => void;
  onExportCryptographicallySealedPdf: () => void;
  onSignWorkspaceWithPades?: (
    options: SignPdfPadesOptions,
    action: 'download' | 'open'
  ) => Promise<void>;
  onApplyFormFields: (updatedFields: PdfFormFieldItem[], flatten: boolean) => void;
  onUpdateLegalBates: (next: LegalHeaderFooterConfig) => void;
  onExportWithLegalBatesNow: () => void;
}

export const EnterpriseSuiteModal: React.FC<EnterpriseSuiteModalProps> = ({
  isOpen,
  initialTab,
  docTitle,
  verification,
  formFields,
  cryptoSeal,
  legalBates,
  onClose,
  onUpdateCryptoSeal,
  onPlaceVisualCryptoSealOnPage,
  onExportCryptographicallySealedPdf,
  onSignWorkspaceWithPades,
  onApplyFormFields,
  onUpdateLegalBates,
  onExportWithLegalBatesNow,
}) => {
  const [tab, setTab] = useState<EnterpriseTab>(initialTab);
  const [localFields, setLocalFields] = useState<PdfFormFieldItem[]>(formFields);
  const [copiedHash, setCopiedHash] = useState(false);

  // PAdES PKCS#12 (.p12 / .pfx) state
  const p12InputRef = useRef<HTMLInputElement | null>(null);
  const [pendingP12Bytes, setPendingP12Bytes] = useState<Uint8Array | null>(null);
  const [pendingP12Name, setPendingP12Name] = useState<string>('');
  const [p12Password, setP12Password] = useState<string>('');
  const [loadedPades, setLoadedPades] = useState<LoadedPadesCredentials | null>(null);
  const [generatedKeystoreBackup, setGeneratedKeystoreBackup] = useState<{
    p12Bytes: Uint8Array;
    cerBytes: Uint8Array;
    slug: string;
  } | null>(null);
  const [padesTargetPage, setPadesTargetPage] = useState<'last' | 'first'>('last');
  const [padesWidgetPos, setPadesWidgetPos] = useState<'bottom-right' | 'bottom-left' | 'top-right'>('bottom-right');
  const [padesShowVisual, setPadesShowVisual] = useState<boolean>(true);
  const [padesBusy, setPadesBusy] = useState<boolean>(false);
  const { t } = useI18n();
  const [padesStatusMsg, setPadesStatusMsg] = useState<{ type: 'ok' | 'err'; text: string } | null>(null);

  const handleImportP12File = async (file: File) => {
    try {
      const ab = await file.arrayBuffer();
      const bytes = new Uint8Array(ab);
      setPendingP12Bytes(bytes);
      setPendingP12Name(file.name);
      setPadesStatusMsg(null);
      try {
        const creds = loadPkcs12Credentials(bytes, p12Password);
        setLoadedPades(creds);
        setPadesStatusMsg({
          type: 'ok',
          text: `Certificat X.509 déverrouillé : ${creds.info.commonName}`,
        });
      } catch {
        setLoadedPades(null);
        setPadesStatusMsg({
          type: 'err',
          text: `Fichier ${file.name} chargé — saisissez son mot de passe puis cliquez sur Déverrouiller.`,
        });
      }
    } catch (err: any) {
      setPadesStatusMsg({
        type: 'err',
        text: err?.message || 'Impossible de lire le fichier .p12 / .pfx.',
      });
    }
  };

  const handleUnlockPendingP12 = () => {
    if (!pendingP12Bytes) return;
    try {
      const creds = loadPkcs12Credentials(pendingP12Bytes, p12Password);
      setLoadedPades(creds);
      setPadesStatusMsg({
        type: 'ok',
        text: `Certificat X.509 actif : ${creds.info.commonName} (${creds.info.issuerCommonName})`,
      });
    } catch (err: any) {
      setLoadedPades(null);
      setPadesStatusMsg({
        type: 'err',
        text: 'Mot de passe .p12 incorrect ou format PKCS#12 non reconnu.',
      });
    }
  };

  const handleGenerateLocalCert = async () => {
    setPadesBusy(true);
    setPadesStatusMsg(null);
    try {
      const cn = cryptoSeal.signerFullName.trim() || 'Signataire Certifié';
      let pwd = p12Password.trim();
      if (!pwd) {
        const alphabet = 'ABCDEFGHJKLMNPQRSTUVWXYZabcdefghijkmnopqrstuvwxyz23456789!@#';
        const rand = new Uint8Array(14);
        crypto.getRandomValues(rand);
        pwd = Array.from(rand, (b) => alphabet[b % alphabet.length]).join('');
        setP12Password(pwd);
      }
      const generated = await generateLocalPadesCertificateKeystore({
        commonName: cn,
        organization: cryptoSeal.signerOrganization.trim() || undefined,
        email: cryptoSeal.signerEmail.trim() || undefined,
        country: 'FR',
        password: pwd,
        validityYears: 5,
      });
      setLoadedPades(generated.credentials);
      const slug = cn
        .toLowerCase()
        .replace(/[^a-z0-9]+/g, '-')
        .replace(/^-|-$/g, '') || 'kaona-cert';
      setGeneratedKeystoreBackup({
        p12Bytes: generated.p12Bytes,
        cerBytes: generated.cerBytes,
        slug,
      });
      setPadesStatusMsg({
        type: 'ok',
        text: `Certificat RSA-2048 X.509 (5 ans) généré pour « ${cn} ». Prêt à signer (signature PDF PKCS#7 détachée, sans horodatage).`,
      });
    } catch (err: any) {
      setPadesStatusMsg({
        type: 'err',
        text: err?.message || 'Erreur lors de la génération RSA-2048.',
      });
    } finally {
      setPadesBusy(false);
    }
  };

  const handleInstallOsTrustCert = async () => {
    const cerBytes = loadedPades?.info.cerDerBytes || generatedKeystoreBackup?.cerBytes;
    if (!cerBytes || !loadedPades) return;
    if (window.kaonaDesktop?.installTrustedCertificate) {
      setPadesBusy(true);
      try {
        const res = await window.kaonaDesktop.installTrustedCertificate({
          cerBytes,
          commonName: loadedPades.info.commonName,
        });
        if (res.ok || res.installed) {
          setPadesStatusMsg({
            type: 'ok',
            text:
              res.message ||
              'Certificat approuvé dans le Magasin OS ! Activez la synchronisation des certificats Windows/macOS dans Adobe Acrobat pour le bandeau vert.',
          });
        } else {
          setPadesStatusMsg({
            type: 'err',
            text: res.error || 'Installation annulée.',
          });
        }
      } finally {
        setPadesBusy(false);
      }
    } else {
      downloadBytes(cerBytes, `${loadedPades.info.commonName.replace(/\s+/g, '_')}.cer`, 'application/x-x509-ca-cert');
    }
  };

  const handleTriggerPadesSign = async (action: 'download' | 'open', btn?: HTMLElement | null) => {
    if (!loadedPades || !onSignWorkspaceWithPades) return;
    if (btn?.dataset.kaonaBusy) return;
    setPadesBusy(true);
    setPadesStatusMsg(null);
    const c = btn ? getKaonaMotion()?.confirm?.(btn, { label: t('motion.working'), sound: true }) ?? null : null;
    try {
      await onSignWorkspaceWithPades(
        {
          credentials: loadedPades,
          reason: cryptoSeal.reason || 'Document signé et certifié conforme',
          location: cryptoSeal.location || 'France',
          contactInfo: cryptoSeal.signerEmail || undefined,
          targetPage: padesTargetPage,
          showVisualWidget: padesShowVisual,
          widgetPosition: padesWidgetPos,
        },
        action
      );
      if (c) {
        // Let the drawn check show before the panel closes
        c.done(t('motion.signed'));
        window.setTimeout(onClose, 900);
      } else {
        onClose();
      }
    } catch (err: any) {
      c?.fail(t('motion.failed'));
      setPadesStatusMsg({
        type: 'err',
        text: err?.message || 'Échec lors de la signature du PDF.',
      });
    } finally {
      setPadesBusy(false);
    }
  };

  React.useEffect(() => {
    setTab(initialTab);
  }, [initialTab, isOpen]);

  React.useEffect(() => {
    setLocalFields(formFields);
  }, [formFields, isOpen]);

  if (!isOpen) return null;

  const signatureSummary = summarizeSignatures(verification?.signatures ?? []);

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-md p-4">
      <div className="k-glass-modal w-full max-w-3xl overflow-hidden flex flex-col max-h-[90vh]">
        {/* Header */}
        <div className="flex items-start justify-between gap-3 border-b border-white/10 px-4 sm:px-6 py-3.5 sm:py-4 shrink-0">
          <div className="flex items-center gap-2.5 min-w-0">
            <ShieldCheck className="h-5 w-5 text-[var(--k-accent)] shrink-0" />
            <div className="min-w-0">
              <h2 className="text-base font-bold text-white">
                Signatures, Formulaires &amp; Juridique
              </h2>
              <p className="text-[11px] text-[var(--k-muted)]">
                Vérification des signatures PDF, empreinte SHA-256, formulaires Cerfa &amp; numérotation Bates
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="rounded-lg p-1.5 text-slate-400 hover:bg-white/10 hover:text-white transition shrink-0"
          >
            <X className="h-5 w-5" />
          </button>
        </div>

        {/* Navigation Tabs */}
        <div className="flex border-b border-white/10 bg-black/30 px-4 pt-2 gap-1.5 overflow-x-auto no-scrollbar shrink-0">
          {[
            {
              id: 'crypto-seal',
              label: 'Vérification des signatures & empreinte SHA-256',
              icon: ShieldCheck,
              badge: verification?.isSigned ? `${verification.signatures.length} sign.` : 'SHA-256',
            },
            {
              id: 'forms',
              label: 'Formulaires Interactifs (Cerfa / AcroForm)',
              icon: FileSpreadsheet,
              badge: localFields.length > 0 ? `${localFields.length}` : undefined,
            },
            {
              id: 'legal-bates',
              label: 'En-têtes, Pieds de page & Bates',
              icon: Scale,
              badge: legalBates.enabled || legalBates.batesEnabled ? 'Actif' : undefined,
            },
          ].map((t) => {
            const Icon = t.icon;
            const active = tab === t.id;
            return (
              <button
                key={t.id}
                type="button"
                onClick={() => setTab(t.id as EnterpriseTab)}
                className={`flex items-center gap-2 rounded-t-xl px-4 py-2.5 text-xs font-semibold transition ${
                  active
                    ? 'bg-white/10 text-[var(--k-accent)] border-b-2 border-[var(--k-accent)]'
                    : 'text-slate-400 hover:text-slate-200'
                }`}
              >
                <Icon className="h-4 w-4" />
                <span>{t.label}</span>
                {t.badge && (
                  <span className="rounded-full bg-[var(--k-accent)]/20 text-[var(--k-accent)] px-2 py-0.5 text-[10px]">
                    {t.badge}
                  </span>
                )}
              </button>
            );
          })}
        </div>

        {/* Body */}
        <div className="p-6 overflow-y-auto space-y-5">
          {/* TAB 1: OFFICIAL SIGNATURE VERIFIER & CRYPTOGRAPHIC SHA-256 SEAL */}
          {tab === 'crypto-seal' && (
            <div className="space-y-5">
              {/* Carte d'état de la vérification (couleur dictée par le résultat réel du calcul) */}
              <div
                className={`rounded-2xl border p-4 ${
                  signatureSummary.tone === 'ok'
                    ? 'border-emerald-500/40 bg-emerald-500/10'
                    : signatureSummary.tone === 'bad'
                    ? 'border-red-500/45 bg-red-500/10'
                    : signatureSummary.tone === 'neutral'
                    ? 'border-white/15 bg-white/[0.04]'
                    : 'border-white/12 bg-black/30'
                }`}
              >
                <div className="flex flex-wrap items-center justify-between gap-3 mb-3">
                  <div className="flex items-center gap-2.5">
                    {signatureSummary.tone === 'ok' ? (
                      <div className="h-9 w-9 rounded-xl bg-emerald-500/20 border border-emerald-400/40 flex items-center justify-center text-emerald-300">
                        <ShieldCheck className="h-5 w-5" />
                      </div>
                    ) : signatureSummary.tone === 'bad' ? (
                      <div className="h-9 w-9 rounded-xl bg-red-500/20 border border-red-400/40 flex items-center justify-center text-red-300">
                        <AlertCircle className="h-5 w-5" />
                      </div>
                    ) : signatureSummary.tone === 'neutral' ? (
                      <div className="h-9 w-9 rounded-xl bg-white/8 border border-white/15 flex items-center justify-center text-slate-300">
                        <AlertCircle className="h-5 w-5" />
                      </div>
                    ) : (
                      <div className="h-9 w-9 rounded-xl bg-white/8 border border-white/15 flex items-center justify-center text-[var(--k-accent)]">
                        <Award className="h-5 w-5" />
                      </div>
                    )}
                    <div>
                      <div className="text-xs font-bold text-white flex items-center gap-2">
                        {signatureSummary.title}
                      </div>
                      <div className="text-[11px] text-slate-400">
                        Document : <span className="text-slate-200 font-medium">{docTitle}</span> •{' '}
                        {verification ? formatBytes(verification.fileSizeBytes) : ''} • Contrôlé à{' '}
                        {verification?.verifiedAt || 'l’instant'}
                      </div>
                    </div>
                  </div>

                  {verification?.sha256Hex && (
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard.writeText(verification.sha256Hex);
                        setCopiedHash(true);
                        setTimeout(() => setCopiedHash(false), 2000);
                      }}
                      className="k-btn py-1.5 px-3 text-[11px]"
                      title="Copier l'empreinte cryptographique SHA-256 du fichier"
                    >
                      {copiedHash ? (
                        <>
                          <Check className="h-3.5 w-3.5 text-emerald-400" />
                          SHA-256 copié
                        </>
                      ) : (
                        <>
                          <Copy className="h-3.5 w-3.5 text-[var(--k-accent)]" />
                          Copier SHA-256
                        </>
                      )}
                    </button>
                  )}
                </div>

                {/* SHA-256 Fingerprint Bar */}
                {verification?.sha256Hex && (
                  <div className="rounded-xl bg-black/45 border border-white/8 px-3 py-2 flex items-center justify-between gap-2 text-[11px] font-mono">
                    <span className="text-slate-400 shrink-0">Empreinte SHA-256 :</span>
                    <span className="text-[var(--k-accent)] truncate select-all">
                      {verification.sha256Hex.toUpperCase()}
                    </span>
                  </div>
                )}

                {/* Detected Signatures List */}
                {verification && verification.signatures.length > 0 && (
                  <div className="mt-3 space-y-2">
                    {verification.signatures.map((sig) => {
                      const ui = SIGNATURE_STATUS_UI[sig.status];
                      const declared = [
                        sig.declaredName && `nom « ${sig.declaredName} »`,
                        sig.declaredReason && `motif « ${sig.declaredReason} »`,
                        sig.declaredLocation && `lieu « ${sig.declaredLocation} »`,
                        sig.declaredDate && `date ${sig.declaredDate}`,
                      ].filter(Boolean);
                      return (
                        <div
                          key={sig.id}
                          className={`rounded-xl bg-black/40 border ${ui.card} p-3 text-xs space-y-1`}
                        >
                          <div className="flex flex-wrap items-center justify-between gap-2">
                            <span className={`font-bold ${ui.title} flex items-center gap-1.5`}>
                              {sig.status === 'integrity-ok' ? (
                                <Check className="h-4 w-4" />
                              ) : (
                                <AlertCircle className="h-4 w-4" />
                              )}
                              {sig.kind === 'kaona-seal'
                                ? 'Sceau Kaona (marqueur texte)'
                                : sig.certificateSubject
                                ? `Nom inscrit dans le certificat (non vérifié) : ${sig.certificateSubject}`
                                : 'Certificat non lisible'}
                            </span>
                            <span className={`rounded-full ${ui.badge} px-2.5 py-0.5 text-[10px] font-semibold`}>
                              {ui.label}
                            </span>
                          </div>
                          {sig.certificateIssuer && (
                            <div className="text-[11px] text-slate-300">
                              <strong>Émis par (non vérifié) :</strong> {sig.certificateIssuer}
                            </div>
                          )}
                          <div className="text-[11px] text-slate-400">{sig.statusDetail}</div>
                          {declared.length > 0 && (
                            <div className="text-[11px] text-slate-400">
                              <strong>Déclaré dans le fichier (non vérifié) :</strong> {declared.join(' • ')}
                            </div>
                          )}
                          <div className="flex flex-wrap gap-x-4 gap-y-1 text-[11px] text-slate-500">
                            <span>
                              <strong>Format :</strong> {sig.subFilter}
                            </span>
                            {sig.digestAlgorithm && (
                              <span>
                                <strong>Condensat :</strong> {sig.digestAlgorithm}
                              </span>
                            )}
                            {sig.certificateFingerprint && (
                              <span className="font-mono" title={sig.certificateFingerprint}>
                                <strong className="font-sans">Empreinte du certificat :</strong>{' '}
                                {sig.certificateFingerprint.slice(0, 16)}…
                              </span>
                            )}
                          </div>
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>

              {/* SIGNATURE PDF PKCS#7 DÉTACHÉE (.P12 / .PFX), SANS HORODATAGE */}
              <div className="rounded-2xl border border-emerald-500/35 bg-emerald-500/[0.06] p-5 space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-3">
                  <div>
                    <h3 className="text-sm font-bold text-white flex items-center gap-2">
                      <BadgeCheck className="h-4 w-4 text-emerald-400" />
                      Signature PDF PKCS#7 détachée, sans horodatage (.p12 / .pfx)
                    </h3>
                    <p className="text-xs text-slate-300 mt-0.5">
                      Ajoute une signature <code>/adbe.pkcs7.detached</code> (condensat SHA-256 du ByteRange, clé RSA), sans horodatage : ce n’est pas une signature PAdES. Importez votre certificat .p12 / .pfx ou générez un certificat X.509 local auto-signé.
                    </p>
                  </div>
                  <input
                    ref={p12InputRef}
                    type="file"
                    accept=".p12,.pfx,application/x-pkcs12"
                    className="hidden"
                    onChange={(e) => {
                      const f = e.target.files?.[0];
                      if (f) handleImportP12File(f);
                      e.target.value = '';
                    }}
                  />
                </div>

                {/* Keystore Toolbar: Import .p12 OR Generate 1-Click X.509 */}
                <div className="grid grid-cols-1 sm:grid-cols-12 gap-2.5 items-end">
                  <div className="sm:col-span-5">
                    <label className="block text-[11px] font-medium text-slate-300 mb-1">
                      Mot de passe du trousseau .p12 / .pfx
                    </label>
                    <div className="flex items-center gap-1.5">
                      <input
                        type="password"
                        value={p12Password}
                        onChange={(e) => setP12Password(e.target.value)}
                        placeholder="Mot de passe .p12..."
                        className="w-full rounded-xl border border-white/15 bg-black/50 px-3 py-2 text-xs text-white focus:border-emerald-400 focus:outline-none"
                      />
                      {pendingP12Bytes && (
                        <button
                          type="button"
                          onClick={handleUnlockPendingP12}
                          className="k-btn k-btn k-btn--icon--soft py-2 px-2.5 text-[11px] shrink-0"
                          title={`Déverrouiller ${pendingP12Name}`}
                        >
                          <KeyRound className="h-3.5 w-3.5 text-emerald-400" />
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="sm:col-span-4">
                    <button
                      type="button"
                      onClick={() => p12InputRef.current?.click()}
                      disabled={padesBusy}
                      className="w-full k-btn k-btn--soft py-2 px-3 text-xs font-semibold justify-center"
                    >
                      <Upload className="h-3.5 w-3.5 text-emerald-400" />
                      Importer .p12 / .pfx
                    </button>
                  </div>

                  <div className="sm:col-span-3">
                    <button
                      type="button"
                      onClick={handleGenerateLocalCert}
                      disabled={padesBusy}
                      className="w-full k-btn py-2 px-3 text-xs font-semibold justify-center border-emerald-400/40 bg-emerald-500/20 text-emerald-200 hover:bg-emerald-500/30"
                      title="Générer un certificat RSA-2048 X.509 v3 (5 ans) localement"
                    >
                      {padesBusy ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <KeyRound className="h-3.5 w-3.5" />
                      )}
                      Créer .p12 (1 clic)
                    </button>
                  </div>
                </div>

                {/* Status message */}
                {padesStatusMsg && (
                  <div
                    className={`rounded-xl px-3 py-2 text-xs border ${
                      padesStatusMsg.type === 'ok'
                        ? 'bg-emerald-500/15 border-emerald-400/40 text-emerald-200'
                        : 'bg-amber-500/15 border-amber-400/40 text-amber-200'
                    }`}
                  >
                    {padesStatusMsg.text}
                  </div>
                )}

                {/* Active Loaded Certificate Summary + Backup / OS Trust Store Actions */}
                {loadedPades && (
                  <div className="rounded-xl bg-black/45 border border-emerald-400/35 p-3.5 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-2">
                      <div>
                        <div className="text-xs font-bold text-emerald-300 flex items-center gap-1.5">
                          <Check className="h-4 w-4" />
                          Certificat X.509 Prêt : {loadedPades.info.commonName}
                          {loadedPades.info.organization ? ` (${loadedPades.info.organization})` : ''}
                        </div>
                        <div className="text-[11px] text-slate-400 mt-0.5">
                          Émetteur : {loadedPades.info.issuerCommonName} • Valide jusqu’au{' '}
                          {new Date(loadedPades.info.validToIso).toLocaleDateString('fr-FR')}
                        </div>
                      </div>

                      <div className="flex flex-wrap items-center gap-1.5">
                        {generatedKeystoreBackup && (
                          <button
                            type="button"
                            onClick={() =>
                              downloadBytes(
                                generatedKeystoreBackup.p12Bytes,
                                `${generatedKeystoreBackup.slug}.p12`,
                                'application/x-pkcs12'
                              )
                            }
                            className="k-btn py-1 px-2.5 text-[11px]"
                            title="Conserver votre fichier .p12 privé pour vos prochaines signatures"
                          >
                            <Download className="h-3 w-3 text-emerald-400" />
                            Sauver .p12
                          </button>
                        )}
                        <button
                          type="button"
                          onClick={() =>
                            downloadBytes(
                              loadedPades.info.cerDerBytes,
                              `${loadedPades.info.commonName.replace(/\s+/g, '_')}.cer`,
                              'application/x-x509-ca-cert'
                            )
                          }
                          className="k-btn py-1 px-2.5 text-[11px]"
                          title="Exporter la clé publique .cer à transmettre ou importer dans Acrobat"
                        >
                          <Download className="h-3 w-3 text-[var(--k-accent)]" />
                          Clé .cer
                        </button>
                        {loadedPades.info.isSelfSigned && (
                          <button
                            type="button"
                            onClick={handleInstallOsTrustCert}
                            disabled={padesBusy}
                            className="k-btn py-1 px-2.5 text-[11px] border-emerald-400/40 text-emerald-200"
                            title="Ajouter ce certificat aux Autorités Racines de confiance Windows / macOS pour afficher le bandeau vert dans Acrobat"
                          >
                            <BadgeCheck className="h-3.5 w-3.5 text-emerald-400" />
                            Approuver dans l’OS (signature reconnue)
                          </button>
                        )}
                      </div>
                    </div>

                    {/* Placement Options */}
                    <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5 pt-1 border-t border-white/10">
                      <div>
                        <label className="block text-[10.5px] text-slate-400 mb-1">
                          Page du cartouche de signature
                        </label>
                        <KaonaSelect
                          value={padesTargetPage}
                          onChange={(e) => setPadesTargetPage(e.target.value as 'last' | 'first')}
                          className="w-full rounded-lg border border-white/15 bg-black/60 px-2.5 py-1.5 text-xs text-white"
                        >
                          <option value="last">Dernière page du PDF</option>
                          <option value="first">Première page (Couverture)</option>
                        </KaonaSelect>
                      </div>
                      <div>
                        <label className="block text-[10.5px] text-slate-400 mb-1">
                          Emplacement du cartouche
                        </label>
                        <KaonaSelect
                          value={padesWidgetPos}
                          onChange={(e) =>
                            setPadesWidgetPos(
                              e.target.value as 'bottom-right' | 'bottom-left' | 'top-right'
                            )
                          }
                          className="w-full rounded-lg border border-white/15 bg-black/60 px-2.5 py-1.5 text-xs text-white"
                        >
                          <option value="bottom-right">Bas à droite</option>
                          <option value="bottom-left">Bas à gauche</option>
                          <option value="top-right">Haut à droite</option>
                        </KaonaSelect>
                      </div>
                      <div className="flex items-end pb-1">
                        <label className="flex items-center gap-2 text-xs text-slate-200 cursor-pointer">
                          <input
                            type="checkbox"
                            checked={padesShowVisual}
                            onChange={(e) => setPadesShowVisual(e.target.checked)}
                            className="h-4 w-4 accent-emerald-400"
                          />
                          Cartouche visuel officiel
                        </label>
                      </div>
                    </div>

                    {/* Sign & Export / Open Buttons */}
                    {onSignWorkspaceWithPades && (
                      <div className="flex flex-wrap items-center gap-2.5 pt-1">
                        <button
                          type="button"
                          disabled={padesBusy}
                          onClick={(e) => handleTriggerPadesSign('open', e.currentTarget)}
                          className="k-btn k-btn--soft py-2.5 px-4 text-xs font-semibold flex-1 justify-center"
                        >
                          <BadgeCheck className="h-4 w-4 text-emerald-400" />
                          Signer & vérifier dans Kaona
                        </button>
                        <button
                          type="button"
                          disabled={padesBusy}
                          onClick={(e) => handleTriggerPadesSign('download', e.currentTarget)}
                          className="k-btn py-2.5 px-5 text-xs font-bold flex-1 justify-center bg-emerald-500 text-[#06130d] hover:bg-emerald-400 border-emerald-400"
                        >
                          <ShieldCheck className="h-4 w-4" />
                          Signer avec le .p12 & exporter le PDF
                        </button>
                      </div>
                    )}
                  </div>
                )}
              </div>

              {/* Cryptographic Sealing & Proof Certificate Generator */}
              <div className="rounded-2xl border border-white/12 bg-white/[0.02] p-5 space-y-4">
                <div className="flex items-center justify-between">
                  <div>
                    <h3 className="text-sm font-bold text-white flex items-center gap-2">
                      <Lock className="h-4 w-4 text-[var(--k-accent)]" />
                      Scellé Cryptographique ECDSA P-256 & Certificat de Preuve SHA-256
                    </h3>
                    <p className="text-xs text-slate-400 mt-0.5">
                      Génère une signature cryptographique asymétrique (ECDSA P-256), un cartouche officiel avec QR Code de vérification et une page de Certificat d’Audit en fin de contrat.
                    </p>
                  </div>
                  <label className="flex items-center gap-2 cursor-pointer">
                    <span className="text-xs font-semibold text-white">Activer à l’export</span>
                    <input
                      type="checkbox"
                      checked={cryptoSeal.enabled}
                      onChange={(e) =>
                        onUpdateCryptoSeal({ ...cryptoSeal, enabled: e.target.checked })
                      }
                      className="h-4 w-4 accent-[var(--k-accent)]"
                    />
                  </label>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-[11px] font-medium text-slate-400 mb-1">
                      Nom complet du signataire certifié
                    </label>
                    <input
                      type="text"
                      value={cryptoSeal.signerFullName}
                      onChange={(e) =>
                        onUpdateCryptoSeal({ ...cryptoSeal, signerFullName: e.target.value })
                      }
                      placeholder="Ex: Marie Dupont"
                      className="w-full rounded-xl border border-white/10 bg-black/40 px-3 py-2 text-xs text-white focus:border-[var(--k-accent)] focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-400 mb-1">
                      Organisation / Société (optionnel)
                    </label>
                    <input
                      type="text"
                      value={cryptoSeal.signerOrganization}
                      onChange={(e) =>
                        onUpdateCryptoSeal({ ...cryptoSeal, signerOrganization: e.target.value })
                      }
                      placeholder="Ex: Cabinet / Société"
                      className="w-full rounded-xl border border-white/10 bg-black/40 px-3 py-2 text-xs text-white focus:border-[var(--k-accent)] focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-400 mb-1">
                      Email du signataire (pour le journal d’audit)
                    </label>
                    <input
                      type="email"
                      value={cryptoSeal.signerEmail}
                      onChange={(e) =>
                        onUpdateCryptoSeal({ ...cryptoSeal, signerEmail: e.target.value })
                      }
                      placeholder="contact@exemple.fr"
                      className="w-full rounded-xl border border-white/10 bg-black/40 px-3 py-2 text-xs text-white focus:border-[var(--k-accent)] focus:outline-none"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] font-medium text-slate-400 mb-1">
                      Lieu de signature
                    </label>
                    <input
                      type="text"
                      value={cryptoSeal.location}
                      onChange={(e) =>
                        onUpdateCryptoSeal({ ...cryptoSeal, location: e.target.value })
                      }
                      placeholder="Paris, France"
                      className="w-full rounded-xl border border-white/10 bg-black/40 px-3 py-2 text-xs text-white focus:border-[var(--k-accent)] focus:outline-none"
                    />
                  </div>
                </div>

                <div>
                  <label className="block text-[11px] font-medium text-slate-400 mb-1">
                    Mention légale / Motif d’approbation
                  </label>
                  <input
                    type="text"
                    value={cryptoSeal.reason}
                    onChange={(e) =>
                      onUpdateCryptoSeal({ ...cryptoSeal, reason: e.target.value })
                    }
                    className="w-full rounded-xl border border-white/10 bg-black/40 px-3 py-2 text-xs text-white focus:border-[var(--k-accent)] focus:outline-none"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5 pt-1">
                  <label className="flex items-start gap-2.5 rounded-xl border border-white/10 bg-black/30 p-3 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={cryptoSeal.appendAuditCertificatePage}
                      onChange={(e) =>
                        onUpdateCryptoSeal({
                          ...cryptoSeal,
                          appendAuditCertificatePage: e.target.checked,
                        })
                      }
                      className="mt-0.5 h-4 w-4 accent-[var(--k-accent)]"
                    />
                    <div className="text-xs">
                      <div className="font-semibold text-white">
                        Ajouter la Page de Certificat de Preuve (Audit Trail)
                      </div>
                      <div className="text-[11px] text-slate-400">
                        Ajoute une page finale officielle avec le hash SHA-256 complet, la clé publique ECDSA et le QR Code de contrôle.
                      </div>
                    </div>
                  </label>

                  <label className="flex items-start gap-2.5 rounded-xl border border-white/10 bg-black/30 p-3 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={cryptoSeal.placeVisualSealBadgeOnLastPage}
                      onChange={(e) =>
                        onUpdateCryptoSeal({
                          ...cryptoSeal,
                          placeVisualSealBadgeOnLastPage: e.target.checked,
                        })
                      }
                      className="mt-0.5 h-4 w-4 accent-[var(--k-accent)]"
                    />
                    <div className="text-xs">
                      <div className="font-semibold text-white">
                        Incruster aussi le cartouche en bas de la dernière page
                      </div>
                      <div className="text-[11px] text-slate-400">
                        Appose automatiquement le cachet de scellement SHA-256 sur la dernière page du contrat.
                      </div>
                    </div>
                  </label>
                </div>

                <div className="flex flex-wrap items-center gap-2.5 pt-2">
                  <button
                    type="button"
                    onClick={() => {
                      onPlaceVisualCryptoSealOnPage();
                      onClose();
                    }}
                    className="k-btn k-btn--soft py-2.5 px-4 text-xs font-semibold flex-1 justify-center"
                  >
                    <QrCode className="h-4 w-4 text-[var(--k-accent)]" />
                    Poser le Cartouche de Scellé SHA-256 sur la page active
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      onExportCryptographicallySealedPdf();
                      onClose();
                    }}
                    className="k-btn k-btn--primary py-2.5 px-5 text-xs font-semibold flex-1 justify-center"
                  >
                    <ShieldCheck className="h-4 w-4" />
                    Sceller Cryptographiquement & Exporter le PDF
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* TAB 2: INTERACTIVE ACROFORM / CERFA FORM FILLING */}
          {tab === 'forms' && (
            <div className="space-y-4">
              <div className="rounded-2xl border border-white/12 bg-black/30 p-4 flex items-center justify-between">
                <div>
                  <h3 className="text-sm font-bold text-white flex items-center gap-2">
                    <FileCheck2 className="h-4 w-4 text-[var(--k-accent)]" />
                    Champs de Formulaire Interactifs Détectés ({localFields.length})
                  </h3>
                  <p className="text-xs text-slate-400 mt-0.5">
                    Remplissez les champs ci-dessous pour les injecter directement dans le PDF natif (Cerfa, contrats, questionnaires).
                  </p>
                </div>
              </div>

              {localFields.length === 0 ? (
                <div className="rounded-2xl border border-white/10 bg-white/[0.02] p-8 text-center space-y-2">
                  <AlertCircle className="h-8 w-8 text-slate-400 mx-auto" />
                  <div className="text-sm font-semibold text-white">
                    Aucun champ AcroForm natif dans ce fichier
                  </div>
                  <p className="text-xs text-slate-400 max-w-md mx-auto">
                    Ce PDF est un document standard sans champs AcroForm pré-programmés. Vous pouvez utiliser les outils <strong>Texte</strong>, <strong>Coche</strong> et <strong>Correcteur</strong> de la barre d’outils pour écrire n’importe où sur la page !
                  </p>
                </div>
              ) : (
                <>
                  <div className="space-y-2.5 max-h-80 overflow-y-auto pr-1">
                    {localFields.map((field, idx) => (
                      <div
                        key={`${field.sourceDocId}_${field.name}`}
                        className="rounded-xl border border-white/10 bg-black/35 p-3.5 flex flex-col sm:flex-row sm:items-center justify-between gap-3"
                      >
                        <div className="space-y-0.5">
                          <div className="text-xs font-semibold text-white flex items-center gap-2">
                            <span>{field.label}</span>
                            <span className="rounded bg-white/10 px-1.5 py-0.5 text-[10px] font-mono text-slate-400">
                              {field.type}
                            </span>
                          </div>
                          <div className="text-[10.5px] font-mono text-slate-500">
                            ID: {field.name}
                          </div>
                        </div>

                        <div className="sm:w-72">
                          {field.type === 'checkbox' ? (
                            <label className="inline-flex items-center gap-2 cursor-pointer rounded-lg bg-white/5 px-3 py-1.5 border border-white/10">
                              <input
                                type="checkbox"
                                checked={Boolean(field.value)}
                                onChange={(e) => {
                                  const next = [...localFields];
                                  next[idx] = { ...field, value: e.target.checked };
                                  setLocalFields(next);
                                }}
                                className="h-4 w-4 accent-[var(--k-accent)]"
                              />
                              <span className="text-xs text-white">
                                {field.value ? 'Coché (Oui)' : 'Décoché (Non)'}
                              </span>
                            </label>
                          ) : field.type === 'dropdown' || field.type === 'radio' ? (
                            <KaonaSelect
                              value={String(field.value)}
                              onChange={(e) => {
                                const next = [...localFields];
                                next[idx] = { ...field, value: e.target.value };
                                setLocalFields(next);
                              }}
                              className="w-full rounded-xl border border-white/15 bg-black/60 px-3 py-1.5 text-xs text-white focus:border-[var(--k-accent)] focus:outline-none"
                            >
                              <option value="">— Sélectionner —</option>
                              {(field.options || []).map((opt) => (
                                <option key={opt} value={opt}>
                                  {opt}
                                </option>
                              ))}
                            </KaonaSelect>
                          ) : (
                            <input
                              type="text"
                              value={String(field.value)}
                              onChange={(e) => {
                                const next = [...localFields];
                                next[idx] = { ...field, value: e.target.value };
                                setLocalFields(next);
                              }}
                              placeholder={`Saisir ${field.label}...`}
                              className="w-full rounded-xl border border-white/15 bg-black/50 px-3 py-1.5 text-xs text-white focus:border-[var(--k-accent)] focus:outline-none"
                            />
                          )}
                        </div>
                      </div>
                    ))}
                  </div>

                  <div className="flex flex-wrap items-center gap-3 pt-2">
                    <button
                      type="button"
                      onClick={() => {
                        onApplyFormFields(localFields, false);
                        onClose();
                      }}
                      className="k-btn k-btn--soft py-2.5 px-4 text-xs font-semibold flex-1 justify-center"
                    >
                      <CheckSquare className="h-4 w-4 text-[var(--k-accent)]" />
                      Appliquer au PDF (Garder les champs éditables)
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        onApplyFormFields(localFields, true);
                        onClose();
                      }}
                      className="k-btn k-btn--primary py-2.5 px-4 text-xs font-semibold flex-1 justify-center"
                    >
                      <Sparkles className="h-4 w-4" />
                      Appliquer & Aplatir définitivement le formulaire
                    </button>
                  </div>
                </>
              )}
            </div>
          )}

          {/* TAB 3: LEGAL HEADERS, FOOTERS & BATES NUMBERING */}
          {tab === 'legal-bates' && (
            <div className="space-y-4">
              {/* Bates Numbering Card */}
              <div className="rounded-2xl border border-white/12 bg-white/[0.02] p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <div>
                    <h3 className="text-sm font-bold text-white flex items-center gap-2">
                      <Scale className="h-4 w-4 text-[var(--k-accent)]" />
                      Numérotation Juridique « Bates » (Cartouche Pièce de Dossier)
                    </h3>
                    <p className="text-xs text-slate-400">
                      Appose automatiquement un cartouche numéroté en haut à droite (ex: <code>PIÈCE N° 0001 | P.1/3</code>).
                    </p>
                  </div>
                  <input
                    type="checkbox"
                    checked={legalBates.batesEnabled}
                    onChange={(e) =>
                      onUpdateLegalBates({ ...legalBates, batesEnabled: e.target.checked })
                    }
                    className="h-4 w-4 accent-[var(--k-accent)] cursor-pointer"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-[11px] text-slate-400 mb-1">
                      Préfixe Bates
                    </label>
                    <input
                      type="text"
                      value={legalBates.batesPrefix}
                      onChange={(e) =>
                        onUpdateLegalBates({ ...legalBates, batesPrefix: e.target.value })
                      }
                      placeholder="PIÈCE N°"
                      className="w-full rounded-xl border border-white/10 bg-black/40 px-3 py-1.5 text-xs text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-400 mb-1">
                      Numéro de départ
                    </label>
                    <input
                      type="number"
                      min={1}
                      value={legalBates.batesStartNumber}
                      onChange={(e) =>
                        onUpdateLegalBates({
                          ...legalBates,
                          batesStartNumber: Math.max(1, Number(e.target.value)),
                        })
                      }
                      className="w-full rounded-xl border border-white/10 bg-black/40 px-3 py-1.5 text-xs text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[11px] text-slate-400 mb-1">
                      Nombre de chiffres (Zéros)
                    </label>
                    <input
                      type="number"
                      min={1}
                      max={8}
                      value={legalBates.batesDigits}
                      onChange={(e) =>
                        onUpdateLegalBates({
                          ...legalBates,
                          batesDigits: Math.max(1, Math.min(8, Number(e.target.value))),
                        })
                      }
                      className="w-full rounded-xl border border-white/10 bg-black/40 px-3 py-1.5 text-xs text-white"
                    />
                  </div>
                </div>
              </div>

              {/* Custom Header & Footer Card */}
              <div className="rounded-2xl border border-white/12 bg-white/[0.02] p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <div>
                    <h3 className="text-sm font-bold text-white">
                      En-tête & Pied de Page Personnalisables
                    </h3>
                    <p className="text-[11px] text-slate-400">
                      Variables dynamiques disponibles : <code>{'{page}'}</code>, <code>{'{total}'}</code>, <code>{'{date}'}</code>, <code>{'{title}'}</code>, <code>{'{bates}'}</code>
                    </p>
                  </div>
                  <input
                    type="checkbox"
                    checked={legalBates.enabled}
                    onChange={(e) =>
                      onUpdateLegalBates({ ...legalBates, enabled: e.target.checked })
                    }
                    className="h-4 w-4 accent-[var(--k-accent)] cursor-pointer"
                  />
                </div>

                <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--k-accent)]">
                  En-tête de page (Haut)
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <input
                    type="text"
                    value={legalBates.headerLeft}
                    onChange={(e) =>
                      onUpdateLegalBates({ ...legalBates, headerLeft: e.target.value })
                    }
                    placeholder="Haut Gauche (ex: {title})"
                    className="rounded-xl border border-white/10 bg-black/40 px-3 py-1.5 text-xs text-white"
                  />
                  <input
                    type="text"
                    value={legalBates.headerCenter}
                    onChange={(e) =>
                      onUpdateLegalBates({ ...legalBates, headerCenter: e.target.value })
                    }
                    placeholder="Haut Centre (ex: CONFIDENTIEL)"
                    className="rounded-xl border border-white/10 bg-black/40 px-3 py-1.5 text-xs text-white"
                  />
                  <input
                    type="text"
                    value={legalBates.headerRight}
                    onChange={(e) =>
                      onUpdateLegalBates({ ...legalBates, headerRight: e.target.value })
                    }
                    placeholder="Haut Droite (ex: {date})"
                    className="rounded-xl border border-white/10 bg-black/40 px-3 py-1.5 text-xs text-white"
                  />
                </div>

                <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--k-accent)] pt-1">
                  Pied de page (Bas)
                </div>
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-2.5">
                  <input
                    type="text"
                    value={legalBates.footerLeft}
                    onChange={(e) =>
                      onUpdateLegalBates({ ...legalBates, footerLeft: e.target.value })
                    }
                    placeholder="Bas Gauche (ex: Dossier Kaona)"
                    className="rounded-xl border border-white/10 bg-black/40 px-3 py-1.5 text-xs text-white"
                  />
                  <input
                    type="text"
                    value={legalBates.footerCenter}
                    onChange={(e) =>
                      onUpdateLegalBates({ ...legalBates, footerCenter: e.target.value })
                    }
                    placeholder="Bas Centre (ex: {bates})"
                    className="rounded-xl border border-white/10 bg-black/40 px-3 py-1.5 text-xs text-white"
                  />
                  <input
                    type="text"
                    value={legalBates.footerRight}
                    onChange={(e) =>
                      onUpdateLegalBates({ ...legalBates, footerRight: e.target.value })
                    }
                    placeholder="Bas Droite (ex: Page {page}/{total})"
                    className="rounded-xl border border-white/10 bg-black/40 px-3 py-1.5 text-xs text-white"
                  />
                </div>

                <div className="flex flex-wrap items-center justify-between gap-3 pt-2">
                  <label className="flex items-center gap-2 text-xs text-slate-300 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={legalBates.showSeparatorLine}
                      onChange={(e) =>
                        onUpdateLegalBates({
                          ...legalBates,
                          showSeparatorLine: e.target.checked,
                        })
                      }
                      className="h-4 w-4 accent-[var(--k-accent)]"
                    />
                    Tracer un filet fin de séparation en haut et en bas
                  </label>

                  <div className="flex items-center gap-2">
                    <span className="text-xs text-slate-400">Couleur :</span>
                    <input
                      type="color"
                      value={legalBates.color}
                      onChange={(e) =>
                        onUpdateLegalBates({ ...legalBates, color: e.target.value })
                      }
                      className="h-6 w-8 cursor-pointer bg-transparent border-0"
                    />
                  </div>
                </div>
              </div>

              <div className="flex items-center justify-end gap-3">
                <button
                  type="button"
                  onClick={() => {
                    onUpdateLegalBates({ ...legalBates, enabled: true });
                    onExportWithLegalBatesNow();
                    onClose();
                  }}
                  className="k-btn k-btn--primary py-2.5 px-5 text-xs font-semibold"
                >
                  <Download className="h-4 w-4" />
                  Appliquer & Exporter le PDF Juridique
                </button>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
