import React, { useCallback, useEffect, useMemo, useState } from 'react';
import { createPortal } from 'react-dom';
import { AlertCircle, CheckCircle2, Loader2, Repeat, X } from 'lucide-react';
import { useI18n } from '../i18n/I18nContext';
import type { AppLanguageCode } from '../i18n/translations';
import type { ConvertInfo } from '../types/pdf';

const EN = {
  button: 'Convert',
  title: 'Convert files',
  files: '{count} files',
  to: 'Convert to',
  none: 'No common format for these files',
  start: 'Convert {count} file(s)',
  running: 'Converting {index} / {total}…',
  stop: 'Stop',
  done: '{count} file(s) converted',
  failed: '{count} not converted',
  noFfmpeg: 'The converter needs ffmpeg, which is not installed with this version yet.',
  note: 'New files are created next to the originals; nothing is overwritten. Tags are kept.',
  close: 'Close',
  usesBundled: 'Conversions use FFmpeg, licensed under the LGPL v3.',
  license: 'License',
  source: 'Source code',
  usesCustom: 'Uses your ffmpeg: {path}',
  usesSystem: 'Uses the ffmpeg of this computer: {path}',
  customMissing: 'Your ffmpeg can no longer be found: {path}',
  choose: 'Use another ffmpeg…',
  reset: 'Back to the built-in ffmpeg',
  notFfmpeg: 'This file is not a working ffmpeg.',
  customChanged: 'Your ffmpeg has changed since you chose it, so it is not used. Choose it again: {path}',
  refused: 'This file is too large, too long or too big in pixels to convert.',
  timedOut: 'The conversion took too long and was stopped.',
};
type Key = keyof typeof EN;
const T: Partial<Record<AppLanguageCode, typeof EN>> = {
  fr: { button: 'Convertir', title: 'Convertir des fichiers', files: '{count} fichiers', to: 'Convertir en', none: 'Aucun format commun pour ces fichiers', start: 'Convertir {count} fichier(s)', running: 'Conversion {index} / {total}…', stop: 'Arrêter', done: '{count} fichier(s) converti(s)', failed: '{count} non converti(s)', noFfmpeg: 'Le convertisseur a besoin de ffmpeg, qui n’est pas encore installé avec cette version.', note: 'Les nouveaux fichiers sont créés à côté des originaux ; rien n’est écrasé. Les tags sont gardés.', close: 'Fermer', usesBundled: 'Les conversions utilisent FFmpeg, sous licence LGPL v3.', license: 'Licence', source: 'Code source', usesCustom: 'Utilise votre ffmpeg : {path}', usesSystem: 'Utilise le ffmpeg de cet ordinateur : {path}', customMissing: 'Votre ffmpeg est introuvable : {path}', choose: 'Utiliser un autre ffmpeg…', reset: 'Revenir au ffmpeg intégré', notFfmpeg: 'Ce fichier n’est pas un ffmpeg qui fonctionne.', customChanged: 'Votre ffmpeg a changé depuis que vous l’avez choisi : il n’est pas utilisé. Choisissez-le de nouveau : {path}', refused: 'Ce fichier est trop lourd, trop long ou trop grand en pixels pour être converti.', timedOut: 'La conversion a pris trop de temps et a été arrêtée.' },
  es: { button: 'Convertir', title: 'Convertir archivos', files: '{count} archivos', to: 'Convertir a', none: 'No hay un formato común para estos archivos', start: 'Convertir {count} archivo(s)', running: 'Convirtiendo {index} / {total}…', stop: 'Detener', done: '{count} archivo(s) convertido(s)', failed: '{count} sin convertir', noFfmpeg: 'El convertidor necesita ffmpeg, que aún no se instala con esta versión.', note: 'Los archivos nuevos se crean junto a los originales; nada se sobrescribe. Las etiquetas se conservan.', close: 'Cerrar', usesBundled: 'Las conversiones usan FFmpeg, con licencia LGPL v3.', license: 'Licencia', source: 'Código fuente', usesCustom: 'Usa tu ffmpeg: {path}', usesSystem: 'Usa el ffmpeg de este equipo: {path}', customMissing: 'Ya no se encuentra tu ffmpeg: {path}', choose: 'Usar otro ffmpeg…', reset: 'Volver al ffmpeg integrado', notFfmpeg: 'Este archivo no es un ffmpeg que funcione.', customChanged: 'Su ffmpeg ha cambiado desde que lo eligió y no se usa. Elíjalo de nuevo: {path}', refused: 'Este archivo es demasiado grande, largo o de demasiados píxeles para convertirlo.', timedOut: 'La conversión tardó demasiado y se detuvo.' },
  de: { button: 'Konvertieren', title: 'Dateien konvertieren', files: '{count} Dateien', to: 'Konvertieren in', none: 'Kein gemeinsames Format für diese Dateien', start: '{count} Datei(en) konvertieren', running: 'Konvertierung {index} / {total}…', stop: 'Stoppen', done: '{count} Datei(en) konvertiert', failed: '{count} nicht konvertiert', noFfmpeg: 'Der Konverter braucht ffmpeg, das mit dieser Version noch nicht installiert wird.', note: 'Neue Dateien entstehen neben den Originalen; nichts wird überschrieben. Tags bleiben erhalten.', close: 'Schließen', usesBundled: 'Die Konvertierung nutzt FFmpeg, lizenziert unter der LGPL v3.', license: 'Lizenz', source: 'Quellcode', usesCustom: 'Verwendet Ihr ffmpeg: {path}', usesSystem: 'Verwendet das ffmpeg dieses Computers: {path}', customMissing: 'Ihr ffmpeg wurde nicht mehr gefunden: {path}', choose: 'Anderes ffmpeg verwenden…', reset: 'Zurück zum integrierten ffmpeg', notFfmpeg: 'Diese Datei ist kein funktionierendes ffmpeg.', customChanged: 'Ihr ffmpeg wurde seit der Auswahl geändert und wird nicht verwendet. Wählen Sie es erneut: {path}', refused: 'Diese Datei ist zu groß, zu lang oder hat zu viele Pixel für die Konvertierung.', timedOut: 'Die Konvertierung dauerte zu lange und wurde gestoppt.' },
  it: { button: 'Converti', title: 'Converti file', files: '{count} file', to: 'Converti in', none: 'Nessun formato comune per questi file', start: 'Converti {count} file', running: 'Conversione {index} / {total}…', stop: 'Ferma', done: '{count} file convertiti', failed: '{count} non convertiti', noFfmpeg: 'Il convertitore richiede ffmpeg, non ancora installato con questa versione.', note: 'I nuovi file vengono creati accanto agli originali; nulla viene sovrascritto. I tag restano.', close: 'Chiudi', usesBundled: 'Le conversioni usano FFmpeg, con licenza LGPL v3.', license: 'Licenza', source: 'Codice sorgente', usesCustom: 'Usa il tuo ffmpeg: {path}', usesSystem: 'Usa l’ffmpeg di questo computer: {path}', customMissing: 'Il tuo ffmpeg non si trova più: {path}', choose: 'Usa un altro ffmpeg…', reset: 'Torna all’ffmpeg integrato', notFfmpeg: 'Questo file non è un ffmpeg funzionante.', customChanged: 'Il tuo ffmpeg è cambiato da quando lo hai scelto e non viene usato. Sceglilo di nuovo: {path}', refused: 'Questo file è troppo grande, troppo lungo o ha troppi pixel per essere convertito.', timedOut: 'La conversione ha richiesto troppo tempo ed è stata interrotta.' },
  pt: { button: 'Converter', title: 'Converter ficheiros', files: '{count} ficheiros', to: 'Converter para', none: 'Nenhum formato comum para estes ficheiros', start: 'Converter {count} ficheiro(s)', running: 'A converter {index} / {total}…', stop: 'Parar', done: '{count} ficheiro(s) convertido(s)', failed: '{count} não convertido(s)', noFfmpeg: 'O conversor precisa do ffmpeg, que ainda não vem com esta versão.', note: 'Os novos ficheiros são criados ao lado dos originais; nada é substituído. As etiquetas mantêm-se.', close: 'Fechar', usesBundled: 'As conversões usam o FFmpeg, com licença LGPL v3.', license: 'Licença', source: 'Código-fonte', usesCustom: 'Usa o seu ffmpeg: {path}', usesSystem: 'Usa o ffmpeg deste computador: {path}', customMissing: 'O seu ffmpeg já não foi encontrado: {path}', choose: 'Usar outro ffmpeg…', reset: 'Voltar ao ffmpeg incluído', notFfmpeg: 'Este ficheiro não é um ffmpeg funcional.', customChanged: 'O seu ffmpeg mudou desde que o escolheu e não é usado. Escolha-o novamente: {path}', refused: 'Este ficheiro é demasiado grande, longo ou com demasiados píxeis para ser convertido.', timedOut: 'A conversão demorou demasiado e foi interrompida.' },
  nl: { button: 'Converteren', title: 'Bestanden converteren', files: '{count} bestanden', to: 'Converteren naar', none: 'Geen gemeenschappelijk formaat voor deze bestanden', start: '{count} bestand(en) converteren', running: 'Converteren {index} / {total}…', stop: 'Stoppen', done: '{count} bestand(en) geconverteerd', failed: '{count} niet geconverteerd', noFfmpeg: 'De converter heeft ffmpeg nodig, dat nog niet met deze versie wordt meegeleverd.', note: 'Nieuwe bestanden komen naast de originelen; niets wordt overschreven. Tags blijven behouden.', close: 'Sluiten', usesBundled: 'Conversies gebruiken FFmpeg, gelicentieerd onder de LGPL v3.', license: 'Licentie', source: 'Broncode', usesCustom: 'Gebruikt uw ffmpeg: {path}', usesSystem: 'Gebruikt de ffmpeg van deze computer: {path}', customMissing: 'Uw ffmpeg is niet meer te vinden: {path}', choose: 'Andere ffmpeg gebruiken…', reset: 'Terug naar de ingebouwde ffmpeg', notFfmpeg: 'Dit bestand is geen werkende ffmpeg.', customChanged: 'Uw ffmpeg is gewijzigd sinds u het koos en wordt niet gebruikt. Kies het opnieuw: {path}', refused: 'Dit bestand is te groot, te lang of heeft te veel pixels om te converteren.', timedOut: 'De conversie duurde te lang en is gestopt.' },
  pl: { button: 'Konwertuj', title: 'Konwertuj pliki', files: 'Pliki: {count}', to: 'Konwertuj na', none: 'Brak wspólnego formatu dla tych plików', start: 'Konwertuj pliki ({count})', running: 'Konwersja {index} / {total}…', stop: 'Zatrzymaj', done: 'Skonwertowano pliki: {count}', failed: 'Nie skonwertowano: {count}', noFfmpeg: 'Konwerter wymaga ffmpeg, który nie jest jeszcze instalowany z tą wersją.', note: 'Nowe pliki powstają obok oryginałów; nic nie jest nadpisywane. Tagi zostają.', close: 'Zamknij', usesBundled: 'Konwersje korzystają z FFmpeg na licencji LGPL v3.', license: 'Licencja', source: 'Kod źródłowy', usesCustom: 'Używa Twojego ffmpeg: {path}', usesSystem: 'Używa ffmpeg z tego komputera: {path}', customMissing: 'Nie można już znaleźć Twojego ffmpeg: {path}', choose: 'Użyj innego ffmpeg…', reset: 'Wróć do wbudowanego ffmpeg', notFfmpeg: 'Ten plik nie jest działającym ffmpeg.', customChanged: 'Twój ffmpeg zmienił się od czasu wyboru i nie jest używany. Wybierz go ponownie: {path}', refused: 'Ten plik jest za duży, za długi lub ma za dużo pikseli, by go skonwertować.', timedOut: 'Konwersja trwała zbyt długo i została zatrzymana.' },
  tr: { button: 'Dönüştür', title: 'Dosyaları dönüştür', files: '{count} dosya', to: 'Şuna dönüştür', none: 'Bu dosyalar için ortak biçim yok', start: '{count} dosyayı dönüştür', running: 'Dönüştürülüyor {index} / {total}…', stop: 'Durdur', done: '{count} dosya dönüştürüldü', failed: '{count} dönüştürülmedi', noFfmpeg: 'Dönüştürücü ffmpeg gerektirir; bu sürümle henüz kurulmuyor.', note: 'Yeni dosyalar orijinallerin yanında oluşturulur; hiçbir şeyin üzerine yazılmaz. Etiketler korunur.', close: 'Kapat', usesBundled: 'Dönüştürmeler LGPL v3 lisanslı FFmpeg kullanır.', license: 'Lisans', source: 'Kaynak kodu', usesCustom: 'Kendi ffmpeg’iniz kullanılıyor: {path}', usesSystem: 'Bu bilgisayardaki ffmpeg kullanılıyor: {path}', customMissing: 'ffmpeg’iniz artık bulunamıyor: {path}', choose: 'Başka bir ffmpeg kullan…', reset: 'Yerleşik ffmpeg’e dön', notFfmpeg: 'Bu dosya çalışan bir ffmpeg değil.', customChanged: 'ffmpeg’iniz seçtiğinizden beri değişti ve kullanılmıyor. Yeniden seçin: {path}', refused: 'Bu dosya dönüştürmek için çok büyük, çok uzun veya piksel sayısı çok yüksek.', timedOut: 'Dönüştürme çok uzun sürdü ve durduruldu.' },
  ru: { button: 'Конвертировать', title: 'Конвертация файлов', files: 'Файлов: {count}', to: 'Конвертировать в', none: 'Нет общего формата для этих файлов', start: 'Конвертировать ({count})', running: 'Конвертация {index} / {total}…', stop: 'Остановить', done: 'Сконвертировано: {count}', failed: 'Не сконвертировано: {count}', noFfmpeg: 'Конвертеру нужен ffmpeg, который пока не устанавливается с этой версией.', note: 'Новые файлы создаются рядом с исходными; ничего не перезаписывается. Теги сохраняются.', close: 'Закрыть', usesBundled: 'Для конвертации используется FFmpeg по лицензии LGPL v3.', license: 'Лицензия', source: 'Исходный код', usesCustom: 'Используется ваш ffmpeg: {path}', usesSystem: 'Используется ffmpeg этого компьютера: {path}', customMissing: 'Ваш ffmpeg больше не найден: {path}', choose: 'Выбрать другой ffmpeg…', reset: 'Вернуться к встроенному ffmpeg', notFfmpeg: 'Этот файл не является рабочим ffmpeg.', customChanged: 'Ваш ffmpeg изменился после выбора и не используется. Выберите его снова: {path}', refused: 'Файл слишком велик, слишком длинный или имеет слишком много пикселей для конвертации.', timedOut: 'Конвертация заняла слишком много времени и была остановлена.' },
  ar: { button: 'تحويل', title: 'تحويل الملفات', files: '{count} ملف', to: 'تحويل إلى', none: 'لا توجد صيغة مشتركة لهذه الملفات', start: 'تحويل {count} ملف', running: 'جارٍ التحويل {index} / {total}…', stop: 'إيقاف', done: 'حُوّل {count} ملف', failed: 'لم يُحوَّل {count}', noFfmpeg: 'يحتاج المحوّل إلى ffmpeg، ولا يُثبَّت بعد مع هذا الإصدار.', note: 'تُنشأ الملفات الجديدة بجانب الأصول ولا يُستبدل شيء. تبقى الوسوم.', close: 'إغلاق', usesBundled: 'تستخدم التحويلات FFmpeg المرخّص بموجب LGPL v3.', license: 'الترخيص', source: 'الشيفرة المصدرية', usesCustom: 'يستخدم ffmpeg الخاص بك: {path}', usesSystem: 'يستخدم ffmpeg الموجود على هذا الحاسوب: {path}', customMissing: 'لم يعد ffmpeg الخاص بك موجودًا: {path}', choose: 'استخدام ffmpeg آخر…', reset: 'العودة إلى ffmpeg المدمج', notFfmpeg: 'هذا الملف ليس ffmpeg يعمل.', customChanged: 'تغيّر ffmpeg الخاص بك منذ اختياره، لذلك لا يُستخدم. اختره من جديد: {path}', refused: 'هذا الملف كبير جدًا أو طويل جدًا أو عدد بكسلاته كبير جدًا بحيث لا يمكن تحويله.', timedOut: 'استغرق التحويل وقتًا طويلًا جدًا فتم إيقافه.' },
  sv: { button: 'Konvertera', title: 'Konvertera filer', files: '{count} filer', to: 'Konvertera till', none: 'Inget gemensamt format för dessa filer', start: 'Konvertera {count} fil(er)', running: 'Konverterar {index} / {total}…', stop: 'Stoppa', done: '{count} fil(er) konverterade', failed: '{count} inte konverterade', noFfmpeg: 'Konverteraren behöver ffmpeg, som ännu inte installeras med den här versionen.', note: 'Nya filer skapas bredvid originalen; inget skrivs över. Taggar behålls.', close: 'Stäng', usesBundled: 'Konverteringarna använder FFmpeg, licensierat under LGPL v3.', license: 'Licens', source: 'Källkod', usesCustom: 'Använder din ffmpeg: {path}', usesSystem: 'Använder datorns ffmpeg: {path}', customMissing: 'Din ffmpeg hittas inte längre: {path}', choose: 'Använd en annan ffmpeg…', reset: 'Tillbaka till inbyggd ffmpeg', notFfmpeg: 'Den här filen är ingen fungerande ffmpeg.', customChanged: 'Din ffmpeg har ändrats sedan du valde den och används inte. Välj den igen: {path}', refused: 'Filen är för stor, för lång eller har för många pixlar för att konverteras.', timedOut: 'Konverteringen tog för lång tid och stoppades.' },
  ja: { button: '変換', title: 'ファイルを変換', files: '{count} ファイル', to: '変換先', none: 'これらのファイルに共通の形式がありません', start: '{count} ファイルを変換', running: '変換中 {index} / {total}…', stop: '停止', done: '{count} ファイルを変換しました', failed: '{count} ファイルは変換されませんでした', noFfmpeg: '変換には ffmpeg が必要ですが、このバージョンにはまだ含まれていません。', note: '新しいファイルは元のファイルの隣に作成され、上書きはされません。タグは保持されます。', close: '閉じる', usesBundled: '変換には LGPL v3 ライセンスの FFmpeg を使用しています。', license: 'ライセンス', source: 'ソースコード', usesCustom: '指定した ffmpeg を使用: {path}', usesSystem: 'このコンピューターの ffmpeg を使用: {path}', customMissing: '指定した ffmpeg が見つかりません: {path}', choose: '別の ffmpeg を使う…', reset: '内蔵の ffmpeg に戻す', notFfmpeg: 'このファイルは動作する ffmpeg ではありません。', customChanged: '指定した ffmpeg は選択後に変更されたため使用しません。もう一度選択してください: {path}', refused: 'このファイルは大きすぎる、長すぎる、またはピクセル数が多すぎて変換できません。', timedOut: '変換に時間がかかりすぎたため停止しました。' },
  ko: { button: '변환', title: '파일 변환', files: '파일 {count}개', to: '변환 형식', none: '이 파일들에 공통 형식이 없음', start: '파일 {count}개 변환', running: '변환 중 {index} / {total}…', stop: '중지', done: '파일 {count}개 변환됨', failed: '{count}개 변환 안 됨', noFfmpeg: '변환기에는 ffmpeg가 필요하지만 이 버전에는 아직 포함되지 않았습니다.', note: '새 파일은 원본 옆에 만들어지며 덮어쓰지 않습니다. 태그는 유지됩니다.', close: '닫기', usesBundled: '변환에는 LGPL v3 라이선스의 FFmpeg를 사용합니다.', license: '라이선스', source: '소스 코드', usesCustom: '선택한 ffmpeg 사용: {path}', usesSystem: '이 컴퓨터의 ffmpeg 사용: {path}', customMissing: '선택한 ffmpeg를 더 이상 찾을 수 없음: {path}', choose: '다른 ffmpeg 사용…', reset: '내장 ffmpeg로 돌아가기', notFfmpeg: '이 파일은 작동하는 ffmpeg가 아닙니다.', customChanged: '선택한 ffmpeg가 그 이후 변경되어 사용하지 않습니다. 다시 선택하세요: {path}', refused: '이 파일은 너무 크거나, 너무 길거나, 픽셀 수가 너무 많아 변환할 수 없습니다.', timedOut: '변환 시간이 너무 오래 걸려 중지되었습니다.' },
  zh: { button: '转换', title: '转换文件', files: '{count} 个文件', to: '转换为', none: '这些文件没有共同的格式', start: '转换 {count} 个文件', running: '正在转换 {index} / {total}…', stop: '停止', done: '已转换 {count} 个文件', failed: '{count} 个未转换', noFfmpeg: '转换器需要 ffmpeg，此版本尚未附带。', note: '新文件创建在原文件旁边，不会覆盖任何文件。标签会保留。', close: '关闭', usesBundled: '转换使用 FFmpeg，采用 LGPL v3 许可。', license: '许可证', source: '源代码', usesCustom: '使用你的 ffmpeg：{path}', usesSystem: '使用此电脑上的 ffmpeg：{path}', customMissing: '找不到你的 ffmpeg：{path}', choose: '使用其他 ffmpeg…', reset: '恢复为内置 ffmpeg', notFfmpeg: '此文件不是可用的 ffmpeg。', customChanged: '你选择的 ffmpeg 之后已发生变化，因此未使用。请重新选择：{path}', refused: '此文件过大、过长或像素过多，无法转换。', timedOut: '转换耗时过长，已停止。' },
};

