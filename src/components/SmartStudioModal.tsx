import React, { useEffect, useRef, useState } from 'react';
import JSZip from 'jszip';
import {
  X,
  Table,
  Receipt,
  Paperclip,
  Image as ImageIcon,
  IdCard,
  Scissors,
  Download,
  Copy,
  Check,
  Sparkles,
  RotateCw,
  Upload,
  FileSpreadsheet,
  Leaf,
  Plus,
  Trash2,
  FolderOpen,
  Smartphone,
  Pipette,
  Type,
  Wand2,
} from 'lucide-react';
import type {
  ColorFilterMode,
  DocumentFontSummaryItem,
  ExtractedImageItem,
  ExtractedTableData,
  FacturXInvoiceSummary,
  IdCardRectoVersoConfig,
  InspectedColorAndFontSample,
  LoadedSourceDoc,
  PageAnnotation,
  PageDescriptor,
  PdfAttachmentItem,
  PdfBookmarkItem,
  PerspectiveQuadPoints,
  SmartSplitConfig,
  SmartphoneScanConfig,
} from '../types/pdf';
import { formatBytes, renderPageToCanvas } from '../utils/pdfEngine';
import {
  autoDetectDocumentQuadCorners,
  buildA4PdfBytesFromScanCanvas,
  extractAllDocumentFontsSummary,
  getDefaultQuadPoints,
  warpPerspectiveAndCleanScanToCanvas,
} from '../utils/pdfPrecisionTools';
import {
  convertTableToCsvBytes,
  convertTableToMarkdown,
  embedFacturXAndAttachmentsIntoPdfBytes,
  extractFullQualityNativeImagesFromPdf,
  extractTablesFromPdfWorkspace,
  generateFacturXXmlString,
  generateIdCardRectoVersoPdfBytes,
  inspectFacturXAndAttachments,
  packageSplitChunksToZip,
  smartSplitPdfBytes,
  type SmartSplitChunk,
} from '../utils/pdfSmartSuite';
import { KaonaSelect } from './KaonaSelect';
import { redactionSafeWorkspace } from '../utils/redactionSafeWorkspace';

export type SmartStudioTab =
  | 'smartphone-scan'
  | 'fonts-colors'
  | 'tables'
  | 'facturx-files'
  | 'recto-verso'
  | 'smart-split';

interface SmartStudioModalProps {
  isOpen: boolean;
  initialTab: SmartStudioTab;
  sourceDocs: LoadedSourceDoc[];
  pages: PageDescriptor[];
  /** Workspace annotations: with a redaction, extractions read the compiled PDF. */
  annotations: PageAnnotation[];
  bookmarks: PdfBookmarkItem[];
  activePageIndex: number;
  docTitle: string;
  currentColorFilter: ColorFilterMode;
  inspectedSamples: InspectedColorAndFontSample[];
  onClearInspectedSamples: () => void;
  onActivateEyedropperTool: () => void;
  onReplaceCurrentPageWithPdfBytes: (pdfBytes: Uint8Array) => Promise<void>;
  onClose: () => void;
  onChangeColorFilter: (mode: ColorFilterMode) => void;
  onCompileCurrentWorkspacePdf: () => Promise<Uint8Array>;
  onSaveBytesToDisk: (
    bytes: Uint8Array,
    defaultFilename: string,
    filters?: Array<{ name: string; extensions: string[] }>
  ) => Promise<void>;
  onOpenGeneratedPdfInNewTab: (bytes: Uint8Array, tabTitle: string) => Promise<void>;
  onShowToast: (msg: string) => void;
}

