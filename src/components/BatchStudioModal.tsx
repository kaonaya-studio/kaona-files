import React, { useRef, useState } from 'react';
import JSZip from 'jszip';
import { isPdfPasswordProtectionAvailable } from '../utils/platformFeatures';
import { PDFDocument } from 'pdf-lib';
import {
  Layers,
  Upload,
  FolderOpen,
  Play,
  Square,
  Trash2,
  CheckCircle2,
  AlertCircle,
  Loader2,
  X,
  Download,
  Lock,
  Droplets,
  Scale,
  Minimize2,
  RefreshCw,
  FilePlus2,
  ArrowUp,
  ArrowDown,
} from 'lucide-react';
import {
  PAGE_VISUAL_THEMES,
  type ColorFilterMode,
  type CompressionPreset,
  type ExportFormat,
  type ReadingComfortMode,
} from '../types/pdf';
import {
  clearPdfjsCache,
  compileImagesExport,
  convertImageFileToPdfBytes,
  exportWorkspaceToPdfBytes,
  formatBytes,
  inspectPdfBytes,
} from '../utils/pdfEngine';
import {
  convertMarkdownOrTextToPdfBytes,
  sanitizeAndRepairPdfBytes,
} from '../utils/pdfProTools';
import { applyLegalHeaderFooterAndBatesToPdfBytes } from '../utils/pdfEnterpriseTools';
import { useI18n } from '../i18n/I18nContext';
import { KaonaSelect } from './KaonaSelect';

export type BatchOperationMode =
  | 'compress'
  | 'watermark'
  | 'bates'
  | 'security'
  | 'convert'
  | 'merge';

interface QueuedBatchFile {
  id: string;
  file: File;
  name: string;
  ext: string;
  originalBytes: number;
  status: 'pending' | 'processing' | 'done' | 'error';
  outputBytes?: number;
  outputName?: string;
  errorMsg?: string;
  pageCount?: number;
}

interface BatchStudioModalProps {
  isOpen: boolean;
  onClose: () => void;
  onOpenMergedPdfInWorkspace?: (bytes: Uint8Array, fileName: string) => void;
}

function getExt(name: string): string {
  const idx = name.lastIndexOf('.');
  return idx >= 0 ? name.slice(idx + 1).toLowerCase() : '';
}

function stripExt(name: string): string {
  const idx = name.lastIndexOf('.');
  return idx > 0 ? name.slice(0, idx) : name;
}

async function normalizeInputFileToPdfBytes(
  file: File,
  mdTheme: ReadingComfortMode
): Promise<Uint8Array> {
  const ext = getExt(file.name);
  if (ext === 'md' || ext === 'markdown' || ext === 'mdx' || ext === 'txt') {
    const rawText = await file.text();
    return convertMarkdownOrTextToPdfBytes(rawText, stripExt(file.name), {
      theme: mdTheme,
      fontScale: 'normal',
      orientation: 'portrait',
    });
  }
  if (ext === 'png' || ext === 'jpg' || ext === 'jpeg' || ext === 'webp' || ext === 'bmp') {
    return convertImageFileToPdfBytes(file);
  }
  const ab = await file.arrayBuffer();
  return new Uint8Array(ab);
}

