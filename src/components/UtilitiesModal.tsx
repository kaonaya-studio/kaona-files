import React, { useEffect, useRef, useState } from 'react';
import { isPdfPasswordProtectionAvailable } from '../utils/platformFeatures';
import {
  X,
  Stamp,
  Droplets,
  FileCode2,
  ShieldAlert,
  Check,
  ArrowLeftRight,
  Image as ImageIcon,
  FileText,
  Columns2,
  Grid2x2,
  BookOpen,
  Upload,
  Wand2,
  QrCode,
  Lock,
  Unlock,
  ScanText,
  Download,
  Copy,
  Sparkles,
  RotateCcw,
  Crop,
  Wrench,
} from 'lucide-react';
import {
  STAMP_PRESETS,
  type ColorFilterMode,
  type DocumentMetadata,
  type ExportFormat,
  type ExtractedImageItem,
  type LoadedSourceDoc,
  type MagicEnhancementConfig,
  type PageAnnotation,
  type PageDescriptor,
  type WatermarkConfig,
} from '../types/pdf';
import { renderStampBadge } from '../utils/signatureRenderer';
import type { ImageToPdfOptions } from '../utils/pdfEngine';
import {
  extractAllImagesFromWorkspace,
  extractTextAndMarkdownFromWorkspace,
  generateQrCodeBadgeDataUrl,
  packExtractedImagesToZip,
  runLocalOcrOnPage,
} from '../utils/pdfProTools';
import { KaonaSelect } from './KaonaSelect';
import { redactionSafeWorkspace } from '../utils/redactionSafeWorkspace';
import { useI18n } from '../i18n/I18nContext';
import { confirmWork, type KaonaConfirmInstance } from '../utils/kaonaKit';

export type UtilityTab =
  | 'converter'
  | 'ocr-md'
  | 'magic-scan'
  | 'security'
  | 'qrcode'
  | 'stamps'
  | 'watermark'
  | 'metadata';

interface UtilitiesModalProps {
  isOpen: boolean;
  initialTab: UtilityTab;
  sourceDocs: LoadedSourceDoc[];
  pages: PageDescriptor[];
  /** Workspace annotations: with a redaction, every extraction reads the compiled PDF. */
  annotations: PageAnnotation[];
  watermark: WatermarkConfig;
  metadata: DocumentMetadata;
  magic: MagicEnhancementConfig;
  activePageIndex: number;
  passwordProtected: boolean;
  userPassword: string;
  allowPrinting: boolean;
  allowCopying: boolean;
  allowModifying: boolean;
  sanitizeAntiTracking: boolean;
  onClose: () => void;
  onUpdateWatermark: (wm: WatermarkConfig) => void;
  onUpdateMetadata: (meta: DocumentMetadata) => void;
  onUpdateMagic: (magic: MagicEnhancementConfig) => void;
  onUpdatePageDeskew: (angleDeg: number, applyAll: boolean) => void;
  onTriggerAutoDeskew: () => void;
  onTriggerAutoCrop: (applyAll: boolean) => void;
  onActivateManualCropTool: () => void;
  onPlaceStampDataUrl: (dataUrl: string) => void;
  onPlaceQrCodeDataUrl: (dataUrl: string) => void;
  onConvertImagesToPdf: (
    files: File[],
    options: ImageToPdfOptions,
    mode: 'replace' | 'merge'
  ) => void;
  onConvertMarkdownToPdf: (mdText: string, title: string, mode: 'replace' | 'merge') => void;
  onQuickExportFormat: (
    format: ExportFormat,
    longImage?: boolean,
    colorFilter?: ColorFilterMode
  ) => void;
  onExportTwoUpPdf: () => void;
  onExportFourUpPdf: () => void;
  onExportBookletPdf: () => void;
  onUpdateSecuritySettings: (patch: {
    passwordProtected?: boolean;
    userPassword?: string;
    allowPrinting?: boolean;
    allowCopying?: boolean;
    allowModifying?: boolean;
    sanitizeAntiTracking?: boolean;
  }) => void;
  onExportProtectedPdfNow: () => void;
  onUnlockProtectedPdfFile: (file: File, password: string) => void;
  onSanitizeAndRepairCurrentPdf: (deepRebuild: boolean) => void;
  onSaveExtractedBytes: (
    bytes: Uint8Array,
    fileName: string,
    mimeType: string,
    ext: string
  ) => void;
}

