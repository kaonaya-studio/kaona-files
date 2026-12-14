import React, { useCallback, useEffect, useState } from 'react';
import { createPortal } from 'react-dom';
import { Copy, ExternalLink, Fingerprint, Loader2, X } from 'lucide-react';
import { useI18n } from '../i18n/I18nContext';
import type { AppLanguageCode } from '../i18n/translations';
import { formatBytes } from '../utils/libraryModel';

const EN = {
  button: 'Check online',
  title: 'Check a file online',
  computing: 'Computing the fingerprint… {done} / {total}',
  fingerprint: 'SHA-256 fingerprint',
  copy: 'Copy',
  copied: 'Fingerprint copied',
  openVt: 'Open on VirusTotal',
  openHa: 'Open on Hybrid Analysis',
  privacy: 'Only this fingerprint leaves your computer, in your browser. The file itself is never sent. If the file is already known, the page shows the verdict.',
  failed: 'Could not read the file',
  close: 'Close',
};
type Key = keyof typeof EN;
const T: Partial<Record<AppLanguageCode, typeof EN>> = {
  fr: { button: 'Vérifier en ligne', title: 'Vérifier un fichier en ligne', computing: 'Calcul de l’empreinte… {done} / {total}', fingerprint: 'Empreinte SHA-256', copy: 'Copier', copied: 'Empreinte copiée', openVt: 'Ouvrir sur VirusTotal', openHa: 'Ouvrir sur Hybrid Analysis', privacy: 'Seule cette empreinte quitte votre ordinateur, dans votre navigateur. Le fichier lui-même n’est jamais envoyé. S’il est déjà connu, la page affiche le verdict.', failed: 'Lecture du fichier impossible', close: 'Fermer' },
  es: { button: 'Comprobar en línea', title: 'Comprobar un archivo en línea', computing: 'Calculando la huella… {done} / {total}', fingerprint: 'Huella SHA-256', copy: 'Copiar', copied: 'Huella copiada', openVt: 'Abrir en VirusTotal', openHa: 'Abrir en Hybrid Analysis', privacy: 'Solo esta huella sale de tu ordenador, en tu navegador. El archivo nunca se envía. Si ya es conocido, la página muestra el veredicto.', failed: 'No se pudo leer el archivo', close: 'Cerrar' },
  de: { button: 'Online prüfen', title: 'Datei online prüfen', computing: 'Fingerabdruck wird berechnet… {done} / {total}', fingerprint: 'SHA-256-Fingerabdruck', copy: 'Kopieren', copied: 'Fingerabdruck kopiert', openVt: 'Auf VirusTotal öffnen', openHa: 'Auf Hybrid Analysis öffnen', privacy: 'Nur dieser Fingerabdruck verlässt deinen Computer, in deinem Browser. Die Datei selbst wird nie gesendet. Ist sie bekannt, zeigt die Seite das Ergebnis.', failed: 'Datei nicht lesbar', close: 'Schließen' },
  it: { button: 'Verifica online', title: 'Verifica un file online', computing: 'Calcolo dell’impronta… {done} / {total}', fingerprint: 'Impronta SHA-256', copy: 'Copia', copied: 'Impronta copiata', openVt: 'Apri su VirusTotal', openHa: 'Apri su Hybrid Analysis', privacy: 'Solo questa impronta lascia il computer, nel tuo browser. Il file non viene mai inviato. Se è già noto, la pagina mostra il verdetto.', failed: 'Impossibile leggere il file', close: 'Chiudi' },
  pt: { button: 'Verificar online', title: 'Verificar um ficheiro online', computing: 'A calcular a impressão… {done} / {total}', fingerprint: 'Impressão SHA-256', copy: 'Copiar', copied: 'Impressão copiada', openVt: 'Abrir no VirusTotal', openHa: 'Abrir no Hybrid Analysis', privacy: 'Só esta impressão sai do computador, no seu navegador. O ficheiro nunca é enviado. Se já for conhecido, a página mostra o veredicto.', failed: 'Não foi possível ler o ficheiro', close: 'Fechar' },
  nl: { button: 'Online controleren', title: 'Bestand online controleren', computing: 'Vingerafdruk berekenen… {done} / {total}', fingerprint: 'SHA-256-vingerafdruk', copy: 'Kopiëren', copied: 'Vingerafdruk gekopieerd', openVt: 'Openen op VirusTotal', openHa: 'Openen op Hybrid Analysis', privacy: 'Alleen deze vingerafdruk verlaat je computer, in je browser. Het bestand zelf wordt nooit verzonden. Is het al bekend, dan toont de pagina het oordeel.', failed: 'Bestand niet leesbaar', close: 'Sluiten' },
  pl: { button: 'Sprawdź online', title: 'Sprawdź plik online', computing: 'Obliczanie skrótu… {done} / {total}', fingerprint: 'Skrót SHA-256', copy: 'Kopiuj', copied: 'Skopiowano skrót', openVt: 'Otwórz w VirusTotal', openHa: 'Otwórz w Hybrid Analysis', privacy: 'Tylko ten skrót opuszcza komputer, w przeglądarce. Sam plik nigdy nie jest wysyłany. Jeśli jest znany, strona pokaże werdykt.', failed: 'Nie można odczytać pliku', close: 'Zamknij' },
  tr: { button: 'Çevrimiçi denetle', title: 'Dosyayı çevrimiçi denetle', computing: 'Parmak izi hesaplanıyor… {done} / {total}', fingerprint: 'SHA-256 parmak izi', copy: 'Kopyala', copied: 'Parmak izi kopyalandı', openVt: 'VirusTotal’da aç', openHa: 'Hybrid Analysis’te aç', privacy: 'Bilgisayarınızdan yalnızca bu parmak izi, tarayıcınızda çıkar. Dosyanın kendisi asla gönderilmez. Biliniyorsa sayfa sonucu gösterir.', failed: 'Dosya okunamadı', close: 'Kapat' },
  ru: { button: 'Проверить онлайн', title: 'Проверка файла онлайн', computing: 'Вычисление отпечатка… {done} / {total}', fingerprint: 'Отпечаток SHA-256', copy: 'Копировать', copied: 'Отпечаток скопирован', openVt: 'Открыть в VirusTotal', openHa: 'Открыть в Hybrid Analysis', privacy: 'Компьютер покидает только этот отпечаток, в вашем браузере. Сам файл никогда не отправляется. Если файл известен, страница покажет вердикт.', failed: 'Не удалось прочитать файл', close: 'Закрыть' },
  ar: { button: 'فحص عبر الإنترنت', title: 'فحص ملف عبر الإنترنت', computing: 'جارٍ حساب البصمة… {done} / {total}', fingerprint: 'بصمة SHA-256', copy: 'نسخ', copied: 'نُسخت البصمة', openVt: 'فتح في VirusTotal', openHa: 'فتح في Hybrid Analysis', privacy: 'لا يغادر حاسوبك إلا هذه البصمة، عبر متصفحك. لا يُرسل الملف نفسه أبدًا. إن كان معروفًا تعرض الصفحة النتيجة.', failed: 'تعذرت قراءة الملف', close: 'إغلاق' },
  sv: { button: 'Kontrollera online', title: 'Kontrollera en fil online', computing: 'Beräknar fingeravtryck… {done} / {total}', fingerprint: 'SHA-256-fingeravtryck', copy: 'Kopiera', copied: 'Fingeravtryck kopierat', openVt: 'Öppna på VirusTotal', openHa: 'Öppna på Hybrid Analysis', privacy: 'Bara detta fingeravtryck lämnar datorn, i din webbläsare. Själva filen skickas aldrig. Är den redan känd visar sidan utlåtandet.', failed: 'Filen kunde inte läsas', close: 'Stäng' },
  ja: { button: 'オンラインで確認', title: 'ファイルをオンラインで確認', computing: 'フィンガープリントを計算中… {done} / {total}', fingerprint: 'SHA-256 フィンガープリント', copy: 'コピー', copied: 'フィンガープリントをコピーしました', openVt: 'VirusTotal で開く', openHa: 'Hybrid Analysis で開く', privacy: 'コンピューターから出るのはこのフィンガープリントだけで、ブラウザーで開きます。ファイル自体は送信されません。既知のファイルなら判定が表示されます。', failed: 'ファイルを読み取れません', close: '閉じる' },
  ko: { button: '온라인 확인', title: '파일 온라인 확인', computing: '지문 계산 중… {done} / {total}', fingerprint: 'SHA-256 지문', copy: '복사', copied: '지문을 복사했습니다', openVt: 'VirusTotal에서 열기', openHa: 'Hybrid Analysis에서 열기', privacy: '이 지문만 브라우저를 통해 컴퓨터 밖으로 나갑니다. 파일 자체는 전송되지 않습니다. 이미 알려진 파일이면 결과가 표시됩니다.', failed: '파일을 읽을 수 없음', close: '닫기' },
  zh: { button: '在线检查', title: '在线检查文件', computing: '正在计算指纹… {done} / {total}', fingerprint: 'SHA-256 指纹', copy: '复制', copied: '已复制指纹', openVt: '在 VirusTotal 中打开', openHa: '在 Hybrid Analysis 中打开', privacy: '只有这个指纹会通过你的浏览器离开电脑，文件本身绝不会被发送。如果文件已知，页面会显示结论。', failed: '无法读取文件', close: '关闭' },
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

/** SHA-256 of one file, and links to its VirusTotal / Hybrid Analysis page (nothing uploaded). */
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
          <button type="button" onClick={onClose} className="ml-auto k-btn k-btn--ghost p-1.5" aria-label={H('close')} title={H('close')}>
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
                  className="k-btn k-btn--ghost p-1.5"
                  onClick={() => navigator.clipboard.writeText(sha).then(() => showToast?.(H('copied')))}
                  title={H('copy')}
                  aria-label={H('copy')}
                >
                  <Copy className="h-3.5 w-3.5" />
                </button>
              </div>
              <div className="flex flex-wrap gap-2 pt-1">
                <button type="button" className="k-btn k-btn--primary py-2 px-3 text-xs" onClick={() => api.hashLookup('virustotal', sha)}>
                  <ExternalLink className="h-3.5 w-3.5" />
                  {H('openVt')}
                </button>
                <button type="button" className="k-btn k-btn--soft py-2 px-3 text-xs" onClick={() => api.hashLookup('hybrid', sha)}>
                  <ExternalLink className="h-3.5 w-3.5" />
                  {H('openHa')}
                </button>
              </div>
            </>
          )}
          <p className="text-[11px] text-white/45 leading-snug">{H('privacy')}</p>
        </div>
      </div>
    </div>,
    document.body
  );
};