export const SmartStudioModal: React.FC<SmartStudioModalProps> = ({
  isOpen,
  initialTab,
  sourceDocs,
  pages,
  annotations,
  bookmarks,
  activePageIndex,
  docTitle,
  currentColorFilter,
  inspectedSamples,
  onClearInspectedSamples,
  onActivateEyedropperTool,
  onReplaceCurrentPageWithPdfBytes,
  onClose,
  onChangeColorFilter,
  onCompileCurrentWorkspacePdf,
  onSaveBytesToDisk,
  onOpenGeneratedPdfInNewTab,
  onShowToast,
}) => {
  const [tab, setTab] = useState<SmartStudioTab>(initialTab);

  // ─── Tab 0A: Smartphone Photo → Perfect A4 Scan State ───
  const [scanSourceMode, setScanSourceMode] = useState<'active-page' | 'uploaded-photo'>(
    'active-page'
  );
  const [uploadedPhotoDataUrl, setUploadedPhotoDataUrl] = useState<string | null>(null);
  const [uploadedPhotoName, setUploadedPhotoName] = useState<string>('');
  const [scanConfig, setScanConfig] = useState<SmartphoneScanConfig>({
    quad: getDefaultQuadPoints(),
    boostContrast: true,
    contrastStrength: 68,
    ultraReadableBw: false,
    removeShadows: true,
  });
  const [draggingCorner, setDraggingCorner] = useState<
    keyof PerspectiveQuadPoints | null
  >(null);
  const [isApplyingScan, setIsApplyingScan] = useState<boolean>(false);
  const scanSourceCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const scanPreviewCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const scanPhotoInputRef = useRef<HTMLInputElement | null>(null);

  // ─── Tab 0B: Font Detector & Color Eyedropper State ───
  const [docFonts, setDocFonts] = useState<DocumentFontSummaryItem[]>([]);
  const [isScanningFonts, setIsScanningFonts] = useState<boolean>(false);

  // ─── Tab 1: Table Extractor State ───
  const [tables, setTables] = useState<ExtractedTableData[]>([]);
  const [selectedTableIdx, setSelectedTableIdx] = useState<number>(0);
  const [scanScope, setScanScope] = useState<'active-page' | 'all-pages'>('all-pages');
  const [isScanningTables, setIsScanningTables] = useState<boolean>(false);
  const [copiedMd, setCopiedMd] = useState<boolean>(false);

  // ─── Tab 2: Factur-X, Attachments & Full-Res Images State ───
  const [attachments, setAttachments] = useState<PdfAttachmentItem[]>([]);
  const [invoice, setInvoice] = useState<FacturXInvoiceSummary>({
    isFacturXOrInvoice: true,
    hasEmbeddedXml: false,
    profile: 'Factur-X 1.0 / EN 16931',
    invoiceNumber: 'FAC-2026-0042',
    issueDate: new Date().toLocaleDateString('fr-FR'),
    dueDate: new Date(Date.now() + 30 * 86400000).toLocaleDateString('fr-FR'),
    sellerName: 'Kaona Studio SAS',
    sellerSiret: '123 456 789 00012',
    sellerVat: 'FR 00 123456789',
    buyerName: 'Client Professionnel',
    buyerSiret: '',
    currency: 'EUR',
    totalTaxBasisHt: '2400.00',
    totalTaxTva: '480.00',
    totalAmountTtc: '2880.00',
    iban: 'FR00 0000 0000 0000 0000 0000 000',
    lineItems: [],
  });
  const [fullResImages, setFullResImages] = useState<ExtractedImageItem[]>([]);
  const [isExtractingImages, setIsExtractingImages] = useState<boolean>(false);
  const [isExportingFacturX, setIsExportingFacturX] = useState<boolean>(false);
  const attachFileInputRef = useRef<HTMLInputElement | null>(null);

  // ─── Tab 3: Recto-Verso & ID Card Composer State ───
  const [rvConfig, setRvConfig] = useState<IdCardRectoVersoConfig>({
    layoutMode: 'single-a4',
    documentPreset: 'id-card',
    rectoSourceType: 'workspace-page',
    rectoWorkspacePageIndex: 0,
    rectoRotation: 0,
    rectoScale: 1.0,
    versoSourceType: 'workspace-page',
    versoWorkspacePageIndex: Math.min(1, Math.max(0, pages.length - 1)),
    versoRotation: 0,
    versoScale: 1.0,
    antiFraudWatermarkEnabled: true,
    antiFraudRecipient: 'Dossier Administratif / Location',
    antiFraudDate: new Date().toLocaleDateString('fr-FR'),
    showCutGuides: true,
    headerTitle: 'JUSTIFICATIF OFFICIEL RECTO / VERSO',
  });
  const [isBuildingRv, setIsBuildingRv] = useState<boolean>(false);
  const rectoUploadRef = useRef<HTMLInputElement | null>(null);
  const versoUploadRef = useRef<HTMLInputElement | null>(null);

  // ─── Tab 4: Smart Split & Eco-Ink State ───
  const [splitConfig, setSplitConfig] = useState<SmartSplitConfig>({
    mode: 'by-chapters',
    maxSizeMb: 5,
    everyNPages: 1,
    customRanges: `1-${Math.max(1, pages.length)}`,
  });
  const [splitChunks, setSplitChunks] = useState<SmartSplitChunk[]>([]);
  const [isSplitting, setIsSplitting] = useState<boolean>(false);

  useEffect(() => {
    if (isOpen) {
      setTab(initialTab);
    }
  }, [isOpen, initialTab]);

  // Render Smartphone Scan source canvas & warped A4 preview when on 'smartphone-scan' tab
  useEffect(() => {
    if (!isOpen || tab !== 'smartphone-scan') return;
    let cancelled = false;

    async function renderSourceAndPreview() {
      const srcCanvas = scanSourceCanvasRef.current;
      const outCanvas = scanPreviewCanvasRef.current;
      if (!srcCanvas || !outCanvas) return;

      if (scanSourceMode === 'uploaded-photo' && uploadedPhotoDataUrl) {
        await new Promise<void>((resolve) => {
          const img = new Image();
          img.onload = () => {
            const maxDim = 960;
            const scale = Math.min(1, maxDim / Math.max(img.width, img.height, 1));
            srcCanvas.width = Math.max(64, Math.round(img.width * scale));
            srcCanvas.height = Math.max(64, Math.round(img.height * scale));
            const ctx = srcCanvas.getContext('2d');
            if (ctx) {
              ctx.drawImage(img, 0, 0, srcCanvas.width, srcCanvas.height);
            }
            resolve();
          };
          img.onerror = () => resolve();
          img.src = uploadedPhotoDataUrl;
        });
      } else {
        const activePage = pages[activePageIndex];
        const srcDoc = activePage
          ? sourceDocs.find((s) => s.id === activePage.sourceDocId)
          : undefined;
        if (activePage && srcDoc) {
          await renderPageToCanvas(srcDoc, activePage, srcCanvas, 1.3, false);
        }
      }

      if (!cancelled) {
        warpPerspectiveAndCleanScanToCanvas(
          srcCanvas,
          outCanvas,
          scanConfig,
          620,
          877
        );
      }
    }

    renderSourceAndPreview();
    return () => {
      cancelled = true;
    };
  }, [
    isOpen,
    tab,
    scanSourceMode,
    uploadedPhotoDataUrl,
    scanConfig,
    pages,
    sourceDocs,
    activePageIndex,
  ]);

  // Extract all fonts when opening 'fonts-colors' tab
  useEffect(() => {
    if (!isOpen || tab !== 'fonts-colors') return;
    let cancelled = false;
    setIsScanningFonts(true);
    extractAllDocumentFontsSummary(sourceDocs, pages)
      .then((res) => {
        if (!cancelled) setDocFonts(res);
      })
      .finally(() => {
        if (!cancelled) setIsScanningFonts(false);
      });
    return () => {
      cancelled = true;
    };
  }, [isOpen, tab, sourceDocs, pages]);

  // Run Table Extraction when opening 'tables' tab
  useEffect(() => {
    if (!isOpen || tab !== 'tables') return;
    let cancelled = false;
    setIsScanningTables(true);
    redactionSafeWorkspace({ sourceDocs, pages, annotations })
      .then((view) =>
        extractTablesFromPdfWorkspace(
          view.sourceDocs,
          view.pages,
          scanScope === 'active-page' ? activePageIndex : undefined
        )
      )
      .then((res) => {
        if (cancelled) return;
        setTables(res);
        setSelectedTableIdx(0);
      })
      .catch(() => {
        if (!cancelled) setTables([]);
      })
      .finally(() => {
        if (!cancelled) setIsScanningTables(false);
      });
    return () => {
      cancelled = true;
    };
  }, [isOpen, tab, sourceDocs, pages, annotations, scanScope, activePageIndex]);

  // Run Factur-X & Attachments inspection when opening 'facturx-files' tab
  useEffect(() => {
    if (!isOpen || tab !== 'facturx-files') return;
    let cancelled = false;
    inspectFacturXAndAttachments(sourceDocs, pages).then((res) => {
      if (cancelled) return;
      setAttachments(res.attachments);
      setInvoice(res.invoice);
    });
    return () => {
      cancelled = true;
    };
  }, [isOpen, tab, sourceDocs, pages]);

  if (!isOpen) return null;

  const activeTable = tables[selectedTableIdx] || null;

  const handleUpdateTableCell = (rowIdx: number, colIdx: number, value: string) => {
    if (!activeTable) return;
    const nextRows = activeTable.rows.map((r, rI) =>
      rI === rowIdx ? r.map((c, cI) => (cI === colIdx ? value : c)) : r
    );
    const nextTables = tables.map((t, idx) =>
      idx === selectedTableIdx ? { ...t, rows: nextRows } : t
    );
    setTables(nextTables);
  };

  const handleAddTableRow = () => {
    if (!activeTable) return;
    const emptyRow = new Array(activeTable.headers.length).fill('');
    const nextRows = [...activeTable.rows, emptyRow];
    const nextTables = tables.map((t, idx) =>
      idx === selectedTableIdx
        ? { ...t, rows: nextRows, rowCount: nextRows.length }
        : t
    );
    setTables(nextTables);
  };

  const handleExportTableCsv = async (sep: ';' | ',' | '\t', ext: string) => {
    if (!activeTable) return;
    const bytes = convertTableToCsvBytes(activeTable, sep);
    const defaultName = `${docTitle.replace(/\s+/g, '_')}_Page_${
      activeTable.pageNumber
    }.${ext}`;
    await onSaveBytesToDisk(bytes, defaultName, [
      { name: `Tableau (${ext.toUpperCase()})`, extensions: [ext] },
    ]);
    onShowToast(`Tableau exporté en .${ext} (compatible Excel)`);
  };

  const handleCopyTableMarkdown = () => {
    if (!activeTable) return;
    const md = convertTableToMarkdown(activeTable);
    navigator.clipboard.writeText(md).catch(() => {});
    setCopiedMd(true);
    setTimeout(() => setCopiedMd(false), 2000);
    onShowToast('Tableau copié au format Markdown');
  };

  const handleExtractAllNativeImages = async () => {
    setIsExtractingImages(true);
    try {
      const view = await redactionSafeWorkspace({ sourceDocs, pages, annotations });
      const imgs = await extractFullQualityNativeImagesFromPdf(view.sourceDocs, view.pages);
      setFullResImages(imgs);
      onShowToast(`${imgs.length} image(s) pleine qualité extraite(s)`);
    } catch {
      onShowToast('Extraction impossible : le document caviardé n’a pas pu être préparé.');
    } finally {
      setIsExtractingImages(false);
    }
  };

  const handleDownloadAllImagesZip = async () => {
    if (fullResImages.length === 0) return;
    const zip = new JSZip();
    for (const img of fullResImages) {
      zip.file(img.name, img.bytes);
    }
    const zipBytes = await zip.generateAsync({
      type: 'uint8array',
      compression: 'DEFLATE',
    });
    await onSaveBytesToDisk(
      zipBytes,
      `${docTitle.replace(/\s+/g, '_')}_Images_Pleine_Qualite.zip`,
      [{ name: 'Archive ZIP', extensions: ['zip'] }]
    );
    onShowToast('Toutes les images pleine qualité ont été exportées en .zip');
  };

  const handleAttachUserFiles = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    const added: PdfAttachmentItem[] = [];
    for (const f of Array.from(fileList)) {
      const ab = await f.arrayBuffer();
      added.push({
        id: `user_att_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        filename: f.name,
        mimeType: f.type || 'application/octet-stream',
        sizeBytes: ab.byteLength,
        bytes: new Uint8Array(ab),
      });
    }
    setAttachments((prev) => [...prev, ...added]);
    onShowToast(`${added.length} pièce(s) jointe(s) prête(s) à être intégrée(s) au PDF`);
  };

  const handleExportFacturXPdf = async () => {
    setIsExportingFacturX(true);
    try {
      const baseBytes = await onCompileCurrentWorkspacePdf();
      const hybridBytes = await embedFacturXAndAttachmentsIntoPdfBytes(
        baseBytes,
        invoice,
        attachments
      );
      await onSaveBytesToDisk(
        hybridBytes,
        `${docTitle.replace(/\s+/g, '_')}_Factur-X.pdf`,
        [{ name: 'PDF Hybride Factur-X', extensions: ['pdf'] }]
      );
      onShowToast('PDF Hybride Factur-X (avec XML EN 16931 & pièces jointes) exporté !');
    } finally {
      setIsExportingFacturX(false);
    }
  };

  const handleUploadSideImage = (
    side: 'recto' | 'verso',
    file: File | undefined
  ) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      const dataUrl = String(reader.result || '');
      if (side === 'recto') {
        setRvConfig((prev) => ({
          ...prev,
          rectoSourceType: 'upload',
          rectoDataUrl: dataUrl,
          rectoName: file.name,
        }));
      } else {
        setRvConfig((prev) => ({
          ...prev,
          versoSourceType: 'upload',
          versoDataUrl: dataUrl,
          versoName: file.name,
        }));
      }
    };
    reader.readAsDataURL(file);
  };

  const handleBuildRectoVerso = async (action: 'open-tab' | 'save-disk') => {
    setIsBuildingRv(true);
    try {
      const view = await redactionSafeWorkspace({ sourceDocs, pages, annotations });
      const pdfBytes = await generateIdCardRectoVersoPdfBytes(
        rvConfig,
        view.sourceDocs,
        view.pages
      );
      const label =
        rvConfig.layoutMode === 'single-a4'
          ? 'Planche_Recto_Verso_A4'
          : 'Document_Recto_Verso_2Pages';

      if (action === 'open-tab') {
        await onOpenGeneratedPdfInNewTab(pdfBytes, `${label}.pdf`);
        onClose();
      } else {
        await onSaveBytesToDisk(pdfBytes, `${label}.pdf`, [
          { name: 'Document PDF', extensions: ['pdf'] },
        ]);
        onShowToast('Planche Recto-Verso exportée avec succès !');
      }
    } finally {
      setIsBuildingRv(false);
    }
  };

  const handlePreviewSmartSplit = async () => {
    setIsSplitting(true);
    try {
      const compiled = await onCompileCurrentWorkspacePdf();
      const chunks = await smartSplitPdfBytes(
        compiled,
        bookmarks,
        splitConfig,
        docTitle
      );
      setSplitChunks(chunks);
      onShowToast(`${chunks.length} fichier(s) PDF généré(s) par le découpage intelligent`);
    } finally {
      setIsSplitting(false);
    }
  };

  const handleDownloadAllSplitChunksZip = async () => {
    if (splitChunks.length === 0) return;
    const zipBytes = await packageSplitChunksToZip(splitChunks);
    await onSaveBytesToDisk(
      zipBytes,
      `${docTitle.replace(/\s+/g, '_')}_Decoupage_Intelligent.zip`,
      [{ name: 'Archive ZIP', extensions: ['zip'] }]
    );
    onShowToast('Archive ZIP des chapitres/lots téléchargée !');
  };

  const handleUploadScanPhoto = (file: File | undefined) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      setUploadedPhotoDataUrl(String(reader.result || ''));
      setUploadedPhotoName(file.name);
      setScanSourceMode('uploaded-photo');
      onShowToast(`Photo « ${file.name} » chargée dans le Studio Scan A4`);
    };
    reader.readAsDataURL(file);
  };

  const handleAutoDetectQuadCorners = () => {
    const srcCanvas = scanSourceCanvasRef.current;
    if (!srcCanvas) return;
    const detected = autoDetectDocumentQuadCorners(srcCanvas);
    setScanConfig((prev) => ({ ...prev, quad: detected }));
    onShowToast('✨ 4 coins de la feuille détectés automatiquement !');
  };

  const handleBuildScanA4Pdf = async (
    action: 'replace-page' | 'open-tab' | 'save-disk'
  ) => {
    const srcCanvas = scanSourceCanvasRef.current;
    if (!srcCanvas) return;
    setIsApplyingScan(true);
    try {
      const hiResCanvas = document.createElement('canvas');
      warpPerspectiveAndCleanScanToCanvas(
        srcCanvas,
        hiResCanvas,
        scanConfig,
        1240,
        1754
      );
      const pdfBytes = await buildA4PdfBytesFromScanCanvas(hiResCanvas);
      const baseLabel =
        scanSourceMode === 'uploaded-photo' && uploadedPhotoName
          ? uploadedPhotoName.replace(/\.[^.]+$/, '')
          : `${docTitle.replace(/\s+/g, '_')}_Page_${activePageIndex + 1}`;

      if (action === 'replace-page') {
        await onReplaceCurrentPageWithPdfBytes(pdfBytes);
        onClose();
      } else if (action === 'open-tab') {
        await onOpenGeneratedPdfInNewTab(pdfBytes, `${baseLabel}_Scan_A4.pdf`);
        onClose();
      } else {
        await onSaveBytesToDisk(pdfBytes, `${baseLabel}_Scan_A4.pdf`, [
          { name: 'Scan PDF A4', extensions: ['pdf'] },
        ]);
        onShowToast('Scan A4 parfait exporté en PDF !');
      }
    } finally {
      setIsApplyingScan(false);
    }
  };

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/78 backdrop-blur-md p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="k-glass-modal w-full max-w-6xl max-h-[92vh] flex flex-col overflow-hidden"
      >
        {/* Top Header & 6 Studio Tabs */}
        <div className="px-4 sm:px-6 py-3.5 sm:py-4 border-b border-white/10 bg-black/30 space-y-2.5 shrink-0">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <div className="h-9 w-9 shrink-0 rounded-xl bg-[rgba(var(--k-accent-rgb),0.16)] border border-[rgba(var(--k-accent-rgb),0.35)] flex items-center justify-center text-[var(--k-accent)]">
                <Sparkles className="h-4 w-4" />
              </div>
              <div className="min-w-0">
                <h2 className="text-sm font-bold text-white">
                  Studio Intelligent Kaona Files
                </h2>
                <p className="text-[11px] text-[var(--k-dim)] truncate sm:whitespace-normal">
                  Scan Photo A4 (4 Coins + Contraste/N&amp;B) • Pipette &amp; Polices • Tableaux CSV • Factur-X &amp; HD • Recto-Verso • Découpage
                </p>
              </div>
            </div>

            <button
              type="button"
              onClick={onClose}
              className="h-8 w-8 shrink-0 rounded-full bg-white/[0.06] hover:bg-white/12 border border-white/10 flex items-center justify-center text-[var(--k-muted)] hover:text-white transition"
            >
              <X className="h-4 w-4" />
            </button>
          </div>

          <div className="flex sm:flex-wrap items-center gap-1.5 overflow-x-auto no-scrollbar pb-0.5">
            <button
              type="button"
              onClick={() => setTab('smartphone-scan')}
              className={`k-btn text-xs py-1.5 px-2.5 shrink-0 ${
                tab === 'smartphone-scan' ? 'is-active' : ''
              }`}
            >
              <Smartphone className="h-3.5 w-3.5 text-cyan-300" />
              Scan Photo A4
            </button>
            <button
              type="button"
              onClick={() => setTab('fonts-colors')}
              className={`k-btn text-xs py-1.5 px-2.5 shrink-0 ${
                tab === 'fonts-colors' ? 'is-active' : ''
              }`}
            >
              <Pipette className="h-3.5 w-3.5 text-fuchsia-300" />
              Polices &amp; Pipette
            </button>
            <button
              type="button"
              onClick={() => setTab('tables')}
              className={`k-btn text-xs py-1.5 px-2.5 shrink-0 ${
                tab === 'tables' ? 'is-active' : ''
              }`}
            >
              <Table className="h-3.5 w-3.5 text-emerald-400" />
              Tableaux CSV
            </button>
            <button
              type="button"
              onClick={() => setTab('facturx-files')}
              className={`k-btn text-xs py-1.5 px-2.5 shrink-0 ${
                tab === 'facturx-files' ? 'is-active' : ''
              }`}
            >
              <Receipt className="h-3.5 w-3.5 text-amber-300" />
              Factur-X &amp; HD
            </button>
            <button
              type="button"
              onClick={() => setTab('recto-verso')}
              className={`k-btn text-xs py-1.5 px-2.5 shrink-0 ${
                tab === 'recto-verso' ? 'is-active' : ''
              }`}
            >
              <IdCard className="h-3.5 w-3.5 text-sky-400" />
              Recto-Verso CNI
            </button>
            <button
              type="button"
              onClick={() => setTab('smart-split')}
              className={`k-btn text-xs py-1.5 px-2.5 shrink-0 ${
                tab === 'smart-split' ? 'is-active' : ''
              }`}
            >
              <Scissors className="h-3.5 w-3.5 text-[var(--k-accent)]" />
              Découpage &amp; Éco
            </button>
          </div>
        </div>

        {/* Modal Body */}
        <div className="flex-1 overflow-y-auto p-4 sm:p-6 space-y-5">
          {/* ══════════════════════════════════════════════════════════════════
              TAB 0A: SMARTPHONE PHOTO → PERFECT A4 SCAN (4-CORNER PERSPECTIVE + CONTRAST & B&W)
             ══════════════════════════════════════════════════════════════════ */}
          {tab === 'smartphone-scan' && (
            <div className="space-y-4">
              {/* Top Info & Source Bar */}
              <div className="k-glass-card p-4 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="text-xs font-bold uppercase tracking-wider text-cyan-300 flex items-center gap-1.5">
                    <Smartphone className="h-4 w-4" />
                    Nettoyage Photo Smartphone → Scan A4 Parfait (Perspective 4 Coins + Contraste & N&B)
                  </h3>
                  <p className="text-xs text-[var(--k-dim)] mt-0.5">
                    Ajuste les 4 coins de ta feuille (prise en photo ou scannée de travers) pour la redresser en A4 plat, et coche le boost de contraste ou le Noir & Blanc ultra-lisible.
                  </p>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setScanSourceMode('active-page')}
                    className={`k-btn text-xs py-1.5 px-3 ${
                      scanSourceMode === 'active-page' ? 'is-active' : ''
                    }`}
                  >
                    📄 Page active (Page {activePageIndex + 1})
                  </button>
                  <button
                    type="button"
                    onClick={() => scanPhotoInputRef.current?.click()}
                    className={`k-btn text-xs py-1.5 px-3 ${
                      scanSourceMode === 'uploaded-photo' ? 'is-active' : ''
                    }`}
                  >
                    <Upload className="h-3.5 w-3.5 text-cyan-300" />
                    Importer une photo smartphone…
                  </button>
                  <input
                    ref={scanPhotoInputRef}
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => handleUploadScanPhoto(e.target.files?.[0])}
                  />
                  <button
                    type="button"
                    onClick={handleAutoDetectQuadCorners}
                    className="k-btn k-btn--soft text-xs py-1.5 px-3"
                  >
                    <Wand2 className="h-3.5 w-3.5 text-amber-300" />
                    ✨ Auto-Détecter les 4 coins
                  </button>
                </div>
              </div>

              {/* Checkable Enhancement Parameters Bar */}
              <div className="k-glass-card p-4 grid grid-cols-1 md:grid-cols-3 gap-4 border border-cyan-400/25">
                {/* Checkable Parameter 1: Boost Contrast */}
                <div className="rounded-xl bg-black/35 border border-white/10 p-3 space-y-2">
                  <label className="flex items-center gap-2.5 text-xs font-semibold text-white cursor-pointer">
                    <input
                      type="checkbox"
                      checked={scanConfig.boostContrast}
                      onChange={(e) =>
                        setScanConfig({
                          ...scanConfig,
                          boostContrast: e.target.checked,
                        })
                      }
                      className="h-4 w-4 accent-[var(--k-accent)]"
                    />
                    <span>Booster le contraste (Texte net)</span>
                  </label>
                  <p className="text-[11px] text-[var(--k-dim)]">
                    Renforce la netteté de l’encre pour que le texte soit lisible à la perfection.
                  </p>
                  {scanConfig.boostContrast && (
                    <div className="pt-1">
                      <div className="flex justify-between text-[10.5px] text-cyan-200 mb-1">
                        <span>Intensité du boost</span>
                        <span>{scanConfig.contrastStrength}%</span>
                      </div>
                      <input
                        type="range"
                        min={20}
                        max={100}
                        step={5}
                        value={scanConfig.contrastStrength}
                        onChange={(e) =>
                          setScanConfig({
                            ...scanConfig,
                            contrastStrength: Number(e.target.value),
                          })
                        }
                        className="w-full accent-[var(--k-accent)]"
                      />
                    </div>
                  )}
                </div>

                {/* Checkable Parameter 2: Ultra-Readable Black & White */}
                <div className="rounded-xl bg-black/35 border border-white/10 p-3 space-y-2">
                  <label className="flex items-center gap-2.5 text-xs font-semibold text-amber-200 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={scanConfig.ultraReadableBw}
                      onChange={(e) =>
                        setScanConfig({
                          ...scanConfig,
                          ultraReadableBw: e.target.checked,
                        })
                      }
                      className="h-4 w-4 accent-[var(--k-accent)]"
                    />
                    <span>Afficher en Noir & Blanc très lisible</span>
                  </label>
                  <p className="text-[11px] text-[var(--k-dim)]">
                    Convertit le scan en Noir & Blanc haute lisibilité (papier blanc pur + lettres noires franches, aussi activable sur le plan d’accueil).
                  </p>
                </div>

                {/* Checkable Parameter 3: Remove Shadows & Whiten Paper */}
                <div className="rounded-xl bg-black/35 border border-white/10 p-3 space-y-2">
                  <label className="flex items-center gap-2.5 text-xs font-semibold text-emerald-200 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={scanConfig.removeShadows}
                      onChange={(e) =>
                        setScanConfig({
                          ...scanConfig,
                          removeShadows: e.target.checked,
                        })
                      }
                      className="h-4 w-4 accent-[var(--k-accent)]"
                    />
                    <span>Supprimer les ombres & blanchir le fond</span>
                  </label>
                  <p className="text-[11px] text-[var(--k-dim)]">
                    Élimine l’ombre du smartphone ou l’éclairage jaune d’une table pour obtenir un fond A4 immaculé.
                  </p>
                </div>
              </div>

              {/* Dual Interactive Canvas: Left = 4-Corner Crop Source | Right = Live Flattened A4 Result */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {/* Left: Source with Interactive 4 Corners */}
                <div className="k-glass-card p-4 flex flex-col items-center space-y-2">
                  <div className="w-full flex items-center justify-between text-xs">
                    <span className="font-semibold text-white">
                      1. Cadrage 4 Coins (Glisse les 4 poignées)
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setScanConfig((prev) => ({
                          ...prev,
                          quad: getDefaultQuadPoints(),
                        }))
                      }
                      className="text-[11px] text-[var(--k-accent)] hover:underline"
                    >
                      Réinitialiser les 4 coins
                    </button>
                  </div>

                  <div
                    className="relative inline-block rounded-xl overflow-hidden border border-white/15 bg-black/60 select-none"
                    onPointerMove={(e) => {
                      if (!draggingCorner) return;
                      const rect = e.currentTarget.getBoundingClientRect();
                      const nx = Math.max(
                        0.01,
                        Math.min(0.99, (e.clientX - rect.left) / Math.max(1, rect.width))
                      );
                      const ny = Math.max(
                        0.01,
                        Math.min(0.99, (e.clientY - rect.top) / Math.max(1, rect.height))
                      );
                      setScanConfig((prev) => ({
                        ...prev,
                        quad: {
                          ...prev.quad,
                          [draggingCorner]: {
                            x: Number(nx.toFixed(3)),
                            y: Number(ny.toFixed(3)),
                          },
                        },
                      }));
                    }}
                    onPointerUp={() => setDraggingCorner(null)}
                    onPointerLeave={() => setDraggingCorner(null)}
                  >
                    <canvas
                      ref={scanSourceCanvasRef}
                      className="block max-h-[360px] w-auto object-contain"
                    />

                    {/* SVG Polygon Overlay connecting the 4 corners */}
                    <svg
                      viewBox="0 0 100 100"
                      preserveAspectRatio="none"
                      className="absolute inset-0 h-full w-full pointer-events-none"
                    >
                      <polygon
                        points={`${scanConfig.quad.topLeft.x * 100},${
                          scanConfig.quad.topLeft.y * 100
                        } ${scanConfig.quad.topRight.x * 100},${
                          scanConfig.quad.topRight.y * 100
                        } ${scanConfig.quad.bottomRight.x * 100},${
                          scanConfig.quad.bottomRight.y * 100
                        } ${scanConfig.quad.bottomLeft.x * 100},${
                          scanConfig.quad.bottomLeft.y * 100
                        }`}
                        fill="rgba(34, 211, 238, 0.16)"
                        stroke="#22d3ee"
                        strokeWidth="0.9"
                        strokeDasharray="2,1.5"
                      />
                    </svg>

                    {/* 4 Draggable Corner Handles */}
                    {(
                      [
                        ['topLeft', 'HG'],
                        ['topRight', 'HD'],
                        ['bottomRight', 'BD'],
                        ['bottomLeft', 'BG'],
                      ] as const
                    ).map(([cornerKey, label]) => {
                      const pt = scanConfig.quad[cornerKey];
                      return (
                        <div
                          key={cornerKey}
                          onPointerDown={(e) => {
                            e.stopPropagation();
                            setDraggingCorner(cornerKey);
                          }}
                          style={{
                            left: `${pt.x * 100}%`,
                            top: `${pt.y * 100}%`,
                          }}
                          className="absolute -translate-x-1/2 -translate-y-1/2 h-6 w-6 rounded-full bg-cyan-400 border-2 border-slate-950 shadow-lg flex items-center justify-center text-[9px] font-bold text-slate-950 cursor-grab active:cursor-grabbing hover:scale-110 transition"
                          title={`Glisser le coin ${label}`}
                        >
                          {label}
                        </div>
                      );
                    })}
                  </div>
                </div>

                {/* Right: Live Warped & Cleaned A4 Result */}
                <div className="k-glass-card p-4 flex flex-col items-center space-y-2">
                  <div className="w-full flex items-center justify-between text-xs">
                    <span className="font-semibold text-emerald-300">
                      2. Aperçu en direct du Scan A4 Redressé & Nettoyé
                    </span>
                    <span className="text-[11px] font-mono text-[var(--k-dim)]">
                      Format A4 (210 × 297 mm)
                    </span>
                  </div>

                  <div className="rounded-xl overflow-hidden border border-white/15 bg-white shadow-xl">
                    <canvas
                      ref={scanPreviewCanvasRef}
                      className="block max-h-[360px] w-auto object-contain"
                    />
                  </div>
                </div>
              </div>

              {/* Action Buttons */}
              <div className="flex flex-wrap items-center justify-end gap-2.5 pt-1">
                <button
                  type="button"
                  onClick={() => handleBuildScanA4Pdf('replace-page')}
                  disabled={isApplyingScan}
                  className="k-btn text-xs py-2 px-3.5"
                >
                  <Check className="h-3.5 w-3.5 text-emerald-400" />
                  Remplacer la Page {activePageIndex + 1} par ce Scan A4
                </button>
                <button
                  type="button"
                  onClick={() => handleBuildScanA4Pdf('open-tab')}
                  disabled={isApplyingScan}
                  className="k-btn k-btn--soft text-xs py-2 px-4"
                >
                  <FolderOpen className="h-3.5 w-3.5 text-[var(--k-accent)]" />
                  Ouvrir sur le plan d’accueil (Nouvel onglet)
                </button>
                <button
                  type="button"
                  onClick={() => handleBuildScanA4Pdf('save-disk')}
                  disabled={isApplyingScan}
                  className="k-btn k-btn--primary text-xs py-2 px-4 font-semibold"
                >
                  <Download className="h-3.5 w-3.5" />
                  Exporter le Scan A4 en PDF
                </button>
              </div>
            </div>
          )}

          {/* ══════════════════════════════════════════════════════════════════
              TAB 0B: FONT DETECTOR & COLOR EYEDROPPER (INSPECTOR)
             ══════════════════════════════════════════════════════════════════ */}
          {tab === 'fonts-colors' && (
            <div className="space-y-5">
              {/* Top Call-to-action to activate the interactive Eyedropper on the PDF */}
              <div className="k-glass-card p-4 flex flex-wrap items-center justify-between gap-3 border border-fuchsia-400/30">
                <div>
                  <h3 className="text-xs font-bold uppercase tracking-wider text-fuchsia-300 flex items-center gap-1.5">
                    <Pipette className="h-4 w-4" />
                    Détecteur de Polices & Pipette à Couleurs (#HEX, RGB, CMJN, HSL)
                  </h3>
                  <p className="text-xs text-[var(--k-dim)] mt-0.5">
                    Clique sur n’importe quel texte ou élément graphique de ton PDF avec la Pipette pour prélever sa couleur exacte et identifier la police et sa taille en points (<code className="text-fuchsia-200">pt</code>).
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => {
                      onActivateEyedropperTool();
                      onClose();
                    }}
                    className="k-btn k-btn--primary text-xs py-2 px-4 font-semibold"
                  >
                    <Pipette className="h-3.5 w-3.5" />
                    Activer la Pipette sur le PDF
                  </button>
                </div>
              </div>

              {/* Section 1: Sampled Colors & Fonts History */}
              <div className="k-glass-card p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <h4 className="text-xs font-bold uppercase tracking-wider text-white flex items-center gap-1.5">
                    <Pipette className="h-3.5 w-3.5 text-fuchsia-300" />
                    Prélèvements Pipette & Typographie ({inspectedSamples.length})
                  </h4>
                  {inspectedSamples.length > 0 && (
                    <button
                      type="button"
                      onClick={onClearInspectedSamples}
                      className="text-[11px] text-rose-400 hover:underline"
                    >
                      Vider l’historique
                    </button>
                  )}
                </div>

                {inspectedSamples.length === 0 ? (
                  <div className="rounded-xl bg-black/30 border border-white/10 p-4 text-xs text-[var(--k-dim)]">
                    Aucun prélèvement effectué pour l’instant. Clique sur <strong className="text-white">« Activer la Pipette sur le PDF »</strong> (ou sur le bouton <strong className="text-white">Pipette</strong> dans la barre d’outils) puis clique sur une couleur ou un texte du PDF !
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {inspectedSamples.map((smp) => (
                      <div
                        key={smp.id}
                        className="rounded-xl bg-black/40 border border-white/10 p-3 flex items-start gap-3 text-xs"
                      >
                        <div
                          className="h-11 w-11 rounded-xl border border-white/30 shrink-0 shadow-inner"
                          style={{ backgroundColor: smp.hex }}
                        />
                        <div className="flex-1 min-w-0 space-y-1">
                          <div className="flex flex-wrap items-center gap-1.5">
                            <button
                              type="button"
                              onClick={() => {
                                navigator.clipboard.writeText(smp.hex).catch(() => {});
                                onShowToast(`Code ${smp.hex} copié !`);
                              }}
                              className="font-mono font-bold text-white bg-white/10 hover:bg-white/20 px-2 py-0.5 rounded text-[11px]"
                              title="Cliquer pour copier le code HEX"
                            >
                              {smp.hex}
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                navigator.clipboard.writeText(smp.rgb).catch(() => {});
                                onShowToast(`Code ${smp.rgb} copié !`);
                              }}
                              className="font-mono text-[10.5px] text-slate-300 bg-white/5 hover:bg-white/15 px-1.5 py-0.5 rounded"
                            >
                              {smp.rgb}
                            </button>
                            <span className="text-[10px] font-mono text-[var(--k-dim)]">
                              P.{smp.pageNumber}
                            </span>
                          </div>

                          <div className="text-[10.5px] font-mono text-[var(--k-dim)]">
                            {smp.cmyk} • {smp.hsl}
                          </div>

                          {smp.fontFamilyClean && (
                            <div className="pt-1 border-t border-white/10 text-[11px] text-amber-200">
                              <span className="font-semibold">
                                🔤 {smp.fontFamilyClean}
                              </span>{' '}
                              {smp.fontSizePt ? `• ${smp.fontSizePt} pt` : ''}
                              {smp.textSample && (
                                <span className="block text-[10.5px] text-slate-300 truncate">
                                  « {smp.textSample} »
                                </span>
                              )}
                            </div>
                          )}
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Section 2: Complete Document Font Inventory */}
              <div className="k-glass-card p-4 space-y-3">
                <div className="flex items-center justify-between">
                  <h4 className="text-xs font-bold uppercase tracking-wider text-white flex items-center gap-1.5">
                    <Type className="h-3.5 w-3.5 text-[var(--k-accent)]" />
                    Inventaire Complet des Polices de Caractères du PDF ({docFonts.length})
                  </h4>
                </div>

                {isScanningFonts ? (
                  <div className="text-xs text-[var(--k-muted)] py-4 text-center">
                    Analyse typographique de toutes les pages en cours…
                  </div>
                ) : docFonts.length === 0 ? (
                  <div className="text-xs text-[var(--k-dim)] py-3">
                    Aucune police vectorielle détectée (ce PDF est probablement une image scannée).
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                    {docFonts.map((f, i) => (
                      <div
                        key={`${f.fontKey}_${i}`}
                        className="rounded-xl bg-black/35 border border-white/10 p-3 space-y-1.5 text-xs"
                      >
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-bold text-white truncate">
                            {f.cleanFamily}
                          </span>
                          <span className="rounded-full bg-[rgba(var(--k-accent-rgb),0.15)] border border-[rgba(var(--k-accent-rgb),0.35)] px-2 py-0.5 text-[10px] font-semibold text-[var(--k-accent)] shrink-0">
                            {f.styleHint}
                          </span>
                        </div>
                        <div className="text-[11px] text-[var(--k-dim)] flex flex-wrap gap-2">
                          <span>
                            Tailles :{' '}
                            <strong className="text-slate-200 font-mono">
                              {f.sizesPt.map((s) => `${s}pt`).join(', ')}
                            </strong>
                          </span>
                          <span>•</span>
                          <span>
                            Pages :{' '}
                            <strong className="text-slate-200 font-mono">
                              {f.pages.slice(0, 8).join(', ')}
                            </strong>
                          </span>
                        </div>
                        {f.sampleText && (
                          <div className="text-[11px] text-slate-300 italic truncate bg-black/30 px-2 py-1 rounded">
                            Exemple : « {f.sampleText} »
                          </div>
                        )}
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* ══════════════════════════════════════════════════════════════════
              TAB 1: SMART TABLE EXTRACTOR (PDF → EXCEL CSV / MARKDOWN)
             ══════════════════════════════════════════════════════════════════ */}
          {tab === 'tables' && (
            <div className="space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-3 k-glass-card p-4">
                <div>
                  <h3 className="text-xs font-bold uppercase tracking-wider text-emerald-300 flex items-center gap-1.5">
                    <FileSpreadsheet className="h-4 w-4" />
                    Extracteur Intelligent de Tableaux vers Excel (.CSV / .TSV) & Markdown
                  </h3>
                  <p className="text-xs text-[var(--k-dim)] mt-0.5">
                    Détecte les grilles de données, barèmes financiers et colonnes alignées pour les ouvrir directement dans Excel avec les accents français.
                  </p>
                </div>

                <div className="flex items-center gap-2">
                  <KaonaSelect
                    value={scanScope}
                    onChange={(e) =>
                      setScanScope(e.target.value as 'active-page' | 'all-pages')
                    }
                    className="k-input py-1.5 px-2.5 text-xs"
                  >
                    <option value="all-pages">
                      Analyser tout le PDF ({pages.length} pages)
                    </option>
                    <option value="active-page">
                      Page active uniquement (Page {activePageIndex + 1})
                    </option>
                  </KaonaSelect>
                </div>
              </div>

              {isScanningTables ? (
                <div className="k-glass-card p-8 text-center text-xs text-[var(--k-muted)]">
                  Analyse géométrique des lignes et colonnes du PDF en cours…
                </div>
              ) : tables.length === 0 ? (
                <div className="k-glass-card p-8 text-center space-y-2">
                  <div className="text-sm font-semibold text-white">
                    Aucun tableau détecté sur la sélection
                  </div>
                  <p className="text-xs text-[var(--k-dim)]">
                    Astuce : Si le PDF est un scan image sans texte sélectionnable, lance d’abord l’OCR Local puis réouvre cet extracteur.
                  </p>
                </div>
              ) : (
                <>
                  {/* Table selector pills + Export Actions */}
                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <div className="flex flex-wrap items-center gap-1.5">
                      {tables.map((t, idx) => (
                        <button
                          key={t.id}
                          type="button"
                          onClick={() => setSelectedTableIdx(idx)}
                          className={`k-btn text-xs py-1.5 px-3 ${
                            idx === selectedTableIdx ? 'is-active' : ''
                          }`}
                        >
                          Page {t.pageNumber} — {t.rowCount} lignes × {t.columnCount} col.
                        </button>
                      ))}
                    </div>

                    {activeTable && (
                      <div className="flex flex-wrap items-center gap-2">
                        <button
                          type="button"
                          onClick={handleAddTableRow}
                          className="k-btn text-xs py-1.5 px-2.5"
                        >
                          <Plus className="h-3.5 w-3.5 text-[var(--k-accent)]" />
                          Ajouter une ligne
                        </button>
                        <button
                          type="button"
                          onClick={handleCopyTableMarkdown}
                          className="k-btn text-xs py-1.5 px-2.5"
                        >
                          {copiedMd ? (
                            <Check className="h-3.5 w-3.5 text-emerald-400" />
                          ) : (
                            <Copy className="h-3.5 w-3.5 text-[var(--k-accent)]" />
                          )}
                          Copier Markdown
                        </button>
                        <button
                          type="button"
                          onClick={() => handleExportTableCsv('\t', 'tsv')}
                          className="k-btn text-xs py-1.5 px-2.5"
                        >
                          <Download className="h-3.5 w-3.5" />
                          Exporter .TSV
                        </button>
                        <button
                          type="button"
                          onClick={() => handleExportTableCsv(';', 'csv')}
                          className="k-btn k-btn--primary text-xs py-1.5 px-3.5 font-semibold"
                        >
                          <FileSpreadsheet className="h-3.5 w-3.5" />
                          Exporter Excel (.CSV)
                        </button>
                      </div>
                    )}
                  </div>

                  {/* Interactive Editable Table Preview */}
                  {activeTable && (
                    <div className="k-glass-card overflow-x-auto border border-white/10">
                      <table className="w-full text-left border-collapse text-xs">
                        <thead>
                          <tr className="bg-white/10 border-b border-white/15">
                            <th className="py-2 px-3 text-[10px] font-mono text-[var(--k-dim)] w-10">
                              #
                            </th>
                            {activeTable.headers.map((h, colIdx) => (
                              <th
                                key={colIdx}
                                className="py-2 px-3 font-semibold text-[var(--k-accent)] border-l border-white/10"
                              >
                                {h}
                              </th>
                            ))}
                          </tr>
                        </thead>
                        <tbody>
                          {activeTable.rows.map((row, rowIdx) => (
                            <tr
                              key={rowIdx}
                              className="border-b border-white/5 hover:bg-white/5"
                            >
                              <td className="py-1.5 px-3 text-[10px] font-mono text-[var(--k-dim)]">
                                {rowIdx + 1}
                              </td>
                              {activeTable.headers.map((_, colIdx) => (
                                <td
                                  key={colIdx}
                                  className="p-1 border-l border-white/5"
                                >
                                  <input
                                    type="text"
                                    value={row[colIdx] || ''}
                                    onChange={(e) =>
                                      handleUpdateTableCell(
                                        rowIdx,
                                        colIdx,
                                        e.target.value
                                      )
                                    }
                                    className="w-full bg-transparent px-2 py-1 text-xs text-white focus:bg-black/40 focus:outline-none rounded"
                                  />
                                </td>
                              ))}
                            </tr>
                          ))}
                        </tbody>
                      </table>
                    </div>
                  )}
                </>
              )}
            </div>
          )}

          {/* ══════════════════════════════════════════════════════════════════
              TAB 2: FACTUR-X INSPECTOR, ATTACHMENTS & FULL-RES IMAGE EXTRACTOR
             ══════════════════════════════════════════════════════════════════ */}
          {tab === 'facturx-files' && (
            <div className="space-y-6">
              {/* Section A: Factur-X / ZUGFeRD Inspector & Hybrid Generator */}
              <div className="k-glass-card p-4 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3 border-b border-white/10 pb-3">
                  <div>
                    <div className="flex items-center gap-2">
                      <Receipt className="h-4 w-4 text-amber-300" />
                      <h3 className="text-xs font-bold uppercase tracking-wider text-white">
                        Lecteur-Inspecteur & Générateur de Facture Électronique Factur-X (EN 16931)
                      </h3>
                      <span
                        className={`rounded-full px-2.5 py-0.5 text-[10px] font-semibold border ${
                          invoice.hasEmbeddedXml
                            ? 'bg-emerald-500/20 text-emerald-300 border-emerald-400/40'
                            : 'bg-amber-500/15 text-amber-200 border-amber-400/35'
                        }`}
                      >
                        {invoice.hasEmbeddedXml
                          ? 'XML Factur-X natif détecté'
                          : 'Prêt à sceller en Factur-X'}
                      </span>
                    </div>
                    <p className="text-[11px] text-[var(--k-dim)] mt-0.5">
                      Inspecte les métadonnées comptables (SIRET, TVA, IBAN, HT, TTC) et permet d’intégrer le fichier XML officiel <code className="text-amber-200">factur-x.xml</code> au cœur du PDF.
                    </p>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={async () => {
                        const xml = generateFacturXXmlString(invoice);
                        const bytes = new TextEncoder().encode(xml);
                        await onSaveBytesToDisk(bytes, 'factur-x.xml', [
                          { name: 'XML Factur-X', extensions: ['xml'] },
                        ]);
                        onShowToast('Fichier factur-x.xml exporté');
                      }}
                      className="k-btn text-xs py-1.5 px-2.5"
                    >
                      <Download className="h-3.5 w-3.5 text-amber-300" />
                      Extraire XML
                    </button>
                    <button
                      type="button"
                      onClick={handleExportFacturXPdf}
                      disabled={isExportingFacturX}
                      className="k-btn k-btn--primary text-xs py-1.5 px-3.5 font-semibold"
                    >
                      <Receipt className="h-3.5 w-3.5" />
                      {isExportingFacturX
                        ? 'Génération…'
                        : 'Exporter PDF Hybride Factur-X'}
                    </button>
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3 text-xs">
                  <div>
                    <label className="block text-[10.5px] text-[var(--k-dim)] mb-1">
                      N° de Facture / Référence
                    </label>
                    <input
                      type="text"
                      value={invoice.invoiceNumber}
                      onChange={(e) =>
                        setInvoice({ ...invoice, invoiceNumber: e.target.value })
                      }
                      className="k-input w-full py-1.5 px-2.5 text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-[10.5px] text-[var(--k-dim)] mb-1">
                      Date d’émission
                    </label>
                    <input
                      type="text"
                      value={invoice.issueDate}
                      onChange={(e) =>
                        setInvoice({ ...invoice, issueDate: e.target.value })
                      }
                      className="k-input w-full py-1.5 px-2.5 text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-[10.5px] text-[var(--k-dim)] mb-1">
                      IBAN de règlement
                    </label>
                    <input
                      type="text"
                      value={invoice.iban}
                      onChange={(e) =>
                        setInvoice({ ...invoice, iban: e.target.value })
                      }
                      className="k-input w-full py-1.5 px-2.5 text-xs font-mono"
                    />
                  </div>

                  <div>
                    <label className="block text-[10.5px] text-[var(--k-dim)] mb-1">
                      Vendeur / Émetteur
                    </label>
                    <input
                      type="text"
                      value={invoice.sellerName}
                      onChange={(e) =>
                        setInvoice({ ...invoice, sellerName: e.target.value })
                      }
                      className="k-input w-full py-1.5 px-2.5 text-xs"
                    />
                  </div>
                  <div>
                    <label className="block text-[10.5px] text-[var(--k-dim)] mb-1">
                      SIRET / SIREN Émetteur
                    </label>
                    <input
                      type="text"
                      value={invoice.sellerSiret}
                      onChange={(e) =>
                        setInvoice({ ...invoice, sellerSiret: e.target.value })
                      }
                      className="k-input w-full py-1.5 px-2.5 text-xs font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-[10.5px] text-[var(--k-dim)] mb-1">
                      N° TVA Intracommunautaire
                    </label>
                    <input
                      type="text"
                      value={invoice.sellerVat}
                      onChange={(e) =>
                        setInvoice({ ...invoice, sellerVat: e.target.value })
                      }
                      className="k-input w-full py-1.5 px-2.5 text-xs font-mono"
                    />
                  </div>

                  <div>
                    <label className="block text-[10.5px] text-[var(--k-dim)] mb-1">
                      Total HT ({invoice.currency})
                    </label>
                    <input
                      type="text"
                      value={invoice.totalTaxBasisHt}
                      onChange={(e) =>
                        setInvoice({ ...invoice, totalTaxBasisHt: e.target.value })
                      }
                      className="k-input w-full py-1.5 px-2.5 text-xs font-mono font-semibold text-white"
                    />
                  </div>
                  <div>
                    <label className="block text-[10.5px] text-[var(--k-dim)] mb-1">
                      Montant TVA ({invoice.currency})
                    </label>
                    <input
                      type="text"
                      value={invoice.totalTaxTva}
                      onChange={(e) =>
                        setInvoice({ ...invoice, totalTaxTva: e.target.value })
                      }
                      className="k-input w-full py-1.5 px-2.5 text-xs font-mono"
                    />
                  </div>
                  <div>
                    <label className="block text-[10.5px] text-[var(--k-dim)] mb-1">
                      Total TTC à payer ({invoice.currency})
                    </label>
                    <input
                      type="text"
                      value={invoice.totalAmountTtc}
                      onChange={(e) =>
                        setInvoice({ ...invoice, totalAmountTtc: e.target.value })
                      }
                      className="k-input w-full py-1.5 px-2.5 text-xs font-mono font-bold text-emerald-300"
                    />
                  </div>
                </div>
              </div>

              {/* Section B: Embedded PDF Attachments (/EmbeddedFiles) */}
              <div className="k-glass-card p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h4 className="text-xs font-bold uppercase tracking-wider text-white flex items-center gap-1.5">
                      <Paperclip className="h-3.5 w-3.5 text-[var(--k-accent)]" />
                      Extracteur & Gestionnaire de Pièces Jointes Embarquées ({attachments.length})
                    </h4>
                    <p className="text-[11px] text-[var(--k-dim)]">
                      Extrait les fichiers attachés à l’intérieur du PDF (XML, Excel, ZIP, justificatifs) ou attache de nouvelles pièces jointes.
                    </p>
                  </div>

                  <div>
                    <input
                      ref={attachFileInputRef}
                      type="file"
                      multiple
                      className="hidden"
                      onChange={(e) => handleAttachUserFiles(e.target.files)}
                    />
                    <button
                      type="button"
                      onClick={() => attachFileInputRef.current?.click()}
                      className="k-btn text-xs py-1.5 px-3"
                    >
                      <Plus className="h-3.5 w-3.5 text-[var(--k-accent)]" />
                      Joindre un fichier dans le PDF
                    </button>
                  </div>
                </div>

                {attachments.length === 0 ? (
                  <div className="rounded-lg bg-black/25 border border-white/5 p-3 text-xs text-[var(--k-dim)]">
                    Aucune pièce jointe embarquée détectée dans ce PDF. Clique sur « Joindre un fichier » ou « Exporter PDF Hybride Factur-X » pour en intégrer.
                  </div>
                ) : (
                  <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                    {attachments.map((att) => (
                      <div
                        key={att.id}
                        className="flex items-center justify-between rounded-xl bg-black/35 border border-white/10 px-3 py-2 text-xs"
                      >
                        <div className="truncate pr-2">
                          <div className="font-semibold text-white truncate">
                            {att.filename}
                          </div>
                          <div className="text-[10.5px] text-[var(--k-dim)]">
                            {formatBytes(att.sizeBytes)} • {att.mimeType}
                          </div>
                        </div>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            type="button"
                            onClick={() =>
                              onSaveBytesToDisk(att.bytes, att.filename)
                            }
                            className="k-btn py-1 px-2 text-[11px]"
                          >
                            <Download className="h-3 w-3 text-emerald-400" />
                            Extraire
                          </button>
                          <button
                            type="button"
                            onClick={() =>
                              setAttachments((prev) =>
                                prev.filter((a) => a.id !== att.id)
                              )
                            }
                            className="k-btn k-btn--ghost p-1 text-rose-400"
                          >
                            <Trash2 className="h-3.5 w-3.5" />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                )}
              </div>

              {/* Section C: Full-Quality Native Image Extractor */}
              <div className="k-glass-card p-4 space-y-3">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <h4 className="text-xs font-bold uppercase tracking-wider text-white flex items-center gap-1.5">
                      <ImageIcon className="h-3.5 w-3.5 text-sky-400" />
                      Extracteur d’Images Pleine Qualité Native (Flux XObject & 300 DPI)
                    </h4>
                    <p className="text-[11px] text-[var(--k-dim)]">
                      Extrait les flux JPEG natifs sans recompression + les rendus pleine résolution de chaque page.
                    </p>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={handleExtractAllNativeImages}
                      disabled={isExtractingImages}
                      className="k-btn k-btn--soft text-xs py-1.5 px-3"
                    >
                      <Sparkles className="h-3.5 w-3.5 text-[var(--k-accent)]" />
                      {isExtractingImages
                        ? 'Extraction pleine qualité…'
                        : 'Extraire les images en pleine qualité'}
                    </button>
                    {fullResImages.length > 0 && (
                      <button
                        type="button"
                        onClick={handleDownloadAllImagesZip}
                        className="k-btn k-btn--primary text-xs py-1.5 px-3"
                      >
                        <Download className="h-3.5 w-3.5" />
                        Tout télécharger (.ZIP)
                      </button>
                    )}
                  </div>
                </div>

                {fullResImages.length > 0 && (
                  <div className="grid grid-cols-2 sm:grid-cols-4 gap-3 pt-2">
                    {fullResImages.map((img) => (
                      <div
                        key={img.id}
                        className="rounded-xl bg-black/40 border border-white/10 p-2 flex flex-col justify-between gap-2"
                      >
                        <div className="h-28 rounded-lg bg-black/60 flex items-center justify-center overflow-hidden">
                          <img
                            src={img.dataUrl}
                            alt={img.name}
                            className="max-h-full max-w-full object-contain"
                          />
                        </div>
                        <div>
                          <div className="text-[11px] font-semibold text-white truncate">
                            {img.name}
                          </div>
                          <div className="text-[10px] text-[var(--k-dim)]">
                            {img.width} × {img.height} px • {formatBytes(img.bytes.byteLength)}
                          </div>
                        </div>
                        <button
                          type="button"
                          onClick={() => onSaveBytesToDisk(img.bytes, img.name)}
                          className="k-btn w-full py-1 text-[11px] justify-center"
                        >
                          <Download className="h-3 w-3 text-[var(--k-accent)]" />
                          Enregistrer HD
                        </button>
                      </div>
                    ))}
                  </div>
                )}
              </div>
            </div>
          )}

          {/* ══════════════════════════════════════════════════════════════════
              TAB 3: STUDIO PLANCHE PIÈCE D'IDENTITÉ & MODE RECTO-VERSO
             ══════════════════════════════════════════════════════════════════ */}
          {tab === 'recto-verso' && (
            <div className="space-y-5">
              <div className="k-glass-card p-4 flex flex-wrap items-center justify-between gap-3">
                <div>
                  <h3 className="text-xs font-bold uppercase tracking-wider text-sky-300 flex items-center gap-1.5">
                    <IdCard className="h-4 w-4" />
                    Studio Pièce d’Identité & Justificatifs Recto-Verso sur Mesure
                  </h3>
                  <p className="text-xs text-[var(--k-dim)] mt-0.5">
                    Sélectionne exactement ce que tu veux afficher au <strong className="text-white">Recto</strong> et au <strong className="text-white">Verso</strong> (depuis les pages de ton PDF ou des photos importées), sur 1 seule page A4 ou en 2 pages Recto-Verso.
                  </p>
                </div>

                {/* Layout Mode Switcher */}
                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() =>
                      setRvConfig({ ...rvConfig, layoutMode: 'single-a4' })
                    }
                    className={`k-btn text-xs py-1.5 px-3 ${
                      rvConfig.layoutMode === 'single-a4' ? 'is-active' : ''
                    }`}
                  >
                    📄 Planche 1 Page A4 (Recto + Verso réunis)
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setRvConfig({
                        ...rvConfig,
                        layoutMode: 'two-pages-recto-verso',
                      })
                    }
                    className={`k-btn text-xs py-1.5 px-3 ${
                      rvConfig.layoutMode === 'two-pages-recto-verso'
                        ? 'is-active'
                        : ''
                    }`}
                  >
                    📑 Mode 2 Pages (Page 1 = Recto, Page 2 = Verso)
                  </button>
                </div>
              </div>

              {/* Side-by-side Recto & Verso Selectors */}
              <div className="grid grid-cols-1 md:grid-cols-2 gap-4">
                {/* RECTO CARD */}
                <div className="k-glass-card p-4 space-y-3 border border-sky-400/25">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold uppercase tracking-wider text-sky-300">
                      1. Contenu du RECTO (Face 1)
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setRvConfig((prev) => ({
                          ...prev,
                          rectoRotation: (prev.rectoRotation + 90) % 360,
                        }))
                      }
                      className="k-btn py-1 px-2 text-[11px]"
                    >
                      <RotateCw className="h-3 w-3" />
                      Pivoter ({rvConfig.rectoRotation}°)
                    </button>
                  </div>

                  <div className="grid grid-cols-3 gap-1.5">
                    <button
                      type="button"
                      onClick={() =>
                        setRvConfig({
                          ...rvConfig,
                          rectoSourceType: 'workspace-page',
                        })
                      }
                      className={`k-btn text-[11px] py-1.5 justify-center ${
                        rvConfig.rectoSourceType === 'workspace-page'
                          ? 'is-active'
                          : ''
                      }`}
                    >
                      Page du PDF
                    </button>
                    <button
                      type="button"
                      onClick={() => rectoUploadRef.current?.click()}
                      className={`k-btn text-[11px] py-1.5 justify-center ${
                        rvConfig.rectoSourceType === 'upload' ? 'is-active' : ''
                      }`}
                    >
                      <Upload className="h-3 w-3" />
                      Importer image
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setRvConfig({ ...rvConfig, rectoSourceType: 'none' })
                      }
                      className={`k-btn text-[11px] py-1.5 justify-center ${
                        rvConfig.rectoSourceType === 'none' ? 'is-active' : ''
                      }`}
                    >
                      Vide
                    </button>
                  </div>
                  <input
                    ref={rectoUploadRef}
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) =>
                      handleUploadSideImage('recto', e.target.files?.[0])
                    }
                  />

                  {rvConfig.rectoSourceType === 'workspace-page' && (
                    <div>
                      <label className="block text-[11px] text-[var(--k-dim)] mb-1">
                        Choisir la page à placer au Recto :
                      </label>
                      <KaonaSelect
                        value={rvConfig.rectoWorkspacePageIndex}
                        onChange={(e) =>
                          setRvConfig({
                            ...rvConfig,
                            rectoWorkspacePageIndex: Number(e.target.value),
                          })
                        }
                        className="k-input w-full py-1.5 px-2.5 text-xs"
                      >
                        {pages.map((p, idx) => (
                          <option key={p.id} value={idx}>
                            Page {idx + 1} — {p.sourceName}
                          </option>
                        ))}
                      </KaonaSelect>
                    </div>
                  )}

                  {rvConfig.rectoSourceType === 'upload' && (
                    <div className="text-xs text-emerald-300 truncate">
                      Fichier Recto : {rvConfig.rectoName || 'Image importée'}
                    </div>
                  )}

                  <div>
                    <div className="flex justify-between text-[11px] text-[var(--k-dim)] mb-1">
                      <span>Échelle / Taille du Recto</span>
                      <span>{Math.round(rvConfig.rectoScale * 100)}%</span>
                    </div>
                    <input
                      type="range"
                      min={0.5}
                      max={1.4}
                      step={0.05}
                      value={rvConfig.rectoScale}
                      onChange={(e) =>
                        setRvConfig({
                          ...rvConfig,
                          rectoScale: Number(e.target.value),
                        })
                      }
                      className="w-full accent-[var(--k-accent)]"
                    />
                  </div>
                </div>

                {/* VERSO CARD */}
                <div className="k-glass-card p-4 space-y-3 border border-amber-400/25">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-bold uppercase tracking-wider text-amber-300">
                      2. Contenu du VERSO (Face 2)
                    </span>
                    <button
                      type="button"
                      onClick={() =>
                        setRvConfig((prev) => ({
                          ...prev,
                          versoRotation: (prev.versoRotation + 90) % 360,
                        }))
                      }
                      className="k-btn py-1 px-2 text-[11px]"
                    >
                      <RotateCw className="h-3 w-3" />
                      Pivoter ({rvConfig.versoRotation}°)
                    </button>
                  </div>

                  <div className="grid grid-cols-3 gap-1.5">
                    <button
                      type="button"
                      onClick={() =>
                        setRvConfig({
                          ...rvConfig,
                          versoSourceType: 'workspace-page',
                        })
                      }
                      className={`k-btn text-[11px] py-1.5 justify-center ${
                        rvConfig.versoSourceType === 'workspace-page'
                          ? 'is-active'
                          : ''
                      }`}
                    >
                      Page du PDF
                    </button>
                    <button
                      type="button"
                      onClick={() => versoUploadRef.current?.click()}
                      className={`k-btn text-[11px] py-1.5 justify-center ${
                        rvConfig.versoSourceType === 'upload' ? 'is-active' : ''
                      }`}
                    >
                      <Upload className="h-3 w-3" />
                      Importer image
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setRvConfig({ ...rvConfig, versoSourceType: 'none' })
                      }
                      className={`k-btn text-[11px] py-1.5 justify-center ${
                        rvConfig.versoSourceType === 'none' ? 'is-active' : ''
                      }`}
                    >
                      Vide
                    </button>
                  </div>
                  <input
                    ref={versoUploadRef}
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) =>
                      handleUploadSideImage('verso', e.target.files?.[0])
                    }
                  />

                  {rvConfig.versoSourceType === 'workspace-page' && (
                    <div>
                      <label className="block text-[11px] text-[var(--k-dim)] mb-1">
                        Choisir la page à placer au Verso :
                      </label>
                      <KaonaSelect
                        value={rvConfig.versoWorkspacePageIndex}
                        onChange={(e) =>
                          setRvConfig({
                            ...rvConfig,
                            versoWorkspacePageIndex: Number(e.target.value),
                          })
                        }
                        className="k-input w-full py-1.5 px-2.5 text-xs"
                      >
                        {pages.map((p, idx) => (
                          <option key={p.id} value={idx}>
                            Page {idx + 1} — {p.sourceName}
                          </option>
                        ))}
                      </KaonaSelect>
                    </div>
                  )}

                  {rvConfig.versoSourceType === 'upload' && (
                    <div className="text-xs text-emerald-300 truncate">
                      Fichier Verso : {rvConfig.versoName || 'Image importée'}
                    </div>
                  )}

                  <div>
                    <div className="flex justify-between text-[11px] text-[var(--k-dim)] mb-1">
                      <span>Échelle / Taille du Verso</span>
                      <span>{Math.round(rvConfig.versoScale * 100)}%</span>
                    </div>
                    <input
                      type="range"
                      min={0.5}
                      max={1.4}
                      step={0.05}
                      value={rvConfig.versoScale}
                      onChange={(e) =>
                        setRvConfig({
                          ...rvConfig,
                          versoScale: Number(e.target.value),
                        })
                      }
                      className="w-full accent-[var(--k-accent)]"
                    />
                  </div>
                </div>
              </div>

              {/* Format Preset & Anti-Fraud Watermark Options */}
              <div className="k-glass-card p-4 space-y-4">
                <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
                  <div>
                    <label className="block text-[11px] text-[var(--k-dim)] mb-1">
                      Gabarit de pièce
                    </label>
                    <KaonaSelect
                      value={rvConfig.documentPreset}
                      onChange={(e) =>
                        setRvConfig({
                          ...rvConfig,
                          documentPreset:
                            e.target.value as IdCardRectoVersoConfig['documentPreset'],
                        })
                      }
                      className="k-input w-full py-1.5 px-2.5 text-xs"
                    >
                      <option value="id-card">
                        Carte d’Identité / Carte Vitale (ID-1)
                      </option>
                      <option value="driver-license">Permis de conduire</option>
                      <option value="passport">Passeport</option>
                      <option value="free-fit">
                        Justificatif / Document Grand Format
                      </option>
                    </KaonaSelect>
                  </div>

                  <div>
                    <label className="block text-[11px] text-[var(--k-dim)] mb-1">
                      Titre d’en-tête de la planche
                    </label>
                    <input
                      type="text"
                      value={rvConfig.headerTitle}
                      onChange={(e) =>
                        setRvConfig({ ...rvConfig, headerTitle: e.target.value })
                      }
                      className="k-input w-full py-1.5 px-2.5 text-xs"
                    />
                  </div>

                  <div className="flex items-end pb-1">
                    <label className="flex items-center gap-2 text-xs text-white cursor-pointer">
                      <input
                        type="checkbox"
                        checked={rvConfig.showCutGuides}
                        onChange={(e) =>
                          setRvConfig({
                            ...rvConfig,
                            showCutGuides: e.target.checked,
                          })
                        }
                        className="h-4 w-4 accent-[var(--k-accent)]"
                      />
                      <span>Afficher les cadres & repères de découpe</span>
                    </label>
                  </div>
                </div>

                <div className="border-t border-white/10 pt-3 grid grid-cols-1 sm:grid-cols-3 gap-3 items-center">
                  <label className="flex items-center gap-2.5 text-xs font-semibold text-amber-200 cursor-pointer">
                    <input
                      type="checkbox"
                      checked={rvConfig.antiFraudWatermarkEnabled}
                      onChange={(e) =>
                        setRvConfig({
                          ...rvConfig,
                          antiFraudWatermarkEnabled: e.target.checked,
                        })
                      }
                      className="h-4 w-4 accent-[var(--k-accent)]"
                    />
                    <span>Filigrane Officiel Anti-Usurpation d’Identité</span>
                  </label>

                  {rvConfig.antiFraudWatermarkEnabled && (
                    <>
                      <input
                        type="text"
                        value={rvConfig.antiFraudRecipient}
                        onChange={(e) =>
                          setRvConfig({
                            ...rvConfig,
                            antiFraudRecipient: e.target.value,
                          })
                        }
                        placeholder="Organisme destinataire (ex: Agence Immo, Banque)"
                        className="k-input py-1.5 px-2.5 text-xs"
                      />
                      <input
                        type="text"
                        value={rvConfig.antiFraudDate}
                        onChange={(e) =>
                          setRvConfig({
                            ...rvConfig,
                            antiFraudDate: e.target.value,
                          })
                        }
                        placeholder="Date"
                        className="k-input py-1.5 px-2.5 text-xs"
                      />
                    </>
                  )}
                </div>

                <div className="flex flex-wrap items-center justify-end gap-2.5 pt-2">
                  <button
                    type="button"
                    onClick={() => handleBuildRectoVerso('open-tab')}
                    disabled={isBuildingRv}
                    className="k-btn k-btn--soft text-xs py-2 px-4"
                  >
                    <FolderOpen className="h-3.5 w-3.5 text-[var(--k-accent)]" />
                    Ouvrir dans un nouvel onglet Kaona
                  </button>
                  <button
                    type="button"
                    onClick={() => handleBuildRectoVerso('save-disk')}
                    disabled={isBuildingRv}
                    className="k-btn k-btn--primary text-xs py-2 px-4 font-semibold"
                  >
                    <Download className="h-3.5 w-3.5" />
                    {isBuildingRv
                      ? 'Création en cours…'
                      : 'Exporter le PDF Recto-Verso'}
                  </button>
                </div>
              </div>
            </div>
          )}

          {/* ══════════════════════════════════════════════════════════════════
              TAB 4: SMART SPLIT (BY CHAPTERS / MAX MB) & ECO-INK PRINT MODE
             ══════════════════════════════════════════════════════════════════ */}
          {tab === 'smart-split' && (
            <div className="space-y-5">
              {/* Eco-Ink Print Mode Card */}
              <div className="k-glass-card p-4 border border-emerald-400/30 bg-emerald-950/15 flex flex-wrap items-center justify-between gap-4">
                <div className="flex items-center gap-3">
                  <div className="h-10 w-10 rounded-xl bg-emerald-500/20 border border-emerald-400/40 flex items-center justify-center text-emerald-300">
                    <Leaf className="h-5 w-5" />
                  </div>
                  <div>
                    <h3 className="text-xs font-bold uppercase tracking-wider text-emerald-300">
                      Mode Impression Économie d’Encre & Toner (Eco-Print -45%)
                    </h3>
                    <p className="text-xs text-[var(--k-dim)] mt-0.5">
                      Blanchit automatiquement les fonds gris/colorés gourmands en toner et adoucit les aplats noirs tout en gardant le texte parfaitement net.
                    </p>
                  </div>
                </div>

                <div className="flex items-center gap-2">
                  <KaonaSelect
                    value={currentColorFilter}
                    onChange={(e) =>
                      onChangeColorFilter(e.target.value as ColorFilterMode)
                    }
                    className="k-input py-1.5 px-3 text-xs"
                  >
                    <option value="normal">Couleurs Originales (Standard)</option>
                    <option value="eco-ink">
                      🌱 Mode Éco-Encre (-45% de toner à l’impression)
                    </option>
                    <option value="grayscale">Niveaux de gris</option>
                    <option value="scanner-bw">Scanner Contraste N&B</option>
                    <option value="bw-1bit">
                      ⬛ Noir & Blanc Binaire Pur (1-bit ultra-léger)
                    </option>
                  </KaonaSelect>
                </div>
              </div>

              {/* Smart Split Engine Card */}
              <div className="k-glass-card p-4 space-y-4">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h3 className="text-xs font-bold uppercase tracking-wider text-white flex items-center gap-1.5">
                      <Scissors className="h-4 w-4 text-[var(--k-accent)]" />
                      Découpage Intelligent par Chapitres, par Taille Maximale (Mo) ou par Plages
                    </h3>
                    <p className="text-xs text-[var(--k-dim)] mt-0.5">
                      Scinde automatiquement un long PDF en fichiers distincts nommés proprement.
                    </p>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={handlePreviewSmartSplit}
                      disabled={isSplitting}
                      className="k-btn k-btn--soft text-xs py-1.5 px-3"
                    >
                      <Scissors className="h-3.5 w-3.5 text-[var(--k-accent)]" />
                      {isSplitting
                        ? 'Découpage en cours…'
                        : 'Simuler & Générer les lots PDF'}
                    </button>
                    {splitChunks.length > 0 && (
                      <button
                        type="button"
                        onClick={handleDownloadAllSplitChunksZip}
                        className="k-btn k-btn--primary text-xs py-1.5 px-3.5 font-semibold"
                      >
                        <Download className="h-3.5 w-3.5" />
                        Télécharger tous les lots (.ZIP)
                      </button>
                    )}
                  </div>
                </div>

                <div className="grid grid-cols-1 sm:grid-cols-4 gap-2.5">
                  {(
                    [
                      {
                        id: 'by-chapters',
                        title: '📑 Par Chapitres du Sommaire',
                        sub: `${bookmarks.length} chapitre(s) détecté(s)`,
                      },
                      {
                        id: 'by-max-size-mb',
                        title: '⚖️ Par Poids Maximal (Mo)',
                        sub: 'Idéal portails ANTS / Impôts',
                      },
                      {
                        id: 'every-n-pages',
                        title: '🔢 Toutes les N pages',
                        sub: 'Découpage régulier',
                      },
                      {
                        id: 'custom-ranges',
                        title: '✏️ Plages sur mesure',
                        sub: 'Ex: 1-2, 3-5, 6',
                      },
                    ] as const
                  ).map((m) => (
                    <button
                      key={m.id}
                      type="button"
                      onClick={() =>
                        setSplitConfig({ ...splitConfig, mode: m.id })
                      }
                      className={`k-glass-card p-3 text-left transition ${
                        splitConfig.mode === m.id
                          ? 'border-[var(--k-accent)] bg-[rgba(var(--k-accent-rgb),0.14)]'
                          : ''
                      }`}
                    >
                      <div className="text-xs font-semibold text-white">
                        {m.title}
                      </div>
                      <div className="text-[11px] text-[var(--k-dim)] mt-0.5">
                        {m.sub}
                      </div>
                    </button>
                  ))}
                </div>

                {splitConfig.mode === 'by-max-size-mb' && (
                  <div className="flex items-center gap-3 pt-1">
                    <span className="text-xs text-[var(--k-muted)]">
                      Taille maximale par fichier PDF :
                    </span>
                    <input
                      type="number"
                      min={0.5}
                      max={100}
                      step={0.5}
                      value={splitConfig.maxSizeMb}
                      onChange={(e) =>
                        setSplitConfig({
                          ...splitConfig,
                          maxSizeMb: Number(e.target.value) || 5,
                        })
                      }
                      className="k-input w-24 py-1 px-2.5 text-xs"
                    />
                    <span className="text-xs text-[var(--k-dim)]">Mo maximum</span>
                  </div>
                )}

                {splitConfig.mode === 'every-n-pages' && (
                  <div className="flex items-center gap-3 pt-1">
                    <span className="text-xs text-[var(--k-muted)]">
                      Créer un nouveau fichier PDF toutes les :
                    </span>
                    <input
                      type="number"
                      min={1}
                      max={pages.length || 100}
                      value={splitConfig.everyNPages}
                      onChange={(e) =>
                        setSplitConfig({
                          ...splitConfig,
                          everyNPages: Number(e.target.value) || 1,
                        })
                      }
                      className="k-input w-20 py-1 px-2.5 text-xs"
                    />
                    <span className="text-xs text-[var(--k-dim)]">page(s)</span>
                  </div>
                )}

                {splitConfig.mode === 'custom-ranges' && (
                  <div className="flex items-center gap-3 pt-1">
                    <span className="text-xs text-[var(--k-muted)]">
                      Plages de pages (séparées par des virgules) :
                    </span>
                    <input
                      type="text"
                      value={splitConfig.customRanges}
                      onChange={(e) =>
                        setSplitConfig({
                          ...splitConfig,
                          customRanges: e.target.value,
                        })
                      }
                      placeholder="1-2, 3, 4-6"
                      className="k-input w-64 py-1 px-2.5 text-xs font-mono"
                    />
                  </div>
                )}

                {splitChunks.length > 0 && (
                  <div className="space-y-2 pt-2 border-t border-white/10">
                    <div className="text-xs font-semibold text-[var(--k-accent)]">
                      Lots PDF générés ({splitChunks.length}) :
                    </div>
                    <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                      {splitChunks.map((ch) => (
                        <div
                          key={ch.id}
                          className="flex items-center justify-between rounded-xl bg-black/40 border border-white/10 px-3 py-2 text-xs"
                        >
                          <div className="truncate pr-2">
                            <div className="font-semibold text-white truncate">
                              {ch.filename}
                            </div>
                            <div className="text-[10.5px] text-[var(--k-dim)]">
                              {ch.pageRangeLabel} • {ch.pageCount} page(s) •{' '}
                              {formatBytes(ch.sizeBytes)}
                            </div>
                          </div>
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={() =>
                                onOpenGeneratedPdfInNewTab(ch.bytes, ch.filename)
                              }
                              className="k-btn py-1 px-2 text-[11px]"
                              title="Ouvrir ce lot dans un nouvel onglet"
                            >
                              Onglet
                            </button>
                            <button
                              type="button"
                              onClick={() =>
                                onSaveBytesToDisk(ch.bytes, ch.filename, [
                                  { name: 'Document PDF', extensions: ['pdf'] },
                                ])
                              }
                              className="k-btn py-1 px-2 text-[11px]"
                            >
                              <Download className="h-3 w-3 text-[var(--k-accent)]" />
                              PDF
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                )}
              </div>
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
