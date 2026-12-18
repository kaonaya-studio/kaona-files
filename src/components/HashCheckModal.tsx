import React, { useCallback, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Copy, Fingerprint, Loader2, X } from 'lucide-react';
import { useI18n } from '../i18n/I18nContext';
import type { AppLanguageCode } from '../i18n/translations';
import { formatBytes } from '../utils/libraryModel';
import { HashCompare } from './HashCompare';

const EN = {
  button: 'Fingerprint',
  title: 'File fingerprint (SHA-256)',
  computing: 'Computing the fingerprint… {done} / {total}',
  fingerprint: 'SHA-256 fingerprint',
  copy: 'Copy',
  copied: 'Fingerprint copied',
  privacy: 'The fingerprint is computed and compared on this computer. Nothing is sent.',
  failed: 'Could not read the file',
  close: 'Close',
};
type Key = keyof typeof EN;
const T: Partial<Record<AppLanguageCode, typeof EN>> = {
  fr: { button: 'Empreinte', title: 'Empreinte du fichier (SHA-256)', computing: 'Calcul de l’empreinte… {done} / {total}', fingerprint: 'Empreinte SHA-256', copy: 'Copier', copied: 'Empreinte copiée', privacy: 'L’empreinte est calculée et comparée sur cet ordinateur. Rien n’est envoyé.', failed: 'Lecture du fichier impossible', close: 'Fermer' },
  es: { button: 'Huella', title: 'Huella del archivo (SHA-256)', computing: 'Calculando la huella… {done} / {total}', fingerprint: 'Huella SHA-256', copy: 'Copiar', copied: 'Huella copiada', privacy: 'La huella se calcula y se compara en este ordenador. No se envía nada.', failed: 'No se pudo leer el archivo', close: 'Cerrar' },
  de: { button: 'Fingerabdruck', title: 'Fingerabdruck der Datei (SHA-256)', computing: 'Fingerabdruck wird berechnet… {done} / {total}', fingerprint: 'SHA-256-Fingerabdruck', copy: 'Kopieren', copied: 'Fingerabdruck kopiert', privacy: 'Der Fingerabdruck wird auf diesem Computer berechnet und verglichen. Nichts wird gesendet.', failed: 'Datei nicht lesbar', close: 'Schließen' },
  it: { button: 'Impronta', title: 'Impronta del file (SHA-256)', computing: 'Calcolo dell’impronta… {done} / {total}', fingerprint: 'Impronta SHA-256', copy: 'Copia', copied: 'Impronta copiata', privacy: 'L’impronta viene calcolata e confrontata su questo computer. Non viene inviato nulla.', failed: 'Impossibile leggere il file', close: 'Chiudi' },
  pt: { button: 'Impressão', title: 'Impressão do ficheiro (SHA-256)', computing: 'A calcular a impressão… {done} / {total}', fingerprint: 'Impressão SHA-256', copy: 'Copiar', copied: 'Impressão copiada', privacy: 'A impressão é calculada e comparada neste computador. Nada é enviado.', failed: 'Não foi possível ler o ficheiro', close: 'Fechar' },
  nl: { button: 'Vingerafdruk', title: 'Vingerafdruk van het bestand (SHA-256)', computing: 'Vingerafdruk berekenen… {done} / {total}', fingerprint: 'SHA-256-vingerafdruk', copy: 'Kopiëren', copied: 'Vingerafdruk gekopieerd', privacy: 'De vingerafdruk wordt op deze computer berekend en vergeleken. Er wordt niets verzonden.', failed: 'Bestand niet leesbaar', close: 'Sluiten' },
  pl: { button: 'Skrót', title: 'Skrót pliku (SHA-256)', computing: 'Obliczanie skrótu… {done} / {total}', fingerprint: 'Skrót SHA-256', copy: 'Kopiuj', copied: 'Skopiowano skrót', privacy: 'Skrót jest obliczany i porównywany na tym komputerze. Nic nie jest wysyłane.', failed: 'Nie można odczytać pliku', close: 'Zamknij' },
  tr: { button: 'Parmak izi', title: 'Dosya parmak izi (SHA-256)', computing: 'Parmak izi hesaplanıyor… {done} / {total}', fingerprint: 'SHA-256 parmak izi', copy: 'Kopyala', copied: 'Parmak izi kopyalandı', privacy: 'Parmak izi bu bilgisayarda hesaplanır ve karşılaştırılır. Hiçbir şey gönderilmez.', failed: 'Dosya okunamadı', close: 'Kapat' },
  ru: { button: 'Отпечаток', title: 'Отпечаток файла (SHA-256)', computing: 'Вычисление отпечатка… {done} / {total}', fingerprint: 'Отпечаток SHA-256', copy: 'Копировать', copied: 'Отпечаток скопирован', privacy: 'Отпечаток вычисляется и сравнивается на этом компьютере. Ничего не отправляется.', failed: 'Не удалось прочитать файл', close: 'Закрыть' },
  ar: { button: 'البصمة', title: 'بصمة الملف (SHA-256)', computing: 'جارٍ حساب البصمة… {done} / {total}', fingerprint: 'بصمة SHA-256', copy: 'نسخ', copied: 'نُسخت البصمة', privacy: 'تُحسب البصمة وتُقارن على هذا الحاسوب. لا يُرسل أي شيء.', failed: 'تعذرت قراءة الملف', close: 'إغلاق' },
  sv: { button: 'Fingeravtryck', title: 'Filens fingeravtryck (SHA-256)', computing: 'Beräknar fingeravtryck… {done} / {total}', fingerprint: 'SHA-256-fingeravtryck', copy: 'Kopiera', copied: 'Fingeravtryck kopierat', privacy: 'Fingeravtrycket beräknas och jämförs på den här datorn. Inget skickas.', failed: 'Filen kunde inte läsas', close: 'Stäng' },
  ja: { button: 'フィンガープリント', title: 'ファイルのフィンガープリント（SHA-256）', computing: 'フィンガープリントを計算中… {done} / {total}', fingerprint: 'SHA-256 フィンガープリント', copy: 'コピー', copied: 'フィンガープリントをコピーしました', privacy: 'フィンガープリントはこのコンピューターで計算・比較されます。何も送信されません。', failed: 'ファイルを読み取れません', close: '閉じる' },
  ko: { button: '지문', title: '파일 지문(SHA-256)', computing: '지문 계산 중… {done} / {total}', fingerprint: 'SHA-256 지문', copy: '복사', copied: '지문을 복사했습니다', privacy: '지문은 이 컴퓨터에서 계산하고 비교합니다. 아무것도 전송되지 않습니다.', failed: '파일을 읽을 수 없음', close: '닫기' },
  zh: { button: '指纹', title: '文件指纹（SHA-256）', computing: '正在计算指纹… {done} / {total}', fingerprint: 'SHA-256 指纹', copy: '复制', copied: '已复制指纹', privacy: '指纹在这台电脑上计算和比对，不会发送任何内容。', failed: '无法读取文件', close: '关闭' },
};

