import type { AppLanguageCode } from './translations';

/** Strings of the disk map (kept apart from translations.ts, like libraryStrings). */
const EN = {
  button: 'Disk map',
  title: 'What takes the space',
  scanning: 'Scanning… {files} files · {size}',
  stop: 'Stop',
  summary: '{size} in {files} files and {dirs} folders · {seconds} s',
  smallFiles: '{count} files under 1 MB',
  colName: 'Name',
  colSize: 'Size',
  colShare: 'Share',
  colFiles: 'Files',
  folders: 'Folders',
  largest: 'Largest files',
  trash: 'Move {count} to Recycle Bin',
  trashed: '{count} moved to the Recycle Bin',
  failed: '{count} not moved',
  rescan: 'Scan again',
  reveal: 'Show in folder',
  close: 'Close',
  unreadable: '{count} items could not be read',
  stale: 'Sizes are from the last scan',
  protected: 'System or application file: stays here',
};

type Dict = typeof EN;
export type DiskStringKey = keyof Dict;

const FR: Dict = {
  button: 'Carte du disque', title: 'Ce qui prend de la place', scanning: 'Analyse… {files} fichiers · {size}', stop: 'Arrêter',
  summary: '{size} dans {files} fichiers et {dirs} dossiers · {seconds} s', smallFiles: '{count} fichiers de moins de 1 Mo',
  colName: 'Nom', colSize: 'Taille', colShare: 'Part', colFiles: 'Fichiers', folders: 'Dossiers', largest: 'Plus gros fichiers',
  trash: 'Mettre {count} à la corbeille', trashed: '{count} mis à la corbeille', failed: '{count} non déplacés',
  rescan: 'Analyser à nouveau', reveal: 'Afficher dans le dossier', close: 'Fermer',
  unreadable: '{count} éléments illisibles', stale: 'Tailles de la dernière analyse',
  protected: 'Fichier du système ou d’une application : il reste ici',
};
const ES: Dict = {
  button: 'Mapa del disco', title: 'Qué ocupa el espacio', scanning: 'Analizando… {files} archivos · {size}', stop: 'Detener',
  summary: '{size} en {files} archivos y {dirs} carpetas · {seconds} s', smallFiles: '{count} archivos de menos de 1 MB',
  colName: 'Nombre', colSize: 'Tamaño', colShare: 'Parte', colFiles: 'Archivos', folders: 'Carpetas', largest: 'Archivos más grandes',
  trash: 'Mover {count} a la papelera', trashed: '{count} movidos a la papelera', failed: '{count} no movidos',
  rescan: 'Analizar de nuevo', reveal: 'Mostrar en la carpeta', close: 'Cerrar',
  unreadable: '{count} elementos ilegibles', stale: 'Tamaños del último análisis',
  protected: 'Archivo del sistema o de una aplicación: se queda aquí',
};
const DE: Dict = {
  button: 'Speicherkarte', title: 'Was den Platz belegt', scanning: 'Analyse… {files} Dateien · {size}', stop: 'Stoppen',
  summary: '{size} in {files} Dateien und {dirs} Ordnern · {seconds} s', smallFiles: '{count} Dateien unter 1 MB',
  colName: 'Name', colSize: 'Größe', colShare: 'Anteil', colFiles: 'Dateien', folders: 'Ordner', largest: 'Größte Dateien',
  trash: '{count} in den Papierkorb', trashed: '{count} in den Papierkorb verschoben', failed: '{count} nicht verschoben',
  rescan: 'Erneut analysieren', reveal: 'Im Ordner zeigen', close: 'Schließen',
  unreadable: '{count} Elemente nicht lesbar', stale: 'Größen der letzten Analyse',
  protected: 'System- oder Programmdatei: bleibt hier',
};
const IT: Dict = {
  button: 'Mappa del disco', title: 'Cosa occupa spazio', scanning: 'Analisi… {files} file · {size}', stop: 'Ferma',
  summary: '{size} in {files} file e {dirs} cartelle · {seconds} s', smallFiles: '{count} file sotto 1 MB',
  colName: 'Nome', colSize: 'Dimensione', colShare: 'Quota', colFiles: 'File', folders: 'Cartelle', largest: 'File più grandi',
  trash: 'Sposta {count} nel cestino', trashed: '{count} spostati nel cestino', failed: '{count} non spostati',
  rescan: 'Analizza di nuovo', reveal: 'Mostra nella cartella', close: 'Chiudi',
  unreadable: '{count} elementi illeggibili', stale: 'Dimensioni dell’ultima analisi',
  protected: 'File di sistema o di un’applicazione: resta qui',
};
const PT: Dict = {
  button: 'Mapa do disco', title: 'O que ocupa espaço', scanning: 'A analisar… {files} ficheiros · {size}', stop: 'Parar',
  summary: '{size} em {files} ficheiros e {dirs} pastas · {seconds} s', smallFiles: '{count} ficheiros com menos de 1 MB',
  colName: 'Nome', colSize: 'Tamanho', colShare: 'Parte', colFiles: 'Ficheiros', folders: 'Pastas', largest: 'Ficheiros maiores',
  trash: 'Mover {count} para a reciclagem', trashed: '{count} movidos para a reciclagem', failed: '{count} não movidos',
  rescan: 'Analisar de novo', reveal: 'Mostrar na pasta', close: 'Fechar',
  unreadable: '{count} itens ilegíveis', stale: 'Tamanhos da última análise',
  protected: 'Ficheiro do sistema ou de uma aplicação: fica aqui',
};
const NL: Dict = {
  button: 'Schijfkaart', title: 'Wat ruimte inneemt', scanning: 'Analyseren… {files} bestanden · {size}', stop: 'Stoppen',
  summary: '{size} in {files} bestanden en {dirs} mappen · {seconds} s', smallFiles: '{count} bestanden onder 1 MB',
  colName: 'Naam', colSize: 'Grootte', colShare: 'Aandeel', colFiles: 'Bestanden', folders: 'Mappen', largest: 'Grootste bestanden',
  trash: '{count} naar de prullenbak', trashed: '{count} naar de prullenbak verplaatst', failed: '{count} niet verplaatst',
  rescan: 'Opnieuw analyseren', reveal: 'Tonen in map', close: 'Sluiten',
  unreadable: '{count} items onleesbaar', stale: 'Groottes van de laatste analyse',
  protected: 'Systeem- of programmabestand: blijft hier',
};
const PL: Dict = {
  button: 'Mapa dysku', title: 'Co zajmuje miejsce', scanning: 'Analiza… plików: {files} · {size}', stop: 'Zatrzymaj',
  summary: '{size} w {files} plikach i {dirs} folderach · {seconds} s', smallFiles: 'Plików poniżej 1 MB: {count}',
  colName: 'Nazwa', colSize: 'Rozmiar', colShare: 'Udział', colFiles: 'Pliki', folders: 'Foldery', largest: 'Największe pliki',
  trash: 'Przenieś do kosza ({count})', trashed: 'Przeniesiono do kosza: {count}', failed: 'Nie przeniesiono: {count}',
  rescan: 'Analizuj ponownie', reveal: 'Pokaż w folderze', close: 'Zamknij',
  unreadable: 'Nieczytelne elementy: {count}', stale: 'Rozmiary z ostatniej analizy',
  protected: 'Plik systemowy lub aplikacji: zostaje tutaj',
};
const TR: Dict = {
  button: 'Disk haritası', title: 'Yeri ne kaplıyor', scanning: 'Taranıyor… {files} dosya · {size}', stop: 'Durdur',
  summary: '{files} dosya ve {dirs} klasörde {size} · {seconds} sn', smallFiles: '1 MB altında {count} dosya',
  colName: 'Ad', colSize: 'Boyut', colShare: 'Pay', colFiles: 'Dosya', folders: 'Klasörler', largest: 'En büyük dosyalar',
  trash: '{count} dosyayı geri dönüşüm kutusuna taşı', trashed: '{count} geri dönüşüm kutusuna taşındı', failed: '{count} taşınmadı',
  rescan: 'Yeniden tara', reveal: 'Klasörde göster', close: 'Kapat',
  unreadable: '{count} öğe okunamadı', stale: 'Boyutlar son taramadan',
  protected: 'Sistem veya uygulama dosyası: burada kalır',
};
const RU: Dict = {
  button: 'Карта диска', title: 'Что занимает место', scanning: 'Анализ… файлов: {files} · {size}', stop: 'Остановить',
  summary: '{size} в {files} файлах и {dirs} папках · {seconds} с', smallFiles: 'Файлов меньше 1 МБ: {count}',
  colName: 'Имя', colSize: 'Размер', colShare: 'Доля', colFiles: 'Файлы', folders: 'Папки', largest: 'Самые большие файлы',
  trash: 'Переместить в корзину ({count})', trashed: 'Перемещено в корзину: {count}', failed: 'Не перемещено: {count}',
  rescan: 'Проанализировать снова', reveal: 'Показать в папке', close: 'Закрыть',
  unreadable: 'Не удалось прочитать: {count}', stale: 'Размеры по последнему анализу',
  protected: 'Системный файл или файл приложения: остаётся здесь',
};
const AR: Dict = {
  button: 'خريطة القرص', title: 'ما الذي يشغل المساحة', scanning: 'جارٍ الفحص… {files} ملف · {size}', stop: 'إيقاف',
  summary: '{size} في {files} ملف و{dirs} مجلد · {seconds} ث', smallFiles: '{count} ملف أصغر من 1 ميغابايت',
  colName: 'الاسم', colSize: 'الحجم', colShare: 'النسبة', colFiles: 'الملفات', folders: 'المجلدات', largest: 'أكبر الملفات',
  trash: 'نقل {count} إلى سلة المحذوفات', trashed: 'نُقل {count} إلى سلة المحذوفات', failed: 'لم يُنقل {count}',
  rescan: 'فحص من جديد', reveal: 'إظهار في المجلد', close: 'إغلاق',
  unreadable: 'تعذرت قراءة {count} عنصر', stale: 'الأحجام من آخر فحص',
  protected: 'ملف نظام أو تطبيق: يبقى هنا',
};
const SV: Dict = {
  button: 'Diskkarta', title: 'Vad tar plats', scanning: 'Analyserar… {files} filer · {size}', stop: 'Stoppa',
  summary: '{size} i {files} filer och {dirs} mappar · {seconds} s', smallFiles: '{count} filer under 1 MB',
  colName: 'Namn', colSize: 'Storlek', colShare: 'Andel', colFiles: 'Filer', folders: 'Mappar', largest: 'Största filerna',
  trash: 'Flytta {count} till papperskorgen', trashed: '{count} flyttade till papperskorgen', failed: '{count} inte flyttade',
  rescan: 'Analysera igen', reveal: 'Visa i mappen', close: 'Stäng',
  unreadable: '{count} objekt kunde inte läsas', stale: 'Storlekar från senaste analysen',
  protected: 'System- eller programfil: stannar här',
};
const JA: Dict = {
  button: 'ディスクマップ', title: '容量を使っているもの', scanning: '解析中… {files} ファイル · {size}', stop: '停止',
  summary: '{files} ファイル、{dirs} フォルダーで {size} · {seconds} 秒', smallFiles: '1 MB 未満のファイル {count} 個',
  colName: '名前', colSize: 'サイズ', colShare: '割合', colFiles: 'ファイル数', folders: 'フォルダー', largest: '大きいファイル',
  trash: '{count} 個をごみ箱へ', trashed: '{count} 個をごみ箱へ移動しました', failed: '{count} 個は移動されませんでした',
  rescan: '再解析', reveal: 'フォルダーで表示', close: '閉じる',
  unreadable: '{count} 項目を読み取れませんでした', stale: '前回の解析時のサイズです',
  protected: 'システムまたはアプリのファイル：ここに残ります',
};
const KO: Dict = {
  button: '디스크 지도', title: '공간을 차지하는 것', scanning: '분석 중… 파일 {files}개 · {size}', stop: '중지',
  summary: '파일 {files}개, 폴더 {dirs}개에 {size} · {seconds}초', smallFiles: '1MB 미만 파일 {count}개',
  colName: '이름', colSize: '크기', colShare: '비율', colFiles: '파일', folders: '폴더', largest: '가장 큰 파일',
  trash: '{count}개를 휴지통으로 이동', trashed: '{count}개를 휴지통으로 이동함', failed: '{count}개 이동 안 됨',
  rescan: '다시 분석', reveal: '폴더에서 보기', close: '닫기',
  unreadable: '{count}개 항목을 읽을 수 없음', stale: '마지막 분석 시점의 크기',
  protected: '시스템 또는 앱 파일: 여기에 남습니다',
};
const ZH: Dict = {
  button: '磁盘地图', title: '是什么占用了空间', scanning: '正在分析… {files} 个文件 · {size}', stop: '停止',
  summary: '{files} 个文件、{dirs} 个文件夹共 {size} · {seconds} 秒', smallFiles: '{count} 个小于 1 MB 的文件',
  colName: '名称', colSize: '大小', colShare: '占比', colFiles: '文件数', folders: '文件夹', largest: '最大的文件',
  trash: '将 {count} 个移到回收站', trashed: '已将 {count} 个移到回收站', failed: '{count} 个未移动',
  rescan: '重新分析', reveal: '在文件夹中显示', close: '关闭',
  unreadable: '{count} 项无法读取', stale: '大小来自上次分析',
  protected: '系统或应用程序文件：保留在此处',
};

export const DISK_STRINGS: Record<AppLanguageCode, Dict> = {
  en: EN, fr: FR, es: ES, de: DE, it: IT, pt: PT, nl: NL, pl: PL, tr: TR, ru: RU, ar: AR,
  sv: SV, ja: JA, ko: KO, zh: ZH,
};

export const DISK_STRING_KEYS = Object.keys(EN) as DiskStringKey[];

export function diskString(lang: AppLanguageCode, key: DiskStringKey, vars?: Record<string, string | number>): string {
  const raw = DISK_STRINGS[lang]?.[key] ?? EN[key];
  if (!vars) return raw;
  return raw.replace(/\{(\w+)\}/g, (_m, name: string) => (vars[name] !== undefined ? String(vars[name]) : ''));
}
