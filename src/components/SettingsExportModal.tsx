import React, { useEffect, useState } from 'react';
import {
  X,
  Settings,
  Download,
  Lock,
  Sparkles,
  FileText,
  Image as ImageIcon,
  Hash,
  HardDrive,
  Check,
  RefreshCw,
  Contrast,
  ArrowDownUp,
  Globe,
  ExternalLink,
  Palette,
  RotateCcw,
  Layers,
  SunMedium,
  Search,
  Keyboard,
  Bug,
  FolderOpen,
  Copy,
  Puzzle,
  Laptop,
  Volume2,
  VolumeX,
} from 'lucide-react';
import {
  KAONA_ACCENT_SWATCHES,
  KAONA_BG_SWATCHES,
  KAONA_THEMES,
  type AppearancePreferences,
  type BackgroundModeId,
  type ColorFilterMode,
  type CompressionPreset,
  type DocumentMetadata,
  type ExportFormat,
  type ExportSettings,
  type KaonaThemeId,
  type LoadedSourceDoc,
  type MagicEnhancementConfig,
  type PageAnnotation,
  type PageDescriptor,
  type PageNumberingPosition,
  type SurfaceBlurLevel,
  type UpdateCheckResult,
  type WatermarkConfig,
} from '../types/pdf';
import { resolveAppearanceTokens } from '../utils/appearanceEngine';
import {
  compileImagesExport,
  exportWorkspaceToPdfBytes,
  formatBytes,
} from '../utils/pdfEngine';
import { useI18n } from '../i18n/I18nContext';
import { getLanguageMeta, SUPPORTED_LANGUAGES, type TranslationKey } from '../i18n/translations';
import {
  getKaonaMotion,
  isKaonaSoundsMuted,
  getKaonaSoundGroups,
  hasMousePointer,
  onKaonaSoundsChange,
  setKaonaSoundGroupMuted,
  type KaonaSoundGroupId,
  KaonaDrawnCheck,
  KaonaToggle,
  playKaonaSound,
  setKaonaSoundsMuted,
} from '../utils/kaonaKit';
import { KaonaSelect } from './KaonaSelect';
import { BackgroundSection, KaonaAccountSection } from './KaonaAccountSettings';
import { releaseNoteBullets } from '../utils/releaseNotes';

interface SettingsExportModalProps {
  isOpen: boolean;
  initialSection?: 'export' | 'app';
  exportSettings: ExportSettings;
  sourceDocs: LoadedSourceDoc[];
  pages: PageDescriptor[];
  annotations: PageAnnotation[];
  watermark: WatermarkConfig;
  metadata: DocumentMetadata;
  magic?: MagicEnhancementConfig;
  theme: KaonaThemeId;
  appearancePrefs: AppearancePreferences;
  ambientPreviewDataUrl: string | null;
  lightBackdrop: boolean;
  autoUpdate: boolean;
  launchAtStartup?: boolean;
  appVersion: string;
  updateCheckResult: UpdateCheckResult | null;
  /** Microsoft Store (MSIX) build: the Store installs updates, so no check / auto-update here. */
  isWindowsStore?: boolean;
  isCheckingUpdate: boolean;
  isInstallingUpdate: boolean;
  updateProgressPercent: number | null;
  onClose: () => void;
  onUpdateExportSettings: (next: ExportSettings) => void;
  onChangeTheme: (t: KaonaThemeId) => void;
  onUpdateAppearancePrefs: (patch: Partial<AppearancePreferences>) => void;
  onResetAppearance: () => void;
  onToggleLightBackdrop: (v: boolean) => void;
  onToggleAutoUpdate: (v: boolean) => void;
  onToggleLaunchAtStartup?: (v: boolean) => void;
  onCheckUpdateNow: () => void;
  onInstallUpdateNow: () => void;
  onTriggerExportNow: () => void;
  onOpenCommandPalette?: () => void;
  onOpenShortcuts?: () => void;
  onOpenBugReport?: () => void;
}

const COMPRESSION_PRESETS: Array<{
  id: CompressionPreset;
  title: string;
  subtitle: string;
  dpi: number;
  quality: number;
}> = [
  {
    id: 'lossless',
    title: 'Sans perte • Impression Pro (300 DPI)',
    subtitle: 'Flux vectoriels originaux + signatures 3× haute définition',
    dpi: 3,
    quality: 0.96,
  },
  {
    id: 'balanced',
    title: 'Équilibré • Bureau Standard (150 DPI)',
    subtitle: 'Flux PDF optimisés, netteté parfaite, poids maîtrisé',
    dpi: 2,
    quality: 0.84,
  },
  {
    id: 'compact',
    title: 'Compact • Email & Web (110 DPI)',
    subtitle: 'Aplatit et compresse les pages pour réduire fortement la taille',
    dpi: 1.5,
    quality: 0.72,
  },
  {
    id: 'extreme',
    title: 'Ultra-Compressé • Pièce jointe légère (80 DPI)',
    subtitle: 'Compression maximale pour les portails limités en Mo',
    dpi: 1.05,
    quality: 0.5,
  },
];