export function convertString(lang: AppLanguageCode, key: Key, vars?: Record<string, string | number>): string {
  const raw = (T[lang] ?? EN)[key] ?? EN[key];
  return vars ? raw.replace(/\{(\w+)\}/g, (_m, n: string) => String(vars[n] ?? '')) : raw;
}

const LABELS: Record<string, string> = {
  mp3: 'MP3', flac: 'FLAC', wav: 'WAV', m4a: 'M4A (AAC)', opus: 'Opus', mp4: 'MP4 (H.264)', png: 'PNG', jpg: 'JPEG', webp: 'WebP',
};
const AUDIO = ['mp3', 'flac', 'wav', 'm4a', 'aac', 'ogg', 'opus', 'wma', 'aiff', 'aif', 'alac'];
const VIDEO = ['mp4', 'mov', 'mkv', 'avi', 'webm', 'wmv', 'm4v', 'mpg', 'mpeg', 'ts', 'vob', '3gp'];
const IMAGE = ['png', 'jpg', 'jpeg', 'webp', 'bmp', 'gif', 'tif', 'tiff', 'heic', 'heif', 'avif'];

/** Same rule as targetsFor in electron/convert.cjs (the Electron side checks again). */
export function convertTargets(ext: string): string[] {
  const e = ext.toLowerCase();
  if (AUDIO.includes(e)) return ['mp3', 'flac', 'wav', 'm4a', 'opus'];
  if (VIDEO.includes(e)) return ['mp4', 'mp3', 'm4a', 'wav', 'png', 'jpg'];
  if (IMAGE.includes(e)) return ['png', 'jpg', 'webp'];
  return [];
}