export function hashString(lang: AppLanguageCode, key: Key, vars?: Record<string, string | number>): string {
  const raw = (T[lang] ?? EN)[key] ?? EN[key];
  return vars ? raw.replace(/\{(\w+)\}/g, (_m, n: string) => String(vars[n] ?? '')) : raw;
}

interface Props {
  filePath: string;
  onClose: () => void;
  showToast?: (m: string) => void;
}

/** SHA-256 of one file, computed here and compared with an expected value: nothing leaves the computer. */
export const HashCheckModal: React.FC<Props> = ({ filePath, onClose, showToast }) => {
  const { language } = useI18n();
  const H = useCallback((k: Key, v?: Record<string, string | number>) => hashString(language, k, v), [language]);
  const api = window.kaonaDesktop?.library;
  const [progress, setProgress] = useState<{ done: number; total: number } | null>(null);
  const [sha, setSha] = useState<string | null>(null);
  const [error, setError] = useState(false);

  useEffect(() => {
    if (!api) return;
    const off = api.onHashProgress(setProgress);
    api.hashFile(filePath).then((r) => {
      off();
      if (r.ok && r.sha256) setSha(r.sha256);
      else setError(true);
    });
    return off;
  }, [api, filePath]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);

  if (!api) return null;
  const name = filePath.split(/[\\/]/).pop();
  return createPortal(
    <div className="fixed inset-0 z-[120] bg-black/70 backdrop-blur-sm flex items-center justify-center p-6" role="dialog" aria-modal="true" aria-label={H('title')}>
      <div className="k-glass w-full max-w-[560px] rounded-2xl border border-white/10 bg-[#0d1018] overflow-hidden">
        <div className="flex items-center gap-3 px-5 py-3 border-b border-white/8">
          <Fingerprint className="h-4 w-4 text-[var(--k-accent)]" />
          <div className="text-sm font-semibold text-white truncate">{H('title')}</div>
          <button type="button" onClick={onClose} className="ml-auto k-btn k-btn k-btn--icon--ghost p-1.5" aria-label={H('close')} title={H('close')}>
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="p-5 space-y-3 text-xs">
          <div className="text-white/80 truncate" title={filePath}>{name}</div>
          {error ? (
            <div className="text-amber-200/90">{H('failed')}</div>
          ) : !sha ? (
            <div className="text-white/60 flex items-center gap-2">
              <Loader2 className="h-3.5 w-3.5 animate-spin" />
              {H('computing', { done: formatBytes(progress?.done || 0), total: formatBytes(progress?.total || 0) })}
            </div>
          ) : (
            <>
              <div className="text-[11px] text-white/45">{H('fingerprint')}</div>
              <div className="flex items-center gap-2">
                <code className="flex-1 break-all rounded-lg bg-black/40 border border-white/10 px-2.5 py-1.5 text-[11px] text-white/85" data-testid="sha256">{sha}</code>
                <button
                  type="button"
                  className="k-btn k-btn k-btn--icon--ghost p-1.5"
                  onClick={() => navigator.clipboard.writeText(sha).then(() => showToast?.(H('copied')))}
                  title={H('copy')}
                  aria-label={H('copy')}
                >
                  <Copy className="h-3.5 w-3.5" />
                </button>
              </div>
              <HashCompare actual={sha} />
            </>
          )}
          <p className="text-[11px] text-white/45 leading-snug">{H('privacy')}</p>
        </div>
      </div>
    </div>,
    document.body
  );
};