export const BatchStudioModal: React.FC<BatchStudioModalProps> = ({
  isOpen,
  onClose,
  onOpenMergedPdfInWorkspace,
}) => {
  const { language } = useI18n();
  const isFr = language === 'fr';

  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const cancelRef = useRef(false);

  const [queue, setQueue] = useState<QueuedBatchFile[]>([]);
  const [mode, setMode] = useState<BatchOperationMode>('compress');
  const [isDragOver, setIsDragOver] = useState(false);
  const [isRunning, setIsRunning] = useState(false);
  const [doneCount, setDoneCount] = useState(0);
  const [summaryMsg, setSummaryMsg] = useState<string | null>(null);

  // Output destination settings
  const [outputMode, setOutputMode] = useState<'folder' | 'zip'>(
    typeof window !== 'undefined' && Boolean(window.kaonaDesktop?.chooseOutputDirectory)
      ? 'folder'
      : 'zip'
  );
  const [chosenFolder, setChosenFolder] = useState<string>('');
  const [fileSuffix, setFileSuffix] = useState<string>('_kaona');

  // 1. Compress options
  const [compressionPreset, setCompressionPreset] = useState<CompressionPreset>('compact');
  const [colorFilter, setColorFilter] = useState<ColorFilterMode>('normal');

  // 2. Watermark options
  const [wmText, setWmText] = useState('CONFIDENTIEL');
  const [wmPosition, setWmPosition] = useState<'diagonal' | 'center' | 'header' | 'footer'>(
    'diagonal'
  );
  const [wmOpacity, setWmOpacity] = useState(0.22);
  const [wmColor, setWmColor] = useState('#64748b');

  // 3. Bates & Legal Headers options
  const [batesPrefix, setBatesPrefix] = useState('PIECE N°');
  const [batesStart, setBatesStart] = useState(1);
  const [batesDigits, setBatesDigits] = useState(4);
  const [batesContinuous, setBatesContinuous] = useState(true);
  const [headerCenterText, setHeaderCenterText] = useState('');

  // 4. Security & Privacy options
  const [batchPassword, setBatchPassword] = useState('');
  const [batchSanitize, setBatchSanitize] = useState(true);
  const [batchFlatten, setBatchFlatten] = useState(false);

  // 5. Convert options
  const [convertTargetFormat, setConvertTargetFormat] = useState<ExportFormat>('pdf');
  const [markdownTheme, setMarkdownTheme] = useState<ReadingComfortMode>('claude-warm');

  // 6. Merge options
  const [mergedFileName, setMergedFileName] = useState('Dossier-Fusionne-Kaona.pdf');
  const [openMergedInTab, setOpenMergedInTab] = useState(true);

  if (!isOpen) return null;

  const appendFiles = (fileList: FileList | File[]) => {
    const arr = Array.from(fileList || []);
    const accepted = arr.filter((f) =>
      /\.(pdf|md|markdown|mdx|txt|png|jpe?g|webp|bmp)$/i.test(f.name)
    );
    if (accepted.length === 0) return;

    setQueue((prev) => [
      ...prev,
      ...accepted.map((file) => ({
        id: `bf_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`,
        file,
        name: file.name,
        ext: getExt(file.name),
        originalBytes: file.size,
        status: 'pending' as const,
      })),
    ]);
    setSummaryMsg(null);
  };

  const handleChooseFolder = async () => {
    if (!window.kaonaDesktop?.chooseOutputDirectory) return;
    const res = await window.kaonaDesktop.chooseOutputDirectory();
    if (!res.canceled && res.dirPath) {
      setChosenFolder(res.dirPath);
      setOutputMode('folder');
    }
  };

  const moveItem = (idx: number, dir: -1 | 1) => {
    setQueue((prev) => {
      const nextIdx = idx + dir;
      if (nextIdx < 0 || nextIdx >= prev.length) return prev;
      const copy = [...prev];
      const [item] = copy.splice(idx, 1);
      copy.splice(nextIdx, 0, item);
      return copy;
    });
  };

  const downloadBlob = (bytes: Uint8Array, name: string, mime = 'application/octet-stream') => {
    const blob = new Blob([bytes], { type: mime });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 4000);
  };

  const runBatch = async () => {
    if (queue.length === 0 || isRunning) return;

    let targetDir = chosenFolder;
    if (
      mode !== 'merge' &&
      outputMode === 'folder' &&
      window.kaonaDesktop?.chooseOutputDirectory &&
      !targetDir
    ) {
      const picked = await window.kaonaDesktop.chooseOutputDirectory();
      if (picked.canceled || !picked.dirPath) return;
      targetDir = picked.dirPath;
      setChosenFolder(targetDir);
    }

    cancelRef.current = false;
    setIsRunning(true);
    setDoneCount(0);
    setSummaryMsg(null);

    // Reset queue statuses
    setQueue((prev) =>
      prev.map((it) => ({
        ...it,
        status: 'pending',
        outputBytes: undefined,
        errorMsg: undefined,
      }))
    );

    try {
      // Special Mode: Merge all files into a single consolidated PDF
      if (mode === 'merge') {
        const mergedPdf = await PDFDocument.create();
        mergedPdf.setCreator('Kaona Files Batch Studio');
        mergedPdf.setTitle(stripExt(mergedFileName));

        let successFiles = 0;
        for (let i = 0; i < queue.length; i++) {
          if (cancelRef.current) break;
          const item = queue[i];
          setQueue((prev) =>
            prev.map((q, idx) => (idx === i ? { ...q, status: 'processing' } : q))
          );

          try {
            const pdfBytes = await normalizeInputFileToPdfBytes(item.file, markdownTheme);
            const srcDoc = await PDFDocument.load(pdfBytes, { ignoreEncryption: true });
            const indices = srcDoc.getPageIndices();
            const copied = await mergedPdf.copyPages(srcDoc, indices);
            copied.forEach((p) => mergedPdf.addPage(p));
            successFiles++;
            setDoneCount(i + 1);
            setQueue((prev) =>
              prev.map((q, idx) =>
                idx === i
                  ? { ...q, status: 'done', pageCount: indices.length }
                  : q
              )
            );
          } catch (err) {
            setQueue((prev) =>
              prev.map((q, idx) =>
                idx === i
                  ? {
                      ...q,
                      status: 'error',
                      errorMsg: err instanceof Error ? err.message : 'Erreur lecture',
                    }
                  : q
              )
            );
          }
        }

        if (!cancelRef.current && successFiles > 0) {
          const outBytes = await mergedPdf.save({ useObjectStreams: true });
          const cleanOutName = mergedFileName.toLowerCase().endsWith('.pdf')
            ? mergedFileName
            : `${mergedFileName}.pdf`;

          if (openMergedInTab && onOpenMergedPdfInWorkspace) {
            onOpenMergedPdfInWorkspace(outBytes, cleanOutName);
          }
          if (window.kaonaDesktop?.savePdf) {
            await window.kaonaDesktop.savePdf(outBytes, cleanOutName, [
              { name: 'PDF', extensions: ['pdf'] },
            ]);
          } else {
            downloadBlob(outBytes, cleanOutName, 'application/pdf');
          }
          setSummaryMsg(
            isFr
              ? `${successFiles} fichier(s) fusionnés avec succès (${formatBytes(outBytes.byteLength)}).`
              : `${successFiles} file(s) merged cleanly (${formatBytes(outBytes.byteLength)}).`
          );
        }
        setIsRunning(false);
        return;
      }

      // Per-file Batch Processing (Compress, Watermark, Bates, Security, Convert)
      const zip = outputMode === 'zip' ? new JSZip() : null;
      const usedNames = new Set<string>();
      let runningBatesCursor = Math.max(1, batesStart);
      let totalInBytes = 0;
      let totalOutBytes = 0;
      let completedFiles = 0;

      const makeUniqueFileName = (rawName: string): string => {
        if (!usedNames.has(rawName.toLowerCase())) {
          usedNames.add(rawName.toLowerCase());
          return rawName;
        }
        const base = stripExt(rawName);
        const ext = getExt(rawName);
        let n = 2;
        while (usedNames.has(`${base}_${n}.${ext}`.toLowerCase())) n++;
        const unique = `${base}_${n}.${ext}`;
        usedNames.add(unique.toLowerCase());
        return unique;
      };

      for (let i = 0; i < queue.length; i++) {
        if (cancelRef.current) break;
        const item = queue[i];

        setQueue((prev) =>
          prev.map((q, idx) => (idx === i ? { ...q, status: 'processing' } : q))
        );

        let inspectedDocId: string | null = null;
        try {
          const rawPdfBytes = await normalizeInputFileToPdfBytes(item.file, markdownTheme);
          const { sourceDoc, pages } = await inspectPdfBytes(rawPdfBytes, item.name);
          inspectedDocId = sourceDoc.id;

          let outBytes: Uint8Array;
          let outExt = 'pdf';

          if (mode === 'convert' && convertTargetFormat !== 'pdf') {
            const imgRes = await compileImagesExport({
              sourceDocs: [sourceDoc],
              pages,
              annotations: [],
              watermark: {
                enabled: false,
                text: '',
                opacity: 0.2,
                fontSize: 48,
                color: '#64748b',
                angle: 35,
                position: 'diagonal',
              },
              metadata: {
                title: stripExt(item.name),
                author: '',
                subject: '',
                keywords: '',
                creator: 'Kaona Files',
                producer: 'Kaona Files Batch Studio',
              },
              exportSettings: {
                format: convertTargetFormat,
                compressionPreset: 'balanced',
                imageQuality: 0.88,
                dpiScale: 2,
                flattenSignatures: false,
                pageNumbering: 'none',
              },
            });
            outBytes = imgRes.bytes;
            outExt = imgRes.extension;
          } else {
            // Output is PDF
            const activeWatermark =
              mode === 'watermark'
                ? {
                    enabled: true,
                    text: wmText || 'CONFIDENTIEL',
                    opacity: wmOpacity,
                    fontSize: 46,
                    color: wmColor,
                    angle: 35,
                    position: wmPosition,
                  }
                : {
                    enabled: false,
                    text: '',
                    opacity: 0.2,
                    fontSize: 46,
                    color: '#64748b',
                    angle: 35,
                    position: 'diagonal' as const,
                  };

            const preset: CompressionPreset =
              mode === 'compress' ? compressionPreset : 'balanced';

            outBytes = await exportWorkspaceToPdfBytes({
              sourceDocs: [sourceDoc],
              pages,
              annotations: [],
              watermark: activeWatermark,
              metadata: {
                title: stripExt(item.name),
                author: '',
                subject: '',
                keywords: '',
                creator: 'Kaona Files',
                producer: 'Kaona Files Batch Studio',
              },
              exportSettings: {
                format: 'pdf',
                compressionPreset: preset,
                imageQuality:
                  preset === 'extreme' ? 0.5 : preset === 'compact' ? 0.72 : 0.85,
                dpiScale: preset === 'extreme' ? 1.1 : preset === 'compact' ? 1.5 : 2,
                flattenSignatures: mode === 'security' ? batchFlatten : false,
                pageNumbering: 'none',
                colorFilter: mode === 'compress' ? colorFilter : 'normal',
                sanitizeAntiTracking: mode === 'security' ? batchSanitize : false,
                passwordProtected:
                  mode === 'security' && Boolean(batchPassword.trim()),
                userPassword: mode === 'security' ? batchPassword.trim() : undefined,
                allowPrinting: true,
                allowCopying: true,
                allowModifying: false,
              },
            });

            if (mode === 'bates') {
              outBytes = await applyLegalHeaderFooterAndBatesToPdfBytes(
                outBytes,
                {
                  enabled: Boolean(headerCenterText.trim()),
                  headerLeft: '',
                  headerCenter: headerCenterText.trim(),
                  headerRight: '{date}',
                  footerLeft: '{title}',
                  footerCenter: '{page} / {total}',
                  footerRight: '',
                  batesEnabled: true,
                  batesPrefix: batesPrefix || 'PIECE N°',
                  batesStartNumber: batesContinuous ? runningBatesCursor : batesStart,
                  batesDigits: batesDigits,
                  fontSize: 9,
                  color: '#334155',
                  showSeparatorLine: true,
                },
                stripExt(item.name)
              );
              runningBatesCursor += pages.length;
            } else if (mode === 'security' && batchSanitize && !batchPassword.trim()) {
              outBytes = await sanitizeAndRepairPdfBytes(outBytes, false);
            }
          }

          clearPdfjsCache(sourceDoc.id);
          inspectedDocId = null;

          const outFileName = makeUniqueFileName(
            `${stripExt(item.name)}${fileSuffix || ''}.${outExt}`
          );

          if (
            outputMode === 'folder' &&
            targetDir &&
            window.kaonaDesktop?.writeFileToDirectory
          ) {
            const wRes = await window.kaonaDesktop.writeFileToDirectory({
              dirPath: targetDir,
              fileName: outFileName,
              buffer: outBytes,
            });
            if (!wRes.ok) {
              throw new Error(wRes.error || 'Write error');
            }
          } else if (zip) {
            zip.file(outFileName, outBytes);
          }

          totalInBytes += item.originalBytes;
          totalOutBytes += outBytes.byteLength;
          completedFiles++;
          setDoneCount((c) => c + 1);

          setQueue((prev) =>
            prev.map((q, idx) =>
              idx === i
                ? {
                    ...q,
                    status: 'done',
                    outputBytes: outBytes.byteLength,
                    outputName: outFileName,
                    pageCount: pages.length,
                  }
                : q
            )
          );
        } catch (err) {
          if (inspectedDocId) clearPdfjsCache(inspectedDocId);
          setQueue((prev) =>
            prev.map((q, idx) =>
              idx === i
                ? {
                    ...q,
                    status: 'error',
                    errorMsg: err instanceof Error ? err.message : 'Erreur traitement',
                  }
                : q
            )
          );
        }
      }

      if (!cancelRef.current && completedFiles > 0) {
        if (zip) {
          const zipBytes = await zip.generateAsync({ type: 'uint8array' });
          const zipName = `Kaona-Batch-${completedFiles}-fichiers.zip`;
          if (window.kaonaDesktop?.savePdf) {
            await window.kaonaDesktop.savePdf(zipBytes, zipName, [
              { name: 'Archive ZIP', extensions: ['zip'] },
            ]);
          } else {
            downloadBlob(zipBytes, zipName, 'application/zip');
          }
        }

        const deltaPct =
          totalInBytes > 0
            ? Math.round(((totalOutBytes - totalInBytes) / totalInBytes) * 100)
            : 0;
        const deltaStr =
          deltaPct < 0 ? `${deltaPct}% (${formatBytes(totalInBytes)} → ${formatBytes(totalOutBytes)})` : formatBytes(totalOutBytes);

        setSummaryMsg(
          isFr
            ? `${completedFiles}/${queue.length} fichier(s) traités (${deltaStr}).`
            : `${completedFiles}/${queue.length} file(s) processed (${deltaStr}).`
        );
      }
    } finally {
      setIsRunning(false);
    }
  };

  const progressPct =
    queue.length > 0 ? Math.min(100, Math.round((doneCount / queue.length) * 100)) : 0;

  const modes: Array<{ id: BatchOperationMode; icon: React.ReactNode; label: string }> = [
    {
      id: 'compress',
      icon: <Minimize2 className="w-3.5 h-3.5" />,
      label: isFr ? 'Compression & Encre' : 'Compress & Ink',
    },
    {
      id: 'watermark',
      icon: <Droplets className="w-3.5 h-3.5" />,
      label: isFr ? 'Filigrane par lot' : 'Batch Watermark',
    },
    {
      id: 'bates',
      icon: <Scale className="w-3.5 h-3.5" />,
      label: isFr ? 'Numérotation Bates' : 'Bates Numbering',
    },
    {
      id: 'security',
      icon: <Lock className="w-3.5 h-3.5" />,
      label: isPdfPasswordProtectionAvailable()
        ? isFr
          ? 'Mot de passe & Purge'
          : 'Password & Sanitize'
        : isFr
          ? 'Purge'
          : 'Sanitize',
    },
    {
      id: 'convert',
      icon: <RefreshCw className="w-3.5 h-3.5" />,
      label: isFr ? 'Convertir (.md / Img / PDF)' : 'Convert Formats',
    },
    {
      id: 'merge',
      icon: <FilePlus2 className="w-3.5 h-3.5" />,
      label: isFr ? 'Tout fusionner en 1 PDF' : 'Merge All to 1 PDF',
    },
  ];

  return (
    <div
      className="fixed inset-0 z-[125] flex items-center justify-center bg-black/75 backdrop-blur-md p-4 animate-fade-in"
      onClick={() => {
        if (!isRunning) onClose();
      }}
    >
      <div
        className="w-full max-w-4xl max-h-[90vh] flex flex-col rounded-2xl border overflow-hidden shadow-2xl"
        style={{
          background: 'var(--k-bg-raised)',
          borderColor: 'var(--k-border-strong)',
          color: 'var(--k-fg)',
        }}
        onClick={(e) => e.stopPropagation()}
      >
        {/* Header */}
        <div
          className="flex items-center justify-between px-5 py-3.5 border-b shrink-0"
          style={{ borderColor: 'var(--k-border)' }}
        >
          <div className="flex items-center gap-3">
            <div
              className="w-9 h-9 rounded-xl flex items-center justify-center border"
              style={{
                background: 'var(--k-surface-2)',
                borderColor: 'var(--k-border-strong)',
                color: 'var(--k-accent)',
              }}
            >
              <Layers className="w-4 h-4" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-sm font-semibold tracking-tight">
                  {isFr
                    ? 'Batch Studio — Traitement Multi-Fichiers Sans Limite'
                    : 'Batch Studio — Unlimited Multi-File Processing'}
                </h2>
                <span
                  className="rounded-full px-2 py-0.5 text-[10px] font-medium border"
                  style={{
                    background: 'var(--k-surface-2)',
                    borderColor: 'var(--k-border)',
                    color: 'var(--k-fg-muted)',
                  }}
                >
                  {queue.length} {isFr ? 'fichier(s)' : 'file(s)'}
                </span>
              </div>
              <p className="text-[11px]" style={{ color: 'var(--k-fg-muted)' }}>
                {isFr
                  ? 'Déposez 10, 50 ou 200+ fichiers (.pdf, .md, images) et traitez-les d’un coup localement.'
                  : 'Drop 10, 50, or 200+ files (.pdf, .md, images) and process them locally in one pass.'}
              </p>
            </div>
          </div>

          <button
            type="button"
            disabled={isRunning}
            onClick={onClose}
            className="k-btn-ghost w-8 h-8 rounded-lg flex items-center justify-center disabled:opacity-40"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Mode Selector Bar */}
        <div
          className="px-5 py-2.5 border-b flex flex-wrap gap-1.5 shrink-0"
          style={{ background: 'var(--k-bg-elevated)', borderColor: 'var(--k-border)' }}
        >
          {modes.map((m) => {
            const active = mode === m.id;
            return (
              <button
                key={m.id}
                type="button"
                disabled={isRunning}
                onClick={() => setMode(m.id)}
                className="px-3 py-1.5 rounded-lg text-xs font-medium border flex items-center gap-1.5 transition-all"
                style={{
                  background: active ? 'var(--k-accent-soft)' : 'var(--k-surface)',
                  borderColor: active ? 'var(--k-accent-border)' : 'var(--k-border)',
                  color: active ? 'var(--k-fg)' : 'var(--k-fg-muted)',
                }}
              >
                {m.icon}
                {m.label}
              </button>
            );
          })}
        </div>

        {/* Main Split Content */}
        <div className="flex-1 min-h-0 grid grid-cols-1 md:grid-cols-12 overflow-hidden">
          {/* Left: File Queue & Dropzone */}
          <div
            className="md:col-span-7 p-4 flex flex-col min-h-0 border-r"
            style={{ borderColor: 'var(--k-border)' }}
          >
            <input
              ref={fileInputRef}
              type="file"
              multiple
              accept=".pdf,.md,.markdown,.mdx,.txt,.png,.jpg,.jpeg,.webp,.bmp"
              className="hidden"
              onChange={(e) => {
                if (e.target.files) appendFiles(e.target.files);
                e.target.value = '';
              }}
            />

            {/* Drop Zone */}
            <div
              onDragOver={(e) => {
                e.preventDefault();
                setIsDragOver(true);
              }}
              onDragLeave={() => setIsDragOver(false)}
              onDrop={(e) => {
                e.preventDefault();
                setIsDragOver(false);
                if (e.dataTransfer.files) appendFiles(e.dataTransfer.files);
              }}
              onClick={() => !isRunning && fileInputRef.current?.click()}
              className="rounded-xl border border-dashed p-3.5 text-center cursor-pointer transition-all shrink-0 mb-3"
              style={{
                background: isDragOver ? 'var(--k-accent-soft)' : 'var(--k-surface)',
                borderColor: isDragOver ? 'var(--k-accent)' : 'var(--k-border-strong)',
              }}
            >
              <div className="flex items-center justify-center gap-2 text-xs font-medium">
                <Upload className="w-4 h-4" style={{ color: 'var(--k-accent)' }} />
                <span>
                  {isFr
                    ? 'Glissez-déposez autant de fichiers que souhaité ou cliquez pour ajouter'
                    : 'Drag & drop unlimited files here or click to browse'}
                </span>
              </div>
              <div className="text-[10.5px] mt-0.5" style={{ color: 'var(--k-fg-muted)' }}>
                PDF, Markdown (.md), PNG, JPEG, WebP — {isFr ? 'aucune limite de nombre' : 'no file count limit'}
              </div>
            </div>

            {/* Queue Header */}
            <div className="flex items-center justify-between mb-2 shrink-0">
              <span className="text-[11px] font-medium" style={{ color: 'var(--k-fg-muted)' }}>
                {isFr ? 'File d’attente' : 'Processing queue'} ({queue.length})
              </span>
              {queue.length > 0 && !isRunning && (
                <button
                  type="button"
                  onClick={() => {
                    setQueue([]);
                    setSummaryMsg(null);
                  }}
                  className="text-[11px] text-rose-400 hover:underline"
                >
                  {isFr ? 'Tout vider' : 'Clear all'}
                </button>
              )}
            </div>

            {/* Scrollable File List */}
            <div className="flex-1 overflow-y-auto space-y-1.5 pr-1 min-h-[180px]">
              {queue.length === 0 ? (
                <div
                  className="h-full flex items-center justify-center text-center text-xs p-6 rounded-xl border"
                  style={{
                    background: 'var(--k-bg-elevated)',
                    borderColor: 'var(--k-border)',
                    color: 'var(--k-fg-subtle)',
                  }}
                >
                  {isFr
                    ? 'Ajoutez vos factures, contrats, scans ou notes .md pour lancer un traitement groupé.'
                    : 'Add your invoices, contracts, scans, or .md notes to start batch processing.'}
                </div>
              ) : (
                queue.map((item, idx) => (
                  <div
                    key={item.id}
                    className="flex items-center justify-between gap-2 rounded-xl px-3 py-2 border text-xs"
                    style={{
                      background: 'var(--k-surface)',
                      borderColor: 'var(--k-border)',
                    }}
                  >
                    <div className="flex items-center gap-2 min-w-0">
                      <span
                        className="text-[10px] tabular-nums w-5 shrink-0"
                        style={{ color: 'var(--k-fg-subtle)' }}
                      >
                        {idx + 1}.
                      </span>
                      {item.status === 'processing' ? (
                        <Loader2 className="w-3.5 h-3.5 shrink-0 animate-spin text-sky-400" />
                      ) : item.status === 'done' ? (
                        <CheckCircle2 className="w-3.5 h-3.5 shrink-0 text-emerald-400" />
                      ) : item.status === 'error' ? (
                        <AlertCircle className="w-3.5 h-3.5 shrink-0 text-rose-400" />
                      ) : null}
                      <div className="min-w-0">
                        <div className="truncate font-medium">{item.name}</div>
                        <div
                          className="text-[10px] flex items-center gap-2"
                          style={{ color: 'var(--k-fg-muted)' }}
                        >
                          <span>{formatBytes(item.originalBytes)}</span>
                          {item.outputBytes !== undefined && (
                            <span className="text-emerald-400 font-medium">
                              → {formatBytes(item.outputBytes)}
                            </span>
                          )}
                          {item.errorMsg && (
                            <span className="text-rose-400 truncate">{item.errorMsg}</span>
                          )}
                        </div>
                      </div>
                    </div>

                    {!isRunning && (
                      <div className="flex items-center gap-1 shrink-0">
                        {mode === 'merge' && (
                          <>
                            <button
                              type="button"
                              onClick={() => moveItem(idx, -1)}
                              className="p-1 rounded hover:bg-white/10"
                              title={isFr ? 'Monter' : 'Move up'}
                            >
                              <ArrowUp className="w-3 h-3" />
                            </button>
                            <button
                              type="button"
                              onClick={() => moveItem(idx, 1)}
                              className="p-1 rounded hover:bg-white/10"
                              title={isFr ? 'Descendre' : 'Move down'}
                            >
                              <ArrowDown className="w-3 h-3" />
                            </button>
                          </>
                        )}
                        <button
                          type="button"
                          onClick={() =>
                            setQueue((prev) => prev.filter((q) => q.id !== item.id))
                          }
                          className="p-1 rounded text-rose-400 hover:bg-rose-500/15"
                        >
                          <Trash2 className="w-3.5 h-3.5" />
                        </button>
                      </div>
                    )}
                  </div>
                ))
              )}
            </div>
          </div>

          {/* Right: Operation Settings & Destination */}
          <div className="md:col-span-5 p-4 flex flex-col justify-between overflow-y-auto space-y-4">
            <div className="space-y-3.5">
              {/* Mode-specific controls */}
              {mode === 'compress' && (
                <div className="space-y-3">
                  <div>
                    <label
                      className="block text-[11px] font-medium mb-1.5"
                      style={{ color: 'var(--k-fg-muted)' }}
                    >
                      {isFr ? 'Niveau de compression :' : 'Compression level:'}
                    </label>
                    <div className="grid grid-cols-2 gap-1.5">
                      {(
                        [
                          ['balanced', isFr ? 'Équilibré (150 DPI)' : 'Balanced'],
                          ['compact', isFr ? 'Compact (Email)' : 'Compact'],
                          ['extreme', isFr ? 'Max Slim (Web)' : 'Max Slim'],
                          ['lossless', isFr ? 'Sans perte' : 'Lossless'],
                        ] as const
                      ).map(([id, lbl]) => (
                        <button
                          key={id}
                          type="button"
                          onClick={() => setCompressionPreset(id)}
                          className="px-2.5 py-1.5 rounded-lg text-[11px] border text-left"
                          style={{
                            background:
                              compressionPreset === id
                                ? 'var(--k-accent-soft)'
                                : 'var(--k-surface)',
                            borderColor:
                              compressionPreset === id
                                ? 'var(--k-accent-border)'
                                : 'var(--k-border)',
                          }}
                        >
                          {lbl}
                        </button>
                      ))}
                    </div>
                  </div>

                  <div>
                    <label
                      className="block text-[11px] font-medium mb-1.5"
                      style={{ color: 'var(--k-fg-muted)' }}
                    >
                      {isFr ? 'Mode couleur / Économie d’encre :' : 'Color / Ink mode:'}
                    </label>
                    <KaonaSelect
                      value={colorFilter}
                      onChange={(e) => setColorFilter(e.target.value as ColorFilterMode)}
                      className="k-input w-full rounded-lg px-2.5 py-1.5 text-xs"
                    >
                      <option value="normal">{isFr ? 'Couleurs d’origine' : 'Original color'}</option>
                      <option value="eco-ink">
                        {isFr ? 'Éco-Encre (-35 % toner)' : 'Eco-Ink (-35% toner)'}
                      </option>
                      <option value="grayscale">{isFr ? 'Niveaux de gris' : 'Grayscale'}</option>
                      <option value="scanner-bw">
                        {isFr ? 'Noir & Blanc Scanner Haute Lisibilité' : 'Crisp Scanner B&W'}
                      </option>
                    </KaonaSelect>
                  </div>
                </div>
              )}

              {mode === 'watermark' && (
                <div className="space-y-3">
                  <div>
                    <label
                      className="block text-[11px] font-medium mb-1"
                      style={{ color: 'var(--k-fg-muted)' }}
                    >
                      {isFr ? 'Texte du filigrane :' : 'Watermark text:'}
                    </label>
                    <input
                      type="text"
                      value={wmText}
                      onChange={(e) => setWmText(e.target.value)}
                      className="k-input w-full rounded-lg px-2.5 py-1.5 text-xs"
                    />
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label
                        className="block text-[11px] font-medium mb-1"
                        style={{ color: 'var(--k-fg-muted)' }}
                      >
                        {isFr ? 'Position :' : 'Position:'}
                      </label>
                      <KaonaSelect
                        value={wmPosition}
                        onChange={(e) =>
                          setWmPosition(
                            e.target.value as 'diagonal' | 'center' | 'header' | 'footer'
                          )
                        }
                        className="k-input w-full rounded-lg px-2 py-1.5 text-xs"
                      >
                        <option value="diagonal">{isFr ? 'Diagonale' : 'Diagonal'}</option>
                        <option value="center">{isFr ? 'Centré' : 'Centered'}</option>
                        <option value="header">{isFr ? 'En-tête' : 'Header'}</option>
                        <option value="footer">{isFr ? 'Pied de page' : 'Footer'}</option>
                      </KaonaSelect>
                    </div>
                    <div>
                      <label
                        className="block text-[11px] font-medium mb-1"
                        style={{ color: 'var(--k-fg-muted)' }}
                      >
                        {isFr ? 'Opacité & Couleur :' : 'Opacity & Color:'}
                      </label>
                      <div className="flex items-center gap-2">
                        <input
                          type="range"
                          min={0.08}
                          max={0.75}
                          step={0.02}
                          value={wmOpacity}
                          onChange={(e) => setWmOpacity(Number(e.target.value))}
                          className="flex-1"
                        />
                        <input
                          type="color"
                          value={wmColor}
                          onChange={(e) => setWmColor(e.target.value)}
                          className="w-7 h-7 rounded cursor-pointer bg-transparent border-0"
                        />
                      </div>
                    </div>
                  </div>
                </div>
              )}

              {mode === 'bates' && (
                <div className="space-y-2.5">
                  <div className="grid grid-cols-3 gap-2">
                    <div className="col-span-2">
                      <label
                        className="block text-[11px] font-medium mb-1"
                        style={{ color: 'var(--k-fg-muted)' }}
                      >
                        {isFr ? 'Préfixe Bates :' : 'Bates Prefix:'}
                      </label>
                      <input
                        type="text"
                        value={batesPrefix}
                        onChange={(e) => setBatesPrefix(e.target.value)}
                        className="k-input w-full rounded-lg px-2.5 py-1.5 text-xs"
                      />
                    </div>
                    <div>
                      <label
                        className="block text-[11px] font-medium mb-1"
                        style={{ color: 'var(--k-fg-muted)' }}
                      >
                        {isFr ? 'Départ :' : 'Start #:'}
                      </label>
                      <input
                        type="number"
                        min={1}
                        value={batesStart}
                        onChange={(e) => setBatesStart(Math.max(1, Number(e.target.value) || 1))}
                        className="k-input w-full rounded-lg px-2 py-1.5 text-xs"
                      />
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-2">
                    <div>
                      <label
                        className="block text-[11px] font-medium mb-1"
                        style={{ color: 'var(--k-fg-muted)' }}
                      >
                        {isFr ? 'Chiffres (ex: 0001) :' : 'Zero-pad digits:'}
                      </label>
                      <input
                        type="number"
                        min={2}
                        max={8}
                        value={batesDigits}
                        onChange={(e) =>
                          setBatesDigits(Math.max(2, Math.min(8, Number(e.target.value) || 4)))
                        }
                        className="k-input w-full rounded-lg px-2 py-1.5 text-xs"
                      />
                    </div>
                    <div>
                      <label
                        className="block text-[11px] font-medium mb-1"
                        style={{ color: 'var(--k-fg-muted)' }}
                      >
                        {isFr ? 'En-tête central (opt.) :' : 'Center header (opt.):'}
                      </label>
                      <input
                        type="text"
                        value={headerCenterText}
                        onChange={(e) => setHeaderCenterText(e.target.value)}
                        placeholder={isFr ? 'Ex : Dossier 2026' : 'e.g. Case 2026'}
                        className="k-input w-full rounded-lg px-2 py-1.5 text-xs"
                      />
                    </div>
                  </div>
                  <label className="flex items-center gap-2 text-xs cursor-pointer pt-1">
                    <input
                      type="checkbox"
                      checked={batesContinuous}
                      onChange={(e) => setBatesContinuous(e.target.checked)}
                    />
                    <span>
                      {isFr
                        ? 'Numérotation continue d’un fichier au suivant'
                        : 'Continuous numbering across all files'}
                    </span>
                  </label>
                </div>
              )}

              {mode === 'security' && (
                <div className="space-y-2.5">
                  {isPdfPasswordProtectionAvailable() && (
                  <div>
                    <label
                      className="block text-[11px] font-medium mb-1"
                      style={{ color: 'var(--k-fg-muted)' }}
                    >
                      {isFr
                        ? 'Mot de passe d’ouverture commun (optionnel) :'
                        : 'Shared open password (optional):'}
                    </label>
                    <input
                      type="password"
                      value={batchPassword}
                      onChange={(e) => setBatchPassword(e.target.value)}
                      placeholder={
                        isFr ? 'Laisser vide pour ne pas chiffrer…' : 'Leave blank for no password…'
                      }
                      className="k-input w-full rounded-lg px-2.5 py-1.5 text-xs"
                    />
                  </div>
                  )}
                  <label className="flex items-center gap-2 text-xs cursor-pointer">
                    <input
                      type="checkbox"
                      checked={batchSanitize}
                      onChange={(e) => setBatchSanitize(e.target.checked)}
                    />
                    <span>
                      {isFr
                        ? 'Purger métadonnées cachées, XMP & scripts (Anti-Pistage)'
                        : 'Strip hidden metadata, XMP & scripts'}
                    </span>
                  </label>
                  <label className="flex items-center gap-2 text-xs cursor-pointer">
                    <input
                      type="checkbox"
                      checked={batchFlatten}
                      onChange={(e) => setBatchFlatten(e.target.checked)}
                    />
                    <span>
                      {isFr
                        ? 'Aplatir et verrouiller visuellement toutes les pages'
                        : 'Flatten & visually lock all pages'}
                    </span>
                  </label>
                </div>
              )}

              {mode === 'convert' && (
                <div className="space-y-3">
                  <div>
                    <label
                      className="block text-[11px] font-medium mb-1"
                      style={{ color: 'var(--k-fg-muted)' }}
                    >
                      {isFr ? 'Format cible de conversion :' : 'Target output format:'}
                    </label>
                    <KaonaSelect
                      value={convertTargetFormat}
                      onChange={(e) => setConvertTargetFormat(e.target.value as ExportFormat)}
                      className="k-input w-full rounded-lg px-2.5 py-1.5 text-xs"
                    >
                      <option value="pdf">PDF (.md / Images → PDF)</option>
                      <option value="png">PNG Haute Définition</option>
                      <option value="jpeg">JPEG Optimisé</option>
                      <option value="webp">WebP Moderne</option>
                    </KaonaSelect>
                  </div>

                  <div>
                    <label
                      className="block text-[11px] font-medium mb-1"
                      style={{ color: 'var(--k-fg-muted)' }}
                    >
                      {isFr
                        ? 'Thème visuel pour les fichiers Markdown (.md) :'
                        : 'Visual theme for Markdown (.md) files:'}
                    </label>
                    <KaonaSelect
                      value={markdownTheme}
                      onChange={(e) => setMarkdownTheme(e.target.value as ReadingComfortMode)}
                      className="k-input w-full rounded-lg px-2.5 py-1.5 text-xs"
                    >
                      {PAGE_VISUAL_THEMES.map((th) => (
                        <option key={th.id} value={th.id}>
                          {th.label}
                        </option>
                      ))}
                    </KaonaSelect>
                  </div>
                </div>
              )}

              {mode === 'merge' && (
                <div className="space-y-3">
                  <div>
                    <label
                      className="block text-[11px] font-medium mb-1"
                      style={{ color: 'var(--k-fg-muted)' }}
                    >
                      {isFr ? 'Nom du PDF fusionné :' : 'Merged PDF filename:'}
                    </label>
                    <input
                      type="text"
                      value={mergedFileName}
                      onChange={(e) => setMergedFileName(e.target.value)}
                      className="k-input w-full rounded-lg px-2.5 py-1.5 text-xs"
                    />
                  </div>
                  <label className="flex items-center gap-2 text-xs cursor-pointer">
                    <input
                      type="checkbox"
                      checked={openMergedInTab}
                      onChange={(e) => setOpenMergedInTab(e.target.checked)}
                    />
                    <span>
                      {isFr
                        ? 'Ouvrir aussi le résultat dans un nouvel onglet Kaona Files'
                        : 'Also open merged PDF in a new workspace tab'}
                    </span>
                  </label>
                </div>
              )}

              {/* Destination Controls (when not single-file merge) */}
              {mode !== 'merge' && (
                <div
                  className="pt-3 border-t space-y-2.5"
                  style={{ borderColor: 'var(--k-border)' }}
                >
                  <div className="grid grid-cols-2 gap-1.5">
                    {window.kaonaDesktop?.chooseOutputDirectory && (
                      <button
                        type="button"
                        onClick={() => setOutputMode('folder')}
                        className="px-2.5 py-1.5 rounded-lg text-[11px] border flex items-center justify-center gap-1.5"
                        style={{
                          background:
                            outputMode === 'folder'
                              ? 'var(--k-accent-soft)'
                              : 'var(--k-surface)',
                          borderColor:
                            outputMode === 'folder'
                              ? 'var(--k-accent-border)'
                              : 'var(--k-border)',
                        }}
                      >
                        <FolderOpen className="w-3.5 h-3.5" />
                        {isFr ? 'Dossier Windows' : 'Local Folder'}
                      </button>
                    )}
                    <button
                      type="button"
                      onClick={() => setOutputMode('zip')}
                      className="px-2.5 py-1.5 rounded-lg text-[11px] border flex items-center justify-center gap-1.5"
                      style={{
                        background:
                          outputMode === 'zip' ? 'var(--k-accent-soft)' : 'var(--k-surface)',
                        borderColor:
                          outputMode === 'zip'
                            ? 'var(--k-accent-border)'
                            : 'var(--k-border)',
                      }}
                    >
                      <Download className="w-3.5 h-3.5" />
                      {isFr ? 'Archive .ZIP unique' : 'Single .ZIP'}
                    </button>
                  </div>

                  {outputMode === 'folder' && window.kaonaDesktop?.chooseOutputDirectory && (
                    <div className="flex items-center gap-1.5">
                      <input
                        type="text"
                        readOnly
                        value={chosenFolder}
                        placeholder={
                          isFr ? 'Choisir le dossier de réception…' : 'Choose output folder…'
                        }
                        className="k-input flex-1 rounded-lg px-2.5 py-1.5 text-[11px]"
                      />
                      <button
                        type="button"
                        onClick={handleChooseFolder}
                        className="k-btn px-2.5 py-1.5 rounded-lg text-[11px] shrink-0"
                      >
                        {isFr ? 'Parcourir' : 'Browse'}
                      </button>
                    </div>
                  )}

                  <div>
                    <label
                      className="block text-[10.5px] mb-1"
                      style={{ color: 'var(--k-fg-muted)' }}
                    >
                      {isFr ? 'Suffixe des fichiers générés :' : 'Output filename suffix:'}
                    </label>
                    <input
                      type="text"
                      value={fileSuffix}
                      onChange={(e) => setFileSuffix(e.target.value)}
                      placeholder="_kaona"
                      className="k-input w-full rounded-lg px-2.5 py-1 text-[11px]"
                    />
                  </div>
                </div>
              )}
            </div>

            {/* Bottom Progress & Run Action */}
            <div className="space-y-2.5 pt-2">
              {isRunning && (
                <div className="space-y-1">
                  <div className="flex justify-between text-[11px]">
                    <span>
                      {isFr ? 'Traitement en cours…' : 'Processing…'} ({doneCount}/{queue.length})
                    </span>
                    <span className="tabular-nums">{progressPct}%</span>
                  </div>
                  <div
                    className="h-2 rounded-full overflow-hidden"
                    style={{ background: 'var(--k-surface-2)' }}
                  >
                    <div
                      className="h-full transition-all duration-200"
                      style={{
                        width: `${progressPct}%`,
                        background: 'var(--k-accent)',
                      }}
                    />
                  </div>
                </div>
              )}

              {summaryMsg && (
                <div
                  className="rounded-xl px-3 py-2 text-[11.5px] border"
                  style={{
                    background: 'rgba(16,185,129,0.1)',
                    borderColor: 'rgba(16,185,129,0.3)',
                    color: '#a7f3d0',
                  }}
                >
                  {summaryMsg}
                </div>
              )}

              {isRunning ? (
                <button
                  type="button"
                  onClick={() => {
                    cancelRef.current = true;
                  }}
                  className="k-btn w-full py-2.5 rounded-xl text-xs font-semibold flex items-center justify-center gap-2 text-rose-300"
                >
                  <Square className="w-3.5 h-3.5" />
                  {isFr ? 'Arrêter après le fichier en cours' : 'Stop after current file'}
                </button>
              ) : (
                <button
                  type="button"
                  disabled={queue.length === 0}
                  onClick={runBatch}
                  className="k-btn-accent w-full py-2.5 rounded-xl text-xs font-semibold flex items-center justify-center gap-2 disabled:opacity-40"
                >
                  <Play className="w-3.5 h-3.5" />
                  {isFr
                    ? `Lancer le traitement (${queue.length} fichier${queue.length > 1 ? 's' : ''})`
                    : `Run Batch (${queue.length} file${queue.length !== 1 ? 's' : ''})`}
                </button>
              )}
            </div>
          </div>
        </div>
      </div>
    </div>
  );
};
