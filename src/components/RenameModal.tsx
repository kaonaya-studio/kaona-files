import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { AlertCircle, ArrowDown, ArrowRight, ArrowUp, File as FileIcon, Folder, Loader2, PenLine, Trash2, X } from 'lucide-react';
import { useI18n } from '../i18n/I18nContext';
import { RENAME_PROBLEM_KEY, renameString, type RenameStringKey } from '../i18n/renameStrings';
import type { AudioTagField, LibraryEntry } from '../types/pdf';
import { TAGGABLE_EXT } from '../utils/audioTagModel';
import {
  TEMPLATE_TOKENS,
  applyRules,
  newRule,
  rulesNeedTags,
  type ExtensionMode,
  type RenameRule,
  type RenameRuleKind,
  type RenameSource,
} from '../utils/renameModel';

interface RenameModalProps {
  /** Items to rename, in the explorer's order (numbering follows it). */
  entries: LibraryEntry[];
  /** Names already in the shown folder(s), to flag collisions before asking Electron. */
  existingByDir?: Map<string, string[]>;
  onClose: () => void;
  /** Called after a successful batch with the number of renamed items. */
  onRenamed: (count: number) => void;
  showToast?: (message: string) => void;
}

const PREFS_KEY = 'kaona:rename:rules';

function loadPrefs(): { rules: RenameRule[]; ext: ExtensionMode } {
  try {
    const raw = JSON.parse(localStorage.getItem(PREFS_KEY) || '{}');
    if (Array.isArray(raw.rules)) return { rules: raw.rules, ext: raw.ext || 'keep' };
  } catch {
    // Blocked or corrupt storage: start empty.
  }
  return { rules: [], ext: 'keep' };
}

function savePrefs(rules: RenameRule[], ext: ExtensionMode) {
  try {
    localStorage.setItem(PREFS_KEY, JSON.stringify({ rules, ext }));
  } catch {
    // Preferences are a convenience only.
  }
}

const RULE_KINDS: Array<{ kind: RenameRuleKind; label: RenameStringKey }> = [
  { kind: 'template', label: 'rTemplate' },
  { kind: 'replace', label: 'rReplace' },
  { kind: 'insert', label: 'rInsert' },
  { kind: 'remove', label: 'rRemove' },
  { kind: 'case', label: 'rCase' },
  { kind: 'number', label: 'rNumber' },
  { kind: 'clean', label: 'rClean' },
];

const inputCls =
  'w-full h-8 rounded-lg bg-black/30 border border-white/10 px-2.5 text-xs text-white placeholder:text-white/30 focus:outline-none focus:border-[var(--k-accent)]/50';
const selectCls = `${inputCls} pr-6`;

