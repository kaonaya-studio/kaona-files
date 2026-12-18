import React, { useEffect, useState } from 'react';
import {
  Sparkles,
  AlertTriangle,
  AlertCircle,
  CheckCircle2,
  Scale,
  FileText,
  ArrowRight,
  Highlighter,
  Edit3,
  Cpu,
  Send,
  Loader2,
  RefreshCw,
  X,
  ScanText,
} from 'lucide-react';
import type { LoadedSourceDoc, PageDescriptor } from '../types/pdf';
import {
  detectLocalLlmRuntime,
  pickPreferredLocalLlmModel,
  queryLocalLlmOnDocument,
  runLocalDocumentAudit,
  type LocalAuditFinding,
  type LocalDocumentAuditReport,
  type LocalLlmEndpointInfo,
} from '../utils/pdfLocalAuditEngine';
import { useI18n } from '../i18n/I18nContext';
import { KaonaSelect } from './KaonaSelect';

interface LocalAiAuditModalProps {
  isOpen: boolean;
  onClose: () => void;
  sourceDocs: LoadedSourceDoc[];
  pages: PageDescriptor[];
  onJumpToPage: (pageIndex: number) => void;
  onHighlightFindingOnPdf: (finding: LocalAuditFinding) => void;
  onApplyFindingFixOnPdf: (finding: LocalAuditFinding) => void;
  onLaunchOcrModal?: () => void;
}

