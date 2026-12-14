import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertTriangle,
  CheckCircle2,
  Download,
  FileSpreadsheet,
  FolderOpen,
  FolderSync,
  Loader2,
  Plus,
  Receipt,
  Trash2,
  X,
} from 'lucide-react';
import {
  INVOICE_NAMING_PATTERNS,
  analyzeInvoicesBatchLocally,
  buildAccountingCsvBytes,
  buildAccountingExcelSpreadsheetBytes,
  buildRenamedInvoiceFileName,
  buildRenamedInvoicesZipBytes,
  type InvoiceNamingPatternId,
  type ParsedInvoiceRecord,
  type RawInvoiceInputFile,
} from '../utils/invoiceAccountingEngine';
import { KaonaSelect } from './KaonaSelect';
import { getKaonaMotion, KaonaDrawnCheck } from '../utils/kaonaKit';

interface InvoiceAccountingModalProps {
  isOpen: boolean;
  onClose: () => void;
  onSaveBytesToDisk: (
    bytes: Uint8Array,
    fileName: string,
    mimeType: string,
    ext: string
  ) => Promise<void>;
  onOpenInvoiceInWorkspace?: (bytes: Uint8Array, fileName: string) => void;
  onNotify: (msg: string) => void;
}

export const InvoiceAccountingModal: React.FC<InvoiceAccountingModalProps> = ({
  isOpen,
  onClose,
  onSaveBytesToDisk,
  onOpenInvoiceInWorkspace,
  onNotify,
}) => {
  const [records, setRecords] = useState<ParsedInvoiceRecord[]>([]);
  const [patternId, setPatternId] = useState<InvoiceNamingPatternId>('date_vendor_ttc');
  const [organizeByMonth, setOrganizeByMonth] = useState<boolean>(true);
  const [enableOcrForScans, setEnableOcrForScans] = useState<boolean>(true);
  const [isAnalyzing, setIsAnalyzing] = useState<boolean>(false);
  const [progressText, setProgressText] = useState<string>('');
  const [isExporting, setIsExporting] = useState<boolean>(false);

  const fileInputRef = useRef<HTMLInputElement | null>(null);

  const stats = useMemo(() => {
    const selected = records.filter((r) => r.selected);
    const validNonDup = selected.filter((r) => !r.duplicateOfId);
    const duplicatesCount = selected.filter((r) => Boolean(r.duplicateOfId)).length;
    const totalHt = validNonDup.reduce((acc, r) => acc + (r.amountHt || 0), 0);
    const totalTva = validNonDup.reduce((acc, r) => acc + (r.amountTva || 0), 0);
    const totalTtc = validNonDup.reduce((acc, r) => acc + (r.amountTtc || 0), 0);
    const canRenameDirectlyOnDisk =
      Boolean(window.kaonaDesktop?.renameLocalFiles) &&
      selected.some((r) => Boolean(r.filePath));
    return {
      selectedCount: selected.length,
      duplicatesCount,
      totalHt,
      totalTva,
      totalTtc,
      canRenameDirectlyOnDisk,
    };
  }, [records]);
  const selectedCountRef = useRef<HTMLSpanElement | null>(null);
  const lastSelectedCountRef = useRef<number | null>(null);
  useEffect(() => {
    const el = selectedCountRef.current;
    const prev = lastSelectedCountRef.current;
    lastSelectedCountRef.current = stats.selectedCount;
    if (!el || prev === null || prev === stats.selectedCount) return;
    getKaonaMotion()?.counter?.(el, stats.selectedCount);
  }, [stats.selectedCount]);

  if (!isOpen) return null;

  const ingestRawInputs = async (inputs: RawInvoiceInputFile[]) => {
    if (inputs.length === 0) return;
    setIsAnalyzing(true);
    setProgressText(`Analyse locale de ${inputs.length} facture(s)…`);
    try {
      const parsed = await analyzeInvoicesBatchLocally(
        inputs,
        enableOcrForScans,
        (cur, tot, name) => {
          setProgressText(`Lecture & extraction (${cur}/${tot}) : ${name}…`);
        }
      );
      setRecords((prev) => [...prev, ...parsed]);
      onNotify(`${parsed.length} facture(s) analysée(s) localement`);
    } catch (err) {
      console.error('Invoice batch analysis error:', err);
      onNotify('Erreur lors de l’analyse des factures');
    } finally {
      setIsAnalyzing(false);
      setProgressText('');
    }
  };

  const handleBrowserFilesPicked = async (fileList: FileList | null) => {
    if (!fileList || fileList.length === 0) return;
    const inputs: RawInvoiceInputFile[] = [];
    for (let i = 0; i < fileList.length; i++) {
      const f = fileList[i] as File & { path?: string };
      const bytes = new Uint8Array(await f.arrayBuffer());
      inputs.push({
        id: `inv_${Date.now()}_${i}_${Math.random().toString(36).slice(2, 6)}`,
        fileName: f.name,
        bytes,
        filePath: typeof f.path === 'string' && f.path ? f.path : undefined,
      });
    }
    await ingestRawInputs(inputs);
  };

  const handlePickDesktopFilesForDirectRename = async () => {
    if (!window.kaonaDesktop?.pickLocalFiles) {
      fileInputRef.current?.click();
      return;
    }
    const res = await window.kaonaDesktop.pickLocalFiles({
      title: 'Sélectionner des factures à trier / renommer — Kaona Files',
      extensions: ['pdf', 'png', 'jpg', 'jpeg', 'webp'],
    });
    if (res.canceled || !res.files || res.files.length === 0) return;
    const inputs: RawInvoiceInputFile[] = res.files.map((f, idx) => ({
      id: `inv_dsk_${Date.now()}_${idx}`,
      fileName: f.name,
      bytes: f.bytes,
      filePath: f.filePath,
    }));
    await ingestRawInputs(inputs);
  };

  const updateRecord = (id: string, patch: Partial<ParsedInvoiceRecord>) => {
    setRecords((prev) =>
      prev.map((r) => (r.id === id ? { ...r, ...patch } : r))
    );
  };

  const handleDirectRenameOnDisk = async () => {
    if (!window.kaonaDesktop?.renameLocalFiles) return;
    const ops: Array<{ oldPath: string; newBaseName: string; recId: string }> = [];
    const usedNames = new Map<string, number>();

    for (const r of records) {
      if (!r.selected || !r.filePath) continue;
      const base = buildRenamedInvoiceFileName(r, patternId, 0);
      const count = usedNames.get(base.toLowerCase()) || 0;
      usedNames.set(base.toLowerCase(), count + 1);
      const finalBase =
        count === 0 ? base : buildRenamedInvoiceFileName(r, patternId, count);
      ops.push({ oldPath: r.filePath, newBaseName: finalBase, recId: r.id });
    }

    if (ops.length === 0) return;
    setIsExporting(true);
    try {
      const res = await window.kaonaDesktop.renameLocalFiles(
        ops.map(({ oldPath, newBaseName }) => ({ oldPath, newBaseName }))
      );
      if (res.renamedCount > 0) {
        const updatedMap = new Map<string, { newPath?: string; newName: string }>();
        res.results.forEach((item, idx) => {
          if (item.ok && ops[idx]) {
            updatedMap.set(ops[idx].recId, {
              newPath: item.newPath,
              newName: ops[idx].newBaseName,
            });
          }
        });
        setRecords((prev) =>
          prev.map((r) => {
            const hit = updatedMap.get(r.id);
            return hit
              ? {
                  ...r,
                  originalFileName: hit.newName,
                  filePath: hit.newPath || r.filePath,
                }
              : r;
          })
        );
        onNotify(
          `${res.renamedCount} facture(s) renommée(s) directement dans leur dossier !`
        );
      } else {
        onNotify('Aucun fichier n’a pu être renommé (vérifiez qu’ils ne sont pas verrouillés).');
      }
    } finally {
      setIsExporting(false);
    }
  };

  const handleExportZip = async () => {
    if (stats.selectedCount === 0) return;
    setIsExporting(true);
    try {
      const zipBytes = await buildRenamedInvoicesZipBytes(
        records,
        patternId,
        organizeByMonth
      );
      const stamp = new Date().toISOString().slice(0, 10);
      await onSaveBytesToDisk(
        zipBytes,
        `Factures_Triees_Kaona_${stamp}.zip`,
        'application/zip',
        'zip'
      );
      onNotify(`Archive .ZIP comptable générée (${stats.selectedCount} factures + CSV/Excel)`);
    } finally {
      setIsExporting(false);
    }
  };

  const handleExportSpreadsheet = async (kind: 'csv' | 'xls') => {
    const active = records.filter((r) => r.selected);
    if (active.length === 0) return;
    const stamp = new Date().toISOString().slice(0, 10);
    if (kind === 'csv') {
      const bytes = buildAccountingCsvBytes(active, patternId);
      await onSaveBytesToDisk(
        bytes,
        `Livre_Comptable_${stamp}.csv`,
        'text/csv;charset=utf-8',
        'csv'
      );
    } else {
      const bytes = buildAccountingExcelSpreadsheetBytes(active, patternId);
      await onSaveBytesToDisk(
        bytes,
        `Livre_Comptable_${stamp}.xls`,
        'application/vnd.ms-excel',
        'xls'
      );
    }
    onNotify(`Récapitulatif comptable .${kind.toUpperCase()} exporté`);
  };

  return (
    <div
      onClick={onClose}
      className="fixed inset-0 z-50 flex items-center justify-center bg-black/75 backdrop-blur-md p-4"
    >
      <div
        onClick={(e) => e.stopPropagation()}
        className="k-glass-modal w-full max-w-6xl max-h-[91vh] flex flex-col overflow-hidden rounded-2xl border border-white/15 shadow-2xl"
      >
        {/* Header */}
        <div className="flex items-center justify-between px-6 py-4 border-b border-white/10">
          <div className="flex items-center gap-3">
            <div className="h-9 w-9 rounded-xl bg-emerald-500/15 border border-emerald-400/35 flex items-center justify-center text-emerald-300">
              <Receipt className="h-5 w-5" />
            </div>
            <div>
              <h2 className="text-sm font-semibold text-white">
                Tri Comptable Local &amp; Renommage Intelligent de Factures en Lot
              </h2>
              <p className="text-[11.5px] text-[var(--k-muted)]">
                Transforme vos « scan_004.pdf » en « 2026-11-12_Fournisseur_TTC.pdf », détecte les doublons et génère votre tableau Excel / CSV hors-ligne
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            className="k-btn k-btn--ghost p-1.5"
          >
            <X className="h-4 w-4" />
          </button>
        </div>

        {/* Top Controls Strip */}
        <div className="px-6 py-3 border-b border-white/8 bg-black/25 flex flex-wrap items-center justify-between gap-3 text-xs">
          <div className="flex flex-wrap items-center gap-2">
            <input
              ref={fileInputRef}
              type="file"
              multiple
              accept=".pdf,.png,.jpg,.jpeg,.webp"
              onChange={(e) => {
                handleBrowserFilesPicked(e.target.files);
                e.currentTarget.value = '';
              }}
              className="hidden"
            />
            {window.kaonaDesktop?.pickLocalFiles ? (
              <button
                type="button"
                disabled={isAnalyzing}
                onClick={handlePickDesktopFilesForDirectRename}
                className="k-btn k-btn--primary py-1.5 px-3 text-xs font-semibold"
              >
                <FolderOpen className="h-3.5 w-3.5" />
                <span>Importer des factures (avec renommage disque)</span>
              </button>
            ) : (
              <button
                type="button"
                disabled={isAnalyzing}
                onClick={() => fileInputRef.current?.click()}
                className="k-btn k-btn--primary py-1.5 px-3 text-xs font-semibold"
              >
                <Plus className="h-3.5 w-3.5" />
                <span>Ajouter des factures / reçus</span>
              </button>
            )}

            <label className="flex items-center gap-1.5 rounded-lg bg-black/30 px-2.5 py-1 border border-white/8 cursor-pointer">
              <input
                type="checkbox"
                checked={enableOcrForScans}
                onChange={(e) => setEnableOcrForScans(e.target.checked)}
                className="h-3.5 w-3.5 accent-[var(--k-accent)]"
              />
              <span className="text-[11px] text-[var(--k-muted)]">
                OCR auto sur factures scannées / photos
              </span>
            </label>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <span className="text-[11px] text-[var(--k-dim)]">Modèle de nom :</span>
            <KaonaSelect
              value={patternId}
              onChange={(e) => setPatternId(e.target.value as InvoiceNamingPatternId)}
              className="k-input py-1 px-2.5 text-xs"
            >
              {INVOICE_NAMING_PATTERNS.map((p) => (
                <option key={p.id} value={p.id}>
                  {p.label} ({p.example})
                </option>
              ))}
            </KaonaSelect>

            <label className="flex items-center gap-1.5 rounded-lg bg-black/30 px-2.5 py-1 border border-white/8 cursor-pointer">
              <input
                type="checkbox"
                checked={organizeByMonth}
                onChange={(e) => setOrganizeByMonth(e.target.checked)}
                className="h-3.5 w-3.5 accent-[var(--k-accent)]"
              />
              <span className="text-[11px] text-[var(--k-muted)]">
                Sous-dossiers AAAA-MM dans le ZIP
              </span>
            </label>
          </div>
        </div>

        {/* Body: Dropzone or Editable Accounting Ledger */}
        <div
          onDragOver={(e) => e.preventDefault()}
          onDrop={(e) => {
            e.preventDefault();
            handleBrowserFilesPicked(e.dataTransfer.files);
          }}
          className="flex-1 overflow-y-auto p-5 text-xs"
        >
          {isAnalyzing && (
            <div className="mb-4 rounded-xl border border-[var(--k-accent)]/35 bg-[rgba(var(--k-accent-rgb),0.1)] px-4 py-3 flex items-center gap-3 text-white">
              <Loader2 className="h-4 w-4 animate-spin text-[var(--k-accent)] shrink-0" />
              <span>{progressText}</span>
            </div>
          )}

          {records.length === 0 && !isAnalyzing ? (
            <div
              onClick={handlePickDesktopFilesForDirectRename}
              className="h-64 rounded-2xl border-2 border-dashed border-white/15 hover:border-[var(--k-accent)]/60 bg-white/[0.02] hover:bg-white/[0.04] transition flex flex-col items-center justify-center text-center p-6 cursor-pointer"
            >
              <Receipt className="h-10 w-10 text-[var(--k-accent)] mb-3 opacity-85" />
              <div className="text-sm font-semibold text-white">
                Glissez-déposez vos factures &amp; justificatifs en vrac ici
              </div>
              <div className="text-xs text-[var(--k-muted)] mt-1 max-w-lg">
                PDF natifs, scans PDF ou photos de tickets (.JPG / .PNG). Kaona extrait localement la date, le fournisseur et les montants HT / TVA / TTC sans aucun envoi cloud.
              </div>
            </div>
          ) : (
            <div className="space-y-4">
              {/* Accounting KPIs Summary */}
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-3">
                <div className="k-glass-card p-3">
                  <div className="text-[10.5px] uppercase tracking-wider text-[var(--k-dim)]">
                    Pièces retenues
                  </div>
                  <div className="text-base font-bold text-white mt-0.5 font-mono">
                    {/* Kit 1.2.0 counter: the number of selected invoices jumps up / deflates */}
                    <span ref={selectedCountRef} className="inline-block">{stats.selectedCount}</span>
                    {stats.duplicatesCount > 0 && (
                      <span className="ml-2 text-[11px] font-normal text-amber-300">
                        ({stats.duplicatesCount} doublon{stats.duplicatesCount > 1 ? 's' : ''})
                      </span>
                    )}
                  </div>
                </div>
                <div className="k-glass-card p-3">
                  <div className="text-[10.5px] uppercase tracking-wider text-[var(--k-dim)]">
                    Total HT (hors doublons)
                  </div>
                  <div className="text-base font-bold text-white mt-0.5 font-mono">
                    {stats.totalHt.toFixed(2)} €
                  </div>
                </div>
                <div className="k-glass-card p-3">
                  <div className="text-[10.5px] uppercase tracking-wider text-[var(--k-dim)]">
                    Total TVA déductible
                  </div>
                  <div className="text-base font-bold text-[var(--k-accent)] mt-0.5 font-mono">
                    {stats.totalTva.toFixed(2)} €
                  </div>
                </div>
                <div className="k-glass-card p-3 border-emerald-400/25">
                  <div className="text-[10.5px] uppercase tracking-wider text-[var(--k-dim)]">
                    Total TTC
                  </div>
                  <div className="text-base font-bold text-emerald-300 mt-0.5 font-mono">
                    {stats.totalTtc.toFixed(2)} €
                  </div>
                </div>
              </div>

              {/* Editable Table */}
              <div className="overflow-x-auto rounded-xl border border-white/10 bg-black/30">
                <table className="w-full text-left border-collapse">
                  <thead>
                    <tr className="border-b border-white/10 bg-white/[0.04] text-[10.5px] uppercase tracking-wider text-[var(--k-dim)]">
                      <th className="py-2.5 px-2.5 w-8"><KaonaDrawnCheck className="h-3 w-3" animate={false} /></th>
                      <th className="py-2.5 px-2">Date</th>
                      <th className="py-2.5 px-2">Fournisseur</th>
                      <th className="py-2.5 px-2">Catégorie</th>
                      <th className="py-2.5 px-2 w-24 text-right">HT</th>
                      <th className="py-2.5 px-2 w-24 text-right">TVA</th>
                      <th className="py-2.5 px-2 w-28 text-right">TTC</th>
                      <th className="py-2.5 px-2">Aperçu Nouveau Nom</th>
                      <th className="py-2.5 px-2 w-16"></th>
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-white/6">
                    {records.map((rec) => {
                      const renamedPreview = buildRenamedInvoiceFileName(rec, patternId, 0);
                      return (
                        <tr
                          key={rec.id}
                          className={`hover:bg-white/[0.03] ${
                            rec.duplicateOfId ? 'bg-amber-500/[0.07]' : ''
                          }`}
                        >
                          <td className="py-2 px-2.5">
                            <input
                              type="checkbox"
                              checked={rec.selected}
                              onChange={(e) =>
                                updateRecord(rec.id, { selected: e.target.checked })
                              }
                              className="h-3.5 w-3.5 accent-[var(--k-accent)]"
                            />
                          </td>
                          <td className="py-2 px-2">
                            <input
                              type="date"
                              value={rec.invoiceDate}
                              onChange={(e) =>
                                updateRecord(rec.id, { invoiceDate: e.target.value })
                              }
                              className="bg-black/35 border border-white/10 rounded px-1.5 py-1 text-[11px] font-mono text-white w-[118px]"
                            />
                          </td>
                          <td className="py-2 px-2">
                            <input
                              type="text"
                              value={rec.vendor}
                              onChange={(e) =>
                                updateRecord(rec.id, { vendor: e.target.value })
                              }
                              className="bg-black/35 border border-white/10 rounded px-2 py-1 text-[11.5px] font-medium text-white w-36"
                            />
                          </td>
                          <td className="py-2 px-2">
                            <input
                              type="text"
                              value={rec.category}
                              onChange={(e) =>
                                updateRecord(rec.id, { category: e.target.value })
                              }
                              className="bg-black/35 border border-white/10 rounded px-2 py-1 text-[11px] text-[var(--k-muted)] w-32"
                            />
                          </td>
                          <td className="py-2 px-2 text-right">
                            <input
                              type="number"
                              step="0.01"
                              value={rec.amountHt ?? ''}
                              placeholder="-"
                              onChange={(e) =>
                                updateRecord(rec.id, {
                                  amountHt: e.target.value === '' ? null : Number(e.target.value),
                                })
                              }
                              className="bg-black/35 border border-white/10 rounded px-1.5 py-1 text-[11px] font-mono text-right text-white w-20"
                            />
                          </td>
                          <td className="py-2 px-2 text-right">
                            <input
                              type="number"
                              step="0.01"
                              value={rec.amountTva ?? ''}
                              placeholder="-"
                              onChange={(e) =>
                                updateRecord(rec.id, {
                                  amountTva: e.target.value === '' ? null : Number(e.target.value),
                                })
                              }
                              className="bg-black/35 border border-white/10 rounded px-1.5 py-1 text-[11px] font-mono text-right text-white w-20"
                            />
                          </td>
                          <td className="py-2 px-2 text-right">
                            <input
                              type="number"
                              step="0.01"
                              value={rec.amountTtc ?? ''}
                              placeholder="0.00"
                              onChange={(e) =>
                                updateRecord(rec.id, {
                                  amountTtc: e.target.value === '' ? null : Number(e.target.value),
                                })
                              }
                              className="bg-black/35 border border-emerald-400/30 rounded px-1.5 py-1 text-[11px] font-mono font-semibold text-right text-emerald-300 w-24"
                            />
                          </td>
                          <td className="py-2 px-2">
                            <div className="font-mono text-[11px] text-[var(--k-accent)] truncate max-w-[250px]">
                              {renamedPreview}
                            </div>
                            <div className="flex items-center gap-1.5 text-[10px] text-[var(--k-dim)] truncate max-w-[250px]">
                              <span>← {rec.originalFileName}</span>
                              {rec.usedOcr && (
                                <span className="rounded bg-white/10 px-1 text-[9px] text-white/80">
                                  OCR
                                </span>
                              )}
                              {rec.duplicateOfId && (
                                <span className="inline-flex items-center gap-0.5 rounded bg-amber-500/20 px-1.5 text-[9.5px] text-amber-300 font-semibold">
                                  <AlertTriangle className="h-2.5 w-2.5" />
                                  Doublon
                                </span>
                              )}
                            </div>
                          </td>
                          <td className="py-2 px-2 text-right">
                            <div className="flex items-center justify-end gap-1">
                              {onOpenInvoiceInWorkspace && /\.pdf$/i.test(rec.originalFileName) && (
                                <button
                                  type="button"
                                  onClick={() => {
                                    onOpenInvoiceInWorkspace(rec.bytes, renamedPreview);
                                    onClose();
                                  }}
                                  title="Ouvrir cette facture dans Kaona Files"
                                  className="text-white/45 hover:text-[var(--k-accent)] p-1"
                                >
                                  <FolderOpen className="h-3.5 w-3.5" />
                                </button>
                              )}
                              <button
                                type="button"
                                onClick={() =>
                                  setRecords((prev) => prev.filter((it) => it.id !== rec.id))
                                }
                                className="text-white/40 hover:text-rose-300 p-1"
                                title="Retirer de la liste"
                              >
                                <Trash2 className="h-3.5 w-3.5" />
                              </button>
                            </div>
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
            </div>
          )}
        </div>

        {/* Footer Actions */}
        <div className="flex flex-wrap items-center justify-between gap-3 px-6 py-3.5 border-t border-white/10 bg-black/30">
          <div className="flex items-center gap-2 text-xs text-[var(--k-muted)]">
            <CheckCircle2 className="h-4 w-4 text-emerald-400 shrink-0" />
            <span>Extraction comptable 100 % hors-ligne</span>
            {records.length > 0 && (
              <button
                type="button"
                onClick={() => setRecords([])}
                className="ml-2 text-rose-300/80 hover:text-rose-300 underline"
              >
                Tout vider
              </button>
            )}
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              disabled={stats.selectedCount === 0 || isExporting}
              onClick={() => handleExportSpreadsheet('csv')}
              className="k-btn py-1.5 px-3 text-xs"
            >
              <FileSpreadsheet className="h-3.5 w-3.5 text-[var(--k-accent)]" />
              <span>Export .CSV</span>
            </button>

            <button
              type="button"
              disabled={stats.selectedCount === 0 || isExporting}
              onClick={() => handleExportSpreadsheet('xls')}
              className="k-btn py-1.5 px-3 text-xs"
            >
              <FileSpreadsheet className="h-3.5 w-3.5 text-emerald-300" />
              <span>Export Excel (.XLS)</span>
            </button>

            {stats.canRenameDirectlyOnDisk && (
              <button
                type="button"
                disabled={isExporting}
                onClick={handleDirectRenameOnDisk}
                className="k-btn k-btn--soft py-1.5 px-3.5 text-xs font-semibold"
              >
                <FolderSync className="h-3.5 w-3.5" />
                <span>Renommer sur le disque</span>
              </button>
            )}

            <button
              type="button"
              disabled={stats.selectedCount === 0 || isExporting}
              onClick={handleExportZip}
              className="k-btn k-btn--primary py-1.5 px-4 text-xs font-semibold"
            >
              <Download className="h-3.5 w-3.5" />
              <span>Télécharger .ZIP Renommé + Compta</span>
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
