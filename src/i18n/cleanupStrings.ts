import type { AppLanguageCode } from './translations';

/** Strings of "Free up space" (kept apart from translations.ts, like diskStrings). */
const EN = {
  button: 'Free up space',
  title: 'Free up space',
  scanning: 'Looking at temporary files and caches…',
  note: 'Everything goes to the Recycle Bin, so it can be restored. The space is freed when you empty the Recycle Bin.',
  groupSystem: 'Windows',
  groupBrowsers: 'Browsers',
  groupDeveloper: 'Developer caches',
  temp: 'Temporary files (unchanged for a day)',
  crashDumps: 'Crash dumps',
  errorReports: 'Windows error reports',
  chrome: 'Google Chrome cache',
  edge: 'Microsoft Edge cache',
  brave: 'Brave cache',
  vivaldi: 'Vivaldi cache',
  firefox: 'Firefox cache',
  npm: 'npm cache',
  pip: 'pip cache',
  yarn: 'Yarn cache',
  files: '{count} files',
  busy: 'In use: close the browser first',
  nothing: 'Nothing to clean up',
  start: 'Move {size} to Recycle Bin',
  running: 'Moving {done} / {total}…',
  done: '{count} items moved to the Recycle Bin',
  failed: '{count} not moved (in use)',
  tooBig: '{count} too large for the Recycle Bin, left in place',
  rescan: 'Look again',
  close: 'Close',
};

type Dict = typeof EN;
export type CleanupStringKey = keyof Dict;