export const LocalAiAuditModal: React.FC<LocalAiAuditModalProps> = ({
  isOpen,
  onClose,
  sourceDocs,
  pages,
  onJumpToPage,
  onHighlightFindingOnPdf,
  onApplyFindingFixOnPdf,
  onLaunchOcrModal,
}) => {
  const { language } = useI18n();
  const isFr = language === 'fr';

  const [activeTab, setActiveTab] = useState<'findings' | 'summary' | 'llm'>('findings');
  const [isScanning, setIsScanning] = useState(false);
  const [report, setReport] = useState<LocalDocumentAuditReport | null>(null);

  // Optional Local LLM state (127.0.0.1 Ollama / LM Studio)
  const [llmInfo, setLlmInfo] = useState<LocalLlmEndpointInfo>({
    available: false,
    models: [],
  });
  const [selectedModel, setSelectedModel] = useState('');
  const [llmPrompt, setLlmPrompt] = useState('');
  const [llmResponse, setLlmResponse] = useState<string>('');
  const [isLlmThinking, setIsLlmThinking] = useState(false);
  const [llmError, setLlmError] = useState<string | null>(null);

  const triggerAudit = async () => {
    if (pages.length === 0) return;
    setIsScanning(true);
    try {
      const res = await runLocalDocumentAudit({
        sourceDocs,
        pages,
        locale: language,
      });
      setReport(res);
      if (res.findings.length === 0 && res.executivePoints.length > 0) {
        setActiveTab('summary');
      }
    } finally {
      setIsScanning(false);
    }
  };

  const refreshLlmDetection = async () => {
    const info = await detectLocalLlmRuntime();
    setLlmInfo(info);
    if (info.available && info.models.length > 0) {
      const preferred = info.preferredModel || pickPreferredLocalLlmModel(info.models);
      setSelectedModel((prev) =>
        prev && info.models.includes(prev) ? prev : preferred
      );
    }
  };

  useEffect(() => {
    if (!isOpen) return;
    triggerAudit();
    refreshLlmDetection();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [isOpen]);

  if (!isOpen) return null;

  const askLocalLlm = async (presetPrompt?: string) => {
    const q = (presetPrompt ?? llmPrompt).trim();
    if (!q || !report || !llmInfo.available) return;
    setIsLlmThinking(true);
    setLlmError(null);
    try {
      const answer = await queryLocalLlmOnDocument({
        endpoint: llmInfo,
        model:
          selectedModel ||
          llmInfo.preferredModel ||
          pickPreferredLocalLlmModel(llmInfo.models),
        documentText: report.fullExtractedText,
        userPrompt: q,
        locale: language,
      });
      setLlmResponse(answer);
    } catch (err) {
      setLlmError(err instanceof Error ? err.message : 'Erreur LLM local');
    } finally {
      setIsLlmThinking(false);
    }
  };

  const errorCount = report?.findings.filter((f) => f.severity === 'error').length || 0;
  const warnCount =
    report?.findings.filter((f) => f.severity === 'warning' || f.severity === 'suggestion')
      .length || 0;
  const clauseCount = report?.findings.filter((f) => f.severity === 'clause').length || 0;

  return (
    <div
      className="fixed inset-0 z-[125] flex items-center justify-center bg-black/75 backdrop-blur-md p-4 animate-fade-in"
      onClick={onClose}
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
              <Sparkles className="w-4 h-4" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h2 className="text-sm font-semibold tracking-tight">
                  {isFr
                    ? 'Audit IA Local — Synthèse, Fact-Check & Suggestions'
                    : 'Local AI Audit — Summary, Fact-Check & Suggestions'}
                </h2>
                {report && (
                  <span
                    className="rounded-full px-2.5 py-0.5 text-[10.5px] font-semibold border tabular-nums"
                    style={{
                      background:
                        report.healthScore >= 85
                          ? 'rgba(16,185,129,0.13)'
                          : report.healthScore >= 65
                          ? 'rgba(245,158,11,0.14)'
                          : 'rgba(239,68,68,0.14)',
                      borderColor:
                        report.healthScore >= 85
                          ? 'rgba(16,185,129,0.35)'
                          : report.healthScore >= 65
                          ? 'rgba(245,158,11,0.35)'
                          : 'rgba(239,68,68,0.35)',
                      color:
                        report.healthScore >= 85
                          ? '#6ee7b7'
                          : report.healthScore >= 65
                          ? '#fcd34d'
                          : '#fca5a5',
                    }}
                  >
                    {isFr ? 'Indice fiabilité' : 'Health'}: {report.healthScore}/100
                  </span>
                )}
              </div>
              <p className="text-[11px]" style={{ color: 'var(--k-fg-muted)' }}>
                {isFr
                  ? 'Vérification 100 % locale des calculs (HT/TVA/TTC), dates/jours du calendrier, SIRET/IBAN, oublis et clauses sensibles.'
                  : '100% local verification of invoice math, calendar dates/weekdays, checksums, typos, and key contract clauses.'}
              </p>
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={triggerAudit}
              disabled={isScanning}
              title={isFr ? 'Relancer l’analyse' : 'Re-run audit'}
              className="k-btn px-2.5 py-1.5 rounded-lg text-xs flex items-center gap-1.5"
            >
              <RefreshCw className={`w-3.5 h-3.5 ${isScanning ? 'animate-spin' : ''}`} />
              {isFr ? 'Ré-analyser' : 'Rescan'}
            </button>
            <button
              type="button"
              onClick={onClose}
              className="k-btn k-btn--icon-ghost w-8 h-8 rounded-lg flex items-center justify-center"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Navigation Tabs */}
        <div
          className="px-5 py-2 border-b flex items-center justify-between gap-2 shrink-0 flex-wrap"
          style={{ background: 'var(--k-bg-elevated)', borderColor: 'var(--k-border)' }}
        >
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setActiveTab('findings')}
              className="px-3 py-1.5 rounded-lg text-xs font-medium border flex items-center gap-1.5"
              style={{
                background:
                  activeTab === 'findings' ? 'var(--k-accent-soft)' : 'var(--k-surface)',
                borderColor:
                  activeTab === 'findings' ? 'var(--k-accent-border)' : 'var(--k-border)',
              }}
            >
              <AlertTriangle className="w-3.5 h-3.5" />
              {isFr ? 'Fact-Check & Points d’attention' : 'Fact-Check & Attention'}
              {report && (
                <span className="text-[10.5px] opacity-80">
                  ({report.findings.length})
                </span>
              )}
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('summary')}
              className="px-3 py-1.5 rounded-lg text-xs font-medium border flex items-center gap-1.5"
              style={{
                background:
                  activeTab === 'summary' ? 'var(--k-accent-soft)' : 'var(--k-surface)',
                borderColor:
                  activeTab === 'summary' ? 'var(--k-accent-border)' : 'var(--k-border)',
              }}
            >
              <FileText className="w-3.5 h-3.5" />
              {isFr ? 'Synthèse Exécutive' : 'Executive Summary'}
            </button>

            <button
              type="button"
              onClick={() => setActiveTab('llm')}
              className="px-3 py-1.5 rounded-lg text-xs font-medium border flex items-center gap-1.5"
              style={{
                background: activeTab === 'llm' ? 'var(--k-accent-soft)' : 'var(--k-surface)',
                borderColor:
                  activeTab === 'llm' ? 'var(--k-accent-border)' : 'var(--k-border)',
              }}
            >
              <Cpu className="w-3.5 h-3.5" />
              {isFr ? 'IA Locale Approfondie (Ollama / LM Studio)' : 'Local LLM Assistant'}
              {llmInfo.available && (
                <span className="w-2 h-2 rounded-full bg-emerald-400 inline-block" />
              )}
            </button>
          </div>

          {report && (
            <div
              className="text-[11px] flex items-center gap-3"
              style={{ color: 'var(--k-fg-muted)' }}
            >
              <span>{report.documentTypeLabel}</span>
              <span>·</span>
              <span>
                {report.wordCount} {isFr ? 'mots' : 'words'} (~{report.estimatedReadMinutes} min)
              </span>
            </div>
          )}
        </div>

        {/* Body */}
        <div className="flex-1 overflow-y-auto p-5">
          {isScanning || !report ? (
            <div className="py-16 flex flex-col items-center justify-center gap-3 text-xs">
              <Loader2 className="w-6 h-6 animate-spin" style={{ color: 'var(--k-accent)' }} />
              <span style={{ color: 'var(--k-fg-muted)' }}>
                {isFr
                  ? 'Audit complet des pages, vérification des calculs et des dates en cours…'
                  : 'Auditing pages, verifying calculations, dates, and clauses…'}
              </span>
            </div>
          ) : report.isLikelyScannedWithoutOcr ? (
            <div
              className="rounded-xl p-5 border flex flex-col items-center text-center gap-3"
              style={{ background: 'var(--k-surface)', borderColor: 'var(--k-border)' }}
            >
              <ScanText className="w-8 h-8" style={{ color: 'var(--k-accent)' }} />
              <div className="text-sm font-semibold">
                {isFr
                  ? 'Ce document semble être une image scannée sans texte sélectionnable'
                  : 'This PDF appears to be a scanned image without selectable text'}
              </div>
              <p className="text-xs max-w-md" style={{ color: 'var(--k-fg-muted)' }}>
                {isFr
                  ? 'Lancez d’abord la reconnaissance optique locale (OCR Multilingue) pour extraire le texte et activer le fact-checking intégral.'
                  : 'Run Kaona Files’s local Multilingual OCR first to unlock full fact-checking and text synthesis.'}
              </p>
              {onLaunchOcrModal && (
                <button
                  type="button"
                  onClick={() => {
                    onClose();
                    onLaunchOcrModal();
                  }}
                  className="k-btn-accent px-4 py-2 rounded-xl text-xs font-semibold flex items-center gap-2"
                >
                  <ScanText className="w-3.5 h-3.5" />
                  {isFr ? 'Ouvrir l’OCR Multilingue Local' : 'Open Local OCR'}
                </button>
              )}
            </div>
          ) : activeTab === 'findings' ? (
            <div className="space-y-4">
              {/* Top Metric Pills */}
              <div className="grid grid-cols-3 gap-3">
                <div
                  className="rounded-xl p-3 border"
                  style={{ background: 'var(--k-surface)', borderColor: 'var(--k-border)' }}
                >
                  <div className="text-[11px]" style={{ color: 'var(--k-fg-muted)' }}>
                    {isFr ? 'Erreurs / Incohérences avérées' : 'Verified Errors / Mismatches'}
                  </div>
                  <div
                    className={`text-lg font-bold mt-0.5 tabular-nums ${
                      errorCount > 0 ? 'text-rose-400' : 'text-emerald-400'
                    }`}
                  >
                    {errorCount}
                  </div>
                </div>
                <div
                  className="rounded-xl p-3 border"
                  style={{ background: 'var(--k-surface)', borderColor: 'var(--k-border)' }}
                >
                  <div className="text-[11px]" style={{ color: 'var(--k-fg-muted)' }}>
                    {isFr ? 'Suggestions & Oublis éditoriaux' : 'Editorial Suggestions'}
                  </div>
                  <div className="text-lg font-bold mt-0.5 tabular-nums text-amber-300">
                    {warnCount}
                  </div>
                </div>
                <div
                  className="rounded-xl p-3 border"
                  style={{ background: 'var(--k-surface)', borderColor: 'var(--k-border)' }}
                >
                  <div className="text-[11px]" style={{ color: 'var(--k-fg-muted)' }}>
                    {isFr ? 'Clauses sensibles détectées' : 'Attention Clauses'}
                  </div>
                  <div className="text-lg font-bold mt-0.5 tabular-nums text-sky-300">
                    {clauseCount}
                  </div>
                </div>
              </div>

              {report.findings.length === 0 ? (
                <div
                  className="rounded-xl p-6 border flex flex-col items-center text-center gap-2"
                  style={{
                    background: 'rgba(16,185,129,0.08)',
                    borderColor: 'rgba(16,185,129,0.28)',
                  }}
                >
                  <CheckCircle2 className="w-7 h-7 text-emerald-400" />
                  <div className="text-sm font-semibold">
                    {isFr
                      ? 'Aucune anomalie arithmétique, calendaire ou d’identifiant détectée'
                      : 'No math, date, checksum, or placeholder issues found'}
                  </div>
                  <p className="text-xs" style={{ color: 'var(--k-fg-muted)' }}>
                    {isFr
                      ? 'Les dates, totaux HT/TTC, numéros officiels et formulations inspectés sont cohérents.'
                      : 'All inspected dates, totals, identifiers, and text lines look consistent.'}
                  </p>
                </div>
              ) : (
                <div className="space-y-2.5">
                  {report.findings.map((f) => {
                    const isErr = f.severity === 'error';
                    const isClause = f.severity === 'clause';
                    return (
                      <div
                        key={f.id}
                        className="rounded-xl p-3.5 border space-y-2"
                        style={{
                          background: 'var(--k-surface)',
                          borderColor: isErr
                            ? 'rgba(239,68,68,0.38)'
                            : isClause
                            ? 'rgba(56,189,248,0.3)'
                            : 'var(--k-border)',
                        }}
                      >
                        <div className="flex items-start justify-between gap-3">
                          <div className="flex items-center gap-2 min-w-0">
                            {isErr ? (
                              <AlertCircle className="w-4 h-4 shrink-0 text-rose-400" />
                            ) : isClause ? (
                              <Scale className="w-4 h-4 shrink-0 text-sky-400" />
                            ) : (
                              <AlertTriangle className="w-4 h-4 shrink-0 text-amber-300" />
                            )}
                            <span className="text-xs font-semibold">{f.title}</span>
                          </div>
                          <span
                            className="shrink-0 rounded-md px-2 py-0.5 text-[10.5px] font-medium border"
                            style={{
                              background: 'var(--k-surface-2)',
                              borderColor: 'var(--k-border)',
                              color: 'var(--k-fg-muted)',
                            }}
                          >
                            Page {f.pageNumber}
                          </span>
                        </div>

                        <p
                          className="text-xs leading-relaxed"
                          style={{ color: 'var(--k-fg-muted)' }}
                        >
                          {f.explanation.replace(/\*\*/g, '')}
                        </p>

                        {f.excerpt && (
                          <div
                            className="rounded-lg px-2.5 py-1.5 text-[11px] font-mono truncate border"
                            style={{
                              background: 'var(--k-bg-elevated)',
                              borderColor: 'var(--k-border)',
                              color: 'var(--k-fg)',
                            }}
                          >
                            « {f.excerpt} »
                          </div>
                        )}

                        <div className="flex items-center flex-wrap gap-2 pt-1">
                          <button
                            type="button"
                            onClick={() => {
                              onJumpToPage(f.pageIndex);
                              onClose();
                            }}
                            className="k-btn px-2.5 py-1 rounded-lg text-[11px] flex items-center gap-1"
                          >
                            <ArrowRight className="w-3 h-3" />
                            {isFr ? `Aller page ${f.pageNumber}` : `Go to page ${f.pageNumber}`}
                          </button>

                          {f.targetLine && (
                            <button
                              type="button"
                              onClick={() => {
                                onHighlightFindingOnPdf(f);
                                onClose();
                              }}
                              className="k-btn px-2.5 py-1 rounded-lg text-[11px] flex items-center gap-1"
                            >
                              <Highlighter className="w-3 h-3" />
                              {isFr ? 'Surligner sur la page' : 'Highlight on page'}
                            </button>
                          )}

                          {f.targetLine && (
                            <button
                              type="button"
                              onClick={() => {
                                onApplyFindingFixOnPdf(f);
                                onClose();
                              }}
                              className="k-btn-accent px-2.5 py-1 rounded-lg text-[11px] font-medium flex items-center gap-1"
                            >
                              <Edit3 className="w-3 h-3" />
                              {f.suggestedReplacement
                                ? isFr
                                  ? 'Appliquer la correction en 1 clic'
                                  : 'Apply 1-click fix'
                                : isFr
                                ? 'Éditer cette ligne sur le PDF'
                                : 'Edit this line on PDF'}
                            </button>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              )}
            </div>
          ) : activeTab === 'summary' ? (
            <div className="space-y-4">
              <div
                className="rounded-xl p-4 border space-y-2.5"
                style={{ background: 'var(--k-surface)', borderColor: 'var(--k-border)' }}
              >
                <h3 className="text-xs font-semibold uppercase tracking-wider" style={{ color: 'var(--k-fg-muted)' }}>
                  {isFr ? 'Points directeurs extraits du document' : 'Key Document Takeaways'}
                </h3>
                {report.executivePoints.length === 0 ? (
                  <p className="text-xs" style={{ color: 'var(--k-fg-muted)' }}>
                    {isFr ? 'Aucun titre structurant détecté.' : 'No structured headings detected.'}
                  </p>
                ) : (
                  <ul className="space-y-1.5 text-xs">
                    {report.executivePoints.map((pt, idx) => (
                      <li key={idx} className="flex items-start gap-2">
                        <span style={{ color: 'var(--k-accent)' }}>•</span>
                        <span>{pt}</span>
                      </li>
                    ))}
                  </ul>
                )}
              </div>

              <div className="grid grid-cols-1 md:grid-cols-3 gap-3">
                <div
                  className="rounded-xl p-3.5 border space-y-2"
                  style={{ background: 'var(--k-surface)', borderColor: 'var(--k-border)' }}
                >
                  <div className="text-[11px] font-semibold" style={{ color: 'var(--k-fg-muted)' }}>
                    {isFr ? 'Montants financiers repérés' : 'Detected Amounts'}
                  </div>
                  {report.keyAmounts.length === 0 ? (
                    <div className="text-xs" style={{ color: 'var(--k-fg-subtle)' }}>—</div>
                  ) : (
                    <div className="flex flex-wrap gap-1.5">
                      {report.keyAmounts.map((a) => (
                        <span
                          key={a}
                          className="rounded-md px-2 py-0.5 text-[11px] font-mono border"
                          style={{
                            background: 'var(--k-bg-elevated)',
                            borderColor: 'var(--k-border)',
                          }}
                        >
                          {a}
                        </span>
                      ))}
                    </div>
                  )}
                </div>

                <div
                  className="rounded-xl p-3.5 border space-y-2"
                  style={{ background: 'var(--k-surface)', borderColor: 'var(--k-border)' }}
                >
                  <div className="text-[11px] font-semibold" style={{ color: 'var(--k-fg-muted)' }}>
                    {isFr ? 'Dates clés mentionnées' : 'Key Dates'}
                  </div>
                  {report.keyDates.length === 0 ? (
                    <div className="text-xs" style={{ color: 'var(--k-fg-subtle)' }}>—</div>
                  ) : (
                    <div className="flex flex-wrap gap-1.5">
                      {report.keyDates.map((d) => (
                        <span
                          key={d}
                          className="rounded-md px-2 py-0.5 text-[11px] border"
                          style={{
                            background: 'var(--k-bg-elevated)',
                            borderColor: 'var(--k-border)',
                          }}
                        >
                          {d}
                        </span>
                      ))}
                    </div>
                  )}
                </div>

                <div
                  className="rounded-xl p-3.5 border space-y-2"
                  style={{ background: 'var(--k-surface)', borderColor: 'var(--k-border)' }}
                >
                  <div className="text-[11px] font-semibold" style={{ color: 'var(--k-fg-muted)' }}>
                    {isFr ? 'Entités & Contacts' : 'Entities & Contacts'}
                  </div>
                  {report.keyEntities.length === 0 ? (
                    <div className="text-xs" style={{ color: 'var(--k-fg-subtle)' }}>—</div>
                  ) : (
                    <div className="flex flex-wrap gap-1.5">
                      {report.keyEntities.map((ent) => (
                        <span
                          key={ent}
                          className="rounded-md px-2 py-0.5 text-[11px] border truncate max-w-full"
                          style={{
                            background: 'var(--k-bg-elevated)',
                            borderColor: 'var(--k-border)',
                          }}
                        >
                          {ent}
                        </span>
                      ))}
                    </div>
                  )}
                </div>
              </div>
            </div>
          ) : (
            /* Tab 3: Local LLM Connector (127.0.0.1 Ollama / LM Studio) */
            <div className="space-y-4">
              {!llmInfo.available ? (
                <div
                  className="rounded-xl p-5 border space-y-3"
                  style={{ background: 'var(--k-surface)', borderColor: 'var(--k-border)' }}
                >
                  <div className="flex items-center justify-between">
                    <div className="text-xs font-semibold">
                      {isFr
                        ? 'Connecteur Modèle IA Local (Ollama / LM Studio sur 127.0.0.1)'
                        : 'Local LLM Connector (127.0.0.1 Ollama / LM Studio)'}
                    </div>
                    <button
                      type="button"
                      onClick={refreshLlmDetection}
                      className="k-btn px-2.5 py-1 rounded-lg text-[11px] flex items-center gap-1"
                    >
                      <RefreshCw className="w-3 h-3" />
                      {isFr ? 'Tester la connexion locale' : 'Check localhost'}
                    </button>
                  </div>
                  <p className="text-xs leading-relaxed" style={{ color: 'var(--k-fg-muted)' }}>
                    {isFr
                      ? 'L’audit déterministe intégré (onglets Fact-Check & Synthèse) fonctionne déjà sans aucun moteur externe. Si vous lancez Ollama (port 11434) ou LM Studio (port 1234) sur votre PC, vous pouvez en plus dialoguer avec un modèle IA local sur ce PDF en 100 % hors-cloud.'
                      : 'Built-in deterministic fact-checking & synthesis already run natively. Start Ollama (:11434) or LM Studio (:1234) locally to unlock free-form local LLM Q&A and rewrites.'}
                  </p>
                </div>
              ) : (
                <div className="space-y-3">
                  <div className="flex items-center justify-between gap-2 flex-wrap">
                    <div className="text-xs flex items-center gap-2">
                      <span className="w-2 h-2 rounded-full bg-emerald-400" />
                      <span className="font-medium">
                        {llmInfo.provider === 'ollama' ? 'Ollama Local' : 'LM Studio Local'}
                      </span>
                    </div>
                    <KaonaSelect
                      value={selectedModel}
                      onChange={(e) => setSelectedModel(e.target.value)}
                      className="k-input rounded-lg px-2.5 py-1 text-xs"
                    >
                      {llmInfo.models.map((m) => (
                        <option key={m} value={m}>
                          {m}
                        </option>
                      ))}
                    </KaonaSelect>
                  </div>

                  {/* Quick One-Click Prompts */}
                  <div className="flex flex-wrap gap-1.5">
                    {(isFr
                      ? [
                          'Fais une synthèse critique en 5 points et signale toute incohérence ou piège.',
                          'Vérifie tous les chiffres, dates et engagements réciproques de ce document.',
                          'Suggère des reformulations plus claires et protectrices pour les passages flous.',
                        ]
                      : [
                          'Give a 5-bullet executive summary and flag any inconsistency or risk.',
                          'Fact-check all numbers, dates, and obligations in this PDF.',
                          'Suggest clearer, safer rewrites for ambiguous clauses.',
                        ]
                    ).map((preset) => (
                      <button
                        key={preset}
                        type="button"
                        disabled={isLlmThinking}
                        onClick={() => {
                          setLlmPrompt(preset);
                          askLocalLlm(preset);
                        }}
                        className="k-btn px-2.5 py-1.5 rounded-lg text-[11px] text-start"
                      >
                        {preset}
                      </button>
                    ))}
                  </div>

                  <div className="flex gap-2">
                    <input
                      type="text"
                      value={llmPrompt}
                      onChange={(e) => setLlmPrompt(e.target.value)}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' && !isLlmThinking) {
                          e.preventDefault();
                          askLocalLlm();
                        }
                      }}
                      placeholder={
                        isFr
                          ? 'Posez une question sur le PDF ou demandez une vérification…'
                          : 'Ask anything about this PDF…'
                      }
                      className="k-input flex-1 rounded-xl px-3 py-2 text-xs"
                    />
                    <button
                      type="button"
                      disabled={isLlmThinking || !llmPrompt.trim()}
                      onClick={() => askLocalLlm()}
                      className="k-btn-accent px-4 py-2 rounded-xl text-xs font-medium flex items-center gap-1.5 disabled:opacity-45"
                    >
                      {isLlmThinking ? (
                        <Loader2 className="w-3.5 h-3.5 animate-spin" />
                      ) : (
                        <Send className="w-3.5 h-3.5" />
                      )}
                      {isFr ? 'Analyser' : 'Ask'}
                    </button>
                  </div>

                  {llmError && (
                    <div className="text-xs text-rose-400">{llmError}</div>
                  )}

                  {llmResponse && (
                    <div
                      className="rounded-xl p-4 border text-xs whitespace-pre-wrap leading-relaxed"
                      style={{
                        background: 'var(--k-surface)',
                        borderColor: 'var(--k-border)',
                      }}
                    >
                      {llmResponse}
                    </div>
                  )}
                </div>
              )}
            </div>
          )}
        </div>
      </div>
    </div>
  );
};