export const RenameModal: React.FC<RenameModalProps> = ({ entries, existingByDir, onClose, onRenamed, showToast }) => {
  const { language } = useI18n();
  const R = useCallback(
    (key: RenameStringKey, vars?: Record<string, string | number>) => renameString(language, key, vars),
    [language]
  );
  const api = window.kaonaDesktop?.library;
  const initial = useMemo(loadPrefs, []);
  const [rules, setRules] = useState<RenameRule[]>(initial.rules);
  const [ext, setExt] = useState<ExtensionMode>(initial.ext);
  const [tags, setTags] = useState<Record<string, Partial<Record<AudioTagField, string>>> | null>(null);
  const [loadingTags, setLoadingTags] = useState(false);
  const [serverProblems, setServerProblems] = useState<Record<string, string>>({});
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => savePrefs(rules, ext), [rules, ext]);
  useEffect(() => setServerProblems({}), [rules, ext]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape' && !busy) onClose();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, busy]);

  // Audio tags are read only when a pattern uses them.
  const needsTags = rulesNeedTags(rules);
  useEffect(() => {
    const tagsApi = window.kaonaDesktop?.tags;
    if (!needsTags || tags || loadingTags || !tagsApi) return;
    const audio = entries.filter((e) => !e.isDirectory && TAGGABLE_EXT.has(e.ext)).map((e) => e.path);
    setLoadingTags(true);
    tagsApi
      .read(audio)
      .then((infos) => {
        const map: Record<string, Partial<Record<AudioTagField, string>>> = {};
        for (const info of infos) if (info.ok && info.fields) map[info.path] = info.fields;
        setTags(map);
      })
      .finally(() => setLoadingTags(false));
  }, [needsTags, tags, loadingTags, entries]);

  const sources = useMemo<RenameSource[]>(
    () =>
      entries.map((e) => ({
        path: e.path,
        name: e.name,
        isDirectory: e.isDirectory,
        modified: e.modified,
        tags: tags?.[e.path],
      })),
    [entries, tags]
  );
  const previews = useMemo(() => applyRules(sources, rules, ext, existingByDir), [sources, rules, ext, existingByDir]);
  const changed = previews.filter((p) => p.changed);
  const problems = previews.filter((p) => p.changed && (p.problem || serverProblems[p.path]));
  const canApply = changed.length > 0 && problems.length === 0 && !busy && !(needsTags && !tags);

  const updateRule = (id: string, patch: Partial<RenameRule>) =>
    setRules((rs) => rs.map((r) => (r.id === id ? ({ ...r, ...patch } as RenameRule) : r)));
  const moveRule = (index: number, delta: number) =>
    setRules((rs) => {
      const next = [...rs];
      const target = index + delta;
      if (target < 0 || target >= next.length) return rs;
      [next[index], next[target]] = [next[target], next[index]];
      return next;
    });

  const problemText = (code?: string) => (code ? R(RENAME_PROBLEM_KEY[code] || 'generic') : '');

  const apply = async () => {
    if (!api || !canApply) return;
    setBusy(true);
    setProgress({ done: 0, total: changed.length });
    const unsub = api.onRenameProgress((p) => setProgress(p));
    try {
      const res = await api.rename(changed.map((p) => ({ path: p.path, newName: p.newName })));
      if (res.canceled) return;
      if (res.conflicts?.length) {
        const map: Record<string, string> = {};
        for (const c of res.conflicts) map[c.path] = c.error;
        setServerProblems(map);
        return;
      }
      if (!res.ok) {
        const stuck = res.rollbackFailed?.map((r) => r.from).join(', ');
        showToast?.(stuck ? R('rollbackFailed', { list: stuck }) : R('failed'));
        if (stuck) onRenamed(0);
        return;
      }
      const count = res.renamed?.length || 0;
      showToast?.(R('renamed', { count }));
      onRenamed(count);
      onClose();
    } finally {
      unsub();
      setProgress(null);
      setBusy(false);
    }
  };

  if (!api) return null;

  const ruleCard = (rule: RenameRule, index: number) => {
    const label = RULE_KINDS.find((k) => k.kind === rule.kind)?.label || 'rTemplate';
    return (
      <div key={rule.id} className="rounded-xl border border-white/10 bg-white/[0.02] p-2.5 space-y-2" data-rule={rule.kind}>
        <div className="flex items-center gap-1">
          <span className="text-[11px] font-semibold text-white/80 flex-1 truncate">
            {index + 1}. {R(label)}
          </span>
          <button type="button" className="k-btn k-btn k-btn--icon--ghost p-1" onClick={() => moveRule(index, -1)} disabled={index === 0} title={R('moveUp')} aria-label={R('moveUp')}>
            <ArrowUp className="h-3 w-3" />
          </button>
          <button type="button" className="k-btn k-btn k-btn--icon--ghost p-1" onClick={() => moveRule(index, 1)} disabled={index === rules.length - 1} title={R('moveDown')} aria-label={R('moveDown')}>
            <ArrowDown className="h-3 w-3" />
          </button>
          <button type="button" className="k-btn k-btn k-btn--icon--ghost p-1" onClick={() => setRules((rs) => rs.filter((r) => r.id !== rule.id))} title={R('removeRule')} aria-label={R('removeRule')}>
            <Trash2 className="h-3 w-3" />
          </button>
        </div>

        {rule.kind === 'template' && (
          <>
            <input value={rule.template} onChange={(e) => updateRule(rule.id, { template: e.target.value })} aria-label={R('template')} className={`${inputCls} font-mono`} />
            <div className="text-[10px] text-white/40">{R('tokensHelp')}</div>
            <div className="flex flex-wrap gap-1">
              {TEMPLATE_TOKENS.map((t) => (
                <button
                  key={t}
                  type="button"
                  onClick={() => updateRule(rule.id, { template: rule.template + t })}
                  className="px-1.5 py-0.5 rounded bg-white/[0.06] hover:bg-white/[0.12] text-[10px] font-mono text-white/70"
                >
                  {t}
                </button>
              ))}
            </div>
          </>
        )}

        {rule.kind === 'replace' && (
          <>
            <input value={rule.find} onChange={(e) => updateRule(rule.id, { find: e.target.value })} placeholder={R('find')} aria-label={R('find')} className={inputCls} />
            <input value={rule.replace} onChange={(e) => updateRule(rule.id, { replace: e.target.value })} placeholder={R('replaceWith')} aria-label={R('replaceWith')} className={inputCls} />
            <div className="flex flex-wrap gap-x-3 gap-y-1 text-[11px] text-white/65">
              <label className="flex items-center gap-1.5">
                <input type="checkbox" checked={rule.regex} onChange={(e) => updateRule(rule.id, { regex: e.target.checked })} />
                {R('regex')}
              </label>
              <label className="flex items-center gap-1.5">
                <input type="checkbox" checked={rule.matchCase} onChange={(e) => updateRule(rule.id, { matchCase: e.target.checked })} />
                {R('matchCase')}
              </label>
            </div>
          </>
        )}

        {rule.kind === 'insert' && (
          <>
            <input value={rule.text} onChange={(e) => updateRule(rule.id, { text: e.target.value })} placeholder={R('text')} aria-label={R('text')} className={inputCls} />
            <div className="flex gap-1.5">
              <select value={rule.where} onChange={(e) => updateRule(rule.id, { where: e.target.value as 'start' | 'end' | 'after' })} className={selectCls}>
                <option value="start">{R('atStart')}</option>
                <option value="end">{R('atEnd')}</option>
                <option value="after">{R('after')}</option>
              </select>
              {rule.where === 'after' && (
                <input type="number" min={0} value={rule.index} onChange={(e) => updateRule(rule.id, { index: Number(e.target.value) })} className={`${inputCls} w-[72px]`} aria-label={R('count')} />
              )}
            </div>
          </>
        )}

        {rule.kind === 'remove' && (
          <div className="flex gap-1.5">
            <select value={rule.from} onChange={(e) => updateRule(rule.id, { from: e.target.value as 'start' | 'end' })} className={selectCls}>
              <option value="start">{R('fromStart')}</option>
              <option value="end">{R('fromEnd')}</option>
            </select>
            <input type="number" min={0} value={rule.count} onChange={(e) => updateRule(rule.id, { count: Number(e.target.value) })} className={`${inputCls} w-[72px]`} aria-label={R('count')} title={R('count')} />
          </div>
        )}

        {rule.kind === 'case' && (
          <select value={rule.mode} onChange={(e) => updateRule(rule.id, { mode: e.target.value as 'lower' | 'upper' | 'title' | 'sentence' })} className={selectCls}>
            <option value="title">{R('titleC')}</option>
            <option value="sentence">{R('sentence')}</option>
            <option value="lower">{R('lower')}</option>
            <option value="upper">{R('upper')}</option>
          </select>
        )}

        {rule.kind === 'number' && (
          <>
            <div className="grid grid-cols-3 gap-1.5">
              {(['start', 'step', 'digits'] as const).map((k) => {
                const field = k === 'digits' ? 'pad' : k;
                return (
                  <label key={k} className="block">
                    <span className="text-[10px] text-white/45">{R(k)}</span>
                    <input
                      type="number"
                      min={k === 'digits' ? 0 : undefined}
                      max={k === 'digits' ? 10 : undefined}
                      value={rule[field]}
                      onChange={(e) => updateRule(rule.id, { [field]: Number(e.target.value) } as Partial<RenameRule>)}
                      className={inputCls}
                    />
                  </label>
                );
              })}
            </div>
            <div className="flex gap-1.5">
              <select value={rule.where} onChange={(e) => updateRule(rule.id, { where: e.target.value as 'start' | 'end' })} className={selectCls}>
                <option value="start">{R('atStart')}</option>
                <option value="end">{R('atEnd')}</option>
              </select>
              <input value={rule.separator} onChange={(e) => updateRule(rule.id, { separator: e.target.value })} placeholder={R('separator')} title={R('separator')} aria-label={R('separator')} className={`${inputCls} w-[80px] font-mono`} />
            </div>
            <label className="flex items-center gap-1.5 text-[11px] text-white/65">
              <input type="checkbox" checked={rule.perFolder} onChange={(e) => updateRule(rule.id, { perFolder: e.target.checked })} />
              {R('perFolder')}
            </label>
          </>
        )}

        {rule.kind === 'clean' && (
          <div className="grid grid-cols-1 gap-1 text-[11px] text-white/65">
            {(
              [
                ['trim', 'trim'],
                ['collapseSpaces', 'collapse'],
                ['underscores', 'underscores'],
                ['accents', 'accents'],
              ] as const
            ).map(([field, label]) => (
              <label key={field} className="flex items-center gap-1.5">
                <input type="checkbox" checked={rule[field]} onChange={(e) => updateRule(rule.id, { [field]: e.target.checked } as Partial<RenameRule>)} />
                {R(label)}
              </label>
            ))}
          </div>
        )}
      </div>
    );
  };

  return createPortal(
    <div className="fixed inset-0 z-[120] bg-black/70 backdrop-blur-sm flex items-center justify-center p-6" role="dialog" aria-modal="true" aria-label={R('title')}>
      <div className="k-glass w-full max-w-[1180px] h-[min(820px,92vh)] rounded-2xl border border-white/10 bg-[#0d1018] flex flex-col overflow-hidden">
        <div className="flex items-center gap-3 px-5 py-3 border-b border-white/8">
          <PenLine className="h-4 w-4 text-[var(--k-accent)]" />
          <div className="text-sm font-semibold text-white">{R('title')}</div>
          <div className="text-xs text-white/45">{R('items', { count: entries.length })}</div>
          <button type="button" onClick={onClose} disabled={busy} className="ml-auto k-btn k-btn k-btn--icon--ghost p-1.5" aria-label={R('close')} title={R('close')}>
            <X className="h-4 w-4" />
          </button>
        </div>

        <div className="flex-1 min-h-0 flex">
          {/* Preview */}
          <div className="flex-1 min-w-0 overflow-auto">
            <table className="w-full text-xs">
              <thead className="sticky top-0 bg-[#0d1018] text-white/45 text-start">
                <tr className="border-b border-white/8">
                  <th className="px-3 py-1.5 font-medium w-1/2">{R('colOld')}</th>
                  <th className="w-4" />
                  <th className="px-3 py-1.5 font-medium w-1/2">{R('colNew')}</th>
                </tr>
              </thead>
              <tbody>
                {previews.map((p, i) => {
                  const problem = p.problem || serverProblems[p.path];
                  const Icon = entries[i]?.isDirectory ? Folder : FileIcon;
                  return (
                    <tr key={p.path} className="border-b border-white/[0.04]" title={p.path}>
                      <td className="px-3 py-1.5 max-w-0">
                        <span className="flex items-center gap-1.5 min-w-0">
                          <Icon className="h-3.5 w-3.5 text-white/40 shrink-0" />
                          <span className="truncate text-white/70">{p.oldName}</span>
                        </span>
                      </td>
                      <td className="text-white/25">{p.changed && <ArrowRight className="h-3 w-3" />}</td>
                      <td className="px-3 py-1.5 max-w-0">
                        <span className="flex items-center gap-1.5 min-w-0">
                          {problem && <AlertCircle className="h-3.5 w-3.5 text-amber-300 shrink-0" />}
                          <span className={`truncate ${problem ? 'text-amber-200' : p.changed ? 'text-[var(--k-accent)]' : 'text-white/35'}`}>{p.newName}</span>
                        </span>
                        {problem && <div className="text-[10px] text-amber-200/80 pl-5 truncate">{problemText(problem)}</div>}
                      </td>
                    </tr>
                  );
                })}
              </tbody>
            </table>
          </div>

          {/* Rules */}
          <aside className="w-[340px] shrink-0 border-l border-white/8 overflow-y-auto p-4 space-y-3">
            <div className="flex items-center gap-2">
              <div className="text-[11px] uppercase tracking-wider text-white/40 flex-1">{R('rules')}</div>
              {rules.length > 0 && (
                <button type="button" className="text-[11px] text-white/45 hover:text-white" onClick={() => setRules([])}>
                  {R('reset')}
                </button>
              )}
            </div>
            {rules.length === 0 && <div className="text-xs text-white/40">{R('noRules')}</div>}
            {rules.map(ruleCard)}
            <select
              value=""
              onChange={(e) => {
                const kind = e.target.value as RenameRuleKind;
                if (kind) setRules((rs) => [...rs, newRule(kind)]);
              }}
              className={selectCls}
              aria-label={R('addRule')}
            >
              <option value="">{R('addRule')}</option>
              {RULE_KINDS.map((k) => (
                <option key={k.kind} value={k.kind}>
                  {R(k.label)}
                </option>
              ))}
            </select>
            <label className="block pt-1">
              <span className="text-[11px] text-white/45">{R('extension')}</span>
              <select value={ext} onChange={(e) => setExt(e.target.value as ExtensionMode)} className={selectCls}>
                <option value="keep">{R('extKeep')}</option>
                <option value="lower">{R('lower')}</option>
                <option value="upper">{R('upper')}</option>
              </select>
            </label>
          </aside>
        </div>

        <div className="flex items-center gap-3 px-5 py-3 border-t border-white/8 text-xs">
          {progress ? (
            <span className="text-white/60 flex items-center gap-2"><Loader2 className="h-3.5 w-3.5 animate-spin" />{R('renaming', progress)}</span>
          ) : loadingTags ? (
            <span className="text-white/60 flex items-center gap-2"><Loader2 className="h-3.5 w-3.5 animate-spin" />{R('readingTags')}</span>
          ) : (
            <span className="text-white/45">
              {R('changes', { count: changed.length })}
              {problems.length > 0 && <span className="text-amber-200/90"> · {R('problems', { count: problems.length })}</span>}
            </span>
          )}
          <button type="button" className="ml-auto k-btn k-btn--primary py-2 px-4 text-xs" onClick={apply} disabled={!canApply}>
            <PenLine className="h-3.5 w-3.5" />
            {R('apply', { count: changed.length })}
          </button>
        </div>
      </div>
    </div>,
    document.body
  );
};