const FR: Dict = {
  button: 'Libérer de la place', title: 'Libérer de la place', scanning: 'Recherche des fichiers temporaires et des caches…',
  note: 'Tout va à la corbeille et peut être restauré. La place est libérée quand vous videz la corbeille.',
  groupSystem: 'Windows', groupBrowsers: 'Navigateurs', groupDeveloper: 'Caches de développement',
  temp: 'Fichiers temporaires (inchangés depuis un jour)', crashDumps: 'Vidages après plantage', errorReports: 'Rapports d’erreurs Windows',
  chrome: 'Cache de Google Chrome', edge: 'Cache de Microsoft Edge', brave: 'Cache de Brave', vivaldi: 'Cache de Vivaldi', firefox: 'Cache de Firefox',
  npm: 'Cache npm', pip: 'Cache pip', yarn: 'Cache Yarn', files: '{count} fichiers',
  busy: 'Utilisé : fermez d’abord le navigateur', nothing: 'Rien à nettoyer', start: 'Mettre {size} à la corbeille',
  running: 'Déplacement {done} / {total}…', done: '{count} éléments mis à la corbeille', failed: '{count} non déplacés (utilisés)',
  tooBig: '{count} trop gros pour la corbeille, laissés en place',
  rescan: 'Chercher à nouveau', close: 'Fermer',
};
const ES: Dict = {
  button: 'Liberar espacio', title: 'Liberar espacio', scanning: 'Buscando archivos temporales y cachés…',
  note: 'Todo va a la papelera y se puede restaurar. El espacio se libera al vaciar la papelera.',
  groupSystem: 'Windows', groupBrowsers: 'Navegadores', groupDeveloper: 'Cachés de desarrollo',
  temp: 'Archivos temporales (sin cambios desde hace un día)', crashDumps: 'Volcados de bloqueo', errorReports: 'Informes de errores de Windows',
  chrome: 'Caché de Google Chrome', edge: 'Caché de Microsoft Edge', brave: 'Caché de Brave', vivaldi: 'Caché de Vivaldi', firefox: 'Caché de Firefox',
  npm: 'Caché de npm', pip: 'Caché de pip', yarn: 'Caché de Yarn', files: '{count} archivos',
  busy: 'En uso: cierre primero el navegador', nothing: 'Nada que limpiar', start: 'Mover {size} a la papelera',
  running: 'Moviendo {done} / {total}…', done: '{count} elementos movidos a la papelera', failed: '{count} sin mover (en uso)',
  tooBig: '{count} demasiado grandes para la papelera, se quedan',
  rescan: 'Buscar de nuevo', close: 'Cerrar',
};
const DE: Dict = {
  button: 'Speicher freigeben', title: 'Speicher freigeben', scanning: 'Temporäre Dateien und Caches werden gesucht…',
  note: 'Alles kommt in den Papierkorb und lässt sich wiederherstellen. Der Platz wird frei, wenn Sie den Papierkorb leeren.',
  groupSystem: 'Windows', groupBrowsers: 'Browser', groupDeveloper: 'Entwickler-Caches',
  temp: 'Temporäre Dateien (seit einem Tag unverändert)', crashDumps: 'Absturzabbilder', errorReports: 'Windows-Fehlerberichte',
  chrome: 'Google-Chrome-Cache', edge: 'Microsoft-Edge-Cache', brave: 'Brave-Cache', vivaldi: 'Vivaldi-Cache', firefox: 'Firefox-Cache',
  npm: 'npm-Cache', pip: 'pip-Cache', yarn: 'Yarn-Cache', files: '{count} Dateien',
  busy: 'In Gebrauch: zuerst den Browser schließen', nothing: 'Nichts aufzuräumen', start: '{size} in den Papierkorb',
  running: 'Verschieben {done} / {total}…', done: '{count} Elemente in den Papierkorb verschoben', failed: '{count} nicht verschoben (in Gebrauch)',
  tooBig: '{count} zu groß für den Papierkorb, bleiben liegen',
  rescan: 'Erneut suchen', close: 'Schließen',
};
const IT: Dict = {
  button: 'Libera spazio', title: 'Libera spazio', scanning: 'Ricerca di file temporanei e cache…',
  note: 'Tutto va nel cestino e si può ripristinare. Lo spazio si libera quando svuoti il cestino.',
  groupSystem: 'Windows', groupBrowsers: 'Browser', groupDeveloper: 'Cache per sviluppatori',
  temp: 'File temporanei (invariati da un giorno)', crashDumps: 'Dump degli arresti anomali', errorReports: 'Segnalazioni errori di Windows',
  chrome: 'Cache di Google Chrome', edge: 'Cache di Microsoft Edge', brave: 'Cache di Brave', vivaldi: 'Cache di Vivaldi', firefox: 'Cache di Firefox',
  npm: 'Cache npm', pip: 'Cache pip', yarn: 'Cache Yarn', files: '{count} file',
  busy: 'In uso: chiudi prima il browser', nothing: 'Niente da pulire', start: 'Sposta {size} nel cestino',
  running: 'Spostamento {done} / {total}…', done: '{count} elementi spostati nel cestino', failed: '{count} non spostati (in uso)',
  tooBig: '{count} troppo grandi per il cestino, lasciati al loro posto',
  rescan: 'Cerca di nuovo', close: 'Chiudi',
};
const PT: Dict = {
  button: 'Libertar espaço', title: 'Libertar espaço', scanning: 'A procurar ficheiros temporários e caches…',
  note: 'Tudo vai para a reciclagem e pode ser restaurado. O espaço é libertado quando esvaziar a reciclagem.',
  groupSystem: 'Windows', groupBrowsers: 'Navegadores', groupDeveloper: 'Caches de programação',
  temp: 'Ficheiros temporários (sem alterações há um dia)', crashDumps: 'Despejos de falhas', errorReports: 'Relatórios de erros do Windows',
  chrome: 'Cache do Google Chrome', edge: 'Cache do Microsoft Edge', brave: 'Cache do Brave', vivaldi: 'Cache do Vivaldi', firefox: 'Cache do Firefox',
  npm: 'Cache do npm', pip: 'Cache do pip', yarn: 'Cache do Yarn', files: '{count} ficheiros',
  busy: 'Em uso: feche primeiro o navegador', nothing: 'Nada para limpar', start: 'Mover {size} para a reciclagem',
  running: 'A mover {done} / {total}…', done: '{count} itens movidos para a reciclagem', failed: '{count} não movidos (em uso)',
  tooBig: '{count} grandes demais para a reciclagem, ficam no lugar',
  rescan: 'Procurar de novo', close: 'Fechar',
};
const NL: Dict = {
  button: 'Ruimte vrijmaken', title: 'Ruimte vrijmaken', scanning: 'Tijdelijke bestanden en caches zoeken…',
  note: 'Alles gaat naar de prullenbak en kan worden teruggezet. De ruimte komt vrij als u de prullenbak leegt.',
  groupSystem: 'Windows', groupBrowsers: 'Browsers', groupDeveloper: 'Ontwikkelaarscaches',
  temp: 'Tijdelijke bestanden (een dag ongewijzigd)', crashDumps: 'Crashdumps', errorReports: 'Windows-foutrapporten',
  chrome: 'Cache van Google Chrome', edge: 'Cache van Microsoft Edge', brave: 'Cache van Brave', vivaldi: 'Cache van Vivaldi', firefox: 'Cache van Firefox',
  npm: 'npm-cache', pip: 'pip-cache', yarn: 'Yarn-cache', files: '{count} bestanden',
  busy: 'In gebruik: sluit eerst de browser', nothing: 'Niets op te ruimen', start: '{size} naar de prullenbak',
  running: 'Verplaatsen {done} / {total}…', done: '{count} items naar de prullenbak verplaatst', failed: '{count} niet verplaatst (in gebruik)',
  tooBig: '{count} te groot voor de prullenbak, blijven staan',
  rescan: 'Opnieuw zoeken', close: 'Sluiten',
};
const PL: Dict = {
  button: 'Zwolnij miejsce', title: 'Zwolnij miejsce', scanning: 'Szukanie plików tymczasowych i pamięci podręcznej…',
  note: 'Wszystko trafia do kosza i można to przywrócić. Miejsce zwalnia się po opróżnieniu kosza.',
  groupSystem: 'Windows', groupBrowsers: 'Przeglądarki', groupDeveloper: 'Pamięć podręczna narzędzi programisty',
  temp: 'Pliki tymczasowe (bez zmian od doby)', crashDumps: 'Zrzuty awarii', errorReports: 'Raporty błędów Windows',
  chrome: 'Pamięć podręczna Google Chrome', edge: 'Pamięć podręczna Microsoft Edge', brave: 'Pamięć podręczna Brave', vivaldi: 'Pamięć podręczna Vivaldi', firefox: 'Pamięć podręczna Firefox',
  npm: 'Pamięć podręczna npm', pip: 'Pamięć podręczna pip', yarn: 'Pamięć podręczna Yarn', files: 'Pliki: {count}',
  busy: 'W użyciu: najpierw zamknij przeglądarkę', nothing: 'Nie ma czego czyścić', start: 'Przenieś {size} do kosza',
  running: 'Przenoszenie {done} / {total}…', done: 'Przeniesiono do kosza: {count}', failed: 'Nie przeniesiono (w użyciu): {count}',
  tooBig: 'Za duże dla kosza, pozostawione: {count}',
  rescan: 'Szukaj ponownie', close: 'Zamknij',
};
const TR: Dict = {
  button: 'Yer aç', title: 'Yer aç', scanning: 'Geçici dosyalar ve önbellekler aranıyor…',
  note: 'Her şey Geri Dönüşüm Kutusu’na gider ve geri yüklenebilir. Yer, kutuyu boşalttığınızda açılır.',
  groupSystem: 'Windows', groupBrowsers: 'Tarayıcılar', groupDeveloper: 'Geliştirici önbellekleri',
  temp: 'Geçici dosyalar (bir gündür değişmemiş)', crashDumps: 'Çökme dökümleri', errorReports: 'Windows hata raporları',
  chrome: 'Google Chrome önbelleği', edge: 'Microsoft Edge önbelleği', brave: 'Brave önbelleği', vivaldi: 'Vivaldi önbelleği', firefox: 'Firefox önbelleği',
  npm: 'npm önbelleği', pip: 'pip önbelleği', yarn: 'Yarn önbelleği', files: '{count} dosya',
  busy: 'Kullanımda: önce tarayıcıyı kapatın', nothing: 'Temizlenecek bir şey yok', start: '{size} Geri Dönüşüm Kutusu’na taşı',
  running: 'Taşınıyor {done} / {total}…', done: '{count} öğe Geri Dönüşüm Kutusu’na taşındı', failed: '{count} taşınamadı (kullanımda)',
  tooBig: '{count} öğe Geri Dönüşüm Kutusu için çok büyük, yerinde bırakıldı',
  rescan: 'Yeniden ara', close: 'Kapat',
};
const RU: Dict = {
  button: 'Освободить место', title: 'Освободить место', scanning: 'Поиск временных файлов и кэшей…',
  note: 'Всё отправляется в корзину и может быть восстановлено. Место освобождается, когда вы очищаете корзину.',
  groupSystem: 'Windows', groupBrowsers: 'Браузеры', groupDeveloper: 'Кэши разработчика',
  temp: 'Временные файлы (без изменений сутки)', crashDumps: 'Дампы сбоев', errorReports: 'Отчёты об ошибках Windows',
  chrome: 'Кэш Google Chrome', edge: 'Кэш Microsoft Edge', brave: 'Кэш Brave', vivaldi: 'Кэш Vivaldi', firefox: 'Кэш Firefox',
  npm: 'Кэш npm', pip: 'Кэш pip', yarn: 'Кэш Yarn', files: 'Файлов: {count}',
  busy: 'Используется: сначала закройте браузер', nothing: 'Нечего очищать', start: 'Отправить {size} в корзину',
  running: 'Перемещение {done} / {total}…', done: 'Отправлено в корзину: {count}', failed: 'Не перемещено (используется): {count}',
  tooBig: 'Слишком велики для корзины, оставлены: {count}',
  rescan: 'Искать снова', close: 'Закрыть',
};
const AR: Dict = {
  button: 'تحرير مساحة', title: 'تحرير مساحة', scanning: 'جارٍ البحث عن الملفات المؤقتة وذاكرات التخزين المؤقت…',
  note: 'يذهب كل شيء إلى سلة المحذوفات ويمكن استعادته. تتحرر المساحة عند إفراغ السلة.',
  groupSystem: 'Windows', groupBrowsers: 'المتصفحات', groupDeveloper: 'ذاكرات المطورين المؤقتة',
  temp: 'الملفات المؤقتة (لم تتغير منذ يوم)', crashDumps: 'ملفات تفريغ الأعطال', errorReports: 'تقارير أخطاء Windows',
  chrome: 'ذاكرة Google Chrome المؤقتة', edge: 'ذاكرة Microsoft Edge المؤقتة', brave: 'ذاكرة Brave المؤقتة', vivaldi: 'ذاكرة Vivaldi المؤقتة', firefox: 'ذاكرة Firefox المؤقتة',
  npm: 'ذاكرة npm المؤقتة', pip: 'ذاكرة pip المؤقتة', yarn: 'ذاكرة Yarn المؤقتة', files: '{count} ملف',
  busy: 'قيد الاستخدام: أغلق المتصفح أولاً', nothing: 'لا شيء للتنظيف', start: 'نقل {size} إلى سلة المحذوفات',
  running: 'جارٍ النقل {done} / {total}…', done: 'نُقل {count} عنصر إلى سلة المحذوفات', failed: 'لم يُنقل {count} (قيد الاستخدام)',
  tooBig: '{count} أكبر من سعة سلة المحذوفات، تُركت في مكانها',
  rescan: 'البحث مجدداً', close: 'إغلاق',
};
const SV: Dict = {
  button: 'Frigör utrymme', title: 'Frigör utrymme', scanning: 'Letar efter tillfälliga filer och cacheminnen…',
  note: 'Allt hamnar i papperskorgen och kan återställas. Utrymmet frigörs när du tömmer papperskorgen.',
  groupSystem: 'Windows', groupBrowsers: 'Webbläsare', groupDeveloper: 'Utvecklarcacheminnen',
  temp: 'Tillfälliga filer (oförändrade i ett dygn)', crashDumps: 'Kraschdumpar', errorReports: 'Windows-felrapporter',
  chrome: 'Google Chromes cache', edge: 'Microsoft Edges cache', brave: 'Braves cache', vivaldi: 'Vivaldis cache', firefox: 'Firefox cache',
  npm: 'npm-cache', pip: 'pip-cache', yarn: 'Yarn-cache', files: '{count} filer',
  busy: 'Används: stäng webbläsaren först', nothing: 'Inget att rensa', start: 'Flytta {size} till papperskorgen',
  running: 'Flyttar {done} / {total}…', done: '{count} objekt flyttade till papperskorgen', failed: '{count} inte flyttade (används)',
  tooBig: '{count} för stora för papperskorgen, lämnas kvar',
  rescan: 'Leta igen', close: 'Stäng',
};
const JA: Dict = {
  button: '空き容量を増やす', title: '空き容量を増やす', scanning: '一時ファイルとキャッシュを確認しています…',
  note: 'すべてごみ箱に移動するので元に戻せます。ごみ箱を空にすると容量が空きます。',
  groupSystem: 'Windows', groupBrowsers: 'ブラウザー', groupDeveloper: '開発者向けキャッシュ',
  temp: '一時ファイル（1 日以上変更なし）', crashDumps: 'クラッシュダンプ', errorReports: 'Windows エラー報告',
  chrome: 'Google Chrome のキャッシュ', edge: 'Microsoft Edge のキャッシュ', brave: 'Brave のキャッシュ', vivaldi: 'Vivaldi のキャッシュ', firefox: 'Firefox のキャッシュ',
  npm: 'npm のキャッシュ', pip: 'pip のキャッシュ', yarn: 'Yarn のキャッシュ', files: '{count} ファイル',
  busy: '使用中：先にブラウザーを閉じてください', nothing: '整理するものはありません', start: '{size} をごみ箱へ移動',
  running: '移動中 {done} / {total}…', done: '{count} 項目をごみ箱へ移動しました', failed: '{count} 項目は移動できませんでした（使用中）',
  tooBig: '{count} 項目はごみ箱に入らないため残します',
  rescan: '再確認', close: '閉じる',
};
const KO: Dict = {
  button: '공간 확보', title: '공간 확보', scanning: '임시 파일과 캐시를 찾는 중…',
  note: '모두 휴지통으로 이동하므로 복원할 수 있습니다. 휴지통을 비우면 공간이 확보됩니다.',
  groupSystem: 'Windows', groupBrowsers: '브라우저', groupDeveloper: '개발자 캐시',
  temp: '임시 파일(하루 동안 변경 없음)', crashDumps: '충돌 덤프', errorReports: 'Windows 오류 보고서',
  chrome: 'Google Chrome 캐시', edge: 'Microsoft Edge 캐시', brave: 'Brave 캐시', vivaldi: 'Vivaldi 캐시', firefox: 'Firefox 캐시',
  npm: 'npm 캐시', pip: 'pip 캐시', yarn: 'Yarn 캐시', files: '파일 {count}개',
  busy: '사용 중: 먼저 브라우저를 닫으세요', nothing: '정리할 항목 없음', start: '{size} 휴지통으로 이동',
  running: '이동 중 {done} / {total}…', done: '{count}개 항목을 휴지통으로 이동함', failed: '{count}개 이동 안 됨(사용 중)',
  tooBig: '{count}개는 휴지통에 비해 너무 커서 그대로 둠',
  rescan: '다시 찾기', close: '닫기',
};
const ZH: Dict = {
  button: '释放空间', title: '释放空间', scanning: '正在查找临时文件和缓存…',
  note: '所有内容都会移到回收站，可以还原。清空回收站后才会释放空间。',
  groupSystem: 'Windows', groupBrowsers: '浏览器', groupDeveloper: '开发者缓存',
  temp: '临时文件（一天内未更改）', crashDumps: '崩溃转储', errorReports: 'Windows 错误报告',
  chrome: 'Google Chrome 缓存', edge: 'Microsoft Edge 缓存', brave: 'Brave 缓存', vivaldi: 'Vivaldi 缓存', firefox: 'Firefox 缓存',
  npm: 'npm 缓存', pip: 'pip 缓存', yarn: 'Yarn 缓存', files: '{count} 个文件',
  busy: '正在使用：请先关闭浏览器', nothing: '没有需要清理的内容', start: '将 {size} 移到回收站',
  running: '正在移动 {done} / {total}…', done: '已将 {count} 项移到回收站', failed: '{count} 项未移动（正在使用）',
  tooBig: '{count} 项太大，无法放入回收站，保留原处',
  rescan: '重新查找', close: '关闭',
};

export const CLEANUP_STRINGS: Record<AppLanguageCode, Dict> = {
  en: EN, fr: FR, es: ES, de: DE, it: IT, pt: PT, nl: NL, pl: PL, tr: TR, ru: RU, ar: AR,
  sv: SV, ja: JA, ko: KO, zh: ZH,
};

export const CLEANUP_STRING_KEYS = Object.keys(EN) as CleanupStringKey[];

export function cleanupString(lang: AppLanguageCode, key: CleanupStringKey, vars?: Record<string, string | number>): string {
  const raw = CLEANUP_STRINGS[lang]?.[key] ?? EN[key];
  if (!vars) return raw;
  return raw.replace(/\{(\w+)\}/g, (_m, name: string) => (vars[name] !== undefined ? String(vars[name]) : ''));
}

/** Label of a category id; an unknown id (a newer Electron side) shows as is. */
export function cleanupCategoryLabel(lang: AppLanguageCode, id: string): string {
  return (CLEANUP_STRING_KEYS as string[]).includes(id) ? cleanupString(lang, id as CleanupStringKey) : id;
}