interface Props {
  paths: string[];
  onClose: () => void;
  onDone?: () => void;
  showToast?: (m: string) => void;
}

export const ConvertModal: React.FC<Props> = ({ paths, onClose, onDone, showToast }) => {
  const { language } = useI18n();
  const C = useCallback((k: Key, v?: Record<string, string | number>) => convertString(language, k, v), [language]);
  const errorText = (code?: string) => {
    if (code === 'too-large' || code === 'too-long' || code === 'too-many-pixels') return C('refused');
    if (code === 'timeout' || code === 'stalled') return C('timedOut');
    return code;
  };
  const api = window.kaonaDesktop?.library;
  const [info, setInfo] = useState<ConvertInfo | null>(null);
  const [ffmpegError, setFfmpegError] = useState(false);
  const hasFfmpeg = info ? info.ffmpeg : null;
  const available = info ? info.presets : null;
  const targets = useMemo(() => {
    const lists = paths.map((p) => convertTargets(p.split('.').pop() || ''));
    const common = lists.reduce((acc, l) => acc.filter((t) => l.includes(t)), lists[0] || []);
    // Only what this ffmpeg can encode (e.g. no Opus without libopus).
    return available ? common.filter((t) => available.includes(t)) : common;
  }, [paths, available]);
  const [preset, setPreset] = useState(targets[0] || '');
  useEffect(() => {
    if (!targets.includes(preset)) setPreset(targets[0] || '');
  }, [targets, preset]);
  const [progress, setProgress] = useState<{ index: number; total: number; fraction: number } | null>(null);
  const [results, setResults] = useState<Record<string, { ok: boolean; error?: string }>>({});

  useEffect(() => {
    api?.convertInfo().then(setInfo);
  }, [api]);

  const chooseFfmpeg = async () => {
    if (!api) return;
    const res = await api.chooseFfmpeg();
    setInfo(res.info);
    setFfmpegError(!res.ok && res.error === 'not-ffmpeg');
  };
  const resetFfmpeg = async () => {
    if (!api) return;
    const res = await api.resetFfmpeg();
    setInfo(res.info);
    setFfmpegError(false);
  };

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && !progress && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose, progress]);

  const run = async () => {
    if (!api || !preset) return;
    setProgress({ index: 0, total: paths.length, fraction: 0 });
    const off = api.onConvertProgress(setProgress);
    try {
      const res = await api.convert(paths.map((p) => ({ path: p, preset })));
      const map: Record<string, { ok: boolean; error?: string }> = {};
      for (const r of res.results) map[r.path] = { ok: r.ok, error: r.error };
      setResults(map);
      const ok = res.results.filter((r) => r.ok).length;
      const bad = res.results.length - ok;
      showToast?.(bad ? `${C('done', { count: ok })} · ${C('failed', { count: bad })}` : C('done', { count: ok }));
      if (ok) onDone?.();
    } finally {
      off();
      setProgress(null);
    }
  };

  if (!api) return null;
  return createPortal(
    <div className="fixed inset-0 z-[120] bg-black/70 backdrop-blur-sm flex items-center justify-center p-6" role="dialog" aria-modal="true" aria-label={C('title')}>
      <div className="k-glass w-full max-w-[640px] max-h-[86vh] rounded-2xl border border-white/10 bg-[#0d1018] flex flex-col overflow-hidden">
        <div className="flex items-center gap-3 px-5 py-3 border-b border-white/8">
          <Repeat className="h-4 w-4 text-[var(--k-accent)]" />
          <div className="text-sm font-semibold text-white">{C('title')}</div>
          <div className="text-xs text-white/45">{C('files', { count: paths.length })}</div>
          <button type="button" onClick={onClose} disabled={Boolean(progress)} className="ml-auto k-btn k-btn k-btn--icon--ghost p-1.5" aria-label={C('close')} title={C('close')}>
            <X className="h-4 w-4" />
          </button>
        </div>
        <div className="flex-1 min-h-0 overflow-y-auto">
          {paths.map((p) => {
            const r = results[p];
            return (
              <div key={p} className="flex items-center gap-2 px-5 py-1.5 text-xs border-b border-white/[0.04]" title={p} data-convert-file={p.split(/[\\/]/).pop()}>
                {r ? r.ok ? <CheckCircle2 className="h-3.5 w-3.5 text-emerald-300" /> : <AlertCircle className="h-3.5 w-3.5 text-amber-300" /> : <span className="w-3.5" />}
                <span className="truncate flex-1 text-white/80">{p.split(/[\\/]/).pop()}</span>
                {r && !r.ok && <span className="text-[10px] text-amber-200/85">{errorText(r.error)}</span>}
              </div>
            );
          })}
        </div>
        <div className="px-5 py-3 border-t border-white/8 space-y-2 text-xs">
          {hasFfmpeg === false ? (
            <div className="text-amber-200/90">{C('noFfmpeg')}</div>
          ) : targets.length === 0 ? (
            <div className="text-white/55">{C('none')}</div>
          ) : (
            <div className="flex items-center gap-2">
              <span className="text-white/55">{C('to')}</span>
              <select value={preset} onChange={(e) => setPreset(e.target.value)} disabled={Boolean(progress)} className="h-8 rounded-lg bg-black/30 border border-white/10 px-2 text-white" data-testid="convert-target">
                {targets.map((t) => (
                  <option key={t} value={t}>
                    {LABELS[t] || t}
                  </option>
                ))}
              </select>
              {progress ? (
                <>
                  <span className="text-white/60 flex items-center gap-1.5 ml-2"><Loader2 className="h-3.5 w-3.5 animate-spin" />{C('running', { index: progress.index + 1, total: progress.total })} {Math.round(progress.fraction * 100)} %</span>
                  <button type="button" className="ml-auto k-btn k-btn--ghost py-1.5 px-3 text-xs" onClick={() => api.cancelConvert()}>
                    {C('stop')}
                  </button>
                </>
              ) : (
                <button type="button" className="ml-auto k-btn k-btn--primary py-2 px-4 text-xs" onClick={run} disabled={!preset || hasFfmpeg === null}>
                  {C('start', { count: paths.length })}
                </button>
              )}
            </div>
          )}
          <p className="text-[11px] text-white/40">{C('note')}</p>
          {info && (
            <div className="flex flex-wrap items-center gap-x-3 gap-y-1 text-[11px] text-white/40" data-testid="convert-ffmpeg">
              {info.source === 'custom' && info.path ? (
                <span className="truncate max-w-full" title={info.path}>{C('usesCustom', { path: info.path })}</span>
              ) : info.changedPath ? (
                <span className="w-full text-amber-200/80" data-testid="ffmpeg-changed">{C('customChanged', { path: info.changedPath })}</span>
              ) : info.custom ? (
                <span className="truncate max-w-full text-amber-200/80" title={info.custom}>{C('customMissing', { path: info.custom })}</span>
              ) : info.source === 'system' && info.path ? (
                <span className="truncate max-w-full" title={info.path}>{C('usesSystem', { path: info.path })}</span>
              ) : null}
              {info.notice && (
                <span>
                  {C('usesBundled')}{' '}
                  <button type="button" className="underline hover:text-white/70" onClick={() => api.openFfmpegNotice('license')} data-testid="ffmpeg-license">
                    {C('license')}
                  </button>
                  {' · '}
                  <button type="button" className="underline hover:text-white/70" onClick={() => api.openFfmpegNotice('source')} data-testid="ffmpeg-source">
                    {C('source')}
                  </button>
                </span>
              )}
              <span className="ml-auto flex items-center gap-3">
                {(info.custom || info.changedPath) && (
                  <button type="button" className="underline hover:text-white/70" onClick={resetFfmpeg} disabled={Boolean(progress)} data-testid="ffmpeg-reset">
                    {C('reset')}
                  </button>
                )}
                <button type="button" className="underline hover:text-white/70" onClick={chooseFfmpeg} disabled={Boolean(progress)} data-testid="ffmpeg-choose">
                  {C('choose')}
                </button>
              </span>
              {ffmpegError && <span className="w-full text-amber-200/90">{C('notFfmpeg')}</span>}
            </div>
          )}
        </div>
      </div>
    </div>,
    document.body
  );
};