export const UtilitiesModal: React.FC<UtilitiesModalProps> = ({
  isOpen,
  initialTab,
  sourceDocs,
  pages,
  annotations,
  watermark,
  metadata,
  magic,
  activePageIndex,
  passwordProtected,
  userPassword,
  allowPrinting,
  allowCopying,
  allowModifying,
  sanitizeAntiTracking,
  onClose,
  onUpdateWatermark,
  onUpdateMetadata,
  onUpdateMagic,
  onUpdatePageDeskew,
  onTriggerAutoDeskew,
  onTriggerAutoCrop,
  onActivateManualCropTool,
  onPlaceStampDataUrl,
  onPlaceQrCodeDataUrl,
  onConvertImagesToPdf,
  onConvertMarkdownToPdf,
  onQuickExportFormat,
  onExportTwoUpPdf,
  onExportFourUpPdf,
  onExportBookletPdf,
  onUpdateSecuritySettings,
  onExportProtectedPdfNow,
  onUnlockProtectedPdfFile,
  onSanitizeAndRepairCurrentPdf,
  onSaveExtractedBytes,
}) => {
  const [tab, setTab] = useState<UtilityTab>(initialTab);

  // Stamps state
  const [customStampLabel, setCustomStampLabel] = useState('APPROUVÉ');
  const [customStampSubtext, setCustomStampSubtext] = useState('VÉRIFIÉ KAONA FILES');
  const [customStampColor, setCustomStampColor] = useState('#15803d');
  const [includeStampDate, setIncludeStampDate] = useState(true);

  // Images -> PDF custom options
  const [selectedImages, setSelectedImages] = useState<File[]>([]);
  const [imgPageSize, setImgPageSize] = useState<ImageToPdfOptions['pageSize']>('a4-portrait');
  const [imgMarginPts, setImgMarginPts] = useState<number>(24);
  const [imgColorFilter, setImgColorFilter] = useState<ColorFilterMode>('normal');
  const imgInputRef = useRef<HTMLInputElement | null>(null);

  // OCR, Markdown & Image Extraction state
  const [ocrSubMode, setOcrSubMode] = useState<'extract-text' | 'md-editor' | 'extract-images'>('extract-text');
  const [extractedFormat, setExtractedFormat] = useState<'markdown' | 'plain' | 'json'>('markdown');
  const [extractedContent, setExtractedContent] = useState<string>('');
  const [extractedWordCount, setExtractedWordCount] = useState<number>(0);
  const [isRunningOcr, setIsRunningOcr] = useState<boolean>(false);
  const [ocrProgress, setOcrProgress] = useState<number>(0);
  const { t } = useI18n();
  // Kit 1.2.0 confirm on the OCR button, filled with the OCR progress
  const ocrConfirmRef = useRef<KaonaConfirmInstance | null>(null);
  useEffect(() => {
    ocrConfirmRef.current?.progress(ocrProgress / 100);
  }, [ocrProgress]);
  const [ocrStatusText, setOcrStatusText] = useState<string>('');
  const [ocrLang, setOcrLang] = useState<'fra+eng' | 'fra' | 'eng'>('fra+eng');

  const [mdTitle, setMdTitle] = useState<string>('Note & Compte-Rendu Kaona');
  const [mdEditorText, setMdEditorText] = useState<string>(
    `# Compte-Rendu & Synthèse Kaona\n\n## 1. Objectifs du document\nCe document a été rédigé ou importé en **Markdown (.md)** directement dans **Kaona Files Studio**.\n\n- Conversion vectorielle instantanée en PDF A4\n- Lecture directe de vos fichiers .md et .txt\n- Prêt à être signé et paraphé\n\n> Astuce : Vous pouvez aussi glisser-déposer n'importe quel fichier .md directement dans la fenêtre Kaona Files !`
  );
  const mdFileInputRef = useRef<HTMLInputElement | null>(null);

  const [extractedImages, setExtractedImages] = useState<ExtractedImageItem[]>([]);
  const [isExtractingImages, setIsExtractingImages] = useState<boolean>(false);

  // QR Code Generator state
  const [qrContent, setQrContent] = useState<string>('https://kaona.lucasmoreau.fr');
  const [qrCaption, setQrCaption] = useState<string>('VÉRIFIÉ KAONA');
  const [qrColor, setQrColor] = useState<string>('#0f172a');
  const [qrLightBg, setQrLightBg] = useState<boolean>(true);
  const [qrPreviewUrl, setQrPreviewUrl] = useState<string>('');

  // Security Unlock state
  const [unlockFile, setUnlockFile] = useState<File | null>(null);
  const [unlockPasswordInput, setUnlockPasswordInput] = useState<string>('');
  const unlockInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setTab(initialTab);
  }, [initialTab, isOpen]);

  // Auto-extract text/Markdown when opening the 'ocr-md' tab
  useEffect(() => {
    if (!isOpen || tab !== 'ocr-md' || pages.length === 0) return;
    let active = true;
    redactionSafeWorkspace({ sourceDocs, pages, annotations, metadata })
      .then((view) =>
        extractTextAndMarkdownFromWorkspace(view.sourceDocs, view.pages, metadata.title || 'Document')
      )
      .then((res) => {
        if (!active) return;
        setExtractedWordCount(res.totalWords);
        if (extractedFormat === 'markdown') setExtractedContent(res.markdown);
        else if (extractedFormat === 'plain') setExtractedContent(res.plainText);
        else setExtractedContent(res.jsonString);
      })
      .catch(() => {
        if (!active) return;
        // Never fall back to the source pages: they still hold the redacted text.
        setExtractedWordCount(0);
        setExtractedContent('');
      });
    return () => {
      active = false;
    };
  }, [isOpen, tab, extractedFormat, sourceDocs, pages, annotations, metadata]);

  // Update QR Code live preview
  useEffect(() => {
    if (!isOpen || tab !== 'qrcode') return;
    let active = true;
    generateQrCodeBadgeDataUrl({
      content: qrContent,
      darkColor: qrColor,
      lightBackground: qrLightBg,
      caption: qrCaption,
    }).then((url) => {
      if (active) setQrPreviewUrl(url);
    });
    return () => {
      active = false;
    };
  }, [isOpen, tab, qrContent, qrColor, qrLightBg, qrCaption]);

  if (!isOpen) return null;

  const pageCount = pages.length;
  const activePage = pages[activePageIndex];
  const currentDeskew = activePage?.deskewAngle || 0;

  const previewStampUrl = renderStampBadge({
    label: customStampLabel || 'APPROUVÉ',
    subtext: customStampSubtext,
    color: customStampColor,
    includeDate: includeStampDate,
  });

  const handleStripMetadata = () => {
    onUpdateMetadata({
      title: '',
      author: '',
      subject: '',
      keywords: '',
      creator: 'Kaona Files',
      producer: 'Kaona Files',
    });
  };

  /** Resolves to false when the OCR failed (the kit confirm then shakes instead of drawing the check). */
  const handleRunOcrActivePage = async (): Promise<boolean> => {
    if (!activePage) return false;
    setIsRunningOcr(true);
    setOcrProgress(5);
    setOcrStatusText('Initialisation du moteur OCR local…');
    try {
      const view = await redactionSafeWorkspace({ sourceDocs, pages, annotations, metadata });
      const ocrPage = view.pages.find((p) => p.id === activePage.id);
      const src = ocrPage && view.sourceDocs.find((s) => s.id === ocrPage.sourceDocId);
      if (!ocrPage || !src) return false;
      const text = await runLocalOcrOnPage(src, ocrPage, ocrLang, (pct, st) => {
        setOcrProgress(pct);
        setOcrStatusText(st);
      });
      setExtractedContent(
        (prev) =>
          `# Texte OCR — Page ${activePageIndex + 1}\n\n${text.trim()}\n\n---\n\n${prev}`
      );
      return true;
    } catch {
      setOcrStatusText('Erreur lors de la reconnaissance OCR');
      return false;
    } finally {
      setIsRunningOcr(false);
    }
  };

  const handleExtractImagesNow = async () => {
    setIsExtractingImages(true);
    try {
      const view = await redactionSafeWorkspace({ sourceDocs, pages, annotations, metadata });
      const items = await extractAllImagesFromWorkspace(view.sourceDocs, view.pages);
      setExtractedImages(items);
    } catch {
      setExtractedImages([]);
    } finally {
      setIsExtractingImages(false);
    }
  };

  const handleDownloadExtractedTextFile = () => {
    const ext =
      extractedFormat === 'markdown' ? 'md' : extractedFormat === 'json' ? 'json' : 'txt';
    const mime =
      extractedFormat === 'json'
        ? 'application/json'
        : extractedFormat === 'markdown'
        ? 'text/markdown'
        : 'text/plain';
    const bytes = new TextEncoder().encode(extractedContent);
    onSaveExtractedBytes(
      bytes,
      `${(metadata.title || 'document').replace(/[^a-zA-Z0-9_-]+/g, '-')}.${ext}`,
      mime,
      ext
    );
  };

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-md p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="k-glass-modal w-full max-w-4xl overflow-hidden flex flex-col max-h-[92vh]"
      >
        {/* Header Navigation Tabs */}
        <div className="flex items-center justify-between gap-2 px-4 sm:px-5 py-3 border-b border-white/10 shrink-0">
          <div className="flex sm:flex-wrap items-center gap-1 overflow-x-auto no-scrollbar">
            <button
              type="button"
              onClick={() => setTab('converter')}
              className={`k-btn text-xs py-1.5 px-2.5 ${
                tab === 'converter' ? 'is-active' : ''
              }`}
            >
              <ArrowLeftRight className="h-3.5 w-3.5" />
              Images ⇄ PDF & Livret
            </button>

            <button
              type="button"
              onClick={() => setTab('ocr-md')}
              className={`k-btn text-xs py-1.5 px-2.5 ${
                tab === 'ocr-md' ? 'is-active' : ''
              }`}
            >
              <ScanText className="h-3.5 w-3.5" />
              OCR, Markdown (.md) & Images
            </button>

            <button
              type="button"
              onClick={() => setTab('magic-scan')}
              className={`k-btn text-xs py-1.5 px-2.5 ${
                tab === 'magic-scan' ? 'is-active' : ''
              }`}
            >
              <Wand2 className="h-3.5 w-3.5" />
              Baguette Magique & Scan
            </button>

            <button
              type="button"
              onClick={() => setTab('security')}
              className={`k-btn text-xs py-1.5 px-2.5 ${
                tab === 'security' ? 'is-active' : ''
              }`}
            >
              <Lock className="h-3.5 w-3.5" />
              Mot de passe & Sécurité
            </button>

            <button
              type="button"
              onClick={() => setTab('qrcode')}
              className={`k-btn text-xs py-1.5 px-2.5 ${
                tab === 'qrcode' ? 'is-active' : ''
              }`}
            >
              <QrCode className="h-3.5 w-3.5" />
              QR Code
            </button>

            <button
              type="button"
              onClick={() => setTab('stamps')}
              className={`k-btn text-xs py-1.5 px-2.5 ${
                tab === 'stamps' ? 'is-active' : ''
              }`}
            >
              <Stamp className="h-3.5 w-3.5" />
              Tampons
            </button>

            <button
              type="button"
              onClick={() => setTab('watermark')}
              className={`k-btn text-xs py-1.5 px-2.5 ${
                tab === 'watermark' ? 'is-active' : ''
              }`}
            >
              <Droplets className="h-3.5 w-3.5" />
              Filigrane
            </button>

            <button
              type="button"
              onClick={() => setTab('metadata')}
              className={`k-btn text-xs py-1.5 px-2.5 ${
                tab === 'metadata' ? 'is-active' : ''
              }`}
            >
              <FileCode2 className="h-3.5 w-3.5" />
              Métadonnées
            </button>
          </div>

          <button
            type="button"
            onClick={onClose}
            className="k-btn k-btn--ghost p-2 rounded-lg shrink-0"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Body Content */}
        <div className="p-4 sm:p-6 overflow-y-auto space-y-5">
          {/* TAB 1: CONVERTER & BOOKLET / 4-UP */}
          {tab === 'converter' && (
            <div className="space-y-5">
              {/* IMAGES -> PDF */}
              <div className="k-glass-card p-4 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h3 className="text-sm font-semibold text-white flex items-center gap-2">
                      <ImageIcon className="h-4 w-4 text-[var(--k-accent)]" />
                      Convertir des Images en PDF (PNG, JPG, WebP, BMP → PDF)
                    </h3>
                    <p className="text-xs text-[var(--k-dim)] mt-0.5">
                      Assemblez une ou plusieurs photos/scans en un document PDF calibré
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => imgInputRef.current?.click()}
                    className="k-btn k-btn--soft text-xs py-1.5 px-3"
                  >
                    <Upload className="h-3.5 w-3.5 text-[var(--k-accent)]" />
                    Sélectionner des images ({selectedImages.length})
                  </button>
                  <input
                    ref={imgInputRef}
                    type="file"
                    multiple
                    accept="image/*"
                    onChange={(e) => {
                      if (e.target.files && e.target.files.length > 0) {
                        setSelectedImages(Array.from(e.target.files));
                      }
                    }}
                    className="hidden"
                  />
                </div>

                {selectedImages.length > 0 && (
                  <div className="rounded-xl bg-black/35 border border-white/10 px-3.5 py-2.5 flex flex-wrap items-center justify-between gap-2">
                    <div className="text-xs text-white/90 truncate max-w-md">
                      <span className="font-semibold text-[var(--k-accent)]">
                        {selectedImages.length} image(s) prête(s) :
                      </span>{' '}
                      {selectedImages.map((f) => f.name).join(', ')}
                    </div>
                    <button
                      type="button"
                      onClick={() => setSelectedImages([])}
                      className="text-[11px] text-rose-400 hover:underline"
                    >
                      Effacer la sélection
                    </button>
                  </div>
                )}

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-xs text-[var(--k-muted)] mb-1">
                      Format de page PDF
                    </label>
                    <KaonaSelect
                      value={imgPageSize}
                      onChange={(e) =>
                        setImgPageSize(e.target.value as ImageToPdfOptions['pageSize'])
                      }
                      className="k-input w-full text-xs"
                    >
                      <option value="a4-portrait">A4 Portrait (Standard)</option>
                      <option value="a4-landscape">A4 Paysage</option>
                      <option value="auto">Taille exacte de chaque image</option>
                    </KaonaSelect>
                  </div>

                  <div>
                    <label className="block text-xs text-[var(--k-muted)] mb-1">
                      Marges autour de l’image
                    </label>
                    <KaonaSelect
                      value={imgMarginPts}
                      onChange={(e) => setImgMarginPts(Number(e.target.value))}
                      className="k-input w-full text-xs"
                    >
                      <option value={0}>Aucune marge (Pleine page)</option>
                      <option value={24}>Marges fines (24 pt)</option>
                      <option value={48}>Marges confortables (48 pt)</option>
                    </KaonaSelect>
                  </div>

                  <div>
                    <label className="block text-xs text-[var(--k-muted)] mb-1">
                      Traitement Couleur / Scan
                    </label>
                    <KaonaSelect
                      value={imgColorFilter}
                      onChange={(e) => setImgColorFilter(e.target.value as ColorFilterMode)}
                      className="k-input w-full text-xs"
                    >
                      <option value="normal">Couleurs originales</option>
                      <option value="grayscale">Niveaux de gris</option>
                      <option value="scanner-bw">Effet Scanner Noir & Blanc</option>
                    </KaonaSelect>
                  </div>
                </div>

                <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                  <button
                    type="button"
                    disabled={selectedImages.length === 0}
                    onClick={() => {
                      onConvertImagesToPdf(
                        selectedImages,
                        {
                          pageSize: imgPageSize,
                          marginPts: imgMarginPts,
                          colorFilter: imgColorFilter,
                        },
                        'merge'
                      );
                      onClose();
                    }}
                    className="k-btn text-xs py-1.5 px-3"
                  >
                    Ajouter à la fin du PDF actuel
                  </button>
                  <button
                    type="button"
                    disabled={selectedImages.length === 0}
                    onClick={() => {
                      onConvertImagesToPdf(
                        selectedImages,
                        {
                          pageSize: imgPageSize,
                          marginPts: imgMarginPts,
                          colorFilter: imgColorFilter,
                        },
                        'replace'
                      );
                      onClose();
                    }}
                    className="k-btn k-btn--primary text-xs py-1.5 px-3.5"
                  >
                    <Check className="h-3.5 w-3.5" />
                    Convertir en nouveau PDF
                  </button>
                </div>
              </div>

              {/* PDF -> IMAGES */}
              <div className="k-glass-card p-4 space-y-3">
                <div>
                  <h3 className="text-sm font-semibold text-white flex items-center gap-2">
                    <FileText className="h-4 w-4 text-[var(--k-accent)]" />
                    Convertir ce PDF ({pageCount} pages) en Images
                  </h3>
                  <p className="text-xs text-[var(--k-dim)] mt-0.5">
                    Exportez chaque page en haute définition ou assemblez tout le PDF en une seule image verticale
                  </p>
                </div>

                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onQuickExportFormat('png', false);
                    }}
                    className="k-glass-card p-3 text-left hover:border-[var(--k-accent)] transition"
                  >
                    <div className="text-xs font-semibold text-white">PDF → PNG</div>
                    <div className="text-[11px] text-[var(--k-dim)] mt-0.5">
                      Qualité sans perte
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onQuickExportFormat('jpeg', false);
                    }}
                    className="k-glass-card p-3 text-left hover:border-[var(--k-accent)] transition"
                  >
                    <div className="text-xs font-semibold text-white">PDF → JPEG</div>
                    <div className="text-[11px] text-[var(--k-dim)] mt-0.5">
                      Photos légères .jpg
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onQuickExportFormat('webp', false);
                    }}
                    className="k-glass-card p-3 text-left hover:border-[var(--k-accent)] transition"
                  >
                    <div className="text-xs font-semibold text-white">PDF → WebP</div>
                    <div className="text-[11px] text-[var(--k-dim)] mt-0.5">
                      Format web ultra-compact
                    </div>
                  </button>

                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onQuickExportFormat('png', true);
                    }}
                    className="k-glass-card p-3 text-left hover:border-[var(--k-accent)] transition"
                  >
                    <div className="text-xs font-semibold text-[var(--k-accent)]">
                      Panorama Vertical
                    </div>
                    <div className="text-[11px] text-[var(--k-dim)] mt-0.5">
                      Toutes les pages en 1 image
                    </div>
                  </button>
                </div>
              </div>

              {/* IMPOSITION : 2-UP, 4-UP GRID & MODE LIVRET (BOOKLET) */}
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                <div className="k-glass-card p-4 flex flex-col justify-between gap-3">
                  <div>
                    <div className="text-xs font-semibold text-white flex items-center gap-1.5">
                      <Columns2 className="h-3.5 w-3.5 text-[var(--k-accent)]" />
                      Planche 2 pages (2-up)
                    </div>
                    <div className="text-[11px] text-[var(--k-dim)] mt-1">
                      2 pages côte à côte sur A4 Paysage
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onExportTwoUpPdf();
                    }}
                    className="k-btn k-btn--soft text-xs py-1.5 w-full"
                  >
                    Exporter 2-up
                  </button>
                </div>

                <div className="k-glass-card p-4 flex flex-col justify-between gap-3">
                  <div>
                    <div className="text-xs font-semibold text-white flex items-center gap-1.5">
                      <Grid2x2 className="h-3.5 w-3.5 text-[var(--k-accent)]" />
                      Grille 4 pages (4-up)
                    </div>
                    <div className="text-[11px] text-[var(--k-dim)] mt-1">
                      4 pages en grille 2×2 par feuille A4
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onExportFourUpPdf();
                    }}
                    className="k-btn k-btn--soft text-xs py-1.5 w-full"
                  >
                    Exporter Grille 4-up
                  </button>
                </div>

                <div className="k-glass-card p-4 flex flex-col justify-between gap-3">
                  <div>
                    <div className="text-xs font-semibold text-white flex items-center gap-1.5">
                      <BookOpen className="h-3.5 w-3.5 text-[var(--k-accent)]" />
                      Mode Livret (Booklet)
                    </div>
                    <div className="text-[11px] text-[var(--k-dim)] mt-1">
                      Imposition pliable recto-verso automatique
                    </div>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      onClose();
                      onExportBookletPdf();
                    }}
                    className="k-btn k-btn--primary text-xs py-1.5 w-full"
                  >
                    Exporter Livret
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* TAB 2: OCR LOCAL, MARKDOWN (.MD) READER/CONVERTER & IMAGE EXTRACTION */}
          {tab === 'ocr-md' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2">
                <div className="flex rounded-xl bg-black/40 p-1 border border-white/10 gap-1">
                  <button
                    type="button"
                    onClick={() => setOcrSubMode('extract-text')}
                    className={`px-3 py-1.5 rounded-lg text-xs font-medium transition ${
                      ocrSubMode === 'extract-text'
                        ? 'bg-[var(--k-accent)] text-[#0b0c10] font-semibold'
                        : 'text-[var(--k-muted)] hover:text-white'
                    }`}
                  >
                    PDF → Markdown (.md) / Texte / OCR
                  </button>
                  <button
                    type="button"
                    onClick={() => setOcrSubMode('md-editor')}
                    className={`px-3 py-1.5 rounded-lg text-xs font-medium transition ${
                      ocrSubMode === 'md-editor'
                        ? 'bg-[var(--k-accent)] text-[#0b0c10] font-semibold'
                        : 'text-[var(--k-muted)] hover:text-white'
                    }`}
                  >
                    Lire / Convertir un fichier .MD → PDF
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setOcrSubMode('extract-images');
                      if (extractedImages.length === 0) handleExtractImagesNow();
                    }}
                    className={`px-3 py-1.5 rounded-lg text-xs font-medium transition ${
                      ocrSubMode === 'extract-images'
                        ? 'bg-[var(--k-accent)] text-[#0b0c10] font-semibold'
                        : 'text-[var(--k-muted)] hover:text-white'
                    }`}
                  >
                    Extraire toutes les images du PDF
                  </button>
                </div>
              </div>

              {ocrSubMode === 'extract-text' && (
                <div className="space-y-3">
                  <div className="k-glass-card p-3.5 flex flex-wrap items-center justify-between gap-3">
                    <div className="flex items-center gap-2">
                      <span className="text-xs text-[var(--k-muted)]">Format extrait :</span>
                      {(['markdown', 'plain', 'json'] as const).map((fmt) => (
                        <button
                          key={fmt}
                          type="button"
                          onClick={() => setExtractedFormat(fmt)}
                          className={`k-btn py-1 px-2.5 text-xs ${
                            extractedFormat === fmt ? 'is-active' : ''
                          }`}
                        >
                          {fmt === 'markdown'
                            ? 'Markdown (.md)'
                            : fmt === 'plain'
                            ? 'Texte brut (.txt)'
                            : 'JSON structuré (.json)'}
                        </button>
                      ))}
                      <span className="text-[11px] text-[var(--k-dim)] ml-2">
                        ({extractedWordCount} mots détectés)
                      </span>
                    </div>

                    {/* Local OCR on scanned page */}
                    <div className="flex items-center gap-2">
                      <KaonaSelect
                        value={ocrLang}
                        onChange={(e) => setOcrLang(e.target.value as any)}
                        className="k-input py-1 px-2 text-xs"
                      >
                        <option value="fra+eng">OCR Français + Anglais</option>
                        <option value="fra">OCR Français</option>
                        <option value="eng">OCR Anglais</option>
                      </KaonaSelect>
                      <button
                        type="button"
                        onClick={(e) => {
                          const btn = e.currentTarget;
                          if (btn.dataset.kaonaBusy || isRunningOcr) return;
                          void confirmWork(btn, (c) => {
                            ocrConfirmRef.current = c;
                            return handleRunOcrActivePage().then((ok) => {
                              if (!ok) throw new Error('ocr');
                            });
                          }, {
                            busy: t('motion.working'),
                            done: t('motion.recognized'),
                            fail: t('motion.failed'),
                          })
                            .catch(() => {})
                            .finally(() => {
                              ocrConfirmRef.current = null;
                            });
                        }}
                        aria-busy={isRunningOcr}
                        className="k-btn k-btn--soft text-xs py-1.5 px-3"
                        title="Reconnaître le texte d'un scan ou d'une image sur la page active"
                      >
                        {/* Children stay the same while OCR runs: KaonaMotion.confirm fills with ocrProgress */}
                        <ScanText className="h-3.5 w-3.5 text-[var(--k-accent)]" />
                        {`Lancer OCR sur Page ${activePageIndex + 1}`}
                      </button>
                    </div>
                  </div>

                  {isRunningOcr && (
                    <div className="text-xs text-[var(--k-accent)] px-1">
                      ✦ {ocrStatusText} ({ocrProgress}%)
                    </div>
                  )}

                  <textarea
                    value={extractedContent}
                    onChange={(e) => setExtractedContent(e.target.value)}
                    rows={12}
                    className="k-input w-full font-mono text-xs leading-relaxed p-3.5"
                  />

                  <div className="flex flex-wrap items-center justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard.writeText(extractedContent);
                      }}
                      className="k-btn text-xs py-1.5 px-3"
                    >
                      <Copy className="h-3.5 w-3.5" />
                      Copier dans le presse-papiers
                    </button>
                    <button
                      type="button"
                      onClick={handleDownloadExtractedTextFile}
                      className="k-btn k-btn--primary text-xs py-1.5 px-4"
                    >
                      <Download className="h-3.5 w-3.5" />
                      Enregistrer en .
                      {extractedFormat === 'markdown'
                        ? 'md'
                        : extractedFormat === 'json'
                        ? 'json'
                        : 'txt'}
                    </button>
                  </div>
                </div>
              )}

              {ocrSubMode === 'md-editor' && (
                <div className="space-y-3">
                  <div className="k-glass-card p-3.5 flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <div className="text-xs font-semibold text-white">
                        Lecteur & Convertisseur de fichiers Markdown (.md) / Texte (.txt) → PDF
                      </div>
                      <div className="text-[11px] text-[var(--k-dim)]">
                        Ouvrez un fichier .md illisible ailleurs ou rédigez vos notes pour les convertir en un beau PDF
                      </div>
                    </div>
                    <button
                      type="button"
                      onClick={() => mdFileInputRef.current?.click()}
                      className="k-btn k-btn--soft text-xs py-1.5 px-3"
                    >
                      <Upload className="h-3.5 w-3.5 text-[var(--k-accent)]" />
                      Ouvrir un fichier .md / .txt…
                    </button>
                    <input
                      ref={mdFileInputRef}
                      type="file"
                      accept=".md,.markdown,.txt"
                      onChange={async (e) => {
                        const f = e.target.files?.[0];
                        if (!f) return;
                        const text = await f.text();
                        setMdTitle(f.name.replace(/\.[^.]+$/, ''));
                        setMdEditorText(text);
                        e.target.value = '';
                      }}
                      className="hidden"
                    />
                  </div>

                  <div>
                    <label className="block text-xs text-[var(--k-muted)] mb-1">
                      Titre du document PDF généré
                    </label>
                    <input
                      type="text"
                      value={mdTitle}
                      onChange={(e) => setMdTitle(e.target.value)}
                      className="k-input w-full text-xs"
                    />
                  </div>

                  <textarea
                    value={mdEditorText}
                    onChange={(e) => setMdEditorText(e.target.value)}
                    rows={10}
                    placeholder="# Titre Markdown..."
                    className="k-input w-full font-mono text-xs leading-relaxed p-3.5"
                  />

                  <div className="flex flex-wrap items-center justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        onConvertMarkdownToPdf(mdEditorText, mdTitle, 'merge');
                        onClose();
                      }}
                      className="k-btn text-xs py-1.5 px-3"
                    >
                      Fusionner à la suite du PDF actuel
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        onConvertMarkdownToPdf(mdEditorText, mdTitle, 'replace');
                        onClose();
                      }}
                      className="k-btn k-btn--primary text-xs py-1.5 px-4"
                    >
                      <Check className="h-3.5 w-3.5" />
                      Convertir & Ouvrir dans Kaona Files
                    </button>
                  </div>
                </div>
              )}

              {ocrSubMode === 'extract-images' && (
                <div className="space-y-4">
                  <div className="k-glass-card p-3.5 flex flex-wrap items-center justify-between gap-3">
                    <div>
                      <div className="text-xs font-semibold text-white">
                        {isExtractingImages
                          ? 'Analyse et extraction des images du PDF en cours…'
                          : `${extractedImages.length} image(s) extraite(s) du document`}
                      </div>
                      <div className="text-[11px] text-[var(--k-dim)]">
                        Téléchargez une image individuellement ou toutes les images dans une archive .zip
                      </div>
                    </div>
                    <div className="flex items-center gap-2">
                      <button
                        type="button"
                        onClick={handleExtractImagesNow}
                        className="k-btn text-xs py-1.5 px-3"
                      >
                        Actualiser
                      </button>
                      {extractedImages.length > 0 && (
                        <button
                          type="button"
                          onClick={async () => {
                            const zipBytes = await packExtractedImagesToZip(extractedImages);
                            onSaveExtractedBytes(
                              zipBytes,
                              `images-extraites-kaona-${extractedImages.length}.zip`,
                              'application/zip',
                              'zip'
                            );
                          }}
                          className="k-btn k-btn--primary text-xs py-1.5 px-3.5"
                        >
                          <Download className="h-3.5 w-3.5" />
                          Tout télécharger (.zip)
                        </button>
                      )}
                    </div>
                  </div>

                  <div className="grid grid-cols-2 sm:grid-cols-3 gap-3 max-h-80 overflow-y-auto pr-1">
                    {extractedImages.map((item) => (
                      <div
                        key={item.id}
                        className="k-glass-card p-2.5 flex flex-col justify-between gap-2"
                      >
                        <div className="h-32 rounded-lg bg-white/95 p-1.5 flex items-center justify-center overflow-hidden">
                          <img
                            src={item.dataUrl}
                            alt={item.name}
                            draggable={false}
                            className="max-h-full max-w-full object-contain pointer-events-none"
                          />
                        </div>
                        <div className="flex items-center justify-between">
                          <div>
                            <div className="text-xs font-medium text-white truncate max-w-[130px]">
                              Page {item.pageNumber}
                            </div>
                            <div className="text-[10px] text-[var(--k-dim)] font-mono">
                              {item.width} × {item.height} px
                            </div>
                          </div>
                          <button
                            type="button"
                            onClick={() =>
                              onSaveExtractedBytes(
                                item.bytes,
                                item.name,
                                'image/png',
                                'png'
                              )
                            }
                            className="k-btn py-1 px-2 text-[11px]"
                          >
                            <Download className="h-3 w-3" />
                            PNG
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          )}

          {/* TAB 3: MAGIC WAND (BAGUETTE MAGIQUE), DESKEW & CROP */}
          {tab === 'magic-scan' && (
            <div className="space-y-5">
              {/* MAGIC WAND */}
              <div className="k-glass-card p-4 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div className="flex items-center gap-3">
                    <div className="h-9 w-9 rounded-xl bg-[rgba(var(--k-accent-rgb),0.15)] border border-[var(--k-accent)]/40 flex items-center justify-center text-[var(--k-accent)]">
                      <Wand2 className="h-4 w-4" />
                    </div>
                    <div>
                      <h3 className="text-sm font-semibold text-white">
                        Mode Baguette Magique (Réhaussement Couleurs, Luminosité & Contraste)
                      </h3>
                      <p className="text-xs text-[var(--k-dim)]">
                        Blanchit le fond papier terne, ravive les couleurs et renforce la lisibilité du texte
                      </p>
                    </div>
                  </div>

                  <label className="flex items-center gap-2 text-xs font-semibold text-white cursor-pointer">
                    <input
                      type="checkbox"
                      checked={magic.enabled}
                      onChange={(e) =>
                        onUpdateMagic({ ...magic, enabled: e.target.checked })
                      }
                      className="h-4 w-4 accent-[var(--k-accent)]"
                    />
                    Activer la Baguette Magique
                  </label>
                </div>

                {/* Presets */}
                <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                  {(
                    [
                      { id: 'auto', label: '✨ Auto-Boost', sub: 'Équilibre idéal' },
                      { id: 'vivid', label: '🎨 Couleurs Vives', sub: 'Saturation & éclat' },
                      { id: 'clean-scan', label: '📄 Scan Ultra-Propre', sub: 'Fond blanc pur' },
                      { id: 'warm', label: '☀️ Lecture Confort', sub: 'Ton papier doux' },
                    ] as const
                  ).map((p) => {
                    const active = magic.enabled && magic.preset === p.id;
                    return (
                      <button
                        key={p.id}
                        type="button"
                        onClick={() =>
                          onUpdateMagic({
                            ...magic,
                            enabled: true,
                            preset: p.id,
                          })
                        }
                        className={`k-glass-card p-3 text-left transition ${
                          active
                            ? 'border-[var(--k-accent)] bg-[rgba(var(--k-accent-rgb),0.14)]'
                            : ''
                        }`}
                      >
                        <div className="text-xs font-semibold text-white">{p.label}</div>
                        <div className="text-[11px] text-[var(--k-dim)] mt-0.5">{p.sub}</div>
                      </button>
                    );
                  })}
                </div>

                {/* Fine Sliders */}
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-4 pt-1">
                  <div>
                    <div className="flex justify-between text-xs mb-1">
                      <span className="text-[var(--k-muted)]">Luminosité</span>
                      <span className="font-mono text-white">
                        {magic.brightness > 0 ? `+${magic.brightness}` : magic.brightness}
                      </span>
                    </div>
                    <input
                      type="range"
                      min={-35}
                      max={35}
                      value={magic.brightness}
                      onChange={(e) =>
                        onUpdateMagic({
                          ...magic,
                          enabled: true,
                          brightness: Number(e.target.value),
                        })
                      }
                      className="w-full accent-[var(--k-accent)]"
                    />
                  </div>

                  <div>
                    <div className="flex justify-between text-xs mb-1">
                      <span className="text-[var(--k-muted)]">Contraste</span>
                      <span className="font-mono text-white">
                        {magic.contrast > 0 ? `+${magic.contrast}` : magic.contrast}
                      </span>
                    </div>
                    <input
                      type="range"
                      min={-30}
                      max={50}
                      value={magic.contrast}
                      onChange={(e) =>
                        onUpdateMagic({
                          ...magic,
                          enabled: true,
                          contrast: Number(e.target.value),
                        })
                      }
                      className="w-full accent-[var(--k-accent)]"
                    />
                  </div>

                  <div>
                    <div className="flex justify-between text-xs mb-1">
                      <span className="text-[var(--k-muted)]">Couleurs / Saturation</span>
                      <span className="font-mono text-white">
                        {magic.saturation > 0 ? `+${magic.saturation}%` : `${magic.saturation}%`}
                      </span>
                    </div>
                    <input
                      type="range"
                      min={-100}
                      max={60}
                      value={magic.saturation}
                      onChange={(e) =>
                        onUpdateMagic({
                          ...magic,
                          enabled: true,
                          saturation: Number(e.target.value),
                        })
                      }
                      className="w-full accent-[var(--k-accent)]"
                    />
                  </div>
                </div>

                <div className="flex items-center justify-between pt-1">
                  <label className="flex items-center gap-2 text-xs text-white/90 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={magic.whitenPaper}
                      onChange={(e) =>
                        onUpdateMagic({
                          ...magic,
                          enabled: true,
                          whitenPaper: e.target.checked,
                        })
                      }
                      className="rounded accent-[var(--k-accent)]"
                    />
                    Blanchir automatiquement le fond papier gris/jauni des scans
                  </label>

                  <button
                    type="button"
                    onClick={() =>
                      onUpdateMagic({
                        enabled: false,
                        preset: 'auto',
                        brightness: 0,
                        contrast: 0,
                        saturation: 0,
                        whitenPaper: true,
                      })
                    }
                    className="k-btn text-xs py-1 px-2.5"
                  >
                    <RotateCcw className="h-3 w-3" />
                    Réinitialiser
                  </button>
                </div>
              </div>

              {/* DESKEW (REDRESSEMENT DE SCAN) & CROP */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div className="k-glass-card p-4 space-y-3">
                  <div className="flex items-center justify-between">
                    <div>
                      <div className="text-xs font-semibold text-white">
                        Redressement d’inclinaison (Deskew)
                      </div>
                      <div className="text-[11px] text-[var(--k-dim)]">
                        Redressez une page scannée légèrement de travers
                      </div>
                    </div>
                    <span className="text-xs font-mono font-semibold text-[var(--k-accent)]">
                      {currentDeskew > 0 ? `+${currentDeskew}°` : `${currentDeskew}°`}
                    </span>
                  </div>

                  <input
                    type="range"
                    min={-10}
                    max={10}
                    step={0.2}
                    value={currentDeskew}
                    onChange={(e) => onUpdatePageDeskew(Number(e.target.value), false)}
                    className="w-full accent-[var(--k-accent)]"
                  />

                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <button
                      type="button"
                      onClick={onTriggerAutoDeskew}
                      className="k-btn k-btn--soft text-xs py-1.5 px-3"
                    >
                      <Sparkles className="h-3.5 w-3.5 text-[var(--k-accent)]" />
                      Auto-Deskew (Détecter l’angle)
                    </button>
                    <button
                      type="button"
                      onClick={() => onUpdatePageDeskew(0, true)}
                      className="k-btn text-xs py-1.5 px-2.5"
                    >
                      Remettre à 0°
                    </button>
                  </div>
                </div>

                <div className="k-glass-card p-4 space-y-3 flex flex-col justify-between">
                  <div>
                    <div className="text-xs font-semibold text-white flex items-center gap-1.5">
                      <Crop className="h-3.5 w-3.5 text-[var(--k-accent)]" />
                      Recadrage Manuel & Auto-Crop des marges
                    </div>
                    <div className="text-[11px] text-[var(--k-dim)] mt-1">
                      Rognez les bordures blanches automatiquement ou tracez votre cadre de recadrage directement sur la page
                    </div>
                  </div>

                  <div className="flex flex-wrap items-center gap-2">
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onActivateManualCropTool();
                      }}
                      className="k-btn k-btn--primary text-xs py-1.5 px-3"
                    >
                      <Crop className="h-3.5 w-3.5" />
                      Mode Recadrage Manuel
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        onTriggerAutoCrop(false);
                        onClose();
                      }}
                      className="k-btn k-btn--soft text-xs py-1.5 px-3"
                    >
                      Auto-Crop Page {activePageIndex + 1}
                    </button>
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* TAB 4: SECURITY (PASSWORD LOCK, UNLOCK, SANITIZER & REPAIR) */}
          {tab === 'security' && (
            <div className="space-y-4">
              {/* 1. PROTECT PDF WITH PASSWORD (not in the iPhone app, see platformFeatures) */}
              {isPdfPasswordProtectionAvailable() && (
              <div className="k-glass-card p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <div className="flex items-center gap-2.5">
                    <Lock className="h-4 w-4 text-[var(--k-accent)]" />
                    <div>
                      <h3 className="text-sm font-semibold text-white">
                        Protéger le PDF par Mot de Passe (Chiffrement 128-bit)
                      </h3>
                      <p className="text-xs text-[var(--k-dim)]">
                        Exige un mot de passe à l’ouverture et contrôle les droits d’impression/copie
                      </p>
                    </div>
                  </div>
                  <input
                    type="checkbox"
                    checked={passwordProtected}
                    onChange={(e) =>
                      onUpdateSecuritySettings({ passwordProtected: e.target.checked })
                    }
                    className="h-4 w-4 accent-[var(--k-accent)]"
                  />
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                  <div>
                    <label className="block text-xs text-[var(--k-muted)] mb-1">
                      Mot de passe requis à l’ouverture
                    </label>
                    <input
                      type="password"
                      value={userPassword}
                      onChange={(e) =>
                        onUpdateSecuritySettings({
                          passwordProtected: true,
                          userPassword: e.target.value,
                        })
                      }
                      placeholder="Saisissez un mot de passe fort…"
                      className="k-input w-full text-xs"
                    />
                  </div>

                  <div className="flex flex-col justify-center space-y-1.5 pt-2">
                    <label className="flex items-center gap-2 text-xs text-white/90 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={allowPrinting}
                        onChange={(e) =>
                          onUpdateSecuritySettings({ allowPrinting: e.target.checked })
                        }
                        className="rounded accent-[var(--k-accent)]"
                      />
                      Autoriser l’impression du document
                    </label>
                    <label className="flex items-center gap-2 text-xs text-white/90 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={allowCopying}
                        onChange={(e) =>
                          onUpdateSecuritySettings({ allowCopying: e.target.checked })
                        }
                        className="rounded accent-[var(--k-accent)]"
                      />
                      Autoriser la copie du texte
                    </label>
                    <label className="flex items-center gap-2 text-xs text-white/90 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={allowModifying}
                        onChange={(e) =>
                          onUpdateSecuritySettings({ allowModifying: e.target.checked })
                        }
                        className="rounded accent-[var(--k-accent)]"
                      />
                      Autoriser la modification
                    </label>
                  </div>
                </div>

                <div className="flex justify-end">
                  <button
                    type="button"
                    disabled={!userPassword.trim()}
                    onClick={() => {
                      onClose();
                      onExportProtectedPdfNow();
                    }}
                    className="k-btn k-btn--primary text-xs py-1.5 px-4"
                  >
                    <Lock className="h-3.5 w-3.5" />
                    Exporter le PDF verrouillé maintenant
                  </button>
                </div>
              </div>
              )}

              {/* 2. UNLOCK PASSWORD-PROTECTED PDF */}
              <div className="k-glass-card p-4 space-y-3">
                <div className="flex items-center gap-2.5">
                  <Unlock className="h-4 w-4 text-emerald-400" />
                  <div>
                    <h3 className="text-sm font-semibold text-white">
                      Déverrouiller définitivement un PDF protégé par mot de passe
                    </h3>
                    <p className="text-xs text-[var(--k-dim)]">
                      Sélectionnez un PDF verrouillé, saisissez son code une seule fois et obtenez une copie libre sans mot de passe
                    </p>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 items-end">
                  <div>
                    <button
                      type="button"
                      onClick={() => unlockInputRef.current?.click()}
                      className="k-btn k-btn--soft w-full text-xs py-2"
                    >
                      <Upload className="h-3.5 w-3.5" />
                      {unlockFile ? unlockFile.name : 'Choisir le PDF verrouillé…'}
                    </button>
                    <input
                      ref={unlockInputRef}
                      type="file"
                      accept=".pdf"
                      onChange={(e) => {
                        const f = e.target.files?.[0];
                        if (f) setUnlockFile(f);
                      }}
                      className="hidden"
                    />
                  </div>

                  <div>
                    <label className="block text-xs text-[var(--k-muted)] mb-1">
                      Mot de passe actuel du fichier
                    </label>
                    <input
                      type="password"
                      value={unlockPasswordInput}
                      onChange={(e) => setUnlockPasswordInput(e.target.value)}
                      placeholder="Mot de passe du PDF…"
                      className="k-input w-full text-xs"
                    />
                  </div>

                  <button
                    type="button"
                    disabled={!unlockFile}
                    onClick={() => {
                      if (!unlockFile) return;
                      onUnlockProtectedPdfFile(unlockFile, unlockPasswordInput);
                      onClose();
                    }}
                    className="k-btn k-btn--primary text-xs py-2"
                  >
                    <Unlock className="h-3.5 w-3.5" />
                    Déverrouiller & Ouvrir
                  </button>
                </div>
              </div>

              {/* 3. SANITIZER ANTI-TRACKING & REPAIR CORRUPTED PDF */}
              <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                <div className="k-glass-card p-4 flex flex-col justify-between gap-3">
                  <div>
                    <div className="text-xs font-semibold text-white flex items-center gap-1.5">
                      <ShieldAlert className="h-3.5 w-3.5 text-amber-300" />
                      Nettoyage Anti-Tracking (Sanitizer)
                    </div>
                    <p className="text-[11px] text-[var(--k-dim)] mt-1">
                      Supprime les scripts JavaScript, formulaires cachés, balises XMP et historiques invisibles
                    </p>
                  </div>
                  <div className="flex items-center justify-between">
                    <label className="flex items-center gap-2 text-xs text-white/90 cursor-pointer">
                      <input
                        type="checkbox"
                        checked={sanitizeAntiTracking}
                        onChange={(e) =>
                          onUpdateSecuritySettings({
                            sanitizeAntiTracking: e.target.checked,
                          })
                        }
                        className="rounded accent-[var(--k-accent)]"
                      />
                      Toujours nettoyer à l’export
                    </label>
                    <button
                      type="button"
                      onClick={() => {
                        onSanitizeAndRepairCurrentPdf(false);
                        onClose();
                      }}
                      className="k-btn k-btn--soft text-xs py-1.5 px-3"
                    >
                      Purger maintenant
                    </button>
                  </div>
                </div>

                <div className="k-glass-card p-4 flex flex-col justify-between gap-3">
                  <div>
                    <div className="text-xs font-semibold text-white flex items-center gap-1.5">
                      <Wrench className="h-3.5 w-3.5 text-[var(--k-accent)]" />
                      Réparer un PDF corrompu / Aplatir
                    </div>
                    <p className="text-[11px] text-[var(--k-dim)] mt-1">
                      Reconstruit intégralement les flux et la table XRef d’un PDF endommagé ou mal formé
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={() => {
                      onSanitizeAndRepairCurrentPdf(true);
                      onClose();
                    }}
                    className="k-btn k-btn--soft text-xs py-1.5 w-full"
                  >
                    Réparer & Reconstruire le PDF
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* TAB 5: QR CODE GENERATOR */}
          {tab === 'qrcode' && (
            <div className="space-y-4">
              <div className="grid grid-cols-1 sm:grid-cols-3 gap-4">
                <div className="sm:col-span-2 space-y-3">
                  <div>
                    <label className="block text-xs text-[var(--k-muted)] mb-1">
                      Lien URL, Texte, Référence contrat ou vCard du QR Code
                    </label>
                    <input
                      type="text"
                      value={qrContent}
                      onChange={(e) => setQrContent(e.target.value)}
                      placeholder="https://..."
                      className="k-input w-full text-xs"
                    />
                  </div>

                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs text-[var(--k-muted)] mb-1">
                        Légende sous le QR Code (optionnel)
                      </label>
                      <input
                        type="text"
                        value={qrCaption}
                        onChange={(e) => setQrCaption(e.target.value)}
                        placeholder="ex: VÉRIFIÉ KAONA"
                        className="k-input w-full text-xs"
                      />
                    </div>

                    <div className="flex items-center justify-between pt-5">
                      <div className="flex items-center gap-2">
                        <span className="text-xs text-[var(--k-muted)]">Couleur :</span>
                        <input
                          type="color"
                          value={qrColor}
                          onChange={(e) => setQrColor(e.target.value)}
                          className="h-7 w-9 cursor-pointer bg-transparent border-0"
                        />
                      </div>
                      <label className="flex items-center gap-2 text-xs text-white/90 cursor-pointer">
                        <input
                          type="checkbox"
                          checked={qrLightBg}
                          onChange={(e) => setQrLightBg(e.target.checked)}
                          className="rounded accent-[var(--k-accent)]"
                        />
                        Fond blanc
                      </label>
                    </div>
                  </div>
                </div>

                <div className="rounded-xl bg-white p-4 flex flex-col items-center justify-center shadow-inner">
                  {qrPreviewUrl && (
                    <img
                      src={qrPreviewUrl}
                      alt="Aperçu QR Code"
                      draggable={false}
                      className="max-h-36 object-contain pointer-events-none"
                    />
                  )}
                </div>
              </div>

              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() => {
                    if (qrPreviewUrl) {
                      onPlaceQrCodeDataUrl(qrPreviewUrl);
                      onClose();
                    }
                  }}
                  className="k-btn k-btn--primary px-5 py-2 text-xs"
                >
                  <Check className="h-4 w-4" />
                  Apposer ce QR Code sur la Page {activePageIndex + 1}
                </button>
              </div>
            </div>
          )}

          {/* TAB 6: STAMPS */}
          {tab === 'stamps' && (
            <div className="space-y-5">
              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-[var(--k-dim)] mb-2.5">
                  Modèles de tampons (Cliquez pour personnaliser)
                </label>
                <div className="grid grid-cols-2 sm:grid-cols-3 gap-2.5">
                  {STAMP_PRESETS.map((preset) => (
                    <button
                      key={preset.id}
                      type="button"
                      onClick={() => {
                        setCustomStampLabel(preset.label);
                        setCustomStampSubtext(preset.subtext);
                        setCustomStampColor(preset.color);
                      }}
                      className="k-glass-card p-3 text-left transition"
                    >
                      <div
                        style={{ color: preset.color }}
                        className="text-xs font-extrabold tracking-wider"
                      >
                        {preset.label}
                      </div>
                      <div className="text-[10px] text-[var(--k-dim)] mt-0.5">
                        {preset.subtext}
                      </div>
                    </button>
                  ))}
                </div>
              </div>

              <div className="k-glass-card grid grid-cols-1 sm:grid-cols-3 gap-4 p-4">
                <div>
                  <label className="block text-xs text-[var(--k-muted)] mb-1">
                    Texte principal
                  </label>
                  <input
                    type="text"
                    value={customStampLabel}
                    onChange={(e) => setCustomStampLabel(e.target.value)}
                    className="k-input w-full"
                  />
                </div>
                <div>
                  <label className="block text-xs text-[var(--k-muted)] mb-1">
                    Sous-titre / Service
                  </label>
                  <input
                    type="text"
                    value={customStampSubtext}
                    onChange={(e) => setCustomStampSubtext(e.target.value)}
                    className="k-input w-full"
                  />
                </div>
                <div className="flex flex-col justify-between">
                  <div className="flex items-center justify-between">
                    <span className="text-xs text-[var(--k-muted)]">Couleur d’encre :</span>
                    <input
                      type="color"
                      value={customStampColor}
                      onChange={(e) => setCustomStampColor(e.target.value)}
                      className="h-7 w-10 cursor-pointer bg-transparent border-0"
                    />
                  </div>
                  <label className="flex items-center gap-2 text-xs text-white/90 cursor-pointer mt-2">
                    <input
                      type="checkbox"
                      checked={includeStampDate}
                      onChange={(e) => setIncludeStampDate(e.target.checked)}
                      className="rounded accent-[var(--k-accent)]"
                    />
                    Inclure la date du jour
                  </label>
                </div>
              </div>

              <div className="rounded-xl bg-white p-5 flex flex-col items-center justify-center shadow-inner">
                <img
                  src={previewStampUrl}
                  alt="Aperçu du tampon"
                  draggable={false}
                  className="max-h-24 object-contain pointer-events-none"
                />
              </div>

              <div className="flex justify-end">
                <button
                  type="button"
                  onClick={() => {
                    onPlaceStampDataUrl(previewStampUrl);
                    onClose();
                  }}
                  className="k-btn k-btn--primary px-5 py-2"
                >
                  <Check className="h-4 w-4" />
                  Apposer le tampon sur la Page {activePageIndex + 1}
                </button>
              </div>
            </div>
          )}

          {/* TAB 7: WATERMARK */}
          {tab === 'watermark' && (
            <div className="space-y-4">
              <label className="k-glass-card flex items-center justify-between p-4 cursor-pointer">
                <div>
                  <div className="text-sm font-semibold text-white">
                    Activer le filigrane sur tout le document
                  </div>
                  <div className="text-xs text-[var(--k-dim)]">
                    S’applique automatiquement aux {pageCount} page(s) lors de l’export
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={watermark.enabled}
                  onChange={(e) =>
                    onUpdateWatermark({ ...watermark, enabled: e.target.checked })
                  }
                  className="h-4 w-4 accent-[var(--k-accent)]"
                />
              </label>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs text-[var(--k-muted)] mb-1">
                    Texte du filigrane
                  </label>
                  <input
                    type="text"
                    value={watermark.text}
                    onChange={(e) =>
                      onUpdateWatermark({ ...watermark, text: e.target.value })
                    }
                    placeholder="ex: CONFIDENTIEL — NE PAS DIFFUSER"
                    className="k-input w-full"
                  />
                </div>
                <div>
                  <label className="block text-xs text-[var(--k-muted)] mb-1">
                    Positionnement
                  </label>
                  <KaonaSelect
                    value={watermark.position}
                    onChange={(e) =>
                      onUpdateWatermark({
                        ...watermark,
                        position: e.target.value as WatermarkConfig['position'],
                      })
                    }
                    className="k-input w-full"
                  >
                    <option value="diagonal">En diagonale</option>
                    <option value="center">Centré horizontalement</option>
                    <option value="header">En-tête de page</option>
                    <option value="footer">Pied de page</option>
                  </KaonaSelect>
                </div>
                <div>
                  <label className="block text-xs text-[var(--k-muted)] mb-1">
                    Opacité ({Math.round(watermark.opacity * 100)}%)
                  </label>
                  <input
                    type="range"
                    min={0.05}
                    max={0.85}
                    step={0.05}
                    value={watermark.opacity}
                    onChange={(e) =>
                      onUpdateWatermark({
                        ...watermark,
                        opacity: Number(e.target.value),
                      })
                    }
                    className="w-full accent-[var(--k-accent)]"
                  />
                </div>
                <div>
                  <label className="block text-xs text-[var(--k-muted)] mb-1">
                    Taille ({watermark.fontSize}pt) & Couleur
                  </label>
                  <div className="flex items-center gap-3">
                    <input
                      type="range"
                      min={18}
                      max={96}
                      value={watermark.fontSize}
                      onChange={(e) =>
                        onUpdateWatermark({
                          ...watermark,
                          fontSize: Number(e.target.value),
                        })
                      }
                      className="flex-1 accent-[var(--k-accent)]"
                    />
                    <input
                      type="color"
                      value={watermark.color}
                      onChange={(e) =>
                        onUpdateWatermark({ ...watermark, color: e.target.value })
                      }
                      className="h-7 w-10 cursor-pointer bg-transparent border-0"
                    />
                  </div>
                </div>
              </div>
            </div>
          )}

          {/* TAB 8: METADATA */}
          {tab === 'metadata' && (
            <div className="space-y-4">
              <div className="k-glass-card flex items-center justify-between p-3.5 border-amber-400/30">
                <div className="text-xs text-amber-200/90">
                  Modifiez les propriétés internes du PDF ou purgez toutes les métadonnées avant envoi.
                </div>
                <button
                  type="button"
                  onClick={handleStripMetadata}
                  className="k-btn text-xs text-amber-200"
                >
                  <ShieldAlert className="h-3.5 w-3.5" />
                  Purger les métadonnées
                </button>
              </div>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
                <div>
                  <label className="block text-xs text-[var(--k-muted)] mb-1">Titre</label>
                  <input
                    type="text"
                    value={metadata.title}
                    onChange={(e) =>
                      onUpdateMetadata({ ...metadata, title: e.target.value })
                    }
                    className="k-input w-full"
                  />
                </div>
                <div>
                  <label className="block text-xs text-[var(--k-muted)] mb-1">Auteur</label>
                  <input
                    type="text"
                    value={metadata.author}
                    onChange={(e) =>
                      onUpdateMetadata({ ...metadata, author: e.target.value })
                    }
                    className="k-input w-full"
                  />
                </div>
                <div>
                  <label className="block text-xs text-[var(--k-muted)] mb-1">Sujet</label>
                  <input
                    type="text"
                    value={metadata.subject}
                    onChange={(e) =>
                      onUpdateMetadata({ ...metadata, subject: e.target.value })
                    }
                    className="k-input w-full"
                  />
                </div>
                <div>
                  <label className="block text-xs text-[var(--k-muted)] mb-1">
                    Mots-clés (séparés par des virgules)
                  </label>
                  <input
                    type="text"
                    value={metadata.keywords}
                    onChange={(e) =>
                      onUpdateMetadata({ ...metadata, keywords: e.target.value })
                    }
                    className="k-input w-full"
                  />
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