export const SettingsExportModal: React.FC<SettingsExportModalProps> = ({
  isOpen,
  initialSection,
  exportSettings,
  sourceDocs,
  pages,
  annotations,
  watermark,
  metadata,
  magic,
  theme,
  appearancePrefs,
  ambientPreviewDataUrl,
  lightBackdrop,
  autoUpdate,
  launchAtStartup = false,
  appVersion,
  updateCheckResult,
  isWindowsStore = false,
  isCheckingUpdate,
  isInstallingUpdate,
  updateProgressPercent,
  onClose,
  onUpdateExportSettings,
  onChangeTheme,
  onUpdateAppearancePrefs,
  onResetAppearance,
  onToggleLightBackdrop,
  onToggleAutoUpdate,
  onToggleLaunchAtStartup,
  onCheckUpdateNow,
  onInstallUpdateNow,
  onTriggerExportNow,
  onOpenCommandPalette,
  onOpenShortcuts,
  onOpenBugReport,
}) => {
  const resolvedAppearance = React.useMemo(
    () => resolveAppearanceTokens(theme, appearancePrefs),
    [theme, appearancePrefs]
  );
  const {
    t,
    languagePreference,
    setLanguagePreference,
    autoDetectedLanguage,
    detectionSource,
  } = useI18n();

  const [activeTab, setActiveTab] = useState<'app' | 'export'>('app');
  const [estimatedBytes, setEstimatedBytes] = useState<number | null>(null);
  const [isCalculating, setIsCalculating] = useState<boolean>(false);
  const [allowCloudTranslation, setAllowCloudTranslation] = useState<boolean>(() => {
    if (typeof localStorage !== 'undefined') {
      return localStorage.getItem('kaona:allow-cloud-translation') === 'true';
    }
    return false;
  });
  const [extensionInfo, setExtensionInfo] = useState<{
    chromePath: string | null;
    firefoxPath: string | null;
    exists: boolean;
    downloadUrl: string;
    port: number;
  } | null>(null);
  // Installed apps do not ship the unpacked extension: the tutorial then starts with the download.
  const hasLocalExtension = Boolean(extensionInfo?.exists && extensionInfo.chromePath);
  const [isCopiedPath, setIsCopiedPath] = useState<boolean>(false);
  const [soundsMuted, setSoundsMuted] = useState<boolean>(() => isKaonaSoundsMuted());
  // Kit 1.3.0: one switch per sound type; no "Hover" without a mouse (phones, tablets).
  const [soundGroups, setSoundGroups] = useState(() => getKaonaSoundGroups());
  const showHover = React.useMemo(() => hasMousePointer(), []);

  useEffect(() => {
    if (isOpen) {
      setSoundsMuted(isKaonaSoundsMuted());
      setSoundGroups(getKaonaSoundGroups());
    }
  }, [isOpen]);

  useEffect(
    () =>
      onKaonaSoundsChange(() => {
        setSoundsMuted(isKaonaSoundsMuted());
        setSoundGroups(getKaonaSoundGroups());
      }),
    []
  );

  const handleToggleSounds = () => {
    const nextMuted = !isKaonaSoundsMuted();
    if (nextMuted) {
      playKaonaSound('toggle-off');
      setKaonaSoundsMuted(true);
    } else {
      setKaonaSoundsMuted(false);
      playKaonaSound('toggle-on');
    }
    setSoundsMuted(nextMuted);
  };

  useEffect(() => {
    if (!isOpen) return;
    if (window.kaonaDesktop?.getExtensionPaths) {
      window.kaonaDesktop.getExtensionPaths().then(setExtensionInfo).catch(() => {});
    }
  }, [isOpen]);

  useEffect(() => {
    if (!isOpen) return;
    if (initialSection) {
      setActiveTab(initialSection);
    } else {
      setActiveTab(pages.length > 0 ? 'export' : 'app');
    }
  }, [isOpen, initialSection, pages.length]);

  // Original total bytes of unique source docs
  const originalSourceBytes = React.useMemo(() => {
    const usedIds = new Set(pages.map((p) => p.sourceDocId));
    let sum = 0;
    for (const s of sourceDocs) {
      if (usedIds.has(s.id)) sum += s.bytes.byteLength;
    }
    return sum;
  }, [sourceDocs, pages]);

  // Live calculation of the exact exported file size when settings change
  useEffect(() => {
    if (!isOpen || activeTab !== 'export' || pages.length === 0) return;
    let cancelled = false;
    setIsCalculating(true);

    const timer = setTimeout(async () => {
      try {
        if (exportSettings.format === 'pdf') {
          const out = await exportWorkspaceToPdfBytes({
            sourceDocs,
            pages,
            annotations,
            watermark,
            metadata,
            exportSettings,
            magic,
          });
          if (!cancelled) {
            setEstimatedBytes(out.byteLength);
            setIsCalculating(false);
          }
        } else {
          const out = await compileImagesExport({
            sourceDocs,
            pages,
            annotations,
            watermark,
            metadata,
            exportSettings,
            magic,
          });
          if (!cancelled) {
            setEstimatedBytes(out.bytes.byteLength);
            setIsCalculating(false);
          }
        }
      } catch {
        if (!cancelled) setIsCalculating(false);
      }
    }, 220);

    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [isOpen, activeTab, exportSettings, sourceDocs, pages, annotations, watermark, metadata, magic]);

  if (!isOpen) return null;

  const diffRatio =
    originalSourceBytes > 0 && estimatedBytes !== null
      ? Math.round(((estimatedBytes - originalSourceBytes) / originalSourceBytes) * 100)
      : null;

  const detectedMeta = getLanguageMeta(autoDetectedLanguage);
  const detectedSourceLabel =
    detectionSource === 'installer'
      ? t('settings.languageSource.installer')
      : detectionSource === 'system'
      ? t('settings.languageSource.system')
      : t('settings.languageSource.default');

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-[120] flex items-center justify-center bg-black/92 sm:bg-black/80 backdrop-blur-xl px-3 sm:px-4"
      style={{
        paddingTop: 'max(16px, calc(var(--k-safe-top, 0px) + 10px))',
        paddingBottom: 'max(16px, calc(var(--k-safe-bottom, 0px) + 10px))',
      }}
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="k-glass-modal w-full max-w-3xl overflow-hidden flex flex-col max-h-full sm:max-h-[88vh]"
      >
        {/* Header */}
        <div className="px-4 sm:px-6 pt-4 pb-3.5 border-b border-white/10 space-y-3">
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-center gap-3 min-w-0">
              <div className="h-9 w-9 rounded-xl bg-white/5 border border-white/10 flex items-center justify-center text-[var(--k-accent)] shrink-0">
                <Settings className="h-4 w-4" />
              </div>
              <div className="min-w-0">
                <h2 className="text-base font-semibold text-white truncate">
                  {t('settings.title')}
                </h2>
                <p className="text-xs text-[var(--k-dim)] line-clamp-2">
                  {t('settings.subtitle')}
                </p>
              </div>
            </div>

            <div className="flex items-center gap-2 shrink-0">
              {onOpenBugReport && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onOpenBugReport();
                  }}
                  title={t('app.reportBug')}
                  className="inline-flex items-center gap-1.5 h-8 px-2.5 rounded-lg bg-white/[0.04] hover:bg-white/[0.09] border border-white/10 text-[11.5px] font-medium text-[var(--k-muted)] hover:text-white transition cursor-pointer"
                >
                  <Bug className="h-3.5 w-3.5 opacity-85 shrink-0" />
                  <span className="hidden sm:inline">{t('app.reportBug')}</span>
                </button>
              )}

              <button
                type="button"
                onClick={onClose}
                aria-label={t('settings.close')}
                className="h-8 w-8 rounded-full bg-white/[0.06] hover:bg-white/12 active:bg-white/18 border border-white/10 flex items-center justify-center text-[var(--k-muted)] hover:text-white transition shrink-0"
              >
                <X className="h-4 w-4" />
              </button>
            </div>
          </div>

          <div className="grid grid-cols-2 sm:inline-flex items-center rounded-xl bg-white/[0.04] border border-white/10 p-0.5 w-full sm:w-auto">
            <button
              type="button"
              onClick={() => setActiveTab('app')}
              className={`flex items-center justify-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-medium whitespace-nowrap transition ${
                activeTab === 'app'
                  ? 'bg-[#1C349E] text-white border border-[#3b82f6]/50 font-semibold shadow-sm'
                  : 'text-[var(--k-muted)] hover:text-white'
              }`}
            >
              <Globe className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">{t('app.settings')}</span>
            </button>
            <button
              type="button"
              onClick={() => setActiveTab('export')}
              disabled={pages.length === 0}
              className={`flex items-center justify-center gap-1.5 rounded-lg px-3.5 py-1.5 text-xs font-medium whitespace-nowrap transition disabled:opacity-35 ${
                activeTab === 'export'
                  ? 'bg-[#1C349E] text-white border border-[#3b82f6]/50 font-semibold shadow-sm'
                  : 'text-[var(--k-muted)] hover:text-white'
              }`}
            >
              <Download className="h-3.5 w-3.5 shrink-0" />
              <span className="truncate">{t('inspector.tab.export')}</span>
            </button>
          </div>
        </div>

        {/* Body */}
        <div className="p-4 sm:p-6 overflow-y-auto space-y-5 sm:space-y-6" style={{ WebkitOverflowScrolling: 'touch' }}>
          {activeTab === 'app' ? (
            <>
              {/* QUICK TOOLS & KEYBOARD SHORTCUTS STRIP */}
              {(onOpenCommandPalette || onOpenShortcuts) && (
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2">
                  {onOpenCommandPalette && (
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onOpenCommandPalette();
                      }}
                      className="k-glass-card px-3 py-2.5 text-left flex items-center gap-2.5 hover:border-[var(--k-accent)]/50 hover:bg-white/[0.05] transition cursor-pointer"
                    >
                      <div className="h-8 w-8 rounded-lg bg-[rgba(var(--k-accent-rgb),0.14)] border border-[rgba(var(--k-accent-rgb),0.3)] flex items-center justify-center text-[var(--k-accent)] shrink-0">
                        <Search className="h-3.5 w-3.5" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="text-xs font-semibold text-white truncate">
                          {t('app.commandPalette')}
                        </div>
                        <div className="text-[10.5px] text-[var(--k-dim)] font-mono hidden md:block">
                          Ctrl + K
                        </div>
                      </div>
                    </button>
                  )}

                  {onOpenShortcuts && (
                    <button
                      type="button"
                      onClick={() => {
                        onClose();
                        onOpenShortcuts();
                      }}
                      className="hidden md:flex k-glass-card px-3 py-2.5 text-left items-center gap-2.5 hover:border-[var(--k-accent)]/50 hover:bg-white/[0.05] transition cursor-pointer"
                    >
                      <div className="h-8 w-8 rounded-lg bg-white/[0.05] border border-white/10 flex items-center justify-center text-[var(--k-accent)] shrink-0">
                        <Keyboard className="h-3.5 w-3.5" />
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="text-xs font-semibold text-white truncate">
                          {t('app.shortcuts')}
                        </div>
                        <div className="text-[10.5px] text-[var(--k-dim)] font-mono">
                          ? / F1
                        </div>
                      </div>
                    </button>
                  )}
                </div>
              )}

              {/* LANGUAGE SELECTOR (AUTO-DETECT + 15 LANGUAGES, ENGLISH DEFAULT FALLBACK) */}
              <div className="space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div>
                    <label className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-white">
                      <Globe className="h-3.5 w-3.5 text-[var(--k-accent)]" />
                      {t('settings.languageTitle')}
                    </label>
                    <p className="text-xs text-[var(--k-dim)] mt-0.5">
                      {t('settings.languageDesc')}
                    </p>
                  </div>
                </div>

                <button
                  type="button"
                  onClick={() => setLanguagePreference('auto')}
                  className={`w-full k-glass-card p-3.5 text-left flex items-center justify-between transition ${
                    languagePreference === 'auto'
                      ? 'border-[var(--k-accent)] bg-[rgba(var(--k-accent-rgb),0.13)]'
                      : 'hover:bg-white/[0.05]'
                  }`}
                >
                  <div className="flex items-center gap-3">
                    <span className="inline-flex h-7 px-2 items-center justify-center rounded-md bg-white/10 border border-white/15 text-[11px] font-mono font-bold text-[var(--k-accent)]">
                      AUTO
                    </span>
                    <div>
                      <div className="text-xs font-semibold text-white">
                        {t('settings.languageAuto', {
                          lang: `${detectedMeta.nativeName} — ${detectedSourceLabel}`,
                        })}
                      </div>
                      <div className="text-[11px] text-[var(--k-dim)]">
                        Installer / OS locale → fallback English (EN)
                      </div>
                    </div>
                  </div>
                  {languagePreference === 'auto' && (
                    <Check className="h-4 w-4 text-[var(--k-accent)] shrink-0" />
                  )}
                </button>

                <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-2">
                  {SUPPORTED_LANGUAGES.map((langItem) => {
                    const isSelected = languagePreference === langItem.code;
                    return (
                      <button
                        key={langItem.code}
                        type="button"
                        onClick={() => setLanguagePreference(langItem.code)}
                        className={`k-glass-card px-3 py-2.5 text-left flex items-center justify-between gap-2 transition ${
                          isSelected
                            ? 'border-[var(--k-accent)] bg-[rgba(var(--k-accent-rgb),0.14)]'
                            : 'hover:bg-white/[0.05]'
                        }`}
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <span
                            className={`inline-flex h-5 w-7 items-center justify-center rounded text-[10px] font-mono font-bold shrink-0 ${
                              isSelected
                                ? 'bg-[#1C349E] text-white'
                                : 'bg-white/8 text-[var(--k-muted)]'
                            }`}
                          >
                            {langItem.isoBadge}
                          </span>
                          <div className="min-w-0">
                            <div className="text-xs font-semibold text-white truncate">
                              {langItem.nativeName}
                            </div>
                            <div className="text-[10px] text-[var(--k-dim)] truncate">
                              {langItem.englishName}
                            </div>
                          </div>
                        </div>
                        {isSelected && (
                          <Check className="h-3.5 w-3.5 text-[var(--k-accent)] shrink-0" />
                        )}
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* INTERFACE SOUNDS (KAONA KIT 1.1.0 — localStorage['kaona:sons']) */}
              <div className="border-t border-white/10 pt-5 space-y-2.5">
                <div className="k-glass-card p-3.5 flex items-center justify-between gap-3">
                  <div className="flex items-center gap-3 min-w-0">
                    <div className="h-9 w-9 rounded-xl bg-white/[0.05] border border-white/10 flex items-center justify-center text-[var(--k-accent)] shrink-0">
                      {soundsMuted ? (
                        <VolumeX className="h-4 w-4 text-[var(--k-muted)]" />
                      ) : (
                        <Volume2 className="h-4 w-4" />
                      )}
                    </div>
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-white">
                        {t('settings.soundsTitle')}
                      </div>
                      <div className="text-[11px] text-[var(--k-dim)] leading-snug">
                        {t('settings.soundsDesc')}
                      </div>
                    </div>
                  </div>
                  <KaonaToggle
                    checked={!soundsMuted}
                    onChange={(on) => {
                      if (on === soundsMuted) handleToggleSounds();
                    }}
                    label={t('settings.soundsTitle')}
                  />
                </div>
                {!soundsMuted && soundGroups.length > 0 && (
                  <div className="k-glass-card p-3.5 space-y-2" data-testid="sound-types">
                    <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--k-dim)]">
                      {t('settings.soundsTypes')}
                    </div>
                    {soundGroups
                      .filter((g) => showHover || g.id !== 'hover')
                      .map((g) => {
                        const label = t(`settings.soundsGroup.${g.id as KaonaSoundGroupId}` as TranslationKey);
                        return (
                          <div key={g.id} className="flex items-center justify-between gap-3 pl-1" data-sound-type={g.id}>
                            <span className="text-xs text-white/85">{label}</span>
                            <KaonaToggle
                              checked={!g.coupe}
                              onChange={(on) => {
                                setKaonaSoundGroupMuted(g.id, !on);
                                setSoundGroups(getKaonaSoundGroups());
                              }}
                              label={label}
                            />
                          </div>
                        );
                      })}
                  </div>
                )}
              </div>

              {/* APPEARANCE, BACKGROUND & COLORS STUDIO */}
              <div className="border-t border-white/10 pt-5 space-y-4">
                <div className="flex flex-wrap items-start justify-between gap-2">
                  <div>
                    <label className="flex items-center gap-2 text-xs font-semibold uppercase tracking-wider text-white">
                      <Palette className="h-3.5 w-3.5 text-[var(--k-accent)]" />
                      {t('settings.appearance')}
                    </label>
                    <p className="text-xs text-[var(--k-dim)] mt-0.5">
                      {t('settings.appearanceDesc')}
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={onResetAppearance}
                    className="inline-flex items-center gap-1.5 rounded-lg border border-white/10 bg-white/[0.04] hover:bg-white/[0.09] px-2.5 py-1.5 text-[11px] font-medium text-[var(--k-muted)] hover:text-white transition shrink-0"
                  >
                    <RotateCcw className="h-3 w-3" />
                    <span>{t('settings.resetAppearance')}</span>
                  </button>
                </div>

                {/* LIVE PREVIEW BANNER */}
                <div
                  className="relative h-20 rounded-xl border border-white/12 overflow-hidden flex items-center justify-between px-3.5 sm:px-4"
                  style={{ backgroundColor: resolvedAppearance.bgHex }}
                >
                  {appearancePrefs.backgroundMode !== 'solid' && ambientPreviewDataUrl && (
                    <img
                      src={ambientPreviewDataUrl}
                      alt=""
                      className={`absolute inset-0 w-full h-full object-cover pointer-events-none select-none ${
                        appearancePrefs.backgroundMode === 'ambient-calm'
                          ? 'k-ambient-backdrop--calm'
                          : ''
                      }`}
                    />
                  )}

                  <div className="relative z-10 flex items-center gap-3 min-w-0">
                    <div
                      className="h-9 w-9 rounded-lg border border-white/15 flex items-center justify-center shrink-0"
                      style={{
                        backgroundColor:
                          appearancePrefs.surfaceBlur === 'matte'
                            ? resolvedAppearance.raisedBgHex
                            : 'rgba(255,255,255,0.06)',
                      }}
                    >
                      <Sparkles
                        className="h-4 w-4"
                        style={{ color: resolvedAppearance.accentHex }}
                      />
                    </div>
                    <div className="min-w-0">
                      <div className="text-xs font-semibold text-white truncate">
                        {t('settings.livePreview')}
                      </div>
                      <div className="text-[11px] text-white/65 truncate font-mono">
                        {resolvedAppearance.bgHex.toUpperCase()} •{' '}
                        {appearancePrefs.backgroundMode === 'solid'
                          ? t('settings.bgMode.solid')
                          : `${
                              appearancePrefs.backgroundMode === 'soft-static'
                                ? t('settings.bgMode.soft')
                                : t('settings.bgMode.calm')
                            } (${appearancePrefs.glowIntensity}%)`}
                      </div>
                    </div>
                  </div>

                  <span
                    className="relative z-10 inline-flex items-center gap-1.5 rounded-lg px-2.5 py-1 text-[11px] font-semibold text-white shrink-0 shadow-sm"
                    style={{ backgroundColor: resolvedAppearance.accentHex }}
                  >
                    Kaona Files
                  </span>
                </div>

                {/* 1. BACKGROUND STYLE (SOLID DEFAULT / SOFT STATIC / CALM AURA) */}
                <div className="space-y-2">
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--k-muted)]">
                    {t('settings.bgModeLabel')}
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    {(
                      [
                        {
                          id: 'solid',
                          title: t('settings.bgMode.solid'),
                          desc: t('settings.bgMode.solidDesc'),
                        },
                        {
                          id: 'soft-static',
                          title: t('settings.bgMode.soft'),
                          desc: t('settings.bgMode.softDesc'),
                        },
                        {
                          id: 'ambient-calm',
                          title: t('settings.bgMode.calm'),
                          desc: t('settings.bgMode.calmDesc'),
                        },
                      ] as Array<{ id: BackgroundModeId; title: string; desc: string }>
                    ).map((modeItem) => {
                      const active = appearancePrefs.backgroundMode === modeItem.id;
                      return (
                        <button
                          key={modeItem.id}
                          type="button"
                          onClick={() =>
                            onUpdateAppearancePrefs({ backgroundMode: modeItem.id })
                          }
                          className={`k-glass-card p-3 text-left flex flex-col justify-between gap-1 transition ${
                            active
                              ? 'border-[var(--k-accent)] bg-[rgba(var(--k-accent-rgb),0.14)]'
                              : 'hover:bg-white/[0.05]'
                          }`}
                        >
                          <div className="flex items-center justify-between gap-2">
                            <span className="text-xs font-semibold text-white">
                              {modeItem.title}
                            </span>
                            {active && (
                              <Check className="h-3.5 w-3.5 text-[var(--k-accent)] shrink-0" />
                            )}
                          </div>
                          <span className="text-[11px] text-[var(--k-dim)] leading-snug">
                            {modeItem.desc}
                          </span>
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* 2. GLOW EFFECT INTENSITY SLIDER (ATTENUATE OR BOOST HALO) */}
                <div className="k-glass-card p-3.5 space-y-2">
                  <div className="flex items-center justify-between gap-2">
                    <span className="flex items-center gap-2 text-xs font-medium text-white">
                      <SunMedium className="h-3.5 w-3.5 text-[var(--k-accent)]" />
                      {t('settings.glowIntensity')}
                    </span>
                    <span className="text-xs font-mono font-semibold text-[var(--k-accent)]">
                      {appearancePrefs.backgroundMode === 'solid'
                        ? '0 %'
                        : `${appearancePrefs.glowIntensity} %`}
                    </span>
                  </div>
                  <input
                    type="range"
                    min={0}
                    max={100}
                    step={5}
                    value={
                      appearancePrefs.backgroundMode === 'solid'
                        ? 0
                        : appearancePrefs.glowIntensity
                    }
                    onChange={(e) => {
                      const val = Number(e.target.value);
                      if (val <= 0) {
                        onUpdateAppearancePrefs({ backgroundMode: 'solid' });
                      } else {
                        onUpdateAppearancePrefs({
                          glowIntensity: val,
                          backgroundMode:
                            appearancePrefs.backgroundMode === 'solid'
                              ? 'soft-static'
                              : appearancePrefs.backgroundMode,
                        });
                      }
                    }}
                    className="w-full accent-[var(--k-accent)] cursor-pointer"
                  />
                </div>

                {/* 3. PANEL SURFACE & BLUR LEVEL */}
                <div className="space-y-2">
                  <div className="flex items-center gap-1.5 text-[11px] font-semibold uppercase tracking-wider text-[var(--k-muted)]">
                    <Layers className="h-3.5 w-3.5 text-[var(--k-accent)]" />
                    <span>{t('settings.surfaceBlurLabel')}</span>
                  </div>
                  <div className="grid grid-cols-1 sm:grid-cols-3 gap-2">
                    {(
                      [
                        { id: 'matte', label: t('settings.surfaceBlur.matte') },
                        { id: 'subtle', label: t('settings.surfaceBlur.subtle') },
                        { id: 'frosted', label: t('settings.surfaceBlur.frosted') },
                      ] as Array<{ id: SurfaceBlurLevel; label: string }>
                    ).map((blurOpt) => {
                      const active = appearancePrefs.surfaceBlur === blurOpt.id;
                      return (
                        <button
                          key={blurOpt.id}
                          type="button"
                          onClick={() =>
                            onUpdateAppearancePrefs({ surfaceBlur: blurOpt.id })
                          }
                          className={`k-glass-card px-3 py-2.5 text-left flex items-center justify-between gap-2 transition ${
                            active
                              ? 'border-[var(--k-accent)] bg-[rgba(var(--k-accent-rgb),0.14)]'
                              : 'hover:bg-white/[0.05]'
                          }`}
                        >
                          <span className="text-xs font-medium text-white truncate">
                            {blurOpt.label}
                          </span>
                          {active && (
                            <Check className="h-3.5 w-3.5 text-[var(--k-accent)] shrink-0" />
                          )}
                        </button>
                      );
                    })}
                  </div>
                </div>

                {/* 4. BACKGROUND COLOR & ACCENT COLOR PICKERS */}
                <div className="grid grid-cols-1 md:grid-cols-2 gap-3">
                  {/* Background Color Swatches + Custom Picker */}
                  <div className="k-glass-card p-3.5 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-white">
                        {t('settings.bgColorLabel')}
                      </span>
                      <span className="text-[11px] font-mono text-[var(--k-dim)]">
                        {resolvedAppearance.bgHex.toUpperCase()}
                      </span>
                    </div>
                    <div className="flex items-center gap-2 flex-wrap">
                      {KAONA_BG_SWATCHES.map((sw) => {
                        const isSelected =
                          resolvedAppearance.bgHex.toLowerCase() === sw.hex.toLowerCase();
                        return (
                          <button
                            key={sw.id}
                            type="button"
                            onClick={() =>
                              onUpdateAppearancePrefs({ customBgColor: sw.hex })
                            }
                            title={`${sw.label} (${sw.hex})`}
                            className={`h-7 w-7 rounded-full border transition flex items-center justify-center ${
                              isSelected
                                ? 'border-[var(--k-accent)] ring-2 ring-[rgba(var(--k-accent-rgb),0.45)] scale-105'
                                : 'border-white/20 hover:border-white/50'
                            }`}
                            style={{ backgroundColor: sw.hex }}
                          >
                            {isSelected && (
                              <Check className="h-3 w-3 text-[var(--k-accent)]" />
                            )}
                          </button>
                        );
                      })}

                      <label
                        className="inline-flex items-center gap-1.5 h-7 px-2.5 rounded-full border border-white/15 bg-white/[0.05] hover:bg-white/[0.1] text-[11px] text-white/90 cursor-pointer transition"
                        title={t('settings.customColor')}
                      >
                        <input
                          type="color"
                          value={resolvedAppearance.bgHex}
                          onChange={(e) =>
                            onUpdateAppearancePrefs({ customBgColor: e.target.value })
                          }
                          className="h-4 w-4 rounded-full border-0 bg-transparent p-0 cursor-pointer"
                        />
                        <span>{t('settings.customColor')}</span>
                      </label>
                    </div>
                  </div>

                  {/* Accent Color Swatches + Custom Picker */}
                  <div className="k-glass-card p-3.5 space-y-2.5">
                    <div className="flex items-center justify-between gap-2">
                      <span className="text-xs font-semibold text-white">
                        {t('settings.accentColorLabel')}
                      </span>
                      <span className="text-[11px] font-mono text-[var(--k-dim)]">
                        {resolvedAppearance.accentHex.toUpperCase()}
                      </span>
                    </div>
                    <div className="flex items-center gap-2 flex-wrap">
                      {KAONA_ACCENT_SWATCHES.map((sw) => {
                        const isSelected =
                          resolvedAppearance.accentHex.toLowerCase() ===
                          sw.hex.toLowerCase();
                        return (
                          <button
                            key={sw.id}
                            type="button"
                            onClick={(e) => {
                              const apply = () => onUpdateAppearancePrefs({ customAccentColor: sw.hex });
                              const motion = getKaonaMotion();
                              if (motion?.themeRipple) motion.themeRipple(e.currentTarget, apply, { mode: 'wave', color: sw.hex });
                              else apply();
                            }}
                            title={`${sw.label} (${sw.hex})`}
                            className={`h-7 w-7 rounded-full border transition flex items-center justify-center ${
                              isSelected
                                ? 'border-white ring-2 ring-white/40 scale-105'
                                : 'border-white/20 hover:border-white/50'
                            }`}
                            style={{ backgroundColor: sw.hex }}
                          >
                            {isSelected && <Check className="h-3 w-3 text-[#0b0c10]" />}
                          </button>
                        );
                      })}

                      <label
                        className="inline-flex items-center gap-1.5 h-7 px-2.5 rounded-full border border-white/15 bg-white/[0.05] hover:bg-white/[0.1] text-[11px] text-white/90 cursor-pointer transition"
                        title={t('settings.customColor')}
                      >
                        <input
                          type="color"
                          value={resolvedAppearance.accentHex}
                          onChange={(e) =>
                            onUpdateAppearancePrefs({ customAccentColor: e.target.value })
                          }
                          className="h-4 w-4 rounded-full border-0 bg-transparent p-0 cursor-pointer"
                        />
                        <span>{t('settings.customColor')}</span>
                      </label>
                    </div>
                  </div>
                </div>

                {/* 5. QUICK KAONA PRESETS & PDF CANVAS PAPER BACKDROP */}
                <div className="space-y-2">
                  <div className="text-[11px] font-semibold uppercase tracking-wider text-[var(--k-muted)]">
                    {t('settings.themePresets')}
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2.5">
                    <div className="flex items-center gap-2 flex-wrap">
                      {KAONA_THEMES.map((th) => {
                        const isPresetActive =
                          theme === th.id &&
                          !appearancePrefs.customBgColor &&
                          !appearancePrefs.customAccentColor;
                        return (
                          <button
                            key={th.id}
                            type="button"
                            onClick={() => onChangeTheme(th.id)}
                            className={`k-btn text-xs ${isPresetActive ? 'is-active' : ''}`}
                          >
                            <span
                              className="h-2.5 w-2.5 rounded-full border border-white/25"
                              style={{ backgroundColor: th.color }}
                            />
                            {th.label}
                          </button>
                        );
                      })}
                    </div>

                    <button
                      type="button"
                      onClick={() => onToggleLightBackdrop(!lightBackdrop)}
                      className={`k-btn text-xs ${lightBackdrop ? 'is-active' : ''}`}
                    >
                      {t('settings.lightPaperCanvas')}
                    </button>
                  </div>
                </div>
              </div>

              {/* WINDOWS DEFAULT FILE ASSOCIATIONS (.PDF & .MD) */}
              {window.kaonaDesktop?.isDesktop && (
                <div className="border-t border-white/10 pt-5 space-y-2.5">
                  <label className="block text-xs font-semibold uppercase tracking-wider text-[var(--k-dim)]">
                    {t('settings.windowsDefaultApp')}
                  </label>
                  <div className="k-glass-card p-3.5 flex flex-wrap items-center justify-between gap-3">
                    <div className="text-xs text-[var(--k-muted)]">
                      .pdf, .md, .markdown, .mdx
                    </div>
                    <button
                      type="button"
                      onClick={() =>
                        window.kaonaDesktop?.associateFilesWindows({
                          openDefaultAppsSettings: true,
                        })
                      }
                      className="k-btn k-btn--soft text-xs py-1.5 px-3"
                    >
                      <ExternalLink className="h-3.5 w-3.5" />
                      {t('settings.windowsDefaultAppBtn')}
                    </button>
                  </div>
                </div>
              )}

              {/* SOFTWARE UPDATES (DESKTOP) OR NATIVE MOBILE VERSION CARD */}
              {window.kaonaDesktop?.isDesktop ? (
                <div className="border-t border-white/10 pt-5 space-y-3">
                  <label className="block text-xs font-semibold uppercase tracking-wider text-[var(--k-dim)]">
                    {t('settings.updates')}
                  </label>
                  <div className="k-glass-card p-4 space-y-3">
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <div>
                        <div className="text-xs font-semibold text-white flex items-center gap-2">
                          <span>Kaona Files v{appVersion}</span>
                          {!isWindowsStore && updateCheckResult &&
                            !updateCheckResult.available &&
                            !updateCheckResult.error && (
                              <span className="inline-flex items-center gap-1 text-[10.5px] font-medium px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                                <KaonaDrawnCheck className="h-3 w-3" animate={false} />
                                {t('settings.upToDate')}
                              </span>
                            )}
                          {updateCheckResult?.available && (
                            <span className="text-[10.5px] font-semibold px-2 py-0.5 rounded-full bg-[rgba(var(--k-accent-rgb),0.2)] text-[var(--k-accent)] border border-[rgba(var(--k-accent-rgb),0.4)]">
                              v{updateCheckResult.version}
                            </span>
                          )}
                          {updateCheckResult && !updateCheckResult.available && updateCheckResult.error && (
                            <span className="text-[10.5px] font-medium px-2 py-0.5 rounded-full bg-amber-500/12 text-amber-200 border border-amber-500/30">
                              {t('settings.updateCheckFailed')}
                            </span>
                          )}
                        </div>
                        <div className="text-[11px] text-[var(--k-dim)] mt-0.5">
                          {isWindowsStore
                            ? t('settings.storeManaged')
                            : isInstallingUpdate
                            ? `${updateProgressPercent ?? 0}%...`
                            : updateCheckResult?.available
                            ? t('settings.updateAvailable', { version: updateCheckResult.version || '' })
                            : `kaona-api.lucasmoreau.fr`}
                        </div>
                      </div>

                      {!isWindowsStore && (
                      <div className="flex items-center gap-2">
                        {updateCheckResult?.available && updateCheckResult.url ? (
                          <button
                            type="button"
                            onClick={onInstallUpdateNow}
                            disabled={isInstallingUpdate}
                            className="k-btn k-btn--primary text-xs py-1.5 px-3"
                          >
                            <Download className="h-3.5 w-3.5" />
                            {isInstallingUpdate
                              ? `${updateProgressPercent ?? 0}%`
                              : t('settings.installUpdate', {
                                  version: updateCheckResult.version || '',
                                })}
                          </button>
                        ) : null}

                        <button
                          type="button"
                          onClick={onCheckUpdateNow}
                          disabled={isCheckingUpdate || isInstallingUpdate}
                          className="k-btn k-btn--soft text-xs py-1.5 px-3"
                        >
                          <RefreshCw
                            className={`h-3.5 w-3.5 ${isCheckingUpdate ? 'animate-spin' : ''}`}
                          />
                          {isCheckingUpdate
                            ? t('settings.checking')
                            : t('settings.checkUpdates')}
                        </button>
                      </div>
                      )}
                    </div>

                    {/* Short release notes: 3–4 bullets at most */}
                    {updateCheckResult?.available && !isInstallingUpdate &&
                      releaseNoteBullets(updateCheckResult.notes).length > 0 && (
                        <div className="border-t border-white/8 pt-3">
                          <div className="text-[10.5px] font-semibold uppercase tracking-wider text-[var(--k-dim)] mb-1.5">
                            {t('settings.whatsNew')}
                          </div>
                          <ul className="space-y-1">
                            {releaseNoteBullets(updateCheckResult.notes).map((line, i) => (
                              <li key={i} className="flex gap-2 text-[11.5px] text-white/85 leading-snug">
                                <span className="mt-[6px] h-1 w-1 rounded-full bg-[var(--k-accent)] shrink-0" />
                                <span>{line}</span>
                              </li>
                            ))}
                          </ul>
                        </div>
                      )}

                    <div className="border-t border-white/8 pt-3 space-y-2.5">
                      {!isWindowsStore && (
                      <label className="flex items-center gap-2.5 text-xs text-white/90 cursor-pointer">
                        <KaonaToggle
                          checked={autoUpdate}
                          onChange={onToggleAutoUpdate}
                          label={t('settings.autoUpdate')}
                        />
                        <span className="font-medium">{t('settings.autoUpdate')}</span>
                      </label>
                      )}

                      {onToggleLaunchAtStartup && (
                        <label className="flex items-start gap-2.5 text-xs text-white/90 cursor-pointer">
                          <KaonaToggle
                            checked={launchAtStartup}
                            onChange={onToggleLaunchAtStartup}
                            label={t('settings.launchAtStartup')}
                            className="mt-0.5"
                          />
                          <div>
                            <div className="font-medium">{t('settings.launchAtStartup')}</div>
                            <div className="text-[11px] text-[var(--k-dim)]">
                              {t('settings.launchAtStartupDesc')}
                            </div>
                          </div>
                        </label>
                      )}
                    </div>
                  </div>
                </div>
              ) : (
                <div className="border-t border-white/10 pt-5">
                  <div className="k-glass-card p-3.5 flex items-center justify-between gap-3">
                    <div className="flex items-center gap-3 min-w-0">
                      <img
                        src="./app-icon.png"
                        alt="Kaona Files"
                        className="h-8 w-8 rounded-lg shrink-0"
                      />
                      <div className="min-w-0">
                        <div className="text-xs font-semibold text-white truncate">
                          Kaona Files • v{appVersion}
                        </div>
                        <div className="text-[11px] text-[var(--k-dim)] truncate">
                          Suite Kaona • 100 % local
                        </div>
                      </div>
                    </div>
                    <span className="inline-flex items-center gap-1 text-[10.5px] font-medium px-2.5 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/30 shrink-0">
                      <KaonaDrawnCheck className="h-3 w-3" animate={false} />
                      {t('settings.upToDate')}
                    </span>
                  </div>
                </div>
              )}

              {/* KAONA ID ACCOUNT (sign in with the browser) + STARTUP / BACKGROUND / DOCK (desktop) */}
              <KaonaAccountSection />
              <BackgroundSection />

              {/* BROWSER EXTENSION (CHROME · BRAVE · EDGE · FIREFOX) TUTORIAL & LOCAL GATEWAY */}
              {/* Desktop only: the extension hands PDFs to the desktop app (hidden on iOS/Android) */}
              {window.kaonaDesktop?.isDesktop && (
              <div className="border-t border-white/10 pt-5 space-y-3">
                <div className="flex items-center justify-between gap-2">
                  <div className="flex items-center gap-2">
                    <Puzzle className="h-4 w-4 text-[var(--k-accent)]" />
                    <label className="block text-xs font-semibold uppercase tracking-wider text-[var(--k-dim)]">
                      {t('settings.extTitle')}
                    </label>
                  </div>
                  <span className="flex items-center gap-1.5 text-[10.5px] font-mono px-2 py-0.5 rounded-full bg-emerald-500/15 text-emerald-300 border border-emerald-500/30">
                    <span className="h-1.5 w-1.5 rounded-full bg-emerald-400" />
                    127.0.0.1:47832
                  </span>
                </div>

                <div className="k-glass-card p-4 space-y-4">
                  <div className="text-xs text-white/90 leading-relaxed">
                    {t('settings.extSubtitle')}
                  </div>

                  {/* Step by step guide: installed app = download the zip first; source checkout = local folder */}
                  <div className="space-y-2.5 text-xs text-white/80">
                    {(hasLocalExtension
                      ? (['settings.extStep1Chrome', 'settings.extStep2Chrome'] as const)
                      : (['settings.extStepDownload', 'settings.extStep1Chrome', 'settings.extStep2Download'] as const)
                    ).map((key, index) => (
                      <div
                        key={key}
                        className="flex items-start gap-2.5 p-2.5 rounded-lg bg-black/30 border border-white/8"
                      >
                        <span className="h-5 w-5 rounded-full bg-[rgba(var(--k-accent-rgb),0.2)] text-[var(--k-accent)] font-bold text-[11px] flex items-center justify-center shrink-0">
                          {index + 1}
                        </span>
                        <div className="min-w-0 flex-1 leading-snug">
                          {t(key)}
                        </div>
                      </div>
                    ))}

                    <div className="flex items-start gap-2.5 p-2.5 rounded-lg bg-black/30 border border-white/8">
                      <span className="h-5 w-5 rounded-full bg-orange-500/20 text-orange-300 font-bold text-[11px] flex items-center justify-center shrink-0">
                        🦊
                      </span>
                      <div className="min-w-0 flex-1 leading-snug text-white/75">
                        {t(hasLocalExtension ? 'settings.extStepFirefox' : 'settings.extStepFirefoxDownload')}
                      </div>
                    </div>
                  </div>

                  {/* Actions: Download (installed app) / Open Folder + Copy Path (source checkout) */}
                  <div className="pt-1 flex flex-wrap items-center gap-2">
                    {!hasLocalExtension && window.kaonaDesktop?.openExtensionDownload && (
                      <button
                        type="button"
                        onClick={() => window.kaonaDesktop?.openExtensionDownload?.()}
                        className="k-btn k-btn--primary py-2 px-3 text-xs gap-1.5"
                      >
                        <Download className="h-3.5 w-3.5" />
                        <span>{t('settings.extDownload')}</span>
                      </button>
                    )}

                    {hasLocalExtension && window.kaonaDesktop?.openExtensionFolder && (
                      <button
                        type="button"
                        onClick={() => window.kaonaDesktop?.openExtensionFolder?.()}
                        className="k-btn k-btn--primary py-2 px-3 text-xs gap-1.5"
                      >
                        <FolderOpen className="h-3.5 w-3.5" />
                        <span>{t('settings.extOpenFolder')}</span>
                      </button>
                    )}

                    {hasLocalExtension && (
                      <button
                        type="button"
                        onClick={() => {
                          if (!extensionInfo?.chromePath) return;
                          navigator.clipboard?.writeText(extensionInfo.chromePath).catch(() => {});
                          setIsCopiedPath(true);
                          setTimeout(() => setIsCopiedPath(false), 2000);
                        }}
                        className="k-btn py-2 px-3 text-xs gap-1.5"
                      >
                        {isCopiedPath ? (
                          <Check className="h-3.5 w-3.5 text-emerald-400" />
                        ) : (
                          <Copy className="h-3.5 w-3.5 text-[var(--k-accent)]" />
                        )}
                        <span>{isCopiedPath ? t('common.copied') : t('settings.extCopyPath')}</span>
                      </button>
                    )}

                    <div className="text-[10.5px] text-[var(--k-dim)] w-full mt-1">
                      {t('settings.extStoreLinks')}
                    </div>
                  </div>
                </div>
              </div>
              )}

              {/* PRIVACY & ZERO-CLOUD POLICY */}
              <div className="border-t border-white/10 pt-5 space-y-3">
                <label className="block text-xs font-semibold uppercase tracking-wider text-[var(--k-dim)]">
                  {t('settings.privacyTitle')}
                </label>
                <div className="k-glass-card p-4 space-y-3">
                  <label className="flex items-start gap-2.5 text-xs text-white/90 cursor-pointer">
                    <KaonaToggle
                      checked={allowCloudTranslation}
                      label={t('settings.allowCloudTranslation')}
                      className="mt-0.5"
                      onChange={(next) => {
                        setAllowCloudTranslation(next);
                        if (typeof localStorage !== 'undefined') {
                          localStorage.setItem('kaona:allow-cloud-translation', next ? 'true' : 'false');
                        }
                      }}
                    />
                    <div>
                      <div className="font-medium text-white">{t('settings.allowCloudTranslation')}</div>
                      <div className="text-[11px] text-[var(--k-dim)] leading-relaxed mt-0.5">
                        {t('settings.allowCloudTranslationDesc')}
                      </div>
                    </div>
                  </label>
                </div>
              </div>
            </>
          ) : (
            <>
              {/* LIVE FILE SIZE METER BANNER */}
              <div className="k-glass-card p-4 border border-[rgba(var(--k-accent-rgb),0.32)] bg-[rgba(var(--k-accent-rgb),0.06)]">
            <div className="flex flex-wrap items-center justify-between gap-4">
              <div className="flex items-center gap-3">
                <div className="h-10 w-10 rounded-xl bg-black/40 border border-white/10 flex items-center justify-center text-[var(--k-accent)]">
                  <HardDrive className="h-5 w-5" />
                </div>
                <div>
                  <div className="text-xs uppercase tracking-wider text-[var(--k-muted)] font-semibold">
                    Estimation en Temps Réel ({pages.length}{' '}
                    {pages.length > 1 ? 'pages' : 'page'} •{' '}
                    {exportSettings.format.toUpperCase()})
                  </div>
                  <div className="flex items-baseline gap-2.5 mt-0.5">
                    <span className="text-xl font-bold text-white font-mono">
                      {isCalculating
                        ? 'Calcul en cours…'
                        : estimatedBytes !== null
                        ? formatBytes(estimatedBytes)
                        : '—'}
                    </span>
                    <span className="text-xs text-[var(--k-dim)]">
                      (Source originale : {formatBytes(originalSourceBytes)})
                    </span>
                  </div>
                </div>
              </div>

              {!isCalculating && diffRatio !== null && (
                <div
                  className={`px-3 py-1.5 rounded-full text-xs font-semibold border ${
                    diffRatio <= 0
                      ? 'bg-emerald-500/15 text-emerald-300 border-emerald-500/35'
                      : 'bg-white/10 text-white/80 border-white/15'
                  }`}
                >
                  {diffRatio <= 0
                    ? `${diffRatio}% (${formatBytes(
                        Math.max(0, originalSourceBytes - (estimatedBytes || 0))
                      )} économisés)`
                    : `+${diffRatio}% (signatures & ajouts haute définition)`}
                </div>
              )}
            </div>
          </div>

          {/* 1. FORMAT D'EXPORT */}
          <div>
            <label className="block text-xs font-semibold uppercase tracking-wider text-[var(--k-dim)] mb-2.5">
              1. Format d’exportation
            </label>
            <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
              {(
                [
                  { id: 'pdf', label: 'PDF Document', sub: '.pdf standard', icon: FileText },
                  { id: 'png', label: 'PNG Sans Perte', sub: '.png / .zip', icon: ImageIcon },
                  { id: 'jpeg', label: 'JPEG Compressé', sub: '.jpg / .zip', icon: ImageIcon },
                  { id: 'webp', label: 'WebP Moderne', sub: '.webp / .zip', icon: ImageIcon },
                ] as Array<{
                  id: ExportFormat;
                  label: string;
                  sub: string;
                  icon: React.ComponentType<{ className?: string }>;
                }>
              ).map((fmt) => {
                const Icon = fmt.icon;
                const active = exportSettings.format === fmt.id;
                return (
                  <button
                    key={fmt.id}
                    type="button"
                    onClick={() =>
                      onUpdateExportSettings({ ...exportSettings, format: fmt.id })
                    }
                    className={`k-glass-card p-3 text-left flex flex-col justify-between transition ${
                      active
                        ? 'border-[var(--k-accent)] bg-[rgba(var(--k-accent-rgb),0.14)]'
                        : ''
                    }`}
                  >
                    <div className="flex items-center justify-between mb-1.5">
                      <Icon
                        className={`h-4 w-4 ${
                          active ? 'text-[var(--k-accent)]' : 'text-[var(--k-muted)]'
                        }`}
                      />
                      {active && <Check className="h-3.5 w-3.5 text-[var(--k-accent)]" />}
                    </div>
                    <div className="text-xs font-semibold text-white">{fmt.label}</div>
                    <div className="text-[11px] text-[var(--k-dim)]">{fmt.sub}</div>
                  </button>
                );
              })}
            </div>
          </div>

          {/* 2. NIVEAU DE COMPRESSION PDF */}
          {exportSettings.format === 'pdf' && (
            <div className="space-y-4">
              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-[var(--k-dim)] mb-2.5">
                  2. Profil de compression PDF
                </label>
                <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                  {COMPRESSION_PRESETS.map((preset) => {
                    const active = exportSettings.compressionPreset === preset.id;
                    return (
                      <button
                        key={preset.id}
                        type="button"
                        onClick={() =>
                          onUpdateExportSettings({
                            ...exportSettings,
                            compressionPreset: preset.id,
                            dpiScale: preset.dpi,
                            imageQuality: preset.quality,
                          })
                        }
                        className={`k-glass-card p-3.5 text-left transition ${
                          active
                            ? 'border-[var(--k-accent)] bg-[rgba(var(--k-accent-rgb),0.14)]'
                            : ''
                        }`}
                      >
                        <div className="flex items-center justify-between">
                          <span className="text-xs font-semibold text-white">
                            {preset.title}
                          </span>
                          {active && (
                            <Check className="h-3.5 w-3.5 text-[var(--k-accent)]" />
                          )}
                        </div>
                        <p className="text-[11px] text-[var(--k-dim)] mt-1">
                          {preset.subtitle}
                        </p>
                      </button>
                    );
                  })}
                </div>
              </div>

              {/* GUARANTEED MAX TARGET FILE SIZE (ADMIN PORTALS <= 1MB / 2MB / 5MB) */}
              <div className="k-glass-card p-4 space-y-2.5 border border-white/10">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <div>
                    <div className="text-xs font-semibold text-white flex items-center gap-2">
                      <HardDrive className="h-3.5 w-3.5 text-[var(--k-accent)]" />
                      Taille maximale garantie (Portails Administratifs & Emails)
                    </div>
                    <div className="text-[11px] text-[var(--k-dim)]">
                      Ajuste automatiquement la compression si nécessaire pour ne jamais dépasser le plafond choisi, tout en préservant le texte sélectionnable.
                    </div>
                  </div>
                  {exportSettings.targetMaxSizeMb &&
                    !isCalculating &&
                    estimatedBytes !== null &&
                    estimatedBytes <= exportSettings.targetMaxSizeMb * 1024 * 1024 && (
                      <span className="px-2.5 py-0.5 rounded-full text-[10.5px] font-semibold bg-emerald-500/15 text-emerald-300 border border-emerald-500/35">
                        <KaonaDrawnCheck className="inline h-3 w-3 mr-1 -mt-0.5" animate={false} />
                        Garanti ≤ {exportSettings.targetMaxSizeMb} Mo
                      </span>
                    )}
                </div>

                <div className="flex flex-wrap gap-2 pt-0.5">
                  {[
                    { label: 'Aucune limite', value: undefined },
                    { label: '≤ 1 Mo', value: 1 },
                    { label: '≤ 2 Mo (Impôts / CAF)', value: 2 },
                    { label: '≤ 4 Mo', value: 4 },
                    { label: '≤ 5 Mo (DossierFacile)', value: 5 },
                    { label: '≤ 10 Mo', value: 10 },
                  ].map((opt) => {
                    const active =
                      (exportSettings.targetMaxSizeMb ?? undefined) === opt.value;
                    return (
                      <button
                        key={opt.label}
                        type="button"
                        onClick={() =>
                          onUpdateExportSettings({
                            ...exportSettings,
                            targetMaxSizeMb: opt.value,
                          })
                        }
                        className={`rounded-xl px-3 py-1.5 text-xs font-semibold border transition ${
                          active
                            ? 'bg-[var(--k-accent)] text-[#0b0c10] border-[var(--k-accent)]'
                            : 'bg-white/[0.04] text-[var(--k-muted)] border-white/10 hover:text-white hover:bg-white/[0.08]'
                        }`}
                      >
                        {opt.label}
                      </button>
                    );
                  })}
                </div>
              </div>
            </div>
          )}

          {/* 3. CURSEURS FINS : QUALITÉ, DPI, VERROUILLAGE & NUMÉROTATION */}
          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            <div className="k-glass-card p-4 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-[var(--k-muted)]">
                  Qualité d’image / Compression JPEG-WebP
                </span>
                <span className="text-xs font-mono font-semibold text-[var(--k-accent)]">
                  {Math.round(exportSettings.imageQuality * 100)}%
                </span>
              </div>
              <input
                type="range"
                min={0.15}
                max={1.0}
                step={0.05}
                value={exportSettings.imageQuality}
                onChange={(e) =>
                  onUpdateExportSettings({
                    ...exportSettings,
                    imageQuality: Number(e.target.value),
                  })
                }
                className="w-full accent-[var(--k-accent)]"
              />
              <div className="flex justify-between text-[10px] text-[var(--k-dim)]">
                <span>Taille minimale (15%)</span>
                <span>Équilibré (80%)</span>
                <span>Sans perte (100%)</span>
              </div>
            </div>

            <div className="k-glass-card p-4 space-y-3">
              <div className="flex items-center justify-between">
                <span className="text-xs font-medium text-[var(--k-muted)]">
                  Résolution & Densité DPI
                </span>
                <span className="text-xs font-mono font-semibold text-[var(--k-accent)]">
                  {Math.round(exportSettings.dpiScale * 72)} DPI ({exportSettings.dpiScale}×)
                </span>
              </div>
              <input
                type="range"
                min={1}
                max={3}
                step={0.25}
                value={exportSettings.dpiScale}
                onChange={(e) =>
                  onUpdateExportSettings({
                    ...exportSettings,
                    dpiScale: Number(e.target.value),
                  })
                }
                className="w-full accent-[var(--k-accent)]"
              />
              <div className="flex justify-between text-[10px] text-[var(--k-dim)]">
                <span>72 DPI (Écran)</span>
                <span>150 DPI (Bureau)</span>
                <span>216+ DPI (Impression)</span>
              </div>
            </div>
          </div>

          <div className="grid grid-cols-1 sm:grid-cols-2 gap-4">
            {/* Flatten / Lock Signatures */}
            <label className="k-glass-card p-4 flex items-center justify-between gap-3 cursor-pointer">
              <div className="flex items-center gap-3">
                <Lock className="h-4 w-4 text-[var(--k-accent)] shrink-0" />
                <div>
                  <div className="text-xs font-semibold text-white">
                    Verrouiller & Aplatir les signatures
                  </div>
                  <div className="text-[11px] text-[var(--k-dim)]">
                    Fusionne les signatures dans les pixels de la page (anti-modification)
                  </div>
                </div>
              </div>
              <input
                type="checkbox"
                checked={exportSettings.flattenSignatures}
                onChange={(e) =>
                  onUpdateExportSettings({
                    ...exportSettings,
                    flattenSignatures: e.target.checked,
                  })
                }
                className="h-4 w-4 accent-[var(--k-accent)]"
              />
            </label>

            {/* Page Numbering */}
            <div className="k-glass-card p-4 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <Hash className="h-4 w-4 text-[var(--k-accent)] shrink-0" />
                <div>
                  <div className="text-xs font-semibold text-white">
                    Numérotation des pages
                  </div>
                  <div className="text-[11px] text-[var(--k-dim)]">
                    Ajoute « 1 / {pages.length} » à l’export
                  </div>
                </div>
              </div>
              <KaonaSelect
                value={exportSettings.pageNumbering}
                onChange={(e) =>
                  onUpdateExportSettings({
                    ...exportSettings,
                    pageNumbering: e.target.value as PageNumberingPosition,
                  })
                }
                className="k-input py-1.5 px-2.5 text-xs"
              >
                <option value="none">Aucune</option>
                <option value="bottom-right">Bas à droite</option>
                <option value="bottom-center">Bas centré</option>
                <option value="top-right">Haut à droite</option>
              </KaonaSelect>
            </div>

            {/* Color / Scanner Filter */}
            <div className="k-glass-card p-4 flex items-center justify-between gap-3">
              <div className="flex items-center gap-2.5">
                <Contrast className="h-4 w-4 text-[var(--k-accent)] shrink-0" />
                <div>
                  <div className="text-xs font-semibold text-white">
                    Filtre Couleur / Scanner
                  </div>
                  <div className="text-[11px] text-[var(--k-dim)]">
                    Convertit en Niveaux de gris ou Contraste Scanner N&B
                  </div>
                </div>
              </div>
              <KaonaSelect
                value={exportSettings.colorFilter || 'normal'}
                onChange={(e) =>
                  onUpdateExportSettings({
                    ...exportSettings,
                    colorFilter: e.target.value as ColorFilterMode,
                  })
                }
                className="k-input py-1.5 px-2.5 text-xs"
              >
                <option value="normal">Couleurs originales</option>
                <option value="eco-ink">🌱 Éco-Encre & Toner (-45% d’encre)</option>
                <option value="grayscale">Niveaux de gris</option>
                <option value="scanner-bw">Scanner Contraste N&B</option>
                <option value="bw-1bit">⬛ Noir & Blanc Pur (1-bit binaire)</option>
              </KaonaSelect>
            </div>

            {/* Long Panoramic Image Option (when format !== pdf and multiple pages) */}
            {exportSettings.format !== 'pdf' && (
              <label className="k-glass-card p-4 flex items-center justify-between gap-3 cursor-pointer">
                <div className="flex items-center gap-3">
                  <ArrowDownUp className="h-4 w-4 text-[var(--k-accent)] shrink-0" />
                  <div>
                    <div className="text-xs font-semibold text-white">
                      Image Longue Panoramique (1 seul fichier)
                    </div>
                    <div className="text-[11px] text-[var(--k-dim)]">
                      Assemble toutes les pages verticalement dans une seule image .{exportSettings.format}
                    </div>
                  </div>
                </div>
                <input
                  type="checkbox"
                  checked={Boolean(exportSettings.exportLongImage)}
                  onChange={(e) =>
                    onUpdateExportSettings({
                      ...exportSettings,
                      exportLongImage: e.target.checked,
                    })
                  }
                  className="h-4 w-4 accent-[var(--k-accent)]"
                />
              </label>
            )}
          </div>
            </>
          )}
        </div>

        {/* Footer */}
        <div className="flex items-center justify-between gap-3 px-4 sm:px-6 py-3.5 sm:py-4 border-t border-white/10 bg-black/30">
          <button
            type="button"
            onClick={onClose}
            className={`k-btn py-2 px-5 ${pages.length === 0 ? 'w-full sm:w-auto sm:ml-auto justify-center' : ''}`}
          >
            {t('settings.close')}
          </button>

          {pages.length > 0 && (
            <button
              type="button"
              onClick={() => {
                onClose();
                onTriggerExportNow();
              }}
              className="k-btn k-btn--primary px-5 py-2"
            >
              <Download className="h-4 w-4" />
              {t('export.exportNow')} (
              {estimatedBytes !== null
                ? formatBytes(estimatedBytes)
                : exportSettings.format.toUpperCase()}
              )
            </button>
          )}
        </div>
      </div>
    </div>
  );
};
