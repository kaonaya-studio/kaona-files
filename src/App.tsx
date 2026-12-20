import { afterStartup, UPDATE_CHECK_AFTER_MS } from './utils/afterStartup';
import { SERVICES } from './config/services';
import { extractPastedFiles } from './utils/targetSize';
import React, { Suspense, useCallback, useEffect, useMemo, useRef, useState } from 'react';
import JSZip from 'jszip';
import {
  confirmWork,
  placePill, playKaonaSound, setupKaonaSoundListeners, showKaonaToast } from './utils/kaonaKit';
import {
  PenTool,
  Type,
  Calendar,
  Stamp,
  Check,
  X as XIcon,
  Eraser,
  Highlighter,
  Square as SquareIcon,
  MousePointer,
  FolderOpen,
  FilePlus2,
  Download,
  Copy,
  LayoutGrid,
  RotateCw,
  Undo2,
  Redo2,
  ZoomIn,
  ZoomOut,
  Sparkles,
  PieChart,
  Droplets,
  FileCode2,
  Layers,
  Plus,
  ChevronLeft,
  ChevronRight,
  FileText,
  Pencil,
  Trash2,
  Shield,
  Sliders,
  GripVertical,
  ArrowLeftRight,
  Upload,
  Wand2,
  Crop,
  SplitSquareHorizontal,
  QrCode,
  Lock,
  ScanText,
  Search,
  Moon,
  ShieldCheck,
  BookOpen,
  Scale,
  FileSpreadsheet,
  Volume2,
  Table,
  Receipt,
  IdCard,
  Scissors,
  Leaf,
  Smartphone,
  Pipette,
  Languages,
  Hand,
  Globe,
  Maximize2,
  Bug,
  FilePenLine,
  Wifi,
  Cpu,
  Presentation,
  FormInput,
  Users,
  FileOutput,
  Film,
  LayoutTemplate,
  Printer,
  Save,
  MessageSquare,
  Strikethrough,
  Underline as UnderlineIcon,
  MoveUpRight,
  Circle,
  Ruler,
  MessageSquarePlus,
  AlertTriangle,
  Columns2,
  PanelLeftClose,
  PanelLeftOpen,
  PanelRightClose,
  PanelRightOpen,
  Minimize2,
  ChevronDown,
  BookMarked,
  Pin,
  ShieldAlert,
  Share2,
  ArrowLeft,
  Settings,
  BadgeCheck,
  ExternalLink,
  Laptop,
  Loader2,
  ScanLine,
  House,
  PanelLeft,
  Files as FilesIcon,
} from 'lucide-react';
import { Capacitor } from '@capacitor/core';
import {
  isDocumentScannerUsable,
  scanDocumentPages,
  type ScannedPage,
} from './utils/documentScanner';
import { ScanCaptureFx } from './components/ScanCaptureFx';
import {
  DEFAULT_APPEARANCE_PREFS,
  PAGE_VISUAL_THEMES,
  SIGNATURE_COLORS,
  SIGNATURE_FONTS,
  type ActiveTool,
  type AppearancePreferences,
  type AutofillProfile,
  type ColorFilterMode,
  type CompressionPreset,
  type CropBoxNormalized,
  type CryptoSealConfig,
  type DocumentMetadata,
  type DocumentSignatureVerification,
  type ExportFormat,
  type ExportSettings,
  type ExternalOpenedFilePayload,
  type InspectedColorAndFontSample,
  type KaonaThemeId,
  type LegalHeaderFooterConfig,
  type LoadedSourceDoc,
  type MagicEnhancementConfig,
  type MagicEraserMode,
  type MarkdownFontScale,
  type MarkdownPageOrientation,
  type MarkdownSourceState,
  type PageAnnotation,
  type PageDecorConfig,
  type PageDescriptor,
  type PdfBookmarkItem,
  type PdfFormFieldItem,
  type PinnedSnippetItem,
  type PresentationDeckState,
  type ReadingComfortMode,
  type RecentDocumentEntry,
  type SearchMatchItem,
  type SignatureCategory,
  type SignatureItem,
  type SignatureMode,
  type TranslationLanguageCode,
  type UpdateCheckResult,
  type VisualLibraryEntry,
  type WatermarkConfig,
  type WindowStateInfo,
} from './types/pdf';
import {
  applyAppearanceToDocument,
  renderSmoothAmbientBackdropDataUrl,
} from './utils/appearanceEngine';
import {
  TRANSLATION_LANGUAGES,
  autoDetectPageParagraphBlocks,
  extractNormalizedTextSpansForPage,
  translateTextHybrid,
} from './utils/pdfPrecisionTools';
import {
  clearPdfjsCache,
  compileImagesExport,
  convertImageFileToPdfBytes,
  convertImagesToCustomPdfBytes,
  createBlankPagePdfBytes,
  createTwoUpPdfBytes,
  exportWorkspaceToPdfBytes,
  formatBytes,
  generateSampleContractPdf,
  inspectPdfBytes,
  type ImageToPdfOptions,
} from './utils/pdfEngine';
import {
  autoDetectDeskewAngle,
  autoDetectWhitespaceCropBox,
  checkIfPdfRequiresPassword,
  convertMarkdownOrTextToPdfBytes,
  createBookletPdfBytes,
  createFourUpPdfBytes,
  sanitizeAndRepairPdfBytes,
  unlockPasswordProtectedPdfBytes,
} from './utils/pdfProTools';
import {
  applyFilledFormFieldsToSourceDoc,
  applyLegalHeaderFooterAndBatesToPdfBytes,
  computeSha256Hex,
  extractBookmarksAndTocFromWorkspace,
  renderCryptoSealCartoucheDataUrl,
  sealPdfWithCryptographicProof,
  searchFullTextInWorkspace,
  verifyPdfDigitalSignaturesAndForms,
} from './utils/pdfEnterpriseTools';
import { renderLetteredSignature, renderStampBadge } from './utils/signatureRenderer';
import { hasNativeMediaTools, isPdfPasswordProtectionAvailable } from './utils/platformFeatures';
import { MobileTabBar, MOBILE_TAB_BAR_CLEARANCE, type MobileHomeTab } from './components/mobile/MobileTabBar';
import { MobileExploreView } from './components/mobile/MobileExploreView';
import { MobileToolsView } from './components/mobile/MobileToolsView';
import { PageThumbnail } from './components/PageThumbnail';
import { PdfPageEditor } from './components/PdfPageEditor';
import { VoiceReaderBar } from './components/VoiceReaderBar';
import { WelcomeHub } from './components/WelcomeHub';
import {
  WindowControls,
  resolveWindowControlsStyle,
} from './components/shell/WindowControls';
import { ShortcutKeys } from './components/ShortcutKeys';
import { EdgeGrip, readStoredWidth, storeWidth } from './components/shell/EdgeGrip';
import { WindowResizeHandles } from './components/shell/WindowResizeHandles';
import { useTooltipLayer } from './components/shell/TooltipLayer';
import { ShortcutsHost } from './components/shell/ShortcutsHost';
import { setCatalog as setShortcutCatalog } from './core/userShortcuts';
import { DocDetailsPanel } from './components/shell/DocDetailsPanel';
import { ShellNavItem, ShellNavGroup } from './components/shell/ShellNav';
import { shellString } from './i18n/shellStrings';
import { LibraryExplorer } from './components/LibraryExplorer';
import { libraryString } from './i18n/libraryStrings';
import { diskString } from './i18n/diskStrings';
import { dupString } from './i18n/dupStrings';
import { cleanupString } from './i18n/cleanupStrings';
import { viewerString, themeShortLabel } from './i18n/viewerStrings';
import { SourcesPanel } from './components/SourcesPanel';
import { hasFolderSources } from './sources/folderSources';
import { AutofillVaultPanel } from './components/AutofillVaultPanel';
import { SplitReferencePane } from './components/SplitReferencePane';
import { PinnedSnippetsDock } from './components/PinnedSnippetsDock';

import type { UtilityTab } from './components/UtilitiesModal';
import type { EnterpriseTab } from './components/EnterpriseSuiteModal';
import type { SmartStudioTab } from './components/SmartStudioModal';
import type { CommandPaletteAction } from './components/CommandPaletteModal';
import type { PendingEncryptedPdfRequest } from './components/PasswordPromptModal';

// ─── LAZY LOADED MODALS (Loaded on-demand to optimize bundle size & memory) ───
const SignatureModal = React.lazy(() =>
  import('./components/SignatureModal').then((m) => ({ default: m.SignatureModal }))
);
const PageOrganizerModal = React.lazy(() =>
  import('./components/PageOrganizerModal').then((m) => ({ default: m.PageOrganizerModal }))
);
const UtilitiesModal = React.lazy(() =>
  import('./components/UtilitiesModal').then((m) => ({ default: m.UtilitiesModal }))
);
const SettingsExportModal = React.lazy(() =>
  import('./components/SettingsExportModal').then((m) => ({ default: m.SettingsExportModal }))
);
const ComparePdfModal = React.lazy(() =>
  import('./components/ComparePdfModal').then((m) => ({ default: m.ComparePdfModal }))
);
const EnterpriseSuiteModal = React.lazy(() =>
  import('./components/EnterpriseSuiteModal').then((m) => ({ default: m.EnterpriseSuiteModal }))
);
const SmartStudioModal = React.lazy(() =>
  import('./components/SmartStudioModal').then((m) => ({ default: m.SmartStudioModal }))
);
const CommandPaletteModal = React.lazy(() =>
  import('./components/CommandPaletteModal').then((m) => ({ default: m.CommandPaletteModal }))
);
const BugReportModal = React.lazy(() =>
  import('./components/BugReportModal').then((m) => ({ default: m.BugReportModal }))
);
const LanTransferModal = React.lazy(() =>
  import('./components/LanTransferModal').then((m) => ({ default: m.LanTransferModal }))
);
const WirelessQrBridgeModal = React.lazy(() =>
  import('./components/WirelessQrBridgeModal').then((m) => ({ default: m.WirelessQrBridgeModal }))
);
const BatchStudioModal = React.lazy(() =>
  import('./components/BatchStudioModal').then((m) => ({ default: m.BatchStudioModal }))
);
const LocalAiAuditModal = React.lazy(() =>
  import('./components/LocalAiAuditModal').then((m) => ({ default: m.LocalAiAuditModal }))
);
const OfficeExportModal = React.lazy(() =>
  import('./components/OfficeExportModal').then((m) => ({ default: m.OfficeExportModal }))
);
const PresentationDecorStudioModal = React.lazy(() =>
  import('./components/PresentationDecorStudioModal').then((m) => ({ default: m.PresentationDecorStudioModal }))
);
const AutoParapheurModal = React.lazy(() =>
  import('./components/AutoParapheurModal').then((m) => ({ default: m.AutoParapheurModal }))
);
const FormsAndSignersModal = React.lazy(() =>
  import('./components/FormsAndSignersModal').then((m) => ({ default: m.FormsAndSignersModal }))
);
const PresentationStageModal = React.lazy(() =>
  import('./components/PresentationStageModal').then((m) => ({ default: m.PresentationStageModal }))
);
const PresentationExportModal = React.lazy(() =>
  import('./components/PresentationExportModal').then((m) => ({ default: m.PresentationExportModal }))
);
const TemplateGalleryModal = React.lazy(() =>
  import('./components/TemplateGalleryModal').then((m) => ({ default: m.TemplateGalleryModal }))
);
const SmartAutoRedactModal = React.lazy(() =>
  import('./components/SmartAutoRedactModal').then((m) => ({ default: m.SmartAutoRedactModal }))
);
const PrintPreviewModal = React.lazy(() =>
  import('./components/PrintPreviewModal').then((m) => ({ default: m.PrintPreviewModal }))
);
const SearchableOcrModal = React.lazy(() =>
  import('./components/SearchableOcrModal').then((m) => ({ default: m.SearchableOcrModal }))
);
const ScanReadyModal = React.lazy(() =>
  import('./components/ScanReadyModal').then((m) => ({ default: m.ScanReadyModal }))
);
const PasswordPromptModal = React.lazy(() =>
  import('./components/PasswordPromptModal').then((m) => ({ default: m.PasswordPromptModal }))
);
const AntiUsurpationModal = React.lazy(() =>
  import('./components/AntiUsurpationModal').then((m) => ({ default: m.AntiUsurpationModal }))
);
const InvoiceAccountingModal = React.lazy(() =>
  import('./components/InvoiceAccountingModal').then((m) => ({ default: m.InvoiceAccountingModal }))
);
const MediaCompressorModal = React.lazy(() =>
  import('./components/MediaCompressorModal').then((m) => ({ default: m.MediaCompressorModal }))
);
const PhotoLocationSheet = React.lazy(() =>
  import('./components/mobile/PhotoLocationSheet').then((m) => ({ default: m.PhotoLocationSheet }))
);
const FileHashSheet = React.lazy(() =>
  import('./components/mobile/FileHashSheet').then((m) => ({ default: m.FileHashSheet }))
);
import {
  signPdfWithPadesPkcs7,
  type SignPdfPadesOptions,
} from './utils/pdfPadesSigner';
import {
  computeLibraryEntryId,
  extractDocumentSearchIndex,
  findVisualLibraryEntry,
  generateCoverThumbnailDataUrl,
  inferDefaultCollection,
  loadAllVisualLibraryEntries,
  loadOfflineBytesFromLibrary,
  removeVisualLibraryEntry,
  updateLibraryEntryMetadata,
  updateLibraryReadingProgress,
  upsertVisualLibraryEntry,
} from './utils/libraryPersistence';
import { detectWorkspaceScannedStatus } from './utils/searchableOcrEngine';
import {
  fetchExtensionSourceDocument,
  formatCompactWebSourceLabel,
  getExtensionManifestVersion,
  handoffDocumentToDesktopApp,
  isBrowserExtensionRuntime,
  openExtensionDetailsSettings,
  openUrlInNativeBrowserViewer,
  parseExtensionSourceRequest,
  isTrustedExtensionNavigation,
  type FetchedExtensionError,
} from './utils/browserExtensionBridge';
import {
  importEbookOrComicFile,
  isSupportedEbookOrComicFile,
} from './utils/ebookImporter';
import { importKeynoteOrPptxFile } from './utils/keynoteImporter';
import {
  convertIncomingOfficeOrWebFileToPdf,
  isSupportedIncomingOfficeOrWebFile,
} from './utils/officeFileImporter';
import {
  clearWorkspaceSessionInIndexedDb,
  loadWorkspaceSessionFromIndexedDb,
  saveWorkspaceSessionToIndexedDb,
  type PersistedWorkspaceSession,
} from './utils/sessionPersistence';
import type { GeneratedTemplateResult } from './utils/templateLibraryEngine';
import type { LocalAuditFinding } from './utils/pdfLocalAuditEngine';
import { useI18n } from './i18n/I18nContext';
import { getLanguageMeta, SUPPORTED_LANGUAGES } from './i18n/translations';
import { KaonaSelect } from './components/KaonaSelect';
import { compareVersions } from './utils/releaseNotes';

const VAULT_STORAGE_KEY = 'kaona_pdf_signature_vault_v1';
const SETTINGS_STORAGE_KEY = 'kaona_pdf_settings_v2';
// Left sidebar: wide enough for the longest label of the 15 languages (same as --k-side-w).
const DEFAULT_LEFT_SIDE_WIDTH = 264;
const RECENT_DOCS_STORAGE_KEY = 'kaona_pdf_recent_docs_v1';

interface HistorySnapshot {
  pages: PageDescriptor[];
  annotations: PageAnnotation[];
  activePageIndex: number;
}

interface WorkspaceTabItem {
  id: string;
  title: string;
  sourceDocs: LoadedSourceDoc[];
  pages: PageDescriptor[];
  annotations: PageAnnotation[];
  activePageIndex: number;
  metadata: DocumentMetadata;
  watermark: WatermarkConfig;
  undoStack: HistorySnapshot[];
  redoStack: HistorySnapshot[];
  markdownSource?: MarkdownSourceState | null;
  presentationDeck?: PresentationDeckState | null;
  customBookmarks?: PdfBookmarkItem[];
  originFilePath?: string;
  isDirty?: boolean;
}

/**
 * Viewport Virtualization Wrapper for Large Multi-Page PDFs (50 to 1,000+ pages).
 * Keeps exact zoomed pixel dimensions off-screen so scroll position & scrollbar stay 100% accurate
 * while mounting heavy <canvas> + interactive DOM layers only near the viewport.
 */
const VirtualizedPageSlot: React.FC<{
  page: PageDescriptor;
  pageIndex: number;
  activePageIndex: number;
  totalPages: number;
  zoom: number;
  scrollRoot: HTMLElement | null;
  children: React.ReactNode;
}> = ({ page, pageIndex, activePageIndex, totalPages, zoom, scrollRoot, children }) => {
  const slotRef = useRef<HTMLDivElement | null>(null);
  const alwaysMount = totalPages <= 14 || Math.abs(pageIndex - activePageIndex) <= 2;
  const [isNearViewport, setIsNearViewport] = useState<boolean>(alwaysMount);

  useEffect(() => {
    if (alwaysMount) {
      setIsNearViewport(true);
      return;
    }
    const el = slotRef.current;
    if (!el || typeof IntersectionObserver === 'undefined') {
      setIsNearViewport(true);
      return;
    }
    const obs = new IntersectionObserver(
      (entries) => {
        const entry = entries[0];
        if (entry) {
          setIsNearViewport(entry.isIntersecting);
        }
      },
      {
        root: scrollRoot,
        rootMargin: '1150px 0px',
      }
    );
    obs.observe(el);
    return () => obs.disconnect();
  }, [alwaysMount, scrollRoot]);

  const rot = ((page.rotation % 360) + 360) % 360;
  const baseW = rot === 90 || rot === 270 ? page.height : page.width;
  const baseH = rot === 90 || rot === 270 ? page.width : page.height;
  const cb = page.cropBox;
  const estW = Math.round(baseW * (cb ? cb.width : 1) * zoom);
  const estH = Math.round(baseH * (cb ? cb.height : 1) * zoom);

  return (
    <div ref={slotRef} className="flex items-center justify-center">
      {alwaysMount || isNearViewport ? (
        children
      ) : (
        <div
          style={{ width: `${estW}px`, height: `${estH}px` }}
          className="flex flex-col items-center justify-center rounded-lg border border-white/10 bg-white/[0.04] shadow-xl"
        >
          <span className="font-mono text-xs text-white/35">Page {pageIndex + 1}</span>
        </div>
      )}
    </div>
  );
};

export default function App() {
  const {
    t,
    language,
    setLanguagePreference,
    localeBcp47,
    updatePlatformLocaleHints,
  } = useI18n();
  const V = useCallback(
    (key: Parameters<typeof viewerString>[1], vars?: Record<string, string | number>) =>
      viewerString(language, key, vars),
    [language]
  );

  // Kaona Visual Theme & Smooth Appearance state (default: solid background, zero banding)
  const [theme, setTheme] = useState<KaonaThemeId>('glass');
  const [appearancePrefs, setAppearancePrefs] = useState<AppearancePreferences>(
    DEFAULT_APPEARANCE_PREFS
  );
  const [ambientDataUrl, setAmbientDataUrl] = useState<string | null>(null);
  const [lightBackdrop, setLightBackdrop] = useState<boolean>(false);
  const [leftSideWidth, setLeftSideWidth] = useState<number>(DEFAULT_LEFT_SIDE_WIDTH);

  // Window state (for frameless desktop window)
  const [winState, setWinState] = useState<WindowStateInfo>({
    isMaximized: false,
    isFullScreen: false,
    isFocused: true,
  });

  // Export & Compression Settings
  const [exportSettings, setExportSettings] = useState<ExportSettings>({
    format: 'pdf',
    compressionPreset: 'balanced',
    imageQuality: 0.84,
    dpiScale: 2,
    flattenSignatures: false,
    pageNumbering: 'none',
    passwordProtected: false,
    userPassword: '',
    allowPrinting: true,
    allowCopying: true,
    allowModifying: false,
    sanitizeAntiTracking: false,
  });

  // Loaded source PDFs & Workspace pages
  const [sourceDocs, setSourceDocs] = useState<LoadedSourceDoc[]>([]);
  const [pages, setPages] = useState<PageDescriptor[]>([]);
  const [activePageIndex, setActivePageIndex] = useState<number>(0);
  const [annotations, setAnnotations] = useState<PageAnnotation[]>([]);
  const [selectedAnnotationId, setSelectedAnnotationId] = useState<string | null>(null);

  // Undo / Redo stacks
  const [undoStack, setUndoStack] = useState<HistorySnapshot[]>([]);
  const [redoStack, setRedoStack] = useState<HistorySnapshot[]>([]);

  // Active Tool & Zoom
  const [activeTool, setActiveTool] = useState<ActiveTool>('select');
  const [zoom, setZoom] = useState<number>(1.1);
  const [freehandColor, setFreehandColor] = useState<string>('#1d4ed8');
  const [freehandStrokeWidth, setFreehandStrokeWidth] = useState<number>(3);

  // Signature Vault & Active Pending Signature/Stamp
  const [vault, setVault] = useState<SignatureItem[]>([]);
  const [pendingSignature, setPendingSignature] = useState<SignatureItem | null>(null);
  const [pendingStampUrl, setPendingStampUrl] = useState<string | null>(null);

  // Modals
  const [sigModalOpen, setSigModalOpen] = useState<boolean>(false);
  const [sigModalCategory, setSigModalCategory] = useState<SignatureCategory>('signature');
  const [sigModalMode, setSigModalMode] = useState<SignatureMode>('lettered');
  const [organizerOpen, setOrganizerOpen] = useState<boolean>(false);
  const [utilitiesOpen, setUtilitiesOpen] = useState<boolean>(false);
  const [utilityTab, setUtilityTab] = useState<UtilityTab>('converter');
  const [settingsModalOpen, setSettingsModalOpen] = useState<boolean>(false);
  const [settingsInitialSection, setSettingsInitialSection] = useState<'app' | 'export' | undefined>(
    undefined
  );
  const [commandPaletteOpen, setCommandPaletteOpen] = useState<boolean>(false);
  const [rightInspectorTab, setRightInspectorTab] = useState<'sign' | 'tools' | 'export'>('sign');
  const [toolsFilterQuery, setToolsFilterQuery] = useState<string>('');
  const [shortcutsOpen, setShortcutsOpen] = useState<boolean>(false);
  const [compareModalOpen, setCompareModalOpen] = useState<boolean>(false);
  const [enterpriseModalOpen, setEnterpriseModalOpen] = useState<boolean>(false);
  const [enterpriseTab, setEnterpriseTab] = useState<EnterpriseTab>('crypto-seal');
  const [smartStudioOpen, setSmartStudioOpen] = useState<boolean>(false);
  const [smartStudioTab, setSmartStudioTab] = useState<SmartStudioTab>('tables');
  const [voiceReaderOpen, setVoiceReaderOpen] = useState<boolean>(false);
  const [bugReportOpen, setBugReportOpen] = useState<boolean>(false);
  const [qrBridgeOpen, setQrBridgeOpen] = useState<boolean>(false);
  const [lanTransferOpen, setLanTransferOpen] = useState<boolean>(false);
  // The wireless QR bridge runs a LAN server in the desktop app: hide it everywhere else
  // (Android, iOS, browser extension), where it cannot start.
  const hasQrBridge = typeof window !== 'undefined' && Boolean(window.kaonaDesktop?.startQrBridge);
  const hasLanTransfer = typeof window !== 'undefined' && Boolean(window.kaonaDesktop?.lan);
  const [batchStudioOpen, setBatchStudioOpen] = useState<boolean>(false);
  const [aiAuditOpen, setAiAuditOpen] = useState<boolean>(false);
  const [officeExportOpen, setOfficeExportOpen] = useState<boolean>(false);
  const [presentationDecorOpen, setPresentationDecorOpen] = useState<boolean>(false);
  const [autoParapheurOpen, setAutoParapheurOpen] = useState<boolean>(false);
  const [formsSignersOpen, setFormsSignersOpen] = useState<boolean>(false);
  const [formsSignersTab, setFormsSignersTab] = useState<
    'acroform' | 'multi-signer' | 'consolidate'
  >('acroform');
  const [presentationStageOpen, setPresentationStageOpen] = useState<boolean>(false);
  const [presExportOpen, setPresExportOpen] = useState<boolean>(false);
  const [presExportTab, setPresExportTab] = useState<'pptx' | 'video'>('pptx');
  const [templateGalleryOpen, setTemplateGalleryOpen] = useState<boolean>(false);
  const [autoRedactOpen, setAutoRedactOpen] = useState<boolean>(false);
  const [printModalOpen, setPrintModalOpen] = useState<boolean>(false);
  const [searchableOcrOpen, setSearchableOcrOpen] = useState<boolean>(false);
  const [scannedPageIndices, setScannedPageIndices] = useState<number[]>([]);
  const [scanBannerDismissedForTab, setScanBannerDismissedForTab] = useState<
    Record<string, boolean>
  >({});
  const [pendingEncryptedPdf, setPendingEncryptedPdf] =
    useState<PendingEncryptedPdfRequest | null>(null);

  // v2.2.0 Anti-Cockpit Decluttering, Collapsible Sidebars, 2-Page Book Spread, Zen Mode & Context Menu
  const [leftSidebarCollapsed, setLeftSidebarCollapsed] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth < 900 : false
  );
  const [rightSidebarCollapsed, setRightSidebarCollapsed] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth < 1100 : false
  );
  const [proStudiosMenuOpen, setProStudiosMenuOpen] = useState<boolean>(false);
  const [toolbarCategory, setToolbarCategory] = useState<
    'read' | 'annotate' | 'sign' | 'edit'
  >('read');
  const [spreadTwoPageMode, setSpreadTwoPageMode] = useState<boolean>(false);
  const [coverPageSolo, setCoverPageSolo] = useState<boolean>(true);
  const [zenMode, setZenMode] = useState<boolean>(false);
  const [notesOnlyUnresolved, setNotesOnlyUnresolved] = useState<boolean>(false);

  // v2.3.0: Anti-Usurpation Studio, Invoice Accounting, Split View, Pinned Snippets, Visual Cover Library & Mobile Touch Reader
  const [antiUsurpationOpen, setAntiUsurpationOpen] = useState<boolean>(false);
  const [invoiceAccountingOpen, setInvoiceAccountingOpen] = useState<boolean>(false);
  const [mediaCompressorOpen, setMediaCompressorOpen] = useState<boolean>(false);
  // Phone home: floating tab bar (Home · Tools · Explore · Compress · Settings) and its two sheets
  const [mobileHomeTab, setMobileHomeTab] = useState<MobileHomeTab>('home');
  const [photoLocationOpen, setPhotoLocationOpen] = useState<boolean>(false);
  const [fileHashSheet, setFileHashSheet] = useState<{ initial: { bytes: Uint8Array; name: string } | null } | null>(null);
  const nativeMediaToolsAvailable = useMemo(() => hasNativeMediaTools(), []);
  // Native document scanner (iOS VisionKit / Android ML Kit): usable only on a phone that supports it
  const [documentScannerUsable, setDocumentScannerUsable] = useState<boolean>(false);
  const [scanFx, setScanFx] = useState<{ pages: ScannedPage[]; truncated: boolean } | null>(null);
  const [scanSession, setScanSession] = useState<{ pages: ScannedPage[]; truncated: boolean } | null>(null);
  const [splitViewOpen, setSplitViewOpen] = useState<boolean>(false);
  const [pinnedSnippets, setPinnedSnippets] = useState<PinnedSnippetItem[]>([]);
  const [libraryEntries, setLibraryEntries] = useState<VisualLibraryEntry[]>([]);
  const [activeLibraryEntryId, setActiveLibraryEntryId] = useState<string>('');
  const [isMobileViewport, setIsMobileViewport] = useState<boolean>(() =>
    typeof window !== 'undefined' ? window.innerWidth < 768 : false
  );
  // The phone tab bar and its tabs only while no document is open (the reader dock takes over then)
  const mobileTabsShown = isMobileViewport && pages.length === 0;
  const touchSwipeStartRef = useRef<{
    x: number;
    y: number;
    time: number;
    startScrollLeft: number;
    maxScrollLeft: number;
  } | null>(null);
  const pinchZoomRef = useRef<{ startDist: number; startZoom: number } | null>(null);
  const [mobileSheet, setMobileSheet] = useState<
    'read' | 'annotate' | 'sign' | 'tools' | null
  >(null);
  const [contextMenu, setContextMenu] = useState<{
    x: number;
    y: number;
    kind: 'thumbnail' | 'canvas';
    pageIdx: number;
    normX?: number;
    normY?: number;
  } | null>(null);

  // Desktop File Lifecycle, Dirty Tracking, Unsaved Guard & Session Recovery
  const [activeOriginFilePath, setActiveOriginFilePath] = useState<string | undefined>(undefined);
  const [activeTabIsDirty, setActiveTabIsDirty] = useState<boolean>(false);
  const [unsavedPrompt, setUnsavedPrompt] = useState<
    | { kind: 'close-tab'; tabId: string; title: string }
    | { kind: 'close-window'; dirtyCount: number; quit?: boolean }
    | null
  >(null);
  const [savedSessionPayload, setSavedSessionPayload] = useState<PersistedWorkspaceSession | null>(
    null
  );
  const lastHoverNormRef = useRef<{ x: number; y: number }>({ x: 0.48, y: 0.48 });
  const copiedAnnotationRef = useRef<{ ann: PageAnnotation; copiedAt: number } | null>(null);
  const inlineFormCommitTimerRef = useRef<number | null>(null);

  // Multi-Tab Workspace State
  const [activeStudioModule, setActiveStudioModule] = useState<string>('develop');
  // Desktop Library: file explorer ("files", the default) or the tools home ("tools").
  const hasDesktopLibrary = Boolean(window.kaonaDesktop?.library);
  // Desktop window shell (three islands, foldable sidebar, details panel): every platform except
  // the native iOS / Android apps, which keep their own layout.
  const desktopShell = !Capacitor.isNativePlatform();
  const windowControlsStyle = useMemo(() => resolveWindowControlsStyle(), []);
  const [shellSideW, setShellSideW] = useState<number>(() =>
    readStoredWidth('kaona:shell:sideW', DEFAULT_LEFT_SIDE_WIDTH, 220, 360)
  );
  const changeShellSideW = (next: number) => {
    setShellSideW(next);
    storeWidth('kaona:shell:sideW', next);
  };
  const [sidebarRail, setSidebarRail] = useState<boolean>(() => {
    try {
      return localStorage.getItem('kaona:shell:rail') === '1';
    } catch {
      return false;
    }
  });
  const toggleSidebarRail = useCallback(() => {
    setSidebarRail((prev) => {
      const next = !prev;
      try {
        localStorage.setItem('kaona:shell:rail', next ? '1' : '0');
      } catch {
        // Preference only.
      }
      return next;
    });
  }, []);
  // The Windows window is transparent and rounded by the page; square again once maximized.
  const roundWindow =
    desktopShell && Boolean(window.kaonaDesktop?.isDesktop) && /Windows/i.test(navigator.userAgent) && !winState.isMaximized && !winState.isFullScreen;
  useEffect(() => {
    const el = document.documentElement;
    if (roundWindow) el.setAttribute('data-round', '1');
    else el.removeAttribute('data-round');
    return () => el.removeAttribute('data-round');
  }, [roundWindow]);
  const [selectedRecentId, setSelectedRecentId] = useState<string | null>(null);
  useTooltipLayer(desktopShell);
  // Ctrl+B (Cmd+B on a Mac) folds the sidebar into its icon rail, except while typing
  const shellSidebarShown = desktopShell && (pages.length === 0 || activeStudioModule === 'library');
  useEffect(() => {
    if (!shellSidebarShown) return;
    const onKey = (e: KeyboardEvent) => {
      if (!(e.ctrlKey || e.metaKey) || e.altKey || e.shiftKey || e.key.toLowerCase() !== 'b') return;
      const el = e.target as HTMLElement | null;
      if (el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName))) return;
      e.preventDefault();
      toggleSidebarRail();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [shellSidebarShown, toggleSidebarRail]);
  const [libraryPane, setLibraryPane] = useState<'files' | 'tools'>(() => {
    try {
      return localStorage.getItem('kaona:library:pane') === 'tools' ? 'tools' : 'files';
    } catch {
      return 'files';
    }
  });
  const selectLibraryPane = useCallback((pane: 'files' | 'tools') => {
    setLibraryPane(pane);
    try {
      localStorage.setItem('kaona:library:pane', pane);
    } catch {
      // Preference only.
    }
  }, []);
  // Clean-up entries of the sidebar and of the Tools page: each opens its function in the Files pane.
  const [cleanupLaunch, setCleanupLaunch] = useState<{ action: 'disk' | 'duplicates' | 'free'; nonce: number } | null>(null);
  const launchCleanup = useCallback(
    (action: 'disk' | 'duplicates' | 'free') => {
      selectLibraryPane('files');
      setCleanupLaunch({ action, nonce: Date.now() });
    },
    [selectLibraryPane]
  );
  const [tabs, setTabs] = useState<WorkspaceTabItem[]>([]);
  const [activeTabId, setActiveTabId] = useState<string>('');
  const [recentDocs, setRecentDocs] = useState<RecentDocumentEntry[]>(() => {
    try {
      const raw = localStorage.getItem(RECENT_DOCS_STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        if (Array.isArray(parsed)) return parsed;
      }
    } catch {
      // ignore
    }
    return [];
  });

  // Hand Pan & External Drag Tracking
  const [isSpacePanning, setIsSpacePanning] = useState<boolean>(false);
  const [isPanningDrag, setIsPanningDrag] = useState<boolean>(false);
  const panDragRef = useRef<{
    startX: number;
    startY: number;
    scrollLeft: number;
    scrollTop: number;
  } | null>(null);
  const externalDragDepthRef = useRef<number>(0);
  const lastNudgeUndoAtRef = useRef<number>(0);

  // Left Sidebar Optional Mode: Pages (Thumbnails) vs Sommaire (Bookmarks/Chapters) vs Notes (Review Thread)
  const [leftSidebarMode, setLeftSidebarMode] = useState<
    'pages' | 'bookmarks' | 'notes'
  >('pages');
  const [bookmarks, setBookmarks] = useState<PdfBookmarkItem[]>([]);
  const [customBookmarks, setCustomBookmarks] = useState<PdfBookmarkItem[]>([]);

  // Reading Comfort / Page & Markdown Visual Theme (8 Themes: Clair, Ivoire chaud, Sombre, Violet, OLED, Émeraude, Océan, Rose)
  const [readingComfortMode, setReadingComfortMode] =
    useState<ReadingComfortMode>('normal');
  const [themeMenuOpen, setThemeMenuOpen] = useState<boolean>(false);

  // Markdown (.md) Live Source State & Apple Keynote / PPTX Deck State
  const [markdownSource, setMarkdownSource] = useState<MarkdownSourceState | null>(null);
  const [presentationDeck, setPresentationDeck] = useState<PresentationDeckState | null>(null);
  const [mdLiveEditorOpen, setMdLiveEditorOpen] = useState<boolean>(false);

  // Continuous Vertical Multi-Page Scroll (Default: true — automatically switches active page on scroll!)
  const [continuousScrollMode, setContinuousScrollMode] = useState<boolean>(true);
  const mainViewportRef = useRef<HTMLElement | null>(null);
  const pageContainerRefs = useRef<Map<number, HTMLDivElement>>(new Map());
  const isProgrammaticScrollRef = useRef<boolean>(false);
  const lastWheelPageTurnRef = useRef<number>(0);

  // Full-Text Search (Ctrl+F) & RGPD Batch Caviardage / Highlight
  const [searchOpen, setSearchOpen] = useState<boolean>(false);
  const [searchQuery, setSearchQuery] = useState<string>('');
  const [searchMatches, setSearchMatches] = useState<SearchMatchItem[]>([]);
  const [activeMatchIdx, setActiveMatchIdx] = useState<number>(0);

  // Official Signature Verifier (PAdES / eIDAS / SHA-256) & Interactive Form Fields (AcroForm)
  const [signatureVerification, setSignatureVerification] =
    useState<DocumentSignatureVerification | null>(null);
  const [formFields, setFormFields] = useState<PdfFormFieldItem[]>([]);

  // Cryptographic Sealing & Audit Proof Certificate Config
  const [cryptoSeal, setCryptoSeal] = useState<CryptoSealConfig>({
    enabled: false,
    signerFullName: '',
    signerEmail: '',
    signerOrganization: '',
    reason: 'Lu et approuvé — Document signé et scellé cryptographiquement',
    location: 'France',
    appendAuditCertificatePage: true,
    placeVisualSealBadgeOnLastPage: true,
  });

  // Optional Customizable Legal Header / Footer & Bates Numbering
  const [legalBates, setLegalBates] = useState<LegalHeaderFooterConfig>({
    enabled: false,
    headerLeft: '{title}',
    headerCenter: 'CONFIDENTIEL',
    headerRight: '{date}',
    footerLeft: 'Certifié Kaona Files',
    footerCenter: '{bates}',
    footerRight: 'Page {page} sur {total}',
    batesEnabled: false,
    batesPrefix: 'PIÈCE N°',
    batesStartNumber: 1,
    batesDigits: 4,
    fontSize: 8.5,
    color: '#334155',
    showSeparatorLine: true,
  });

  // Magic Wand (Baguette Magique) live enhancement state
  const [magic, setMagic] = useState<MagicEnhancementConfig>({
    enabled: false,
    preset: 'auto',
    brightness: 0,
    contrast: 0,
    saturation: 0,
    whitenPaper: true,
    ultraReadableBw: false,
  });

  // v1.5 Precision Tools: Circular HD Magnifier, Smart Auto-Snap Highlighter (Permanent vs Temporary) & Font/Color Eyedropper
  const [magnifierEnabled, setMagnifierEnabled] = useState<boolean>(false);
  const [magnifierZoom, setMagnifierZoom] = useState<number>(3.2);
  const [highlightAutoSnap, setHighlightAutoSnap] = useState<boolean>(true);
  const [highlightIsTemporary, setHighlightIsTemporary] = useState<boolean>(false);
  const [highlightColor, setHighlightColor] = useState<string>('#facc15');
  const [inspectedSamples, setInspectedSamples] = useState<
    InspectedColorAndFontSample[]
  >([]);

  // v1.6 Tools: Magic Chameleon Eraser & Visual Paragraph Translator ("Sur Place")
  const [magicEraserMode, setMagicEraserMode] =
    useState<MagicEraserMode>('chameleon-grain');
  const [translateSourceLang, setTranslateSourceLang] = useState<string>('auto');
  const [translateTargetLang, setTranslateTargetLang] =
    useState<TranslationLanguageCode>('fr');
  const [translateDisplayMode, setTranslateDisplayMode] = useState<
    'in-place' | 'bilingual-card'
  >('in-place');
  const [translateIsTemporary, setTranslateIsTemporary] =
    useState<boolean>(false);
  const [isTranslatingFullPage, setIsTranslatingFullPage] =
    useState<boolean>(false);

  // Update Checker & Auto-Update state
  const [autoUpdate, setAutoUpdate] = useState<boolean>(true);
  const [launchAtStartup, setLaunchAtStartup] = useState<boolean>(false);
  const [appVersion, setAppVersion] = useState<string>(
    () => getExtensionManifestVersion() || __KAONA_APP_VERSION__
  );
  // Microsoft Store (MSIX) build: updates come from the Store, not from kaona-api
  const [isWindowsStore, setIsWindowsStore] = useState(false);
  const [updateCheckResult, setUpdateCheckResult] = useState<UpdateCheckResult | null>(null);
  // Kit 1.2.0 pill on the desktop studio tab bar (Library / open documents)
  const studioTabsRef = useRef<HTMLDivElement | null>(null);
  useEffect(() => {
    const host = studioTabsRef.current;
    if (!host) return;
    placePill(host, host.querySelector('[aria-current="page"]'));
    const onResize = () => placePill(host, host.querySelector('[aria-current="page"]'), true);
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, [activeStudioModule, activeTabId, tabs.length]);
  const [isCheckingUpdate, setIsCheckingUpdate] = useState<boolean>(false);
  const [isInstallingUpdate, setIsInstallingUpdate] = useState<boolean>(false);
  const [updateProgressPercent, setUpdateProgressPercent] = useState<number | null>(null);

  // Browser Extension / Web PDF Interception State (Chrome, Brave, Edge, Vivaldi)
  const [activeBrowserSourceUrl, setActiveBrowserSourceUrl] = useState<string | null>(null);
  const [browserSourceMenuOpen, setBrowserSourceMenuOpen] = useState<boolean>(false);
  const [extensionLoadingUrl, setExtensionLoadingUrl] = useState<string | null>(null);
  const [extensionLoadError, setExtensionLoadError] = useState<FetchedExtensionError | null>(null);
  const [isHandoffToDesktopBusy, setIsHandoffToDesktopBusy] = useState<boolean>(false);
  const lastLoadedExtensionUrlRef = useRef<string>('');

  // Watermark & Metadata
  const [watermark, setWatermark] = useState<WatermarkConfig>({
    enabled: false,
    text: 'CONFIDENTIEL — KAONA FILES',
    opacity: 0.18,
    fontSize: 48,
    color: '#64748b',
    angle: 38,
    position: 'diagonal',
  });

  const [metadata, setMetadata] = useState<DocumentMetadata>({
    title: 'Document Signé Kaona',
    author: '',
    subject: '',
    keywords: 'Kaona Files, Signé',
    creator: 'Kaona Files',
    producer: 'Kaona Files Engine',
  });

  // External file Drag & Drop overlay state
  const [isDraggingExternalFiles, setIsDraggingExternalFiles] = useState<boolean>(false);
  const [isExporting, setIsExporting] = useState<boolean>(false);

  const openFileInputRef = useRef<HTMLInputElement | null>(null);
  const openNewTabInputRef = useRef<HTMLInputElement | null>(null);
  const mergeFileInputRef = useRef<HTMLInputElement | null>(null);
  const insertImageInputRef = useRef<HTMLInputElement | null>(null);
  const presentationFileInputRef = useRef<HTMLInputElement | null>(null);

  // Wire Kaona Kit global sound listeners (click + mouse-only hover on menus/lists). They start after
  // the user's first press or key: before it, the browser refuses audio anyway, and a hover sound would
  // only leave an "AudioContext was not allowed to start" warning in the console.
  useEffect(() => {
    let stop: (() => void) | null = null;
    const start = () => {
      if (stop) return;
      window.removeEventListener('pointerdown', start, true);
      window.removeEventListener('keydown', start, true);
      stop = setupKaonaSoundListeners(document);
    };
    if (navigator.userActivation?.hasBeenActive) start();
    else {
      window.addEventListener('pointerdown', start, true);
      window.addEventListener('keydown', start, true);
    }
    return () => {
      window.removeEventListener('pointerdown', start, true);
      window.removeEventListener('keydown', start, true);
      stop?.();
    };
  }, []);

  const showToast = useCallback((msg: string) => {
    const lower = msg.toLowerCase();
    const sound =
      /erreur|error|impossible|échec|refus|annulé|invalide/.test(lower)
        ? 'error'
        : /copié|copied/.test(lower)
        ? 'copy'
        : /terminé|enregistré|exporté|signé|compressé|transmise/.test(lower)
        ? 'done'
        : 'notify';
    showKaonaToast({
      title: 'Kaona Files',
      text: msg,
      timeout: 3600,
      sound,
    });
  }, []);

  // Apply Kaona appearance tokens (solid or TPDF-dithered ambient backdrop, custom colors, surface blur)
  useEffect(() => {
    const tokens = applyAppearanceToDocument(theme, appearancePrefs);
    if (appearancePrefs.backgroundMode === 'solid') {
      setAmbientDataUrl(null);
    } else {
      setAmbientDataUrl(
        renderSmoothAmbientBackdropDataUrl(
          tokens,
          appearancePrefs.glowIntensity,
          isMobileViewport
        )
      );
    }
  }, [theme, appearancePrefs, isMobileViewport]);

  // Sync window state with Electron frameless window, platform locale & update progress listener
  useEffect(() => {
    if (!window.kaonaDesktop) return;
    window.kaonaDesktop.getWindowState().then(setWinState).catch(() => {});
    window.kaonaDesktop
      .getAutoLaunch?.()
      .then((res) => {
        if (res && typeof res.enabled === 'boolean') {
          setLaunchAtStartup(res.enabled);
        }
      })
      .catch(() => {});
    window.kaonaDesktop
      .getPlatformInfo()
      .then((info) => {
        if (info?.version) setAppVersion(info.version);
        if (info?.windowsStore) setIsWindowsStore(true);
        updatePlatformLocaleHints({
          installerLanguage: info?.installerLanguage ?? null,
          systemLocale: info?.systemLocale ?? null,
          preferredLanguages: info?.preferredLanguages ?? null,
        });
      })
      .catch(() => {});
    const unsubWin = window.kaonaDesktop.onWindowStateChange((st) => {
      setWinState(st);
      document.body.classList.toggle('is-unfocused', !st.isFocused);
    });
    const unsubUpd = window.kaonaDesktop.onUpdateProgress
      ? window.kaonaDesktop.onUpdateProgress((info) => {
          if (typeof info.percent === 'number') {
            setUpdateProgressPercent(info.percent);
          } else if (
            typeof info.received === 'number' &&
            typeof info.total === 'number' &&
            info.total > 0
          ) {
            setUpdateProgressPercent(
              Math.min(100, Math.round((info.received / info.total) * 100))
            );
          }
        })
      : () => {};
    return () => {
      unsubWin();
      unsubUpd();
    };
  }, [updatePlatformLocaleHints]);

  // Tray / menu bar: "Settings" opens the app settings; the menu follows the window's language.
  useEffect(() => {
    const off = window.kaonaDesktop?.onOpenSettings?.(() => {
      setSettingsInitialSection('app');
      setSettingsModalOpen(true);
    });
    return () => off?.();
  }, []);

  useEffect(() => {
    window.kaonaDesktop?.setUiLocale?.(language)?.catch(() => {});
  }, [language]);

  const handleCheckUpdateNow = useCallback(
    async (silent = false) => {
      setIsCheckingUpdate(true);
      try {
        let res: UpdateCheckResult;
        if (window.kaonaDesktop?.checkUpdate) {
          res = await window.kaonaDesktop.checkUpdate();
          // Network error or unpublished route: never shown as "up to date"
          if (res.offlineOrUnpublished && !res.available) {
            res = { ...res, error: res.message || 'offline' };
          }
        } else {
          // Browser fallback against Kaona Update API
          if (!SERVICES.api) throw new Error('service not configured');
          const r = await fetch(
            `${SERVICES.api}/v1/updates/pdf/windows/x86_64/${encodeURIComponent(appVersion)}`
          );
          if (r.status === 204) {
            res = { available: false, currentVersion: appVersion };
          } else if (!r.ok) {
            throw new Error(`HTTP ${r.status}`);
          } else {
            const data = await r.json();
            res = {
              available: Boolean(data?.version && compareVersions(String(data.version), appVersion) > 0),
              currentVersion: appVersion,
              version: data?.version,
              notes: data?.notes,
              pubDate: data?.pub_date,
              url: data?.url,
            };
          }
        }
        setUpdateCheckResult(res);
        if (!silent) {
          if (res.available && res.version) {
            showToast(t('settings.updateAvailable', { version: res.version }));
          } else if (res.error) {
            showToast(t('settings.updateCheckFailed'));
          } else {
            showToast(`${t('settings.upToDate')} · v${res.currentVersion || appVersion}`);
          }
        }
      } catch (err) {
        setUpdateCheckResult({
          available: false,
          currentVersion: appVersion,
          error: err instanceof Error ? err.message : 'offline',
        });
        if (!silent) {
          showToast(t('settings.updateCheckFailed'));
        }
      } finally {
        setIsCheckingUpdate(false);
      }
    },
    [appVersion, showToast, t]
  );

  const handleInstallUpdateNow = useCallback(async () => {
    if (!updateCheckResult?.url) return;
    if (!window.kaonaDesktop?.installUpdate) {
      window.open(updateCheckResult.url, '_blank');
      return;
    }
    setIsInstallingUpdate(true);
    setUpdateProgressPercent(5);
    try {
      const res = await window.kaonaDesktop.installUpdate({
        url: updateCheckResult.url,
        version: updateCheckResult.version,
      });
      if (!res.ok) {
        showToast(`Update error: ${res.error || 'Failed'}`);
        setIsInstallingUpdate(false);
      }
    } catch {
      showToast('Error downloading update');
      setIsInstallingUpdate(false);
    }
  }, [updateCheckResult, showToast]);

  // Load saved app & export settings
  useEffect(() => {
    async function initSettings() {
      let saved: Record<string, unknown> | null = null;
      if (window.kaonaDesktop) {
        saved = await window.kaonaDesktop.loadSettings();
      }
      if (!saved) {
        try {
          const raw = localStorage.getItem(SETTINGS_STORAGE_KEY);
          if (raw) saved = JSON.parse(raw);
        } catch {
          // ignore
        }
      }
      // iOS and Android get updates from their stores: never call the desktop update service there.
      let shouldAutoCheck = Boolean(window.kaonaDesktop?.isDesktop);
      if (saved) {
        if (typeof saved.theme === 'string') setTheme(saved.theme as KaonaThemeId);
        if (saved.appearancePrefs && typeof saved.appearancePrefs === 'object') {
          setAppearancePrefs((prev) => ({
            ...prev,
            ...(saved!.appearancePrefs as Partial<AppearancePreferences>),
          }));
        }
        if (typeof saved.lightBackdrop === 'boolean') setLightBackdrop(saved.lightBackdrop);
        if (typeof saved.autoUpdate === 'boolean') {
          setAutoUpdate(saved.autoUpdate);
          shouldAutoCheck = shouldAutoCheck && saved.autoUpdate;
        }
        if (saved.exportSettings && typeof saved.exportSettings === 'object') {
          // Strip userPassword and passwordProtected to neutralize any previously saved cleartext password
          const { userPassword: _u, passwordProtected: _p, ...cleanExport } =
            saved.exportSettings as Partial<ExportSettings>;
          setExportSettings((prev) => ({
            ...prev,
            ...cleanExport,
            passwordProtected: false,
            userPassword: '',
          }));
        }
      }
      // The automatic check waits for the app to finish opening
      if (shouldAutoCheck && !cancelled) {
        cancelAutoCheck = afterStartup(() => handleCheckUpdateNow(true), UPDATE_CHECK_AFTER_MS);
      }
    }
    let cancelled = false;
    let cancelAutoCheck: (() => void) | null = null;
    initSettings();
    return () => {
      cancelled = true;
      cancelAutoCheck?.();
    };
  }, [handleCheckUpdateNow]);

  const persistAppSettings = useCallback(
    (patch: {
      theme?: KaonaThemeId;
      appearancePrefs?: AppearancePreferences;
      lightBackdrop?: boolean;
      autoUpdate?: boolean;
      exportSettings?: ExportSettings;
    }) => {
      // Strip userPassword and passwordProtected before saving so export passwords never touch disk or localStorage
      let cleanExportSettings = patch.exportSettings ?? exportSettings;
      if (cleanExportSettings) {
        const { userPassword: _u, passwordProtected: _p, ...rest } = cleanExportSettings;
        cleanExportSettings = {
          ...rest,
          passwordProtected: false,
          userPassword: '',
        } as ExportSettings;
      }

      const payload = {
        theme: patch.theme ?? theme,
        appearancePrefs: patch.appearancePrefs ?? appearancePrefs,
        lightBackdrop: patch.lightBackdrop ?? lightBackdrop,
        autoUpdate: patch.autoUpdate ?? autoUpdate,
        exportSettings: cleanExportSettings,
      };
      try {
        localStorage.setItem(SETTINGS_STORAGE_KEY, JSON.stringify(payload));
      } catch {
        // ignore
      }
      if (window.kaonaDesktop) {
        window.kaonaDesktop.saveSettings(payload).catch(() => {});
      }
    },
    [theme, appearancePrefs, lightBackdrop, autoUpdate, exportSettings]
  );

  const handleUpdateAppearancePrefs = useCallback(
    (patch: Partial<AppearancePreferences>) => {
      setAppearancePrefs((prev) => {
        const next = { ...prev, ...patch };
        persistAppSettings({ appearancePrefs: next });
        return next;
      });
    },
    [persistAppSettings]
  );

  const handleResetAppearance = useCallback(() => {
    setTheme('glass');
    setAppearancePrefs(DEFAULT_APPEARANCE_PREFS);
    persistAppSettings({ theme: 'glass', appearancePrefs: DEFAULT_APPEARANCE_PREFS });
    showToast(t('settings.bgMode.solid'));
  }, [persistAppSettings, showToast, t]);

  // Push snapshot to Undo history & mark active tab dirty
  const pushUndo = useCallback(() => {
    setActiveTabIsDirty(true);
    setUndoStack((prev) => [
      ...prev.slice(-29),
      {
        pages: pages.map((p) => ({ ...p })),
        annotations: annotations.map((a) => ({ ...a })),
        activePageIndex,
      },
    ]);
    setRedoStack([]);
  }, [pages, annotations, activePageIndex]);

  const handleUndo = useCallback(() => {
    if (undoStack.length === 0) return;
    const last = undoStack[undoStack.length - 1];
    setRedoStack((prev) => [
      ...prev,
      {
        pages: pages.map((p) => ({ ...p })),
        annotations: annotations.map((a) => ({ ...a })),
        activePageIndex,
      },
    ]);
    setUndoStack((prev) => prev.slice(0, -1));
    setPages(last.pages);
    setAnnotations(last.annotations);
    setActivePageIndex(Math.min(last.activePageIndex, Math.max(0, last.pages.length - 1)));
    setSelectedAnnotationId(null);
    showToast('Action annulée');
  }, [undoStack, pages, annotations, activePageIndex, showToast]);

  const handleRedo = useCallback(() => {
    if (redoStack.length === 0) return;
    const next = redoStack[redoStack.length - 1];
    setUndoStack((prev) => [
      ...prev,
      {
        pages: pages.map((p) => ({ ...p })),
        annotations: annotations.map((a) => ({ ...a })),
        activePageIndex,
      },
    ]);
    setRedoStack((prev) => prev.slice(0, -1));
    setPages(next.pages);
    setAnnotations(next.annotations);
    setActivePageIndex(Math.min(next.activePageIndex, Math.max(0, next.pages.length - 1)));
    setSelectedAnnotationId(null);
    showToast('Action rétablie');
  }, [redoStack, pages, annotations, activePageIndex, showToast]);

  // Load Signature Vault on startup
  useEffect(() => {
    let mounted = true;
    async function initVault() {
      let loaded: SignatureItem[] | null = null;
      if (window.kaonaDesktop) {
        loaded = await window.kaonaDesktop.loadVault();
      }
      if (!loaded || loaded.length === 0) {
        try {
          const raw = localStorage.getItem(VAULT_STORAGE_KEY);
          if (raw) loaded = JSON.parse(raw);
        } catch {
          // ignore
        }
        // Desktop: move a legacy plaintext vault into the encrypted file
        if (window.kaonaDesktop && loaded && loaded.length > 0) {
          await window.kaonaDesktop.saveVault(loaded).catch(() => {});
        }
      }
      if (window.kaonaDesktop) {
        // On desktop the vault only lives in the safeStorage-encrypted file
        try {
          localStorage.removeItem(VAULT_STORAGE_KEY);
        } catch {
          // ignore
        }
      }
      if (loaded && loaded.length > 0) {
        if (mounted) {
          setVault(loaded);
          setPendingSignature(loaded[0]);
        }
      }
    }
    initVault();
    return () => {
      mounted = false;
    };
  }, []);

  const persistVault = useCallback((nextVault: SignatureItem[]) => {
    setVault(nextVault);
    if (window.kaonaDesktop) {
      // Encrypted file only, no plaintext copy in localStorage
      window.kaonaDesktop.saveVault(nextVault).catch(() => {});
      return;
    }
    try {
      localStorage.setItem(VAULT_STORAGE_KEY, JSON.stringify(nextVault));
    } catch {
      // ignore
    }
  }, []);

  const navigateToPage = useCallback(
    (targetIdx: number, smooth = true) => {
      const clamped = Math.max(0, Math.min(pages.length - 1, targetIdx));
      setActivePageIndex(clamped);
      setSelectedAnnotationId(null);

      if (continuousScrollMode && pages.length > 1) {
        const el = pageContainerRefs.current.get(clamped);
        if (el) {
          isProgrammaticScrollRef.current = true;
          el.scrollIntoView({
            behavior: smooth ? 'smooth' : 'auto',
            block: 'start',
          });
          window.setTimeout(() => {
            isProgrammaticScrollRef.current = false;
          }, 420);
        }
      } else if (mainViewportRef.current) {
        mainViewportRef.current.scrollTop = 0;
      }
    },
    [pages.length, continuousScrollMode]
  );

  const recordRecentDoc = useCallback((entry: Omit<RecentDocumentEntry, 'id' | 'lastOpenedAt'>) => {
    setRecentDocs((prev) => {
      const dedupKey = entry.filePath || entry.name;
      const filtered = prev.filter((r) => (r.filePath || r.name) !== dedupKey);
      const next: RecentDocumentEntry[] = [
        {
          ...entry,
          id: `rec_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          lastOpenedAt: Date.now(),
        },
        ...filtered,
      ].slice(0, 12);
      try {
        localStorage.setItem(RECENT_DOCS_STORAGE_KEY, JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
  }, []);

  const handleClearRecentDocs = useCallback(() => {
    setRecentDocs([]);
    try {
      localStorage.removeItem(RECENT_DOCS_STORAGE_KEY);
    } catch {
      // ignore
    }
  }, []);

  const handleLoadSampleContract = useCallback(async () => {
    clearPdfjsCache();
    const sampleBytes = await generateSampleContractPdf();
    const { sourceDoc, pages: loadedPages, metadata: loadedMeta } = await inspectPdfBytes(
      sampleBytes,
      'Contrat-Cadre-Kaona.pdf'
    );
    const demoTabId = `tab_demo_${Date.now()}`;
    const newTab: WorkspaceTabItem = {
      id: demoTabId,
      title: loadedMeta.title || 'Contrat-Cadre-Kaona.pdf',
      sourceDocs: [sourceDoc],
      pages: loadedPages,
      annotations: [],
      activePageIndex: 0,
      metadata: loadedMeta,
      watermark: {
        enabled: false,
        text: 'CONFIDENTIEL — KAONA FILES',
        opacity: 0.18,
        fontSize: 48,
        color: '#64748b',
        angle: 38,
        position: 'diagonal',
      },
      undoStack: [],
      redoStack: [],
      markdownSource: null,
      presentationDeck: null,
      customBookmarks: [],
      originFilePath: undefined,
      isDirty: false,
    };
    setSourceDocs([sourceDoc]);
    setPages(loadedPages);
    setAnnotations([]);
    setActivePageIndex(0);
    setSelectedAnnotationId(null);
    setMetadata(loadedMeta);
    setMarkdownSource(null);
    setPresentationDeck(null);
    setCustomBookmarks([]);
    setUndoStack([]);
    setRedoStack([]);
    setActiveOriginFilePath(undefined);
    setActiveTabIsDirty(false);
    setActiveTabId(demoTabId);
    setTabs((prev) => [...prev, newTab]);
  }, []);

  // Keep active tab synced in `tabs` array whenever workspace state changes
  useEffect(() => {
    if (!activeTabId) return;
    setTabs((prev) =>
      prev.map((tabItem) =>
        tabItem.id === activeTabId
          ? {
              ...tabItem,
              title: metadata.title || tabItem.title || 'Document',
              sourceDocs,
              pages,
              annotations,
              activePageIndex,
              metadata,
              watermark,
              undoStack,
              redoStack,
              markdownSource,
              presentationDeck,
              customBookmarks,
              originFilePath: activeOriginFilePath,
              isDirty: activeTabIsDirty,
            }
          : tabItem
      )
    );
  }, [
    activeTabId,
    sourceDocs,
    pages,
    annotations,
    activePageIndex,
    metadata,
    watermark,
    undoStack,
    redoStack,
    markdownSource,
    presentationDeck,
    customBookmarks,
    activeOriginFilePath,
    activeTabIsDirty,
  ]);

  // Load persisted IndexedDB workspace session on startup (1-click crash/session recovery on WelcomeHub)
  useEffect(() => {
    let mounted = true;
    loadWorkspaceSessionFromIndexedDb()
      .then((sess) => {
        if (mounted && sess && Array.isArray(sess.tabs) && sess.tabs.length > 0) {
          setSavedSessionPayload(sess);
        }
      })
      .catch(() => {});
    loadAllVisualLibraryEntries()
      .then((entries) => {
        if (mounted) setLibraryEntries(entries);
      })
      .catch(() => {});
    return () => {
      mounted = false;
    };
  }, []);

  // Track responsive mobile viewport (< 768px) for iPhone / Android Touch Reader Mode
  useEffect(() => {
    const onResize = () => {
      const mobile = window.innerWidth < 768;
      setIsMobileViewport(mobile);
      if (mobile) {
        setLeftSidebarCollapsed(true);
        setRightSidebarCollapsed(true);
      }
    };
    window.addEventListener('resize', onResize);
    return () => window.removeEventListener('resize', onResize);
  }, []);

  // Debounced Exact Reading Progress Persistence (EPUB / PDF / CBZ / FB2)
  useEffect(() => {
    if (!activeLibraryEntryId || pages.length === 0) return;
    const timer = window.setTimeout(() => {
      updateLibraryReadingProgress(
        activeLibraryEntryId,
        activePageIndex,
        pages.length,
        readingComfortMode
      )
        .then(() => {
          setLibraryEntries((prev) =>
            prev.map((e) =>
              e.id === activeLibraryEntryId
                ? {
                    ...e,
                    lastPageIndex: activePageIndex,
                    pageCount: pages.length,
                    readingTheme: readingComfortMode,
                    lastOpenedAt: Date.now(),
                  }
                : e
            )
          );
        })
        .catch(() => {});
    }, 550);
    return () => window.clearTimeout(timer);
  }, [activeLibraryEntryId, activePageIndex, pages.length, readingComfortMode]);

  // Debounced background session auto-save in IndexedDB whenever open tabs change
  useEffect(() => {
    if (tabs.length === 0) return;
    const timer = window.setTimeout(() => {
      saveWorkspaceSessionToIndexedDb({
        activeTabId,
        savedAt: Date.now(),
        tabs: tabs.map((tb) => ({
          id: tb.id,
          title: tb.title,
          sourceDocs: tb.sourceDocs,
          pages: tb.pages,
          annotations: tb.annotations,
          activePageIndex: tb.activePageIndex,
          metadata: tb.metadata,
          watermark: tb.watermark,
          markdownSource: tb.markdownSource || null,
          presentationDeck: tb.presentationDeck || null,
          customBookmarks: tb.customBookmarks || [],
          originFilePath: tb.originFilePath,
          isDirty: tb.isDirty,
        })),
      }).catch(() => {});
    }, 1800);
    return () => window.clearTimeout(timer);
  }, [tabs, activeTabId]);

  const resumableSessionInfo = useMemo(() => {
    if (!savedSessionPayload || savedSessionPayload.tabs.length === 0 || tabs.length > 0) {
      return null;
    }
    return {
      tabCount: savedSessionPayload.tabs.length,
      savedAt: savedSessionPayload.savedAt,
      hasUnsaved: savedSessionPayload.tabs.some((tb) => Boolean(tb.isDirty)),
      tabTitles: savedSessionPayload.tabs.map((tb) => tb.title || 'Document'),
    };
  }, [savedSessionPayload, tabs.length]);

  const handleResumeSavedSession = useCallback(() => {
    if (!savedSessionPayload || savedSessionPayload.tabs.length === 0) return;
    clearPdfjsCache();
    const restoredTabs: WorkspaceTabItem[] = savedSessionPayload.tabs.map((tb) => ({
      ...tb,
      undoStack: [],
      redoStack: [],
    }));
    const activeTarget =
      restoredTabs.find((tb) => tb.id === savedSessionPayload.activeTabId) || restoredTabs[0];
    setTabs(restoredTabs);
    if (activeTarget) {
      setActiveTabId(activeTarget.id);
      setSourceDocs(activeTarget.sourceDocs);
      setPages(activeTarget.pages);
      setAnnotations(activeTarget.annotations);
      setActivePageIndex(activeTarget.activePageIndex);
      setMetadata(activeTarget.metadata);
      setWatermark(activeTarget.watermark);
      setMarkdownSource(activeTarget.markdownSource || null);
      setPresentationDeck(activeTarget.presentationDeck || null);
      setCustomBookmarks(activeTarget.customBookmarks || []);
      setActiveOriginFilePath(activeTarget.originFilePath);
      setActiveTabIsDirty(Boolean(activeTarget.isDirty));
      setUndoStack([]);
      setRedoStack([]);
      setSelectedAnnotationId(null);
    }
    setSavedSessionPayload(null);
    showToast(
      language === 'fr'
        ? `Session restaurée (${restoredTabs.length} onglet${restoredTabs.length > 1 ? 's' : ''})`
        : `Session restored (${restoredTabs.length} tab${restoredTabs.length > 1 ? 's' : ''})`
    );
  }, [savedSessionPayload, language, showToast]);

  const handleDismissSavedSession = useCallback(() => {
    setSavedSessionPayload(null);
    clearWorkspaceSessionInIndexedDb().catch(() => {});
  }, []);

  // Auto-sync thematic Studio Toolbar mode when activeTool changes (e.g. via keyboard shortcut or modal)
  useEffect(() => {
    if (
      activeTool === 'highlight' ||
      activeTool === 'underline' ||
      activeTool === 'strikethrough' ||
      activeTool === 'sticky-note' ||
      activeTool === 'freehand' ||
      activeTool === 'arrow' ||
      activeTool === 'callout' ||
      activeTool === 'rectangle' ||
      activeTool === 'ellipse' ||
      activeTool === 'translate'
    ) {
      setToolbarCategory('annotate');
    } else if (
      activeTool === 'signature' ||
      activeTool === 'initials' ||
      activeTool === 'date' ||
      activeTool === 'checkmark' ||
      activeTool === 'cross' ||
      activeTool === 'form-field' ||
      activeTool === 'stamp'
    ) {
      setToolbarCategory('sign');
    } else if (
      activeTool === 'edit-pdf-text' ||
      activeTool === 'text' ||
      activeTool === 'whiteout' ||
      activeTool === 'magic-eraser' ||
      activeTool === 'redact' ||
      activeTool === 'blur-card' ||
      activeTool === 'crop' ||
      activeTool === 'measure' ||
      activeTool === 'eyedropper'
    ) {
      setToolbarCategory('edit');
    }
  }, [activeTool]);

  // Close floating Pro Studios popover or Context Menu on window click
  useEffect(() => {
    if (!proStudiosMenuOpen && !contextMenu) return;
    const onGlobalClick = () => {
      setProStudiosMenuOpen(false);
      setContextMenu(null);
    };
    window.addEventListener('click', onGlobalClick);
    return () => window.removeEventListener('click', onGlobalClick);
  }, [proStudiosMenuOpen, contextMenu]);

  // Automatically detect scanned / image-only PDF pages (suggesting 1-click Searchable OCR)
  useEffect(() => {
    let mounted = true;
    if (sourceDocs.length === 0 || pages.length === 0 || markdownSource || presentationDeck) {
      setScannedPageIndices([]);
      return;
    }
    const timer = window.setTimeout(() => {
      detectWorkspaceScannedStatus(sourceDocs, pages)
        .then((res) => {
          if (mounted) {
            setScannedPageIndices(res.isMostlyScanned ? res.scannedPageIndices : []);
          }
        })
        .catch(() => {
          if (mounted) setScannedPageIndices([]);
        });
    }, 320);
    return () => {
      mounted = false;
      window.clearTimeout(timer);
    };
  }, [sourceDocs, pages, markdownSource, presentationDeck]);

  const handleApplySearchableDocs = useCallback(
    (updatedDocs: LoadedSourceDoc[], wordsCount: number, pagesCount: number) => {
      pushUndo();
      clearPdfjsCache();
      setSourceDocs(updatedDocs);
      setScannedPageIndices([]);
      showToast(
        language === 'fr'
          ? `OCR terminé : ${wordsCount.toLocaleString()} mots vectoriels injectés sur ${pagesCount} page${pagesCount > 1 ? 's' : ''} (Ctrl+F actif)`
          : `OCR complete: ${wordsCount.toLocaleString()} searchable words injected across ${pagesCount} page${pagesCount > 1 ? 's' : ''}`
      );
    },
    [pushUndo, showToast, language]
  );

  // Automatically verify official digital signatures (PAdES / eIDAS / SHA-256), detect AcroForm fields & extract Table of Contents
  useEffect(() => {
    let mounted = true;
    async function inspectEnterpriseFeatures() {
      if (sourceDocs.length === 0 || pages.length === 0) {
        if (mounted) {
          setSignatureVerification(null);
          setFormFields([]);
          setBookmarks([]);
        }
        return;
      }
      try {
        const primaryDoc = sourceDocs[0];
        const { verification, formFields: detectedFields } =
          await verifyPdfDigitalSignaturesAndForms(primaryDoc.bytes, primaryDoc.id);
        const toc = await extractBookmarksAndTocFromWorkspace(sourceDocs, pages);
        if (mounted) {
          setSignatureVerification(verification);
          setFormFields(detectedFields);
          setBookmarks([...toc, ...customBookmarks]);
        }
      } catch {
        // ignore
      }
    }
    inspectEnterpriseFeatures();
    return () => {
      mounted = false;
    };
  }, [sourceDocs, pages.length, customBookmarks]);

  const handleSwitchTab = useCallback(
    (targetTabId: string) => {
      setActiveStudioModule('develop');
      if (targetTabId === activeTabId) return;
      const target = tabs.find((tabItem) => tabItem.id === targetTabId);
      if (!target) return;
      setActiveTabId(target.id);
      setSourceDocs(target.sourceDocs);
      setPages(target.pages);
      setAnnotations(target.annotations);
      setActivePageIndex(target.activePageIndex);
      setMetadata(target.metadata);
      setWatermark(target.watermark);
      setUndoStack(target.undoStack);
      setRedoStack(target.redoStack);
      setMarkdownSource(target.markdownSource || null);
      setPresentationDeck(target.presentationDeck || null);
      setCustomBookmarks(target.customBookmarks || []);
      setActiveOriginFilePath(target.originFilePath);
      setActiveTabIsDirty(Boolean(target.isDirty));
      if (target.sourceDocs[0]?.markdownTheme) {
        setReadingComfortMode(target.sourceDocs[0].markdownTheme);
      }
      setSelectedAnnotationId(null);
      setSearchMatches([]);
    },
    [activeTabId, tabs]
  );

  const forceCloseTab = useCallback(
    (tabId: string) => {
      if (tabs.length <= 1) {
        clearPdfjsCache();
        clearWorkspaceSessionInIndexedDb().catch(() => {});
        setSavedSessionPayload(null);
        setTabs([]);
        setActiveTabId('');
        setSourceDocs([]);
        setPages([]);
        setAnnotations([]);
        setActivePageIndex(0);
        setMarkdownSource(null);
        setPresentationDeck(null);
        setCustomBookmarks([]);
        setBookmarks([]);
        setUndoStack([]);
        setRedoStack([]);
        setActiveOriginFilePath(undefined);
        setActiveTabIsDirty(false);
        setSelectedAnnotationId(null);
        setSearchMatches([]);
        return;
      }
      const idx = tabs.findIndex((tabItem) => tabItem.id === tabId);
      const nextTabs = tabs.filter((tabItem) => tabItem.id !== tabId);
      setTabs(nextTabs);
      if (tabId === activeTabId) {
        const fallback = nextTabs[Math.max(0, idx - 1)] || nextTabs[0];
        if (fallback) {
          setActiveTabId(fallback.id);
          setSourceDocs(fallback.sourceDocs);
          setPages(fallback.pages);
          setAnnotations(fallback.annotations);
          setActivePageIndex(fallback.activePageIndex);
          setMetadata(fallback.metadata);
          setWatermark(fallback.watermark);
          setUndoStack(fallback.undoStack);
          setRedoStack(fallback.redoStack);
          setMarkdownSource(fallback.markdownSource || null);
          setPresentationDeck(fallback.presentationDeck || null);
          setCustomBookmarks(fallback.customBookmarks || []);
          setActiveOriginFilePath(fallback.originFilePath);
          setActiveTabIsDirty(Boolean(fallback.isDirty));
          setSelectedAnnotationId(null);
        }
      }
    },
    [tabs, activeTabId]
  );

  const handleCloseTab = useCallback(
    (tabId: string, e?: React.MouseEvent) => {
      if (e) e.stopPropagation();
      const targetTab = tabs.find((tb) => tb.id === tabId);
      const isTargetDirty =
        tabId === activeTabId ? activeTabIsDirty : Boolean(targetTab?.isDirty);
      if (isTargetDirty && targetTab) {
        if (tabId !== activeTabId) {
          handleSwitchTab(tabId);
        }
        setUnsavedPrompt({
          kind: 'close-tab',
          tabId,
          title: targetTab.title || 'Document',
        });
        return;
      }
      forceCloseTab(tabId);
      playKaonaSound('close');
    },
    [tabs, activeTabId, activeTabIsDirty, handleSwitchTab, forceCloseTab]
  );

  const handleRequestWindowClose = useCallback(() => {
    const dirtyTabs = tabs.filter((tb) =>
      tb.id === activeTabId ? activeTabIsDirty : Boolean(tb.isDirty)
    );
    if (dirtyTabs.length > 0) {
      setUnsavedPrompt({
        kind: 'close-window',
        dirtyCount: dirtyTabs.length,
      });
      return;
    }
    window.kaonaDesktop?.closeWindow();
  }, [tabs, activeTabId, activeTabIsDirty]);

  // Tray / menu bar "Quit": the same unsaved-documents check as closing the window, then quit
  // (closing may only hide the window when "Closing keeps it in the background" is on).
  const handleTrayQuitRequest = useCallback(() => {
    const dirtyTabs = tabs.filter((tb) =>
      tb.id === activeTabId ? activeTabIsDirty : Boolean(tb.isDirty)
    );
    if (dirtyTabs.length > 0) {
      void window.kaonaDesktop?.showWindow?.();
      setUnsavedPrompt({ kind: 'close-window', dirtyCount: dirtyTabs.length, quit: true });
      return;
    }
    void window.kaonaDesktop?.quitApp?.();
  }, [tabs, activeTabId, activeTabIsDirty]);

  useEffect(() => {
    const off = window.kaonaDesktop?.onRequestQuit?.(handleTrayQuitRequest);
    return () => off?.();
  }, [handleTrayQuitRequest]);

  // Browser / OS close guard when unsaved changes exist (IndexedDB auto-recovery also backs up the tabs)
  useEffect(() => {
    const hasAnyDirty = tabs.some((tb) =>
      tb.id === activeTabId ? activeTabIsDirty : Boolean(tb.isDirty)
    );
    if (!hasAnyDirty || window.kaonaDesktop) return;
    const onBeforeUnload = (ev: BeforeUnloadEvent) => {
      ev.preventDefault();
      ev.returnValue = '';
    };
    window.addEventListener('beforeunload', onBeforeUnload);
    return () => window.removeEventListener('beforeunload', onBeforeUnload);
  }, [tabs, activeTabId, activeTabIsDirty]);

  const handleCreateBlankTab = useCallback(async () => {
    const blankBytes = await createBlankPagePdfBytes('portrait');
    const title = `Document Vierge ${tabs.length + 1}`;
    const { sourceDoc, pages: blankPages, metadata: blankMeta } = await inspectPdfBytes(
      blankBytes,
      `${title}.pdf`
    );
    const newId = `tab_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
    const newTab: WorkspaceTabItem = {
      id: newId,
      title,
      sourceDocs: [sourceDoc],
      pages: blankPages,
      annotations: [],
      activePageIndex: 0,
      metadata: { ...blankMeta, title },
      watermark,
      undoStack: [],
      redoStack: [],
      markdownSource: null,
      presentationDeck: null,
      originFilePath: undefined,
      isDirty: false,
    };
    setTabs((prev) => [...prev, newTab]);
    setActiveTabId(newId);
    setSourceDocs([sourceDoc]);
    setPages(blankPages);
    setAnnotations([]);
    setActivePageIndex(0);
    setMetadata({ ...blankMeta, title });
    setMarkdownSource(null);
    setPresentationDeck(null);
    setUndoStack([]);
    setRedoStack([]);
    setActiveOriginFilePath(undefined);
    setActiveTabIsDirty(false);
    setSelectedAnnotationId(null);
    showToast(`Nouvel onglet « ${title} » créé`);
  }, [tabs.length, watermark, showToast]);

  const handleOpenGeneratedPdfInNewTab = useCallback(
    async (pdfBytes: Uint8Array, tabTitle: string) => {
      const cleanTitle = tabTitle.replace(/\.pdf$/i, '');
      const { sourceDoc, pages: genPages, metadata: genMeta } = await inspectPdfBytes(
        pdfBytes,
        `${cleanTitle}.pdf`
      );
      const newId = `tab_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      const newTab: WorkspaceTabItem = {
        id: newId,
        title: cleanTitle,
        sourceDocs: [sourceDoc],
        pages: genPages,
        annotations: [],
        activePageIndex: 0,
        metadata: { ...genMeta, title: cleanTitle },
        watermark,
        undoStack: [],
        redoStack: [],
        markdownSource: null,
        presentationDeck: null,
        originFilePath: undefined,
        isDirty: true,
      };
      setTabs((prev) => [...prev, newTab]);
      setActiveTabId(newId);
      setSourceDocs([sourceDoc]);
      setPages(genPages);
      setAnnotations([]);
      setActivePageIndex(0);
      setMetadata({ ...genMeta, title: cleanTitle });
      setMarkdownSource(null);
      setPresentationDeck(null);
      setUndoStack([]);
      setRedoStack([]);
      setActiveOriginFilePath(undefined);
      setActiveTabIsDirty(true);
      setSelectedAnnotationId(null);
      showToast(`« ${cleanTitle} » ouvert dans un nouvel onglet`);
    },
    [watermark, showToast]
  );

  const handleOpenGeneratedTemplate = useCallback(
    (result: GeneratedTemplateResult, mode: 'new-tab' | 'append') => {
      if (mode === 'append' && pages.length > 0) {
        const startIdx = pages.length;
        pushUndo();
        setSourceDocs((prev) => [...prev, result.sourceDoc]);
        setPages((prev) => [...prev, ...result.pages]);
        if (result.annotations.length > 0) {
          setAnnotations((prev) => [...prev, ...result.annotations]);
        }
        setActivePageIndex(startIdx);
        setSelectedAnnotationId(null);
        return;
      }

      const cleanTitle =
        result.metadata.title || result.sourceDoc.name.replace(/\.pdf$/i, '');
      const newId = `tab_tpl_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
      const newTab: WorkspaceTabItem = {
        id: newId,
        title: cleanTitle,
        sourceDocs: [result.sourceDoc],
        pages: result.pages,
        annotations: result.annotations,
        activePageIndex: 0,
        metadata: result.metadata,
        watermark,
        undoStack: [],
        redoStack: [],
        markdownSource: null,
        presentationDeck: result.deckState || null,
        customBookmarks: [],
        originFilePath: undefined,
        isDirty: true,
      };
      setTabs((prev) => [...prev, newTab]);
      setActiveTabId(newId);
      setSourceDocs([result.sourceDoc]);
      setPages(result.pages);
      setAnnotations(result.annotations);
      setActivePageIndex(0);
      setMetadata(result.metadata);
      setMarkdownSource(null);
      setPresentationDeck(result.deckState || null);
      setCustomBookmarks([]);
      setUndoStack([]);
      setRedoStack([]);
      setActiveOriginFilePath(undefined);
      setActiveTabIsDirty(true);
      setSelectedAnnotationId(null);
    },
    [pages.length, pushUndo, watermark]
  );

  // Live re-render of Markdown (.md) document when switching visual theme, font scale, orientation, or raw text
  const handleUpdateMarkdownPresentation = useCallback(
    async (
      nextTheme: ReadingComfortMode,
      nextFontScale?: MarkdownFontScale,
      nextOrientation?: MarkdownPageOrientation,
      overrideRawText?: string,
      overrideTitle?: string
    ) => {
      const currentMd = markdownSource;
      if (!currentMd && !overrideRawText) return;

      const rawText = overrideRawText ?? currentMd?.rawText ?? '';
      const title = overrideTitle ?? currentMd?.title ?? metadata.title ?? 'Document Markdown';
      const fontScale = nextFontScale ?? currentMd?.fontScale ?? 'normal';
      const orientation = nextOrientation ?? currentMd?.orientation ?? 'portrait';

      try {
        const pdfBytes = await convertMarkdownOrTextToPdfBytes(rawText, title, {
          theme: nextTheme,
          fontScale,
          orientation,
        });
        const fileName = `${title.replace(/[^a-zA-Z0-9_-]+/g, '-')}.pdf`;
        const { sourceDoc, pages: newPages, metadata: fileMeta } = await inspectPdfBytes(
          pdfBytes,
          fileName
        );
        sourceDoc.isNativeThemedMarkdown = true;
        sourceDoc.markdownTheme = nextTheme;

        clearPdfjsCache();
        setSourceDocs([sourceDoc]);
        setPages(newPages);
        setActivePageIndex((prevIdx) => Math.min(prevIdx, Math.max(0, newPages.length - 1)));
        setMetadata(fileMeta);
        setMarkdownSource({
          rawText,
          title,
          fontScale,
          orientation,
        });
      } catch (err) {
        console.error('Failed to re-render Markdown theme:', err);
      }
    },
    [markdownSource, metadata.title]
  );

  const handleSelectVisualTheme = useCallback(
    async (nextTheme: ReadingComfortMode) => {
      setReadingComfortMode(nextTheme);
      const themeInfo = PAGE_VISUAL_THEMES.find((t) => t.id === nextTheme);
      if (markdownSource) {
        await handleUpdateMarkdownPresentation(nextTheme);
        showToast(
          `Thème Markdown « ${themeInfo?.label || nextTheme} » appliqué en vectoriel`
        );
      } else {
        showToast(`Thème d’affichage « ${themeInfo?.label || nextTheme} » activé`);
      }
    },
    [markdownSource, handleUpdateMarkdownPresentation, showToast]
  );

  const handleReplaceCurrentPageWithPdfBytes = useCallback(
    async (pdfBytes: Uint8Array) => {
      const currentPage = pages[activePageIndex];
      if (!currentPage) {
        await handleOpenGeneratedPdfInNewTab(pdfBytes, 'Scan-A4-Kaona.pdf');
        return;
      }
      pushUndo();
      const { sourceDoc, pages: scannedPages } = await inspectPdfBytes(
        pdfBytes,
        `Scan_A4_Page_${activePageIndex + 1}.pdf`
      );
      if (scannedPages.length === 0) return;
      const replacementPage: PageDescriptor = {
        ...scannedPages[0],
        id: currentPage.id, // keep annotations linked to this page
      };
      setSourceDocs((prev) => [...prev, sourceDoc]);
      setPages((prev) =>
        prev.map((p, idx) => (idx === activePageIndex ? replacementPage : p))
      );
      showToast(
        `Page ${activePageIndex + 1} remplacée par le Scan A4 redressé & nettoyé !`
      );
    },
    [pages, activePageIndex, pushUndo, showToast, handleOpenGeneratedPdfInNewTab]
  );

  const handleFilesSelected = useCallback(
    async (
      fileList: FileList,
      mode: 'replace' | 'merge' | 'new-tab',
      explicitPathByFilename?: Record<string, string>,
      targetResumePageIndex?: number
    ) => {
      setActiveStudioModule('develop');
      const files = Array.from(fileList);
      if (files.length === 0) return;

      try {
        const newSourceDocs: LoadedSourceDoc[] = [];
        const newPages: PageDescriptor[] = [];
        const importedAnnotations: PageAnnotation[] = [];
        const importedBookmarks: PdfBookmarkItem[] = [];
        let firstMeta: DocumentMetadata | null = null;
        let detectedMdSource: MarkdownSourceState | null = null;
        let detectedPresentationDeck: PresentationDeckState | null = null;
        let chosenMdTheme: ReadingComfortMode = readingComfortMode;
        let singlePdfOriginPath: string | undefined = undefined;
        let openedComicOrEbook = false;

        for (const file of files) {
          const isPresentationFile = /\.(key|pptx)$/i.test(file.name);
          if (isPresentationFile) {
            const imported = await importKeynoteOrPptxFile(file);
            newSourceDocs.push(imported.sourceDoc);
            newPages.push(...imported.pages);
            if (!firstMeta) firstMeta = imported.metadata;
            detectedPresentationDeck = imported.deckState;
            const flatAnns = Object.values(imported.initialAnnotationsByPage).flat();
            if (flatAnns.length > 0) {
              importedAnnotations.push(...flatAnns);
            }
            const nativeFilePath =
              explicitPathByFilename?.[file.name] ||
              (file as unknown as { path?: string }).path;
            const ext = (file.name.split('.').pop() || 'key').toLowerCase();
            recordRecentDoc({
              name: file.name,
              filePath: nativeFilePath,
              ext,
              pageCount: imported.pages.length,
              sizeBytes: file.size || imported.sourceDoc.bytes.byteLength,
            });
            continue;
          }

          if (isSupportedEbookOrComicFile(file.name)) {
            const ebookRes = await importEbookOrComicFile(file, chosenMdTheme);
            newSourceDocs.push(ebookRes.sourceDoc);
            newPages.push(...ebookRes.pages);
            if (!firstMeta) firstMeta = ebookRes.metadata;
            if (ebookRes.markdownSource) {
              detectedMdSource = ebookRes.markdownSource;
            }
            if (ebookRes.bookmarks.length > 0) {
              importedBookmarks.push(...ebookRes.bookmarks);
            }
            chosenMdTheme = ebookRes.chosenTheme;
            setReadingComfortMode(ebookRes.chosenTheme);
            openedComicOrEbook = true;

            const nativeFilePath =
              explicitPathByFilename?.[file.name] ||
              (file as unknown as { path?: string }).path;
            const ext = (file.name.split('.').pop() || 'epub').toLowerCase();
            recordRecentDoc({
              name: file.name,
              filePath: nativeFilePath,
              ext,
              pageCount: ebookRes.pages.length,
              sizeBytes: file.size || ebookRes.sourceDoc.bytes.byteLength,
            });
            continue;
          }

          let pdfBytes: Uint8Array;
          const isOfficeOrWebFile = isSupportedIncomingOfficeOrWebFile(file.name);
          const isMdFile = /\.(md|markdown|mdx|txt)$/i.test(file.name);
          if (isOfficeOrWebFile) {
            const conv = await convertIncomingOfficeOrWebFileToPdf(file, chosenMdTheme);
            pdfBytes = conv.pdfBytes;
            detectedMdSource = {
              rawText: conv.extractedMarkdown,
              title: conv.title,
              fontScale: 'normal',
              orientation: conv.orientation,
            };
          } else if (
            file.type.startsWith('image/') ||
            /\.(png|jpe?g|webp|bmp)$/i.test(file.name)
          ) {
            pdfBytes = await convertImageFileToPdfBytes(file);
          } else if (isMdFile) {
            const rawText = await file.text();
            const docTitle = file.name.replace(/\.[^.]+$/, '');
            if (chosenMdTheme === 'normal') {
              chosenMdTheme = 'dark-paper';
              setReadingComfortMode('dark-paper');
            }
            pdfBytes = await convertMarkdownOrTextToPdfBytes(rawText, docTitle, {
              theme: chosenMdTheme,
              fontScale: 'normal',
              orientation: 'portrait',
            });
            detectedMdSource = {
              rawText,
              title: docTitle,
              fontScale: 'normal',
              orientation: 'portrait',
            };
          } else {
            const buf = await file.arrayBuffer();
            pdfBytes = new Uint8Array(buf);
          }

          const nativeFilePath =
            explicitPathByFilename?.[file.name] ||
            (file as unknown as { path?: string }).path;

          let inspected: Awaited<ReturnType<typeof inspectPdfBytes>>;
          try {
            inspected = await inspectPdfBytes(pdfBytes, file.name);
          } catch (inspectErr) {
            if (/\.pdf$/i.test(file.name) || file.type === 'application/pdf') {
              const needsPwd = await checkIfPdfRequiresPassword(pdfBytes);
              if (needsPwd) {
                setPendingEncryptedPdf({
                  fileName: file.name,
                  pdfBytes,
                  mode,
                  originFilePath: nativeFilePath,
                });
                return;
              }
            }
            throw inspectErr;
          }

          const { sourceDoc, pages: filePages, metadata: fileMeta } = inspected;
          if (isMdFile || isOfficeOrWebFile) {
            sourceDoc.isNativeThemedMarkdown = true;
            sourceDoc.markdownTheme = chosenMdTheme;
          }
          newSourceDocs.push(sourceDoc);
          newPages.push(...filePages);
          if (!firstMeta) firstMeta = fileMeta;

          if (files.length === 1 && /\.pdf$/i.test(file.name) && nativeFilePath) {
            singlePdfOriginPath = nativeFilePath;
          }
          const ext = (file.name.split('.').pop() || 'pdf').toLowerCase();
          recordRecentDoc({
            name: file.name,
            filePath: nativeFilePath,
            ext,
            pageCount: filePages.length,
            sizeBytes: file.size || pdfBytes.byteLength,
          });
        }

        if (newPages.length === 0) return;

        const effectiveMode =
          mode === 'merge' && pages.length === 0
            ? 'new-tab'
            : mode === 'replace' && !activeTabId
            ? 'new-tab'
            : mode;

        if (openedComicOrEbook && newPages.length >= 2) {
          if (typeof window !== 'undefined' && window.innerWidth < 768) {
            setSpreadTwoPageMode(false);
            setContinuousScrollMode(false);
          } else {
            setSpreadTwoPageMode(true);
            setCoverPageSolo(true);
          }
          setToolbarCategory('read');
        }

        // Exact Reading Progress Lookup & Visual Cover Library Indexing (EPUB / PDF / CBZ / FB2)
        const primaryFile = files[0];
        const primaryExt = (primaryFile.name.split('.').pop() || 'pdf').toLowerCase();
        const primaryPath =
          explicitPathByFilename?.[primaryFile.name] || singlePdfOriginPath;
        const computedLibId =
          effectiveMode !== 'merge'
            ? computeLibraryEntryId(primaryFile.name, primaryPath)
            : '';

        let initialPageIdx = 0;
        let resumedFromLibrary = false;
        if (computedLibId) {
          const existingLib = await findVisualLibraryEntry(computedLibId);
          if (typeof targetResumePageIndex === 'number') {
            initialPageIdx = Math.max(
              0,
              Math.min(newPages.length - 1, targetResumePageIndex)
            );
            resumedFromLibrary = initialPageIdx > 0;
          } else if (
            existingLib &&
            existingLib.lastPageIndex > 0 &&
            existingLib.lastPageIndex < newPages.length
          ) {
            initialPageIdx = existingLib.lastPageIndex;
            resumedFromLibrary = true;
          }
          if (existingLib?.readingTheme && !detectedMdSource) {
            setReadingComfortMode(existingLib.readingTheme);
          }
          setActiveLibraryEntryId(computedLibId);

          // Background Cover + Full-Text Search Indexing + Offline Book Cache (<= 38 MB)
          const tabDisplayTitle =
            firstMeta?.title || primaryFile.name.replace(/\.[^.]+$/, '') || primaryFile.name;
          void (async () => {
            try {
              const rawBytes =
                primaryFile.size <= 38 * 1024 * 1024
                  ? new Uint8Array(await primaryFile.arrayBuffer())
                  : undefined;
              const [coverDataUrl, pageTexts] = await Promise.all([
                generateCoverThumbnailDataUrl(newSourceDocs[0], newPages[0]),
                extractDocumentSearchIndex(newSourceDocs, newPages),
              ]);
              await upsertVisualLibraryEntry({
                entry: {
                  id: computedLibId,
                  title: tabDisplayTitle,
                  name: primaryFile.name,
                  ext: primaryExt,
                  filePath: primaryPath,
                  pageCount: newPages.length,
                  lastPageIndex: initialPageIdx,
                  readingTheme: existingLib?.readingTheme || readingComfortMode,
                  sizeBytes: primaryFile.size,
                  coverDataUrl,
                  collection: inferDefaultCollection(primaryFile.name, primaryExt),
                  lastOpenedAt: Date.now(),
                },
                pageTexts,
                offlineBytes: rawBytes,
              });
              const updatedList = await loadAllVisualLibraryEntries();
              setLibraryEntries(updatedList);
            } catch {
              // ignore background indexing errors
            }
          })();
        }

        if (effectiveMode === 'new-tab') {
          const newId = `tab_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
          const tabTitle =
            firstMeta?.title || files[0].name.replace(/\.[^.]+$/, '') || 'Document';
          const newTab: WorkspaceTabItem = {
            id: newId,
            title: tabTitle,
            sourceDocs: newSourceDocs,
            pages: newPages,
            annotations: importedAnnotations,
            activePageIndex: initialPageIdx,
            metadata: firstMeta || metadata,
            watermark,
            undoStack: [],
            redoStack: [],
            markdownSource: detectedMdSource,
            presentationDeck: detectedPresentationDeck,
            customBookmarks: importedBookmarks,
            originFilePath: singlePdfOriginPath,
            isDirty: false,
          };
          setTabs((prev) => [...prev, newTab]);
          setActiveTabId(newId);
          setSourceDocs(newSourceDocs);
          setPages(newPages);
          setAnnotations(importedAnnotations);
          setActivePageIndex(initialPageIdx);
          setSelectedAnnotationId(null);
          if (firstMeta) setMetadata(firstMeta);
          setMarkdownSource(detectedMdSource);
          setPresentationDeck(detectedPresentationDeck);
          setCustomBookmarks(importedBookmarks);
          setUndoStack([]);
          setRedoStack([]);
          setActiveOriginFilePath(singlePdfOriginPath);
          setActiveTabIsDirty(false);
          if (initialPageIdx > 0) {
            window.setTimeout(() => navigateToPage(initialPageIdx, false), 120);
          }
          showToast(
            resumedFromLibrary
              ? `Reprise à la page ${initialPageIdx + 1} / ${newPages.length} — ${files[0].name}`
              : openedComicOrEbook
              ? `${files[0].name} ouvert en vue Livre (${newPages.length} p. • F11 pour Mode Zen)`
              : `${files[0].name} (${newPages.length} p.)`
          );
        } else if (effectiveMode === 'replace') {
          clearPdfjsCache();
          setSourceDocs(newSourceDocs);
          setPages(newPages);
          setAnnotations(importedAnnotations);
          setActivePageIndex(initialPageIdx);
          setSelectedAnnotationId(null);
          if (firstMeta) setMetadata(firstMeta);
          setMarkdownSource(detectedMdSource);
          setPresentationDeck(detectedPresentationDeck);
          setCustomBookmarks(importedBookmarks);
          setUndoStack([]);
          setRedoStack([]);
          setActiveOriginFilePath(singlePdfOriginPath);
          setActiveTabIsDirty(false);
          if (initialPageIdx > 0) {
            window.setTimeout(() => navigateToPage(initialPageIdx, false), 120);
          }
          showToast(
            resumedFromLibrary
              ? `Reprise à la page ${initialPageIdx + 1} / ${newPages.length} — ${files[0].name}`
              : openedComicOrEbook
              ? `${files[0].name} ouvert en vue Livre (${newPages.length} p. • F11 pour Mode Zen)`
              : `${files[0].name} (${newPages.length} p.)`
          );
        } else {
          pushUndo();
          setSourceDocs((prev) => [...prev, ...newSourceDocs]);
          setPages((prev) => [...prev, ...newPages]);
          if (importedAnnotations.length > 0) {
            setAnnotations((prev) => [...prev, ...importedAnnotations]);
          }
          if (importedBookmarks.length > 0) {
            setCustomBookmarks((prev) => [...prev, ...importedBookmarks]);
          }
          if (detectedPresentationDeck && !presentationDeck) {
            setPresentationDeck(detectedPresentationDeck);
          }
          showToast(`+${newPages.length} p.`);
        }
      } catch (err) {
        console.error('Failed to load PDF/Ebook/Image/MD/Office/Keynote:', err);
        // An archive refused by safeUnzip (zip bomb, too many entries) says why, in plain words.
        if (err instanceof Error && err.name === 'UnsafeArchiveError') {
          showToast(
            language === 'fr'
              ? err.message
              : 'File refused: once unpacked, this archive would be too large for Kaona Files.'
          );
          return;
        }
        showToast(
          language === 'fr'
            ? 'Impossible de lire ce fichier (format corrompu ou non supporté)'
            : 'Unable to read this file (corrupted or unsupported format)'
        );
      }
    },
    [
      pushUndo,
      showToast,
      metadata,
      watermark,
      readingComfortMode,
      recordRecentDoc,
      pages.length,
      activeTabId,
      language,
      presentationDeck,
      navigateToPage,
    ]
  );

  // Instant Password Unlock Handler when opening an encrypted PDF
  const handleUnlockPendingEncryptedPdf = useCallback(
    async (password: string): Promise<{ ok: boolean; error?: string }> => {
      if (!pendingEncryptedPdf) return { ok: false };
      try {
        const unlockedBytes = await unlockPasswordProtectedPdfBytes(
          pendingEncryptedPdf.pdfBytes,
          password
        );
        const { sourceDoc, pages: unlockedPages, metadata: unlockedMeta } =
          await inspectPdfBytes(unlockedBytes, pendingEncryptedPdf.fileName);

        recordRecentDoc({
          name: pendingEncryptedPdf.fileName,
          filePath: pendingEncryptedPdf.originFilePath,
          ext: 'pdf',
          pageCount: unlockedPages.length,
          sizeBytes: unlockedBytes.byteLength,
        });

        const reqMode = pendingEncryptedPdf.mode;
        const effectiveMode =
          reqMode === 'merge' && pages.length === 0
            ? 'new-tab'
            : reqMode === 'replace' && !activeTabId
            ? 'new-tab'
            : reqMode;

        if (effectiveMode === 'new-tab') {
          const newId = `tab_unlock_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
          const tabTitle =
            unlockedMeta?.title ||
            pendingEncryptedPdf.fileName.replace(/\.pdf$/i, '') ||
            'Document déverrouillé';
          const newTab: WorkspaceTabItem = {
            id: newId,
            title: tabTitle,
            sourceDocs: [sourceDoc],
            pages: unlockedPages,
            annotations: [],
            activePageIndex: 0,
            metadata: unlockedMeta || metadata,
            watermark,
            undoStack: [],
            redoStack: [],
            markdownSource: null,
            presentationDeck: null,
            customBookmarks: [],
            originFilePath: undefined, // do not overwrite encrypted original accidentally without explicit Save As
            isDirty: false,
          };
          setTabs((prev) => [...prev, newTab]);
          setActiveTabId(newId);
          setSourceDocs([sourceDoc]);
          setPages(unlockedPages);
          setAnnotations([]);
          setActivePageIndex(0);
          setSelectedAnnotationId(null);
          if (unlockedMeta) setMetadata(unlockedMeta);
          setMarkdownSource(null);
          setPresentationDeck(null);
          setCustomBookmarks([]);
          setUndoStack([]);
          setRedoStack([]);
          setActiveOriginFilePath(undefined);
          setActiveTabIsDirty(false);
        } else if (effectiveMode === 'replace') {
          clearPdfjsCache();
          setSourceDocs([sourceDoc]);
          setPages(unlockedPages);
          setAnnotations([]);
          setActivePageIndex(0);
          setSelectedAnnotationId(null);
          if (unlockedMeta) setMetadata(unlockedMeta);
          setMarkdownSource(null);
          setPresentationDeck(null);
          setCustomBookmarks([]);
          setUndoStack([]);
          setRedoStack([]);
          setActiveOriginFilePath(undefined);
          setActiveTabIsDirty(false);
        } else {
          pushUndo();
          setSourceDocs((prev) => [...prev, sourceDoc]);
          setPages((prev) => [...prev, ...unlockedPages]);
        }

        const fname = pendingEncryptedPdf.fileName;
        setPendingEncryptedPdf(null);
        showToast(`« ${fname} » déverrouillé (${unlockedPages.length} p.)`);
        return { ok: true };
      } catch (err) {
        console.warn('Password unlock attempt failed:', err);
        return {
          ok: false,
          error:
            language === 'fr'
              ? 'Mot de passe incorrect. Vérifiez la casse (majuscules/minuscules) et réessayez.'
              : 'Incorrect password. Please check capitalization and try again.',
        };
      }
    },
    [
      pendingEncryptedPdf,
      recordRecentDoc,
      pages.length,
      activeTabId,
      metadata,
      watermark,
      pushUndo,
      showToast,
      language,
    ]
  );

  // Handle files opened directly from Windows Explorer ("Open with Kaona Files" or double-clicking .pdf / .epub / .fb2 / .cbz / .md / .docx / .odt / .xlsx / .csv / .html / .key / .pptx)
  const handleOpenExternalPayloads = useCallback(
    async (payloads: ExternalOpenedFilePayload[], replaceCurrent = false) => {
      if (!payloads || payloads.length === 0) return;
      const dt = new DataTransfer();
      const pathMap: Record<string, string> = {};
      for (const item of payloads) {
        const mime =
          item.ext === 'pdf'
            ? 'application/pdf'
            : item.ext === 'epub'
            ? 'application/epub+zip'
            : /^(key|pptx|docx|odt|xlsx|cbz|fb2)$/i.test(item.ext)
            ? 'application/octet-stream'
            : /^(md|markdown|mdx)$/i.test(item.ext)
            ? 'text/markdown'
            : /^(html?)$/i.test(item.ext)
            ? 'text/html'
            : /^(csv|tsv|txt)$/i.test(item.ext)
            ? 'text/plain'
            : `image/${item.ext === 'jpg' ? 'jpeg' : item.ext}`;
        const copyBuf = new Uint8Array(item.bytes.length);
        copyBuf.set(item.bytes);
        const fileObj = new File([copyBuf], item.name, { type: mime });
        dt.items.add(fileObj);
        if (item.filePath) {
          pathMap[item.name] = item.filePath;
        }
      }
      if (dt.files.length > 0) {
        await handleFilesSelected(dt.files, replaceCurrent ? 'replace' : 'new-tab', pathMap);
      }
    },
    [handleFilesSelected]
  );

  const handleReopenRecentDoc = useCallback(
    async (entry: RecentDocumentEntry) => {
      if (entry.filePath && window.kaonaDesktop?.readFileFromPath) {
        const payload =
          (await window.kaonaDesktop.readFileFromPath(entry.filePath)) ||
          // A document opened from a network folder of the Library (network path).
          (await window.kaonaDesktop.library?.read(entry.filePath)) ||
          null;
        if (payload) {
          await handleOpenExternalPayloads([payload], false);
          return;
        }
        showToast(t('toast.fileReopenMissing'));
        return;
      }
      openNewTabInputRef.current?.click();
    },
    [handleOpenExternalPayloads, showToast, t]
  );

  // Details panel: the recent document picked in the list, else the most recent one
  const selectedRecent = useMemo(
    () => recentDocs.find((d) => d.id === selectedRecentId) ?? recentDocs[0] ?? null,
    [recentDocs, selectedRecentId]
  );
  const selectedRecentCover = useMemo(() => {
    if (!selectedRecent?.filePath) return undefined;
    return libraryEntries.find((e) => e.filePath === selectedRecent.filePath)?.coverDataUrl;
  }, [libraryEntries, selectedRecent]);

  const handleReopenLibraryEntry = useCallback(
    async (entry: VisualLibraryEntry, targetPageIndex?: number) => {
      setActiveStudioModule('develop');
      const jumpIdx =
        typeof targetPageIndex === 'number' ? targetPageIndex : entry.lastPageIndex;

      // 1. Try reading directly from disk on Desktop
      if (entry.filePath && window.kaonaDesktop?.readFileFromPath) {
        const payload = await window.kaonaDesktop.readFileFromPath(entry.filePath);
        if (payload) {
          const dt = new DataTransfer();
          const mime =
            entry.ext === 'pdf'
              ? 'application/pdf'
              : entry.ext === 'epub'
              ? 'application/epub+zip'
              : 'application/octet-stream';
          const copyBuf = new Uint8Array(payload.bytes.length);
          copyBuf.set(payload.bytes);
          dt.items.add(new File([copyBuf], payload.name, { type: mime }));
          await handleFilesSelected(
            dt.files,
            'new-tab',
            payload.filePath ? { [payload.name]: payload.filePath } : undefined,
            jumpIdx
          );
          return;
        }
      }

      // 2. Fallback: load cached offline bytes from IndexedDB (works on iPhone, Android & Web!)
      const cached = await loadOfflineBytesFromLibrary(entry.id);
      if (cached && cached.bytes && cached.bytes.byteLength > 0) {
        const dt = new DataTransfer();
        const mime =
          cached.ext === 'pdf'
            ? 'application/pdf'
            : cached.ext === 'epub'
            ? 'application/epub+zip'
            : 'application/octet-stream';
        const copyBuf = new Uint8Array(cached.bytes.byteLength);
        copyBuf.set(cached.bytes);
        dt.items.add(new File([copyBuf], cached.fileName, { type: mime }));
        await handleFilesSelected(dt.files, 'new-tab', undefined, jumpIdx);
        return;
      }

      showToast(t('toast.fileReopenMissing'));
      openNewTabInputRef.current?.click();
    },
    [handleFilesSelected, showToast, t]
  );

  // Desktop Library explorer: opens a file picked in the explorer like "Open with".
  const handleOpenLibraryPath = useCallback(
    async (filePath: string) => {
      const payload = await window.kaonaDesktop?.library?.read(filePath);
      if (!payload) return false;
      setActiveStudioModule('develop');
      await handleOpenExternalPayloads([payload], false);
      return true;
    },
    [handleOpenExternalPayloads]
  );

  /** A document opened from inside a ZIP (a private temp copy, read only). */
  const handleOpenLibraryPayload = useCallback(
    async (payload: unknown) => {
      if (!payload) return;
      setActiveStudioModule('develop');
      await handleOpenExternalPayloads([payload as Parameters<typeof handleOpenExternalPayloads>[0][number]], false);
    },
    [handleOpenExternalPayloads]
  );

  const handleToggleLibraryFavorite = useCallback(
    async (entryId: string, nextFav: boolean) => {
      const updated = await updateLibraryEntryMetadata(entryId, {
        isFavorite: nextFav,
      });
      setLibraryEntries(updated);
    },
    []
  );

  const handleRemoveLibraryEntry = useCallback(async (entryId: string) => {
    const updated = await removeVisualLibraryEntry(entryId);
    setLibraryEntries(updated);
  }, []);

  useEffect(() => {
    const desktop = window.kaonaDesktop;
    if (!desktop) return;

    desktop
      .consumeStartupFiles?.()
      .then((startupFiles) => {
        if (startupFiles && startupFiles.length > 0) {
          handleOpenExternalPayloads(startupFiles, true);
        }
      })
      .catch(() => {});

    const unsub = desktop.onOpenExternalFiles?.((extFiles) => {
      if (extFiles && extFiles.length > 0) {
        handleOpenExternalPayloads(extFiles, false);
      }
    });

    return () => {
      if (unsub) unsub();
    };
  }, [handleOpenExternalPayloads]);

  useEffect(() => {
    let cancelled = false;
    isDocumentScannerUsable().then((usable) => {
      if (!cancelled) setDocumentScannerUsable(usable);
    });
    return () => {
      cancelled = true;
    };
  }, []);

  const handleScanDocument = useCallback(async () => {
    try {
      const result = await scanDocumentPages();
      if (result.cancelled || result.pages.length === 0) return;
      setMobileSheet(null);
      setScanFx({ pages: result.pages, truncated: result.truncated });
    } catch (err) {
      const message = err instanceof Error ? err.message : String(err);
      showToast(t('scan.failed', { error: message }));
    }
  }, [showToast, t]);

  const folderSourcesAvailable = useMemo(() => hasFolderSources(), []);
  const handleOpenSourceFile = useCallback(
    async (bytes: Uint8Array, name: string, ext: string) => {
      await handleOpenExternalPayloads([{ name, filePath: '', ext, bytes }], false);
    },
    [handleOpenExternalPayloads]
  );

  const handleOpenScannedPdf = useCallback(
    (bytes: Uint8Array, fileName: string) => {
      handleOpenExternalPayloads([{ name: fileName, filePath: '', ext: 'pdf', bytes }], false);
    },
    [handleOpenExternalPayloads]
  );

  // Mobile Native (iOS SceneDelegate / Android MainActivity) "Open With / Share to Kaona Files" bridge (.epub, .pdf, .cbz, .fb2)
  useEffect(() => {
    type NativeIncomingFile = { name: string; base64: string };
    const win = window as unknown as {
      __kaonaPendingNativeFiles?: NativeIncomingFile[];
      __kaonaReceiveNativeFile?: (item: NativeIncomingFile) => void;
    };

    const ingestNativeItem = (item: NativeIncomingFile, replaceCurrent: boolean) => {
      if (!item || !item.base64) return;
      try {
        const bin = atob(item.base64);
        const bytes = new Uint8Array(bin.length);
        for (let i = 0; i < bin.length; i++) {
          bytes[i] = bin.charCodeAt(i) & 0xff;
        }
        const safeName = (item.name || 'Document.pdf').trim();
        const ext = (safeName.split('.').pop() || 'pdf').toLowerCase();
        handleOpenExternalPayloads(
          [
            {
              name: safeName,
              filePath: '',
              ext,
              bytes,
            },
          ],
          replaceCurrent
        );
      } catch (err) {
        console.error('Failed to decode native incoming mobile file:', err);
      }
    };

    win.__kaonaReceiveNativeFile = (item: NativeIncomingFile) => {
      ingestNativeItem(item, false);
    };

    if (Array.isArray(win.__kaonaPendingNativeFiles) && win.__kaonaPendingNativeFiles.length > 0) {
      const queued = [...win.__kaonaPendingNativeFiles];
      win.__kaonaPendingNativeFiles = [];
      queued.forEach((it, idx) => ingestNativeItem(it, idx === 0));
    }

    return () => {
      delete win.__kaonaReceiveNativeFile;
    };
  }, [handleOpenExternalPayloads]);

  // Browser Extension (Chrome / Brave / Edge Manifest V3) & Direct Web PDF URL Bridge
  useEffect(() => {
    try {
      const sp = new URLSearchParams(window.location.search);
      const modalParam = sp.get('kaona_modal');
      if (modalParam === 'bug') {
        setBugReportOpen(true);
      } else if (modalParam === 'settings') {
        setSettingsInitialSection('app');
        setSettingsModalOpen(true);
      }
    } catch {
      // Ignore
    }

    const loadFromBrowserUrl = async () => {
      const req = parseExtensionSourceRequest();
      if (!req || !req.sourceUrl) return;
      if (lastLoadedExtensionUrlRef.current === req.sourceUrl) return;
      lastLoadedExtensionUrlRef.current = req.sourceUrl;

      // A web page can craft the viewer URL; without the extension's own key, ask first
      if (!(await isTrustedExtensionNavigation(req))) {
        const label = formatCompactWebSourceLabel(req.sourceUrl);
        const where = label.isLocalFile ? `le fichier local « ${label.shortPath} »` : `« ${label.host} »`;
        const accepted = window.confirm(
          `Kaona Files — Ouvrir un document demandé par une page web ?

Source : ${where}
${req.sourceUrl.slice(0, 200)}

Cette demande ne vient pas de l’extension Kaona Files elle-même. Le document serait chargé avec votre session sur ce site. N’acceptez que si vous attendiez ce document.`
        );
        if (!accepted) return;
      }

      setExtensionLoadError(null);
      setExtensionLoadingUrl(req.sourceUrl);
      const res = await fetchExtensionSourceDocument(req);
      setExtensionLoadingUrl(null);

      if (!res.ok) {
        setExtensionLoadError(res);
        return;
      }

      setActiveBrowserSourceUrl(res.sourceUrl);
      await handleOpenExternalPayloads(
        [
          {
            name: res.fileName,
            filePath: '',
            ext: res.ext,
            bytes: res.bytes,
          },
        ],
        true
      );
    };

    void loadFromBrowserUrl();
    const onHashChange = () => {
      void loadFromBrowserUrl();
    };
    window.addEventListener('hashchange', onHashChange);
    return () => window.removeEventListener('hashchange', onHashChange);
  }, [handleOpenExternalPayloads]);

  // The window title is the app name alone
  useEffect(() => {
    document.title = 'Kaona Files';
  }, []);

  const handleHandoffCurrentDocToDesktop = useCallback(async () => {
    if (sourceDocs.length === 0 || isHandoffToDesktopBusy) return;
    setIsHandoffToDesktopBusy(true);
    try {
      const primary = sourceDocs[0];
      // No fallback to the original bytes: if compilation fails, they would leave without the
      // redactions and annotations while the toast says success. Nothing is sent.
      let compiledBytes: Uint8Array;
      try {
        compiledBytes =
          pages.length > 0 && (annotations.length > 0 || tabs.length > 0)
            ? await exportWorkspaceToPdfBytes({
                sourceDocs,
                pages,
                annotations,
                watermark,
                metadata,
                magic,
                exportSettings: {
                  format: 'pdf',
                  compressionPreset: 'lossless',
                  imageQuality: 0.94,
                  dpiScale: 2,
                  flattenSignatures: false,
                  pageNumbering: 'none',
                },
              })
            : primary.bytes;
      } catch {
        showToast('Envoi annulé : le document n’a pas pu être préparé avec vos modifications. Rien n’a été envoyé.');
        return;
      }

      const safeTitle = (metadata.title || primary.name || 'Document').replace(
        /\.pdf$/i,
        ''
      );
      const res = await handoffDocumentToDesktopApp({
        bytes: compiledBytes,
        fileName: `${safeTitle}.pdf`,
        ext: 'pdf',
      });
      if (res.ok) {
        showToast('Document ouvert dans Kaona Files Bureau !');
        setBrowserSourceMenuOpen(false);
      } else {
        showToast(res.error || 'Application Kaona Files Bureau non détectée.');
      }
    } finally {
      setIsHandoffToDesktopBusy(false);
    }
  }, [
    sourceDocs,
    pages,
    annotations,
    tabs.length,
    watermark,
    metadata,
    magic,
    activeBrowserSourceUrl,
    isHandoffToDesktopBusy,
    showToast,
  ]);

  // Place an annotation at (normX, normY) on the active page (or a specified page index)
  const placeAnnotationOnActivePage = useCallback(
    (
      type: PageAnnotation['type'],
      normX = 0.32,
      normY = 0.76,
      extra?: Partial<PageAnnotation>,
      targetPageIdx?: number
    ) => {
      const idx = typeof targetPageIdx === 'number' ? targetPageIdx : activePageIndex;
      const currentPage = pages[idx];
      if (!currentPage) return;

      if (idx !== activePageIndex) {
        setActivePageIndex(idx);
      }

      pushUndo();

      let width = 0.24;
      let height = 0.085;
      if (type === 'initials') {
        width = 0.13;
        height = 0.065;
      } else if (type === 'checkmark' || type === 'cross') {
        width = 0.042;
        height = 0.032;
      } else if (type === 'date') {
        width = 0.18;
        height = 0.04;
      } else if (type === 'text') {
        width = 0.28;
        height = 0.055;
      } else if (type === 'whiteout' || type === 'redact') {
        width = 0.26;
        height = 0.038;
      } else if (
        type === 'highlight' ||
        type === 'strikethrough' ||
        type === 'underline'
      ) {
        width = 0.32;
        height = 0.028;
      } else if (type === 'rectangle' || type === 'ellipse') {
        width = 0.25;
        height = 0.12;
      } else if (type === 'stamp') {
        width = 0.26;
        height = 0.095;
      } else if (type === 'blur-card') {
        width = 0.36;
        height = 0.16;
      } else if (type === 'form-field') {
        width = 0.28;
        height = 0.038;
      } else if (type === 'sticky-note') {
        width = 0.04;
        height = 0.04;
      } else if (type === 'callout') {
        width = 0.3;
        height = 0.1;
      } else if (type === 'arrow' || type === 'measure') {
        width = 0.22;
        height = 0.06;
      }

      const clampedX = Math.max(0.02, Math.min(1 - width - 0.02, normX - width / 2));
      const clampedY = Math.max(0.02, Math.min(1 - height - 0.02, normY - height / 2));

      const todayStr = new Date().toLocaleDateString(localeBcp47);

      const newAnn: PageAnnotation = {
        id: `ann_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        pageId: currentPage.id,
        type,
        x: clampedX,
        y: clampedY,
        width,
        height,
        color:
          type === 'highlight' || type === 'sticky-note'
            ? '#facc15'
            : type === 'strikethrough' || type === 'arrow'
            ? '#ef4444'
            : type === 'underline' ||
              type === 'rectangle' ||
              type === 'ellipse' ||
              type === 'callout'
            ? '#2563eb'
            : type === 'measure'
            ? '#0ea5e9'
            : type === 'checkmark'
            ? '#15803d'
            : type === 'cross'
            ? '#dc2626'
            : type === 'redact'
            ? '#f8fafc'
            : '#0f172a',
        backgroundColor:
          type === 'whiteout'
            ? '#ffffff'
            : type === 'redact'
            ? '#09090b'
            : type === 'callout'
            ? 'rgba(255, 255, 255, 0.96)'
            : type === 'blur-card'
            ? 'rgba(255, 255, 255, 0.36)'
            : 'transparent',
        fontSize: type === 'date' || type === 'callout' ? 12.5 : 15,
        text:
          type === 'date'
            ? `${t('toast.placedDatePrefix')}${todayStr}`
            : type === 'text'
            ? language === 'fr'
              ? 'Saisissez votre texte...'
              : 'Type your text...'
            : type === 'sticky-note'
            ? language === 'fr'
              ? 'Note de relecture…'
              : 'Review comment…'
            : type === 'callout'
            ? language === 'fr'
              ? 'Remarque ici…'
              : 'Callout note…'
            : '',
        ...(type === 'sticky-note'
          ? {
              noteAuthor: cryptoSeal.signerFullName || 'Relecteur',
              noteCreatedAt: Date.now(),
              noteResolved: false,
              noteReplies: [],
            }
          : {}),
        ...(type === 'arrow' || type === 'measure'
          ? {
              startPoint: { x: clampedX, y: clampedY + height * 0.5 },
              endPoint: { x: clampedX + width, y: clampedY + height * 0.5 },
              ...(type === 'measure'
                ? {
                    measureScaleRatio: 1,
                    measureUnit: 'mm' as const,
                  }
                : {}),
            }
          : {}),
        ...(type === 'callout'
          ? {
              endPoint: {
                x: Math.max(0.02, clampedX - 0.05),
                y: Math.min(0.98, clampedY + height + 0.04),
              },
            }
          : {}),
        ...(type === 'blur-card'
          ? {
              blurRadius: 14,
              borderRadius: 14,
              padding: 10,
              borderColor: 'rgba(255, 255, 255, 0.62)',
              shadowIntensity: 0.35,
            }
          : {}),
        ...(type === 'form-field'
          ? {
              formFieldType: 'text' as const,
              formFieldName: `champ_${annotations.filter((a) => a.type === 'form-field').length + 1}`,
              formFieldPlaceholder: language === 'fr' ? 'Saisir ici…' : 'Type here…',
              signerColor: '#2563eb',
            }
          : {}),
        ...extra,
      };

      setAnnotations((prev) => [...prev, newAnn]);
      setSelectedAnnotationId(newAnn.id);
      setActiveTool('select');
    },
    [
      pages,
      activePageIndex,
      pushUndo,
      localeBcp47,
      language,
      t,
      annotations,
      cryptoSeal.signerFullName,
    ]
  );

  // Drop a signature from the right-sidebar Vault directly at (normX, normY) on the PDF page
  const handleDropSignatureAt = useCallback(
    (signatureId: string, normX: number, normY: number, targetPageIdx?: number) => {
      const sig = vault.find((v) => v.id === signatureId) || vault[0];
      if (!sig) return;
      const idx = typeof targetPageIdx === 'number' ? targetPageIdx : activePageIndex;
      setPendingSignature(sig);
      placeAnnotationOnActivePage(
        sig.category,
        normX,
        normY,
        {
          imageDataUrl: sig.dataUrl,
          signatureId: sig.id,
        },
        idx
      );
      showToast(`Signature « ${sig.name} » déposée sur la Page ${idx + 1}`);
    },
    [vault, placeAnnotationOnActivePage, activePageIndex, showToast]
  );

  const handleCanvasClickPlace = useCallback(
    (normX: number, normY: number, targetPageIdx?: number) => {
      const idx = typeof targetPageIdx === 'number' ? targetPageIdx : activePageIndex;
      if (activeTool === 'signature' || activeTool === 'initials') {
        const sig =
          pendingSignature ||
          vault.find((v) => v.category === activeTool) ||
          vault[0];
        if (sig) {
          placeAnnotationOnActivePage(
            sig.category,
            normX,
            normY,
            {
              imageDataUrl: sig.dataUrl,
              signatureId: sig.id,
            },
            idx
          );
        } else {
          setSigModalCategory(activeTool);
          setSigModalOpen(true);
        }
      } else if (activeTool === 'stamp') {
        const stampUrl =
          pendingStampUrl ||
          renderStampBadge({
            label: 'APPROUVÉ',
            subtext: 'VÉRIFIÉ KAONA FILES',
            color: '#15803d',
            includeDate: true,
          });
        placeAnnotationOnActivePage(
          'stamp',
          normX,
          normY,
          {
            imageDataUrl: stampUrl,
          },
          idx
        );
      } else if (
        activeTool === 'text' ||
        activeTool === 'date' ||
        activeTool === 'checkmark' ||
        activeTool === 'cross' ||
        activeTool === 'whiteout' ||
        activeTool === 'redact' ||
        activeTool === 'highlight' ||
        activeTool === 'strikethrough' ||
        activeTool === 'underline' ||
        activeTool === 'rectangle' ||
        activeTool === 'ellipse' ||
        activeTool === 'sticky-note' ||
        activeTool === 'callout' ||
        activeTool === 'arrow' ||
        activeTool === 'measure' ||
        activeTool === 'blur-card' ||
        activeTool === 'form-field'
      ) {
        placeAnnotationOnActivePage(activeTool, normX, normY, undefined, idx);
      }
    },
    [activeTool, activePageIndex, pendingSignature, pendingStampUrl, vault, placeAnnotationOnActivePage]
  );

  // v1.9.0 Helpers: Page Decor, Batch Annotations (Auto-Parapheur / Presentation Whiteboard), Specific-Page Form Field & 16:9 Slide
  const handleApplyPageDecor = useCallback(
    (decor: PageDecorConfig | undefined, applyToAll: boolean) => {
      const currentPage = pages[activePageIndex];
      if (!currentPage && !applyToAll) return;
      pushUndo();
      setPages((prev) =>
        prev.map((p, idx) => {
          if (applyToAll || idx === activePageIndex) {
            return { ...p, pageDecor: decor };
          }
          return p;
        })
      );
    },
    [pages, activePageIndex, pushUndo]
  );

  const handleApplyBatchAnnotations = useCallback(
    (byPage: Record<string, PageAnnotation[]>) => {
      const incoming = Object.values(byPage).flat();
      if (incoming.length === 0) return;
      pushUndo();
      setAnnotations((prev) => [...prev, ...incoming]);
    },
    [pushUndo]
  );

  const handleAddAnnotationToSpecificPage = useCallback(
    (pageId: string, ann: Omit<PageAnnotation, 'id' | 'pageId'>) => {
      pushUndo();
      const created: PageAnnotation = {
        ...ann,
        id: `ann_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        pageId,
      };
      setAnnotations((prev) => [...prev, created]);
      setSelectedAnnotationId(created.id);
    },
    [pushUndo]
  );

  const handleAddBlankSlide16x9 = useCallback(async () => {
    pushUndo();
    const blankBytes = await createBlankPagePdfBytes('landscape');
    const { sourceDoc, pages: blankPages } = await inspectPdfBytes(
      blankBytes,
      'Slide 16:9 vierge'
    );
    const activeDecor = pages[activePageIndex]?.pageDecor;
    const decoratedSlides = blankPages.map((bp) => ({
      ...bp,
      width: 960,
      height: 540,
      pageDecor: activeDecor,
    }));
    setSourceDocs((prev) => [...prev, sourceDoc]);
    if (pages.length === 0) {
      setPages(decoratedSlides);
      setActivePageIndex(0);
    } else {
      const insertAt = activePageIndex + 1;
      setPages((prev) => {
        const next = [...prev];
        next.splice(insertAt, 0, ...decoratedSlides);
        return next;
      });
      setActivePageIndex(insertAt);
    }
    showToast('Nouvelle slide 16:9 ajoutée');
  }, [pages, activePageIndex, pushUndo, showToast]);

  const handleUpdateAnnotation = useCallback(
    (id: string, patch: Partial<PageAnnotation>) => {
      setAnnotations((prev) =>
        prev.map((a) => (a.id === id ? { ...a, ...patch } : a))
      );
    },
    []
  );

  const handleDeleteAnnotation = useCallback(
    (id: string) => {
      pushUndo();
      setAnnotations((prev) => prev.filter((a) => a.id !== id));
      if (selectedAnnotationId === id) setSelectedAnnotationId(null);
      showToast('Élément supprimé');
    },
    [pushUndo, selectedAnnotationId, showToast]
  );

  const handleDuplicateAnnotation = useCallback(
    (id: string) => {
      const target = annotations.find((a) => a.id === id);
      if (!target) return;
      pushUndo();
      const copy: PageAnnotation = {
        ...target,
        id: `ann_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        x: Math.min(1 - target.width, target.x + 0.03),
        y: Math.min(1 - target.height, target.y + 0.03),
      };
      setAnnotations((prev) => [...prev, copy]);
      setSelectedAnnotationId(copy.id);
      showToast('Élément dupliqué');
    },
    [annotations, pushUndo, showToast]
  );

  const handleApplyAnnotationToAllPages = useCallback(
    (id: string) => {
      const target = annotations.find((a) => a.id === id);
      if (!target) return;
      pushUndo();
      const copies: PageAnnotation[] = [];
      for (const p of pages) {
        if (p.id === target.pageId) continue;
        copies.push({
          ...target,
          id: `ann_${Date.now()}_${p.id}_${Math.random().toString(36).slice(2, 6)}`,
          pageId: p.id,
        });
      }
      setAnnotations((prev) => [...prev, ...copies]);
      showToast(`Copié au même endroit sur les ${pages.length} pages`);
    },
    [annotations, pages, pushUndo, showToast]
  );

  // Page Operations
  const handleClonePage = useCallback(
    (index: number) => {
      const targetPage = pages[index];
      if (!targetPage) return;
      pushUndo();

      const newPageId = `page_clone_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      const clonedPage: PageDescriptor = {
        ...targetPage,
        id: newPageId,
        isCloned: true,
      };

      const clonedAnns: PageAnnotation[] = annotations
        .filter((a) => a.pageId === targetPage.id)
        .map((a) => ({
          ...a,
          id: `ann_clone_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
          pageId: newPageId,
        }));

      setPages((prev) => {
        const next = [...prev];
        next.splice(index + 1, 0, clonedPage);
        return next;
      });
      if (clonedAnns.length > 0) {
        setAnnotations((prev) => [...prev, ...clonedAnns]);
      }
      setActivePageIndex(index + 1);
      showToast(`Page ${index + 1} clonée → Page ${index + 2}`);
    },
    [pages, annotations, pushUndo, showToast]
  );

  const handleCloneEntireDocument = useCallback(() => {
    if (pages.length === 0) return;
    pushUndo();

    const newPages: PageDescriptor[] = [];
    const newAnns: PageAnnotation[] = [];

    for (const p of pages) {
      const newPageId = `page_docclone_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;
      newPages.push({
        ...p,
        id: newPageId,
        isCloned: true,
      });
      const pageAnns = annotations.filter((a) => a.pageId === p.id);
      for (const a of pageAnns) {
        newAnns.push({
          ...a,
          id: `ann_docclone_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
          pageId: newPageId,
        });
      }
    }

    setPages((prev) => [...prev, ...newPages]);
    setAnnotations((prev) => [...prev, ...newAnns]);
    showToast(`Document entier cloné (+${newPages.length} pages)`);
  }, [pages, annotations, pushUndo, showToast]);

  const handleRotatePage = useCallback(
    (index: number) => {
      pushUndo();
      setPages((prev) =>
        prev.map((p, idx) =>
          idx === index ? { ...p, rotation: (p.rotation + 90) % 360 } : p
        )
      );
      showToast(`Page ${index + 1} pivotée de 90°`);
    },
    [pushUndo, showToast]
  );

  const handleDeletePage = useCallback(
    (index: number) => {
      if (pages.length <= 1) {
        showToast('Impossible de supprimer la seule page du document');
        return;
      }
      const target = pages[index];
      pushUndo();
      setPages((prev) => prev.filter((_, idx) => idx !== index));
      if (target) {
        setAnnotations((prev) => prev.filter((a) => a.pageId !== target.id));
      }
      setActivePageIndex((prev) => Math.max(0, Math.min(prev, pages.length - 2)));
      showToast(`Page ${index + 1} supprimée`);
    },
    [pages, pushUndo, showToast]
  );

  const handleMovePage = useCallback(
    (fromIndex: number, toIndex: number) => {
      if (toIndex < 0 || toIndex >= pages.length) return;
      pushUndo();
      setPages((prev) => {
        const copy = [...prev];
        const [moved] = copy.splice(fromIndex, 1);
        copy.splice(toIndex, 0, moved);
        return copy;
      });
      setActivePageIndex(toIndex);
    },
    [pages.length, pushUndo]
  );

  const handleReversePages = useCallback(() => {
    pushUndo();
    setPages((prev) => [...prev].reverse());
    showToast('Ordre des pages inversé');
  }, [pushUndo, showToast]);

  const handleInsertBlankPage = useCallback(
    async (afterIndex: number) => {
      pushUndo();
      const blankBytes = await createBlankPagePdfBytes('portrait');
      const { sourceDoc, pages: blankPages } = await inspectPdfBytes(
        blankBytes,
        'Page vierge'
      );
      setSourceDocs((prev) => [...prev, sourceDoc]);
      setPages((prev) => {
        const next = [...prev];
        next.splice(afterIndex + 1, 0, ...blankPages);
        return next;
      });
      setActivePageIndex(afterIndex + 1);
      showToast(`Page vierge insérée en P.${afterIndex + 2}`);
    },
    [pushUndo, showToast]
  );

  // Save helper supporting PDF, PNG, JPEG, WebP, ZIP, MD, TXT, JSON
  const saveBytesToDisk = useCallback(
    async (
      bytes: Uint8Array,
      suggestedName: string,
      mimeType: string,
      ext: string
    ): Promise<string | boolean> => {
      const sizeStr = formatBytes(bytes.byteLength);
      if (window.kaonaDesktop) {
        const filters =
          ext === 'pdf'
            ? [{ name: 'Document PDF', extensions: ['pdf'] }]
            : ext === 'pptx'
            ? [{ name: 'Présentation PowerPoint (.pptx)', extensions: ['pptx'] }]
            : ext === 'webm'
            ? [{ name: 'Capsule Vidéo Animée (.webm)', extensions: ['webm'] }]
            : ext === 'zip'
            ? [{ name: 'Archive ZIP', extensions: ['zip'] }]
            : ext === 'md'
            ? [{ name: 'Document Markdown', extensions: ['md'] }]
            : ext === 'txt'
            ? [{ name: 'Fichier Texte', extensions: ['txt'] }]
            : ext === 'json'
            ? [{ name: 'Fichier JSON', extensions: ['json'] }]
            : [{ name: `Image ${ext.toUpperCase()}`, extensions: [ext] }];
        const res = await window.kaonaDesktop.savePdf(bytes, suggestedName, filters);
        if (!res.canceled && res.filePath) {
          if (ext === 'pdf') {
            setActiveOriginFilePath(res.filePath);
            setActiveTabIsDirty(false);
            const savedBase = res.filePath.split(/[\\/]/).pop() || suggestedName;
            recordRecentDoc({
              name: savedBase,
              filePath: res.filePath,
              ext: 'pdf',
              pageCount: pages.length,
              sizeBytes: bytes.byteLength,
            });
          }
          showToast(`Enregistré (${sizeStr}) : ${res.filePath}`);
          return res.filePath;
        }
        return false;
      }

      const blob = new Blob([bytes as BlobPart], { type: mimeType });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = suggestedName;
      document.body.appendChild(a);
      a.click();
      document.body.removeChild(a);
      URL.revokeObjectURL(url);
      if (ext === 'pdf') {
        setActiveTabIsDirty(false);
      }
      showToast(`Exporté : ${suggestedName} (${sizeStr})`);
      return true;
    },
    [showToast, recordRecentDoc, pages.length]
  );

  // Live Inline AcroForm Values & Jump-to-Source-Page Handler (Pillar 1)
  const inlineFormValues = useMemo(() => {
    const map: Record<string, string | boolean> = {};
    for (const fld of formFields) {
      map[fld.name] = fld.value;
    }
    return map;
  }, [formFields]);

  const handleInlineFormWidgetChange = useCallback(
    (fieldName: string, value: string | boolean) => {
      inlineFormCommitTimerRef.current = Date.now();
      setActiveTabIsDirty(true);
      setFormFields((prev) =>
        prev.map((fld) => (fld.name === fieldName ? { ...fld, value } : fld))
      );
    },
    []
  );

  const commitInlineFormsToSourceDocs = useCallback(async (): Promise<
    LoadedSourceDoc[]
  > => {
    if (inlineFormCommitTimerRef.current === null || formFields.length === 0) {
      return sourceDocs;
    }
    inlineFormCommitTimerRef.current = null;
    try {
      clearPdfjsCache();
      const nextSourceDocs: LoadedSourceDoc[] = [];
      for (const src of sourceDocs) {
        const docFields = formFields.filter((f) => f.sourceDocId === src.id);
        if (docFields.length > 0) {
          const newBytes = await applyFilledFormFieldsToSourceDoc(
            src.bytes,
            docFields,
            false
          );
          nextSourceDocs.push({ ...src, bytes: newBytes });
        } else {
          nextSourceDocs.push(src);
        }
      }
      setSourceDocs(nextSourceDocs);
      return nextSourceDocs;
    } catch (err) {
      console.error('Commit inline AcroForm fields failed:', err);
      return sourceDocs;
    }
  }, [sourceDocs, formFields]);

  const handleJumpToSourcePage = useCallback(
    (sourceDocId: string, sourcePageIndex: number) => {
      const targetIdx = pages.findIndex(
        (p) =>
          p.sourceDocId === sourceDocId && p.sourcePageIndex === sourcePageIndex
      );
      if (targetIdx >= 0) {
        navigateToPage(targetIdx);
        showToast(`Renvoi vers la Page ${targetIdx + 1}`);
      }
    },
    [pages, navigateToPage, showToast]
  );

  const handleOpenPrintPreview = useCallback(async () => {
    if (pages.length === 0) return;
    await commitInlineFormsToSourceDocs();
    setPrintModalOpen(true);
  }, [pages.length, commitInlineFormsToSourceDocs]);

  const compileCurrentPdfBytesForSave = useCallback(async (): Promise<Uint8Array> => {
    const latestSourceDocs = await commitInlineFormsToSourceDocs();
    let pdfBytes = await exportWorkspaceToPdfBytes({
      sourceDocs: latestSourceDocs,
      pages,
      annotations,
      watermark,
      metadata,
      exportSettings: { ...exportSettings, format: 'pdf' },
      magic,
    });
    if (legalBates.enabled || legalBates.batesEnabled) {
      pdfBytes = await applyLegalHeaderFooterAndBatesToPdfBytes(
        pdfBytes,
        legalBates,
        metadata.title || 'Document'
      );
    }
    if (cryptoSeal.enabled) {
      const sealed = await sealPdfWithCryptographicProof(
        pdfBytes,
        cryptoSeal,
        metadata.title || 'Document',
        annotations.length
      );
      pdfBytes = sealed.sealedBytes;
    }
    return pdfBytes;
  }, [
    commitInlineFormsToSourceDocs,
    pages,
    annotations,
    watermark,
    metadata,
    exportSettings,
    magic,
    legalBates,
    cryptoSeal,
  ]);

  // Save As (Ctrl+Shift+S): always opens save dialog and updates originFilePath
  const handleSaveAsPdf = useCallback(async (): Promise<boolean> => {
    if (pages.length === 0) return false;
    setIsExporting(true);
    try {
      const baseName = (metadata.title || 'document-kaona')
        .replace(/[^a-zA-Z0-9_-]+/g, '-')
        .replace(/^-|-$/g, '');
      const pdfBytes = await compileCurrentPdfBytesForSave();
      const saved = await saveBytesToDisk(
        pdfBytes,
        `${baseName || 'document'}${cryptoSeal.enabled ? '-scelle-sha256' : ''}.pdf`,
        'application/pdf',
        'pdf'
      );
      return Boolean(saved);
    } catch (err) {
      console.error('Save As failed:', err);
      showToast('Erreur lors de l’enregistrement sous…');
      return false;
    } finally {
      setIsExporting(false);
    }
  }, [pages.length, metadata.title, compileCurrentPdfBytesForSave, saveBytesToDisk, cryptoSeal.enabled, showToast]);

  // Direct Save In-Place (Ctrl+S): overwrites opened .pdf directly on disk without dialog when authorized, otherwise prompts once
  const handleSaveInPlaceOrPrompt = useCallback(async (): Promise<boolean> => {
    if (pages.length === 0) return false;
    if (
      activeOriginFilePath &&
      /\.pdf$/i.test(activeOriginFilePath) &&
      window.kaonaDesktop?.saveFileDirect
    ) {
      setIsExporting(true);
      try {
        const pdfBytes = await compileCurrentPdfBytesForSave();
        const res = await window.kaonaDesktop.saveFileDirect(
          activeOriginFilePath,
          pdfBytes
        );
        if (res.ok) {
          setActiveTabIsDirty(false);
          const shortName =
            activeOriginFilePath.split(/[\\/]/).pop() || activeOriginFilePath;
          recordRecentDoc({
            name: shortName,
            filePath: activeOriginFilePath,
            ext: 'pdf',
            pageCount: pages.length,
            sizeBytes: pdfBytes.byteLength,
          });
          showToast(
            `Enregistré sur place : ${shortName} (${formatBytes(
              pdfBytes.byteLength
            )})`
          );
          return true;
        }
      } catch (err) {
        console.error('Direct save failed, falling back to Save As:', err);
      } finally {
        setIsExporting(false);
      }
    }
    return handleSaveAsPdf();
  }, [
    pages.length,
    activeOriginFilePath,
    compileCurrentPdfBytesForSave,
    recordRecentDoc,
    showToast,
    handleSaveAsPdf,
  ]);

  // Main Export Handler honoring ExportSettings + Magic + Legal Headers/Bates + Cryptographic SHA-256 Seal
  /** Resolves to false when the export failed (the kit confirm then shakes instead of drawing the check). */
  const handleExportNow = useCallback(async (): Promise<boolean> => {
    if (pages.length === 0) return false;
    setIsExporting(true);
    try {
      const baseName = (metadata.title || 'document-kaona')
        .replace(/[^a-zA-Z0-9_-]+/g, '-')
        .replace(/^-|-$/g, '');

      if (exportSettings.format === 'pdf') {
        const pdfBytes = await compileCurrentPdfBytesForSave();
        await saveBytesToDisk(
          pdfBytes,
          `${baseName || 'document'}${cryptoSeal.enabled ? '-scelle-sha256' : '-kaona'}.pdf`,
          'application/pdf',
          'pdf'
        );
      } else {
        const res = await compileImagesExport({
          sourceDocs,
          pages,
          annotations,
          watermark,
          metadata,
          exportSettings,
          magic,
        });
        await saveBytesToDisk(
          res.bytes,
          `${baseName || 'document'}-kaona.${res.extension}`,
          res.mimeType,
          res.extension
        );
      }
      playKaonaSound('done');
      return true;
    } catch (err) {
      console.error('Export failed:', err);
      showToast('Erreur lors de l’export');
      return false;
    } finally {
      setIsExporting(false);
    }
  }, [
    pages,
    sourceDocs,
    annotations,
    watermark,
    metadata,
    exportSettings,
    magic,
    cryptoSeal.enabled,
    compileCurrentPdfBytesForSave,
    saveBytesToDisk,
    showToast,
  ]);

  // v2.3.0: Pin-able Snippet Capture (Shift + S)
  const handleCaptureSnippet = useCallback(
    (payload: {
      pageNumber: number;
      dataUrl: string;
      extractedText: string;
      widthPx: number;
      heightPx: number;
    }) => {
      const newPin: PinnedSnippetItem = {
        id: `snip_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
        tabId: activeTabId || 'default',
        docTitle: metadata.title || 'Document',
        pageIndex: Math.max(0, payload.pageNumber - 1),
        pageNumber: payload.pageNumber,
        dataUrl: payload.dataUrl,
        extractedText: payload.extractedText || undefined,
        widthPx: payload.widthPx,
        heightPx: payload.heightPx,
        createdAt: Date.now(),
      };
      setPinnedSnippets((prev) => [newPin, ...prev.slice(0, 19)]);
      setActiveTool('select');
      showToast(
        `Extrait de la Page ${payload.pageNumber} épinglé ! (Copier image / texte en bas à droite)`
      );
    },
    [activeTabId, metadata.title, showToast]
  );

  // v2.3.0: Official PAdES / PKCS#7 (.p12 / .pfx) Cryptographic Signing (validated-signature banner in PDF readers)
  const handleSignWorkspaceWithPades = useCallback(
    async (options: SignPdfPadesOptions, action: 'download' | 'open') => {
      if (pages.length === 0) return;
      setIsExporting(true);
      try {
        const basePdfBytes = await exportWorkspaceToPdfBytes({
          sourceDocs,
          pages,
          annotations,
          watermark,
          metadata,
          exportSettings,
          magic,
        });
        const { signedPdfBytes } = await signPdfWithPadesPkcs7(basePdfBytes, options);
        const baseName = (metadata.title || 'Contrat-Kaona')
          .replace(/[^a-zA-Z0-9_-]+/g, '-')
          .replace(/^-|-$/g, '');
        const outName = `${baseName || 'Document'}-signe.pdf`;

        if (action === 'open') {
          await handleOpenGeneratedPdfInNewTab(signedPdfBytes, outName);
          showToast('PDF signé (PKCS#7 détaché, sans horodatage) ouvert.');
        } else {
          await saveBytesToDisk(signedPdfBytes, outName, 'application/pdf', 'pdf');
          showToast('PDF signé (PKCS#7 détaché, sans horodatage) exporté.');
        }
      } finally {
        setIsExporting(false);
      }
    },
    [
      pages,
      sourceDocs,
      annotations,
      watermark,
      metadata,
      exportSettings,
      magic,
      handleOpenGeneratedPdfInNewTab,
      saveBytesToDisk,
      showToast,
    ]
  );

  // v2.3.0: Native Mobile Share Sheet (iOS AirDrop / Fichiers / Mail & Android Share)
  const handleMobileSharePdf = useCallback(async () => {
    if (pages.length === 0) return;
    setIsExporting(true);
    try {
      const pdfBytes = await compileCurrentPdfBytesForSave();
      const baseName = (metadata.title || 'Document-Kaona')
        .replace(/[^a-zA-Z0-9_-]+/g, '-')
        .replace(/^-|-$/g, '');
      const fileName = `${baseName || 'Document'}.pdf`;

      if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
        const copyBuf = new Uint8Array(pdfBytes.byteLength);
        copyBuf.set(pdfBytes);
        const pdfFile = new File([copyBuf], fileName, { type: 'application/pdf' });
        if (!navigator.canShare || navigator.canShare({ files: [pdfFile] })) {
          await navigator.share({
            title: metadata.title || fileName,
            files: [pdfFile],
          });
          return;
        }
      }
      await saveBytesToDisk(pdfBytes, fileName, 'application/pdf', 'pdf');
    } catch (err: any) {
      if (err?.name !== 'AbortError') {
        showToast('Partage terminé ou téléchargé');
      }
    } finally {
      setIsExporting(false);
    }
  }, [pages.length, compileCurrentPdfBytesForSave, metadata.title, saveBytesToDisk, showToast]);

  const handleExtractPagesToPdf = useCallback(
    async (pageIndices: number[], label: string) => {
      const selectedPages = pageIndices.map((idx) => pages[idx]).filter(Boolean);
      if (selectedPages.length === 0) return;
      setIsExporting(true);
      try {
        const pdfBytes = await exportWorkspaceToPdfBytes({
          sourceDocs,
          pages: selectedPages,
          annotations,
          watermark,
          metadata,
          exportSettings,
          magic,
        });
        await saveBytesToDisk(
          pdfBytes,
          `kaona-${label}.pdf`,
          'application/pdf',
          'pdf'
        );
      } finally {
        setIsExporting(false);
      }
    },
    [
      pages,
      sourceDocs,
      annotations,
      watermark,
      metadata,
      exportSettings,
      magic,
      saveBytesToDisk,
    ]
  );

  const handleSplitAllPagesToZip = useCallback(async () => {
    if (pages.length === 0) return;
    setIsExporting(true);
    try {
      const zip = new JSZip();
      for (let i = 0; i < pages.length; i++) {
        const singlePageBytes = await exportWorkspaceToPdfBytes({
          sourceDocs,
          pages: [pages[i]],
          annotations,
          watermark,
          metadata,
          exportSettings,
          magic,
        });
        zip.file(`page-${String(i + 1).padStart(2, '0')}.pdf`, singlePageBytes);
      }
      const zipBytes = await zip.generateAsync({ type: 'uint8array' });
      await saveBytesToDisk(
        zipBytes,
        `kaona-pages-separees-${pages.length}p.zip`,
        'application/zip',
        'zip'
      );
    } finally {
      setIsExporting(false);
    }
  }, [
    pages,
    sourceDocs,
    annotations,
    watermark,
    metadata,
    exportSettings,
    magic,
    saveBytesToDisk,
  ]);

  const handleConvertImagesToPdf = useCallback(
    async (
      files: File[],
      options: ImageToPdfOptions,
      mode: 'replace' | 'merge'
    ) => {
      if (files.length === 0) return;
      try {
        const pdfBytes = await convertImagesToCustomPdfBytes(files, options);
        const label =
          files.length === 1
            ? files[0].name.replace(/\.[^.]+$/, '') + '.pdf'
            : `Images-Converties-${files.length}p.pdf`;
        const {
          sourceDoc,
          pages: newPages,
          metadata: fileMeta,
        } = await inspectPdfBytes(pdfBytes, label);

        if (mode === 'replace') {
          clearPdfjsCache();
          if (!activeTabId) {
            const newId = `tab_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
            setTabs((prev) => [
              ...prev,
              {
                id: newId,
                title: fileMeta.title || label,
                sourceDocs: [sourceDoc],
                pages: newPages,
                annotations: [],
                activePageIndex: 0,
                metadata: fileMeta,
                watermark,
                undoStack: [],
                redoStack: [],
                markdownSource: null,
                customBookmarks: [],
              },
            ]);
            setActiveTabId(newId);
          }
          setSourceDocs([sourceDoc]);
          setPages(newPages);
          setAnnotations([]);
          setActivePageIndex(0);
          setSelectedAnnotationId(null);
          setMetadata(fileMeta);
          setCustomBookmarks([]);
          setUndoStack([]);
          setRedoStack([]);
          showToast(
            `${files.length} image(s) → PDF (${newPages.length} p.)`
          );
        } else {
          pushUndo();
          setSourceDocs((prev) => [...prev, sourceDoc]);
          setPages((prev) => [...prev, ...newPages]);
          showToast(`+${newPages.length} p.`);
        }
      } catch (err) {
        console.error('Convert images to PDF failed:', err);
        showToast('Error converting images to PDF');
      }
    },
    [pushUndo, showToast, activeTabId, watermark]
  );

  const handleConvertMarkdownToPdf = useCallback(
    async (mdText: string, title: string, mode: 'replace' | 'merge') => {
      if (!mdText.trim()) return;
      try {
        let chosenTheme = readingComfortMode;
        if (chosenTheme === 'normal' && mode === 'replace') {
          chosenTheme = 'dark-paper';
          setReadingComfortMode('dark-paper');
        }
        const pdfBytes = await convertMarkdownOrTextToPdfBytes(mdText, title, {
          theme: chosenTheme,
          fontScale: 'normal',
          orientation: 'portrait',
        });
        const fileName = `${(title || 'Document-Markdown').replace(/[^a-zA-Z0-9_-]+/g, '-')}.pdf`;
        const {
          sourceDoc,
          pages: newPages,
          metadata: fileMeta,
        } = await inspectPdfBytes(pdfBytes, fileName);
        sourceDoc.isNativeThemedMarkdown = true;
        sourceDoc.markdownTheme = chosenTheme;

        if (mode === 'replace') {
          clearPdfjsCache();
          const mdState: MarkdownSourceState = {
            rawText: mdText,
            title: title || 'Document Markdown',
            fontScale: 'normal',
            orientation: 'portrait',
          };
          if (!activeTabId) {
            const newId = `tab_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
            setTabs((prev) => [
              ...prev,
              {
                id: newId,
                title: title || 'Document Markdown',
                sourceDocs: [sourceDoc],
                pages: newPages,
                annotations: [],
                activePageIndex: 0,
                metadata: fileMeta,
                watermark,
                undoStack: [],
                redoStack: [],
                markdownSource: mdState,
                customBookmarks: [],
              },
            ]);
            setActiveTabId(newId);
          }
          setSourceDocs([sourceDoc]);
          setPages(newPages);
          setAnnotations([]);
          setActivePageIndex(0);
          setSelectedAnnotationId(null);
          setMetadata(fileMeta);
          setMarkdownSource(mdState);
          setCustomBookmarks([]);
          setUndoStack([]);
          setRedoStack([]);
          showToast(`Markdown → PDF (${newPages.length} p.)`);
        } else {
          pushUndo();
          setSourceDocs((prev) => [...prev, sourceDoc]);
          setPages((prev) => [...prev, ...newPages]);
          showToast(`+${newPages.length} p.`);
        }
      } catch (err) {
        console.error('Markdown to PDF failed:', err);
        showToast('Error converting Markdown to PDF');
      }
    },
    [pushUndo, showToast, readingComfortMode, activeTabId, watermark]
  );

  const handleQuickExportFormat = useCallback(
    async (
      format: ExportFormat,
      longImage = false,
      colorFilter?: ColorFilterMode
    ) => {
      if (pages.length === 0) return;
      setIsExporting(true);
      try {
        const baseName = (metadata.title || 'document-kaona')
          .replace(/[^a-zA-Z0-9_-]+/g, '-')
          .replace(/^-|-$/g, '');
        const customSettings: ExportSettings = {
          ...exportSettings,
          format,
          exportLongImage: longImage,
          colorFilter: colorFilter || exportSettings.colorFilter || 'normal',
        };
        if (format === 'pdf') {
          const pdfBytes = await exportWorkspaceToPdfBytes({
            sourceDocs,
            pages,
            annotations,
            watermark,
            metadata,
            exportSettings: customSettings,
            magic,
          });
          await saveBytesToDisk(
            pdfBytes,
            `${baseName || 'document'}-${colorFilter === 'scanner-bw' ? 'scan-nb' : 'kaona'}.pdf`,
            'application/pdf',
            'pdf'
          );
        } else {
          const res = await compileImagesExport({
            sourceDocs,
            pages,
            annotations,
            watermark,
            metadata,
            exportSettings: customSettings,
            magic,
          });
          await saveBytesToDisk(
            res.bytes,
            `${baseName || 'document'}${longImage ? '-panorama' : ''}.${res.extension}`,
            res.mimeType,
            res.extension
          );
        }
      } finally {
        setIsExporting(false);
      }
    },
    [
      pages,
      sourceDocs,
      annotations,
      watermark,
      metadata,
      exportSettings,
      magic,
      saveBytesToDisk,
    ]
  );

  const handleExportTwoUpPdf = useCallback(async () => {
    if (pages.length === 0) return;
    setIsExporting(true);
    try {
      const baseName = (metadata.title || 'document-kaona')
        .replace(/[^a-zA-Z0-9_-]+/g, '-')
        .replace(/^-|-$/g, '');
      const compiledBytes = await exportWorkspaceToPdfBytes({
        sourceDocs,
        pages,
        annotations,
        watermark,
        metadata,
        exportSettings,
        magic,
      });
      const twoUpBytes = await createTwoUpPdfBytes(compiledBytes);
      await saveBytesToDisk(
        twoUpBytes,
        `${baseName || 'document'}-2up-paysage.pdf`,
        'application/pdf',
        'pdf'
      );
    } finally {
      setIsExporting(false);
    }
  }, [
    pages,
    sourceDocs,
    annotations,
    watermark,
    metadata,
    exportSettings,
    magic,
    saveBytesToDisk,
  ]);

  const handleExportFourUpPdf = useCallback(async () => {
    if (pages.length === 0) return;
    setIsExporting(true);
    try {
      const baseName = (metadata.title || 'document-kaona')
        .replace(/[^a-zA-Z0-9_-]+/g, '-')
        .replace(/^-|-$/g, '');
      const compiledBytes = await exportWorkspaceToPdfBytes({
        sourceDocs,
        pages,
        annotations,
        watermark,
        metadata,
        exportSettings,
        magic,
      });
      const fourUpBytes = await createFourUpPdfBytes(compiledBytes);
      await saveBytesToDisk(
        fourUpBytes,
        `${baseName || 'document'}-grille-4up.pdf`,
        'application/pdf',
        'pdf'
      );
    } finally {
      setIsExporting(false);
    }
  }, [
    pages,
    sourceDocs,
    annotations,
    watermark,
    metadata,
    exportSettings,
    magic,
    saveBytesToDisk,
  ]);

  const handleExportBookletPdf = useCallback(async () => {
    if (pages.length === 0) return;
    setIsExporting(true);
    try {
      const baseName = (metadata.title || 'document-kaona')
        .replace(/[^a-zA-Z0-9_-]+/g, '-')
        .replace(/^-|-$/g, '');
      const compiledBytes = await exportWorkspaceToPdfBytes({
        sourceDocs,
        pages,
        annotations,
        watermark,
        metadata,
        exportSettings,
        magic,
      });
      const bookletBytes = await createBookletPdfBytes(compiledBytes);
      await saveBytesToDisk(
        bookletBytes,
        `${baseName || 'document'}-livret-booklet.pdf`,
        'application/pdf',
        'pdf'
      );
    } finally {
      setIsExporting(false);
    }
  }, [
    pages,
    sourceDocs,
    annotations,
    watermark,
    metadata,
    exportSettings,
    magic,
    saveBytesToDisk,
  ]);

  // Manual & Auto Crop handlers
  const handleApplyCropBox = useCallback(
    (cropBox: CropBoxNormalized | undefined, applyToAllPages: boolean) => {
      pushUndo();
      setPages((prev) =>
        prev.map((p, idx) => {
          if (applyToAllPages || idx === activePageIndex) {
            return { ...p, cropBox: cropBox ? { ...cropBox } : undefined };
          }
          return p;
        })
      );
      if (!cropBox) {
        showToast(
          applyToAllPages
            ? 'Marges réinitialisées sur toutes les pages'
            : `Marges réinitialisées sur la Page ${activePageIndex + 1}`
        );
      } else {
        setActiveTool('select');
        showToast(
          applyToAllPages
            ? `Recadrage appliqué aux ${pages.length} pages`
            : `Page ${activePageIndex + 1} recadrée`
        );
      }
    },
    [pushUndo, activePageIndex, pages.length, showToast]
  );

  const handleAutoCropPage = useCallback(
    async (applyAll = false) => {
      const currentPage = pages[activePageIndex];
      if (!currentPage) return;
      const srcDoc = sourceDocs.find((s) => s.id === currentPage.sourceDocId);
      if (!srcDoc) return;
      try {
        const detected = await autoDetectWhitespaceCropBox(srcDoc, currentPage);
        pushUndo();
        setPages((prev) =>
          prev.map((p, idx) =>
            applyAll || idx === activePageIndex ? { ...p, cropBox: detected } : p
          )
        );
        showToast(
          applyAll
            ? 'Auto-recadrage des marges blanches appliqué à tout le PDF'
            : `Marges blanches rognées automatiquement (Page ${activePageIndex + 1})`
        );
      } catch {
        showToast('Impossible de détecter automatiquement les marges');
      }
    },
    [pages, activePageIndex, sourceDocs, pushUndo, showToast]
  );

  // Deskew handlers
  const handleUpdatePageDeskew = useCallback(
    (angleDeg: number, applyAll: boolean) => {
      pushUndo();
      setPages((prev) =>
        prev.map((p, idx) =>
          applyAll || idx === activePageIndex ? { ...p, deskewAngle: angleDeg } : p
        )
      );
      if (angleDeg === 0) {
        showToast('Inclinaison réinitialisée à 0°');
      }
    },
    [pushUndo, activePageIndex, showToast]
  );

  const handleTriggerAutoDeskew = useCallback(async () => {
    const currentPage = pages[activePageIndex];
    if (!currentPage) return;
    const srcDoc = sourceDocs.find((s) => s.id === currentPage.sourceDocId);
    if (!srcDoc) return;
    try {
      showToast('Analyse de l’inclinaison des lignes du scan en cours…');
      const bestAngle = await autoDetectDeskewAngle(srcDoc, currentPage);
      pushUndo();
      setPages((prev) =>
        prev.map((p, idx) =>
          idx === activePageIndex ? { ...p, deskewAngle: bestAngle } : p
        )
      );
      showToast(
        bestAngle === 0
          ? 'Page déjà parfaitement droite (0.0°)'
          : `Scan redressé automatiquement (${bestAngle > 0 ? '+' : ''}${bestAngle}°)`
      );
    } catch {
      showToast('Erreur lors de l’auto-redressement');
    }
  }, [pages, activePageIndex, sourceDocs, pushUndo, showToast]);

  // Unlock password-protected PDF
  const handleUnlockProtectedPdfFile = useCallback(
    async (file: File, password: string) => {
      try {
        showToast('Déverrouillage du PDF en cours…');
        const buf = await file.arrayBuffer();
        const unlockedBytes = await unlockPasswordProtectedPdfBytes(
          new Uint8Array(buf),
          password
        );
        const cleanName = file.name.replace(/\.pdf$/i, '') + '-deverrouille.pdf';
        const {
          sourceDoc,
          pages: newPages,
          metadata: fileMeta,
        } = await inspectPdfBytes(unlockedBytes, cleanName);

        clearPdfjsCache();
        setSourceDocs([sourceDoc]);
        setPages(newPages);
        setAnnotations([]);
        setActivePageIndex(0);
        setSelectedAnnotationId(null);
        setMetadata(fileMeta);
        setUndoStack([]);
        setRedoStack([]);
        showToast(`PDF déverrouillé et ouvert (${newPages.length} pages) !`);
        await saveBytesToDisk(unlockedBytes, cleanName, 'application/pdf', 'pdf');
      } catch (err) {
        console.error('Unlock PDF failed:', err);
        showToast('Mot de passe incorrect ou chiffrement non pris en charge');
      }
    },
    [saveBytesToDisk, showToast]
  );

  // Sanitize & Repair current PDF
  const handleSanitizeAndRepairCurrentPdf = useCallback(
    async (deepRebuild: boolean) => {
      if (pages.length === 0) return;
      setIsExporting(true);
      try {
        showToast(
          deepRebuild
            ? 'Reconstruction profonde & réparation des pages…'
            : 'Nettoyage Anti-Tracking & réparation XRef…'
        );
        const compiled = await exportWorkspaceToPdfBytes({
          sourceDocs,
          pages,
          annotations,
          watermark,
          metadata,
          exportSettings: {
            ...exportSettings,
            sanitizeAntiTracking: true,
          },
          magic,
        });
        const cleanBytes = await sanitizeAndRepairPdfBytes(
          compiled,
          deepRebuild
        );
        const baseName = (metadata.title || 'document-kaona')
          .replace(/[^a-zA-Z0-9_-]+/g, '-')
          .replace(/^-|-$/g, '');
        await saveBytesToDisk(
          cleanBytes,
          `${baseName || 'document'}-${deepRebuild ? 'repare' : 'sanitized'}.pdf`,
          'application/pdf',
          'pdf'
        );
        showToast(
          deepRebuild
            ? 'PDF reconstruit et réparé avec succès'
            : 'PDF nettoyé (Anti-Tracking & XRef) avec succès'
        );
      } catch (err) {
        console.error('Sanitize/Repair failed:', err);
        showToast('Erreur lors de la réparation du PDF');
      } finally {
        setIsExporting(false);
      }
    },
    [
      pages,
      sourceDocs,
      annotations,
      watermark,
      metadata,
      exportSettings,
      magic,
      saveBytesToDisk,
      showToast,
    ]
  );

  // ─── Enterprise Suite Handlers (Search, RGPD Batch, Forms, Cryptographic Seal, Legal Bates) ───
  const handleRunSearch = useCallback(
    async (
      queryText: string,
      mode: 'text' | 'rgpd-email' | 'rgpd-phone' | 'rgpd-iban' | 'rgpd-nir' = 'text'
    ) => {
      if (mode === 'text' && !queryText.trim()) {
        setSearchMatches([]);
        setActiveMatchIdx(0);
        return;
      }
      const results = await searchFullTextInWorkspace(sourceDocs, pages, queryText, mode);
      setSearchMatches(results);
      setActiveMatchIdx(0);
      if (results.length > 0) {
        setActivePageIndex(results[0].pageIndex);
        showToast(
          `${results.length} occurrence(s) trouvée(s) dans le document`
        );
      } else {
        showToast('Aucune occurrence trouvée');
      }
    },
    [sourceDocs, pages, showToast]
  );

  const handleBatchHighlightOrRedactMatches = useCallback(
    (action: 'highlight' | 'redact') => {
      if (searchMatches.length === 0) return;
      pushUndo();
      const newAnns: PageAnnotation[] = searchMatches.map((m, idx) => ({
        id: `ann_${action}_${Date.now()}_${idx}`,
        pageId: m.pageId,
        type: action,
        x: m.x,
        y: m.y,
        width: m.width,
        height: m.height,
        color: action === 'highlight' ? '#facc15' : '#f8fafc',
        backgroundColor: action === 'redact' ? '#09090b' : 'transparent',
        text: '',
      }));
      setAnnotations((prev) => [...prev, ...newAnns]);
      showToast(
        action === 'redact'
          ? `${newAnns.length} occurrence(s) caviardée(s) en noir (RGPD) sur tout le PDF`
          : `${newAnns.length} occurrence(s) surlignée(s) sur tout le PDF`
      );
    },
    [searchMatches, pushUndo, showToast]
  );

  const handleApplyFormFields = useCallback(
    async (updatedFields: PdfFormFieldItem[], flattenAfterFill: boolean) => {
      if (sourceDocs.length === 0) return;
      try {
        clearPdfjsCache();
        const nextSourceDocs: LoadedSourceDoc[] = [];
        for (const src of sourceDocs) {
          const docFields = updatedFields.filter((f) => f.sourceDocId === src.id);
          if (docFields.length > 0) {
            const newBytes = await applyFilledFormFieldsToSourceDoc(
              src.bytes,
              docFields,
              flattenAfterFill
            );
            nextSourceDocs.push({ ...src, bytes: newBytes });
          } else {
            nextSourceDocs.push(src);
          }
        }
        setSourceDocs(nextSourceDocs);
        setFormFields(flattenAfterFill ? [] : updatedFields);
        showToast(
          flattenAfterFill
            ? 'Formulaire rempli et aplati définitivement dans le PDF'
            : 'Champs du formulaire mis à jour dans le PDF'
        );
      } catch (err) {
        console.error('Apply form fields failed:', err);
        showToast('Erreur lors de l’application des champs du formulaire');
      }
    },
    [sourceDocs, showToast]
  );

  const handlePlaceVisualCryptoSealOnPage = useCallback(async () => {
    const currentPage = pages[activePageIndex];
    if (!currentPage) return;
    try {
      const sha256Hex =
        signatureVerification?.sha256Hex ||
        (sourceDocs[0] ? await computeSha256Hex(sourceDocs[0].bytes) : 'E3B0C44298FC1C149AFBF4C8996FB92427AE41E4649B934CA495991B7852B855');
      const auditUuid = `KAONA-${Date.now().toString(36).toUpperCase()}`;
      const badgeDataUrl = await renderCryptoSealCartoucheDataUrl(
        cryptoSeal,
        sha256Hex,
        auditUuid
      );
      placeAnnotationOnActivePage('stamp', 0.62, 0.82, {
        imageDataUrl: badgeDataUrl,
        width: 0.42,
        height: 0.125,
      });
      showToast(`Cartouche de Scellé Cryptographique SHA-256 apposé sur la Page ${activePageIndex + 1}`);
    } catch {
      showToast('Erreur lors de la création du cartouche SHA-256');
    }
  }, [pages, activePageIndex, signatureVerification, sourceDocs, cryptoSeal, placeAnnotationOnActivePage, showToast]);

  const handleExportCryptographicallySealedPdf = useCallback(async () => {
    if (pages.length === 0) return;
    setIsExporting(true);
    try {
      showToast('Scellement cryptographique ECDSA P-256 & génération du Certificat de Preuve…');
      let pdfBytes = await exportWorkspaceToPdfBytes({
        sourceDocs,
        pages,
        annotations,
        watermark,
        metadata,
        exportSettings,
        magic,
      });
      if (legalBates.enabled || legalBates.batesEnabled) {
        pdfBytes = await applyLegalHeaderFooterAndBatesToPdfBytes(
          pdfBytes,
          legalBates,
          metadata.title || 'Document'
        );
      }
      const { sealedBytes, auditUuid } = await sealPdfWithCryptographicProof(
        pdfBytes,
        cryptoSeal,
        metadata.title || 'Document Signé Kaona',
        annotations.length
      );
      const baseName = (metadata.title || 'document-kaona')
        .replace(/[^a-zA-Z0-9_-]+/g, '-')
        .replace(/^-|-$/g, '');
      await saveBytesToDisk(
        sealedBytes,
        `${baseName || 'document'}-scelle-sha256.pdf`,
        'application/pdf',
        'pdf'
      );
      showToast(`PDF scellé cryptographiquement (${auditUuid}) !`);
    } catch (err) {
      console.error('Cryptographic seal export failed:', err);
      showToast('Erreur lors du scellement cryptographique');
    } finally {
      setIsExporting(false);
    }
  }, [
    pages,
    sourceDocs,
    annotations,
    watermark,
    metadata,
    exportSettings,
    magic,
    legalBates,
    cryptoSeal,
    saveBytesToDisk,
    showToast,
  ]);

  const handleExportWithLegalBatesNow = useCallback(async () => {
    if (pages.length === 0) return;
    setIsExporting(true);
    try {
      let pdfBytes = await exportWorkspaceToPdfBytes({
        sourceDocs,
        pages,
        annotations,
        watermark,
        metadata,
        exportSettings,
        magic,
      });
      pdfBytes = await applyLegalHeaderFooterAndBatesToPdfBytes(
        pdfBytes,
        { ...legalBates, enabled: true },
        metadata.title || 'Document'
      );
      const baseName = (metadata.title || 'document-kaona')
        .replace(/[^a-zA-Z0-9_-]+/g, '-')
        .replace(/^-|-$/g, '');
      await saveBytesToDisk(
        pdfBytes,
        `${baseName || 'document'}-bates-juridique.pdf`,
        'application/pdf',
        'pdf'
      );
    } finally {
      setIsExporting(false);
    }
  }, [
    pages,
    sourceDocs,
    annotations,
    watermark,
    metadata,
    exportSettings,
    magic,
    legalBates,
    saveBytesToDisk,
  ]);

  // Translate all detected paragraph blocks on the active page in 1 click
  const handleTranslateFullActivePage = useCallback(async () => {
    const currentPage = pages[activePageIndex];
    if (!currentPage) return;
    const srcDoc = sourceDocs.find((s) => s.id === currentPage.sourceDocId);
    if (!srcDoc) return;

    setIsTranslatingFullPage(true);
    showToast(
      `Analyse & traduction de tous les paragraphes de la Page ${activePageIndex + 1}…`
    );
    try {
      const spans = await extractNormalizedTextSpansForPage(srcDoc, currentPage);
      const blocks = autoDetectPageParagraphBlocks(spans);
      if (blocks.length === 0) {
        showToast(
          'Aucun paragraphe textuel détecté sur cette page (sélectionnez une zone manuellement)'
        );
        return;
      }

      pushUndo();
      // Remove existing translations on this page before placing full-page translations
      setAnnotations((prev) =>
        prev.filter(
          (a) => !(a.pageId === currentPage.id && a.type === 'translation')
        )
      );

      for (let i = 0; i < blocks.length; i++) {
        const blk = blocks[i];
        const annId = `ann_tr_page_${Date.now()}_${i}`;
        const boxAreaPts = blk.width * 595 * (blk.height * 842);
        const charCount = Math.max(20, blk.text.length);
        const estimatedFontSizePt = Math.max(
          8.5,
          Math.min(
            13.5,
            Math.round(Math.sqrt(boxAreaPts / (charCount * 0.68)) * 10) / 10
          )
        );
        const placeholderAnn: PageAnnotation = {
          id: annId,
          pageId: currentPage.id,
          type: 'translation',
          x: blk.x,
          y: blk.y,
          width: blk.width,
          height: blk.height,
          text: 'Traduction en cours…',
          sourceText: blk.text,
          sourceLang: translateSourceLang,
          targetLang: translateTargetLang,
          translationDisplayMode: translateDisplayMode,
          isTemporary: translateIsTemporary,
          fontSize: estimatedFontSizePt,
          color: '#0f172a',
          backgroundColor: '#ffffff',
        };
        setAnnotations((prev) => [...prev, placeholderAnn]);

        const res = await translateTextHybrid(
          blk.text,
          translateSourceLang,
          translateTargetLang
        );
        setAnnotations((prev) =>
          prev.map((a) =>
            a.id === annId
              ? {
                  ...a,
                  text: res.translatedText,
                  sourceLang: res.detectedSourceLang || translateSourceLang,
                }
              : a
          )
        );
      }

      const targetInfo = TRANSLATION_LANGUAGES.find(
        (l) => l.code === translateTargetLang
      );
      showToast(
        `${blocks.length} paragraphe(s) traduit(s) sur place vers ${targetInfo?.flag || ''} ${targetInfo?.label || translateTargetLang} !`
      );
    } catch {
      showToast('Erreur lors de la traduction intégrale de la page');
    } finally {
      setIsTranslatingFullPage(false);
    }
  }, [
    pages,
    activePageIndex,
    sourceDocs,
    pushUndo,
    translateSourceLang,
    translateTargetLang,
    translateDisplayMode,
    translateIsTemporary,
    showToast,
  ]);

  const fitPageToViewport = useCallback(
    (silent = false) => {
      const viewport = mainViewportRef.current;
      const p = pages[activePageIndex] || pages[0];
      if (!viewport || !p) return;
      const isMobile = typeof window !== 'undefined' && window.innerWidth < 768;
      const horizontalPad = isMobile ? 16 : 56;
      const availWidth = Math.max(240, viewport.clientWidth - horizontalPad);
      const rot = ((p.rotation % 360) + 360) % 360;
      const baseW = rot === 90 || rot === 270 ? p.height : p.width;
      const croppedW = baseW * (p.cropBox ? p.cropBox.width : 1);
      const isPairedSpread =
        spreadTwoPageMode &&
        pages.length > 1 &&
        !(coverPageSolo && activePageIndex === 0);
      const targetContentW = isPairedSpread ? croppedW * 2 * 0.78 + 20 : croppedW;
      const nextZoom = Math.max(
        0.25,
        Math.min(3.0, +(availWidth / Math.max(120, targetContentW)).toFixed(2))
      );
      setZoom(nextZoom);
      if (!silent) {
        showToast(`${t('view.fitWidth')} (${Math.round(nextZoom * 100)}%)`);
      }
    },
    [pages, activePageIndex, spreadTwoPageMode, coverPageSolo, showToast, t]
  );

  const handleFitWidth = useCallback(() => {
    fitPageToViewport(false);
  }, [fitPageToViewport]);

  // Automatically fit PDF / EPUB / Document page width cleanly on iOS/Android & on tab open / rotation
  const lastFittedDocKeyRef = useRef<string>('');
  useEffect(() => {
    if (pages.length === 0) {
      lastFittedDocKeyRef.current = '';
      setMobileSheet(null);
      return;
    }
    const firstPage = pages[0];
    const docKey = `${activeTabId || 'single'}_${firstPage?.id || ''}_${isMobileViewport ? 'm' : 'd'}_${spreadTwoPageMode ? '2p' : '1p'}`;
    if (lastFittedDocKeyRef.current === docKey) return;
    lastFittedDocKeyRef.current = docKey;

    const rafId = window.requestAnimationFrame(() => {
      const viewport = mainViewportRef.current;
      if (!viewport || !firstPage) return;
      if (isMobileViewport) {
        fitPageToViewport(true);
        viewport.scrollLeft = 0;
        viewport.scrollTop = 0;
      } else {
        // On desktop, auto-fit only if the page at current zoom would overflow the viewport horizontally
        const rot = ((firstPage.rotation % 360) + 360) % 360;
        const baseW = rot === 90 || rot === 270 ? firstPage.height : firstPage.width;
        if (baseW * 1.1 > viewport.clientWidth - 48) {
          fitPageToViewport(true);
        }
      }
    });
    return () => window.cancelAnimationFrame(rafId);
  }, [pages, activeTabId, isMobileViewport, spreadTwoPageMode, fitPageToViewport]);

  useEffect(() => {
    if (!isMobileViewport || pages.length === 0) return;
    const onOrient = () => {
      window.setTimeout(() => fitPageToViewport(true), 120);
    };
    window.addEventListener('orientationchange', onOrient);
    return () => window.removeEventListener('orientationchange', onOrient);
  }, [isMobileViewport, pages.length, fitPageToViewport]);

  const reviewAnnotations = useMemo(() => {
    const pageIndexById = new Map<string, number>();
    pages.forEach((p, idx) => pageIndexById.set(p.id, idx));
    return annotations
      .filter(
        (a) =>
          a.type === 'sticky-note' ||
          a.type === 'highlight' ||
          a.type === 'underline' ||
          a.type === 'strikethrough' ||
          a.type === 'callout'
      )
      .map((a) => ({
        ann: a,
        pageIndex: pageIndexById.get(a.pageId) ?? 0,
      }))
      .sort((a, b) => a.pageIndex - b.pageIndex || a.ann.y - b.ann.y);
  }, [annotations, pages]);

  const handleExportReviewSheetMarkdown = useCallback(async () => {
    if (reviewAnnotations.length === 0) {
      showToast('Aucune note ou surlignage à exporter');
      return;
    }
    const lines: string[] = [
      `# Fiche de Relecture — ${metadata.title || 'Document'}`,
      ``,
      `- **Date** : ${new Date().toLocaleString(localeBcp47)}`,
      `- **Annotations recensées** : ${reviewAnnotations.length}`,
      ``,
      `---`,
      ``,
    ];
    let currentPage = -1;
    for (const { ann, pageIndex } of reviewAnnotations) {
      if (pageIndex !== currentPage) {
        currentPage = pageIndex;
        lines.push(`## Page ${pageIndex + 1}`, ``);
      }
      const badge =
        ann.type === 'sticky-note'
          ? ann.noteResolved
            ? 'Note (Résolue)'
            : 'Note'
          : ann.type === 'highlight'
          ? 'Surlignage'
          : ann.type === 'underline'
          ? 'Souligné'
          : ann.type === 'strikethrough'
          ? 'Texte barré'
          : 'Légende';
      const content = (ann.text || ann.snappedText || '(Zone annotée)').trim();
      lines.push(`- **${badge}**${ann.noteAuthor ? ` _(${ann.noteAuthor})_` : ''} : ${content}`);
      if (ann.noteReplies && ann.noteReplies.length > 0) {
        for (const rep of ann.noteReplies) {
          lines.push(`  - ↳ **${rep.author}** : ${rep.text}`);
        }
      }
    }
    const mdBytes = new TextEncoder().encode(lines.join('\n'));
    const safeTitle = (metadata.title || 'relecture')
      .replace(/[^a-zA-Z0-9_-]+/g, '-')
      .replace(/^-|-$/g, '');
    await saveBytesToDisk(
      mdBytes,
      `Fiche-Relecture-${safeTitle || 'document'}.md`,
      'text/markdown;charset=utf-8',
      'md'
    );
  }, [reviewAnnotations, metadata.title, localeBcp47, saveBytesToDisk, showToast]);

  const spreadRows = useMemo<number[][]>(() => {
    if (pages.length === 0) return [];
    if (!spreadTwoPageMode || pages.length === 1) {
      return pages.map((_, idx) => [idx]);
    }
    const rows: number[][] = [];
    let i = 0;
    if (coverPageSolo) {
      rows.push([0]);
      i = 1;
    }
    while (i < pages.length) {
      if (i + 1 < pages.length) {
        rows.push([i, i + 1]);
        i += 2;
      } else {
        rows.push([i]);
        i += 1;
      }
    }
    return rows;
  }, [pages, spreadTwoPageMode, coverPageSolo]);

  const activeSpreadRowIdx = useMemo(() => {
    const found = spreadRows.findIndex((row) => row.includes(activePageIndex));
    return found >= 0 ? found : 0;
  }, [spreadRows, activePageIndex]);

  const activeSpreadRow = spreadRows[activeSpreadRowIdx] || [activePageIndex];

  // ─── v1.8.0 Handlers: Smart Autofill, Local AI Audit Fixes, Wireless QR Bridge ───
  const handleDropAutofillTextAt = useCallback(
    (snippetText: string, normX: number, normY: number, targetPageIdx?: number) => {
      const clean = snippetText.trim();
      if (!clean) return;
      const idx = typeof targetPageIdx === 'number' ? targetPageIdx : activePageIndex;
      const estW = Math.min(0.62, Math.max(0.16, clean.length * 0.0085 + 0.03));
      placeAnnotationOnActivePage(
        'text',
        normX,
        normY,
        {
          text: clean,
          width: estW,
          height: 0.036,
          fontSize: 11.5,
          color: '#0f172a',
          backgroundColor: 'transparent',
        },
        idx
      );
      showToast(`« ${clean.slice(0, 28)} » déposé sur la Page ${idx + 1}`);
    },
    [activePageIndex, placeAnnotationOnActivePage, showToast]
  );

  const handlePlaceAutofillSnippet = useCallback(
    (snippetText: string) => {
      const clean = snippetText.trim();
      if (!clean) return;
      const estW = Math.min(0.62, Math.max(0.16, clean.length * 0.0085 + 0.03));
      placeAnnotationOnActivePage('text', 0.34, 0.72, {
        text: clean,
        width: estW,
        height: 0.036,
        fontSize: 11.5,
        color: '#0f172a',
        backgroundColor: 'transparent',
      });
      showToast(`« ${clean.slice(0, 28)} » apposé sur la Page ${activePageIndex + 1}`);
    },
    [activePageIndex, placeAnnotationOnActivePage, showToast]
  );

  const handleAutofillPdfForms = useCallback(
    async (profile: AutofillProfile) => {
      if (formFields.length === 0) {
        showToast(
          language === 'fr'
            ? 'Aucun champ interactif AcroForm détecté — cliquez ou glissez vos infos directement sur la page'
            : 'No interactive AcroForm fields detected — click or drag your snippets onto the page'
        );
        return;
      }
      const fullParts = profile.fullName.trim().split(/\s+/).filter(Boolean);
      const firstName = fullParts[0] || '';
      const lastName = fullParts.length > 1 ? fullParts.slice(1).join(' ') : profile.fullName.trim();
      const todayStr = new Date().toLocaleDateString(localeBcp47);

      let filledCount = 0;
      const updatedFields: PdfFormFieldItem[] = formFields.map((field) => {
        if (field.type !== 'text') return field;
        const key = `${field.name} ${field.label}`.toLowerCase();
        let nextVal = '';

        if (/(e-?mail|courriel|mail)/.test(key) && profile.email.trim()) {
          nextVal = profile.email.trim();
        } else if (/(tel|téléphone|telephone|phone|mobile|portable)/.test(key) && profile.phone.trim()) {
          nextVal = profile.phone.trim();
        } else if (
          /(société|societe|entreprise|company|organi[sz]ation|raison\s*sociale)/.test(key) &&
          profile.company.trim()
        ) {
          nextVal = profile.company.trim();
        } else if (
          /(fonction|poste|qualité|qualite|role|job|titre\s*pro)/.test(key) &&
          profile.role.trim()
        ) {
          nextVal = profile.role.trim();
        } else if (/(ville|commune|city|lieu|fait\s*[àa])/.test(key) && profile.city.trim()) {
          nextVal = profile.city.trim();
        } else if (/(adresse|address|rue|domicile|voie)/.test(key) && profile.address.trim()) {
          nextVal = profile.address.trim();
        } else if (/(site|website|web|url)/.test(key) && profile.website.trim()) {
          nextVal = profile.website.trim();
        } else if (/(prénom|prenom|first_?name|given)/.test(key) && firstName) {
          nextVal = firstName;
        } else if (/(last_?name|surname|nom\s*de\s*famille)/.test(key) && lastName) {
          nextVal = lastName;
        } else if (
          /(nom\s*complet|full_?name|\bnom\b|\bname\b|signataire)/.test(key) &&
          profile.fullName.trim()
        ) {
          nextVal = profile.fullName.trim();
        } else if (/(\bdate\b|fait\s*le|jour)/.test(key)) {
          nextVal = todayStr;
        }

        if (nextVal) {
          filledCount += 1;
          return { ...field, value: nextVal };
        }
        return field;
      });

      if (filledCount === 0) {
        showToast(
          language === 'fr'
            ? 'Renseignez d’abord vos coordonnées dans le Coffre d’Auto-Remplissage'
            : 'Please fill in your contact snippets first in the Smart Autofill Vault'
        );
        return;
      }

      await handleApplyFormFields(updatedFields, false);
      showToast(
        language === 'fr'
          ? `${filledCount} champ(s) du formulaire pré-rempli(s) automatiquement !`
          : `${filledCount} form field(s) smart-filled automatically!`
      );
    },
    [formFields, localeBcp47, language, handleApplyFormFields, showToast]
  );

  const handleHighlightAuditFinding = useCallback(
    (finding: LocalAuditFinding) => {
      const targetPage = pages[finding.pageIndex];
      if (!targetPage) return;
      navigateToPage(finding.pageIndex);
      if (finding.targetLine) {
        pushUndo();
        const line = finding.targetLine;
        const ann: PageAnnotation = {
          id: `ann_audit_hl_${Date.now()}`,
          pageId: targetPage.id,
          type: 'highlight',
          x: Math.max(0, line.x - 0.004),
          y: Math.max(0, line.y - 0.002),
          width: Math.min(1 - line.x, line.width + 0.008),
          height: Math.min(1 - line.y, line.height + 0.004),
          color: finding.severity === 'error' ? '#fb7185' : '#facc15',
          backgroundColor: 'transparent',
          snappedText: line.text,
          isTemporary: true,
        };
        setAnnotations((prev) => [...prev, ann]);
        setSelectedAnnotationId(ann.id);
      }
      setAiAuditOpen(false);
      showToast(`Point d’attention mis en évidence (Page ${finding.pageNumber})`);
    },
    [pages, navigateToPage, pushUndo, showToast]
  );

  const handleApplyAuditFindingFix = useCallback(
    (finding: LocalAuditFinding) => {
      const targetPage = pages[finding.pageIndex];
      if (!targetPage) return;
      navigateToPage(finding.pageIndex);

      if (finding.targetLine) {
        const line = finding.targetLine;
        const replacementText = finding.suggestedReplacement ?? line.text;
        const ratio =
          line.text.length > 0
            ? Math.max(1, replacementText.length / line.text.length)
            : 1.15;
        const expandedW = Math.min(0.96 - line.x, Math.max(line.width, line.width * ratio + 0.01));

        pushUndo();
        const existing = annotations.find(
          (a) =>
            a.pageId === targetPage.id &&
            a.isNativeTextEdit &&
            Math.abs(a.x - line.x) < 0.012 &&
            Math.abs(a.y - line.y) < 0.012
        );

        if (existing) {
          setAnnotations((prev) =>
            prev.map((a) =>
              a.id === existing.id
                ? { ...a, text: replacementText, width: Math.max(a.width, expandedW) }
                : a
            )
          );
          setSelectedAnnotationId(existing.id);
        } else {
          const editAnn: PageAnnotation = {
            id: `ann_audit_fix_${Date.now()}`,
            pageId: targetPage.id,
            type: 'text',
            isNativeTextEdit: true,
            originalText: line.text,
            text: replacementText,
            x: line.x,
            y: line.y,
            width: expandedW,
            height: line.height,
            fontSize: line.fontSizePt,
            fontFamily: line.fontFamily,
            fontWeight: line.fontWeight,
            fontStyle: line.fontStyle,
            color: '#0f172a',
            backgroundColor: '#ffffff',
          };
          setAnnotations((prev) => [...prev, editAnn]);
          setSelectedAnnotationId(editAnn.id);
        }
        setActiveTool('edit-pdf-text');
        setAiAuditOpen(false);
        showToast(
          finding.suggestedReplacement
            ? `Correction appliquée sur place (Page ${finding.pageNumber}) !`
            : `Ligne ouverte en édition directe (Page ${finding.pageNumber})`
        );
      } else {
        setActiveTool('edit-pdf-text');
        setAiAuditOpen(false);
      }
    },
    [pages, annotations, navigateToPage, pushUndo, showToast]
  );

  const handleReceiveQrSignature = useCallback(
    async (dataUrl: string, inkColor: string, saveToVault: boolean) => {
      const sigItem: SignatureItem = {
        id: `sig_qr_${Date.now()}`,
        name: `Mobile (${new Date().toLocaleTimeString(localeBcp47, {
          hour: '2-digit',
          minute: '2-digit',
        })})`,
        category: 'signature',
        mode: 'drawn',
        dataUrl,
        color: inkColor || '#0f172a',
        createdAt: Date.now(),
      };

      if (saveToVault) {
        persistVault([sigItem, ...vault]);
      }
      setPendingSignature(sigItem);

      if (pages.length === 0) {
        const blankBytes = await createBlankPagePdfBytes('portrait');
        const title = 'Signature Mobile';
        const { sourceDoc, pages: blankPages, metadata: blankMeta } = await inspectPdfBytes(
          blankBytes,
          `${title}.pdf`
        );
        const firstPage = blankPages[0];
        const newAnn: PageAnnotation = {
          id: `ann_qrsig_${Date.now()}`,
          pageId: firstPage.id,
          type: 'signature',
          x: 0.34,
          y: 0.68,
          width: 0.28,
          height: 0.1,
          imageDataUrl: dataUrl,
          signatureId: sigItem.id,
        };
        const newId = `tab_${Date.now()}_qr`;
        const newTab: WorkspaceTabItem = {
          id: newId,
          title,
          sourceDocs: [sourceDoc],
          pages: blankPages,
          annotations: [newAnn],
          activePageIndex: 0,
          metadata: { ...blankMeta, title },
          watermark,
          undoStack: [],
          redoStack: [],
          markdownSource: null,
        };
        setTabs((prev) => [...prev, newTab]);
        setActiveTabId(newId);
        setSourceDocs([sourceDoc]);
        setPages(blankPages);
        setAnnotations([newAnn]);
        setActivePageIndex(0);
        setSelectedAnnotationId(newAnn.id);
      } else {
        placeAnnotationOnActivePage('signature', 0.36, 0.76, {
          imageDataUrl: dataUrl,
          signatureId: sigItem.id,
        });
      }

      setQrBridgeOpen(false);
      showToast(
        language === 'fr'
          ? 'Signature mobile reçue en Wi-Fi et apposée sur le PDF !'
          : 'Mobile Wi-Fi signature received and placed on the PDF!'
      );
    },
    [
      localeBcp47,
      vault,
      persistVault,
      pages.length,
      watermark,
      placeAnnotationOnActivePage,
      language,
      showToast,
    ]
  );

  const handleReceiveQrScanPhoto = useCallback(
    async (dataUrl: string, scanTarget: 'scan-modal' | 'append-page') => {
      try {
        const resp = await fetch(dataUrl);
        const blob = await resp.blob();
        const fileName = `Scan-Mobile-A4-${new Date().toISOString().slice(11, 19).replace(/:/g, '')}.jpg`;
        const file = new File([blob], fileName, { type: blob.type || 'image/jpeg' });
        const dt = new DataTransfer();
        dt.items.add(file);
        await handleFilesSelected(dt.files, pages.length > 0 ? 'merge' : 'new-tab');
        setQrBridgeOpen(false);
        if (scanTarget === 'scan-modal') {
          setSmartStudioTab('smartphone-scan');
          setSmartStudioOpen(true);
        }
        showToast(
          language === 'fr'
            ? 'Scan A4 smartphone reçu en Wi-Fi et ajouté au document !'
            : 'Smartphone A4 scan received over Wi-Fi and added to document!'
        );
      } catch (err) {
        console.error('QR scan receive failed:', err);
        showToast('Erreur lors de la réception de la photo mobile');
      }
    },
    [handleFilesSelected, pages.length, language, showToast]
  );

  const handleReceiveQrQuickNote = useCallback(
    (noteText: string) => {
      const clean = noteText.trim();
      if (!clean || pages.length === 0) return;
      placeAnnotationOnActivePage('text', 0.5, 0.5, {
        text: clean,
        width: Math.min(0.65, Math.max(0.22, clean.length * 0.009 + 0.04)),
        height: 0.045,
        fontSize: 12,
        color: '#0f172a',
        backgroundColor: '#fef9c3',
      });
      showToast(`Note reçue du smartphone (Page ${activePageIndex + 1})`);
    },
    [pages.length, activePageIndex, placeAnnotationOnActivePage, showToast]
  );

  // Reset external drag overlay safely if drag leaves window or finishes anywhere
  useEffect(() => {
    const resetExternalDrag = () => {
      externalDragDepthRef.current = 0;
      setIsDraggingExternalFiles(false);
    };
    window.addEventListener('dragend', resetExternalDrag);
    window.addEventListener('drop', resetExternalDrag);
    window.addEventListener('blur', resetExternalDrag);
    return () => {
      window.removeEventListener('dragend', resetExternalDrag);
      window.removeEventListener('drop', resetExternalDrag);
      window.removeEventListener('blur', resetExternalDrag);
    };
  }, []);

  // Direct Workspace Clipboard Paste (Ctrl+V: Screenshots/Images, Copied Kaona Annotations across Pages/Tabs, or Plain Text)
  useEffect(() => {
    const anyModalOpen =
      commandPaletteOpen ||
      settingsModalOpen ||
      sigModalOpen ||
      organizerOpen ||
      utilitiesOpen ||
      compareModalOpen ||
      enterpriseModalOpen ||
      smartStudioOpen ||
      shortcutsOpen ||
      bugReportOpen ||
      qrBridgeOpen ||
      lanTransferOpen ||
      batchStudioOpen ||
      aiAuditOpen ||
      officeExportOpen ||
      presentationDecorOpen ||
      autoParapheurOpen ||
      formsSignersOpen ||
      presentationStageOpen ||
      presExportOpen ||
      templateGalleryOpen ||
      autoRedactOpen ||
      printModalOpen ||
      searchableOcrOpen ||
      antiUsurpationOpen ||
      invoiceAccountingOpen ||
      mediaCompressorOpen ||
      Boolean(pendingEncryptedPdf) ||
      Boolean(unsavedPrompt);

    const onPaste = (e: ClipboardEvent) => {
      if (anyModalOpen) return;
      const targetEl = e.target as HTMLElement | null;
      const tag = targetEl?.tagName;
      if (
        tag === 'INPUT' ||
        tag === 'TEXTAREA' ||
        tag === 'SELECT' ||
        Boolean(targetEl?.isContentEditable)
      ) {
        return;
      }

      // Files (copied in the file explorer, several images, a PDF, a screenshot): same path as a
      // drop. A single image over an open document keeps its old meaning below (an annotation).
      const pasted = extractPastedFiles(e.clipboardData);
      const lone = pasted.files.length === 1 && pasted.files[0].type.startsWith('image/');
      if (pasted.files.length > 0 && !(lone && pages.length > 0)) {
        e.preventDefault();
        const dt = new DataTransfer();
        pasted.files.forEach((f) => dt.items.add(f));
        void handleFilesSelected(dt.files, pages.length === 0 ? 'new-tab' : 'merge');
        showToast(
          pasted.skipped > 0 ? t('paste.skipped') : `${t('paste.opened')} (${pasted.files.length})`
        );
        return;
      }

      const items = Array.from(e.clipboardData?.items || []);
      const imgItem = items.find((it) => it.type.startsWith('image/'));
      if (imgItem) {
        const file = imgItem.getAsFile();
        if (file) {
          e.preventDefault();
          if (pages.length === 0) {
            const namedFile = new File(
              [file],
              `Capture-Presse-Papiers-${new Date()
                .toISOString()
                .slice(11, 19)
                .replace(/:/g, '')}.png`,
              { type: file.type || 'image/png' }
            );
            const dt = new DataTransfer();
            dt.items.add(namedFile);
            handleFilesSelected(dt.files, 'new-tab');
            showToast('Image du presse-papiers ouverte comme nouveau PDF !');
            return;
          }

          const reader = new FileReader();
          reader.onload = () => {
            const dataUrl = reader.result as string;
            const probe = new Image();
            probe.onload = () => {
              const curPage = pages[activePageIndex];
              const pageAspect =
                curPage && curPage.height > 0 ? curPage.width / curPage.height : 0.707;
              const imgAspect =
                probe.naturalHeight > 0
                  ? probe.naturalWidth / probe.naturalHeight
                  : 1.4;
              const w = 0.34;
              const h = Math.max(
                0.05,
                Math.min(0.65, (w * pageAspect) / Math.max(0.2, imgAspect))
              );
              const { x: hx, y: hy } = lastHoverNormRef.current;
              placeAnnotationOnActivePage('image', hx, hy, {
                imageDataUrl: dataUrl,
                width: w,
                height: h,
              });
              showToast(
                `Image collée sur la Page ${activePageIndex + 1} (Ctrl+V)`
              );
            };
            probe.src = dataUrl;
          };
          reader.readAsDataURL(file);
          return;
        }
      }

      const plainText = e.clipboardData?.getData('text/plain') || '';
      if (
        copiedAnnotationRef.current &&
        (plainText === '__KAONA_ANNOTATION_CLIP__' || !plainText.trim()) &&
        pages.length > 0
      ) {
        e.preventDefault();
        const curPage = pages[activePageIndex];
        if (!curPage) return;
        pushUndo();
        const srcAnn = copiedAnnotationRef.current.ann;
        const offset = srcAnn.pageId === curPage.id ? 0.025 : 0;
        const nextX = Math.max(0.01, Math.min(1 - srcAnn.width, srcAnn.x + offset));
        const nextY = Math.max(0.01, Math.min(1 - srcAnn.height, srcAnn.y + offset));
        const dx = nextX - srcAnn.x;
        const dy = nextY - srcAnn.y;
        const cloned: PageAnnotation = {
          ...srcAnn,
          id: `ann_paste_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
          pageId: curPage.id,
          x: nextX,
          y: nextY,
          ...(srcAnn.startPoint
            ? {
                startPoint: {
                  x: Math.max(0, Math.min(1, srcAnn.startPoint.x + dx)),
                  y: Math.max(0, Math.min(1, srcAnn.startPoint.y + dy)),
                },
              }
            : {}),
          ...(srcAnn.endPoint
            ? {
                endPoint: {
                  x: Math.max(0, Math.min(1, srcAnn.endPoint.x + dx)),
                  y: Math.max(0, Math.min(1, srcAnn.endPoint.y + dy)),
                },
              }
            : {}),
        };
        setAnnotations((prev) => [...prev, cloned]);
        setSelectedAnnotationId(cloned.id);
        showToast(`Élément collé sur la Page ${activePageIndex + 1}`);
        return;
      }

      const trimmed = plainText.trim();
      if (trimmed && trimmed !== '__KAONA_ANNOTATION_CLIP__' && pages.length > 0) {
        e.preventDefault();
        const lines = trimmed.split(/\r?\n/);
        const longest = Math.max(...lines.map((l) => l.length), 12);
        const w = Math.min(0.68, Math.max(0.22, longest * 0.0085));
        const h = Math.min(0.45, Math.max(0.045, lines.length * 0.032 + 0.015));
        const { x: hx, y: hy } = lastHoverNormRef.current;
        placeAnnotationOnActivePage('text', hx, hy, {
          text: trimmed,
          width: w,
          height: h,
          fontSize: 13,
        });
        showToast(`Texte collé sur la Page ${activePageIndex + 1} (Ctrl+V)`);
      }
    };

    window.addEventListener('paste', onPaste);
    return () => window.removeEventListener('paste', onPaste);
  }, [
    commandPaletteOpen,
    settingsModalOpen,
    sigModalOpen,
    organizerOpen,
    utilitiesOpen,
    compareModalOpen,
    enterpriseModalOpen,
    smartStudioOpen,
    shortcutsOpen,
    bugReportOpen,
    qrBridgeOpen,
    lanTransferOpen,
    batchStudioOpen,
    aiAuditOpen,
    officeExportOpen,
    presentationDecorOpen,
    autoParapheurOpen,
    formsSignersOpen,
    presentationStageOpen,
    presExportOpen,
    templateGalleryOpen,
    autoRedactOpen,
    printModalOpen,
    searchableOcrOpen,
    antiUsurpationOpen,
    invoiceAccountingOpen,
    mediaCompressorOpen,
    pendingEncryptedPdf,
    unsavedPrompt,
    pages,
    activePageIndex,
    handleFilesSelected,
    placeAnnotationOnActivePage,
    pushUndo,
    showToast,
    t,
  ]);

  // Keyboard shortcuts, Spacebar Hand-Pan & Precision Arrow-Key Nudge
  useEffect(() => {
    const anyModalOpen =
      commandPaletteOpen ||
      settingsModalOpen ||
      sigModalOpen ||
      organizerOpen ||
      utilitiesOpen ||
      compareModalOpen ||
      enterpriseModalOpen ||
      smartStudioOpen ||
      shortcutsOpen ||
      bugReportOpen ||
      qrBridgeOpen ||
      lanTransferOpen ||
      batchStudioOpen ||
      aiAuditOpen ||
      officeExportOpen ||
      presentationDecorOpen ||
      autoParapheurOpen ||
      formsSignersOpen ||
      presentationStageOpen ||
      presExportOpen ||
      templateGalleryOpen ||
      autoRedactOpen ||
      printModalOpen ||
      searchableOcrOpen ||
      antiUsurpationOpen ||
      invoiceAccountingOpen ||
      mediaCompressorOpen ||
      Boolean(pendingEncryptedPdf) ||
      Boolean(unsavedPrompt);

    const onKeyDown = (e: KeyboardEvent) => {
      const targetEl = e.target as HTMLElement | null;
      const tag = targetEl?.tagName;
      const isInput =
        tag === 'INPUT' ||
        tag === 'TEXTAREA' ||
        tag === 'SELECT' ||
        Boolean(targetEl?.isContentEditable);

      const mod = e.ctrlKey || e.metaKey;

      // Universal Command Palette (Ctrl+K or F1)
      if ((mod && e.key.toLowerCase() === 'k') || e.key === 'F1') {
        e.preventDefault();
        setCommandPaletteOpen((v) => !v);
        return;
      }

      // Zen Reading Mode (F11) — hides all chrome, sidebars & toolbars
      if (e.key === 'F11' && !anyModalOpen && pages.length > 0) {
        e.preventDefault();
        setZenMode((v) => !v);
        return;
      }

      // Native Print Preview & System Print Studio (Ctrl+P)
      if (mod && e.key.toLowerCase() === 'p') {
        e.preventDefault();
        if (pages.length > 0) {
          handleOpenPrintPreview();
        }
        return;
      }

      if (commandPaletteOpen) return;

      // Open file (Ctrl+O)
      if (mod && e.key.toLowerCase() === 'o') {
        e.preventDefault();
        openFileInputRef.current?.click();
        return;
      }

      // Open Settings (Ctrl+,)
      if (mod && e.key === ',') {
        e.preventDefault();
        setSettingsInitialSection('app');
        setSettingsModalOpen((v) => !v);
        return;
      }

      // Copy native selected PDF text OR selected Kaona annotation (Ctrl+C)
      if (mod && e.key.toLowerCase() === 'c' && !isInput && !anyModalOpen) {
        const selText = window.getSelection()?.toString().trim() || '';
        if (selText.length > 0) {
          // Let native browser copy proceed uninterrupted
          showToast('Texte sélectionné copié dans le presse-papiers (Ctrl+C)');
          return;
        }
        if (selectedAnnotationId) {
          const targetAnn = annotations.find((a) => a.id === selectedAnnotationId);
          if (targetAnn) {
            e.preventDefault();
            copiedAnnotationRef.current = {
              ann: { ...targetAnn },
              copiedAt: Date.now(),
            };
            navigator.clipboard
              ?.writeText('__KAONA_ANNOTATION_CLIP__')
              .catch(() => {});
            showToast(
              'Élément copié — Ctrl+V pour le coller sur n’importe quelle page ou onglet'
            );
            return;
          }
        }
      }

      // Close active tab (Ctrl+W)
      if (mod && e.key.toLowerCase() === 'w' && !anyModalOpen && activeTabId) {
        e.preventDefault();
        handleCloseTab(activeTabId);
        return;
      }

      // Switch tabs (Ctrl+Tab)
      if (e.ctrlKey && e.key === 'Tab' && tabs.length > 1 && !anyModalOpen) {
        e.preventDefault();
        const curIdx = tabs.findIndex((tb) => tb.id === activeTabId);
        const nextIdx = e.shiftKey
          ? (curIdx - 1 + tabs.length) % tabs.length
          : (curIdx + 1) % tabs.length;
        if (tabs[nextIdx]) {
          handleSwitchTab(tabs[nextIdx].id);
        }
        return;
      }

      if (mod && e.key.toLowerCase() === 'f' && pages.length > 0) {
        e.preventDefault();
        setSearchOpen((v) => !v);
      } else if (mod && e.key.toLowerCase() === 't') {
        e.preventDefault();
        openNewTabInputRef.current?.click();
      } else if (mod && e.key.toLowerCase() === 'z') {
        if (!isInput) {
          e.preventDefault();
          if (e.shiftKey) handleRedo();
          else handleUndo();
        }
      } else if (mod && e.key.toLowerCase() === 'y') {
        if (!isInput) {
          e.preventDefault();
          handleRedo();
        }
      } else if (mod && e.key.toLowerCase() === 's') {
        e.preventDefault();
        if (pages.length > 0) {
          if (e.shiftKey) {
            handleSaveAsPdf();
          } else {
            handleSaveInPlaceOrPrompt();
          }
        }
      } else if (mod && (e.key === '=' || e.key === '+') && pages.length > 0) {
        e.preventDefault();
        setZoom((z) => Math.min(2.4, +(z + 0.15).toFixed(2)));
      } else if (mod && e.key === '-' && pages.length > 0) {
        e.preventDefault();
        setZoom((z) => Math.max(0.5, +(z - 0.15).toFixed(2)));
      } else if (mod && e.key === '\\' && pages.length > 0) {
        e.preventDefault();
        setSplitViewOpen((v) => !v);
      } else if (mod && e.key === '0' && pages.length > 0) {
        e.preventDefault();
        handleFitWidth();
      } else if (
        (e.key === 'Delete' || e.key === 'Backspace') &&
        !isInput &&
        !anyModalOpen &&
        selectedAnnotationId
      ) {
        e.preventDefault();
        handleDeleteAnnotation(selectedAnnotationId);
      } else if (mod && e.key.toLowerCase() === 'd' && !isInput && pages.length > 0) {
        e.preventDefault();
        if (selectedAnnotationId) {
          handleDuplicateAnnotation(selectedAnnotationId);
        } else {
          handleClonePage(activePageIndex);
        }
      } else if (e.key === 'Escape' && !isInput && !anyModalOpen) {
        if (contextMenu) {
          setContextMenu(null);
        } else if (proStudiosMenuOpen) {
          setProStudiosMenuOpen(false);
        } else if (themeMenuOpen) {
          setThemeMenuOpen(false);
        } else if (activeTool !== 'select') {
          setActiveTool('select');
        } else if (selectedAnnotationId) {
          setSelectedAnnotationId(null);
        } else if (searchOpen) {
          setSearchOpen(false);
        } else if (zenMode) {
          setZenMode(false);
        }
      } else if (
        e.code === 'Space' &&
        !isInput &&
        !anyModalOpen &&
        !mod &&
        pages.length > 0
      ) {
        e.preventDefault();
        if (!e.repeat) {
          setIsSpacePanning(true);
        }
      } else if (
        !isInput &&
        !anyModalOpen &&
        !mod &&
        !e.altKey &&
        selectedAnnotationId &&
        (e.key === 'ArrowUp' ||
          e.key === 'ArrowDown' ||
          e.key === 'ArrowLeft' ||
          e.key === 'ArrowRight')
      ) {
        e.preventDefault();
        const step = e.shiftKey ? 0.012 : 0.0025;
        const dx =
          e.key === 'ArrowLeft' ? -step : e.key === 'ArrowRight' ? step : 0;
        const dy =
          e.key === 'ArrowUp' ? -step : e.key === 'ArrowDown' ? step : 0;
        const now = Date.now();
        if (now - lastNudgeUndoAtRef.current > 900) {
          pushUndo();
          lastNudgeUndoAtRef.current = now;
        }
        setAnnotations((prev) =>
          prev.map((a) =>
            a.id === selectedAnnotationId
              ? {
                  ...a,
                  x: Math.max(0, Math.min(1 - a.width, a.x + dx)),
                  y: Math.max(0, Math.min(1 - a.height, a.y + dy)),
                }
              : a
          )
        );
      } else if (!isInput && !anyModalOpen && !mod && !e.altKey && pages.length > 0) {
        const lower = e.key.toLowerCase();
        if (e.shiftKey && lower === 's') {
          e.preventDefault();
          setActiveTool((prev) => (prev === 'snippet' ? 'select' : 'snippet'));
          showToast('Tracez un cadre sur la page pour épingler un extrait (Shift+S)');
        } else if (lower === 'v') {
          e.preventDefault();
          setActiveTool('select');
        } else if (lower === 'h') {
          e.preventDefault();
          setActiveTool((prev) => (prev === 'pan' ? 'select' : 'pan'));
        } else if (lower === 't') {
          e.preventDefault();
          setActiveTool((prev) => (prev === 'text' ? 'select' : 'text'));
        } else if (lower === 'e') {
          e.preventDefault();
          setActiveTool((prev) =>
            prev === 'edit-pdf-text' ? 'select' : 'edit-pdf-text'
          );
        } else if (lower === 'b') {
          e.preventDefault();
          setActiveTool((prev) =>
            prev === 'blur-card' ? 'select' : 'blur-card'
          );
        } else if (lower === 'n') {
          e.preventDefault();
          setActiveTool((prev) =>
            prev === 'sticky-note' ? 'select' : 'sticky-note'
          );
        } else if (lower === 'm') {
          e.preventDefault();
          setActiveTool((prev) =>
            prev === 'measure' ? 'select' : 'measure'
          );
        } else if (e.key === '[') {
          e.preventDefault();
          setLeftSidebarCollapsed((v) => !v);
        } else if (e.key === ']') {
          e.preventDefault();
          setRightSidebarCollapsed((v) => !v);
        } else if (e.key === 'F5') {
          e.preventDefault();
          setPresentationStageOpen(true);
        } else if (e.key === '?') {
          e.preventDefault();
          setShortcutsOpen((v) => !v);
        }
      } else if (e.key === 'F5' && !anyModalOpen && pages.length > 0) {
        e.preventDefault();
        setPresentationStageOpen(true);
      } else if (e.key === '?' && !isInput && !anyModalOpen) {
        e.preventDefault();
        setShortcutsOpen((v) => !v);
      }
    };

    const onKeyUp = (e: KeyboardEvent) => {
      if (e.code === 'Space') {
        setIsSpacePanning(false);
        setIsPanningDrag(false);
        panDragRef.current = null;
      }
    };

    const onBlur = () => {
      setIsSpacePanning(false);
      setIsPanningDrag(false);
      panDragRef.current = null;
    };

    window.addEventListener('keydown', onKeyDown);
    window.addEventListener('keyup', onKeyUp);
    window.addEventListener('blur', onBlur);
    return () => {
      window.removeEventListener('keydown', onKeyDown);
      window.removeEventListener('keyup', onKeyUp);
      window.removeEventListener('blur', onBlur);
    };
  }, [
    commandPaletteOpen,
    settingsModalOpen,
    sigModalOpen,
    organizerOpen,
    utilitiesOpen,
    compareModalOpen,
    enterpriseModalOpen,
    smartStudioOpen,
    shortcutsOpen,
    bugReportOpen,
    qrBridgeOpen,
    lanTransferOpen,
    batchStudioOpen,
    aiAuditOpen,
    officeExportOpen,
    presentationDecorOpen,
    autoParapheurOpen,
    formsSignersOpen,
    presentationStageOpen,
    presExportOpen,
    templateGalleryOpen,
    autoRedactOpen,
    printModalOpen,
    searchableOcrOpen,
    antiUsurpationOpen,
    invoiceAccountingOpen,
    mediaCompressorOpen,
    pendingEncryptedPdf,
    unsavedPrompt,
    contextMenu,
    proStudiosMenuOpen,
    zenMode,
    activeTabId,
    tabs,
    pages.length,
    themeMenuOpen,
    activeTool,
    searchOpen,
    annotations,
    handleCloseTab,
    handleSwitchTab,
    handleUndo,
    handleRedo,
    handleSaveInPlaceOrPrompt,
    handleSaveAsPdf,
    handleOpenPrintPreview,
    handleFitWidth,
    handleDeleteAnnotation,
    handleDuplicateAnnotation,
    handleClonePage,
    selectedAnnotationId,
    activePageIndex,
    pushUndo,
    showToast,
  ]);

  const activePage = pages[activePageIndex];
  const activeSourceDoc = activePage
    ? sourceDocs.find((s) => s.id === activePage.sourceDocId)
    : undefined;
  const sourceDocsMap = useMemo(() => {
    const map = new Map<string, LoadedSourceDoc>();
    for (const sd of sourceDocs) {
      map.set(sd.id, sd);
    }
    return map;
  }, [sourceDocs]);
  const annotationsByPage = useMemo(() => {
    const grouped: Record<string, PageAnnotation[]> = {};
    for (const ann of annotations) {
      if (!grouped[ann.pageId]) grouped[ann.pageId] = [];
      grouped[ann.pageId].push(ann);
    }
    return grouped;
  }, [annotations]);
  const activePageAnnotations = activePage
    ? annotations.filter((a) => a.pageId === activePage.id)
    : [];
  const selectedAnnotationObj = useMemo(
    () =>
      selectedAnnotationId
        ? annotations.find((a) => a.id === selectedAnnotationId) || null
        : null,
    [annotations, selectedAnnotationId]
  );

  const compressionBadgeLabel =
    exportSettings.format !== 'pdf'
      ? `${exportSettings.format.toUpperCase()} • ${Math.round(
          exportSettings.imageQuality * 100
        )}%`
      : exportSettings.compressionPreset === 'lossless'
      ? `PDF • ${t('export.preset.lossless')} (300 DPI)`
      : exportSettings.compressionPreset === 'balanced'
      ? `PDF • ${t('export.preset.balanced')} (150 DPI)`
      : exportSettings.compressionPreset === 'compact'
      ? `PDF • ${t('export.preset.compact')} (110 DPI)`
      : `PDF • ${t('export.preset.extreme')} (80 DPI)`;

  const activeToolHintText = useMemo(() => {
    if (isSpacePanning || activeTool === 'pan') return t('hint.pan');
    switch (activeTool) {
      case 'edit-pdf-text':
        return t('hint.editPdfText');
      case 'text':
        return t('hint.text');
      case 'date':
        return t('hint.date');
      case 'checkmark':
        return t('hint.checkmark');
      case 'cross':
        return t('hint.cross');
      case 'whiteout':
        return t('hint.whiteout');
      case 'redact':
        return t('hint.redact');
      case 'rectangle':
        return t('hint.rectangle');
      case 'ellipse':
        return t('hint.ellipse');
      case 'highlight':
        return t('hint.highlight');
      case 'strikethrough':
        return t('hint.strikethrough');
      case 'underline':
        return t('hint.underline');
      case 'sticky-note':
        return t('hint.stickyNote');
      case 'callout':
        return t('hint.callout');
      case 'arrow':
        return t('hint.arrow');
      case 'measure':
        return t('hint.measure');
      case 'freehand':
        return t('hint.freehand');
      case 'magic-eraser':
        return t('hint.magicEraser');
      case 'translate':
        return t('hint.translate');
      case 'crop':
        return t('hint.crop');
      case 'eyedropper':
        return t('hint.eyedropper');
      case 'blur-card':
        return t('hint.blurCard');
      case 'form-field':
        return t('hint.formField');
      case 'snippet':
        return language === 'fr'
          ? 'Tracez un rectangle pour épingler un extrait flottant (Shift+S)'
          : 'Drag a selection box to pin a floating snippet (Shift+S)';
      default:
        return null;
    }
  }, [activeTool, isSpacePanning, t, language]);

  // Unified Tools Catalog (shared between Right Sidebar "All Tools" tab & Ctrl+K Command Palette)
  const toolsCatalog = useMemo(
    () => [
      {
        id: 'anti-usurpation',
        categoryKey: 'tools.cat.security' as const,
        title:
          language === 'fr'
            ? 'Filigrane Officiel Anti-Usurpation & Dossier ≤ 2 Mo'
            : 'Official Anti-ID-Theft Watermark & Dossier ≤ 2 MB',
        desc:
          language === 'fr'
            ? 'Protégez CNI, avis d’impôt et justificatifs en quinconce + guillochis + taille garantie ≤ 2 Mo hors-ligne'
            : 'Offline diagonal staggered anti-usurpation watermark + administrative dossier assembler',
        keywords:
          'filigrane anti usurpation identite cni passeport dossierfacile justificatif 2mo compression',
        icon: ShieldAlert,
        active: antiUsurpationOpen,
        onRun: () => setAntiUsurpationOpen(true),
      },
      {
        id: 'invoice-accounting',
        categoryKey: 'tools.cat.aiData' as const,
        title:
          language === 'fr'
            ? 'Tri Comptable Local & Renommage Factures en Lot'
            : 'Local Invoice Accounting & Smart Batch Renamer',
        desc:
          language === 'fr'
            ? 'Extrait Date, Fournisseur, HT/TVA/TTC, détecte les doublons, renomme vos PDF et exporte CSV / Excel'
            : 'Batch extract Date, Vendor, VAT/Total, flag duplicates, rename PDFs & export CSV/Excel',
        keywords:
          'facture invoice comptabilite accounting renommage rename csv excel xls tva ttc doublon',
        icon: Receipt,
        active: invoiceAccountingOpen,
        onRun: () => setInvoiceAccountingOpen(true),
      },
      {
        id: 'media-compressor',
        categoryKey: 'tools.cat.convert' as const,
        title: t('mediaComp.title'),
        desc: t('mediaComp.desc'),
        keywords:
          'compresser compression photo image video iphone heic mp4 hevc reduire poids taille',
        icon: Minimize2,
        active: mediaCompressorOpen,
        onRun: () => setMediaCompressorOpen(true),
      },
      {
        id: 'pades-pkcs12',
        categoryKey: 'tools.cat.security' as const,
        title:
          language === 'fr'
            ? 'Signature PDF PKCS#7 avec certificat (.p12), sans horodatage'
            : 'PDF PKCS#7 signature with certificate (.p12), no timestamp',
        desc:
          language === 'fr'
            ? 'Signez avec votre certificat .p12/.pfx ou générez un trousseau RSA-2048 X.509 local reconnu par Acrobat'
            : 'Sign PDFs with PKCS#12 (.p12/.pfx) detached CMS /Adobe.PPKLite ByteRange',
        keywords: 'pades pkcs7 pkcs12 p12 pfx certificat x509 acrobat bandeau vert eidas',
        icon: BadgeCheck,
        active: enterpriseModalOpen && enterpriseTab === 'crypto-seal',
        onRun: () => {
          setEnterpriseTab('crypto-seal');
          setEnterpriseModalOpen(true);
        },
      },
      {
        id: 'split-view',
        categoryKey: 'tools.cat.layout' as const,
        title:
          language === 'fr'
            ? 'Vue Scindée Côte-à-Côte (Split View • Ctrl+\\)'
            : 'Side-by-Side Split View (Ctrl+\\)',
        desc:
          language === 'fr'
            ? 'Consultez une annexe du même PDF ou un autre onglet en parallèle avec défilement et zoom indépendants'
            : 'Compare another page of the same PDF or another open tab side by side',
        keywords: 'split view vue scindee cote a cote annexe reference double ecran',
        icon: Columns2,
        active: splitViewOpen,
        onRun: () => setSplitViewOpen((v) => !v),
      },
      {
        id: 'snippet-pin',
        categoryKey: 'tools.cat.aiData' as const,
        title:
          language === 'fr'
            ? 'Captures d’Extrait Épinglables (Shift+S)'
            : 'Pin-able Snippet Capture (Shift+S)',
        desc:
          language === 'fr'
            ? 'Découpez un tableau, article ou montant et gardez-le épinglé en carte flottante (Image HD + OCR)'
            : 'Crop any region and keep it pinned on screen with 1-click image/OCR copy',
        keywords: 'snippet extrait epingle pin capture shift+s',
        icon: Pin,
        active: activeTool === 'snippet',
        onRun: () => setActiveTool((prev) => (prev === 'snippet' ? 'select' : 'snippet')),
      },
      {
        id: 'searchable-ocr',
        categoryKey: 'tools.cat.aiData' as const,
        title:
          language === 'fr'
            ? 'OCR PDF Cherchable Multipage (Couche Texte)'
            : 'Multi-Page Searchable PDF OCR (Vector Text Layer)',
        desc:
          language === 'fr'
            ? 'Rend tout un scan cherchable (Ctrl+F), sélectionnable (Ctrl+C) et compatible surligneur & Auto-RGPD sans altérer le visuel'
            : 'Injects an invisible ISO 32000-1 selectable text layer across scanned PDF pages',
        keywords:
          'ocr searchable cherchable scan multipage text layer couche texte tesseract ctrl+f copy',
        icon: ScanText,
        active: searchableOcrOpen,
        onRun: () => setSearchableOcrOpen(true),
      },
      {
        id: 'print-preview',
        categoryKey: 'tools.cat.layout' as const,
        title: language === 'fr' ? 'Aperçu & Impression (Ctrl+P)' : 'Print Preview & Studio (Ctrl+P)',
        desc:
          language === 'fr'
            ? 'Aperçu WYSIWYG en direct, échelle 100% réelle (Cerfa/étiquettes), Éco-Toner, 2-Up et impression système'
            : 'Live WYSIWYG sheet preview, 100% actual scale, Eco-Toner, 2-Up & native system print',
        keywords: 'print imprimer impression preview apercu ctrl+p 100% scale cerfa eco toner 2up copies',
        icon: Printer,
        active: printModalOpen,
        onRun: () => handleOpenPrintPreview(),
      },
      {
        id: 'template-gallery',
        categoryKey: 'tools.cat.layout' as const,
        title: t('tools.templateGallery'),
        desc: t('tools.templateGalleryDesc'),
        keywords: 'template modele devis quote facture invoice nda contract contrat keynote deck slides a4 16:9 autofill',
        icon: LayoutTemplate,
        active: templateGalleryOpen,
        onRun: () => setTemplateGalleryOpen(true),
      },
      {
        id: 'pptx-video-export',
        categoryKey: 'tools.cat.convert' as const,
        title: t('tools.pptxVideoExport'),
        desc: t('tools.pptxVideoExportDesc'),
        keywords: 'pptx powerpoint keynote video webm mp4 capsule transition ken burns animated export slides voiceover',
        icon: Film,
        active: presExportOpen,
        onRun: () => setPresExportOpen(true),
      },
      {
        id: 'smart-auto-redact',
        categoryKey: 'tools.cat.security' as const,
        title: t('tools.smartAutoRedact'),
        desc: t('tools.smartAutoRedactDesc'),
        keywords: 'auto redact caviardage rgpd gdpr pii email iban phone nir siret tva amount anonymize black out',
        icon: Shield,
        active: autoRedactOpen,
        onRun: () => setAutoRedactOpen(true),
      },
      {
        id: 'keynote-decor',
        categoryKey: 'tools.cat.layout' as const,
        title: t('tools.keynoteDecor'),
        desc: t('tools.keynoteDecorDesc'),
        keywords: 'keynote key pptx apple macos slides decor texture grain blur frosted glass spacing frame',
        icon: Presentation,
        active: presentationDecorOpen || Boolean(presentationDeck),
        onRun: () => setPresentationDecorOpen(true),
      },
      {
        id: 'office-export',
        categoryKey: 'tools.cat.convert' as const,
        title: t('tools.officeExport'),
        desc: t('tools.officeExportDesc'),
        keywords: 'word docx libreoffice odt writer rtf markdown html txt reconstruct export paragraphs tables',
        icon: FileOutput,
        active: officeExportOpen,
        onRun: () => setOfficeExportOpen(true),
      },
      {
        id: 'auto-parapheur',
        categoryKey: 'tools.cat.layout' as const,
        title: t('tools.autoParapheur'),
        desc: t('tools.autoParapheurDesc'),
        keywords: 'paraphe initials dater stamp contract all pages signature legal lu et approuve',
        icon: Stamp,
        active: autoParapheurOpen,
        onRun: () => setAutoParapheurOpen(true),
      },
      {
        id: 'acroform-builder',
        categoryKey: 'tools.cat.layout' as const,
        title: t('tools.acroformBuilder'),
        desc: t('tools.acroformBuilderDesc'),
        keywords: 'acroform form builder create interactive fillable field checkbox dropdown text signature',
        icon: FormInput,
        active: formsSignersOpen && formsSignersTab === 'acroform',
        onRun: () => {
          setFormsSignersTab('acroform');
          setFormsSignersOpen(true);
        },
      },
      {
        id: 'multi-signer',
        categoryKey: 'tools.cat.security' as const,
        title: t('tools.multiSigner'),
        desc: t('tools.multiSignerDesc'),
        keywords: 'multi signer signataires consolidate merge signed copies sha256 sign here callout',
        icon: Users,
        active: formsSignersOpen && formsSignersTab !== 'acroform',
        onRun: () => {
          setFormsSignersTab('multi-signer');
          setFormsSignersOpen(true);
        },
      },
      {
        id: 'presentation-stage',
        categoryKey: 'tools.cat.layout' as const,
        title: t('tools.presentationStage'),
        desc: t('tools.presentationStageDesc'),
        keywords: 'presentation f5 laser pointer spotlight focus meeting whiteboard fullscreen stage',
        icon: Presentation,
        active: presentationStageOpen,
        onRun: () => setPresentationStageOpen(true),
      },
      {
        id: 'batch-studio',
        categoryKey: 'tools.cat.convert' as const,
        title: t('tools.batchStudio'),
        desc: t('tools.batchStudioDesc'),
        keywords: 'batch lot multi files bulk compress watermark bates convert merge zip folder',
        icon: Layers,
        active: batchStudioOpen,
        onRun: () => setBatchStudioOpen(true),
      },
      ...(hasQrBridge
        ? [
          {
            id: 'qr-bridge',
            categoryKey: 'tools.cat.convert' as const,
            title: t('tools.qrBridge'),
            desc: t('tools.qrBridgeDesc'),
            keywords: 'qr bridge smartphone mobile wifi signature scan camera remote lan',
            icon: Wifi,
            active: qrBridgeOpen,
            onRun: () => setQrBridgeOpen(true),
          },
          ]
        : []),
      ...(hasLanTransfer
        ? [
          {
            id: 'lan-transfer',
            categoryKey: 'tools.cat.convert' as const,
            title: t('tools.lanTransfer'),
            desc: t('tools.lanTransferDesc'),
            keywords: 'lan send transfer localsend airdrop wifi folder envoi dossier appairer pair',
            icon: Wifi,
            active: lanTransferOpen,
            onRun: () => setLanTransferOpen(true),
          },
          ]
        : []),
      {
        id: 'scan-a4',
        categoryKey: 'tools.cat.convert' as const,
        title: t('tools.scanA4'),
        desc: t('tools.scanA4Desc'),
        keywords: 'scan photo smartphone a4 perspective contrast camera',
        icon: Smartphone,
        active: false,
        onRun: () => {
          setSmartStudioTab('smartphone-scan');
          setSmartStudioOpen(true);
        },
      },
      {
        id: 'id-card',
        categoryKey: 'tools.cat.convert' as const,
        title: t('tools.idCard'),
        desc: t('tools.idCardDesc'),
        keywords: 'id card passport cni recto verso identity',
        icon: IdCard,
        active: false,
        onRun: () => {
          setSmartStudioTab('recto-verso');
          setSmartStudioOpen(true);
        },
      },
      {
        id: 'markdown-studio',
        categoryKey: 'tools.cat.convert' as const,
        title: t('tools.markdown'),
        desc: t('tools.markdownDesc'),
        keywords: 'markdown md txt reader convert theme',
        icon: FileCode2,
        active: Boolean(markdownSource),
        onRun: () => {
          setUtilityTab('ocr-md');
          setUtilitiesOpen(true);
        },
      },
      {
        id: 'images-to-pdf',
        categoryKey: 'tools.cat.convert' as const,
        title: t('tools.imagesToPdf'),
        desc: t('tools.imagesToPdfDesc'),
        keywords: 'images png jpg webp convert extract',
        icon: ArrowLeftRight,
        active: false,
        onRun: () => {
          setUtilityTab('converter');
          setUtilitiesOpen(true);
        },
      },
      {
        id: 'smart-split',
        categoryKey: 'tools.cat.convert' as const,
        title: t('tools.split'),
        desc: t('tools.splitDesc'),
        keywords: 'split cut chapters size extract eco ink',
        icon: Scissors,
        active: exportSettings.colorFilter === 'eco-ink',
        onRun: () => {
          setSmartStudioTab('smart-split');
          setSmartStudioOpen(true);
        },
      },
      {
        id: 'magic-clean',
        categoryKey: 'tools.cat.convert' as const,
        title: t('tools.magicClean'),
        desc: t('tools.magicCleanDesc'),
        keywords: 'magic wand deskew straighten contrast paper scan bw',
        icon: Wand2,
        active: magic.enabled,
        onRun: () => {
          setUtilityTab('magic-scan');
          setUtilitiesOpen(true);
        },
      },
      {
        id: 'ai-audit',
        categoryKey: 'tools.cat.aiData' as const,
        title: t('tools.aiAudit'),
        desc: t('tools.aiAuditDesc'),
        keywords: 'ai audit fact check summary synthesis math invoice vat date siret iban ollama llm',
        icon: Cpu,
        active: aiAuditOpen,
        onRun: () => setAiAuditOpen(true),
      },
      {
        id: 'ocr',
        categoryKey: 'tools.cat.aiData' as const,
        title: t('tools.ocr'),
        desc: t('tools.ocrDesc'),
        keywords: 'ocr text recognition scan copy',
        icon: ScanText,
        active: false,
        onRun: () => {
          setUtilityTab('ocr-md');
          setUtilitiesOpen(true);
        },
      },
      {
        id: 'tables-csv',
        categoryKey: 'tools.cat.aiData' as const,
        title: t('tools.tables'),
        desc: t('tools.tablesDesc'),
        keywords: 'table excel csv tsv spreadsheet data',
        icon: Table,
        active: false,
        onRun: () => {
          setSmartStudioTab('tables');
          setSmartStudioOpen(true);
        },
      },
      {
        id: 'facturx',
        categoryKey: 'tools.cat.aiData' as const,
        title: t('tools.facturx'),
        desc: t('tools.facturxDesc'),
        keywords: 'facturx invoice xml attachments embedded images hd',
        icon: Receipt,
        active: false,
        onRun: () => {
          setSmartStudioTab('facturx-files');
          setSmartStudioOpen(true);
        },
      },
      {
        id: 'compare',
        categoryKey: 'tools.cat.aiData' as const,
        title: t('tools.compare'),
        desc: t('tools.compareDesc'),
        keywords: 'compare diff ab side by side overlay',
        icon: SplitSquareHorizontal,
        active: false,
        onRun: () => setCompareModalOpen(true),
      },
      {
        id: 'translate-page',
        categoryKey: 'tools.cat.aiData' as const,
        title: t('tools.translatePage'),
        desc: t('tools.translatePageDesc'),
        keywords: 'translate language page paragraph bilingual',
        icon: Languages,
        active: activeTool === 'translate',
        onRun: () => {
          if (pages.length > 0) {
            setActiveTool('translate');
          }
        },
      },
      {
        id: 'fonts-colors',
        categoryKey: 'tools.cat.aiData' as const,
        title: t('tool.eyedropper'),
        desc: t('hint.eyedropper'),
        keywords: 'font family color hex rgb cmyk eyedropper pipette',
        icon: Pipette,
        active: activeTool === 'eyedropper',
        onRun: () => {
          setSmartStudioTab('fonts-colors');
          setSmartStudioOpen(true);
        },
      },
      {
        id: 'crypto-seal',
        categoryKey: 'tools.cat.security' as const,
        title: t('tools.cryptoSeal'),
        desc: t('tools.cryptoSealDesc'),
        keywords: 'pades eidas sha256 crypto seal certificate verify signature',
        icon: ShieldCheck,
        active: Boolean(signatureVerification?.isSigned || cryptoSeal.enabled),
        onRun: () => {
          setEnterpriseTab('crypto-seal');
          setEnterpriseModalOpen(true);
        },
      },
      {
        id: 'password-encrypt',
        categoryKey: 'tools.cat.security' as const,
        title: t('tools.password'),
        desc: t('tools.passwordDesc'),
        keywords: 'password lock unlock encrypt decrypt security permissions rc4',
        icon: Lock,
        active: Boolean(exportSettings.passwordProtected),
        onRun: () => {
          setUtilityTab('security');
          setUtilitiesOpen(true);
        },
      },
      {
        id: 'sanitize-repair',
        categoryKey: 'tools.cat.security' as const,
        title: t('tools.sanitize'),
        desc: t('tools.sanitizeDesc'),
        keywords: 'sanitize anti tracking privacy metadata repair xref',
        icon: Shield,
        active: Boolean(exportSettings.sanitizeAntiTracking),
        onRun: () => {
          setUtilityTab('security');
          setUtilitiesOpen(true);
        },
      },
      {
        id: 'forms',
        categoryKey: 'tools.cat.layout' as const,
        title: t('tools.forms'),
        desc: t('tools.formsDesc'),
        keywords: 'form acroform cerfa fillable interactive fields',
        icon: FileSpreadsheet,
        active: formFields.length > 0,
        onRun: () => {
          setEnterpriseTab('forms');
          setEnterpriseModalOpen(true);
        },
      },
      {
        id: 'bates',
        categoryKey: 'tools.cat.layout' as const,
        title: t('tools.bates'),
        desc: t('tools.batesDesc'),
        keywords: 'bates legal header footer numbering piece',
        icon: Scale,
        active: Boolean(legalBates.enabled || legalBates.batesEnabled),
        onRun: () => {
          setEnterpriseTab('legal-bates');
          setEnterpriseModalOpen(true);
        },
      },
      {
        id: 'nup-booklet',
        categoryKey: 'tools.cat.layout' as const,
        title: t('tools.nupBooklet'),
        desc: t('tools.nupBookletDesc'),
        keywords: '2up 4up booklet print grid layout',
        icon: LayoutGrid,
        active: false,
        onRun: () => {
          setUtilityTab('converter');
          setUtilitiesOpen(true);
        },
      },
      {
        id: 'watermark',
        categoryKey: 'tools.cat.layout' as const,
        title: t('tools.watermark'),
        desc: t('tools.watermarkDesc'),
        keywords: 'watermark confidential diagonal stamp text',
        icon: Droplets,
        active: watermark.enabled,
        onRun: () => {
          setUtilityTab('watermark');
          setUtilitiesOpen(true);
        },
      },
      {
        id: 'qrcode',
        categoryKey: 'tools.cat.layout' as const,
        title: t('tools.qrCode'),
        desc: t('tools.qrCodeDesc'),
        keywords: 'qr code barcode url link wifi',
        icon: QrCode,
        active: false,
        onRun: () => {
          setUtilityTab('qrcode');
          setUtilitiesOpen(true);
        },
      },
    ],
    [
      t,
      language,
      printModalOpen,
      handleOpenPrintPreview,
      markdownSource,
      exportSettings.colorFilter,
      exportSettings.passwordProtected,
      exportSettings.sanitizeAntiTracking,
      magic.enabled,
      activeTool,
      pages.length,
      signatureVerification?.isSigned,
      cryptoSeal.enabled,
      formFields.length,
      legalBates.enabled,
      legalBates.batesEnabled,
      watermark.enabled,
      batchStudioOpen,
      qrBridgeOpen,
      lanTransferOpen,
      hasLanTransfer,
      aiAuditOpen,
      presentationDecorOpen,
      presentationDeck,
      officeExportOpen,
      autoParapheurOpen,
      formsSignersOpen,
      formsSignersTab,
      presentationStageOpen,
      templateGalleryOpen,
      presExportOpen,
      autoRedactOpen,
      searchableOcrOpen,
    ]
  );

  // Command Palette Actions (Ctrl+K)
  const commandPaletteActions = useMemo<CommandPaletteAction[]>(() => {
    const hasDoc = pages.length > 0;
    const list: CommandPaletteAction[] = [
      {
        id: 'view-zen-mode',
        title:
          language === 'fr'
            ? zenMode
              ? 'Quitter le Mode Lecture Zen'
              : 'Mode Lecture Zen (Plein espace sans barres)'
            : zenMode
            ? 'Exit Zen Reading Mode'
            : 'Zen Reading Mode (Distraction-free)',
        subtitle:
          language === 'fr'
            ? 'Masque les panneaux et barres pour lire PDF, EPUB, FB2 et CBZ confortablement'
            : 'Hides sidebars & toolbars for distraction-free reading',
        category: t('tool.group.navigate'),
        keywords: 'zen reading lecture plein ecran distraction free epub book f11',
        shortcut: 'F11',
        icon: BookMarked,
        disabled: !hasDoc,
        onExecute: () => setZenMode((v) => !v),
      },
      {
        id: 'view-two-page-spread',
        title:
          language === 'fr'
            ? spreadTwoPageMode
              ? 'Revenir en Vue 1 Page par rangée'
              : 'Vue Double Page Côte à Côte (Mode Livre)'
            : spreadTwoPageMode
            ? 'Switch to Single-Page Row View'
            : 'Two-Page Side-by-Side Book Spread',
        subtitle:
          language === 'fr'
            ? 'Affiche 2 pages côte à côte avec couverture isolée en Page 1'
            : 'Displays 2 pages side-by-side with solo cover page option',
        category: t('tool.group.navigate'),
        keywords: 'spread double page two 2 côte à côte livre book magazine cbz epub',
        icon: Columns2,
        disabled: !hasDoc || pages.length < 2,
        onExecute: () => setSpreadTwoPageMode((v) => !v),
      },
      {
        id: 'view-toggle-sidebars',
        title:
          language === 'fr'
            ? 'Plier / Déplier les panneaux latéraux'
            : 'Collapse / Expand Sidebars',
        subtitle:
          language === 'fr'
            ? 'Raccourcis [ (gauche) et ] (droite) pour gagner 572 px de largeur'
            : 'Shortcuts [ (left) and ] (right) to reclaim screen width',
        category: t('tool.group.navigate'),
        keywords: 'sidebar panel collapse hide toggle plier masquer barres [ ]',
        shortcut: '[ / ]',
        icon: PanelLeftClose,
        disabled: !hasDoc,
        onExecute: () => {
          const bothHidden = leftSidebarCollapsed && rightSidebarCollapsed;
          setLeftSidebarCollapsed(!bothHidden);
          setRightSidebarCollapsed(!bothHidden);
        },
      },
      {
        id: 'file-open',
        title: t('welcome.openFile'),
        subtitle: t('welcome.openFileDesc'),
        category: t('sidebar.open'),
        keywords: 'open file pdf docx odt xlsx csv html md image import',
        shortcut: 'Ctrl+O',
        icon: FolderOpen,
        onExecute: () => openFileInputRef.current?.click(),
      },
      {
        id: 'file-new-blank',
        title: t('welcome.newBlank'),
        subtitle: t('welcome.newBlankDesc'),
        category: t('sidebar.open'),
        keywords: 'blank new page a4 create',
        icon: FilePlus2,
        onExecute: () => handleCreateBlankTab(),
      },
      {
        id: 'file-merge',
        title: t('welcome.merge'),
        subtitle: t('welcome.mergeDesc'),
        category: t('sidebar.open'),
        keywords: 'merge combine join append pdf',
        icon: Layers,
        onExecute: () => mergeFileInputRef.current?.click(),
      },
      {
        id: 'file-demo',
        title: t('welcome.demoContract'),
        subtitle: t('welcome.demoContractDesc'),
        category: t('sidebar.open'),
        keywords: 'demo sample contract test',
        icon: Sparkles,
        onExecute: () => handleLoadSampleContract(),
      },
      {
        id: 'file-save-direct',
        title:
          language === 'fr'
            ? 'Enregistrer le fichier PDF (sur place)'
            : 'Save PDF File (in place)',
        subtitle:
          activeOriginFilePath ||
          (language === 'fr'
            ? 'Écrase directement le fichier ouvert ou demande l’emplacement'
            : 'Saves directly over opened file or prompts once'),
        category: t('inspector.tab.export'),
        keywords: 'save enregistrer direct inplace ctrl+s disk',
        shortcut: 'Ctrl+S',
        icon: Save,
        disabled: !hasDoc,
        onExecute: () => handleSaveInPlaceOrPrompt(),
      },
      {
        id: 'file-save-as',
        title:
          language === 'fr'
            ? 'Enregistrer sous… / Exporter'
            : 'Save As… / Export',
        subtitle: compressionBadgeLabel,
        category: t('inspector.tab.export'),
        keywords: 'save as export download pdf png jpg webp',
        shortcut: 'Ctrl+Shift+S',
        icon: Download,
        disabled: !hasDoc,
        onExecute: () => handleSaveAsPdf(),
      },
      {
        id: 'file-print',
        title:
          language === 'fr'
            ? 'Aperçu & Impression système…'
            : 'Print Preview & System Print…',
        subtitle:
          language === 'fr'
            ? 'Aperçu WYSIWYG, échelle 100% Cerfa, Éco-Toner, 2-Up'
            : 'WYSIWYG preview, 100% scale, Eco-Toner, 2-Up',
        category: t('inspector.tab.export'),
        keywords: 'print imprimer impression preview ctrl+p',
        shortcut: 'Ctrl+P',
        icon: Printer,
        disabled: !hasDoc,
        onExecute: () => handleOpenPrintPreview(),
      },
      {
        id: 'tool-sign',
        title: t('tool.signature'),
        subtitle: t('inspector.signatures'),
        category: t('tool.group.signFill'),
        keywords: 'sign signature handwritten initials',
        icon: PenTool,
        disabled: !hasDoc,
        onExecute: () => {
          setSigModalCategory('signature');
          setSigModalOpen(true);
        },
      },
      {
        id: 'tool-edit-pdf-text',
        title: t('tool.editPdfText'),
        subtitle: t('hint.editPdfText'),
        category: t('tool.group.signFill'),
        keywords: 'edit modify replace native pdf text inline word line',
        shortcut: 'E',
        icon: FilePenLine,
        disabled: !hasDoc,
        onExecute: () => setActiveTool('edit-pdf-text'),
      },
      {
        id: 'tool-text',
        title: t('tool.text'),
        subtitle: t('hint.text'),
        category: t('tool.group.signFill'),
        keywords: 'text write type box fill',
        shortcut: 'T',
        icon: Type,
        disabled: !hasDoc,
        onExecute: () => setActiveTool('text'),
      },
      {
        id: 'tool-pan',
        title: t('tool.pan'),
        subtitle: t('hint.pan'),
        category: t('tool.group.navigate'),
        keywords: 'pan hand move drag scroll space',
        shortcut: 'H',
        icon: Hand,
        disabled: !hasDoc,
        onExecute: () => setActiveTool('pan'),
      },
      {
        id: 'tool-highlight',
        title: t('tool.highlight'),
        subtitle: t('hint.highlight'),
        category: t('tool.group.annotate'),
        keywords: 'highlight marker yellow snap',
        icon: Highlighter,
        disabled: !hasDoc,
        onExecute: () => setActiveTool('highlight'),
      },
      {
        id: 'tool-whiteout',
        title: t('tool.whiteout'),
        subtitle: t('hint.whiteout'),
        category: t('tool.group.annotate'),
        keywords: 'whiteout cover erase mask',
        icon: Eraser,
        disabled: !hasDoc,
        onExecute: () => setActiveTool('whiteout'),
      },
      {
        id: 'tool-magic-eraser',
        title: t('tool.magicEraser'),
        subtitle: t('hint.magicEraser'),
        category: t('tool.group.annotate'),
        keywords: 'magic eraser chameleon stamp ink remove',
        icon: Sparkles,
        disabled: !hasDoc,
        onExecute: () => setActiveTool('magic-eraser'),
      },
      {
        id: 'tool-blur-card',
        title: t('tool.blurCard'),
        subtitle: t('hint.blurCard'),
        category: t('tool.group.annotate'),
        keywords: 'blur frosted glass card decor texture',
        shortcut: 'B',
        icon: Layers,
        disabled: !hasDoc,
        onExecute: () => setActiveTool('blur-card'),
      },
      {
        id: 'tool-form-field',
        title: t('tool.formField'),
        subtitle: t('hint.formField'),
        category: t('tool.group.signFill'),
        keywords: 'form field acroform fillable interactive input checkbox dropdown',
        icon: FormInput,
        disabled: !hasDoc,
        onExecute: () => setActiveTool('form-field'),
      },
      {
        id: 'tool-sticky-note',
        title: t('tool.stickyNote'),
        subtitle: t('hint.stickyNote'),
        category: t('tool.group.annotate'),
        keywords: 'sticky note comment thread review reply pin post-it',
        shortcut: 'N',
        icon: MessageSquare,
        disabled: !hasDoc,
        onExecute: () => setActiveTool('sticky-note'),
      },
      {
        id: 'tool-strikethrough',
        title: t('tool.strikethrough'),
        subtitle: t('hint.strikethrough'),
        category: t('tool.group.annotate'),
        keywords: 'strikethrough barrer rayer delete text review',
        icon: Strikethrough,
        disabled: !hasDoc,
        onExecute: () => setActiveTool('strikethrough'),
      },
      {
        id: 'tool-underline',
        title: t('tool.underline'),
        subtitle: t('hint.underline'),
        category: t('tool.group.annotate'),
        keywords: 'underline souligner text line',
        icon: UnderlineIcon,
        disabled: !hasDoc,
        onExecute: () => setActiveTool('underline'),
      },
      {
        id: 'tool-arrow',
        title: t('tool.arrow'),
        subtitle: t('hint.arrow'),
        category: t('tool.group.annotate'),
        keywords: 'arrow fleche pointer vector',
        icon: MoveUpRight,
        disabled: !hasDoc,
        onExecute: () => setActiveTool('arrow'),
      },
      {
        id: 'tool-callout',
        title: t('tool.callout'),
        subtitle: t('hint.callout'),
        category: t('tool.group.annotate'),
        keywords: 'callout legende bulle flechee pointer box',
        icon: MessageSquarePlus,
        disabled: !hasDoc,
        onExecute: () => setActiveTool('callout'),
      },
      {
        id: 'tool-ellipse',
        title: t('tool.ellipse'),
        subtitle: t('hint.ellipse'),
        category: t('tool.group.annotate'),
        keywords: 'ellipse circle cercle entourer shape',
        icon: Circle,
        disabled: !hasDoc,
        onExecute: () => setActiveTool('ellipse'),
      },
      {
        id: 'tool-measure',
        title: t('tool.measure'),
        subtitle: t('hint.measure'),
        category: t('tool.group.inspect'),
        keywords: 'measure ruler regle distance mm cm m scale echelle',
        shortcut: 'M',
        icon: Ruler,
        disabled: !hasDoc,
        onExecute: () => setActiveTool('measure'),
      },
      {
        id: 'tool-redact',
        title: t('tool.redact'),
        subtitle: t('hint.redact'),
        category: t('tool.group.annotate'),
        keywords: 'redact black out rgpd gdpr confidential',
        icon: Shield,
        disabled: !hasDoc,
        onExecute: () => setActiveTool('redact'),
      },
      {
        id: 'tool-crop',
        title: t('tool.crop'),
        subtitle: t('hint.crop'),
        category: t('tool.group.inspect'),
        keywords: 'crop trim margins page',
        icon: Crop,
        disabled: !hasDoc,
        onExecute: () => setActiveTool('crop'),
      },
      {
        id: 'view-organizer',
        title: t('sidebar.grid'),
        subtitle: 'Reorder, split, clone or rotate pages visually',
        category: t('tool.group.navigate'),
        keywords: 'grid organizer pages sort reorder split',
        icon: LayoutGrid,
        disabled: !hasDoc,
        onExecute: () => setOrganizerOpen(true),
      },
      {
        id: 'view-fit-width',
        title: t('view.fitWidth'),
        category: t('tool.group.navigate'),
        keywords: 'zoom fit width 100%',
        shortcut: 'Ctrl+0',
        icon: Maximize2,
        disabled: !hasDoc,
        onExecute: () => handleFitWidth(),
      },
      {
        id: 'view-search',
        title: t('tool.search'),
        category: t('tool.group.inspect'),
        keywords: 'search find text rgpd email iban',
        shortcut: 'Ctrl+F',
        icon: Search,
        disabled: !hasDoc,
        onExecute: () => setSearchOpen(true),
      },
      {
        id: 'view-voice',
        title: t('app.voiceReader'),
        category: t('tool.group.inspect'),
        keywords: 'voice audio read aloud tts',
        icon: Volume2,
        disabled: !hasDoc,
        onExecute: () => setVoiceReaderOpen((v) => !v),
      },
      ...toolsCatalog.map((tc) => ({
        id: `cat-${tc.id}`,
        title: tc.title,
        subtitle: tc.desc,
        category: t(tc.categoryKey),
        keywords: tc.keywords,
        icon: tc.icon,
        onExecute: tc.onRun,
      })),
      {
        id: 'app-report-bug',
        title: t('app.reportBug'),
        subtitle: t('bugReport.subtitle'),
        category: t('app.settings'),
        keywords: 'bug report feedback issue crash kaonaia alert',
        icon: Bug,
        onExecute: () => setBugReportOpen(true),
      },
      {
        id: 'app-settings',
        title: t('app.settings'),
        subtitle: t('settings.subtitle'),
        category: t('app.settings'),
        keywords: 'settings preferences compression theme update',
        shortcut: 'Ctrl+,',
        icon: Sliders,
        onExecute: () => {
          setSettingsInitialSection('app');
          setSettingsModalOpen(true);
        },
      },
      {
        id: 'app-language',
        title: t('settings.languageTitle'),
        subtitle: `${getLanguageMeta(language).nativeName} (${language.toUpperCase()})`,
        category: t('app.settings'),
        keywords: 'language langue idioma sprache lingua english francais',
        icon: Globe,
        onExecute: () => {
          setSettingsInitialSection('app');
          setSettingsModalOpen(true);
        },
      },
      {
        id: 'nav-home',
        title: shellString(language, 'home'),
        category: shellString(language, 'groupLibrary'),
        keywords: 'home accueil tools outils',
        icon: House,
        onExecute: () => selectLibraryPane('tools'),
      },
      ...(hasDesktopLibrary
        ? [
            {
              id: 'nav-files',
              title: libraryString(language, 'tabFiles'),
              category: shellString(language, 'groupLibrary'),
              keywords: 'files fichiers explorer explorateur library bibliotheque',
              icon: FolderOpen,
              onExecute: () => selectLibraryPane('files'),
            },
          ]
        : []),
      {
        id: 'tool-scan-a4',
        title: t('welcome.scanA4'),
        category: shellString(language, 'groupTools'),
        keywords: 'scan phone smartphone a4 camera',
        icon: ScanText,
        onExecute: () => {
          setSmartStudioTab('smartphone-scan');
          setSmartStudioOpen(true);
        },
      },
      {
        id: 'tool-anti-usurpation',
        title: t('welcome.idWatermark'),
        category: shellString(language, 'groupTools'),
        keywords: 'watermark filigrane identity id usurpation',
        icon: ShieldAlert,
        onExecute: () => setAntiUsurpationOpen(true),
      },
      {
        id: 'tool-media-compress',
        title: t('mediaComp.shortTitle'),
        category: shellString(language, 'groupTools'),
        keywords: 'compress compresser media image photo video',
        icon: Minimize2,
        onExecute: () => setMediaCompressorOpen(true),
      },
      ...(hasDesktopLibrary
        ? [
            { id: 'clean-disk-map', title: diskString(language, 'button'), icon: PieChart, keywords: 'disk map espace taille space usage', onExecute: () => launchCleanup('disk') },
            { id: 'clean-duplicates', title: dupString(language, 'button'), icon: Copy, keywords: 'duplicates doublons', onExecute: () => launchCleanup('duplicates') },
            { id: 'clean-free-space', title: cleanupString(language, 'button'), icon: Sparkles, keywords: 'free space cleanup temp cache nettoyage', onExecute: () => launchCleanup('free') },
          ].map((c) => ({ ...c, category: shellString(language, 'groupCleanup') }))
        : []),
      ...SUPPORTED_LANGUAGES.map((langItem) => ({
        id: `set-lang-${langItem.code}`,
        title: `${langItem.nativeName} — ${langItem.englishName}`,
        subtitle: t('settings.languageTitle'),
        category: t('settings.languageTitle'),
        keywords: `language translate ui ${langItem.code} ${langItem.nativeName} ${langItem.englishName}`,
        icon: Globe,
        onExecute: () => {
          setLanguagePreference(langItem.code);
          showToast(`${langItem.nativeName} (${langItem.isoBadge})`);
        },
      })),
    ];
    return list;
  }, [
    pages.length,
    t,
    compressionBadgeLabel,
    toolsCatalog,
    language,
    activeOriginFilePath,
    handleCreateBlankTab,
    selectLibraryPane,
    launchCleanup,
    hasDesktopLibrary,
    handleLoadSampleContract,
    handleSaveInPlaceOrPrompt,
    handleSaveAsPdf,
    handleOpenPrintPreview,
    handleFitWidth,
    setLanguagePreference,
    showToast,
    zenMode,
    spreadTwoPageMode,
    leftSidebarCollapsed,
    rightSidebarCollapsed,
  ]);

  // The command list the shortcut host reads (ids, titles, built-in shortcuts, what to run).
  useEffect(() => {
    setShortcutCatalog(
      commandPaletteActions.map((a) => ({
        id: a.id,
        title: a.title,
        category: a.category,
        shortcut: a.shortcut,
        disabled: a.disabled,
        run: a.onExecute,
      }))
    );
  }, [commandPaletteActions]);

  const filteredToolsCatalog = useMemo(() => {
    const q = toolsFilterQuery.trim().toLowerCase();
    if (!q) return toolsCatalog;
    return toolsCatalog.filter((item) =>
      `${item.title} ${item.desc} ${item.keywords}`.toLowerCase().includes(q)
    );
  }, [toolsCatalog, toolsFilterQuery]);

  return (
    <div
      onDragEnter={(e) => {
        if (
          e.dataTransfer.types.includes('application/x-kaona-signature') ||
          e.dataTransfer.types.includes('application/x-kaona-autofill')
        ) {
          return;
        }
        if (e.dataTransfer.types.includes('Files')) {
          e.preventDefault();
          externalDragDepthRef.current += 1;
          setIsDraggingExternalFiles(true);
        }
      }}
      onDragOver={(e) => {
        // Ignore internal signature/autofill drag-and-drop! Only show external file dropzone for real OS files.
        if (
          e.dataTransfer.types.includes('application/x-kaona-signature') ||
          e.dataTransfer.types.includes('application/x-kaona-autofill')
        ) {
          return;
        }
        if (e.dataTransfer.types.includes('Files')) {
          e.preventDefault();
        }
      }}
      onDragLeave={(e) => {
        if (
          e.dataTransfer.types.includes('application/x-kaona-signature') ||
          e.dataTransfer.types.includes('application/x-kaona-autofill')
        ) {
          return;
        }
        externalDragDepthRef.current = Math.max(0, externalDragDepthRef.current - 1);
        if (externalDragDepthRef.current === 0) {
          setIsDraggingExternalFiles(false);
        }
      }}
      onDrop={(e) => {
        if (
          e.dataTransfer.types.includes('application/x-kaona-signature') ||
          e.dataTransfer.types.includes('application/x-kaona-autofill')
        ) {
          return;
        }
        e.preventDefault();
        externalDragDepthRef.current = 0;
        setIsDraggingExternalFiles(false);
        if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
          handleFilesSelected(e.dataTransfer.files, 'replace');
        }
      }}
      className={`k-app-shell relative flex flex-col w-screen overflow-hidden select-none${
        desktopShell ? ' k-app-shell--desk' : ''
      }`}
    >
      {/* Optional Zero-Banding TPDF Ambient Backdrop (disabled by default in 'solid' mode) */}
      {appearancePrefs.backgroundMode !== 'solid' && ambientDataUrl && (
        <div
          className={`k-ambient-backdrop ${
            appearancePrefs.backgroundMode === 'ambient-calm'
              ? 'k-ambient-backdrop--calm'
              : ''
          }`}
          aria-hidden="true"
        >
          <img src={ambientDataUrl} alt="" className="k-ambient-backdrop__img" />
        </div>
      )}

      {roundWindow && <WindowResizeHandles />}

      {/* TOP-RIGHT FRAMELESS KAONA WINDOW BAR (.k-winbar — Desktop & Browser Extension) */}
      <div
        className="k-winbar"
        onDoubleClick={() => window.kaonaDesktop?.toggleMaximizeWindow()}
      >
        <div
          className={`k-winbar__title ${
            activeBrowserSourceUrl && pages.length > 0 ? 'k-winbar__title--interactive' : ''
          }`}
        >
          {activeBrowserSourceUrl && pages.length > 0 ? (
            <div className="relative">
              {(() => {
                const srcInfo = formatCompactWebSourceLabel(activeBrowserSourceUrl);
                return (
                  <button
                    type="button"
                    onClick={() => setBrowserSourceMenuOpen((v) => !v)}
                    className="inline-flex items-center gap-1.5 rounded-full bg-white/[0.06] hover:bg-white/[0.11] border border-white/12 px-2.5 py-0.5 text-[11px] text-[var(--k-fg)] transition cursor-pointer"
                    title={activeBrowserSourceUrl}
                  >
                    <Globe className="h-3 w-3 text-[var(--k-accent)] shrink-0" />
                    <span className="text-[var(--k-muted)] truncate max-w-[160px]">
                      {srcInfo.host}
                    </span>
                    <span className="opacity-40">/</span>
                    <span className="font-medium text-white truncate max-w-[180px]">
                      {srcInfo.shortPath}
                    </span>
                    <ChevronDown className="h-3 w-3 opacity-60 shrink-0" />
                  </button>
                );
              })()}

              {browserSourceMenuOpen && (
                <>
                  <div
                    className="fixed inset-0 z-[85]"
                    onClick={() => setBrowserSourceMenuOpen(false)}
                  />
                  <div className="k-glass-modal k-menu absolute left-1/2 -translate-x-1/2 top-full mt-1.5 z-[90] w-72 rounded-xl border border-white/14 p-1.5 shadow-2xl text-start">
                    <div className="px-2.5 py-1.5 border-b border-white/8 mb-1">
                      <div className="text-[10px] uppercase tracking-wider text-[var(--k-dim)] font-semibold">
                        Document Web intercepté
                      </div>
                      <div className="text-[11px] text-white/85 truncate mt-0.5 font-mono">
                        {activeBrowserSourceUrl}
                      </div>
                    </div>

                    <button
                      type="button"
                      onClick={() => {
                        navigator.clipboard?.writeText(activeBrowserSourceUrl).catch(() => {});
                        setBrowserSourceMenuOpen(false);
                        showToast('Lien du PDF copié dans le presse-papiers');
                      }}
                      className="w-full flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-xs text-white/90 hover:bg-white/8 transition cursor-pointer"
                    >
                      <Copy className="h-3.5 w-3.5 text-[var(--k-accent)] shrink-0" />
                      <span>Copier l’adresse source</span>
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setBrowserSourceMenuOpen(false);
                        void handleSaveInPlaceOrPrompt();
                      }}
                      className="w-full flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-xs text-white/90 hover:bg-white/8 transition cursor-pointer"
                    >
                      <Download className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
                      <span>Télécharger le PDF sur l’ordinateur</span>
                    </button>

                    <button
                      type="button"
                      disabled={isHandoffToDesktopBusy}
                      onClick={() => {
                        void handleHandoffCurrentDocToDesktop();
                      }}
                      className="w-full flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-xs text-white/90 hover:bg-white/8 transition cursor-pointer disabled:opacity-50"
                    >
                      <Laptop className="h-3.5 w-3.5 text-violet-300 shrink-0" />
                      <span>
                        {isHandoffToDesktopBusy
                          ? 'Ouverture dans Kaona Files Bureau…'
                          : 'Ouvrir dans l’app Kaona Files Bureau'}
                      </span>
                    </button>

                    <div className="my-1 border-t border-white/8" />

                    <button
                      type="button"
                      onClick={() => {
                        const target = activeBrowserSourceUrl;
                        setBrowserSourceMenuOpen(false);
                        void openUrlInNativeBrowserViewer(target);
                      }}
                      className="w-full flex items-center gap-2.5 rounded-lg px-2.5 py-2 text-xs text-[var(--k-muted)] hover:text-white hover:bg-white/8 transition cursor-pointer"
                    >
                      <ExternalLink className="h-3.5 w-3.5 shrink-0" />
                      <span>Voir dans le lecteur natif du navigateur</span>
                    </button>
                  </div>
                </>
              )}
            </div>
          ) : desktopShell && pages.length === 0 ? null : (
            <>
              <span>{pages.length > 0 ? metadata.title || 'Kaona Files' : t('app.untitled')}</span>
              {pages.length > 0 && (
                <>
                  <span className="opacity-40">•</span>
                  <span className="text-[var(--k-accent)]">{compressionBadgeLabel}</span>
                </>
              )}
            </>
          )}
        </div>

        <div className="flex items-center">
          <div className={`k-winbtns${windowControlsStyle ? ` k-winbtns--${windowControlsStyle}` : ''}`}>
            {/* Native Minimize, Maximize/Restore, Close ONLY (Unified Kaona Window Bar) */}
            {window.kaonaDesktop?.isDesktop && (
              <>
                {updateCheckResult?.available && !updateCheckResult.storeManaged && (
                  <button
                    type="button"
                    onClick={() => {
                      setSettingsInitialSection('app');
                      setSettingsModalOpen(true);
                    }}
                    className="k-winbtn k-winbtn--update"
                    title={t('settings.updateAvailable', { version: updateCheckResult.version || '' })}
                    aria-label={t('settings.updateAvailable', { version: updateCheckResult.version || '' })}
                  >
                    <svg viewBox="0 0 12 12" fill="none" stroke="currentColor" strokeWidth="1.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                      <path d="M6 1.5v6" />
                      <path d="m3.5 5 2.5 2.5L8.5 5" />
                      <path d="M1.5 9v1.5h9V9" />
                    </svg>
                    <span className="k-winbtn__dot" aria-hidden="true" />
                  </button>
                )}

              </>
            )}
            {windowControlsStyle && (
              <WindowControls
                style={windowControlsStyle}
                isMaximized={winState.isMaximized}
                labels={{
                  minimize: t('win.minimize'),
                  maximize: t('win.maximize'),
                  restore: t('win.restore'),
                  close: t('win.close'),
                }}
                onMinimize={() => window.kaonaDesktop?.minimizeWindow()}
                onToggleMaximize={() => window.kaonaDesktop?.toggleMaximizeWindow()}
                onClose={handleRequestWindowClose}
              />
            )}
          </div>
        </div>
      </div>

      {/* Hidden File Inputs */}
      <input
        ref={openFileInputRef}
        type="file"
        accept=".pdf,.epub,.fb2,.cbz,.docx,.odt,.xlsx,.csv,.tsv,.html,.htm,.key,.pptx,.md,.markdown,.txt,image/*"
        onChange={(e) => {
          if (e.target.files && e.target.files.length > 0) {
            handleFilesSelected(e.target.files, 'replace');
            e.target.value = '';
          }
        }}
        className="hidden"
      />
      <input
        ref={openNewTabInputRef}
        type="file"
        multiple
        accept=".pdf,.epub,.fb2,.cbz,.docx,.odt,.xlsx,.csv,.tsv,.html,.htm,.key,.pptx,.md,.markdown,.txt,image/*"
        onChange={(e) => {
          if (e.target.files && e.target.files.length > 0) {
            handleFilesSelected(e.target.files, 'new-tab');
            e.target.value = '';
          }
        }}
        className="hidden"
      />
      <input
        ref={mergeFileInputRef}
        type="file"
        multiple
        accept=".pdf,.epub,.fb2,.cbz,.docx,.odt,.xlsx,.csv,.tsv,.html,.htm,.key,.pptx,.md,.markdown,.txt,image/*"
        onChange={(e) => {
          if (e.target.files && e.target.files.length > 0) {
            handleFilesSelected(e.target.files, 'merge');
            e.target.value = '';
          }
        }}
        className="hidden"
      />
      <input
        ref={presentationFileInputRef}
        type="file"
        accept=".key,.pptx"
        onChange={(e) => {
          if (e.target.files && e.target.files.length > 0) {
            handleFilesSelected(e.target.files, 'new-tab');
            e.target.value = '';
          }
        }}
        className="hidden"
      />
      <input
        ref={insertImageInputRef}
        type="file"
        accept="image/*"
        onChange={(e) => {
          const file = e.target.files?.[0];
          if (!file) return;
          const reader = new FileReader();
          reader.onload = () => {
            placeAnnotationOnActivePage('image', 0.5, 0.5, {
              imageDataUrl: reader.result as string,
              width: 0.28,
              height: 0.18,
            });
          };
          reader.readAsDataURL(file);
          e.target.value = '';
        }}
        className="hidden"
      />

      {/* External File Drag & Drop Overlay (Replace vs Merge Choice) */}
      {isDraggingExternalFiles && (
        <div
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            externalDragDepthRef.current = 0;
            setIsDraggingExternalFiles(false);
            if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
              playKaonaSound('drop');
              handleFilesSelected(e.dataTransfer.files, 'replace');
            }
          }}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/80 backdrop-blur-xl p-8"
        >
          <div
            className={`grid grid-cols-1 ${
              pages.length > 0 ? 'sm:grid-cols-2 max-w-3xl' : 'max-w-lg'
            } gap-6 w-full`}
          >
            <div
              onDragOver={(e) => {
                e.preventDefault();
                e.stopPropagation();
              }}
              onDrop={(e) => {
                e.preventDefault();
                e.stopPropagation();
                externalDragDepthRef.current = 0;
                setIsDraggingExternalFiles(false);
                if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
                  playKaonaSound('drop');
                  handleFilesSelected(e.dataTransfer.files, 'replace');
                }
              }}
              className="k-glass-card k-dropzone-active p-8 border-2 border-dashed border-[var(--k-accent)] flex flex-col items-center justify-center text-center space-y-3"
            >
              <FolderOpen className="k-drop-icon h-12 w-12 text-[var(--k-accent)]" />
              <div className="text-base font-semibold text-white">
                {t('welcome.openFile')}
              </div>
              <p className="text-xs text-[var(--k-dim)]">
                {t('welcome.dropHint')}
              </p>
            </div>

            {pages.length > 0 && (
              <div
                onDragOver={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                }}
                onDrop={(e) => {
                  e.preventDefault();
                  e.stopPropagation();
                  externalDragDepthRef.current = 0;
                  setIsDraggingExternalFiles(false);
                  if (e.dataTransfer.files && e.dataTransfer.files.length > 0) {
                    playKaonaSound('drop');
                    handleFilesSelected(e.dataTransfer.files, 'merge');
                  }
                }}
                className="k-glass-card k-dropzone-active p-8 border-2 border-dashed border-white/30 flex flex-col items-center justify-center text-center space-y-3"
              >
                <FilePlus2 className="k-drop-icon h-12 w-12 text-[var(--k-accent)]" />
                <div className="text-base font-semibold text-white">
                  {t('welcome.merge')} ({pages.length} p.)
                </div>
                <p className="text-xs text-[var(--k-dim)]">
                  {t('welcome.mergeDesc')}
                </p>
              </div>
            )}
          </div>
        </div>
      )}

      {/* WELCOME HUB WHEN NO DOCUMENT IS OPEN OR WHEN LIBRARY TAB IS ACTIVE */}
      {pages.length === 0 || activeStudioModule === 'library' ? (
        <div
          className={`relative z-10 flex-1 min-h-0 flex overflow-hidden${
            desktopShell
              ? ` k-gshell${sidebarRail ? ' is-rail' : ''}${
                  hasDesktopLibrary && libraryPane === 'files' ? ' is-files' : ''
                }`
              : ''
          }`}
        >
          {desktopShell ? (
          <aside
            className="hidden md:flex k-island k-side"
            aria-label="Kaona Files"
            style={{ '--k-side-w': `${shellSideW}px` } as React.CSSProperties}
          >
            {!sidebarRail && (
              <EdgeGrip
                edge="end"
                width={shellSideW}
                min={220}
                max={360}
                initial={DEFAULT_LEFT_SIDE_WIDTH}
                onChange={changeShellSideW}
              />
            )}
            {!sidebarRail && (
              <div className="brand k-side__brand">
                <img src="./app-icon.png" alt="" className="brand__logo pointer-events-none" />
                <span>
                  Kaona <span className="brand__light">Files</span>
                </span>
              </div>
            )}

            {pages.length > 0 && (
              <ShellNavItem
                icon={FileText}
                label={metadata.title || 'Document'}
                rail={sidebarRail}
                onClick={() => setActiveStudioModule('develop')}
              />
            )}

            <button
              type="button"
              onClick={() => openFileInputRef.current?.click()}
              data-k-cmd="file-open"
              className="k-liquid k-liquid--accent k-cta"
              aria-label={sidebarRail ? t('sidebar.open') : undefined}
              data-k-tip={sidebarRail ? t('sidebar.open') : t('welcome.openFileDesc')}
              data-k-tip-side={sidebarRail ? 'end' : undefined}
              data-k-tip-kbd={sidebarRail ? 'Ctrl O' : undefined}
            >
              <FolderOpen aria-hidden="true" />
              <span className="k-nav__l k-lab">{t('sidebar.open')}</span>
              <ShortcutKeys value="Ctrl O" className="k-nav__kbd" />
            </button>

            <nav className="k-nav">
              <ShellNavGroup label={shellString(language, 'groupLibrary')}>
                <ShellNavItem
                  icon={House}
                  label={shellString(language, 'home')}
                  rail={sidebarRail}
                  active={!(hasDesktopLibrary && libraryPane === 'files')}
                  ariaCurrent={!(hasDesktopLibrary && libraryPane === 'files')}
                  onClick={() => selectLibraryPane('tools')}
                  cmd="nav-home"
                />
                {hasDesktopLibrary && (
                  <ShellNavItem
                    icon={FolderOpen}
                    label={libraryString(language, 'tabFiles')}
                    rail={sidebarRail}
                    active={libraryPane === 'files'}
                    ariaCurrent={libraryPane === 'files'}
                    onClick={() => selectLibraryPane('files')}
                    cmd="nav-files"
                  />
                )}
              </ShellNavGroup>
              {hasDesktopLibrary && (
                <ShellNavGroup label={shellString(language, 'groupCleanup')}>
                  <ShellNavItem icon={PieChart} label={diskString(language, 'button')} rail={sidebarRail} onClick={() => launchCleanup('disk')} cmd="clean-disk-map" />
                  <ShellNavItem icon={Copy} label={dupString(language, 'button')} rail={sidebarRail} onClick={() => launchCleanup('duplicates')} cmd="clean-duplicates" />
                  <ShellNavItem icon={Sparkles} label={cleanupString(language, 'button')} rail={sidebarRail} onClick={() => launchCleanup('free')} cmd="clean-free-space" />
                </ShellNavGroup>
              )}
              <ShellNavGroup label={shellString(language, 'groupTools')}>
                <ShellNavItem icon={FilePlus2} label={t('welcome.newBlank')} rail={sidebarRail} onClick={handleCreateBlankTab} cmd="file-new-blank" />
                <ShellNavItem icon={FilesIcon} label={t('welcome.merge')} rail={sidebarRail} onClick={() => mergeFileInputRef.current?.click()} cmd="file-merge" />
                <ShellNavItem
                  icon={ScanText}
                  label={t('welcome.scanA4')}
                  rail={sidebarRail}
                  cmd="tool-scan-a4"
                  onClick={() => {
                    setSmartStudioTab('smartphone-scan');
                    setSmartStudioOpen(true);
                  }}
                />
                <ShellNavItem icon={ShieldAlert} label={t('welcome.idWatermark')} rail={sidebarRail} onClick={() => setAntiUsurpationOpen(true)} cmd="tool-anti-usurpation" />
                <ShellNavItem icon={Minimize2} label={t('mediaComp.shortTitle')} rail={sidebarRail} onClick={() => setMediaCompressorOpen(true)} cmd="tool-media-compress" />
              </ShellNavGroup>
            </nav>

            <div className="k-side__foot">
              <ShellNavItem
                icon={Settings}
                label={t('app.settings')}
                rail={sidebarRail}
                active={settingsModalOpen}
                cmd="app-settings"
                onClick={() => {
                  setSettingsInitialSection('app');
                  setSettingsModalOpen(true);
                }}
              />
              <div className="k-side__tools">
              <button
                type="button"
                onClick={() => setBugReportOpen(true)}
                className="k-aura k-aura--sm k-aura--icon k-aura--ghost"
                aria-label={t('bugReport.title')}
                data-k-tip={t('bugReport.title')}
                data-k-tip-side={sidebarRail ? 'end' : undefined}
              >
                <Bug aria-hidden="true" />
              </button>
              <button
                type="button"
                onClick={toggleSidebarRail}
                className="k-aura k-aura--sm k-aura--icon k-aura--ghost k-fold"
                aria-label={shellString(language, sidebarRail ? 'expand' : 'collapse')}
                aria-expanded={!sidebarRail}
                data-k-tip={shellString(language, sidebarRail ? 'expand' : 'collapse')}
                data-k-tip-kbd="Ctrl B"
                data-k-tip-side={sidebarRail ? 'end' : undefined}
              >
                <PanelLeft aria-hidden="true" />
              </button>
              </div>
            </div>
          </aside>
          ) : (
          <aside className="hidden md:flex k-glass-side border-r w-[var(--k-side-w)] flex-col shrink-0 pt-2">
            <div className="px-3.5 pt-1 pb-2">
              <div className="brand px-1 pb-2">
                <img
                  src="./app-icon.png"
                  alt=""
                  className="brand__logo pointer-events-none"
                />
                <span>
                  Kaona <span className="brand__light">Files</span>
                </span>
              </div>
            </div>

            <div className="flex-1 overflow-y-auto px-3 py-1 space-y-1.5">
              {pages.length > 0 && (
                <button
                  type="button"
                  onClick={() => setActiveStudioModule('develop')}
                  className="k-btn k-btn--primary w-full justify-start py-2 px-3 text-xs mb-1"
                  title="Revenir au document en cours"
                >
                  <FileText className="h-3.5 w-3.5" />
                  <span className="truncate">Atelier ({metadata.title || 'Document'})</span>
                </button>
              )}

              <button
                type="button"
                onClick={() => openFileInputRef.current?.click()}
                className="k-btn k-btn k-btn--icon--soft w-full justify-start py-2 px-3"
                title={t('welcome.openFileDesc')}
              >
                <FolderOpen className="h-4 w-4 text-[var(--k-accent)]" />
                <span className="truncate">{t('sidebar.open')}…</span>
                <ShortcutKeys value="Ctrl+O" className="ms-auto" />
              </button>

              <button
                type="button"
                onClick={handleCreateBlankTab}
                className="k-btn k-btn--ghost w-full justify-start py-2 px-3 text-xs"
              >
                <FileText className="h-3.5 w-3.5 text-[var(--k-accent)]" />
                <span className="truncate">{t('welcome.newBlank')}</span>
              </button>

              <button
                type="button"
                onClick={() => mergeFileInputRef.current?.click()}
                className="k-btn k-btn--ghost w-full justify-start py-2 px-3 text-xs"
              >
                <FilePlus2 className="h-3.5 w-3.5 text-[var(--k-accent)]" />
                <span className="truncate">{t('welcome.merge')}</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  setSmartStudioTab('smartphone-scan');
                  setSmartStudioOpen(true);
                }}
                className="k-btn k-btn--ghost w-full justify-start py-2 px-3 text-xs"
              >
                <ScanText className="h-3.5 w-3.5 text-[var(--k-accent)]" />
                <span className="truncate">{t('welcome.scanA4')}</span>
              </button>

              <button
                type="button"
                onClick={() => setAntiUsurpationOpen(true)}
                className="k-btn k-btn--ghost w-full justify-start py-2 px-3 text-xs"
              >
                <ShieldAlert className="h-3.5 w-3.5 text-amber-400" />
                <span className="truncate">{t('welcome.idWatermark')}</span>
              </button>

              <button
                type="button"
                onClick={() => setMediaCompressorOpen(true)}
                className="k-btn k-btn--ghost w-full justify-start py-2 px-3 text-xs"
              >
                <Minimize2 className="h-3.5 w-3.5 text-[var(--k-accent)]" />
                <span className="truncate">{t('mediaComp.shortTitle')}</span>
              </button>
            </div>

            {/* Bottom-left Settings + discreet Report a Bug button */}
            <div className="p-3 border-t border-white/8 bg-black/20 flex items-center gap-1.5">
              <button
                type="button"
                onClick={() => {
                  setSettingsInitialSection('app');
                  setSettingsModalOpen(true);
                }}
                className={`k-btn flex-1 min-w-0 justify-start py-2 px-3 text-xs ${
                  settingsModalOpen ? 'is-active' : ''
                }`}
                title={`${t('app.settings')} (Ctrl+,)`}
              >
                <Settings className="h-3.5 w-3.5 shrink-0" />
                <span className="truncate">{t('app.settings')}</span>
              </button>
              <button
                type="button"
                onClick={() => setBugReportOpen(true)}
                className="k-btn k-btn--icon py-2 px-2.5 text-xs shrink-0 text-white/75 hover:text-amber-200"
                title={t('bugReport.title')}
                aria-label={t('bugReport.title')}
              >
                <Bug className="h-3.5 w-3.5 shrink-0" />
              </button>
            </div>
          </aside>
          )}

          <div
            style={
              desktopShell
                ? undefined
                : { paddingTop: 'calc(var(--k-safe-top, 0px) + var(--k-winbar-h, 0px) + 4px)' }
            }
            className={`flex-1 min-w-0 min-h-0 flex flex-col overflow-hidden${desktopShell ? ' k-island k-main' : ''}`}
          >
            {desktopShell && sidebarRail && (
              <div className="brand k-main__brand">
                <img src="./app-icon.png" alt="" className="brand__logo pointer-events-none" />
                <span>
                  Kaona <span className="brand__light">Files</span>
                </span>
              </div>
            )}

            {/* Native iOS / Android top bar: the suite wordmark (.brand), Settings live in the tab bar */}
            <div className="k-mbar flex md:hidden items-center justify-between shrink-0">
              <div className="brand brand--bar">
                <img src="./app-icon.png" alt="" />
                <span>
                  Kaona <span className="brand__light">Files</span>
                </span>
              </div>

              <div className="flex items-center gap-2">
                {pages.length > 0 && (
                  <button
                    type="button"
                    onClick={() => setActiveStudioModule('develop')}
                    className="k-btn k-btn--primary"
                  >
                    <FileText className="h-4 w-4" />
                    <span>{t('mode.read')}</span>
                  </button>
                )}
              </div>
            </div>

            {hasDesktopLibrary && !desktopShell && (
              <div className="hidden md:flex px-4 pt-1 pb-2 shrink-0">
                <div className="k-seg k-seg--sm" role="radiogroup">
                  <span className="k-seg__th" />
                  {(['files', 'tools'] as const).map((pane) => (
                    <button
                      key={pane}
                      type="button"
                      role="radio"
                      aria-checked={libraryPane === pane}
                      onClick={() => selectLibraryPane(pane)}
                    >
                      <span className="k-lab">{libraryString(language, pane === 'files' ? 'tabFiles' : 'tabHome')}</span>
                    </button>
                  ))}
                </div>
              </div>
            )}

            {hasDesktopLibrary && libraryPane === 'files' ? (
              <div className={`hidden md:flex flex-1 min-h-0${desktopShell ? '' : ' border-t border-white/8'}`}>
                <LibraryExplorer onOpenPath={handleOpenLibraryPath} onOpenPayload={handleOpenLibraryPayload} showToast={showToast} launch={cleanupLaunch} />
              </div>
            ) : null}

            <div
              style={{
                paddingBottom: mobileTabsShown
                  ? MOBILE_TAB_BAR_CLEARANCE
                  : 'calc(var(--k-safe-bottom, 0px) + 2rem)',
                WebkitOverflowScrolling: 'touch',
              }}
              className={`flex-1 min-h-0 overflow-y-auto overscroll-y-contain ${
                hasDesktopLibrary && libraryPane === 'files' ? 'md:hidden' : ''
              }`}
            >
              {mobileTabsShown && mobileHomeTab === 'explore' ? (
                <MobileExploreView
                  onOpenFile={() => openFileInputRef.current?.click()}
                  sourcesSlot={
                    folderSourcesAvailable ? (
                      <SourcesPanel
                        onOpenFile={handleOpenSourceFile}
                        showToast={showToast}
                        onHashFile={(bytes, name) => setFileHashSheet({ initial: { bytes, name } })}
                      />
                    ) : undefined
                  }
                />
              ) : mobileTabsShown && mobileHomeTab === 'tools' ? (
                <MobileToolsView
                  onOpenFile={() => openFileInputRef.current?.click()}
                  onCreateBlankPdf={handleCreateBlankTab}
                  onMergeFiles={() => mergeFileInputRef.current?.click()}
                  onScanDocument={documentScannerUsable ? handleScanDocument : undefined}
                  onOpenTemplateGallery={() => setTemplateGalleryOpen(true)}
                  onOpenMarkdownStudio={() => {
                    setUtilityTab('ocr-md');
                    setUtilitiesOpen(true);
                  }}
                  onOpenKeynoteFile={() => presentationFileInputRef.current?.click()}
                  onOpenCompress={() => setMobileHomeTab('compress')}
                  onOpenPhotoLocation={nativeMediaToolsAvailable ? () => setPhotoLocationOpen(true) : undefined}
                  onOpenFileHash={() => setFileHashSheet({ initial: null })}
                  onOpenAntiUsurpation={() => setAntiUsurpationOpen(true)}
                  onOpenInvoiceAccounting={() => setInvoiceAccountingOpen(true)}
                  onOpenBatchStudio={() => setBatchStudioOpen(true)}
                  onLoadDemoContract={handleLoadSampleContract}
                />
              ) : mobileTabsShown && mobileHomeTab === 'compress' ? (
                <Suspense fallback={null}>
                  <MediaCompressorModal
                    embedded
                    isOpen
                    onClose={() => setMobileHomeTab('home')}
                    onSaveBytesToDisk={async (bytes, fileName, mimeType, ext) => {
                      await saveBytesToDisk(bytes, fileName, mimeType, ext);
                    }}
                    onOpenGeneratedPdfInWorkspace={(bytes, title) => {
                      setMobileHomeTab('home');
                      void handleOpenGeneratedPdfInNewTab(bytes, title);
                    }}
                    onNotify={showToast}
                  />
                </Suspense>
              ) : (
              <WelcomeHub
                recentDocs={recentDocs}
                libraryEntries={libraryEntries}
                onOpenFile={() => openFileInputRef.current?.click()}
                onCreateBlankPdf={handleCreateBlankTab}
                onMergeFiles={() => mergeFileInputRef.current?.click()}
                onScanDocument={documentScannerUsable ? handleScanDocument : undefined}
                hideQuickTools={mobileTabsShown}
                sourcesSlot={
                  // On the phone, Sources live in the Explore tab
                  folderSourcesAvailable && !mobileTabsShown ? (
                    <SourcesPanel onOpenFile={handleOpenSourceFile} showToast={showToast} />
                  ) : undefined
                }
                onOpenSmartphoneScan={() => {
                  setSmartStudioTab('smartphone-scan');
                  setSmartStudioOpen(true);
                }}
                onOpenMarkdownStudio={() => {
                  setUtilityTab('ocr-md');
                  setUtilitiesOpen(true);
                }}
                onLoadDemoContract={handleLoadSampleContract}
                onReopenRecent={handleReopenRecentDoc}
                onReopenLibraryEntry={handleReopenLibraryEntry}
                onToggleLibraryFavorite={handleToggleLibraryFavorite}
                onRemoveLibraryEntry={handleRemoveLibraryEntry}
                onClearRecents={handleClearRecentDocs}
                onOpenCommandPalette={() => setCommandPaletteOpen(true)}
                onOpenBatchStudio={() => setBatchStudioOpen(true)}
                onOpenQrBridge={hasQrBridge ? () => setQrBridgeOpen(true) : undefined}
                onOpenKeynoteFile={() => presentationFileInputRef.current?.click()}
                onOpenTemplateGallery={() => setTemplateGalleryOpen(true)}
                onOpenAntiUsurpation={() => setAntiUsurpationOpen(true)}
                onOpenInvoiceAccounting={() => setInvoiceAccountingOpen(true)}
                onOpenMediaCompressor={() => setMediaCompressorOpen(true)}
                onOpenDiskMap={hasDesktopLibrary && desktopShell ? () => launchCleanup('disk') : undefined}
                onOpenDuplicates={hasDesktopLibrary && desktopShell ? () => launchCleanup('duplicates') : undefined}
                onOpenFreeSpace={hasDesktopLibrary && desktopShell ? () => launchCleanup('free') : undefined}
                resumableSession={resumableSessionInfo}
                onResumeSession={handleResumeSavedSession}
                onDismissSession={handleDismissSavedSession}
                onOpenLanguageSettings={() => {
                  setSettingsInitialSection('app');
                  setSettingsModalOpen(true);
                }}
                desktopShell={desktopShell && !isMobileViewport}
                selectedRecentId={desktopShell && !isMobileViewport ? selectedRecent?.id ?? null : null}
                onSelectRecent={
                  desktopShell && !isMobileViewport ? (entry) => setSelectedRecentId(entry.id) : undefined
                }
              />
              )}
            </div>
            {mobileTabsShown && (
              <MobileTabBar
                active={mobileHomeTab}
                onSelect={setMobileHomeTab}
                settingsOpen={settingsModalOpen}
                onOpenSettings={() => {
                  setSettingsInitialSection('app');
                  setSettingsModalOpen(true);
                }}
              />
            )}
          </div>

          {/* Home: the recent document picked in the list. The Files explorer has its own preview. */}
          {desktopShell && !isMobileViewport && !(hasDesktopLibrary && libraryPane === 'files') && selectedRecent && (
            <DocDetailsPanel
              entry={selectedRecent}
              coverDataUrl={selectedRecentCover}
              language={language}
              localeBcp47={localeBcp47}
              onOpen={(entry) => void handleReopenRecentDoc(entry)}
              onSign={(entry) => {
                void handleReopenRecentDoc(entry).then(() => {
                  setSigModalCategory('signature');
                  setSigModalOpen(true);
                });
              }}
              onCompress={() => setMediaCompressorOpen(true)}
            />
          )}
        </div>
      ) : (
        <div className="relative z-10 flex-1 min-h-0 flex overflow-hidden">
          {/* Mobile Drawer Backdrop when Left or Right Sidebar is opened on phone */}
          {isMobileViewport && !zenMode && (!leftSidebarCollapsed || !rightSidebarCollapsed) && (
            <div
              onClick={() => {
                setLeftSidebarCollapsed(true);
                setRightSidebarCollapsed(true);
              }}
              className="fixed inset-0 z-40 bg-black/60 backdrop-blur-xs md:hidden"
            />
          )}

          {/* LEFT GLASS SIDEBAR: COLLAPSIBLE ([) + PAGES | BOOKMARKS | REVIEW NOTES */}
          {!zenMode && !leftSidebarCollapsed && (
            <aside
              style={{
                width: isMobileViewport ? 'min(286px, 86vw)' : `${leftSideWidth}px`,
                paddingTop: isMobileViewport
                  ? 'calc(var(--k-safe-top, 0px) + 10px)'
                  : undefined,
                paddingBottom: isMobileViewport
                  ? 'calc(var(--k-safe-bottom, 0px) + 1rem)'
                  : undefined,
              }}
              className="k-glass-side max-md:fixed max-md:inset-y-0 max-md:left-0 max-md:z-50 max-md:bg-[#0b0d14]/96 relative border-r flex flex-col shrink-0 md:pt-2"
            >
              {/* Kaona Brand Header + Collapse Left Panel Button */}
              <div className="flex items-center justify-between px-3.5 pt-1 pb-3">
                <div className="brand px-1 pb-0">
                  <img
                    src="./app-icon.png"
                    alt=""
                    className="brand__logo pointer-events-none"
                  />
                  <span>
                    Kaona <span className="brand__light">Files</span>
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => setLeftSidebarCollapsed(true)}
                  className="rounded-lg p-1 text-[var(--k-dim)] hover:text-white hover:bg-white/10 transition"
                  title="Masquer le panneau gauche ([)"
                >
                  <PanelLeftClose className="h-3.5 w-3.5" />
                </button>
              </div>

              {/* Primary Open & Merge Buttons */}
              <div className="px-3 pb-3 space-y-1.5 border-b border-white/8">
                <button
                  type="button"
                  onClick={() => openNewTabInputRef.current?.click()}
                  className="k-btn k-btn k-btn--icon--soft w-full justify-start py-2 px-3"
                  title={t('welcome.openFileDesc')}
                >
                  <FolderOpen className="h-4 w-4" />
                  <span className="truncate">{t('sidebar.open')}…</span>
                  <ShortcutKeys value="Ctrl+O" className="ms-auto" />
                </button>

                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={() => mergeFileInputRef.current?.click()}
                    className="k-btn text-xs py-1.5"
                    title={t('welcome.mergeDesc')}
                  >
                    <FilePlus2 className="h-3.5 w-3.5" />
                    <span className="truncate">{t('sidebar.merge')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setOrganizerOpen(true)}
                    className="k-btn text-xs py-1.5"
                    title="Visual Page Organizer"
                  >
                    <LayoutGrid className="h-3.5 w-3.5" />
                    <span className="truncate">
                      {t('sidebar.grid')} ({pages.length})
                    </span>
                  </button>
                </div>
              </div>

              {/* 3-Tab Toggle Header: Pages | Bookmarks | Review Notes */}
              <div className="px-3 pt-2 pb-1.5 space-y-1.5">
                <div className="grid grid-cols-3 gap-0.5 rounded-lg bg-black/30 p-0.5 border border-white/8">
                  <button
                    type="button"
                    onClick={() => setLeftSidebarMode('pages')}
                    className={`rounded-md py-1 px-1 text-[10.5px] font-medium transition truncate ${
                      leftSidebarMode === 'pages'
                        ? 'bg-white/10 text-[var(--k-fg)]'
                        : 'text-[var(--k-dim)] hover:text-white'
                    }`}
                  >
                    {V('pagesTab', { count: pages.length })}
                  </button>
                  <button
                    type="button"
                    onClick={() => setLeftSidebarMode('bookmarks')}
                    className={`rounded-md py-1 px-1 text-[10.5px] font-medium transition truncate ${
                      leftSidebarMode === 'bookmarks'
                        ? 'bg-white/10 text-[var(--k-fg)]'
                        : 'text-[var(--k-dim)] hover:text-white'
                    }`}
                    title={t('sidebar.bookmarks')}
                  >
                    {t('side.outline', { count: bookmarks.length })}
                  </button>
                  <button
                    type="button"
                    onClick={() => setLeftSidebarMode('notes')}
                    className={`rounded-md py-1 px-1 text-[10.5px] font-medium transition truncate ${
                      leftSidebarMode === 'notes'
                        ? 'bg-white/10 text-[var(--k-fg)]'
                        : 'text-[var(--k-dim)] hover:text-white'
                    }`}
                    title="Notes Post-it, surlignages et commentaires de relecture"
                  >
                    {V('notesTab', { count: reviewAnnotations.length })}
                  </button>
                </div>

                {leftSidebarMode === 'pages' ? (
                  <div className="grid grid-cols-2 gap-1.5 pt-0.5">
                    <button
                      type="button"
                      onClick={() => handleClonePage(activePageIndex)}
                      title={`${t('sidebar.clone')} (Ctrl+D)`}
                      className="k-btn py-1 px-2 text-[11px] justify-center"
                    >
                      + {t('sidebar.clone')}
                    </button>
                    <button
                      type="button"
                      onClick={() => handleInsertBlankPage(activePageIndex)}
                      className="k-btn py-1 px-2 text-[11px] justify-center"
                    >
                      {t('sidebar.blankPage')}
                    </button>
                  </div>
                ) : leftSidebarMode === 'bookmarks' ? (
                  <div className="flex items-center justify-between px-0.5 pt-0.5">
                    <span className="text-[10px] font-semibold uppercase tracking-widest text-[var(--k-dim)]">
                      {t('sidebar.bookmarks')}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        const label = `${t('sidebar.bookmarks')} P.${activePageIndex + 1}`;
                        setCustomBookmarks((prev) => [
                          ...prev,
                          {
                            id: `bm_custom_${Date.now()}`,
                            title: label,
                            pageIndex: activePageIndex,
                            level: 0,
                            isCustom: true,
                          },
                        ]);
                      }}
                      className="k-btn py-0.5 px-2 text-[11px]"
                    >
                      + P.{activePageIndex + 1}
                    </button>
                  </div>
                ) : (
                  <div className="flex items-center justify-between gap-1 px-0.5 pt-0.5">
                    <label className="flex items-center gap-1.5 text-[10.5px] text-[var(--k-muted)] cursor-pointer">
                      <input
                        type="checkbox"
                        checked={notesOnlyUnresolved}
                        onChange={(e) => setNotesOnlyUnresolved(e.target.checked)}
                        className="h-3 w-3 accent-[var(--k-accent)]"
                      />
                      <span>Non résolues</span>
                    </label>
                    <button
                      type="button"
                      onClick={handleExportReviewSheetMarkdown}
                      disabled={reviewAnnotations.length === 0}
                      className="k-btn py-0.5 px-2 text-[10.5px]"
                      title="Exporter toutes les notes et surlignages en fiche Markdown (.md)"
                    >
                      Exporter .md
                    </button>
                  </div>
                )}
              </div>

              {/* Scrollable Page Thumbnails OR Clickable Bookmarks OR Review Notes */}
              <div className="flex-1 overflow-y-auto px-3 pb-3 space-y-2">
                {leftSidebarMode === 'pages' ? (
                  pages.map((p, idx) => {
                    const srcDoc = sourceDocs.find((s) => s.id === p.sourceDocId);
                    const annCount = annotations.filter((a) => a.pageId === p.id).length;
                    return (
                      <PageThumbnail
                        key={p.id}
                        index={idx}
                        total={pages.length}
                        page={p}
                        sourceDoc={srcDoc}
                        magic={magic}
                        isActive={idx === activePageIndex}
                        annotationCount={annCount}
                        compact={true}
                        onSelect={() => {
                          navigateToPage(idx);
                        }}
                        onClone={() => handleClonePage(idx)}
                        onRotate={() => handleRotatePage(idx)}
                        onDelete={() => handleDeletePage(idx)}
                        onMoveUp={() => idx > 0 && handleMovePage(idx, idx - 1)}
                        onMoveDown={() =>
                          idx < pages.length - 1 && handleMovePage(idx, idx + 1)
                        }
                        onContextMenu={(e) => {
                          e.preventDefault();
                          e.stopPropagation();
                          setContextMenu({
                            x: e.clientX,
                            y: e.clientY,
                            kind: 'thumbnail',
                            pageIdx: idx,
                          });
                        }}
                      />
                    );
                  })
                ) : leftSidebarMode === 'bookmarks' ? (
                  bookmarks.length === 0 ? (
                    <div className="k-glass-card p-3.5 text-center text-xs text-[var(--k-dim)] space-y-2">
                      <p>{t('sidebar.noBookmarks')}</p>
                      <button
                        type="button"
                        onClick={() => {
                          setCustomBookmarks((prev) => [
                            ...prev,
                            {
                              id: `bm_custom_${Date.now()}`,
                              title: `${t('sidebar.bookmarks')} — P.${activePageIndex + 1}`,
                              pageIndex: activePageIndex,
                              level: 0,
                              isCustom: true,
                            },
                          ]);
                        }}
                        className="k-btn k-btn--soft w-full text-[11px] py-1.5 justify-center"
                      >
                        + P.{activePageIndex + 1}
                      </button>
                    </div>
                  ) : (
                    bookmarks.map((bm) => {
                      const isCurrent = bm.pageIndex === activePageIndex;
                      return (
                        <div
                          key={bm.id}
                          onClick={() => {
                            navigateToPage(bm.pageIndex);
                          }}
                          style={{ marginInlineStart: `${bm.level * 10}px` }}
                          className={`k-glass-card group flex items-center justify-between px-3 py-2 text-xs cursor-pointer transition ${
                            isCurrent
                              ? 'border-[var(--k-accent)] bg-[rgba(var(--k-accent-rgb),0.15)]'
                              : 'hover:border-white/20'
                          }`}
                        >
                          <div className="truncate pr-2">
                            <span
                              className={`font-medium ${
                                isCurrent
                                  ? 'text-[var(--k-accent)] font-semibold'
                                  : 'text-white/90'
                              }`}
                            >
                              {bm.title}
                            </span>
                          </div>
                          <div className="flex items-center gap-1 shrink-0">
                            <span className="rounded bg-white/10 px-1.5 py-0.5 text-[10px] font-mono text-[var(--k-muted)]">
                              P.{bm.pageIndex + 1}
                            </span>
                            {bm.isCustom && (
                              <button
                                type="button"
                                onClick={(e) => {
                                  e.stopPropagation();
                                  setCustomBookmarks((prev) =>
                                    prev.filter((x) => x.id !== bm.id)
                                  );
                                }}
                                className="opacity-0 group-hover:opacity-100 text-rose-400 hover:text-rose-300 p-0.5"
                              >
                                <XIcon className="h-3 w-3" />
                              </button>
                            )}
                          </div>
                        </div>
                      );
                    })
                  )
                ) : (
                  (() => {
                    const visibleNotes = reviewAnnotations.filter(
                      ({ ann }) => !notesOnlyUnresolved || !ann.noteResolved
                    );
                    if (visibleNotes.length === 0) {
                      return (
                        <div className="k-glass-card p-3.5 text-center text-xs text-[var(--k-dim)] space-y-2">
                          <p>Aucune note ou surlignage sur ce document.</p>
                          <button
                            type="button"
                            onClick={() => setActiveTool('sticky-note')}
                            className="k-btn k-btn--soft w-full text-[11px] py-1.5 justify-center"
                          >
                            <MessageSquare className="h-3.5 w-3.5" />
                            <span>Poser une Note (N)</span>
                          </button>
                        </div>
                      );
                    }
                    return visibleNotes.map(({ ann, pageIndex }) => {
                      const isSel = ann.id === selectedAnnotationId;
                      const label =
                        ann.type === 'sticky-note'
                          ? ann.noteResolved
                            ? 'Résolue'
                            : 'Note'
                          : ann.type === 'highlight'
                          ? 'Surligné'
                          : ann.type === 'underline'
                          ? 'Souligné'
                          : ann.type === 'strikethrough'
                          ? 'Barré'
                          : 'Légende';
                      return (
                        <div
                          key={ann.id}
                          onClick={() => {
                            navigateToPage(pageIndex);
                            setSelectedAnnotationId(ann.id);
                          }}
                          className={`k-glass-card p-2.5 text-xs cursor-pointer transition space-y-1 ${
                            isSel
                              ? 'border-[var(--k-accent)] bg-[rgba(var(--k-accent-rgb),0.14)]'
                              : 'hover:border-white/20'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-1">
                            <span className="text-[10px] font-semibold uppercase tracking-wider text-[var(--k-accent)]">
                              {label}
                            </span>
                            <span className="rounded bg-white/10 px-1.5 py-0.5 text-[10px] font-mono text-[var(--k-muted)]">
                              P.{pageIndex + 1}
                            </span>
                          </div>
                          <p className="text-[11.5px] text-white/85 line-clamp-2 leading-snug">
                            {(ann.text || ann.snappedText || '(Zone annotée)').trim()}
                          </p>
                          {(ann.noteAuthor || (ann.noteReplies && ann.noteReplies.length > 0)) && (
                            <div className="flex items-center justify-between text-[10px] text-[var(--k-dim)] pt-0.5">
                              <span className="truncate">{ann.noteAuthor || ''}</span>
                              {ann.noteReplies && ann.noteReplies.length > 0 && (
                                <span>{ann.noteReplies.length} rép.</span>
                              )}
                            </div>
                          )}
                        </div>
                      );
                    });
                  })()
                )}
              </div>

              {/* Bottom Sidebar Footer */}
              <div className="p-3 border-t border-white/8 space-y-1.5 bg-black/20">
                <div className="grid grid-cols-2 gap-1.5">
                  <button
                    type="button"
                    onClick={handleCloneEntireDocument}
                    className="k-btn text-[11px] py-1.5 px-2 justify-center"
                    title={`${t('sidebar.clone')} PDF (2×)`}
                  >
                    <Copy className="h-3 w-3 text-[var(--k-accent)] shrink-0" />
                    <span className="truncate">2× PDF</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      if (activeTabId) handleCloseTab(activeTabId);
                    }}
                    className="k-btn k-btn--ghost text-[11px] py-1.5 px-2 justify-center"
                    title={t('tabs.closeTab')}
                  >
                    <XIcon className="h-3 w-3 shrink-0" />
                    <span className="truncate">{t('sidebar.home')}</span>
                  </button>
                </div>

                <div className="flex items-center gap-1.5">
                  <button
                    type="button"
                    onClick={() => {
                      setSettingsInitialSection('app');
                      setSettingsModalOpen(true);
                    }}
                    className={`k-btn flex-1 min-w-0 justify-start py-2 px-3 text-xs ${
                      settingsModalOpen ? 'is-active' : ''
                    }`}
                    title={`${t('app.settings')} (Ctrl+,)`}
                  >
                    <Settings className="h-3.5 w-3.5 shrink-0" />
                    <span className="truncate">{t('app.settings')}</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setBugReportOpen(true)}
                    className="k-btn k-btn--icon py-2 px-2.5 text-xs shrink-0 text-white/75 hover:text-amber-200"
                    title={t('bugReport.title')}
                    aria-label={t('bugReport.title')}
                  >
                    <Bug className="h-3.5 w-3.5 shrink-0" />
                  </button>
                </div>
              </div>

              {/* Sidebar Resize Handle */}
              <div
                onPointerDown={(e) => {
                  e.preventDefault();
                  const startX = e.clientX;
                  const startW = leftSideWidth;
                  const onMove = (ev: PointerEvent) => {
                    setLeftSideWidth(
                      Math.max(200, Math.min(360, startW + (ev.clientX - startX)))
                    );
                  };
                  const onUp = () => {
                    window.removeEventListener('pointermove', onMove);
                    window.removeEventListener('pointerup', onUp);
                  };
                  window.addEventListener('pointermove', onMove);
                  window.addEventListener('pointerup', onUp);
                }}
                onDoubleClick={() => setLeftSideWidth(DEFAULT_LEFT_SIDE_WIDTH)}
                className="absolute top-0 bottom-0 -right-1 w-2 cursor-col-resize hover:bg-[var(--k-accent)]/40 transition z-20"
              />
            </aside>
          )}

          {/* CENTER COLUMN: DECLUTTERED TAB BAR + 4-MODE THEMATIC TOOLBAR + PDF/EBOOK WORKSPACE */}
          <div
            style={{
              paddingTop: zenMode
                ? 'calc(var(--k-safe-top, 0px) + 6px)'
                : 'calc(var(--k-safe-top, 0px) + var(--k-winbar-h, 0px) + 6px)',
            }}
            className="flex-1 flex flex-col min-w-0 min-h-0 overflow-hidden"
          >
            {/* MULTI-TAB BAR (DESKTOP) / NATIVE UNCLUTTERED READER HEADER (MOBILE) */}
            {!zenMode && (
              <>
                {/* MOBILE DOCUMENT TOP BAR (< 768px — Single Non-Overlapping Row) */}
                <div className="flex md:hidden items-center justify-between gap-2 px-3 py-1 shrink-0">
                  <div className="flex items-center gap-2 min-w-0 flex-1">
                    <button
                      type="button"
                      onClick={() => {
                        setMobileSheet(null);
                        if (activeTabId) {
                          handleCloseTab(activeTabId);
                        }
                      }}
                      className="k-btn k-btn--icon shrink-0"
                      title="Retour à la bibliothèque"
                      aria-label="Retour"
                    >
                      <ArrowLeft className="rtl-flip h-4 w-4" />
                    </button>

                    <img
                      src="./app-icon.png"
                      alt=""
                      className="h-6 w-6 rounded-[6px] object-contain shrink-0 pointer-events-none"
                    />

                    <div className="min-w-0 flex items-center gap-1.5 flex-1">
                      <span className="text-[13px] font-semibold text-white truncate">
                        {metadata.title || 'Document'}
                      </span>
                      {activeTabIsDirty && (
                        <span
                          className="h-1.5 w-1.5 rounded-full bg-amber-400 shrink-0 shadow-[0_0_6px_rgba(251,191,36,0.85)]"
                          title="Modifications non enregistrées"
                        />
                      )}
                    </div>
                  </div>

                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => {
                        setMobileSheet(null);
                        setSearchOpen((v) => !v);
                      }}
                      className={`h-8 w-8 rounded-full border flex items-center justify-center transition ${
                        searchOpen
                          ? 'bg-[rgba(var(--k-accent-rgb),0.18)] border-[var(--k-accent)]/45 text-[var(--k-accent)]'
                          : 'bg-white/[0.05] border-white/10 text-white/80 active:bg-white/12'
                      }`}
                      title={t('tool.search')}
                      aria-label={t('tool.search')}
                    >
                      <Search className="h-3.5 w-3.5" />
                    </button>

                    <button
                      type="button"
                      onClick={handleMobileSharePdf}
                      className="h-8 w-8 rounded-full bg-white/[0.05] border border-white/10 flex items-center justify-center text-white/85 active:bg-white/12 transition"
                      title="Partager ou Enregistrer le PDF"
                      aria-label="Partager"
                    >
                      <Share2 className="h-3.5 w-3.5 text-[var(--k-accent)]" />
                    </button>

                    <button
                      type="button"
                      onClick={() => {
                        setMobileSheet(null);
                        setSettingsInitialSection(undefined);
                        setSettingsModalOpen(true);
                      }}
                      className={`h-8 w-8 rounded-full border flex items-center justify-center transition ${
                        settingsModalOpen
                          ? 'bg-[rgba(var(--k-accent-rgb),0.18)] border-[var(--k-accent)]/45 text-[var(--k-accent)]'
                          : 'bg-white/[0.05] border-white/10 text-white/85 active:bg-white/12'
                      }`}
                      title={t('app.settings')}
                      aria-label={t('app.settings')}
                    >
                      <Settings className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>

                {/* DESKTOP ROW 1: TABS (LEFT) + UNDO/REDO, PAGE, ZOOM & ACTIONS (RIGHT — NEVER WRAPS TO 3RD LINE) */}
                <div className="hidden md:flex items-center justify-between gap-2 mx-4 mt-0.5 mb-1.5 shrink-0">
                  {/* Desktop Multi-Tab Bar (kit 1.2.0 pill slides between Library and the open documents) */}
                  <div ref={studioTabsRef} className="k-pill-soft flex items-center gap-1 overflow-x-auto no-scrollbar py-0.5 min-w-0 flex-1">
                    {leftSidebarCollapsed && (
                      <button
                        type="button"
                        onClick={() => setLeftSidebarCollapsed(false)}
                        className="k-btn k-btn--icon py-1 px-2 text-[11px] shrink-0 mr-1"
                        title="Afficher le panneau gauche ([)"
                      >
                        <PanelLeftOpen className="h-3.5 w-3.5 text-[var(--k-accent)]" />
                      </button>
                    )}

                    {/* Dedicated Library (Bibliothèque) Tab */}
                    <button
                      type="button"
                      onClick={() => setActiveStudioModule((m) => (m === 'library' ? 'develop' : 'library'))}
                      aria-current={activeStudioModule === 'library' ? 'page' : undefined}
                      className={`group flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-xs font-medium cursor-pointer border shrink-0 transition-colors ${
                        activeStudioModule === 'library'
                          ? 'border-[var(--k-accent)]/40 text-white font-semibold'
                          : 'bg-black/30 border-white/10 text-[var(--k-muted)] hover:text-white hover:bg-white/8'
                      }`}
                      title={`${t('studio.library')} (${libraryEntries.length})`}
                      aria-label={`${t('studio.library')} (${libraryEntries.length})`}
                    >
                      <BookOpen className="h-3.5 w-3.5 shrink-0 text-[var(--k-accent)]" />
                    </button>

                    {tabs.map((tb) => {
                      const isActive = tb.id === activeTabId;
                      const isTabDirty = isActive
                        ? activeTabIsDirty
                        : Boolean(tb.isDirty);
                      const tabFilePath = isActive
                        ? activeOriginFilePath
                        : tb.originFilePath;
                      return (
                        <div
                          key={tb.id}
                          onClick={() => handleSwitchTab(tb.id)}
                          title={
                            tabFilePath
                              ? `${tb.title} — ${tabFilePath}${
                                  isTabDirty ? ' • Non enregistré (Ctrl+S)' : ''
                                }`
                              : isTabDirty
                              ? `${tb.title} • Modifications non enregistrées (Ctrl+S)`
                              : tb.title
                          }
                          aria-current={isActive && activeStudioModule !== 'library' ? 'page' : undefined}
                          className={`group flex items-center gap-1.5 rounded-lg px-2 py-1 text-xs font-medium cursor-pointer border shrink-0 transition-colors ${
                            isActive && activeStudioModule !== 'library'
                              ? 'border-[var(--k-accent)]/40 text-white'
                              : 'bg-black/25 border-white/6 text-[var(--k-muted)] hover:text-white hover:bg-white/6'
                          }`}
                        >
                          <FileText
                            className={`h-3.5 w-3.5 shrink-0 ${
                              isActive ? 'text-[var(--k-accent)]' : 'text-white/40'
                            }`}
                          />
                          <span className="truncate max-w-[220px]">{tb.title}</span>
                          {isTabDirty && (
                            <span
                              className="h-1.5 w-1.5 rounded-full bg-amber-400 shrink-0 shadow-[0_0_6px_rgba(251,191,36,0.85)]"
                              title="Modifications non enregistrées (Ctrl+S)"
                            />
                          )}
                          <span className="text-[10px] font-mono opacity-45">
                            {tb.pages.length}p
                          </span>
                          <button
                            type="button"
                            onClick={(e) => handleCloseTab(tb.id, e)}
                            className="rounded p-0.5 text-white/35 hover:bg-white/15 hover:text-white transition"
                            title={t('tabs.closeTab')}
                          >
                            <XIcon className="h-3 w-3" />
                          </button>
                        </div>
                      );
                    })}

                    <button
                      type="button"
                      onClick={() => openNewTabInputRef.current?.click()}
                      className="k-btn k-btn--icon py-1 px-2 text-[11px] shrink-0"
                      title={t('tabs.openFileTitle')}
                    >
                      <Plus className="h-3 w-3" />
                    </button>

                    <button
                      type="button"
                      onClick={() => setTemplateGalleryOpen(true)}
                      className={`k-btn k-btn--ghost py-1 px-2 text-[11px] shrink-0 ${
                        templateGalleryOpen ? 'is-active' : ''
                      }`}
                      title={t('tools.templateGalleryDesc')}
                    >
                      <LayoutTemplate className="h-3 w-3 text-[var(--k-accent)]" />
                      <span className="hidden xl:inline">Modèles</span>
                    </button>
                  </div>

                  {/* Desktop Unified Right Cluster: Undo/Redo + Page Nav + Zoom + Save/Print/Zen/Studios/Inspector */}
                  <div className="flex items-center gap-1.5 shrink-0">
                    <div className="flex items-center gap-0.5">
                      <button
                        type="button"
                        onClick={handleUndo}
                        disabled={undoStack.length === 0}
                        title={t('view.undo')}
                        className="k-btn k-btn--icon py-1 px-1.5"
                      >
                        <Undo2 className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={handleRedo}
                        disabled={redoStack.length === 0}
                        title={t('view.redo')}
                        className="k-btn k-btn--icon py-1 px-1.5"
                      >
                        <Redo2 className="h-3.5 w-3.5" />
                      </button>
                    </div>

                    <div className="flex items-center gap-0.5 rounded-lg bg-black/30 px-1.5 py-0.5 border border-white/10">
                      <button
                        type="button"
                        onClick={() => {
                          if (spreadTwoPageMode && !continuousScrollMode) {
                            const prevRow = spreadRows[activeSpreadRowIdx - 1];
                            if (prevRow) navigateToPage(prevRow[0]);
                          } else {
                            navigateToPage(activePageIndex - 1);
                          }
                        }}
                        disabled={
                          spreadTwoPageMode && !continuousScrollMode
                            ? activeSpreadRowIdx <= 0
                            : activePageIndex === 0
                        }
                        className="p-0.5 text-white/60 hover:text-white disabled:opacity-25"
                        title="Page précédente"
                      >
                        <ChevronLeft className="rtl-flip h-3.5 w-3.5" />
                      </button>
                      <span className="text-[11px] font-medium text-white/90 px-1 font-mono">
                        {spreadTwoPageMode && activeSpreadRow.length === 2
                          ? `${activeSpreadRow[0] + 1}-${activeSpreadRow[1] + 1}/${pages.length}`
                          : `${activePageIndex + 1}/${pages.length}`}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          if (spreadTwoPageMode && !continuousScrollMode) {
                            const nextRow = spreadRows[activeSpreadRowIdx + 1];
                            if (nextRow) navigateToPage(nextRow[0]);
                          } else {
                            navigateToPage(activePageIndex + 1);
                          }
                        }}
                        disabled={
                          spreadTwoPageMode && !continuousScrollMode
                            ? activeSpreadRowIdx >= spreadRows.length - 1
                            : activePageIndex >= pages.length - 1
                        }
                        className="p-0.5 text-white/60 hover:text-white disabled:opacity-25"
                        title="Page suivante"
                      >
                        <ChevronRight className="rtl-flip h-3.5 w-3.5" />
                      </button>
                    </div>

                    <div className="flex items-center gap-0.5 rounded-lg bg-black/30 px-1.5 py-0.5 border border-white/10">
                      <button
                        type="button"
                        onClick={() =>
                          setZoom((z) => Math.max(0.25, +(z - 0.15).toFixed(2)))
                        }
                        className="p-0.5 text-white/60 hover:text-white"
                        title="Dézoomer (Ctrl+-)"
                      >
                        <ZoomOut className="h-3.5 w-3.5" />
                      </button>
                      <button
                        type="button"
                        onClick={handleFitWidth}
                        className="text-[11px] font-mono text-white/90 hover:text-[var(--k-accent)] w-10 text-center transition"
                        title={`${t('view.fitWidth')} (Ctrl+0)`}
                      >
                        {Math.round(zoom * 100)}%
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          setZoom((z) => Math.min(3.0, +(z + 0.15).toFixed(2)))
                        }
                        className="p-0.5 text-white/60 hover:text-white"
                        title="Zoomer (Ctrl++)"
                      >
                        <ZoomIn className="h-3.5 w-3.5" />
                      </button>
                    </div>

                    <div className="h-3.5 w-px bg-white/10" />

                    <button
                      type="button"
                      onClick={handleSaveInPlaceOrPrompt}
                      disabled={isExporting || pages.length === 0}
                      className={`k-btn py-1 px-2.5 text-[11px] ${
                        activeTabIsDirty ? 'k-btn--soft border-amber-400/40' : ''
                      }`}
                      title={
                        activeOriginFilePath && /\.pdf$/i.test(activeOriginFilePath)
                          ? `Enregistrer sur place (Ctrl+S) → ${activeOriginFilePath} | Enregistrer sous : Ctrl+Shift+S`
                          : 'Enregistrer le PDF (Ctrl+S) | Enregistrer sous : Ctrl+Shift+S'
                      }
                    >
                      <Save
                        className={`h-3.5 w-3.5 ${
                          activeTabIsDirty ? 'text-amber-300' : 'text-[var(--k-accent)]'
                        }`}
                      />
                      <span className="hidden lg:inline">
                        {t('tb.save')}
                      </span>
                      {activeTabIsDirty && (
                        <span className="h-1.5 w-1.5 rounded-full bg-amber-400 shrink-0" />
                      )}
                    </button>

                    <button
                      type="button"
                      onClick={handleOpenPrintPreview}
                      disabled={pages.length === 0}
                      className={`k-btn py-1 px-2 text-[11px] ${
                        printModalOpen ? 'is-active' : ''
                      }`}
                      title={`${t('tb.print')} (Ctrl+P)`}
                      aria-label={t('tb.print')}
                    >
                      <Printer className="h-3.5 w-3.5 text-[var(--k-accent)]" />
                    </button>

                    <button
                      type="button"
                      onClick={() => setZenMode(true)}
                      disabled={pages.length === 0}
                      className="k-btn py-1 px-2 text-[11px]"
                      title="Mode Lecture Zen sans distraction (F11)"
                      aria-label="Zen"
                    >
                      <BookMarked className="h-3.5 w-3.5 text-[var(--k-accent)]" />
                    </button>

                    {/* Categorized Pro Studios Dropdown */}
                    <div className="relative">
                      <button
                        type="button"
                        onClick={(e) => {
                          e.stopPropagation();
                          setProStudiosMenuOpen((v) => !v);
                        }}
                        className={`k-btn k-btn k-btn--icon--soft py-1 px-2.5 text-[11px] ${
                          proStudiosMenuOpen ? 'is-active' : ''
                        }`}
                        title={t('tb.workshops')}
                        aria-label={t('tb.workshops')}
                        aria-haspopup="menu"
                        aria-expanded={proStudiosMenuOpen}
                      >
                        <Sparkles className="h-3.5 w-3.5 text-[var(--k-accent)]" />
                        <ChevronDown className="h-3 w-3 opacity-70" />
                      </button>

                      {proStudiosMenuOpen && (
                        <div
                          onClick={(e) => e.stopPropagation()}
                          className="k-glass-modal max-md:fixed max-md:left-3 max-md:right-3 max-md:top-[calc(var(--k-safe-top,0px)+3.35rem)] max-md:w-auto md:absolute md:right-0 md:top-full md:mt-2 z-[75] w-[340px] max-h-[68dvh] overflow-y-auto p-3 rounded-2xl shadow-2xl border border-white/12 space-y-3"
                        >
                        <div className="space-y-1">
                          <div className="px-1.5 text-[10px] font-semibold uppercase tracking-wider text-[var(--k-dim)]">
                            Intelligence, OCR &amp; Conformité
                          </div>
                          <div className="grid grid-cols-1 gap-1">
                            <button
                              type="button"
                              onClick={() => {
                                setProStudiosMenuOpen(false);
                                setSearchableOcrOpen(true);
                              }}
                              className="flex items-center justify-between gap-2 rounded-xl px-2.5 py-2 text-start text-xs bg-[rgba(var(--k-accent-rgb),0.11)] hover:bg-[rgba(var(--k-accent-rgb),0.18)] border border-[var(--k-accent)]/30 text-white transition"
                            >
                              <span className="flex items-center gap-2 font-medium">
                                <ScanText className="h-3.5 w-3.5 text-[var(--k-accent)]" />
                                OCR PDF Cherchable Multipage
                              </span>
                              {scannedPageIndices.length > 0 && (
                                <span className="rounded-full bg-[var(--k-accent)] px-1.5 py-0.5 text-[9.5px] font-bold text-black">
                                  {scannedPageIndices.length} p.
                                </span>
                              )}
                            </button>
                            <div className="grid grid-cols-2 gap-1">
                              <button
                                type="button"
                                onClick={() => {
                                  setProStudiosMenuOpen(false);
                                  setAiAuditOpen(true);
                                }}
                                className="flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-start text-[11.5px] bg-black/25 hover:bg-white/10 text-white/85 hover:text-white border border-white/6 transition"
                              >
                                <Cpu className="h-3.5 w-3.5 text-[var(--k-accent)] shrink-0" />
                                <span className="truncate">Audit IA &amp; Synthèse</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setProStudiosMenuOpen(false);
                                  setAutoRedactOpen(true);
                                }}
                                className="flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-start text-[11.5px] bg-black/25 hover:bg-white/10 text-white/85 hover:text-white border border-white/6 transition"
                              >
                                <Shield className="h-3.5 w-3.5 text-rose-400 shrink-0" />
                                <span className="truncate">Auto-RGPD</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setProStudiosMenuOpen(false);
                                  setAntiUsurpationOpen(true);
                                }}
                                className="flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-start text-[11.5px] bg-black/25 hover:bg-white/10 text-white/85 hover:text-white border border-white/6 transition"
                              >
                                <ShieldAlert className="h-3.5 w-3.5 text-amber-400 shrink-0" />
                                <span className="truncate">{t('welcome.idWatermark')}</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setProStudiosMenuOpen(false);
                                  setInvoiceAccountingOpen(true);
                                }}
                                className="flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-start text-[11.5px] bg-black/25 hover:bg-white/10 text-white/85 hover:text-white border border-white/6 transition"
                              >
                                <Receipt className="h-3.5 w-3.5 text-emerald-400 shrink-0" />
                                <span className="truncate">Factures &amp; Compta</span>
                              </button>
                              <button
                                type="button"
                                onClick={() => {
                                  setProStudiosMenuOpen(false);
                                  setMediaCompressorOpen(true);
                                }}
                                className="flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-start text-[11.5px] bg-black/25 hover:bg-white/10 text-white/85 hover:text-white border border-white/6 transition"
                              >
                                <Minimize2 className="h-3.5 w-3.5 text-[var(--k-accent)] shrink-0" />
                                <span className="truncate">{t('mediaComp.shortTitle')}</span>
                              </button>
                            </div>
                          </div>
                        </div>

                        <div className="space-y-1 pt-2 border-t border-white/8">
                          <div className="px-1.5 text-[10px] font-semibold uppercase tracking-wider text-[var(--k-dim)]">
                            Conversion, Présentations &amp; Réunion
                          </div>
                          <div className="grid grid-cols-2 gap-1">
                            <button
                              type="button"
                              onClick={() => {
                                setProStudiosMenuOpen(false);
                                setOfficeExportOpen(true);
                              }}
                              className="flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-start text-[11.5px] bg-black/25 hover:bg-white/10 text-white/85 hover:text-white border border-white/6 transition"
                            >
                              <FileOutput className="h-3.5 w-3.5 text-[var(--k-accent)] shrink-0" />
                              <span className="truncate">Word / LibreOffice</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setProStudiosMenuOpen(false);
                                setPresExportTab('pptx');
                                setPresExportOpen(true);
                              }}
                              className="flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-start text-[11.5px] bg-black/25 hover:bg-white/10 text-white/85 hover:text-white border border-white/6 transition"
                            >
                              <Film className="h-3.5 w-3.5 text-[var(--k-accent)] shrink-0" />
                              <span className="truncate">PPTX / Vidéo</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setProStudiosMenuOpen(false);
                                setPresentationDecorOpen(true);
                              }}
                              className="flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-start text-[11.5px] bg-black/25 hover:bg-white/10 text-white/85 hover:text-white border border-white/6 transition"
                            >
                              <Presentation className="h-3.5 w-3.5 text-[var(--k-accent)] shrink-0" />
                              <span className="truncate">Présentations &amp; Décor</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setProStudiosMenuOpen(false);
                                setPresentationStageOpen(true);
                              }}
                              className="flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-start text-[11.5px] bg-black/25 hover:bg-white/10 text-white/85 hover:text-white border border-white/6 transition"
                            >
                              <Maximize2 className="h-3.5 w-3.5 text-[var(--k-accent)] shrink-0" />
                              <span className="truncate">Scène Réunion (F5)</span>
                            </button>
                          </div>
                        </div>

                        <div className="space-y-1 pt-2 border-t border-white/8">
                          <div className="px-1.5 text-[10px] font-semibold uppercase tracking-wider text-[var(--k-dim)]">
                            Signature Pro, Lot &amp; Mobile
                          </div>
                          <div className="grid grid-cols-2 gap-1">
                            <button
                              type="button"
                              onClick={() => {
                                setProStudiosMenuOpen(false);
                                setAutoParapheurOpen(true);
                              }}
                              className="flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-start text-[11.5px] bg-black/25 hover:bg-white/10 text-white/85 hover:text-white border border-white/6 transition"
                            >
                              <Stamp className="h-3.5 w-3.5 text-[var(--k-accent)] shrink-0" />
                              <span className="truncate">Parapheur Auto</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setProStudiosMenuOpen(false);
                                setFormsSignersTab('multi-signer');
                                setFormsSignersOpen(true);
                              }}
                              className="flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-start text-[11.5px] bg-black/25 hover:bg-white/10 text-white/85 hover:text-white border border-white/6 transition"
                            >
                              <Users className="h-3.5 w-3.5 text-[var(--k-accent)] shrink-0" />
                              <span className="truncate">Multi-Signataires</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setProStudiosMenuOpen(false);
                                setBatchStudioOpen(true);
                              }}
                              className="flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-start text-[11.5px] bg-black/25 hover:bg-white/10 text-white/85 hover:text-white border border-white/6 transition"
                            >
                              <Layers className="h-3.5 w-3.5 text-[var(--k-accent)] shrink-0" />
                              <span className="truncate">Batch Studio</span>
                            </button>
                            {hasQrBridge && (
                              <button
                                type="button"
                                onClick={() => {
                                  setProStudiosMenuOpen(false);
                                  setQrBridgeOpen(true);
                                }}
                                className="flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-start text-[11.5px] bg-black/25 hover:bg-white/10 text-white/85 hover:text-white border border-white/6 transition"
                              >
                                <Smartphone className="h-3.5 w-3.5 text-[var(--k-accent)] shrink-0" />
                                <span className="truncate">{t('welcome.qrBridgeShort')}</span>
                              </button>
                            )}
                            <button
                              type="button"
                              onClick={() => {
                                setProStudiosMenuOpen(false);
                                setVoiceReaderOpen((prev) => !prev);
                              }}
                              className="flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-start text-[11.5px] bg-black/25 hover:bg-white/10 text-white/85 hover:text-white border border-white/6 transition"
                            >
                              <Volume2 className="h-3.5 w-3.5 text-[var(--k-accent)] shrink-0" />
                              <span className="truncate">{t('app.voiceReader')}</span>
                            </button>
                            <button
                              type="button"
                              onClick={() => {
                                setProStudiosMenuOpen(false);
                                setEnterpriseTab(
                                  formFields.length > 0 ? 'forms' : 'crypto-seal'
                                );
                                setEnterpriseModalOpen(true);
                              }}
                              className="flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-start text-[11.5px] bg-black/25 hover:bg-white/10 text-white/85 hover:text-white border border-white/6 transition"
                            >
                              <ShieldCheck className="h-3.5 w-3.5 text-[var(--k-accent)] shrink-0" />
                              <span className="truncate">
                                {signatureVerification?.isSigned
                                  ? `Signatures (${signatureVerification.signatures.length})`
                                  : 'Scellé SHA-256'}
                              </span>
                            </button>
                          </div>
                        </div>
                      </div>
                    )}
                  </div>

                  <button
                    type="button"
                    onClick={() => setRightSidebarCollapsed((v) => !v)}
                    className="k-btn py-1 px-2 text-[11px]"
                    title={
                      rightSidebarCollapsed
                        ? 'Afficher l’inspecteur droit (])'
                        : 'Masquer l’inspecteur droit (])'
                    }
                  >
                    {rightSidebarCollapsed ? (
                      <PanelRightOpen className="h-3.5 w-3.5 text-[var(--k-accent)]" />
                    ) : (
                      <PanelRightClose className="h-3.5 w-3.5" />
                    )}
                  </button>
                </div>
              </div>

              {/* Compact Mobile Multi-Tab Switcher Strip (only shown when > 1 document is open on < 768px) */}
              {tabs.length > 1 && (
                <div className="flex md:hidden items-center gap-1.5 mx-3 mb-1.5 overflow-x-auto no-scrollbar shrink-0">
                  {tabs.map((tb) => {
                    const isActive = tb.id === activeTabId;
                    const isTabDirty = isActive ? activeTabIsDirty : Boolean(tb.isDirty);
                    return (
                      <div
                        key={tb.id}
                        onClick={() => handleSwitchTab(tb.id)}
                        className={`flex items-center gap-1.5 rounded-full px-2.5 py-1 text-[11px] font-medium border shrink-0 transition ${
                          isActive
                            ? 'bg-white/12 border-[var(--k-accent)]/45 text-white'
                            : 'bg-black/30 border-white/8 text-[var(--k-muted)]'
                        }`}
                      >
                        <span className="truncate max-w-[120px]">{tb.title}</span>
                        {isTabDirty && (
                          <span className="h-1.5 w-1.5 rounded-full bg-amber-400 shrink-0" />
                        )}
                        <button
                          type="button"
                          onClick={(e) => handleCloseTab(tb.id, e)}
                          className="rounded-full p-0.5 text-white/45 active:text-white"
                        >
                          <XIcon className="h-2.5 w-2.5" />
                        </button>
                      </div>
                    );
                  })}
                  <button
                    type="button"
                    onClick={() => openNewTabInputRef.current?.click()}
                    className="k-btn k-btn--icon py-1 px-2 rounded-full text-[11px] shrink-0"
                    title={t('tabs.openFileTitle')}
                  >
                    <Plus className="h-3 w-3" />
                  </button>
                </div>
              )}
              </>
            )}

            {/* DESKTOP ROW 2: SINGLE-LINE THEMATIC STUDIO TOOLBAR (HIDDEN ON MOBILE — MOBILE USES BOTTOM SHEETS) */}
            {!zenMode && (
              <div className="hidden md:flex k-glass-bar mx-4 mb-2 px-2.5 py-1 rounded-xl border items-center gap-1 shrink-0 min-w-0 flex-wrap">
                <div className="flex flex-wrap items-center gap-1 min-w-0">
                  {/* 4 Thematic Mode Pills */}
                  <div className="flex items-center rounded-lg bg-black/35 p-0.5 border border-white/10 mr-1">
                    {(
                      [
                        { id: 'read', label: t('mode.read') },
                        { id: 'annotate', label: t('mode.annotate') },
                        { id: 'sign', label: t('mode.sign') },
                        { id: 'edit', label: t('mode.edit') },
                      ] as const
                    ).map((cat) => {
                      const isCatActive = toolbarCategory === cat.id;
                      return (
                        <button
                          key={cat.id}
                          type="button"
                          onClick={() => setToolbarCategory(cat.id)}
                          className={`rounded-md px-2.5 py-1 text-[11px] font-semibold transition ${
                            isCatActive
                              ? 'bg-[rgba(var(--k-accent-rgb),0.18)] text-[var(--k-accent)] border border-[var(--k-accent)]/40 shadow-sm'
                              : 'text-[var(--k-muted)] hover:text-white border border-transparent'
                          }`}
                        >
                          {cat.label}
                        </button>
                      );
                    })}
                  </div>

                  {/* Always-accessible Select (V) */}
                  <button
                    type="button"
                    onClick={() => setActiveTool('select')}
                    className={`k-toolbtn ${
                      activeTool === 'select' && !isSpacePanning ? 'is-active' : ''
                    }`}
                    title={`${t('tool.select')} (V)`}
                  >
                    <MousePointer className="h-3.5 w-3.5" />
                    <span>{t('tool.select')}</span>
                  </button>

                  {/* MODE 1: LIRE (Clean Reader, 2-Page Book Spread, Reading Themes, Search & Searchable OCR) */}
                  {toolbarCategory === 'read' && (
                    <>
                      <button
                        type="button"
                        onClick={() =>
                          setActiveTool((prev) => (prev === 'pan' ? 'select' : 'pan'))
                        }
                        className={`k-toolbtn ${
                          activeTool === 'pan' || isSpacePanning ? 'is-active' : ''
                        }`}
                        title={`${t('tool.pan')} (H / Space)`}
                      >
                        <Hand className="h-3.5 w-3.5" />
                        <span>{t('tool.pan')}</span>
                      </button>

                      <div className="h-3.5 w-px bg-white/10 mx-0.5" />

                      {/* View Layout Switcher: Continu | 1 Page | Livre 2-Pages */}
                      {pages.length > 1 && (
                        <div className="flex items-center rounded-lg bg-black/30 p-0.5 border border-white/8">
                          <button
                            type="button"
                            onClick={() => {
                              setSpreadTwoPageMode(false);
                              setContinuousScrollMode(true);
                            }}
                            className={`rounded-md px-2 py-0.5 text-[11px] font-medium transition ${
                              continuousScrollMode && !spreadTwoPageMode
                                ? 'bg-white/12 text-white'
                                : 'text-[var(--k-dim)] hover:text-white'
                            }`}
                            title={V('continuousTip')}
                          >
                            {V('continuous')}
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setSpreadTwoPageMode(false);
                              setContinuousScrollMode(false);
                            }}
                            className={`rounded-md px-2 py-0.5 text-[11px] font-medium transition ${
                              !continuousScrollMode && !spreadTwoPageMode
                                ? 'bg-white/12 text-white'
                                : 'text-[var(--k-dim)] hover:text-white'
                            }`}
                            title={V('onePageTip')}
                          >
                            {V('onePage')}
                          </button>
                          <button
                            type="button"
                            onClick={() => setSpreadTwoPageMode((v) => !v)}
                            className={`flex items-center gap-1 rounded-md px-2 py-0.5 text-[11px] font-medium transition ${
                              spreadTwoPageMode
                                ? 'bg-[rgba(var(--k-accent-rgb),0.18)] text-[var(--k-accent)]'
                                : 'text-[var(--k-dim)] hover:text-white'
                            }`}
                            title="Vue Double Page Côte à Côte (Mode Livre / Magazine / EPUB / CBZ)"
                          >
                            <Columns2 className="h-3 w-3" />
                            <span>{V('twoPages')}</span>
                          </button>
                        </div>
                      )}

                      {spreadTwoPageMode && pages.length > 2 && (
                        <>
                          <button
                            type="button"
                            onClick={() => setCoverPageSolo((v) => !v)}
                            className={`k-toolbtn text-[11px] ${
                              coverPageSolo ? 'is-active' : ''
                            }`}
                            title="Isoler la Page 1 comme page de couverture (puis pages 2-3, 4-5 côte à côte)"
                          >
                            <span>Couverture seule</span>
                          </button>
                          <button
                            type="button"
                            onClick={() => setContinuousScrollMode((v) => !v)}
                            className={`k-toolbtn text-[11px] ${
                              continuousScrollMode ? 'is-active' : ''
                            }`}
                            title="Basculer entre défilement continu des doubles-pages et double-page unique"
                          >
                            <span>{continuousScrollMode ? 'Défilement' : 'Planche fixe'}</span>
                          </button>
                        </>
                      )}

                      <div className="h-3.5 w-px bg-white/10 mx-0.5" />

                      {/* Reading Comfort / Visual Theme Picker */}
                      <button
                        type="button"
                        onClick={() => setThemeMenuOpen((v) => !v)}
                        className={`k-toolbtn ${
                          readingComfortMode !== 'normal' || themeMenuOpen
                            ? 'is-active'
                            : ''
                        }`}
                        title={t('tool.pageTheme')}
                      >
                        <Moon className="h-3.5 w-3.5" />
                        <span>
                          {themeShortLabel(
                            language,
                            readingComfortMode,
                            PAGE_VISUAL_THEMES.find((th) => th.id === readingComfortMode)?.shortLabel ||
                              t('tool.pageTheme')
                          )}
                        </span>
                      </button>

                      <button
                        type="button"
                        onClick={() => setMagnifierEnabled((prev) => !prev)}
                        className={`k-toolbtn ${magnifierEnabled ? 'is-active' : ''}`}
                        title={t('tool.loupe')}
                      >
                        <ZoomIn className="h-3.5 w-3.5" />
                        <span>{t('tool.loupe')}</span>
                      </button>

                      {magnifierEnabled && (
                        <KaonaSelect
                          value={magnifierZoom}
                          onChange={(e) => setMagnifierZoom(Number(e.target.value))}
                          className="k-input py-0.5 px-1.5 text-[11px] font-mono"
                        >
                          <option value={2.5}>2.5×</option>
                          <option value={3.2}>3.2×</option>
                          <option value={4.5}>4.5×</option>
                        </KaonaSelect>
                      )}

                      <button
                        type="button"
                        onClick={() => setSearchOpen((v) => !v)}
                        className={`k-toolbtn ${searchOpen ? 'is-active' : ''}`}
                        title={`${t('tool.search')} (Ctrl+F)`}
                      >
                        <Search className="h-3.5 w-3.5" />
                        <span>{t('tool.search')}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => setSearchableOcrOpen(true)}
                        className={`k-toolbtn ${
                          searchableOcrOpen || scannedPageIndices.length > 0
                            ? 'k-toolbtn--accent'
                            : ''
                        }`}
                        title="Rendre tout un PDF scanné cherchable (couche texte vectorielle invisible ISO 32000-1)"
                      >
                        <ScanText className="h-3.5 w-3.5" />
                        <span>OCR PDF</span>
                      </button>

                      <div className="h-3.5 w-px bg-white/10 mx-0.5" />

                      <button
                        type="button"
                        onClick={() => setSplitViewOpen((v) => !v)}
                        className={`k-toolbtn ${splitViewOpen ? 'is-active' : ''}`}
                        title={V('splitTip')}
                      >
                        <SplitSquareHorizontal className="h-3.5 w-3.5" />
                        <span>{V('splitView')}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() =>
                          setActiveTool((prev) =>
                            prev === 'snippet' ? 'select' : 'snippet'
                          )
                        }
                        className={`k-toolbtn ${
                          activeTool === 'snippet' ? 'is-active' : ''
                        }`}
                        title="Capturer et épingler un extrait flottant HD + texte/OCR (Shift+S)"
                      >
                        <Pin className="h-3.5 w-3.5" />
                        <span>{V('excerpt')}</span>
                        {pinnedSnippets.length > 0 && (
                          <span className="rounded-full bg-[var(--k-accent)] px-1.5 py-0 text-[9.5px] font-bold text-black">
                            {pinnedSnippets.length}
                          </span>
                        )}
                      </button>
                    </>
                  )}

                  {/* MODE 2: ANNOTER (Highlight, Underline, Strike, Sticky Note, Pen, Shapes, Arrow, Callout, Translate) */}
                  {toolbarCategory === 'annotate' && (
                    <>
                      <button
                        type="button"
                        onClick={() =>
                          setActiveTool((prev) =>
                            prev === 'highlight' ? 'select' : 'highlight'
                          )
                        }
                        className={`k-toolbtn ${
                          activeTool === 'highlight' ? 'is-active' : ''
                        }`}
                        title={t('hint.highlight')}
                      >
                        <Highlighter className="h-3.5 w-3.5" />
                        <span>{t('tool.highlight')}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() =>
                          setActiveTool((prev) =>
                            prev === 'underline' ? 'select' : 'underline'
                          )
                        }
                        className={`k-toolbtn px-2 ${
                          activeTool === 'underline' ? 'is-active' : ''
                        }`}
                        title={`${t('tool.underline')} — ${t('hint.underline')}`}
                      >
                        <UnderlineIcon className="h-3.5 w-3.5" />
                      </button>

                      <button
                        type="button"
                        onClick={() =>
                          setActiveTool((prev) =>
                            prev === 'strikethrough' ? 'select' : 'strikethrough'
                          )
                        }
                        className={`k-toolbtn px-2 ${
                          activeTool === 'strikethrough' ? 'is-active' : ''
                        }`}
                        title={`${t('tool.strikethrough')} — ${t('hint.strikethrough')}`}
                      >
                        <Strikethrough className="h-3.5 w-3.5" />
                      </button>

                      <button
                        type="button"
                        onClick={() =>
                          setActiveTool((prev) =>
                            prev === 'sticky-note' ? 'select' : 'sticky-note'
                          )
                        }
                        className={`k-toolbtn ${
                          activeTool === 'sticky-note' ? 'is-active' : ''
                        }`}
                        title={`${t('tool.stickyNote')} (N) — ${t('hint.stickyNote')}`}
                      >
                        <MessageSquare className="h-3.5 w-3.5" />
                        <span>{t('tool.stickyNote')}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() =>
                          setActiveTool((prev) =>
                            prev === 'freehand' ? 'select' : 'freehand'
                          )
                        }
                        className={`k-toolbtn ${
                          activeTool === 'freehand' ? 'is-active' : ''
                        }`}
                        title={t('hint.freehand')}
                      >
                        <Pencil className="h-3.5 w-3.5" />
                        <span>{t('tool.pen')}</span>
                      </button>

                      {activeTool === 'freehand' && (
                        <div className="flex items-center gap-1.5 bg-black/35 px-2 py-0.5 rounded-lg border border-white/10">
                          <input
                            type="color"
                            value={freehandColor}
                            onChange={(e) => setFreehandColor(e.target.value)}
                            className="h-4 w-4 cursor-pointer bg-transparent border-0"
                          />
                          <input
                            type="range"
                            min={1}
                            max={10}
                            value={freehandStrokeWidth}
                            onChange={(e) =>
                              setFreehandStrokeWidth(Number(e.target.value))
                            }
                            className="w-12 accent-[var(--k-accent)]"
                          />
                        </div>
                      )}

                      <button
                        type="button"
                        onClick={() =>
                          setActiveTool((prev) =>
                            prev === 'arrow' ? 'select' : 'arrow'
                          )
                        }
                        className={`k-toolbtn px-2 ${
                          activeTool === 'arrow' ? 'is-active' : ''
                        }`}
                        title={`${t('tool.arrow')} — ${t('hint.arrow')}`}
                      >
                        <MoveUpRight className="h-3.5 w-3.5" />
                      </button>

                      <button
                        type="button"
                        onClick={() =>
                          setActiveTool((prev) =>
                            prev === 'callout' ? 'select' : 'callout'
                          )
                        }
                        className={`k-toolbtn ${
                          activeTool === 'callout' ? 'is-active' : ''
                        }`}
                        title={`${t('tool.callout')} — ${t('hint.callout')}`}
                      >
                        <MessageSquarePlus className="h-3.5 w-3.5" />
                        <span>{t('tool.callout')}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() =>
                          setActiveTool((prev) =>
                            prev === 'rectangle' ? 'select' : 'rectangle'
                          )
                        }
                        className={`k-toolbtn px-2 ${
                          activeTool === 'rectangle' ? 'is-active' : ''
                        }`}
                        title={t('hint.rectangle')}
                      >
                        <SquareIcon className="h-3.5 w-3.5" />
                      </button>

                      <button
                        type="button"
                        onClick={() =>
                          setActiveTool((prev) =>
                            prev === 'ellipse' ? 'select' : 'ellipse'
                          )
                        }
                        className={`k-toolbtn px-2 ${
                          activeTool === 'ellipse' ? 'is-active' : ''
                        }`}
                        title={`${t('tool.ellipse')} — ${t('hint.ellipse')}`}
                      >
                        <Circle className="h-3.5 w-3.5" />
                      </button>

                      <button
                        type="button"
                        onClick={() =>
                          setActiveTool((prev) =>
                            prev === 'translate' ? 'select' : 'translate'
                          )
                        }
                        className={`k-toolbtn ${
                          activeTool === 'translate' ? 'is-active' : ''
                        }`}
                        title={t('hint.translate')}
                      >
                        <Languages className="h-3.5 w-3.5" />
                        <span>{t('tool.translate')}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() =>
                          setActiveTool((prev) =>
                            prev === 'snippet' ? 'select' : 'snippet'
                          )
                        }
                        className={`k-toolbtn ${
                          activeTool === 'snippet' ? 'is-active' : ''
                        }`}
                        title="Capturer et épingler un extrait flottant HD + texte/OCR (Shift+S)"
                      >
                        <Pin className="h-3.5 w-3.5" />
                        <span>{V('excerpt')}</span>
                      </button>
                    </>
                  )}

                  {/* MODE 3: SIGNER & REMPLIR (Signature, Date, Check/Cross, Form Field, Stamp, Auto-Parapheur, Multi-Signer) */}
                  {toolbarCategory === 'sign' && (
                    <>
                      <button
                        type="button"
                        onClick={() => {
                          const sig =
                            vault.find((v) => v.category === 'signature') ||
                            vault[0];
                          if (sig) {
                            setPendingSignature(sig);
                            setActiveTool((prev) =>
                              prev === 'signature' ? 'select' : 'signature'
                            );
                          } else {
                            setSigModalCategory('signature');
                            setSigModalOpen(true);
                          }
                        }}
                        onDoubleClick={() => {
                          setSigModalCategory('signature');
                          setSigModalOpen(true);
                        }}
                        className={`k-toolbtn k-toolbtn--accent ${
                          activeTool === 'signature' ? 'is-active' : ''
                        }`}
                        title={t('inspector.clickOrDragSignature', {
                          page: activePageIndex + 1,
                        })}
                      >
                        <PenTool className="h-3.5 w-3.5" />
                        <span>{t('tool.signature')}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() =>
                          setActiveTool((prev) =>
                            prev === 'date' ? 'select' : 'date'
                          )
                        }
                        className={`k-toolbtn ${
                          activeTool === 'date' ? 'is-active' : ''
                        }`}
                        title={t('hint.date')}
                      >
                        <Calendar className="h-3.5 w-3.5" />
                        <span>{t('tool.date')}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() =>
                          setActiveTool((prev) =>
                            prev === 'checkmark' ? 'select' : 'checkmark'
                          )
                        }
                        className={`k-toolbtn px-2 ${
                          activeTool === 'checkmark' ? 'is-active' : ''
                        }`}
                        title={t('hint.checkmark')}
                      >
                        <Check className="h-3.5 w-3.5" />
                      </button>

                      <button
                        type="button"
                        onClick={() =>
                          setActiveTool((prev) =>
                            prev === 'cross' ? 'select' : 'cross'
                          )
                        }
                        className={`k-toolbtn px-2 ${
                          activeTool === 'cross' ? 'is-active' : ''
                        }`}
                        title={t('hint.cross')}
                      >
                        <XIcon className="h-3.5 w-3.5" />
                      </button>

                      <button
                        type="button"
                        onClick={() =>
                          setActiveTool((prev) =>
                            prev === 'form-field' ? 'select' : 'form-field'
                          )
                        }
                        onDoubleClick={() => {
                          setFormsSignersTab('acroform');
                          setFormsSignersOpen(true);
                        }}
                        className={`k-toolbtn ${
                          activeTool === 'form-field' ? 'is-active' : ''
                        }`}
                        title={`${t('tool.formField')} — ${t('hint.formField')}`}
                      >
                        <FormInput className="h-3.5 w-3.5" />
                        <span>{t('tool.formField')}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setUtilityTab('stamps');
                          setUtilitiesOpen(true);
                        }}
                        className="k-toolbtn"
                        title={t('tool.stamp')}
                      >
                        <Stamp className="h-3.5 w-3.5" />
                        <span>{t('tool.stamp')}</span>
                      </button>

                      <div className="h-3.5 w-px bg-white/10 mx-0.5" />

                      <button
                        type="button"
                        onClick={() => setAutoParapheurOpen(true)}
                        className="k-toolbtn"
                        title={t('tools.autoParapheurDesc')}
                      >
                        <Stamp className="h-3.5 w-3.5 text-[var(--k-accent)]" />
                        <span>{t('sign.initials')}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setFormsSignersTab('multi-signer');
                          setFormsSignersOpen(true);
                        }}
                        className="k-toolbtn"
                        title={t('tools.multiSignerDesc')}
                      >
                        <Users className="h-3.5 w-3.5" />
                        <span>{t('sign.signers')}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setEnterpriseTab('crypto-seal');
                          setEnterpriseModalOpen(true);
                        }}
                        className={`k-toolbtn ${
                          signatureVerification?.isSigned ? 'k-toolbtn--accent' : ''
                        }`}
                        title="Signature PDF PKCS#7 détachée avec un certificat .p12 / .pfx, sans horodatage"
                      >
                        <BadgeCheck className="h-3.5 w-3.5 text-emerald-400" />
                        <span>{t('sign.certificate')}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => setAntiUsurpationOpen(true)}
                        className="k-toolbtn"
                        title="Filigrane officiel anti-usurpation d’identité & dossier justificatifs ≤ 2 Mo"
                      >
                        <ShieldAlert className="h-3.5 w-3.5 text-amber-400" />
                        <span>{t('welcome.idWatermark')}</span>
                      </button>
                    </>
                  )}

                  {/* MODE 4: ÉDITER (Native PDF Text Edit, Text Box, Image, Erasers, Redact, Blur/Decor, Crop, Measure, Eyedropper) */}
                  {toolbarCategory === 'edit' && (
                    <>
                      <button
                        type="button"
                        onClick={() =>
                          setActiveTool((prev) =>
                            prev === 'edit-pdf-text'
                              ? 'select'
                              : 'edit-pdf-text'
                          )
                        }
                        className={`k-toolbtn ${
                          activeTool === 'edit-pdf-text' ? 'is-active' : ''
                        }`}
                        title={`${t('tool.editPdfText')} (E) — ${t('hint.editPdfText')}`}
                      >
                        <FilePenLine className="h-3.5 w-3.5" />
                        <span>{t('tool.editPdfText')}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() =>
                          setActiveTool((prev) =>
                            prev === 'text' ? 'select' : 'text'
                          )
                        }
                        className={`k-toolbtn ${
                          activeTool === 'text' ? 'is-active' : ''
                        }`}
                        title={`${t('tool.text')} (T) — ${t('hint.text')}`}
                      >
                        <Type className="h-3.5 w-3.5" />
                        <span>{t('tool.text')}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => insertImageInputRef.current?.click()}
                        className="k-toolbtn"
                        title={t('tool.image')}
                      >
                        <Upload className="h-3.5 w-3.5" />
                        <span>Image</span>
                      </button>

                      <button
                        type="button"
                        onClick={() =>
                          setActiveTool((prev) =>
                            prev === 'whiteout' ? 'select' : 'whiteout'
                          )
                        }
                        className={`k-toolbtn ${
                          activeTool === 'whiteout' ? 'is-active' : ''
                        }`}
                        title={t('hint.whiteout')}
                      >
                        <Eraser className="h-3.5 w-3.5" />
                        <span>{t('tool.whiteout')}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() =>
                          setActiveTool((prev) =>
                            prev === 'magic-eraser' ? 'select' : 'magic-eraser'
                          )
                        }
                        className={`k-toolbtn ${
                          activeTool === 'magic-eraser' ? 'is-active' : ''
                        }`}
                        title={t('hint.magicEraser')}
                      >
                        <Sparkles className="h-3.5 w-3.5" />
                        <span>{t('tool.magicEraser')}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() =>
                          setActiveTool((prev) =>
                            prev === 'redact' ? 'select' : 'redact'
                          )
                        }
                        onDoubleClick={() => setAutoRedactOpen(true)}
                        className={`k-toolbtn ${
                          activeTool === 'redact' ? 'is-active' : ''
                        }`}
                        title={`${t('hint.redact')} (Double-clic : ${t('tools.smartAutoRedact')})`}
                      >
                        <Shield className="h-3.5 w-3.5" />
                        <span>{t('tool.redact')}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() =>
                          setActiveTool((prev) =>
                            prev === 'blur-card' ? 'select' : 'blur-card'
                          )
                        }
                        onDoubleClick={() => setPresentationDecorOpen(true)}
                        className={`k-toolbtn ${
                          activeTool === 'blur-card' ? 'is-active' : ''
                        }`}
                        title={`${t('tool.blurCard')} (B) — ${t('hint.blurCard')}`}
                      >
                        <Layers className="h-3.5 w-3.5" />
                        <span>{t('tool.blurCard')}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() =>
                          setActiveTool((prev) =>
                            prev === 'crop' ? 'select' : 'crop'
                          )
                        }
                        className={`k-toolbtn ${
                          activeTool === 'crop' ? 'is-active' : ''
                        }`}
                        title={t('hint.crop')}
                      >
                        <Crop className="h-3.5 w-3.5" />
                        <span>{t('tool.crop')}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() =>
                          setActiveTool((prev) =>
                            prev === 'measure' ? 'select' : 'measure'
                          )
                        }
                        className={`k-toolbtn ${
                          activeTool === 'measure' ? 'is-active' : ''
                        }`}
                        title={`${t('tool.measure')} (M) — ${t('hint.measure')}`}
                      >
                        <Ruler className="h-3.5 w-3.5" />
                        <span>{t('tool.measure')}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() =>
                          setActiveTool((prev) =>
                            prev === 'eyedropper' ? 'select' : 'eyedropper'
                          )
                        }
                        onContextMenu={(e) => {
                          e.preventDefault();
                          setSmartStudioTab('fonts-colors');
                          setSmartStudioOpen(true);
                        }}
                        className={`k-toolbtn px-2 ${
                          activeTool === 'eyedropper' ? 'is-active' : ''
                        }`}
                        title={t('hint.eyedropper')}
                      >
                        <Pipette className="h-3.5 w-3.5" />
                      </button>

                      <label
                        className={`k-toolbtn cursor-pointer select-none ${
                          magic.ultraReadableBw ? 'is-active' : ''
                        }`}
                        title={t('export.color.bw')}
                      >
                        <input
                          type="checkbox"
                          checked={Boolean(magic.ultraReadableBw)}
                          onChange={(e) => {
                            const checked = e.target.checked;
                            setMagic((prev) => ({
                              ...prev,
                              enabled: checked ? true : prev.enabled,
                              ultraReadableBw: checked,
                            }));
                          }}
                          className="h-3 w-3 accent-[var(--k-accent)] cursor-pointer"
                        />
                        <span>B&amp;W</span>
                      </label>
                    </>
                  )}
                </div>
              </div>
            )}

            {/* DESKTOP PAGE THEME POPOVER (OUTSIDE OVERFLOW-X BAR SO IT NEVER CLIPS) */}
            {!zenMode && themeMenuOpen && (
              <div
                onClick={(e) => e.stopPropagation()}
                className="k-glass-modal mx-4 mb-2 p-2.5 rounded-xl border border-white/12 shadow-2xl shrink-0 hidden md:block"
              >
                <div className="flex items-center justify-between px-1 pb-1.5 mb-1.5 border-b border-white/8">
                  <span className="text-[10.5px] font-semibold uppercase tracking-wider text-[var(--k-dim)]">
                    {t('tool.pageTheme')}
                  </span>
                  <button
                    type="button"
                    onClick={() => setThemeMenuOpen(false)}
                    className="text-white/45 hover:text-white p-0.5"
                  >
                    <XIcon className="h-3.5 w-3.5" />
                  </button>
                </div>
                <div className="grid grid-cols-2 lg:grid-cols-4 gap-1.5">
                  {PAGE_VISUAL_THEMES.map((th) => {
                    const isSelected = readingComfortMode === th.id;
                    return (
                      <button
                        key={th.id}
                        type="button"
                        onClick={() => {
                          handleSelectVisualTheme(th.id);
                          setThemeMenuOpen(false);
                        }}
                        className={`flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-start transition border ${
                          isSelected
                            ? 'bg-[rgba(var(--k-accent-rgb),0.14)] border-[var(--k-accent)]/50 text-white'
                            : 'bg-black/25 border-white/6 text-white/80 hover:bg-white/8 hover:text-white'
                        }`}
                      >
                        <span
                          style={{
                            backgroundColor: th.swatchBg,
                            borderColor: th.swatchAccent,
                          }}
                          className="h-3.5 w-3.5 rounded-full border-2 shrink-0"
                        />
                        <span className="text-xs font-medium truncate">{th.label}</span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}

            {/* MOBILE ACTIVE TOOL FLOATING BAR (SHOWN ONLY WHEN DRAWING / PLACING AN ELEMENT ON < 768px) */}
            {!zenMode && activeTool !== 'select' && (
              <div className="flex md:hidden items-center justify-between gap-2 mx-3 mb-1.5 px-3 py-1.5 rounded-xl border border-[var(--k-accent)]/40 bg-[rgba(var(--k-accent-rgb),0.13)] text-xs shrink-0">
                <div className="flex items-center gap-2 min-w-0">
                  <span className="h-2 w-2 rounded-full bg-[var(--k-accent)] shrink-0" />
                  <span className="font-semibold text-white truncate">
                    {activeTool === 'signature'
                      ? 'Touchez la page pour signer'
                      : activeTool === 'freehand'
                      ? 'Stylo actif'
                      : activeTool === 'highlight'
                      ? 'Surligneur actif'
                      : `Outil : ${activeTool}`}
                  </span>
                  {activeTool === 'freehand' && (
                    <input
                      type="color"
                      value={freehandColor}
                      onChange={(e) => setFreehandColor(e.target.value)}
                      className="h-5 w-5 rounded cursor-pointer bg-transparent border-0 shrink-0"
                    />
                  )}
                </div>

                <div className="flex items-center gap-1 shrink-0">
                  <button
                    type="button"
                    onClick={handleUndo}
                    disabled={undoStack.length === 0}
                    className="k-btn k-btn--icon py-1 px-2 text-[11px]"
                    title={t('view.undo')}
                  >
                    <Undo2 className="h-3 w-3" />
                  </button>
                  <button
                    type="button"
                    onClick={() => setActiveTool('select')}
                    className="k-btn k-btn--primary py-1 px-2.5 text-[11px] font-semibold"
                  >
                    <Check className="h-3 w-3" />
                    <span>Terminé</span>
                  </button>
                </div>
              </div>
            )}

            {/* AUTO-DETECTED SCANNED PDF BANNER (1-CLICK SEARCHABLE OCR) */}
            {!zenMode &&
              scannedPageIndices.length > 0 &&
              !scanBannerDismissedForTab[activeTabId] && (
                <div className="mx-3 sm:mx-4 mb-1.5 sm:mb-2 px-3 py-1.5 rounded-xl border border-[var(--k-accent)]/35 bg-[rgba(var(--k-accent-rgb),0.1)] flex items-center justify-between gap-2 text-xs shrink-0">
                  <div className="flex items-center gap-2 min-w-0">
                    <ScanText className="h-3.5 w-3.5 text-[var(--k-accent)] shrink-0" />
                    <span className="text-white/90 truncate">
                      <strong>Scan détecté</strong> ({scannedPageIndices.length} p.)
                      <span className="hidden md:inline">
                        {' '}— ajoutez une couche texte invisible pour activer la recherche et la copie.
                      </span>
                    </span>
                  </div>
                  <div className="flex items-center gap-1 shrink-0">
                    <button
                      type="button"
                      onClick={() => setSearchableOcrOpen(true)}
                      className="k-btn k-btn--primary py-1 px-2.5 text-[11px] font-semibold"
                    >
                      <Sparkles className="h-3 w-3" />
                      <span>OCR</span>
                    </button>
                    <button
                      type="button"
                      onClick={() =>
                        setScanBannerDismissedForTab((prev) => ({
                          ...prev,
                          [activeTabId]: true,
                        }))
                      }
                      className="rounded p-1 text-white/45 hover:text-white hover:bg-white/10 transition"
                      title="Masquer"
                    >
                      <XIcon className="h-3.5 w-3.5" />
                    </button>
                  </div>
                </div>
              )}

          {/* CONTEXTUAL INTERACTIVE TOOL HINT BANNER (DESKTOP ONLY) */}
          {!zenMode && (activeToolHintText || activeTool === 'signature') && (
            <div className="hidden md:flex mx-4 mb-2 px-3 py-1.5 rounded-xl border border-[var(--k-accent)]/30 bg-[rgba(var(--k-accent-rgb),0.08)] items-center justify-between gap-2 text-xs shrink-0">
              <div className="flex items-center gap-2 min-w-0">
                <span className="h-1.5 w-1.5 rounded-full bg-[var(--k-accent)] shrink-0" />
                <span className="text-white/90 truncate">
                  {activeTool === 'signature'
                    ? t('inspector.clickOrDragSignature', {
                        page: activePageIndex + 1,
                      })
                    : activeToolHintText}
                </span>
              </div>
              {activeTool !== 'select' && (
                <button
                  type="button"
                  onClick={() => setActiveTool('select')}
                  className="k-btn py-0.5 px-2 text-[10.5px] shrink-0"
                >
                  <span>{t('hint.escCancel')}</span>
                </button>
              )}
            </div>
          )}

          {/* CONTEXTUAL MARKDOWN (.MD) READER & LIVE THEME BAR (AUTOMATICALLY SHOWN WHEN VIEWING A .MD FILE) */}
          {!zenMode && markdownSource && (
            <div className="k-glass-bar mx-4 mb-2 px-3 py-1.5 rounded-xl border flex flex-col gap-2 shrink-0">
              <div className="flex flex-wrap items-center justify-between gap-2 text-xs">
                <div className="flex flex-wrap items-center gap-1.5">
                  <span className="font-semibold text-[var(--k-accent)] flex items-center gap-1.5 mr-1">
                    <FileCode2 className="h-3.5 w-3.5" />
                    Lecteur Markdown (.MD)
                  </span>

                  {/* 8 Instant Visual Theme Swatches */}
                  <div className="flex flex-wrap items-center gap-1 rounded-lg bg-black/30 p-0.5 border border-white/8">
                    {PAGE_VISUAL_THEMES.map((th) => {
                      const active = readingComfortMode === th.id;
                      return (
                        <button
                          key={th.id}
                          type="button"
                          onClick={() => handleSelectVisualTheme(th.id)}
                          title={th.description}
                          className={`flex items-center gap-1.5 rounded-md px-2 py-1 text-[11px] font-medium transition ${
                            active
                              ? 'bg-white/14 text-white border border-[var(--k-accent)]/50'
                              : 'text-[var(--k-muted)] hover:text-white hover:bg-white/6 border border-transparent'
                          }`}
                        >
                          <span
                            style={{
                              backgroundColor: th.swatchBg,
                              borderColor: th.swatchAccent,
                            }}
                            className="h-2.5 w-2.5 rounded-full border shrink-0"
                          />
                          <span>{themeShortLabel(language, th.id, th.shortLabel)}</span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* Font Size, Page Orientation, Live Edit & Windows File Association */}
                <div className="flex flex-wrap items-center gap-1.5">
                  <div className="k-seg k-seg--sm" role="radiogroup">
                    <span className="k-seg__th" />
                    {(['compact', 'normal', 'large'] as const).map((sz) => (
                      <button
                        key={sz}
                        type="button"
                        role="radio"
                        aria-checked={(markdownSource.fontScale || 'normal') === sz}
                        onClick={() =>
                          handleUpdateMarkdownPresentation(
                            readingComfortMode,
                            sz,
                            markdownSource.orientation || 'portrait'
                          )
                        }
                        title="Ajuster la taille de police du Markdown"
                      >
                        <span className="k-lab">{sz === 'compact' ? 'A-' : sz === 'normal' ? 'A' : 'A+'}</span>
                      </button>
                    ))}
                  </div>

                  <button
                    type="button"
                    onClick={() => {
                      const nextOrient =
                        markdownSource.orientation === 'landscape'
                          ? 'portrait'
                          : 'landscape';
                      handleUpdateMarkdownPresentation(
                        readingComfortMode,
                        markdownSource.fontScale || 'normal',
                        nextOrient
                      );
                    }}
                    className="k-btn py-1 px-2 text-[11px]"
                    title="Basculer entre A4 Portrait et A4 Paysage (idéal pour les grands tableaux et blocs de code)"
                  >
                    <RotateCw className="h-3 w-3" />
                    <span>
                      {markdownSource.orientation === 'landscape'
                        ? 'Paysage'
                        : 'Portrait'}
                    </span>
                  </button>

                  <button
                    type="button"
                    onClick={() => setMdLiveEditorOpen((v) => !v)}
                    className={`k-btn py-1 px-2.5 text-[11px] ${
                      mdLiveEditorOpen ? 'is-active' : ''
                    }`}
                    title="Modifier le texte Markdown en direct"
                  >
                    <Pencil className="h-3 w-3" />
                    <span>Éditer .MD</span>
                  </button>

                  {window.kaonaDesktop?.associateFilesWindows && (
                    <button
                      type="button"
                      onClick={async () => {
                        const res = await window.kaonaDesktop?.associateFilesWindows({
                          openDefaultAppsSettings: true,
                        });
                        showToast(
                          res?.message ||
                            'Kaona Files associé aux fichiers .MD et .PDF dans Windows !'
                        );
                      }}
                      className="k-btn k-btn--soft py-1 px-2.5 text-[11px]"
                      title="Définir Kaona Files comme application par défaut dans Windows pour ouvrir les fichiers .MD"
                    >
                      <Check className="h-3 w-3" />
                      <span>Ouvrir .MD par défaut</span>
                    </button>
                  )}
                </div>
              </div>

              {mdLiveEditorOpen && (
                <div className="pt-1 border-t border-white/8 space-y-2">
                  <textarea
                    value={markdownSource.rawText}
                    onChange={(e) => {
                      const nextVal = e.target.value;
                      setMarkdownSource((prev) =>
                        prev ? { ...prev, rawText: nextVal } : null
                      );
                    }}
                    rows={7}
                    className="k-input w-full font-mono text-xs leading-relaxed p-2.5"
                    placeholder="# Modifiez votre fichier Markdown ici..."
                  />
                  <div className="flex items-center justify-end gap-2">
                    <button
                      type="button"
                      onClick={() => setMdLiveEditorOpen(false)}
                      className="k-btn py-1 px-2.5 text-[11px]"
                    >
                      Fermer l’éditeur
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        handleUpdateMarkdownPresentation(
                          readingComfortMode,
                          markdownSource.fontScale || 'normal',
                          markdownSource.orientation || 'portrait',
                          markdownSource.rawText,
                          markdownSource.title
                        );
                        showToast('Pages PDF mises à jour depuis le Markdown');
                      }}
                      className="k-btn k-btn--primary py-1 px-3 text-[11px]"
                    >
                      <Check className="h-3 w-3" />
                      Actualiser le rendu
                    </button>
                  </div>
                </div>
              )}
            </div>
          )}

          {/* CONTEXTUAL SMART AUTO-SNAP HIGHLIGHTER BAR */}
          {(activeTool === 'highlight' ||
            annotations.some((a) => a.type === 'highlight' && a.isTemporary)) && (
            <div className="k-glass-bar mx-4 mb-2 px-3 py-1.5 rounded-xl border flex flex-wrap items-center justify-between gap-2 shrink-0">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="font-semibold text-[var(--k-accent)] flex items-center gap-1.5">
                  <Highlighter className="h-3.5 w-3.5" />
                  Surligneur
                </span>

                <label className="flex items-center gap-1.5 rounded-lg bg-black/30 border border-white/8 px-2 py-0.5 cursor-pointer">
                  <input
                    type="checkbox"
                    checked={highlightAutoSnap}
                    onChange={(e) => setHighlightAutoSnap(e.target.checked)}
                    className="h-3 w-3 accent-[var(--k-accent)]"
                  />
                  <span className="text-[11px] text-[var(--k-muted)]">
                    Auto-Snap Texte
                  </span>
                </label>

                <div className="flex items-center rounded-lg bg-black/35 p-0.5 border border-white/8">
                  <button
                    type="button"
                    onClick={() => setHighlightIsTemporary(false)}
                    className={`rounded-md px-2 py-0.5 text-[11px] font-medium transition ${
                      !highlightIsTemporary
                        ? 'bg-white/12 text-white'
                        : 'text-[var(--k-dim)] hover:text-white'
                    }`}
                  >
                    Permanent
                  </button>
                  <button
                    type="button"
                    onClick={() => setHighlightIsTemporary(true)}
                    className={`rounded-md px-2 py-0.5 text-[11px] font-medium transition ${
                      highlightIsTemporary
                        ? 'bg-white/12 text-white'
                        : 'text-[var(--k-dim)] hover:text-white'
                    }`}
                  >
                    Temporaire
                  </button>
                </div>

                <div className="flex items-center gap-1 pl-1">
                  {['#facc15', '#4ade80', '#38bdf8', '#f472b6', '#fb923c'].map(
                    (c) => (
                      <button
                        key={c}
                        type="button"
                        onClick={() => setHighlightColor(c)}
                        style={{ backgroundColor: c }}
                        className={`h-3.5 w-3.5 rounded-full border ${
                          highlightColor === c
                            ? 'border-white scale-110 ring-1 ring-white/50'
                            : 'border-black/40 opacity-70 hover:opacity-100'
                        }`}
                        title={`Couleur ${c}`}
                      />
                    )
                  )}
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {annotations.some((a) => a.type === 'highlight') && (
                  <button
                    type="button"
                    onClick={() => {
                      const texts = annotations
                        .filter(
                          (a) =>
                            a.type === 'highlight' &&
                            (a.snappedText || a.text)
                        )
                        .map((a) => a.snappedText || a.text)
                        .join('\n');
                      if (texts) {
                        navigator.clipboard.writeText(texts).catch(() => {});
                        showToast('Texte surligné copié dans le presse-papiers');
                      } else {
                        showToast(
                          'Tracez un surlignage sur du texte avec Auto-Snap activé pour pouvoir le copier'
                        );
                      }
                    }}
                    className="k-btn py-1 px-2 text-[11px]"
                  >
                    <Copy className="h-3 w-3" />
                    Copier le texte
                  </button>
                )}

                {annotations.some(
                  (a) => a.type === 'highlight' && a.isTemporary
                ) && (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        pushUndo();
                        setAnnotations((prev) =>
                          prev.map((a) =>
                            a.type === 'highlight' && a.isTemporary
                              ? { ...a, isTemporary: false }
                              : a
                          )
                        );
                        showToast(
                          'Tous les surlignages temporaires sont désormais permanents'
                        );
                      }}
                      className="k-btn k-btn--soft py-1 px-2 text-[11px]"
                    >
                      Rendre permanent
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        pushUndo();
                        setAnnotations((prev) =>
                          prev.map((a) =>
                            a.type === 'highlight' && a.isTemporary
                              ? {
                                  ...a,
                                  type: 'redact',
                                  isTemporary: false,
                                  color: '#f8fafc',
                                  backgroundColor: '#09090b',
                                }
                              : a
                          )
                        );
                        showToast(
                          'Surlignages temporaires convertis en Caviardage RGPD'
                        );
                      }}
                      className="k-btn py-1 px-2 text-[11px]"
                    >
                      Caviarder
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        pushUndo();
                        setAnnotations((prev) =>
                          prev.filter(
                            (a) => !(a.type === 'highlight' && a.isTemporary)
                          )
                        );
                        showToast('Surlignages temporaires effacés');
                      }}
                      className="k-btn k-btn--ghost py-1 px-2 text-[11px]"
                    >
                      <Trash2 className="h-3 w-3" />
                      Effacer
                    </button>
                  </>
                )}

                {activeTool === 'highlight' && (
                  <button
                    type="button"
                    onClick={() => setActiveTool('select')}
                    className="k-btn k-btn k-btn--icon--ghost p-1"
                    title="Quitter le mode surligneur"
                  >
                    <XIcon className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            </div>
          )}

          {/* CONTEXTUAL MAGIC CHAMELEON ERASER BAR */}
          {activeTool === 'magic-eraser' && (
            <div className="k-glass-bar mx-4 mb-2 px-3 py-1.5 rounded-xl border flex flex-wrap items-center justify-between gap-2 shrink-0">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="font-semibold text-[var(--k-accent)] flex items-center gap-1.5">
                  <Sparkles className="h-3.5 w-3.5" />
                  Gomme Caméléon
                </span>

                <div className="flex flex-wrap items-center rounded-lg bg-black/35 p-0.5 border border-white/8 gap-0.5">
                  <button
                    type="button"
                    onClick={() => setMagicEraserMode('chameleon-grain')}
                    className={`rounded-md px-2 py-0.5 text-[11px] font-medium transition ${
                      magicEraserMode === 'chameleon-grain'
                        ? 'bg-white/12 text-white'
                        : 'text-[var(--k-dim)] hover:text-white'
                    }`}
                  >
                    Fond & Grain Papier Auto
                  </button>
                  <button
                    type="button"
                    onClick={() => setMagicEraserMode('remove-colored-ink')}
                    className={`rounded-md px-2 py-0.5 text-[11px] font-medium transition ${
                      magicEraserMode === 'remove-colored-ink'
                        ? 'bg-white/12 text-white'
                        : 'text-[var(--k-dim)] hover:text-white'
                    }`}
                  >
                    Retirer Tampon/Stylo (Garder Texte Noir)
                  </button>
                  <button
                    type="button"
                    onClick={() => setMagicEraserMode('feather-inpaint')}
                    className={`rounded-md px-2 py-0.5 text-[11px] font-medium transition ${
                      magicEraserMode === 'feather-inpaint'
                        ? 'bg-white/12 text-white'
                        : 'text-[var(--k-dim)] hover:text-white'
                    }`}
                  >
                    Lissage Doux
                  </button>
                </div>
              </div>

              <div className="flex items-center gap-1.5">
                {annotations.some((a) => a.type === 'magic-eraser') && (
                  <button
                    type="button"
                    onClick={() => {
                      pushUndo();
                      setAnnotations((prev) =>
                        prev.filter((a) => a.type !== 'magic-eraser')
                      );
                      showToast('Patchs Gomme Magique retirés');
                    }}
                    className="k-btn k-btn--ghost py-1 px-2 text-[11px]"
                  >
                    <Trash2 className="h-3 w-3" />
                    Effacer les patchs
                  </button>
                )}
                <button
                  type="button"
                  onClick={() => setActiveTool('select')}
                  className="k-btn k-btn k-btn--icon--ghost p-1"
                  title="Quitter le mode Gomme Magique"
                >
                  <XIcon className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          )}

          {/* CONTEXTUAL VISUAL PARAGRAPH TRANSLATOR ("SUR PLACE") BAR */}
          {(activeTool === 'translate' ||
            annotations.some((a) => a.type === 'translation')) && (
            <div className="k-glass-bar mx-4 mb-2 px-3 py-1.5 rounded-xl border flex flex-wrap items-center justify-between gap-2 shrink-0">
              <div className="flex flex-wrap items-center gap-2 text-xs">
                <span className="font-semibold text-[var(--k-accent)] flex items-center gap-1.5">
                  <Languages className="h-3.5 w-3.5" />
                  Traducteur
                </span>

                <div className="flex items-center gap-1 rounded-lg bg-black/35 px-2 py-0.5 border border-white/8">
                  <KaonaSelect
                    value={translateSourceLang}
                    onChange={(e) => setTranslateSourceLang(e.target.value)}
                    className="bg-transparent text-[11px] text-white font-medium focus:outline-none cursor-pointer"
                    title="Langue source du document"
                  >
                    <option value="auto" className="bg-slate-900">
                      Détection Auto
                    </option>
                    {TRANSLATION_LANGUAGES.map((l) => (
                      <option key={l.code} value={l.code} className="bg-slate-900">
                        {l.label}
                      </option>
                    ))}
                  </KaonaSelect>
                  <span className="text-[var(--k-accent)] font-bold px-1">→</span>
                  <KaonaSelect
                    value={translateTargetLang}
                    onChange={(e) =>
                      setTranslateTargetLang(
                        e.target.value as TranslationLanguageCode
                      )
                    }
                    className="bg-transparent text-[11px] text-[var(--k-accent)] font-semibold focus:outline-none cursor-pointer"
                    title="Langue cible de la traduction"
                  >
                    {TRANSLATION_LANGUAGES.map((l) => (
                      <option key={l.code} value={l.code} className="bg-slate-900">
                        {l.label}
                      </option>
                    ))}
                  </KaonaSelect>
                </div>

                <div className="flex items-center rounded-lg bg-black/35 p-0.5 border border-white/8">
                  <button
                    type="button"
                    onClick={() => setTranslateDisplayMode('in-place')}
                    className={`rounded-md px-2 py-0.5 text-[11px] font-medium transition ${
                      translateDisplayMode === 'in-place'
                        ? 'bg-white/12 text-white'
                        : 'text-[var(--k-dim)] hover:text-white'
                    }`}
                  >
                    Sur Place
                  </button>
                  <button
                    type="button"
                    onClick={() => setTranslateDisplayMode('bilingual-card')}
                    className={`rounded-md px-2 py-0.5 text-[11px] font-medium transition ${
                      translateDisplayMode === 'bilingual-card'
                        ? 'bg-white/12 text-white'
                        : 'text-[var(--k-dim)] hover:text-white'
                    }`}
                  >
                    Bulle Bilingue
                  </button>
                </div>

                <div className="flex items-center rounded-lg bg-black/35 p-0.5 border border-white/8">
                  <button
                    type="button"
                    onClick={() => setTranslateIsTemporary(false)}
                    className={`rounded-md px-2 py-0.5 text-[11px] font-medium transition ${
                      !translateIsTemporary
                        ? 'bg-white/12 text-white'
                        : 'text-[var(--k-dim)] hover:text-white'
                    }`}
                  >
                    Gravé PDF
                  </button>
                  <button
                    type="button"
                    onClick={() => setTranslateIsTemporary(true)}
                    className={`rounded-md px-2 py-0.5 text-[11px] font-medium transition ${
                      translateIsTemporary
                        ? 'bg-white/12 text-white'
                        : 'text-[var(--k-dim)] hover:text-white'
                    }`}
                  >
                    Temporaire
                  </button>
                </div>
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                <button
                  type="button"
                  disabled={isTranslatingFullPage}
                  onClick={handleTranslateFullActivePage}
                  className="k-btn k-btn--soft py-1 px-2.5 text-[11px]"
                >
                  <Sparkles className="h-3 w-3" />
                  {isTranslatingFullPage
                    ? 'Traduction en cours…'
                    : `Traduire toute la Page ${activePageIndex + 1}`}
                </button>

                {annotations.some((a) => a.type === 'translation') && (
                  <>
                    <button
                      type="button"
                      onClick={() => {
                        const allTranslated = annotations
                          .filter((a) => a.type === 'translation' && a.text)
                          .map((a) => a.text)
                          .join('\n\n');
                        if (allTranslated) {
                          navigator.clipboard.writeText(allTranslated).catch(() => {});
                          showToast('Toutes les traductions ont été copiées');
                        }
                      }}
                      className="k-btn py-1 px-2 text-[11px]"
                    >
                      <Copy className="h-3 w-3" />
                      Copier
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        pushUndo();
                        setAnnotations((prev) =>
                          prev.filter((a) => a.type !== 'translation')
                        );
                        showToast('Calques de traduction retirés');
                      }}
                      className="k-btn k-btn--ghost py-1 px-2 text-[11px]"
                    >
                      <Trash2 className="h-3 w-3" />
                      Effacer
                    </button>
                  </>
                )}

                {activeTool === 'translate' && (
                  <button
                    type="button"
                    onClick={() => setActiveTool('select')}
                    className="k-btn k-btn k-btn--icon--ghost p-1"
                    title="Quitter le mode traducteur"
                  >
                    <XIcon className="h-3.5 w-3.5" />
                  </button>
                )}
              </div>
            </div>
          )}

          {/* FLOATING FULL-TEXT SEARCH & RGPD 1-CLICK REDACT/HIGHLIGHT BAR (Ctrl+F) */}
          {searchOpen && (
            <div className="k-glass-bar mx-4 mb-2 px-3 py-1.5 rounded-xl border flex flex-wrap items-center justify-between gap-2 shrink-0">
              <div className="flex flex-wrap items-center gap-2">
                <div className="relative flex items-center">
                  <Search className="h-3.5 w-3.5 text-[var(--k-accent)] absolute left-2.5 pointer-events-none" />
                  <input
                    type="text"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === 'Enter') {
                        handleRunSearch(searchQuery, 'text');
                      }
                    }}
                    placeholder="Rechercher un mot, nom, montant (Entrée)…"
                    className="rounded-lg border border-white/12 bg-black/45 pl-8 pr-3 py-1 text-xs text-white w-60 focus:border-[var(--k-accent)] focus:outline-none"
                    autoFocus
                  />
                </div>

                <button
                  type="button"
                  onClick={() => handleRunSearch(searchQuery, 'text')}
                  className="k-btn k-btn--soft py-1 px-2.5 text-xs"
                >
                  Chercher
                </button>

                <div className="h-3.5 w-px bg-white/10 mx-0.5" />

                <span className="text-[10.5px] text-[var(--k-dim)] font-semibold uppercase">
                  RGPD :
                </span>
                {[
                  { id: 'rgpd-email', label: 'Emails' },
                  { id: 'rgpd-phone', label: 'Téléphones' },
                  { id: 'rgpd-iban', label: 'IBAN' },
                  { id: 'rgpd-nir', label: 'N° Sécu' },
                ].map((pat) => (
                  <button
                    key={pat.id}
                    type="button"
                    onClick={() =>
                      handleRunSearch(
                        '',
                        pat.id as 'rgpd-email' | 'rgpd-phone' | 'rgpd-iban' | 'rgpd-nir'
                      )
                    }
                    className="k-btn py-1 px-2 text-[11px]"
                  >
                    {pat.label}
                  </button>
                ))}
              </div>

              <div className="flex flex-wrap items-center gap-1.5">
                {searchMatches.length > 0 && (
                  <>
                    <div className="flex items-center gap-1 rounded-lg bg-black/35 px-2 py-0.5 border border-white/10 text-xs">
                      <button
                        type="button"
                        onClick={() => {
                          const prevIdx =
                            (activeMatchIdx - 1 + searchMatches.length) %
                            searchMatches.length;
                          setActiveMatchIdx(prevIdx);
                          setActivePageIndex(searchMatches[prevIdx].pageIndex);
                        }}
                        className="p-0.5 text-white/70 hover:text-white"
                      >
                        <ChevronLeft className="rtl-flip h-3.5 w-3.5" />
                      </button>
                      <span className="font-mono text-[11px] text-[var(--k-accent)] px-1">
                        {activeMatchIdx + 1}/{searchMatches.length}
                      </span>
                      <button
                        type="button"
                        onClick={() => {
                          const nextIdx = (activeMatchIdx + 1) % searchMatches.length;
                          setActiveMatchIdx(nextIdx);
                          setActivePageIndex(searchMatches[nextIdx].pageIndex);
                        }}
                        className="p-0.5 text-white/70 hover:text-white"
                      >
                        <ChevronRight className="rtl-flip h-3.5 w-3.5" />
                      </button>
                    </div>

                    <button
                      type="button"
                      onClick={() => handleBatchHighlightOrRedactMatches('highlight')}
                      className="k-btn py-1 px-2 text-[11px]"
                    >
                      <Highlighter className="h-3 w-3" />
                      Tout surligner ({searchMatches.length})
                    </button>

                    <button
                      type="button"
                      onClick={() => handleBatchHighlightOrRedactMatches('redact')}
                      className="k-btn k-btn--soft py-1 px-2 text-[11px]"
                    >
                      <Shield className="h-3 w-3" />
                      Tout caviarder ({searchMatches.length})
                    </button>
                  </>
                )}

                <button
                  type="button"
                  onClick={() => {
                    setSearchOpen(false);
                    setSearchMatches([]);
                  }}
                  className="k-btn k-btn k-btn--icon--ghost p-1"
                  title="Fermer la recherche"
                >
                  <XIcon className="h-3.5 w-3.5" />
                </button>
              </div>
            </div>
          )}

          {/* CENTER PDF CANVAS VIEWPORT + OPTIONAL SPLIT VIEW PANE */}
          <div className="flex-1 flex min-h-0 overflow-hidden">
          <main
            ref={mainViewportRef}
            onTouchStart={(e) => {
              if (e.touches.length === 2) {
                touchSwipeStartRef.current = null;
                const dx = e.touches[0].clientX - e.touches[1].clientX;
                const dy = e.touches[0].clientY - e.touches[1].clientY;
                pinchZoomRef.current = {
                  startDist: Math.max(20, Math.hypot(dx, dy)),
                  startZoom: zoom,
                };
                return;
              }
              if (e.touches.length !== 1) {
                touchSwipeStartRef.current = null;
                return;
              }
              if (activeTool !== 'select' && activeTool !== 'pan') {
                touchSwipeStartRef.current = null;
                return;
              }
              const el = e.currentTarget;
              const t0 = e.touches[0];
              touchSwipeStartRef.current = {
                x: t0.clientX,
                y: t0.clientY,
                time: Date.now(),
                startScrollLeft: el.scrollLeft,
                maxScrollLeft: Math.max(0, el.scrollWidth - el.clientWidth),
              };
            }}
            onTouchMove={(e) => {
              if (e.touches.length === 2 && pinchZoomRef.current) {
                const dx = e.touches[0].clientX - e.touches[1].clientX;
                const dy = e.touches[0].clientY - e.touches[1].clientY;
                const dist = Math.max(12, Math.hypot(dx, dy));
                const ratio = dist / pinchZoomRef.current.startDist;
                const nextZoom = Math.max(
                  0.25,
                  Math.min(3.0, +(pinchZoomRef.current.startZoom * ratio).toFixed(2))
                );
                setZoom(nextZoom);
              }
            }}
            onTouchEnd={(e) => {
              if (e.touches.length < 2) {
                pinchZoomRef.current = null;
              }
              const start = touchSwipeStartRef.current;
              touchSwipeStartRef.current = null;
              if (!start || pages.length <= 1 || continuousScrollMode) return;
              const tEnd = e.changedTouches[0];
              if (!tEnd) return;
              const dx = tEnd.clientX - start.x;
              const dy = tEnd.clientY - start.y;
              const elapsed = Date.now() - start.time;
              if (elapsed < 650 && Math.abs(dx) > 58 && Math.abs(dx) > Math.abs(dy) * 1.6) {
                // Only turn page when horizontal pan is already at the corresponding edge (so zoomed pages pan freely!)
                if (
                  dx < 0 &&
                  activePageIndex < pages.length - 1 &&
                  start.startScrollLeft >= start.maxScrollLeft - 8
                ) {
                  navigateToPage(activePageIndex + 1);
                } else if (
                  dx > 0 &&
                  activePageIndex > 0 &&
                  start.startScrollLeft <= 8
                ) {
                  navigateToPage(activePageIndex - 1);
                }
              }
            }}
            onTouchCancel={() => {
              pinchZoomRef.current = null;
              touchSwipeStartRef.current = null;
            }}
            onPointerDown={(e) => {
              if (activeTool === 'pan' || isSpacePanning || e.button === 1) {
                e.preventDefault();
                const el = mainViewportRef.current;
                if (!el) return;
                setIsPanningDrag(true);
                panDragRef.current = {
                  startX: e.clientX,
                  startY: e.clientY,
                  scrollLeft: el.scrollLeft,
                  scrollTop: el.scrollTop,
                };
              }
            }}
            onPointerMove={(e) => {
              if (!panDragRef.current || !mainViewportRef.current) return;
              const dx = e.clientX - panDragRef.current.startX;
              const dy = e.clientY - panDragRef.current.startY;
              mainViewportRef.current.scrollLeft = panDragRef.current.scrollLeft - dx;
              mainViewportRef.current.scrollTop = panDragRef.current.scrollTop - dy;
            }}
            onPointerUp={() => {
              if (panDragRef.current) {
                panDragRef.current = null;
                setIsPanningDrag(false);
              }
            }}
            onPointerLeave={() => {
              if (panDragRef.current) {
                panDragRef.current = null;
                setIsPanningDrag(false);
              }
            }}
            onScroll={(e) => {
              if (
                !continuousScrollMode ||
                pages.length <= 1 ||
                isProgrammaticScrollRef.current
              ) {
                return;
              }
              const container = e.currentTarget;
              const containerRect = container.getBoundingClientRect();
              const focusLineY = containerRect.top + containerRect.height * 0.36;

              let bestIdx = activePageIndex;
              let bestDist = Infinity;

              for (let idx = 0; idx < pages.length; idx++) {
                const el = pageContainerRefs.current.get(idx);
                if (!el) continue;
                const r = el.getBoundingClientRect();
                if (r.top <= focusLineY && r.bottom >= focusLineY) {
                  bestIdx = idx;
                  bestDist = 0;
                  break;
                }
                const dist = Math.min(
                  Math.abs(r.top - focusLineY),
                  Math.abs(r.bottom - focusLineY)
                );
                if (dist < bestDist) {
                  bestDist = dist;
                  bestIdx = idx;
                }
              }

              if (bestIdx !== activePageIndex) {
                setActivePageIndex(bestIdx);
              }
            }}
            onWheel={(e) => {
              // Smooth Ctrl+Wheel / Pinch Zoom!
              if (e.ctrlKey || e.metaKey) {
                e.preventDefault();
                const delta = e.deltaY < 0 ? 0.1 : -0.1;
                setZoom((z) =>
                  Math.max(0.25, Math.min(3.0, +(z + delta).toFixed(2)))
                );
                return;
              }

              // In Single-Page / Single-Spread view, scrolling past the bottom or top edge automatically switches to the next/previous page or spread!
              if (continuousScrollMode || pages.length <= 1) return;
              const el = e.currentTarget;
              const now = Date.now();
              if (now - lastWheelPageTurnRef.current < 280) return;

              const atBottom =
                el.scrollTop + el.clientHeight >= el.scrollHeight - 8;
              const atTop = el.scrollTop <= 8;

              if (e.deltaY > 25 && atBottom) {
                const nextIdx = spreadTwoPageMode
                  ? spreadRows[activeSpreadRowIdx + 1]?.[0]
                  : activePageIndex < pages.length - 1
                  ? activePageIndex + 1
                  : undefined;
                if (typeof nextIdx === 'number') {
                  lastWheelPageTurnRef.current = now;
                  setActivePageIndex(nextIdx);
                  setSelectedAnnotationId(null);
                  requestAnimationFrame(() => {
                    if (mainViewportRef.current) {
                      mainViewportRef.current.scrollTop = 0;
                    }
                  });
                }
              } else if (e.deltaY < -25 && atTop) {
                const prevIdx = spreadTwoPageMode
                  ? spreadRows[activeSpreadRowIdx - 1]?.[0]
                  : activePageIndex > 0
                  ? activePageIndex - 1
                  : undefined;
                if (typeof prevIdx === 'number') {
                  lastWheelPageTurnRef.current = now;
                  setActivePageIndex(prevIdx);
                  setSelectedAnnotationId(null);
                  requestAnimationFrame(() => {
                    if (mainViewportRef.current) {
                      mainViewportRef.current.scrollTop =
                        mainViewportRef.current.scrollHeight;
                    }
                  });
                }
              }
            }}
            style={{
              paddingBottom: isMobileViewport
                ? zenMode
                  ? 'calc(var(--k-safe-bottom, 0px) + 5.25rem)'
                  : 'calc(var(--k-safe-bottom, 0px) + 5.75rem)'
                : undefined,
              WebkitOverflowScrolling: 'touch',
            }}
            className={`flex-1 min-h-0 overflow-auto p-2 sm:p-6 transition-colors ${
              lightBackdrop ? 'bg-[#d8dbe2]/85' : 'bg-transparent'
            } ${
              isPanningDrag
                ? 'cursor-grabbing'
                : activeTool === 'pan' || isSpacePanning
                ? 'cursor-grab'
                : ''
            }`}
          >
            {pages.length > 0 ? (
              continuousScrollMode && spreadRows.length > 1 ? (
                <div className="w-fit mx-auto flex flex-col items-center gap-6 pb-16">
                  {spreadRows.map((row) => {
                    const isPairedRow = row.length > 1;
                    const rowZoom = isPairedRow
                      ? Math.max(0.42, +(zoom * 0.78).toFixed(2))
                      : zoom;

                    return (
                      <div
                        key={row.map((idx) => pages[idx]?.id || idx).join('_')}
                        className="flex items-start justify-center gap-2 relative"
                      >
                        {row.map((pIdx, posInRow) => {
                          const pageItem = pages[pIdx];
                          if (!pageItem) return null;
                          const srcDoc = sourceDocs.find(
                            (s) => s.id === pageItem.sourceDocId
                          );
                          const pageAnns = annotations.filter(
                            (a) => a.pageId === pageItem.id
                          );
                          const isCurrentPage = pIdx === activePageIndex;

                          return (
                            <React.Fragment key={pageItem.id}>
                              {isPairedRow && posInRow === 1 && (
                                <div
                                  className="self-stretch w-1.5 rounded-full bg-gradient-to-r from-black/50 via-white/12 to-black/50 my-7 pointer-events-none shrink-0"
                                  aria-hidden="true"
                                />
                              )}
                              <div
                                ref={(node) => {
                                  if (node) pageContainerRefs.current.set(pIdx, node);
                                  else pageContainerRefs.current.delete(pIdx);
                                }}
                                onContextMenu={(e) => {
                                  if (activeTool === 'eyedropper') return;
                                  e.preventDefault();
                                  e.stopPropagation();
                                  const rect = e.currentTarget.getBoundingClientRect();
                                  const nx = Math.max(
                                    0.05,
                                    Math.min(0.84, (e.clientX - rect.left) / Math.max(1, rect.width))
                                  );
                                  const ny = Math.max(
                                    0.05,
                                    Math.min(0.88, (e.clientY - rect.top) / Math.max(1, rect.height))
                                  );
                                  setActivePageIndex(pIdx);
                                  setContextMenu({
                                    x: e.clientX,
                                    y: e.clientY,
                                    kind: 'canvas',
                                    pageIdx: pIdx,
                                    normX: nx,
                                    normY: ny,
                                  });
                                }}
                                className="flex flex-col items-center gap-1.5"
                              >
                                <div className="flex items-center justify-between w-full px-1">
                                  <span
                                    className={`text-[10.5px] font-mono uppercase tracking-wider px-2 py-0.5 rounded-md border transition ${
                                      isCurrentPage
                                        ? 'bg-[rgba(var(--k-accent-rgb),0.14)] border-[var(--k-accent)]/40 text-[var(--k-accent)] font-semibold'
                                        : 'bg-black/30 border-white/8 text-[var(--k-dim)]'
                                    }`}
                                  >
                                    {t('sidebar.pages')} {pIdx + 1} / {pages.length}
                                  </span>
                                  {pageAnns.length > 0 && (
                                    <span className="text-[10px] font-mono text-[var(--k-muted)]">
                                      {t('app.elementsCount', { count: pageAnns.length })}
                                    </span>
                                  )}
                                </div>

                                <VirtualizedPageSlot
                                  page={pageItem}
                                  pageIndex={pIdx}
                                  activePageIndex={activePageIndex}
                                  totalPages={pages.length}
                                  zoom={rowZoom}
                                  scrollRoot={mainViewportRef.current}
                                >
                                  <PdfPageEditor
                                    page={pageItem}
                                    pageNumber={pIdx + 1}
                                    sourceDoc={srcDoc}
                                    zoom={rowZoom}
                                    activeTool={isSpacePanning ? 'pan' : activeTool}
                                    annotations={pageAnns}
                                    selectedAnnotationId={selectedAnnotationId}
                                    watermark={watermark}
                                    magic={magic}
                                    readingComfortMode={readingComfortMode}
                                    searchMatches={searchMatches.filter(
                                      (m) => m.pageId === pageItem.id
                                    )}
                                    activeSearchMatchId={
                                      searchMatches[activeMatchIdx]?.id || null
                                    }
                                    freehandColor={freehandColor}
                                    freehandStrokeWidth={freehandStrokeWidth}
                                    magnifierEnabled={magnifierEnabled}
                                    magnifierZoom={magnifierZoom}
                                    highlightAutoSnap={highlightAutoSnap}
                                    highlightIsTemporary={highlightIsTemporary}
                                    highlightColor={highlightColor}
                                    magicEraserMode={magicEraserMode}
                                    translateSourceLang={translateSourceLang}
                                    translateTargetLang={translateTargetLang}
                                    translateDisplayMode={translateDisplayMode}
                                    translateIsTemporary={translateIsTemporary}
                                    isActivePage={isCurrentPage}
                                    onActivatePage={() => {
                                      if (activePageIndex !== pIdx) {
                                        setActivePageIndex(pIdx);
                                      }
                                    }}
                                    onSelectAnnotation={setSelectedAnnotationId}
                                    onUpdateAnnotation={handleUpdateAnnotation}
                                    onCommitUndoSnapshot={pushUndo}
                                    onDeleteAnnotation={handleDeleteAnnotation}
                                    onDuplicateAnnotation={handleDuplicateAnnotation}
                                    onApplyAnnotationToAllPages={
                                      handleApplyAnnotationToAllPages
                                    }
                                    onCanvasClickPlace={(nx, ny) =>
                                      handleCanvasClickPlace(nx, ny, pIdx)
                                    }
                                    onDropSignatureAt={(sigId, nx, ny) =>
                                      handleDropSignatureAt(sigId, nx, ny, pIdx)
                                    }
                                    onDropAutofillTextAt={(txt, nx, ny) =>
                                      handleDropAutofillTextAt(txt, nx, ny, pIdx)
                                    }
                                    onApplyCropBox={handleApplyCropBox}
                                    onAutoCropPage={handleAutoCropPage}
                                    onAddAnnotation={(ann) => {
                                      pushUndo();
                                      if (activePageIndex !== pIdx) {
                                        setActivePageIndex(pIdx);
                                      }
                                      setAnnotations((prev) => [...prev, ann]);
                                      setSelectedAnnotationId(ann.id);
                                    }}
                                    onSampleColorAndFont={(sample) => {
                                      setInspectedSamples((prev) => [
                                        sample,
                                        ...prev.slice(0, 29),
                                      ]);
                                      showToast(
                                        sample.fontFamilyClean
                                          ? `${sample.hex} • ${sample.fontFamilyClean} (${sample.fontSizePt}pt)`
                                          : `${sample.hex} (${sample.rgb})`
                                      );
                                    }}
                                    onTranslateStatus={showToast}
                                    inlineFormValues={inlineFormValues}
                                    onChangeInlineFormField={handleInlineFormWidgetChange}
                                    onJumpToSourcePage={handleJumpToSourcePage}
                                    onPointerHoverNormalized={(nx, ny) => {
                                      lastHoverNormRef.current = { x: nx, y: ny };
                                    }}
                                    authorName={cryptoSeal.signerFullName || 'Relecteur'}
                                    onCaptureSnippet={handleCaptureSnippet}
                                  />
                                </VirtualizedPageSlot>
                              </div>
                            </React.Fragment>
                          );
                        })}
                      </div>
                    );
                  })}
                </div>
              ) : activeSpreadRow.length > 0 ? (
                <div className="w-fit mx-auto flex items-start gap-2 pb-14">
                  {activeSpreadRow.map((pIdx, posInRow) => {
                    const pageItem = pages[pIdx];
                    if (!pageItem) return null;
                    const isPairedSpread = activeSpreadRow.length > 1;
                    const spreadZoom = isPairedSpread
                      ? Math.max(0.42, +(zoom * 0.78).toFixed(2))
                      : zoom;
                    const srcDoc = sourceDocs.find(
                      (s) => s.id === pageItem.sourceDocId
                    );
                    const pageAnns = annotations.filter(
                      (a) => a.pageId === pageItem.id
                    );
                    const isCurrentPage = pIdx === activePageIndex;

                    return (
                      <React.Fragment key={pageItem.id}>
                        {isPairedSpread && posInRow === 1 && (
                          <div
                            className="self-stretch w-1.5 rounded-full bg-gradient-to-r from-black/50 via-white/12 to-black/50 my-2 pointer-events-none shrink-0"
                            aria-hidden="true"
                          />
                        )}
                        <div
                          onContextMenu={(e) => {
                            if (activeTool === 'eyedropper') return;
                            e.preventDefault();
                            e.stopPropagation();
                            const rect = e.currentTarget.getBoundingClientRect();
                            const nx = Math.max(
                              0.05,
                              Math.min(0.84, (e.clientX - rect.left) / Math.max(1, rect.width))
                            );
                            const ny = Math.max(
                              0.05,
                              Math.min(0.88, (e.clientY - rect.top) / Math.max(1, rect.height))
                            );
                            setActivePageIndex(pIdx);
                            setContextMenu({
                              x: e.clientX,
                              y: e.clientY,
                              kind: 'canvas',
                              pageIdx: pIdx,
                              normX: nx,
                              normY: ny,
                            });
                          }}
                        >
                          <PdfPageEditor
                            page={pageItem}
                            pageNumber={pIdx + 1}
                            sourceDoc={srcDoc}
                            zoom={spreadZoom}
                            activeTool={isSpacePanning ? 'pan' : activeTool}
                            annotations={pageAnns}
                            selectedAnnotationId={selectedAnnotationId}
                            watermark={watermark}
                            magic={magic}
                            readingComfortMode={readingComfortMode}
                            searchMatches={searchMatches.filter(
                              (m) => m.pageId === pageItem.id
                            )}
                            activeSearchMatchId={
                              searchMatches[activeMatchIdx]?.id || null
                            }
                            freehandColor={freehandColor}
                            freehandStrokeWidth={freehandStrokeWidth}
                            magnifierEnabled={magnifierEnabled}
                            magnifierZoom={magnifierZoom}
                            highlightAutoSnap={highlightAutoSnap}
                            highlightIsTemporary={highlightIsTemporary}
                            highlightColor={highlightColor}
                            magicEraserMode={magicEraserMode}
                            translateSourceLang={translateSourceLang}
                            translateTargetLang={translateTargetLang}
                            translateDisplayMode={translateDisplayMode}
                            translateIsTemporary={translateIsTemporary}
                            isActivePage={isCurrentPage}
                            onActivatePage={() => {
                              if (activePageIndex !== pIdx) {
                                setActivePageIndex(pIdx);
                              }
                            }}
                            onSelectAnnotation={setSelectedAnnotationId}
                            onUpdateAnnotation={handleUpdateAnnotation}
                            onCommitUndoSnapshot={pushUndo}
                            onDeleteAnnotation={handleDeleteAnnotation}
                            onDuplicateAnnotation={handleDuplicateAnnotation}
                            onApplyAnnotationToAllPages={
                              handleApplyAnnotationToAllPages
                            }
                            onCanvasClickPlace={(nx, ny) =>
                              handleCanvasClickPlace(nx, ny, pIdx)
                            }
                            onDropSignatureAt={(sigId, nx, ny) =>
                              handleDropSignatureAt(sigId, nx, ny, pIdx)
                            }
                            onDropAutofillTextAt={(txt, nx, ny) =>
                              handleDropAutofillTextAt(txt, nx, ny, pIdx)
                            }
                            onApplyCropBox={handleApplyCropBox}
                            onAutoCropPage={handleAutoCropPage}
                            onAddAnnotation={(ann) => {
                              pushUndo();
                              if (activePageIndex !== pIdx) {
                                setActivePageIndex(pIdx);
                              }
                              setAnnotations((prev) => [...prev, ann]);
                              setSelectedAnnotationId(ann.id);
                            }}
                            onSampleColorAndFont={(sample) => {
                              setInspectedSamples((prev) => [
                                sample,
                                ...prev.slice(0, 29),
                              ]);
                              showToast(
                                sample.fontFamilyClean
                                  ? `${sample.hex} • ${sample.fontFamilyClean} (${sample.fontSizePt}pt)`
                                  : `${sample.hex} (${sample.rgb})`
                              );
                            }}
                            onTranslateStatus={showToast}
                            inlineFormValues={inlineFormValues}
                            onChangeInlineFormField={handleInlineFormWidgetChange}
                            onJumpToSourcePage={handleJumpToSourcePage}
                            onPointerHoverNormalized={(nx, ny) => {
                              lastHoverNormRef.current = { x: nx, y: ny };
                            }}
                            authorName={cryptoSeal.signerFullName || 'Relecteur'}
                            onCaptureSnippet={handleCaptureSnippet}
                          />
                        </div>
                      </React.Fragment>
                    );
                  })}
                </div>
              ) : null
            ) : null}
          </main>

          {splitViewOpen && pages.length > 0 && (
            <SplitReferencePane
              currentDocLabel={metadata.title || 'Document actif'}
              currentSourceDocs={sourceDocs}
              currentPages={pages}
              otherTabOptions={tabs
                .filter((tb) => tb.id !== activeTabId)
                .map((tb) => ({
                  id: tb.id,
                  label: tb.title,
                  sourceDocs: tb.sourceDocs,
                  pages: tb.pages,
                }))}
              initialPageIndex={Math.min(pages.length - 1, activePageIndex + 1)}
              readingComfortMode={readingComfortMode}
              magic={magic}
              onSyncJumpMainToPage={(pageIdx) => navigateToPage(pageIdx)}
              onClose={() => setSplitViewOpen(false)}
            />
          )}
          </div>

          {/* ZEN READING MODE FLOATING BOTTOM HUD (F11 / ESC) */}
          {zenMode && pages.length > 0 && (
            <div
              style={{
                bottom: 'calc(var(--k-safe-bottom, 0px) + 1.1rem)',
              }}
              className="pointer-events-none fixed left-1/2 -translate-x-1/2 z-40 flex items-center justify-center px-3 w-full max-w-xl"
            >
              <div className="pointer-events-auto k-glass-modal rounded-2xl px-3 py-1.5 border border-white/15 shadow-2xl flex flex-wrap items-center gap-2 text-xs">
                {/* Page / Spread Navigation */}
                <div className="flex items-center gap-1 rounded-lg bg-black/35 px-1.5 py-0.5 border border-white/10">
                  <button
                    type="button"
                    onClick={() => {
                      if (spreadTwoPageMode && !continuousScrollMode) {
                        const prevRow = spreadRows[activeSpreadRowIdx - 1];
                        if (prevRow) navigateToPage(prevRow[0]);
                      } else {
                        navigateToPage(activePageIndex - 1);
                      }
                    }}
                    disabled={
                      spreadTwoPageMode && !continuousScrollMode
                        ? activeSpreadRowIdx <= 0
                        : activePageIndex === 0
                    }
                    className="p-0.5 text-white/70 hover:text-white disabled:opacity-25"
                    title="Page précédente"
                  >
                    <ChevronLeft className="rtl-flip h-3.5 w-3.5" />
                  </button>
                  <span className="font-mono text-[11px] text-white/95 px-1">
                    {spreadTwoPageMode && activeSpreadRow.length === 2
                      ? `${activeSpreadRow[0] + 1}-${activeSpreadRow[1] + 1}/${pages.length}`
                      : `${activePageIndex + 1}/${pages.length}`}
                  </span>
                  <button
                    type="button"
                    onClick={() => {
                      if (spreadTwoPageMode && !continuousScrollMode) {
                        const nextRow = spreadRows[activeSpreadRowIdx + 1];
                        if (nextRow) navigateToPage(nextRow[0]);
                      } else {
                        navigateToPage(activePageIndex + 1);
                      }
                    }}
                    disabled={
                      spreadTwoPageMode && !continuousScrollMode
                        ? activeSpreadRowIdx >= spreadRows.length - 1
                        : activePageIndex >= pages.length - 1
                    }
                    className="p-0.5 text-white/70 hover:text-white disabled:opacity-25"
                    title="Page suivante"
                  >
                    <ChevronRight className="rtl-flip h-3.5 w-3.5" />
                  </button>
                </div>

                {/* 1-Page vs 2-Page Book Spread */}
                {pages.length > 1 && (
                  <button
                    type="button"
                    onClick={() => setSpreadTwoPageMode((v) => !v)}
                    className={`k-btn py-1 px-2 text-[11px] ${
                      spreadTwoPageMode ? 'is-active' : ''
                    }`}
                    title="Basculer entre 1 Page et Vue Livre 2 Pages côte à côte"
                  >
                    <Columns2 className="h-3.5 w-3.5 text-[var(--k-accent)]" />
                    <span>{spreadTwoPageMode ? V('twoPages') : V('onePage')}</span>
                  </button>
                )}

                {/* Quick Reading Theme Cycler */}
                <button
                  type="button"
                  onClick={() => {
                    const cycle: ReadingComfortMode[] = [
                      'normal',
                      'claude-warm',
                      'dark-paper',
                      'oled-black',
                    ];
                    const curIdx = cycle.indexOf(readingComfortMode);
                    const nextMode = cycle[(curIdx + 1) % cycle.length];
                    handleSelectVisualTheme(nextMode);
                  }}
                  className="k-btn py-1 px-2 text-[11px]"
                  title="Changer le thème de confort de lecture (Clair / Ivoire Livre / Sombre / OLED)"
                >
                  <Moon className="h-3.5 w-3.5 text-[var(--k-accent)]" />
                  <span>
                    {themeShortLabel(
                      language,
                      readingComfortMode,
                      PAGE_VISUAL_THEMES.find((th) => th.id === readingComfortMode)?.shortLabel || t('tool.pageTheme')
                    )}
                  </span>
                </button>

                {/* Zoom Controls */}
                <div className="flex items-center gap-0.5 rounded-lg bg-black/35 px-1.5 py-0.5 border border-white/10">
                  <button
                    type="button"
                    onClick={() =>
                      setZoom((z) => Math.max(0.25, +(z - 0.15).toFixed(2)))
                    }
                    className="p-0.5 text-white/70 hover:text-white"
                  >
                    <ZoomOut className="h-3.5 w-3.5" />
                  </button>
                  <button
                    type="button"
                    onClick={handleFitWidth}
                    className="font-mono text-[11px] text-white/90 hover:text-[var(--k-accent)] px-1"
                    title="Ajuster à la largeur (Ctrl+0)"
                  >
                    {Math.round(zoom * 100)}%
                  </button>
                  <button
                    type="button"
                    onClick={() =>
                      setZoom((z) => Math.min(3.0, +(z + 0.15).toFixed(2)))
                    }
                    className="p-0.5 text-white/70 hover:text-white"
                  >
                    <ZoomIn className="h-3.5 w-3.5" />
                  </button>
                </div>

                {/* Neural Voice Reader Toggle */}
                <button
                  type="button"
                  onClick={() => setVoiceReaderOpen((v) => !v)}
                  className={`k-btn py-1 px-2 text-[11px] ${
                    voiceReaderOpen ? 'is-active' : ''
                  }`}
                  title="Lecture vocale neurale"
                >
                  <Volume2 className="h-3.5 w-3.5 text-[var(--k-accent)]" />
                  <span>Voix</span>
                </button>

                {/* Exit Zen Mode */}
                <button
                  type="button"
                  onClick={() => setZenMode(false)}
                  className="k-btn k-btn--primary py-1 px-2.5 text-[11px] font-semibold"
                  title="Quitter le Mode Lecture Zen (F11 ou Échap)"
                >
                  <Minimize2 className="h-3.5 w-3.5" />
                  <span>Quitter Zen</span>
                </button>
              </div>
            </div>
          )}

          {/* VOICE READER & AUDIO SYNTHESIS BAR (NEURAL & MULTI-LANGUAGE) */}
          <VoiceReaderBar
            isOpen={voiceReaderOpen}
            sourceDocs={sourceDocs}
            pages={pages}
            activePageIndex={activePageIndex}
            onSelectPageIndex={setActivePageIndex}
            onClose={() => setVoiceReaderOpen(false)}
          />
        </div>

        {/* RIGHT GLASS INSPECTOR SIDEBAR (COLLAPSIBLE VIA ']', HIDDEN IN ZEN MODE) */}
        {!zenMode && !rightSidebarCollapsed && (
          <aside
            style={{
              paddingTop: isMobileViewport
                ? 'calc(var(--k-safe-top, 0px) + 10px)'
                : undefined,
              paddingBottom: isMobileViewport
                ? 'calc(var(--k-safe-bottom, 0px) + 1rem)'
                : undefined,
            }}
            className="k-glass-side max-md:fixed max-md:inset-y-0 max-md:right-0 max-md:z-50 max-md:w-[min(328px,90vw)] max-md:bg-[#0b0d14]/96 w-[328px] border-l flex flex-col shrink-0"
          >
          {/* Top slot kept clear for the window buttons on desktop (no line through them) */}
          <div className="h-[var(--k-winbar-h,38px)] shrink-0 hidden md:block" />

          {/* Mobile Drawer Header */}
          <div className="flex md:hidden items-center justify-between px-3.5 py-2 border-b border-white/8 shrink-0">
            <span className="text-xs font-semibold text-white">Inspecteur &amp; Export</span>
            <button
              type="button"
              onClick={() => setRightSidebarCollapsed(true)}
              className="h-7 w-7 rounded-full bg-white/[0.06] border border-white/10 flex items-center justify-center text-[var(--k-muted)] active:text-white"
            >
              <XIcon className="h-3.5 w-3.5" />
            </button>
          </div>

          {/* 3-Tab Segmented Header */}
          <div className="px-3 pt-2.5 pb-2 border-b border-white/8">
            <div className="grid grid-cols-3 gap-1 rounded-xl bg-black/35 p-0.5 border border-white/8">
              {(
                [
                  { id: 'sign', label: t('inspector.tab.sign') },
                  { id: 'tools', label: t('inspector.tab.tools') },
                  { id: 'export', label: t('inspector.tab.export') },
                ] as const
              ).map((tb) => {
                const active = rightInspectorTab === tb.id;
                return (
                  <button
                    key={tb.id}
                    type="button"
                    onClick={() => setRightInspectorTab(tb.id)}
                    className={`rounded-lg py-1.5 px-1.5 text-[11px] font-medium transition truncate ${
                      active
                        ? 'bg-white/12 text-white border border-[var(--k-accent)]/40 shadow-sm'
                        : 'text-[var(--k-dim)] hover:text-white border border-transparent'
                    }`}
                  >
                    {tb.label}
                  </button>
                );
              })}
            </div>
          </div>

          {/* Scrollable Tab Body */}
          <div className="flex-1 overflow-y-auto p-3.5 space-y-4">
            {rightInspectorTab === 'sign' && (
              <>
                {/* Signature & Initials Vault */}
                <div className="space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-[10.5px] font-semibold uppercase tracking-widest text-[var(--k-dim)] flex items-center gap-1.5">
                      <PenTool className="h-3.5 w-3.5 text-[var(--k-accent)]" />
                      {t('inspector.signatures')}
                    </span>
                    <button
                      type="button"
                      onClick={() => {
                        setSigModalCategory('signature');
                        setSigModalMode('drawn');
                        setSigModalOpen(true);
                      }}
                      className="k-btn py-0.5 px-2 text-[11px]"
                    >
                      <Plus className="h-3 w-3" />
                      <span>{t('inspector.newSignature')}</span>
                    </button>
                  </div>

                  {vault.length === 0 ? (
                    <div className="k-glass-card p-3.5 text-center space-y-2.5">
                      <p className="text-xs text-[var(--k-dim)] leading-relaxed">
                        {t('inspector.emptyVault')}
                      </p>
                      <button
                        type="button"
                        onClick={() => {
                          setSigModalCategory('signature');
                          setSigModalMode('drawn');
                          setSigModalOpen(true);
                        }}
                        className="k-btn k-btn--soft w-full justify-center py-1.5 text-xs"
                      >
                        <PenTool className="h-3.5 w-3.5" />
                        <span>{t('inspector.createMySignature')}</span>
                      </button>
                    </div>
                  ) : (
                    <>
                      <p className="text-[11px] text-[var(--k-dim)] leading-snug">
                        {t('inspector.clickOrDragSignature', {
                          page: activePageIndex + 1,
                        })}
                      </p>
                      <div className="space-y-2 max-h-52 overflow-y-auto pr-0.5">
                        {vault.map((sig) => (
                          <div
                            key={sig.id}
                            draggable={true}
                            onDragStart={(e) => {
                              e.dataTransfer.setData(
                                'application/x-kaona-signature',
                                sig.id
                              );
                              e.dataTransfer.effectAllowed = 'copy';
                            }}
                            onClick={() => {
                              setPendingSignature(sig);
                              placeAnnotationOnActivePage(
                                sig.category,
                                sig.category === 'initials' ? 0.78 : 0.32,
                                sig.category === 'initials' ? 0.84 : 0.76,
                                {
                                  imageDataUrl: sig.dataUrl,
                                  signatureId: sig.id,
                                }
                              );
                            }}
                            className="k-glass-card group relative p-2.5 cursor-grab active:cursor-grabbing"
                          >
                            <div className="flex items-center justify-between mb-1.5">
                              <span className="text-xs font-medium text-white/90 flex items-center gap-1 truncate max-w-[175px]">
                                <GripVertical className="h-3.5 w-3.5 text-white/35 shrink-0" />
                                {sig.name}
                              </span>
                              <span className="text-[9.5px] font-semibold uppercase tracking-wider px-1.5 py-0.5 rounded bg-white/8 text-[var(--k-accent)]">
                                {sig.category}
                              </span>
                            </div>
                            <div className="h-11 w-full rounded-lg bg-white/95 p-1.5 flex items-center justify-center overflow-hidden shadow-inner">
                              <img
                                src={sig.dataUrl}
                                alt={sig.name}
                                draggable={false}
                                className="max-h-full max-w-full object-contain pointer-events-none select-none"
                              />
                            </div>
                          </div>
                        ))}
                      </div>
                    </>
                  )}

                  {/* Quick 3-mode Signature Creator */}
                  <div className="grid grid-cols-3 gap-1.5 pt-0.5">
                    <button
                      type="button"
                      onClick={() => {
                        setSigModalCategory('signature');
                        setSigModalMode('drawn');
                        setSigModalOpen(true);
                      }}
                      className="k-btn k-btn--soft k-btn--stack text-[10.5px]"
                    >
                      <PenTool className="h-3.5 w-3.5" />
                      <span>{t('tool.pen')}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setSigModalCategory('signature');
                        setSigModalMode('lettered');
                        setSigModalOpen(true);
                      }}
                      className="k-btn k-btn--stack text-[10.5px]"
                    >
                      <Type className="h-3.5 w-3.5" />
                      <span>{t('tool.text')}</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => {
                        setSigModalCategory('signature');
                        setSigModalMode('uploaded');
                        setSigModalOpen(true);
                      }}
                      className="k-btn k-btn--stack text-[10.5px]"
                    >
                      <Upload className="h-3.5 w-3.5" />
                      <span>{t('tool.image')}</span>
                    </button>
                  </div>

                  {/* Quick Wireless Smartphone Signature / Scan Button */}
                  {hasQrBridge && (
                    <button
                      type="button"
                      onClick={() => setQrBridgeOpen(true)}
                      className="k-btn w-full justify-center py-1.5 text-[11px] mt-1"
                      title={t('tools.qrBridgeDesc')}
                    >
                      <Smartphone className="h-3.5 w-3.5 text-[var(--k-accent)]" />
                      <span>{t('tools.qrBridge')}</span>
                    </button>
                  )}
                </div>

                {/* Smart Autofill Vault (Zero Sensitive Data — Click, Drag & AcroForm Auto-Fill) */}
                <div className="pt-2 border-t border-white/8">
                  <AutofillVaultPanel
                    activePageNumber={activePageIndex + 1}
                    fillableFormFieldCount={
                      formFields.filter((f) => f.type === 'text').length
                    }
                    onPlaceSnippetText={handlePlaceAutofillSnippet}
                    onAutofillPdfForms={handleAutofillPdfForms}
                  />
                </div>

                {/* Selected Element Quick Inspector */}
                {selectedAnnotationObj && (
                  <div className="k-glass-card p-3 space-y-2.5 border-[var(--k-accent)]/40">
                    <div className="flex items-center justify-between">
                      <span className="text-[10.5px] font-semibold uppercase tracking-wider text-[var(--k-accent)]">
                        {t('inspector.selectedItem')} • {selectedAnnotationObj.type}
                      </span>
                      <button
                        type="button"
                        onClick={() => setSelectedAnnotationId(null)}
                        className="text-white/45 hover:text-white p-0.5"
                      >
                        <XIcon className="h-3 w-3" />
                      </button>
                    </div>

                    <div className="grid grid-cols-2 gap-1.5">
                      <button
                        type="button"
                        onClick={() =>
                          handleDuplicateAnnotation(selectedAnnotationObj.id)
                        }
                        className="k-btn text-[11px] py-1 justify-center"
                      >
                        <Copy className="h-3 w-3" />
                        <span>{t('inspector.duplicate')}</span>
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          handleApplyAnnotationToAllPages(selectedAnnotationObj.id)
                        }
                        className="k-btn text-[11px] py-1 justify-center"
                      >
                        <Layers className="h-3 w-3" />
                        <span>All ({pages.length}p)</span>
                      </button>
                    </div>

                    <div className="grid grid-cols-2 gap-1.5">
                      <button
                        type="button"
                        onClick={() => {
                          pushUndo();
                          handleUpdateAnnotation(selectedAnnotationObj.id, {
                            isTemporary: !selectedAnnotationObj.isTemporary,
                          });
                        }}
                        className="k-btn text-[11px] py-1 justify-center"
                      >
                        <span>
                          {selectedAnnotationObj.isTemporary
                            ? t('inspector.makePermanent')
                            : t('inspector.makeTemporary')}
                        </span>
                      </button>
                      <button
                        type="button"
                        onClick={() =>
                          handleDeleteAnnotation(selectedAnnotationObj.id)
                        }
                        className="k-btn text-[11px] py-1 justify-center text-rose-400 hover:text-rose-300"
                      >
                        <Trash2 className="h-3 w-3" />
                        <span>{t('inspector.delete')}</span>
                      </button>
                    </div>
                  </div>
                )}

                {/* Placed Elements on Active Page */}
                <div className="pt-2 border-t border-white/8">
                  <div className="flex items-center justify-between mb-2">
                    <span className="text-[10.5px] font-semibold uppercase tracking-widest text-[var(--k-dim)]">
                      {t('inspector.layersTitle', { page: activePageIndex + 1 })} (
                      {activePageAnnotations.length})
                    </span>
                    {activePageAnnotations.some((a) => a.isTemporary) && (
                      <button
                        type="button"
                        onClick={() => {
                          pushUndo();
                          setAnnotations((prev) =>
                            prev.filter(
                              (a) => !(a.pageId === activePage?.id && a.isTemporary)
                            )
                          );
                        }}
                        className="text-[10.5px] text-[var(--k-accent)] hover:underline"
                      >
                        {t('inspector.clearTemp', {
                          count: activePageAnnotations.filter((a) => a.isTemporary)
                            .length,
                        })}
                      </button>
                    )}
                  </div>

                  {activePageAnnotations.length === 0 ? (
                    <div className="k-glass-card p-3.5 text-center text-xs text-[var(--k-dim)]">
                      {t('inspector.noLayers')}
                    </div>
                  ) : (
                    <div className="space-y-1.5">
                      {activePageAnnotations.map((ann) => (
                        <div
                          key={ann.id}
                          onClick={() => setSelectedAnnotationId(ann.id)}
                          className={`k-glass-card flex items-center justify-between px-2.5 py-2 text-xs cursor-pointer ${
                            ann.id === selectedAnnotationId
                              ? 'border-[var(--k-accent)] bg-[rgba(var(--k-accent-rgb),0.14)]'
                              : ''
                          }`}
                        >
                          <div className="truncate pr-2 flex items-center gap-1.5">
                            <span className="font-semibold capitalize text-[var(--k-accent)]">
                              {ann.type}
                            </span>
                            {ann.isTemporary && (
                              <span className="text-[9.5px] px-1 py-0.2 rounded bg-white/10 text-white/60">
                                temp
                              </span>
                            )}
                            {ann.text && (
                              <span className="text-[var(--k-muted)] truncate max-w-[110px]">
                                « {ann.text.slice(0, 16)} »
                              </span>
                            )}
                          </div>
                          <div className="flex items-center gap-1 shrink-0">
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleApplyAnnotationToAllPages(ann.id);
                              }}
                              className="rounded p-1 text-white/55 hover:text-white hover:bg-white/10"
                            >
                              <Layers className="h-3.5 w-3.5" />
                            </button>
                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleDeleteAnnotation(ann.id);
                              }}
                              className="rounded p-1 text-rose-400 hover:bg-rose-500/20"
                            >
                              <Trash2 className="h-3.5 w-3.5" />
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  )}
                </div>
              </>
            )}

            {rightInspectorTab === 'tools' && (
              <div className="space-y-3.5">
                {/* Search / Filter Tools */}
                <div className="relative">
                  <Search className="h-3.5 w-3.5 text-[var(--k-dim)] absolute left-2.5 top-1/2 -translate-y-1/2 pointer-events-none" />
                  <input
                    type="text"
                    value={toolsFilterQuery}
                    onChange={(e) => setToolsFilterQuery(e.target.value)}
                    placeholder={t('tools.searchPlaceholder')}
                    className="k-input w-full pl-8 pr-7 py-1.5 text-xs"
                  />
                  {toolsFilterQuery && (
                    <button
                      type="button"
                      onClick={() => setToolsFilterQuery('')}
                      className="absolute right-2 top-1/2 -translate-y-1/2 text-white/45 hover:text-white"
                    >
                      <XIcon className="h-3 w-3" />
                    </button>
                  )}
                </div>

                {/* Categorized Pro, Smart & Enterprise Tools */}
                {(
                  [
                    'tools.cat.convert',
                    'tools.cat.aiData',
                    'tools.cat.security',
                    'tools.cat.layout',
                  ] as const
                ).map((catKey) => {
                  const items = filteredToolsCatalog.filter(
                    (it) => it.categoryKey === catKey
                  );
                  if (items.length === 0) return null;
                  return (
                    <div key={catKey} className="space-y-1.5">
                      <div className="text-[10px] font-semibold uppercase tracking-widest text-[var(--k-dim)] px-0.5">
                        {t(catKey)}
                      </div>
                      <div className="space-y-1">
                        {items.map((item) => {
                          const IconComp = item.icon;
                          return (
                            <button
                              key={item.id}
                              type="button"
                              onClick={item.onRun}
                              className={`k-glass-card w-full flex items-start gap-2.5 p-2.5 text-start transition ${
                                item.active
                                  ? 'border-[var(--k-accent)]/60 bg-[rgba(var(--k-accent-rgb),0.1)]'
                                  : ''
                              }`}
                            >
                              <div className="h-7 w-7 rounded-lg bg-white/[0.05] border border-white/8 flex items-center justify-center shrink-0 mt-0.5">
                                <IconComp className="h-3.5 w-3.5 text-[var(--k-accent)]" />
                              </div>
                              <div className="min-w-0 flex-1">
                                <div className="text-xs font-medium text-white truncate">
                                  {item.title}
                                </div>
                                <div className="text-[10.5px] text-[var(--k-dim)] leading-snug line-clamp-1">
                                  {item.desc}
                                </div>
                              </div>
                            </button>
                          );
                        })}
                      </div>
                    </div>
                  );
                })}
              </div>
            )}

            {rightInspectorTab === 'export' && (
              <div className="space-y-3.5 text-xs">
                {/* Output Format */}
                <div className="space-y-1.5">
                  <label className="block text-[10.5px] font-semibold uppercase tracking-widest text-[var(--k-dim)]">
                    {t('export.format')}
                  </label>
                  <div className="k-seg k-seg--sm k-seg--fill uppercase" role="radiogroup">
<span className="k-seg__th" />
                    {(['pdf', 'png', 'jpeg', 'webp'] as ExportFormat[]).map(
                      (fmt) => (
                        <button
                          key={fmt}
                          type="button"
                          onClick={() => {
                            const next = { ...exportSettings, format: fmt };
                            setExportSettings(next);
                            persistAppSettings({ exportSettings: next });
                          }}
                          role="radio"
 aria-checked={exportSettings.format === fmt}
                        >
<span className="k-lab">{fmt}</span>
</button>
                      )
                    )}
                  </div>
                </div>

                {/* Compression Preset */}
                {exportSettings.format === 'pdf' && (
                  <div className="space-y-1.5">
                    <label className="block text-[10.5px] font-semibold uppercase tracking-widest text-[var(--k-dim)]">
                      {t('export.compression')}
                    </label>
                    <div className="grid grid-cols-2 gap-1.5">
                      {(
                        [
                          { id: 'lossless', label: t('export.preset.lossless'), sub: '300 DPI' },
                          { id: 'balanced', label: t('export.preset.balanced'), sub: '150 DPI' },
                          { id: 'compact', label: t('export.preset.compact'), sub: '110 DPI' },
                          { id: 'extreme', label: t('export.preset.extreme'), sub: '80 DPI' },
                        ] as Array<{ id: CompressionPreset; label: string; sub: string }>
                      ).map((pr) => (
                        <button
                          key={pr.id}
                          type="button"
                          onClick={() => {
                            const next = {
                              ...exportSettings,
                              compressionPreset: pr.id,
                            };
                            setExportSettings(next);
                            persistAppSettings({ exportSettings: next });
                          }}
                          className={`k-glass-card p-2 text-start ${
                            exportSettings.compressionPreset === pr.id
                              ? 'border-[var(--k-accent)] bg-[rgba(var(--k-accent-rgb),0.12)]'
                              : ''
                          }`}
                        >
                          <div className="font-medium text-white text-xs truncate">
                            {pr.label}
                          </div>
                          <div className="text-[10px] font-mono text-[var(--k-dim)]">
                            {pr.sub}
                          </div>
                        </button>
                      ))}
                    </div>
                  </div>
                )}

                {/* Color / Ink Filter */}
                <div className="space-y-1.5">
                  <label className="block text-[10.5px] font-semibold uppercase tracking-widest text-[var(--k-dim)]">
                    {t('export.colorFilter')}
                  </label>
                  <KaonaSelect
                    value={exportSettings.colorFilter || 'normal'}
                    onChange={(e) => {
                      const next = {
                        ...exportSettings,
                        colorFilter: e.target.value as ColorFilterMode,
                      };
                      setExportSettings(next);
                      persistAppSettings({ exportSettings: next });
                    }}
                    className="k-input w-full py-1.5 px-2.5 text-xs"
                  >
                    <option value="normal">{t('export.color.normal')}</option>
                    <option value="grayscale">{t('export.color.grayscale')}</option>
                    <option value="eco-ink">{t('export.color.eco')}</option>
                    <option value="scanner-bw">{t('export.color.bw')}</option>
                  </KaonaSelect>
                </div>

                {/* Quick Toggles */}
                <div className="space-y-2 pt-1">
                  <label className="k-glass-card flex items-center justify-between p-2.5 cursor-pointer">
                    <span className="text-white/90">{t('export.flatten')}</span>
                    <input
                      type="checkbox"
                      checked={Boolean(exportSettings.flattenSignatures)}
                      onChange={(e) => {
                        const next = {
                          ...exportSettings,
                          flattenSignatures: e.target.checked,
                        };
                        setExportSettings(next);
                        persistAppSettings({ exportSettings: next });
                      }}
                      className="h-3.5 w-3.5 accent-[var(--k-accent)]"
                    />
                  </label>

                  <label className="k-glass-card flex items-center justify-between p-2.5 cursor-pointer">
                    <span className="text-white/90">{t('export.sanitize')}</span>
                    <input
                      type="checkbox"
                      checked={Boolean(exportSettings.sanitizeAntiTracking)}
                      onChange={(e) => {
                        const next = {
                          ...exportSettings,
                          sanitizeAntiTracking: e.target.checked,
                        };
                        setExportSettings(next);
                        persistAppSettings({ exportSettings: next });
                      }}
                      className="h-3.5 w-3.5 accent-[var(--k-accent)]"
                    />
                  </label>

                  {isPdfPasswordProtectionAvailable() && (
                  <div className="k-glass-card p-2.5 space-y-2">
                    <label className="flex items-center justify-between cursor-pointer">
                      <span className="text-white/90">{t('export.password')}</span>
                      <input
                        type="checkbox"
                        checked={Boolean(exportSettings.passwordProtected)}
                        onChange={(e) => {
                          const next = {
                            ...exportSettings,
                            passwordProtected: e.target.checked,
                          };
                          setExportSettings(next);
                        }}
                        className="h-3.5 w-3.5 accent-[var(--k-accent)]"
                      />
                    </label>
                    {exportSettings.passwordProtected && (
                      <input
                        type="password"
                        value={exportSettings.userPassword || ''}
                        onChange={(e) => {
                          const next = {
                            ...exportSettings,
                            userPassword: e.target.value,
                          };
                          setExportSettings(next);
                        }}
                        placeholder={t('export.passwordPlaceholder')}
                        className="k-input w-full py-1.5 px-2.5 text-xs"
                      />
                    )}
                  </div>
                  )}
                </div>

                <button
                  type="button"
                  onClick={() => {
                    setSettingsInitialSection('export');
                    setSettingsModalOpen(true);
                  }}
                  className="k-btn w-full py-1.5 text-xs justify-center"
                >
                  <Sliders className="h-3.5 w-3.5" />
                  <span>{t('export.moreOptions')}</span>
                </button>
              </div>
            )}
          </div>

          {/* Bottom Pinned Export & Language/Settings Summary Card */}
          <div className="p-3.5 border-t border-white/8 bg-black/25 space-y-2">
            <button
              type="button"
              onClick={() => {
                setSettingsInitialSection('export');
                setSettingsModalOpen(true);
              }}
              className="k-glass-card w-full p-2.5 flex items-center justify-between text-start hover:border-[var(--k-accent)]/60"
            >
              <div className="min-w-0 pr-2">
                <div className="text-[10px] uppercase tracking-wider text-[var(--k-dim)] font-semibold">
                  {t('export.compression')}
                </div>
                <div className="text-xs font-semibold text-white mt-0.5 truncate">
                  {compressionBadgeLabel}
                </div>
              </div>
              <Sliders className="h-4 w-4 text-[var(--k-accent)] shrink-0" />
            </button>

            <button
              type="button"
              onClick={(e) => {
                const btn = e.currentTarget;
                if (btn.dataset.kaonaBusy) return;
                void confirmWork(btn, async () => {
                  if (!(await handleExportNow())) throw new Error('export');
                }, {
                  busy: t('export.exporting'),
                  done: t('motion.exported'),
                  fail: t('motion.failed'),
                  // handleExportNow plays "done" itself (also used by the keyboard shortcut)
                  sound: false,
                }).catch(() => {});
              }}
              disabled={pages.length === 0}
              aria-busy={isExporting}
              className="k-btn k-btn--primary w-full py-2.5 text-xs font-semibold"
            >
              {/* Children stay the same while exporting: KaonaMotion.confirm shows the progress */}
              <Download className="h-4 w-4" />
              {`${t('export.exportNow')} (${exportSettings.format.toUpperCase()})`}
            </button>
          </div>
        </aside>
        )}
        </div>
      )}

      <ShortcutsHost language={language} />

      {/* UNIVERSAL COMMAND PALETTE MODAL (Ctrl+K) */}
      {commandPaletteOpen && (
        <Suspense fallback={null}>
          <CommandPaletteModal
        isOpen={commandPaletteOpen}
        actions={commandPaletteActions}
        onClose={() => setCommandPaletteOpen(false)}
      />
        </Suspense>
      )}

      {/* SHORTCUTS HELP MODAL */}
      {shortcutsOpen && (
        <div
          onClick={() => setShortcutsOpen(false)}
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-md p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="k-glass-modal w-full max-w-md p-6 space-y-4"
          >
            <div className="flex items-center justify-between border-b border-white/10 pb-3">
              <h3 className="text-sm font-semibold text-white">
                {t('app.shortcuts')}
              </h3>
              <button
                type="button"
                onClick={() => setShortcutsOpen(false)}
                className="k-btn k-btn k-btn--icon--ghost p-1"
              >
                <XIcon className="h-4 w-4" />
              </button>
            </div>
            <div className="space-y-1.5 text-xs max-h-[68vh] overflow-y-auto pr-1">
              {[
                ['Ctrl + K / F1', t('app.commandPalette')],
                ['Ctrl + O', t('welcome.openFile')],
                ['Ctrl + S / Ctrl + Shift + S', 'Enregistrer sur place / Enregistrer sous…'],
                ['Ctrl + P', 'Aperçu avant impression & Impression'],
                ['F11', 'Mode Lecture Zen sans barres'],
                ['[ / ]', 'Masquer / Afficher les panneaux latéraux'],
                ['Ctrl + C / Ctrl + V', 'Copier sélection ou calque / Coller image ou texte'],
                ['Ctrl + ,', t('app.settings')],
                ['Ctrl + F', t('tool.search')],
                ['Ctrl + T / Ctrl + W', `${t('tabs.openFileTitle')} / ${t('tabs.closeTab')}`],
                ['V / H / E / T', `${t('tool.select')} / ${t('tool.pan')} / ${t('tool.editPdfText')} / ${t('tool.text')}`],
                ['N / M', `${t('tool.stickyNote')} / ${t('tool.measure')}`],
                ['Space (Hold)', t('tool.pan')],
                ['Ctrl + Wheel / Ctrl + 0', `Zoom / ${t('view.fitWidth')}`],
                ['↑ ↓ ← → (+ Shift)', 'Nudge selected element'],
                ['Ctrl + Z / Ctrl + Y', `${t('view.undo')} / ${t('view.redo')}`],
                ['Ctrl + D', `${t('inspector.duplicate')} / ${t('sidebar.clone')}`],
                ['Del / Backspace', t('inspector.delete')],
                ['Esc', t('hint.escCancel')],
              ].map(([k, desc]) => (
                <div
                  key={k}
                  className="flex items-center justify-between gap-3 py-1.5 border-b border-white/5"
                >
                  <span className="text-[var(--k-muted)] truncate">{desc}</span>
                  <ShortcutKeys value={k} className="shrink-0" />
                </div>
              ))}
            </div>
          </div>
        </div>
      )}

      {/* SETTINGS, LANGUAGE & EXPORT COMPRESSION MODAL */}
      {settingsModalOpen && (
        <Suspense fallback={null}>
          <SettingsExportModal
        isOpen={settingsModalOpen}
        initialSection={settingsInitialSection}
        exportSettings={exportSettings}
        sourceDocs={sourceDocs}
        pages={pages}
        annotations={annotations}
        watermark={watermark}
        metadata={metadata}
        magic={magic}
        theme={theme}
        appearancePrefs={appearancePrefs}
        ambientPreviewDataUrl={ambientDataUrl}
        lightBackdrop={lightBackdrop}
        autoUpdate={autoUpdate}
        launchAtStartup={launchAtStartup}
        appVersion={appVersion}
        updateCheckResult={updateCheckResult}
        isWindowsStore={isWindowsStore}
        isCheckingUpdate={isCheckingUpdate}
        isInstallingUpdate={isInstallingUpdate}
        updateProgressPercent={updateProgressPercent}
        onClose={() => {
          setSettingsModalOpen(false);
          setSettingsInitialSection(undefined);
        }}
        onUpdateExportSettings={(next) => {
          setExportSettings(next);
          persistAppSettings({ exportSettings: next });
        }}
        onChangeTheme={(nextTheme) => {
          const resetCustom: AppearancePreferences = {
            ...appearancePrefs,
            customBgColor: null,
          };
          setTheme(nextTheme);
          setAppearancePrefs(resetCustom);
          persistAppSettings({ theme: nextTheme, appearancePrefs: resetCustom });
        }}
        onUpdateAppearancePrefs={handleUpdateAppearancePrefs}
        onResetAppearance={handleResetAppearance}
        onToggleLightBackdrop={(nextLb) => {
          setLightBackdrop(nextLb);
          persistAppSettings({ lightBackdrop: nextLb });
        }}
        onToggleAutoUpdate={(nextAu) => {
          setAutoUpdate(nextAu);
          persistAppSettings({ autoUpdate: nextAu });
        }}
        onToggleLaunchAtStartup={async (next) => {
          setLaunchAtStartup(next);
          if (window.kaonaDesktop?.setAutoLaunch) {
            const res = await window.kaonaDesktop.setAutoLaunch(next).catch(() => null);
            if (res && typeof res.enabled === 'boolean') {
              setLaunchAtStartup(res.enabled);
            }
          }
        }}
        onCheckUpdateNow={() => handleCheckUpdateNow(false)}
        onInstallUpdateNow={handleInstallUpdateNow}
        onTriggerExportNow={handleExportNow}
        onOpenCommandPalette={() => setCommandPaletteOpen(true)}
        onOpenShortcuts={() => setShortcutsOpen(true)}
        onOpenBugReport={() => setBugReportOpen(true)}
      />
        </Suspense>
      )}

      {/* SIGNATURE & INITIALS STUDIO MODAL */}
      {sigModalOpen && (
        <Suspense fallback={null}>
          <SignatureModal
        isOpen={sigModalOpen}
        initialCategory={sigModalCategory}
        initialMode={sigModalMode}
        vault={vault}
        onClose={() => setSigModalOpen(false)}
        onSaveSignature={(item, placeImmediately) => {
          const next = [item, ...vault];
          persistVault(next);
          setPendingSignature(item);
          setSigModalOpen(false);
          if (placeImmediately) {
            placeAnnotationOnActivePage(
              item.category,
              item.category === 'initials' ? 0.78 : 0.32,
              item.category === 'initials' ? 0.84 : 0.76,
              {
                imageDataUrl: item.dataUrl,
                signatureId: item.id,
              }
            );
            showToast(
              `« ${item.name} » enregistrée pour toujours et apposée sur la Page ${activePageIndex + 1}`
            );
          } else {
            showToast(`« ${item.name} » enregistrée pour toujours dans votre coffre`);
          }
        }}
        onImportVaultItems={(imported) => {
          const existingIds = new Set(vault.map((v) => v.id));
          const fresh = imported.filter((it) => it && it.dataUrl && !existingIds.has(it.id));
          if (fresh.length > 0) {
            const merged = [...fresh, ...vault];
            persistVault(merged);
            showToast(`${fresh.length} signature(s) importée(s) dans votre coffre`);
          }
        }}
        onSelectFromVault={(item) => {
          setPendingSignature(item);
          setSigModalOpen(false);
          placeAnnotationOnActivePage(
            item.category,
            item.category === 'initials' ? 0.78 : 0.32,
            item.category === 'initials' ? 0.84 : 0.76,
            {
              imageDataUrl: item.dataUrl,
              signatureId: item.id,
            }
          );
          showToast(`« ${item.name} » apposée sur la page`);
        }}
        onDeleteFromVault={(id) => {
          const next = vault.filter((v) => v.id !== id);
          persistVault(next);
          showToast('Signature retirée du coffre');
        }}
      />
        </Suspense>
      )}

      {/* VISUAL PAGE ORGANIZER MODAL */}
      {organizerOpen && (
        <Suspense fallback={null}>
          <PageOrganizerModal
        isOpen={organizerOpen}
        pages={pages}
        sourceDocs={sourceDocs}
        annotations={annotations}
        activePageIndex={activePageIndex}
        onClose={() => setOrganizerOpen(false)}
        onSelectPage={(idx) => setActivePageIndex(idx)}
        onClonePage={handleClonePage}
        onCloneEntireDocument={handleCloneEntireDocument}
        onRotatePage={handleRotatePage}
        onDeletePage={handleDeletePage}
        onMovePage={handleMovePage}
        onReversePages={handleReversePages}
        onInsertBlankPage={handleInsertBlankPage}
        onMergeFiles={(files) => handleFilesSelected(files, 'merge')}
        onExtractPagesToPdf={handleExtractPagesToPdf}
        onSplitAllPagesToZip={handleSplitAllPagesToZip}
      />
        </Suspense>
      )}

      {/* VISUAL PDF COMPARATOR MODAL (SPLIT A/B, SIDE-BY-SIDE, OVERLAY, PIXEL DIFF) */}
      {compareModalOpen && (
        <Suspense fallback={null}>
          <ComparePdfModal
        isOpen={compareModalOpen}
        docASources={sourceDocs}
        docAPages={pages}
        docATitle={metadata.title || 'Document A'}
        initialPageIndex={activePageIndex}
        onClose={() => setCompareModalOpen(false)}
      />
        </Suspense>
      )}

      {/* PRO UTILITIES MODAL (CONVERTER, OCR/MD, MAGIC SCAN, SECURITY, QR CODE, STAMPS, WATERMARK, METADATA) */}
      {utilitiesOpen && (
        <Suspense fallback={null}>
          <UtilitiesModal
        isOpen={utilitiesOpen}
        initialTab={utilityTab}
        sourceDocs={sourceDocs}
        pages={pages}
        annotations={annotations}
        watermark={watermark}
        metadata={metadata}
        magic={magic}
        activePageIndex={activePageIndex}
        passwordProtected={Boolean(exportSettings.passwordProtected)}
        userPassword={exportSettings.userPassword || ''}
        allowPrinting={exportSettings.allowPrinting !== false}
        allowCopying={exportSettings.allowCopying !== false}
        allowModifying={Boolean(exportSettings.allowModifying)}
        sanitizeAntiTracking={Boolean(exportSettings.sanitizeAntiTracking)}
        onClose={() => setUtilitiesOpen(false)}
        onUpdateWatermark={setWatermark}
        onUpdateMetadata={setMetadata}
        onUpdateMagic={setMagic}
        onUpdatePageDeskew={handleUpdatePageDeskew}
        onTriggerAutoDeskew={handleTriggerAutoDeskew}
        onTriggerAutoCrop={handleAutoCropPage}
        onActivateManualCropTool={() => setActiveTool('crop')}
        onPlaceStampDataUrl={(dataUrl) => {
          setPendingStampUrl(dataUrl);
          placeAnnotationOnActivePage('stamp', 0.68, 0.74, {
            imageDataUrl: dataUrl,
          });
          showToast(`Tampon apposé sur la Page ${activePageIndex + 1}`);
        }}
        onPlaceQrCodeDataUrl={(dataUrl) => {
          placeAnnotationOnActivePage('image', 0.78, 0.78, {
            imageDataUrl: dataUrl,
            width: 0.2,
            height: 0.16,
          });
          showToast(`QR Code apposé sur la Page ${activePageIndex + 1}`);
        }}
        onConvertImagesToPdf={handleConvertImagesToPdf}
        onConvertMarkdownToPdf={handleConvertMarkdownToPdf}
        onQuickExportFormat={handleQuickExportFormat}
        onExportTwoUpPdf={handleExportTwoUpPdf}
        onExportFourUpPdf={handleExportFourUpPdf}
        onExportBookletPdf={handleExportBookletPdf}
        onUpdateSecuritySettings={(patch) => {
          const next = { ...exportSettings, ...patch };
          setExportSettings(next);
          persistAppSettings({ exportSettings: next });
        }}
        onExportProtectedPdfNow={handleExportNow}
        onUnlockProtectedPdfFile={handleUnlockProtectedPdfFile}
        onSanitizeAndRepairCurrentPdf={handleSanitizeAndRepairCurrentPdf}
        onSaveExtractedBytes={saveBytesToDisk}
      />
        </Suspense>
      )}

      {/* ENTERPRISE SUITE MODAL (PADES VERIFIER, CRYPTO SEAL SHA-256, ACROFORM FILLER, LEGAL BATES) */}
      {enterpriseModalOpen && (
        <Suspense fallback={null}>
          <EnterpriseSuiteModal
        isOpen={enterpriseModalOpen}
        initialTab={enterpriseTab}
        docTitle={metadata.title || 'Document'}
        verification={signatureVerification}
        formFields={formFields}
        cryptoSeal={cryptoSeal}
        legalBates={legalBates}
        onClose={() => setEnterpriseModalOpen(false)}
        onUpdateCryptoSeal={setCryptoSeal}
        onPlaceVisualCryptoSealOnPage={handlePlaceVisualCryptoSealOnPage}
        onExportCryptographicallySealedPdf={handleExportCryptographicallySealedPdf}
        onSignWorkspaceWithPades={handleSignWorkspaceWithPades}
        onApplyFormFields={handleApplyFormFields}
        onUpdateLegalBates={setLegalBates}
        onExportWithLegalBatesNow={handleExportWithLegalBatesNow}
      />
        </Suspense>
      )}

      {/* SMART STUDIO MODAL v1.5 (SMARTPHONE SCAN A4, FONTS & EYEDROPPER, TABLES TO CSV, FACTUR-X & HD IMAGES, RECTO-VERSO CNI, SMART SPLIT & ECO-INK) */}
      {smartStudioOpen && (
        <Suspense fallback={null}>
          <SmartStudioModal
        isOpen={smartStudioOpen}
        initialTab={smartStudioTab}
        sourceDocs={sourceDocs}
        pages={pages}
        annotations={annotations}
        bookmarks={bookmarks}
        activePageIndex={activePageIndex}
        docTitle={metadata.title || 'Document'}
        currentColorFilter={exportSettings.colorFilter || 'normal'}
        inspectedSamples={inspectedSamples}
        onClearInspectedSamples={() => setInspectedSamples([])}
        onActivateEyedropperTool={() => {
          setActiveTool('eyedropper');
          showToast(
            'Pipette activée — cliquez sur une couleur ou un texte du PDF pour l’analyser'
          );
        }}
        onReplaceCurrentPageWithPdfBytes={handleReplaceCurrentPageWithPdfBytes}
        onClose={() => setSmartStudioOpen(false)}
        onChangeColorFilter={(mode) => {
          const next = { ...exportSettings, colorFilter: mode };
          setExportSettings(next);
          persistAppSettings({ exportSettings: next });
          showToast(
            mode === 'eco-ink'
              ? 'Mode Impression Économie d’Encre (-45% toner) activé'
              : mode === 'bw-1bit'
              ? 'Mode Noir & Blanc Pur 1-bit activé'
              : `Filtre couleur : ${mode}`
          );
        }}
        onCompileCurrentWorkspacePdf={() =>
          exportWorkspaceToPdfBytes({
            sourceDocs,
            pages,
            annotations,
            watermark,
            metadata,
            exportSettings,
            magic,
          })
        }
        onSaveBytesToDisk={async (bytes, defaultFilename, filters) => {
          const ext =
            filters?.[0]?.extensions?.[0] ||
            defaultFilename.split('.').pop() ||
            'pdf';
          const mime =
            ext === 'pdf'
              ? 'application/pdf'
              : ext === 'csv'
              ? 'text/csv;charset=utf-8'
              : ext === 'tsv'
              ? 'text/tab-separated-values;charset=utf-8'
              : ext === 'xml'
              ? 'application/xml'
              : ext === 'zip'
              ? 'application/zip'
              : ext === 'png'
              ? 'image/png'
              : ext === 'jpg' || ext === 'jpeg'
              ? 'image/jpeg'
              : 'application/octet-stream';
          await saveBytesToDisk(bytes, defaultFilename, mime, ext);
        }}
        onOpenGeneratedPdfInNewTab={handleOpenGeneratedPdfInNewTab}
        onShowToast={showToast}
      />
        </Suspense>
      )}

      {/* BROWSER EXTENSION LOADING / FILE PERMISSION OVERLAY */}
      {(extensionLoadingUrl || extensionLoadError) && (
        <div className="fixed inset-0 z-[135] flex items-center justify-center bg-black/80 backdrop-blur-xl p-4">
          <div className="k-glass-modal w-full max-w-md rounded-2xl border border-white/15 p-6 text-center space-y-4 shadow-2xl">
            {extensionLoadingUrl ? (
              <>
                <div className="mx-auto h-12 w-12 rounded-2xl bg-[rgba(var(--k-accent-rgb),0.14)] border border-[rgba(var(--k-accent-rgb),0.35)] flex items-center justify-center text-[var(--k-accent)]">
                  <Loader2 className="h-6 w-6 animate-spin" />
                </div>
                <div className="space-y-1">
                  <h3 className="text-sm font-semibold text-white">
                    Ouverture dans Kaona Files…
                  </h3>
                  <p className="text-xs text-[var(--k-dim)] break-all line-clamp-2 font-mono">
                    {extensionLoadingUrl}
                  </p>
                </div>
              </>
            ) : extensionLoadError ? (
              <>
                <div className="mx-auto h-12 w-12 rounded-2xl bg-amber-500/15 border border-amber-400/35 flex items-center justify-center text-amber-300">
                  <AlertTriangle className="h-6 w-6" />
                </div>
                <div className="space-y-1.5">
                  <h3 className="text-sm font-semibold text-white">
                    {extensionLoadError.errorCode === 'FILE_SCHEME_NOT_ALLOWED'
                      ? 'Autorisation fichiers locaux requise'
                      : 'Impossible de charger directement ce document'}
                  </h3>
                  <p className="text-xs text-[var(--k-muted)] leading-relaxed">
                    {extensionLoadError.message}
                  </p>
                </div>
                <div className="flex flex-col gap-2 pt-1">
                  {extensionLoadError.errorCode === 'FILE_SCHEME_NOT_ALLOWED' ? (
                    <button
                      type="button"
                      onClick={() => openExtensionDetailsSettings()}
                      className="k-btn k-btn-accent w-full py-2.5 justify-center text-xs font-semibold"
                    >
                      <Settings className="h-3.5 w-3.5" />
                      <span>Ouvrir les détails de l’extension Kaona Files</span>
                    </button>
                  ) : (
                    <button
                      type="button"
                      onClick={() => {
                        const url = extensionLoadError.sourceUrl;
                        setExtensionLoadError(null);
                        void openUrlInNativeBrowserViewer(url);
                      }}
                      className="k-btn k-btn-accent w-full py-2.5 justify-center text-xs font-semibold"
                    >
                      <ExternalLink className="h-3.5 w-3.5" />
                      <span>Ouvrir dans le lecteur natif du navigateur</span>
                    </button>
                  )}
                  <button
                    type="button"
                    onClick={() => setExtensionLoadError(null)}
                    className="k-btn w-full py-2 justify-center text-xs"
                  >
                    Aller à l’accueil Kaona Files Studio
                  </button>
                </div>
              </>
            ) : null}
          </div>
        </div>
      )}

      {/* REPORT A BUG MODAL → KAONAIA PRIVATE ALERT RELAY */}
      {bugReportOpen && (
        <Suspense fallback={null}>
          <BugReportModal
        isOpen={bugReportOpen}
        onClose={() => setBugReportOpen(false)}
        appVersion={appVersion}
        platformLabel={isBrowserExtensionRuntime() ? 'chrome-extension' : undefined}
        diagnosticsSummary={{
          theme,
          openTabsCount: tabs.length,
          activePagesCount: pages.length,
          activeTool,
          isBrowserExtension: isBrowserExtensionRuntime(),
        }}
      />
        </Suspense>
      )}

      {/* LAN SEND kaona-lan/1 (paired devices, TLS 1.3 mutual) */}
      {lanTransferOpen && (
        <Suspense fallback={null}>
          <LanTransferModal isOpen={lanTransferOpen} onClose={() => setLanTransferOpen(false)} />
        </Suspense>
      )}

      {/* WIRELESS QR SMARTPHONE BRIDGE MODAL (LAN WI-FI, ZERO CLOUD) */}
      {qrBridgeOpen && (
        <Suspense fallback={null}>
          <WirelessQrBridgeModal
        isOpen={qrBridgeOpen}
        onClose={() => setQrBridgeOpen(false)}
        onReceiveSignature={handleReceiveQrSignature}
        onReceiveScanPhoto={handleReceiveQrScanPhoto}
        onRemoteNavigate={(dir) => {
          if (pages.length === 0) return;
          navigateToPage(dir === 'next' ? activePageIndex + 1 : activePageIndex - 1);
        }}
        onReceiveQuickNote={handleReceiveQrQuickNote}
      />
        </Suspense>
      )}

      {/* UNLIMITED MULTI-FILE BATCH STUDIO MODAL */}
      {batchStudioOpen && (
        <Suspense fallback={null}>
          <BatchStudioModal
        isOpen={batchStudioOpen}
        onClose={() => setBatchStudioOpen(false)}
        onOpenMergedPdfInWorkspace={(mergedBytes, mergedName) => {
          setBatchStudioOpen(false);
          handleOpenGeneratedPdfInNewTab(mergedBytes, mergedName);
        }}
      />
        </Suspense>
      )}

      {/* LOCAL AI AUDIT, SYNTHESIS & FACT-CHECKING STUDIO MODAL */}
      {aiAuditOpen && (
        <Suspense fallback={null}>
          <LocalAiAuditModal
        isOpen={aiAuditOpen}
        onClose={() => setAiAuditOpen(false)}
        sourceDocs={sourceDocs}
        pages={pages}
        onJumpToPage={(pIdx) => {
          navigateToPage(pIdx);
          setAiAuditOpen(false);
        }}
        onHighlightFindingOnPdf={handleHighlightAuditFinding}
        onApplyFindingFixOnPdf={handleApplyAuditFindingFix}
        onLaunchOcrModal={() => {
          setAiAuditOpen(false);
          setSearchableOcrOpen(true);
        }}
      />
        </Suspense>
      )}

      {/* v1.9.0: RECONSTRUCTION & EXPORT TO WORD (.DOCX), LIBREOFFICE (.ODT), RTF, MARKDOWN, HTML & TXT */}
      {officeExportOpen && (
        <Suspense fallback={null}>
          <OfficeExportModal
        isOpen={officeExportOpen}
        onClose={() => setOfficeExportOpen(false)}
        pages={pages}
        sourceDocsMap={sourceDocsMap}
        annotationsByPage={annotationsByPage}
        metadata={metadata}
        onNotify={showToast}
      />
        </Suspense>
      )}

      {/* v1.9.0: .KEY / .PPTX PRESENTATION STUDIO & VISUAL DECOR (FRAMES, SPACING, GRAIN, FROSTED BLUR) */}
      {presentationDecorOpen && (
        <Suspense fallback={null}>
          <PresentationDecorStudioModal
        isOpen={presentationDecorOpen}
        onClose={() => setPresentationDecorOpen(false)}
        pages={pages}
        activePageId={activePage?.id || null}
        deckState={presentationDeck}
        onSelectPage={(pageId) => {
          const idx = pages.findIndex((p) => p.id === pageId);
          if (idx >= 0) navigateToPage(idx);
        }}
        onApplyPageDecor={handleApplyPageDecor}
        onAddAnnotationToActivePage={(ann) => {
          if (!activePage) return;
          handleAddAnnotationToSpecificPage(activePage.id, ann);
        }}
        onActivateTool={(tool) => setActiveTool(tool)}
        onMovePage={(index, direction) => handleMovePage(index, index + direction)}
        onClonePage={handleClonePage}
        onAddBlankSlide16x9={handleAddBlankSlide16x9}
        onOpenPresentationFilePicker={() => presentationFileInputRef.current?.click()}
        onOpenPresentationExport={() => {
          setPresentationDecorOpen(false);
          setPresExportTab('pptx');
          setPresExportOpen(true);
        }}
        onNotify={showToast}
      />
        </Suspense>
      )}

      {/* v1.9.0: SMART MULTI-PAGE AUTO-PARAPHEUR (COLLISION AVOIDANCE) & OFFICIAL DATER STAMP */}
      {autoParapheurOpen && (
        <Suspense fallback={null}>
          <AutoParapheurModal
        isOpen={autoParapheurOpen}
        onClose={() => setAutoParapheurOpen(false)}
        pages={pages}
        sourceDocsMap={sourceDocsMap}
        signatures={vault}
        onApplyBatchAnnotations={handleApplyBatchAnnotations}
        onOpenSignatureVault={() => {
          setAutoParapheurOpen(false);
          setSigModalCategory('initials');
          setSigModalOpen(true);
        }}
        onNotify={showToast}
      />
        </Suspense>
      )}

      {/* v1.9.0: INTERACTIVE ACROFORM BUILDER + MULTI-SIGNER PREPARATION & CONSOLIDATION STUDIO */}
      {formsSignersOpen && (
        <Suspense fallback={null}>
          <FormsAndSignersModal
        isOpen={formsSignersOpen}
        initialTab={formsSignersTab}
        onClose={() => setFormsSignersOpen(false)}
        pages={pages}
        activePageId={activePage?.id || null}
        annotationsByPage={annotationsByPage}
        onAddAnnotationToPage={handleAddAnnotationToSpecificPage}
        onDeleteAnnotationFromPage={(_pageId, annId) => handleDeleteAnnotation(annId)}
        onActivateTool={(tool) => setActiveTool(tool)}
        onTriggerExportModal={() => {
          setFormsSignersOpen(false);
          setExportSettings((prev) => ({
            ...prev,
            format: 'pdf',
            flattenSignatures: false,
          }));
          setSettingsInitialSection('export');
          setSettingsModalOpen(true);
        }}
        onImportConsolidatedPdfBytes={(bytes, fileName) => {
          setFormsSignersOpen(false);
          handleOpenGeneratedPdfInNewTab(bytes, fileName);
        }}
        onNotify={showToast}
      />
        </Suspense>
      )}

      {/* v1.9.0: FULLSCREEN PRESENTATION & MEETING REVIEW STAGE (LASER POINTER, SPOTLIGHT, WHITEBOARD PEN) */}
      {presentationStageOpen && (
        <Suspense fallback={null}>
          <PresentationStageModal
        isOpen={presentationStageOpen}
        onClose={() => setPresentationStageOpen(false)}
        pages={pages}
        activePageIndex={activePageIndex}
        onChangePageIndex={(nextIdx) => navigateToPage(nextIdx, false)}
        sourceDocsMap={sourceDocsMap}
        annotationsByPage={annotationsByPage}
        magic={magic}
        deckState={presentationDeck}
        onCommitWhiteboardStrokesToPdf={handleApplyBatchAnnotations}
        onOpenQrRemoteBridge={hasQrBridge ? () => setQrBridgeOpen(true) : undefined}
        onNotify={showToast}
      />
        </Suspense>
      )}

      {/* v2.0.0: PRESENTATION & VIDEO EXPORT STUDIO (.PPTX NATIVE OPENXML + 60FPS ANIMATED .WEBM CAPSULE) */}
      {presExportOpen && (
        <Suspense fallback={null}>
          <PresentationExportModal
        isOpen={presExportOpen}
        initialTab={presExportTab}
        onClose={() => setPresExportOpen(false)}
        sourceDocs={sourceDocs}
        pages={pages}
        annotations={annotations}
        watermark={watermark}
        metadata={metadata}
        magic={magic}
        deckState={presentationDeck}
        onSaveBytesToDisk={async (bytes, name, mime, ext) => {
          await saveBytesToDisk(bytes, name, mime, ext);
        }}
        onNotify={showToast}
      />
        </Suspense>
      )}

      {/* v2.0.0: READY-MADE A4 & 16:9 TEMPLATE GALLERY PRE-WIRED WITH SMART AUTOFILL VAULT */}
      {templateGalleryOpen && (
        <Suspense fallback={null}>
          <TemplateGalleryModal
        isOpen={templateGalleryOpen}
        hasActiveDocument={pages.length > 0}
        localeBcp47={localeBcp47}
        onClose={() => setTemplateGalleryOpen(false)}
        onOpenGeneratedTemplate={handleOpenGeneratedTemplate}
        onNotify={showToast}
      />
        </Suspense>
      )}

      {/* v2.0.0: 1-CLICK LOCAL AI / GDPR SMART AUTO-REDACT STUDIO (REVERSIBLE OR IRREVERSIBLE FLATTEN + PURGE) */}
      {autoRedactOpen && (
        <Suspense fallback={null}>
          <SmartAutoRedactModal
        isOpen={autoRedactOpen}
        onClose={() => setAutoRedactOpen(false)}
        sourceDocs={sourceDocs}
        sourceDocsMap={sourceDocsMap}
        pages={pages}
        annotations={annotations}
        watermark={watermark}
        metadata={metadata}
        magic={magic}
        onApplyBatchAnnotations={handleApplyBatchAnnotations}
        onJumpToPage={(pageIdx) => navigateToPage(pageIdx)}
        onSaveBytesToDisk={async (bytes, name, mime, ext) => {
          await saveBytesToDisk(bytes, name, mime, ext);
        }}
        onNotify={showToast}
      />
        </Suspense>
      )}

      {/* v2.1.0: WYSIWYG PRINT PREVIEW & SYSTEM PRINT STUDIO (CTRL+P) */}
      {printModalOpen && (
        <Suspense fallback={null}>
          <PrintPreviewModal
        isOpen={printModalOpen}
        onClose={() => setPrintModalOpen(false)}
        sourceDocs={sourceDocs}
        pages={pages}
        annotations={annotations}
        watermark={watermark}
        metadata={metadata}
        magic={magic}
        activePageIndex={activePageIndex}
        onNotify={(msg) => showToast(msg)}
      />
        </Suspense>
      )}

      {/* v2.1.0: UNSAVED CHANGES CONFIRMATION GUARD MODAL (CLOSE DIRTY TAB OR WINDOW) */}
      {unsavedPrompt && (
        <div
          onClick={() => setUnsavedPrompt(null)}
          className="fixed inset-0 z-[95] flex items-center justify-center bg-black/75 backdrop-blur-md p-4"
        >
          <div
            onClick={(e) => e.stopPropagation()}
            className="k-glass-modal w-full max-w-md p-6 space-y-4 border border-amber-400/25 shadow-2xl"
          >
            <div className="flex items-start gap-3">
              <div className="h-9 w-9 rounded-xl bg-amber-500/15 border border-amber-400/30 flex items-center justify-center shrink-0">
                <AlertTriangle className="h-4.5 w-4.5 text-amber-300" />
              </div>
              <div className="space-y-1 min-w-0">
                <h3 className="text-sm font-semibold text-white">
                  Modifications non enregistrées
                </h3>
                <p className="text-xs text-[var(--k-muted)] leading-relaxed">
                  {unsavedPrompt.kind === 'close-tab'
                    ? `Le document « ${unsavedPrompt.title} » contient des modifications qui n’ont pas encore été enregistrées sur le disque.`
                    : `${unsavedPrompt.dirtyCount} onglet${
                        unsavedPrompt.dirtyCount > 1 ? 's contiennent' : ' contient'
                      } des modifications non enregistrées. Voulez-vous enregistrer l’onglet actif avant de quitter ?`}
                </p>
              </div>
            </div>

            <div className="flex flex-wrap items-center justify-end gap-2 pt-2 border-t border-white/10">
              <button
                type="button"
                onClick={() => setUnsavedPrompt(null)}
                className="k-btn k-btn--ghost py-1.5 px-3 text-xs"
              >
                Annuler
              </button>

              <button
                type="button"
                onClick={() => {
                  const current = unsavedPrompt;
                  setUnsavedPrompt(null);
                  if (current.kind === 'close-tab') {
                    forceCloseTab(current.tabId);
                  } else {
                    if (current.quit) void window.kaonaDesktop?.quitApp?.();
                    else window.kaonaDesktop?.closeWindow();
                  }
                }}
                className="k-btn py-1.5 px-3 text-xs text-rose-300 border-rose-400/25 hover:bg-rose-500/15"
              >
                Fermer sans enregistrer
              </button>

              <button
                type="button"
                disabled={isExporting}
                onClick={async () => {
                  const current = unsavedPrompt;
                  const ok = await handleSaveInPlaceOrPrompt();
                  if (!ok) return;
                  setUnsavedPrompt(null);
                  if (current.kind === 'close-tab') {
                    forceCloseTab(current.tabId);
                  } else {
                    if (current.quit) void window.kaonaDesktop?.quitApp?.();
                    else window.kaonaDesktop?.closeWindow();
                  }
                }}
                className="k-btn k-btn--primary py-1.5 px-3.5 text-xs font-semibold"
              >
                <Save className="h-3.5 w-3.5" />
                <span>Enregistrer et fermer</span>
              </button>
            </div>
          </div>
        </div>
      )}

      {/* v2.2.0: RIGHT-CLICK CONTEXT MENU (PAGE THUMBNAILS & PDF CANVAS) */}
      {contextMenu && (
        <div
          onClick={(e) => e.stopPropagation()}
          style={{
            left: Math.max(
              10,
              Math.min(
                contextMenu.x,
                (typeof window !== 'undefined' ? window.innerWidth : 1280) - 252
              )
            ),
            top: Math.max(
              10,
              Math.min(
                contextMenu.y,
                (typeof window !== 'undefined' ? window.innerHeight : 800) - 340
              )
            ),
          }}
          className="fixed z-[92] w-60 k-glass-modal rounded-xl p-1.5 border border-white/15 shadow-2xl text-xs space-y-0.5"
        >
          <div className="px-2.5 py-1 text-[10px] font-mono uppercase tracking-wider text-[var(--k-dim)] border-b border-white/8 mb-0.5">
            Page {contextMenu.pageIdx + 1} sur {pages.length}
          </div>

          {contextMenu.kind === 'canvas' && (
            <>
              <button
                type="button"
                onClick={() => {
                  const nx = contextMenu.normX ?? 0.35;
                  const ny = contextMenu.normY ?? 0.35;
                  const pIdx = contextMenu.pageIdx;
                  setContextMenu(null);
                  placeAnnotationOnActivePage('sticky-note', nx, ny, undefined, pIdx);
                }}
                className="w-full flex items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-start text-white/90 hover:bg-white/10 hover:text-white transition"
              >
                <MessageSquarePlus className="h-3.5 w-3.5 text-[var(--k-accent)] shrink-0" />
                <span>Ajouter une note post-it ici</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  const nx = contextMenu.normX ?? 0.3;
                  const ny = contextMenu.normY ?? 0.35;
                  const pIdx = contextMenu.pageIdx;
                  setContextMenu(null);
                  placeAnnotationOnActivePage('text', nx, ny, undefined, pIdx);
                }}
                className="w-full flex items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-start text-white/90 hover:bg-white/10 hover:text-white transition"
              >
                <Type className="h-3.5 w-3.5 text-[var(--k-accent)] shrink-0" />
                <span>Ajouter une zone de texte ici</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  const nx = contextMenu.normX ?? 0.32;
                  const ny = contextMenu.normY ?? 0.76;
                  const pIdx = contextMenu.pageIdx;
                  setContextMenu(null);
                  const sig =
                    pendingSignature ||
                    vault.find((v) => v.category === 'signature') ||
                    vault[0];
                  if (sig) {
                    placeAnnotationOnActivePage(
                      sig.category,
                      nx,
                      ny,
                      { imageDataUrl: sig.dataUrl, signatureId: sig.id },
                      pIdx
                    );
                  } else {
                    setActivePageIndex(pIdx);
                    setSigModalCategory('signature');
                    setSigModalOpen(true);
                  }
                }}
                className="w-full flex items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-start text-white/90 hover:bg-white/10 hover:text-white transition"
              >
                <PenTool className="h-3.5 w-3.5 text-[var(--k-accent)] shrink-0" />
                <span>Apposer ma signature ici</span>
              </button>

              <button
                type="button"
                onClick={() => {
                  const pIdx = contextMenu.pageIdx;
                  setContextMenu(null);
                  setActivePageIndex(pIdx);
                  setActiveTool('edit-pdf-text');
                }}
                className="w-full flex items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-start text-white/90 hover:bg-white/10 hover:text-white transition"
              >
                <FilePenLine className="h-3.5 w-3.5 text-[var(--k-accent)] shrink-0" />
                <span>Modifier le texte natif (E)</span>
              </button>

              <div className="h-px bg-white/8 my-1" />
            </>
          )}

          <button
            type="button"
            onClick={() => {
              const pIdx = contextMenu.pageIdx;
              setContextMenu(null);
              setActivePageIndex(pIdx);
              setSearchableOcrOpen(true);
            }}
            className="w-full flex items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-start text-white/90 hover:bg-white/10 hover:text-white transition"
          >
            <ScanText className="h-3.5 w-3.5 text-[var(--k-accent)] shrink-0" />
            <span>Rendre cherchable par OCR…</span>
          </button>

          <button
            type="button"
            onClick={() => {
              const pIdx = contextMenu.pageIdx;
              setContextMenu(null);
              handleRotatePage(pIdx);
            }}
            className="w-full flex items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-start text-white/90 hover:bg-white/10 hover:text-white transition"
          >
            <RotateCw className="h-3.5 w-3.5 text-white/70 shrink-0" />
            <span>Pivoter la page de 90°</span>
          </button>

          <button
            type="button"
            onClick={() => {
              const pIdx = contextMenu.pageIdx;
              setContextMenu(null);
              handleClonePage(pIdx);
            }}
            className="w-full flex items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-start text-white/90 hover:bg-white/10 hover:text-white transition"
          >
            <Copy className="h-3.5 w-3.5 text-white/70 shrink-0" />
            <span>Dupliquer la page</span>
          </button>

          <button
            type="button"
            onClick={() => {
              const pIdx = contextMenu.pageIdx;
              setContextMenu(null);
              handleInsertBlankPage(pIdx + 1);
            }}
            className="w-full flex items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-start text-white/90 hover:bg-white/10 hover:text-white transition"
          >
            <Plus className="h-3.5 w-3.5 text-white/70 shrink-0" />
            <span>Insérer une page vierge après</span>
          </button>

          {pages.length > 1 && (
            <button
              type="button"
              onClick={() => {
                setContextMenu(null);
                setSpreadTwoPageMode((v) => !v);
              }}
              className="w-full flex items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-start text-white/90 hover:bg-white/10 hover:text-white transition"
            >
              <Columns2 className="h-3.5 w-3.5 text-white/70 shrink-0" />
              <span>
                {spreadTwoPageMode ? 'Revenir en Vue 1 Page' : 'Activer Vue Livre 2 Pages'}
              </span>
            </button>
          )}

          {pages.length > 1 && (
            <>
              <div className="h-px bg-white/8 my-1" />
              <button
                type="button"
                onClick={() => {
                  const pIdx = contextMenu.pageIdx;
                  setContextMenu(null);
                  handleDeletePage(pIdx);
                }}
                className="w-full flex items-center gap-2.5 rounded-lg px-2.5 py-1.5 text-start text-rose-300 hover:bg-rose-500/15 transition"
              >
                <Trash2 className="h-3.5 w-3.5 shrink-0" />
                <span>Supprimer cette page</span>
              </button>
            </>
          )}
        </div>
      )}

      {/* Capture effect, then the native scanner result: name, optional OCR, Open / Save to… */}
      {scanFx && (
        <ScanCaptureFx
          base64={scanFx.pages[0].base64}
          width={scanFx.pages[0].width}
          height={scanFx.pages[0].height}
          onDone={() => {
            setScanSession(scanFx);
            setScanFx(null);
          }}
        />
      )}
      {scanSession && (
        <Suspense fallback={null}>
          <ScanReadyModal
            pages={scanSession.pages}
            truncated={scanSession.truncated}
            onClose={() => setScanSession(null)}
            onOpenPdf={handleOpenScannedPdf}
            onNotify={showToast}
          />
        </Suspense>
      )}

      {/* v2.2.0: MULTI-PAGE SEARCHABLE PDF OCR STUDIO (INVISIBLE ISO 32000-1 3 Tr VECTOR TEXT LAYER) */}
      {searchableOcrOpen && (
        <Suspense fallback={null}>
          <SearchableOcrModal
        isOpen={searchableOcrOpen}
        onClose={() => setSearchableOcrOpen(false)}
        sourceDocs={sourceDocs}
        pages={pages}
        annotations={annotations}
        activePageIndex={activePageIndex}
        scannedPageIndices={scannedPageIndices}
        docTitle={metadata.title || 'Document'}
        onApplySearchableDocs={handleApplySearchableDocs}
        onSaveExtractedMarkdown={(bytes, fileName) => {
          saveBytesToDisk(bytes, fileName, 'text/markdown;charset=utf-8', 'md');
        }}
        onNotify={showToast}
      />
        </Suspense>
      )}

      {/* v2.2.0: INSTANT PASSWORD PROMPT MODAL WHEN OPENING AN ENCRYPTED PDF */}
      {Boolean(pendingEncryptedPdf) && (
        <Suspense fallback={null}>
          <PasswordPromptModal
        pendingRequest={pendingEncryptedPdf}
        onClose={() => setPendingEncryptedPdf(null)}
        onUnlockSubmit={handleUnlockPendingEncryptedPdf}
      />
        </Suspense>
      )}

      {/* v2.3.0: PIN-ABLE SNIPPET CARDS DOCK (SHIFT+S) */}
      <PinnedSnippetsDock
        snippets={pinnedSnippets}
        onJumpToPage={(pageNumber) => navigateToPage(Math.max(0, pageNumber - 1))}
        onRemoveSnippet={(id) =>
          setPinnedSnippets((prev) => prev.filter((s) => s.id !== id))
        }
        onUpdateSnippet={(id, patch) =>
          setPinnedSnippets((prev) =>
            prev.map((s) => (s.id === id ? { ...s, ...patch } : s))
          )
        }
        onClearAll={() => setPinnedSnippets([])}
        onToast={showToast}
      />

      {/* v2.3.0: ANTI-USURPATION OFFICIAL WATERMARK & SUPPORTING DOSSIER STUDIO (<= 2 MB) */}
      {antiUsurpationOpen && (
        <Suspense fallback={null}>
          <AntiUsurpationModal
        isOpen={antiUsurpationOpen}
        onClose={() => setAntiUsurpationOpen(false)}
        sourceDocs={sourceDocs}
        pages={pages}
        annotations={annotations}
        docTitle={metadata.title || 'Document'}
        defaultApplicantName={cryptoSeal.signerFullName || ''}
        onOpenGeneratedPdfInWorkspace={(bytes, title) => {
          setAntiUsurpationOpen(false);
          handleOpenGeneratedPdfInNewTab(bytes, title);
        }}
        onSavePdfToDisk={async (bytes, fileName) => {
          await saveBytesToDisk(bytes, fileName, 'application/pdf', 'pdf');
        }}
        onNotify={showToast}
      />
        </Suspense>
      )}

      {/* v2.3.0: LOCAL ACCOUNTING INVOICE BATCH PARSER, RENAMER & CSV/EXCEL EXPORTER */}
      {invoiceAccountingOpen && (
        <Suspense fallback={null}>
          <InvoiceAccountingModal
        isOpen={invoiceAccountingOpen}
        onClose={() => setInvoiceAccountingOpen(false)}
        onSaveBytesToDisk={async (bytes, fileName, mimeType, ext) => {
          await saveBytesToDisk(bytes, fileName, mimeType, ext);
        }}
        onOpenInvoiceInWorkspace={(bytes, fileName) => {
          setInvoiceAccountingOpen(false);
          handleOpenGeneratedPdfInNewTab(bytes, fileName);
        }}
        onNotify={showToast}
      />
        </Suspense>
      )}

      {/* v2.4.2: HARDWARE PHOTO & VIDEO COMPRESSOR (NATIVE iOS AVFOUNDATION/IMAGEIO + WEB) */}
      {mediaCompressorOpen && (
        <Suspense fallback={null}>
          <MediaCompressorModal
        isOpen={mediaCompressorOpen}
        onClose={() => setMediaCompressorOpen(false)}
        onSaveBytesToDisk={async (bytes, fileName, mimeType, ext) => {
          await saveBytesToDisk(bytes, fileName, mimeType, ext);
        }}
        onOpenGeneratedPdfInWorkspace={(bytes, title) => {
          setMediaCompressorOpen(false);
          void handleOpenGeneratedPdfInNewTab(bytes, title);
        }}
        onNotify={showToast}
      />
        </Suspense>
      )}

      {/* Phone tools reached from the Tools and Explore tabs */}
      {photoLocationOpen && (
        <Suspense fallback={null}>
          <PhotoLocationSheet onClose={() => setPhotoLocationOpen(false)} showToast={showToast} />
        </Suspense>
      )}
      {fileHashSheet && (
        <Suspense fallback={null}>
          <FileHashSheet
            initial={fileHashSheet.initial}
            onClose={() => setFileHashSheet(null)}
            showToast={showToast}
          />
        </Suspense>
      )}

      {/* v2.3.4: NATIVE MOBILE / iOS & ANDROID 5-TAB READER DOCK + STRUCTURED GRID BOTTOM SHEETS (ZERO HORIZONTAL SWIPING) */}
      {isMobileViewport && pages.length > 0 && !zenMode && (
        <>
          {mobileSheet && (
            <>
              <div
                onClick={() => setMobileSheet(null)}
                className="fixed inset-0 z-30 bg-black/45 md:hidden"
              />
              <div
                style={{
                  bottom: 'calc(max(0.5rem, var(--k-safe-bottom, 0px)) + 3.9rem)',
                }}
                onClick={(e) => e.stopPropagation()}
                className="fixed left-2.5 right-2.5 z-40 k-glass-modal rounded-2xl border border-white/14 shadow-[0_24px_60px_rgba(0,0,0,0.88)] p-3.5 max-h-[60dvh] overflow-y-auto space-y-3 md:hidden"
              >
                {/* Sheet 1: LIRE & AFFICHAGE */}
                {mobileSheet === 'read' && (
                  <>
                    <div className="flex items-center justify-between border-b border-white/10 pb-2">
                      <span className="text-xs font-semibold text-white">
                        Affichage &amp; Lecture
                      </span>
                      <button
                        type="button"
                        onClick={() => setMobileSheet(null)}
                        className="h-6 w-6 rounded-full bg-white/8 flex items-center justify-center text-white/70"
                      >
                        <XIcon className="h-3.5 w-3.5" />
                      </button>
                    </div>

                    {/* Page & Zoom Controls */}
                    <div className="grid grid-cols-2 gap-2">
                      <div className="flex items-center justify-between rounded-xl bg-white/[0.04] border border-white/10 px-2 py-1.5">
                        <button
                          type="button"
                          onClick={() => navigateToPage(activePageIndex - 1)}
                          disabled={activePageIndex === 0}
                          className="p-1 text-white/80 disabled:opacity-25"
                        >
                          <ChevronLeft className="rtl-flip h-4 w-4" />
                        </button>
                        <span className="text-xs font-mono font-semibold text-white">
                          {activePageIndex + 1} / {pages.length}
                        </span>
                        <button
                          type="button"
                          onClick={() => navigateToPage(activePageIndex + 1)}
                          disabled={activePageIndex >= pages.length - 1}
                          className="p-1 text-white/80 disabled:opacity-25"
                        >
                          <ChevronRight className="rtl-flip h-4 w-4" />
                        </button>
                      </div>

                      <div className="flex items-center justify-between rounded-xl bg-white/[0.04] border border-white/10 px-2 py-1.5">
                        <button
                          type="button"
                          onClick={() =>
                            setZoom((z) => Math.max(0.25, +(z - 0.12).toFixed(2)))
                          }
                          className="p-1 text-white/80"
                        >
                          <ZoomOut className="h-4 w-4" />
                        </button>
                        <button
                          type="button"
                          onClick={() => fitPageToViewport(false)}
                          className="text-[11px] font-mono font-semibold text-[var(--k-accent)] px-1"
                        >
                          Ajuster ({Math.round(zoom * 100)}%)
                        </button>
                        <button
                          type="button"
                          onClick={() =>
                            setZoom((z) => Math.min(3.0, +(z + 0.12).toFixed(2)))
                          }
                          className="p-1 text-white/80"
                        >
                          <ZoomIn className="h-4 w-4" />
                        </button>
                      </div>
                    </div>

                    {/* Reading Layout */}
                    {pages.length > 1 && (
                      <div>
                        <div className="text-[10px] font-semibold uppercase tracking-wider text-[var(--k-dim)] mb-1.5">
                          Mode de défilement
                        </div>
                        <div className="grid grid-cols-3 gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              setSpreadTwoPageMode(false);
                              setContinuousScrollMode(true);
                            }}
                            className={`rounded-xl py-2 px-2 text-[11px] font-medium border transition ${
                              continuousScrollMode && !spreadTwoPageMode
                                ? 'bg-[rgba(var(--k-accent-rgb),0.16)] border-[var(--k-accent)]/50 text-white'
                                : 'bg-white/[0.03] border-white/8 text-[var(--k-muted)]'
                            }`}
                          >
                            Continu
                          </button>
                          <button
                            type="button"
                            onClick={() => {
                              setSpreadTwoPageMode(false);
                              setContinuousScrollMode(false);
                            }}
                            className={`rounded-xl py-2 px-2 text-[11px] font-medium border transition ${
                              !continuousScrollMode && !spreadTwoPageMode
                                ? 'bg-[rgba(var(--k-accent-rgb),0.16)] border-[var(--k-accent)]/50 text-white'
                                : 'bg-white/[0.03] border-white/8 text-[var(--k-muted)]'
                            }`}
                          >
                            Page par page
                          </button>
                          <button
                            type="button"
                            onClick={() => setSpreadTwoPageMode((v) => !v)}
                            className={`rounded-xl py-2 px-2 text-[11px] font-medium border transition ${
                              spreadTwoPageMode
                                ? 'bg-[rgba(var(--k-accent-rgb),0.16)] border-[var(--k-accent)]/50 text-white'
                                : 'bg-white/[0.03] border-white/8 text-[var(--k-muted)]'
                            }`}
                          >
                            Double page
                          </button>
                        </div>
                      </div>
                    )}

                    {/* Paper Comfort Themes */}
                    <div>
                      <div className="text-[10px] font-semibold uppercase tracking-wider text-[var(--k-dim)] mb-1.5">
                        {t('tint.title')}
                      </div>
                      <div className="grid grid-cols-4 gap-1.5">
                        {(
                          [
                            { id: 'normal', label: t('tint.light'), bg: '#ffffff' },
                            { id: 'claude-warm', label: t('tint.ivory'), bg: '#f7f2e7' },
                            { id: 'dark-paper', label: t('tint.dark'), bg: '#181a20' },
                            { id: 'oled-black', label: 'OLED', bg: '#000000' },
                          ] as const
                        ).map((pt) => (
                          <button
                            key={pt.id}
                            type="button"
                            onClick={() => handleSelectVisualTheme(pt.id)}
                            className={`rounded-xl py-2 px-1.5 text-[11px] font-medium border flex flex-col items-center gap-1 transition ${
                              readingComfortMode === pt.id
                                ? 'bg-[rgba(var(--k-accent-rgb),0.16)] border-[var(--k-accent)]/50 text-white'
                                : 'bg-white/[0.03] border-white/8 text-[var(--k-muted)]'
                            }`}
                          >
                            <span
                              style={{ backgroundColor: pt.bg }}
                              className="h-3.5 w-3.5 rounded-full border border-white/30"
                            />
                            <span>{pt.label}</span>
                          </button>
                        ))}
                      </div>
                    </div>

                    {/* Zen & Voice */}
                    <div className="grid grid-cols-2 gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setMobileSheet(null);
                          setZenMode(true);
                        }}
                        className="k-btn py-2 justify-center text-xs"
                      >
                        <Maximize2 className="h-3.5 w-3.5 text-[var(--k-accent)]" />
                        <span>Plein écran Zen</span>
                      </button>
                      <button
                        type="button"
                        onClick={() => {
                          setMobileSheet(null);
                          setVoiceReaderOpen((v) => !v);
                        }}
                        className="k-btn py-2 justify-center text-xs"
                      >
                        <Volume2 className="h-3.5 w-3.5 text-[var(--k-accent)]" />
                        <span>Lecture vocale</span>
                      </button>
                    </div>
                  </>
                )}

                {/* Sheet 2: ANNOTER */}
                {mobileSheet === 'annotate' && (
                  <>
                    <div className="flex items-center justify-between border-b border-white/10 pb-2">
                      <span className="text-xs font-semibold text-white">
                        Annoter &amp; Relire
                      </span>
                      <div className="flex items-center gap-1.5">
                        <button
                          type="button"
                          onClick={handleUndo}
                          disabled={undoStack.length === 0}
                          className="k-btn k-btn--icon py-1 px-2 text-[11px]"
                        >
                          <Undo2 className="h-3 w-3" />
                        </button>
                        <button
                          type="button"
                          onClick={handleRedo}
                          disabled={redoStack.length === 0}
                          className="k-btn k-btn--icon py-1 px-2 text-[11px]"
                        >
                          <Redo2 className="h-3 w-3" />
                        </button>
                        <button
                          type="button"
                          onClick={() => setMobileSheet(null)}
                          className="h-6 w-6 rounded-full bg-white/8 flex items-center justify-center text-white/70"
                        >
                          <XIcon className="h-3.5 w-3.5" />
                        </button>
                      </div>
                    </div>

                    <div className="grid grid-cols-3 gap-2">
                      {(
                        [
                          { tool: 'highlight', label: 'Surligner', icon: Highlighter },
                          { tool: 'freehand', label: 'Stylo', icon: Pencil },
                          { tool: 'sticky-note', label: 'Note', icon: MessageSquare },
                          { tool: 'underline', label: 'Souligner', icon: UnderlineIcon },
                          { tool: 'strikethrough', label: 'Barrer', icon: Strikethrough },
                          { tool: 'callout', label: 'Encadré', icon: MessageSquarePlus },
                          { tool: 'arrow', label: 'Flèche', icon: MoveUpRight },
                          { tool: 'rectangle', label: 'Rectangle', icon: SquareIcon },
                          { tool: 'translate', label: 'Traduire', icon: Languages },
                        ] as const
                      ).map((item) => {
                        const Icon = item.icon;
                        const active = activeTool === item.tool;
                        return (
                          <button
                            key={item.tool}
                            type="button"
                            onClick={() => {
                              setToolbarCategory('annotate');
                              setActiveTool(active ? 'select' : item.tool);
                              setMobileSheet(null);
                            }}
                            className={`rounded-xl p-2.5 flex flex-col items-center gap-1.5 border text-[11px] font-medium transition ${
                              active
                                ? 'bg-[rgba(var(--k-accent-rgb),0.18)] border-[var(--k-accent)] text-white'
                                : 'bg-white/[0.03] border-white/10 text-white/85 active:bg-white/10'
                            }`}
                          >
                            <Icon className="h-4 w-4 text-[var(--k-accent)]" />
                            <span className="truncate max-w-full">{item.label}</span>
                          </button>
                        );
                      })}
                    </div>
                  </>
                )}

                {/* Sheet 3: SIGNER & REMPLIR */}
                {mobileSheet === 'sign' && (
                  <>
                    <div className="flex items-center justify-between border-b border-white/10 pb-2">
                      <span className="text-xs font-semibold text-white">
                        Signer &amp; Remplir
                      </span>
                      <button
                        type="button"
                        onClick={() => setMobileSheet(null)}
                        className="h-6 w-6 rounded-full bg-white/8 flex items-center justify-center text-white/70"
                      >
                        <XIcon className="h-3.5 w-3.5" />
                      </button>
                    </div>

                    <div className="grid grid-cols-3 gap-2">
                      <button
                        type="button"
                        onClick={() => {
                          setMobileSheet(null);
                          const sig =
                            vault.find((v) => v.category === 'signature') || vault[0];
                          if (sig) {
                            setPendingSignature(sig);
                            setActiveTool('signature');
                          } else {
                            setSigModalCategory('signature');
                            setSigModalOpen(true);
                          }
                        }}
                        className="rounded-xl p-2.5 flex flex-col items-center gap-1.5 border border-[var(--k-accent)]/45 bg-[rgba(var(--k-accent-rgb),0.14)] text-[11px] font-semibold text-white"
                      >
                        <PenTool className="h-4 w-4 text-[var(--k-accent)]" />
                        <span className="truncate max-w-full">{t('mode.sign')}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setMobileSheet(null);
                          setSigModalCategory('signature');
                          setSigModalOpen(true);
                        }}
                        className="rounded-xl p-2.5 flex flex-col items-center gap-1.5 border border-white/10 bg-white/[0.03] text-[11px] font-medium text-white/85"
                      >
                        <Plus className="h-4 w-4 text-[var(--k-accent)]" />
                        <span className="truncate max-w-full">{t('sign.vault')}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setMobileSheet(null);
                          setAutoParapheurOpen(true);
                        }}
                        className="rounded-xl p-2.5 flex flex-col items-center gap-1.5 border border-white/10 bg-white/[0.03] text-[11px] font-medium text-white/85"
                      >
                        <Stamp className="h-4 w-4 text-[var(--k-accent)]" />
                        <span className="truncate max-w-full">{t('sign.initials')}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setMobileSheet(null);
                          setActiveTool('date');
                        }}
                        className="rounded-xl p-2.5 flex flex-col items-center gap-1.5 border border-white/10 bg-white/[0.03] text-[11px] font-medium text-white/85"
                      >
                        <Calendar className="h-4 w-4 text-[var(--k-accent)]" />
                        <span className="truncate max-w-full">{t('sign.date')}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setMobileSheet(null);
                          setActiveTool('checkmark');
                        }}
                        className="rounded-xl p-2.5 flex flex-col items-center gap-1.5 border border-white/10 bg-white/[0.03] text-[11px] font-medium text-white/85"
                      >
                        <Check className="h-4 w-4 text-[var(--k-accent)]" />
                        <span className="truncate max-w-full">{t('sign.check')}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setMobileSheet(null);
                          setActiveTool('text');
                        }}
                        className="rounded-xl p-2.5 flex flex-col items-center gap-1.5 border border-white/10 bg-white/[0.03] text-[11px] font-medium text-white/85"
                      >
                        <Type className="h-4 w-4 text-[var(--k-accent)]" />
                        <span className="truncate max-w-full">{t('sign.text')}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setMobileSheet(null);
                          setUtilityTab('stamps');
                          setUtilitiesOpen(true);
                        }}
                        className="rounded-xl p-2.5 flex flex-col items-center gap-1.5 border border-white/10 bg-white/[0.03] text-[11px] font-medium text-white/85"
                      >
                        <Stamp className="h-4 w-4 text-[var(--k-accent)]" />
                        <span className="truncate max-w-full">{t('sign.stamp')}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setMobileSheet(null);
                          setEnterpriseTab('crypto-seal');
                          setEnterpriseModalOpen(true);
                        }}
                        className="rounded-xl p-2.5 flex flex-col items-center gap-1.5 border border-white/10 bg-white/[0.03] text-[11px] font-medium text-white/85"
                      >
                        <BadgeCheck className="h-4 w-4 text-emerald-400" />
                        <span className="truncate max-w-full">{t('sign.certificate')}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setMobileSheet(null);
                          setAntiUsurpationOpen(true);
                        }}
                        className="rounded-xl p-2.5 flex flex-col items-center gap-1.5 border border-white/10 bg-white/[0.03] text-[11px] font-medium text-white/85"
                      >
                        <ShieldAlert className="h-4 w-4 text-amber-400" />
                        <span className="truncate max-w-full">{t('sign.idWatermark')}</span>
                      </button>
                    </div>
                  </>
                )}

                {/* Sheet 4: OUTILS, ÉDITION & STUDIOS PRO */}
                {mobileSheet === 'tools' && (
                  <>
                    <div className="flex items-center justify-between border-b border-white/10 pb-2">
                      <span className="text-xs font-semibold text-white">
                        {t('sheet.toolsTitle')}
                      </span>
                      <button
                        type="button"
                        onClick={() => setMobileSheet(null)}
                        className="h-6 w-6 rounded-full bg-white/8 flex items-center justify-center text-white/70"
                      >
                        <XIcon className="h-3.5 w-3.5" />
                      </button>
                    </div>

                    <div className="grid grid-cols-3 gap-2">
                      {documentScannerUsable && (
                        <button
                          type="button"
                          onClick={handleScanDocument}
                          className="rounded-xl p-2.5 flex flex-col items-center gap-1.5 border border-[var(--k-accent)]/40 bg-[rgba(var(--k-accent-rgb),0.1)] text-[11px] font-medium text-white/90"
                        >
                          <ScanLine className="h-4 w-4 text-[var(--k-accent)]" />
                          <span className="truncate max-w-full">{t('scan.buttonShort')}</span>
                        </button>
                      )}
                      <button
                        type="button"
                        onClick={() => {
                          setMobileSheet(null);
                          setSearchableOcrOpen(true);
                        }}
                        className="rounded-xl p-2.5 flex flex-col items-center gap-1.5 border border-white/10 bg-white/[0.03] text-[11px] font-medium text-white/85"
                      >
                        <ScanText className="h-4 w-4 text-[var(--k-accent)]" />
                        <span className="truncate max-w-full">OCR PDF</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setMobileSheet(null);
                          setActiveTool('edit-pdf-text');
                        }}
                        className="rounded-xl p-2.5 flex flex-col items-center gap-1.5 border border-white/10 bg-white/[0.03] text-[11px] font-medium text-white/85"
                      >
                        <FilePenLine className="h-4 w-4 text-[var(--k-accent)]" />
                        <span className="truncate max-w-full">{t('sheet.editText')}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setMobileSheet(null);
                          setActiveTool('magic-eraser');
                        }}
                        className="rounded-xl p-2.5 flex flex-col items-center gap-1.5 border border-white/10 bg-white/[0.03] text-[11px] font-medium text-white/85"
                      >
                        <Eraser className="h-4 w-4 text-[var(--k-accent)]" />
                        <span className="truncate max-w-full">{t('sheet.eraser')}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setMobileSheet(null);
                          setAutoRedactOpen(true);
                        }}
                        className="rounded-xl p-2.5 flex flex-col items-center gap-1.5 border border-white/10 bg-white/[0.03] text-[11px] font-medium text-white/85"
                      >
                        <Shield className="h-4 w-4 text-rose-400" />
                        <span className="truncate max-w-full">{t('sheet.autoGdpr')}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setMobileSheet(null);
                          setActiveTool('crop');
                        }}
                        className="rounded-xl p-2.5 flex flex-col items-center gap-1.5 border border-white/10 bg-white/[0.03] text-[11px] font-medium text-white/85"
                      >
                        <Crop className="h-4 w-4 text-[var(--k-accent)]" />
                        <span className="truncate max-w-full">{t('sheet.crop')}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setMobileSheet(null);
                          setOrganizerOpen(true);
                        }}
                        className="rounded-xl p-2.5 flex flex-col items-center gap-1.5 border border-white/10 bg-white/[0.03] text-[11px] font-medium text-white/85"
                      >
                        <LayoutGrid className="h-4 w-4 text-[var(--k-accent)]" />
                        <span className="truncate max-w-full">{t('sheet.organize')}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setMobileSheet(null);
                          setOfficeExportOpen(true);
                        }}
                        className="rounded-xl p-2.5 flex flex-col items-center gap-1.5 border border-white/10 bg-white/[0.03] text-[11px] font-medium text-white/85"
                      >
                        <FileOutput className="h-4 w-4 text-[var(--k-accent)]" />
                        <span className="truncate max-w-full">{t('sheet.toWord')}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setMobileSheet(null);
                          setAiAuditOpen(true);
                        }}
                        className="rounded-xl p-2.5 flex flex-col items-center gap-1.5 border border-white/10 bg-white/[0.03] text-[11px] font-medium text-white/85"
                      >
                        <Cpu className="h-4 w-4 text-[var(--k-accent)]" />
                        <span className="truncate max-w-full">{t('sheet.aiAudit')}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setMobileSheet(null);
                          setMediaCompressorOpen(true);
                        }}
                        className="rounded-xl p-2.5 flex flex-col items-center gap-1.5 border border-white/10 bg-white/[0.03] text-[11px] font-medium text-white/85"
                      >
                        <Minimize2 className="h-4 w-4 text-[var(--k-accent)]" />
                        <span className="truncate max-w-full">{t('sheet.photoVideo')}</span>
                      </button>

                      <button
                        type="button"
                        onClick={() => {
                          setMobileSheet(null);
                          setSettingsInitialSection('export');
                          setSettingsModalOpen(true);
                        }}
                        className="rounded-xl p-2.5 flex flex-col items-center gap-1.5 border border-[var(--k-accent)]/45 bg-[rgba(var(--k-accent-rgb),0.14)] text-[11px] font-semibold text-white"
                      >
                        <Download className="h-4 w-4 text-[var(--k-accent)]" />
                        <span className="truncate max-w-full">{t('sheet.export')}</span>
                      </button>
                    </div>
                  </>
                )}
              </div>
            </>
          )}

          <nav
            style={{
              bottom: 'max(0.5rem, var(--k-safe-bottom, 0px))',
            }}
            className="fixed left-2.5 right-2.5 z-40 k-glass-modal rounded-2xl border border-white/14 shadow-[0_16px_44px_rgba(0,0,0,0.85)] p-1 grid grid-cols-5 gap-1 text-[10.5px] md:hidden"
          >
            <button
              type="button"
              onClick={() =>
                setMobileSheet((prev) => (prev === 'read' ? null : 'read'))
              }
              className={`flex flex-col items-center gap-0.5 py-1.5 rounded-xl transition ${
                mobileSheet === 'read'
                  ? 'bg-[rgba(var(--k-accent-rgb),0.18)] text-[var(--k-accent)] font-semibold'
                  : 'text-white/80 active:bg-white/10'
              }`}
            >
              <BookOpen className="h-4 w-4" />
              <span>{t('mode.read')}</span>
            </button>

            <button
              type="button"
              onClick={() =>
                setMobileSheet((prev) =>
                  prev === 'annotate' ? null : 'annotate'
                )
              }
              className={`flex flex-col items-center gap-0.5 py-1.5 rounded-xl transition ${
                mobileSheet === 'annotate'
                  ? 'bg-[rgba(var(--k-accent-rgb),0.18)] text-[var(--k-accent)] font-semibold'
                  : 'text-white/80 active:bg-white/10'
              }`}
            >
              <Highlighter className="h-4 w-4" />
              <span>{t('mode.annotate')}</span>
            </button>

            <button
              type="button"
              onClick={() =>
                setMobileSheet((prev) => (prev === 'sign' ? null : 'sign'))
              }
              className={`flex flex-col items-center gap-0.5 py-1.5 rounded-xl transition ${
                mobileSheet === 'sign' || activeTool === 'signature'
                  ? 'bg-[rgba(var(--k-accent-rgb),0.18)] text-[var(--k-accent)] font-semibold'
                  : 'text-white/80 active:bg-white/10'
              }`}
            >
              <PenTool className="h-4 w-4" />
              <span>{t('mode.sign')}</span>
            </button>

            <button
              type="button"
              onClick={() => {
                setMobileSheet(null);
                setLeftSidebarCollapsed((v) => !v);
              }}
              className={`flex flex-col items-center gap-0.5 py-1.5 rounded-xl transition ${
                !leftSidebarCollapsed
                  ? 'bg-[rgba(var(--k-accent-rgb),0.18)] text-[var(--k-accent)] font-semibold'
                  : 'text-white/80 active:bg-white/10'
              }`}
            >
              <Layers className="h-4 w-4" />
              <span>
                {activePageIndex + 1}/{pages.length}
              </span>
            </button>

            <button
              type="button"
              onClick={() =>
                setMobileSheet((prev) => (prev === 'tools' ? null : 'tools'))
              }
              className={`flex flex-col items-center gap-0.5 py-1.5 rounded-xl transition ${
                mobileSheet === 'tools'
                  ? 'bg-[rgba(var(--k-accent-rgb),0.18)] text-[var(--k-accent)] font-semibold'
                  : 'text-white/80 active:bg-white/10'
              }`}
            >
              <LayoutGrid className="h-4 w-4" />
              <span>{t('mode.tools')}</span>
            </button>
          </nav>
        </>
      )}
    </div>
  );
}
