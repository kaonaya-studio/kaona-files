import type { AppLanguageCode } from './translations';

/** Strings of the exact-duplicates finder (kept apart from translations.ts, like libraryStrings). */
const EN = {
  button: 'Find duplicates',
  title: 'Exact duplicates',
  scope: 'In {folder} and its subfolders',
  listing: 'Listing files… {count}',
  hashing: 'Comparing contents… {done} / {total}',
  none: 'No duplicates: every file here is unique.',
  summary: '{groups} groups · {wasted} can be freed · {scanned} files compared',
  copies: '{count} identical copies · {size} each',
  keepOldest: 'Keep the oldest',
  keepNewest: 'Keep the newest',
  keepShortest: 'Keep the shortest path',
  clear: 'Clear selection',
  kept: 'Kept',
  toRecycle: 'To Recycle Bin',
  reveal: 'Show in folder',
  apply: 'Move {count} to Recycle Bin',
  frees: 'frees {size}',
  done: '{count} moved to the Recycle Bin',
  failed: '{count} not moved',
  changed: 'Changed since the scan: not moved',
  stop: 'Stop',
  close: 'Close',
  safety: 'One copy of each file always stays. Files go to the Recycle Bin, never deleted for good.',
  protected: 'System or application folder: nothing is moved from here',
  choose: 'Nothing is ticked: choose which copy to keep with the buttons above, or tick the copies to remove.',
};

type Dict = typeof EN;
export type DupStringKey = keyof Dict;

const FR: Dict = {
  button: 'Chercher les doublons', title: 'Doublons exacts', scope: 'Dans {folder} et ses sous-dossiers',
  listing: 'Liste des fichiers… {count}', hashing: 'Comparaison des contenus… {done} / {total}',
  none: 'Aucun doublon : chaque fichier ici est unique.', summary: '{groups} groupes · {wasted} récupérables · {scanned} fichiers comparés',
  copies: '{count} copies identiques · {size} chacune', keepOldest: 'Garder le plus ancien', keepNewest: 'Garder le plus récent',
  keepShortest: 'Garder le chemin le plus court', clear: 'Tout décocher', kept: 'Gardé', toRecycle: 'À la corbeille',
  reveal: 'Afficher dans le dossier', apply: 'Mettre {count} à la corbeille', frees: 'libère {size}',
  done: '{count} mis à la corbeille', failed: '{count} non déplacés', changed: 'Modifié depuis l’analyse : non déplacé',
  stop: 'Arrêter', close: 'Fermer',
  safety: 'Une copie de chaque fichier reste toujours. Les fichiers vont à la corbeille, jamais supprimés pour de bon.',
  protected: 'Dossier du système ou d’une application : rien n’y est déplacé',
  choose: 'Rien n’est coché : choisissez la copie à garder avec les boutons ci-dessus, ou cochez les copies à retirer.',
};
const ES: Dict = {
  button: 'Buscar duplicados', title: 'Duplicados exactos', scope: 'En {folder} y sus subcarpetas',
  listing: 'Listando archivos… {count}', hashing: 'Comparando contenidos… {done} / {total}',
  none: 'Sin duplicados: cada archivo aquí es único.', summary: '{groups} grupos · {wasted} recuperables · {scanned} archivos comparados',
  copies: '{count} copias idénticas · {size} cada una', keepOldest: 'Conservar el más antiguo', keepNewest: 'Conservar el más reciente',
  keepShortest: 'Conservar la ruta más corta', clear: 'Quitar selección', kept: 'Conservado', toRecycle: 'A la papelera',
  reveal: 'Mostrar en la carpeta', apply: 'Mover {count} a la papelera', frees: 'libera {size}',
  done: '{count} movidos a la papelera', failed: '{count} no movidos', changed: 'Cambió desde el análisis: no movido',
  stop: 'Detener', close: 'Cerrar',
  safety: 'Siempre queda una copia de cada archivo. Van a la papelera, nunca se borran definitivamente.',
  protected: 'Carpeta del sistema o de una aplicación: no se mueve nada de aquí',
  choose: 'No hay nada marcado: elija qué copia conservar con los botones de arriba, o marque las copias que quiere quitar.',
};
const DE: Dict = {
  button: 'Duplikate suchen', title: 'Exakte Duplikate', scope: 'In {folder} und Unterordnern',
  listing: 'Dateien werden aufgelistet… {count}', hashing: 'Inhalte werden verglichen… {done} / {total}',
  none: 'Keine Duplikate: jede Datei hier ist einzigartig.', summary: '{groups} Gruppen · {wasted} frei machbar · {scanned} Dateien verglichen',
  copies: '{count} identische Kopien · je {size}', keepOldest: 'Älteste behalten', keepNewest: 'Neueste behalten',
  keepShortest: 'Kürzesten Pfad behalten', clear: 'Auswahl aufheben', kept: 'Behalten', toRecycle: 'In den Papierkorb',
  reveal: 'Im Ordner zeigen', apply: '{count} in den Papierkorb', frees: 'gibt {size} frei',
  done: '{count} in den Papierkorb verschoben', failed: '{count} nicht verschoben', changed: 'Seit der Prüfung geändert: nicht verschoben',
  stop: 'Stoppen', close: 'Schließen',
  safety: 'Eine Kopie jeder Datei bleibt immer. Dateien kommen in den Papierkorb, nie endgültig gelöscht.',
  protected: 'System- oder Programmordner: Hier wird nichts verschoben',
  choose: 'Nichts ist angekreuzt: Wählen Sie oben, welche Kopie bleibt, oder kreuzen Sie die zu entfernenden Kopien an.',
};
const IT: Dict = {
  button: 'Trova duplicati', title: 'Duplicati esatti', scope: 'In {folder} e sottocartelle',
  listing: 'Elenco dei file… {count}', hashing: 'Confronto dei contenuti… {done} / {total}',
  none: 'Nessun duplicato: ogni file qui è unico.', summary: '{groups} gruppi · {wasted} recuperabili · {scanned} file confrontati',
  copies: '{count} copie identiche · {size} ciascuna', keepOldest: 'Tieni il più vecchio', keepNewest: 'Tieni il più recente',
  keepShortest: 'Tieni il percorso più corto', clear: 'Deseleziona tutto', kept: 'Tenuto', toRecycle: 'Nel cestino',
  reveal: 'Mostra nella cartella', apply: 'Sposta {count} nel cestino', frees: 'libera {size}',
  done: '{count} spostati nel cestino', failed: '{count} non spostati', changed: 'Modificato dopo l’analisi: non spostato',
  stop: 'Ferma', close: 'Chiudi',
  safety: 'Resta sempre una copia di ogni file. I file vanno nel cestino, mai eliminati per sempre.',
  protected: 'Cartella di sistema o di un’applicazione: da qui non si sposta nulla',
  choose: 'Nulla è selezionato: scegli quale copia tenere con i pulsanti qui sopra, o seleziona le copie da rimuovere.',
};
const PT: Dict = {
  button: 'Procurar duplicados', title: 'Duplicados exatos', scope: 'Em {folder} e subpastas',
  listing: 'A listar ficheiros… {count}', hashing: 'A comparar conteúdos… {done} / {total}',
  none: 'Sem duplicados: cada ficheiro aqui é único.', summary: '{groups} grupos · {wasted} recuperáveis · {scanned} ficheiros comparados',
  copies: '{count} cópias idênticas · {size} cada', keepOldest: 'Manter o mais antigo', keepNewest: 'Manter o mais recente',
  keepShortest: 'Manter o caminho mais curto', clear: 'Limpar seleção', kept: 'Mantido', toRecycle: 'Para a reciclagem',
  reveal: 'Mostrar na pasta', apply: 'Mover {count} para a reciclagem', frees: 'liberta {size}',
  done: '{count} movidos para a reciclagem', failed: '{count} não movidos', changed: 'Alterado desde a análise: não movido',
  stop: 'Parar', close: 'Fechar',
  safety: 'Fica sempre uma cópia de cada ficheiro. Vão para a reciclagem, nunca apagados de vez.',
  protected: 'Pasta do sistema ou de uma aplicação: nada é movido daqui',
  choose: 'Nada está marcado: escolha a cópia a manter com os botões acima, ou marque as cópias a remover.',
};
const NL: Dict = {
  button: 'Dubbele bestanden zoeken', title: 'Exacte duplicaten', scope: 'In {folder} en submappen',
  listing: 'Bestanden opsommen… {count}', hashing: 'Inhoud vergelijken… {done} / {total}',
  none: 'Geen duplicaten: elk bestand hier is uniek.', summary: '{groups} groepen · {wasted} vrij te maken · {scanned} bestanden vergeleken',
  copies: '{count} identieke kopieën · elk {size}', keepOldest: 'Oudste houden', keepNewest: 'Nieuwste houden',
  keepShortest: 'Kortste pad houden', clear: 'Selectie wissen', kept: 'Behouden', toRecycle: 'Naar prullenbak',
  reveal: 'Tonen in map', apply: '{count} naar de prullenbak', frees: 'maakt {size} vrij',
  done: '{count} naar de prullenbak verplaatst', failed: '{count} niet verplaatst', changed: 'Gewijzigd sinds de scan: niet verplaatst',
  stop: 'Stoppen', close: 'Sluiten',
  safety: 'Er blijft altijd één kopie van elk bestand. Bestanden gaan naar de prullenbak, nooit definitief gewist.',
  protected: 'Systeem- of programmamap: hier wordt niets verplaatst',
  choose: 'Er is niets aangevinkt: kies hierboven welke kopie blijft, of vink de kopieën aan die weg mogen.',
};
const PL: Dict = {
  button: 'Znajdź duplikaty', title: 'Dokładne duplikaty', scope: 'W {folder} i podfolderach',
  listing: 'Lista plików… {count}', hashing: 'Porównywanie zawartości… {done} / {total}',
  none: 'Brak duplikatów: każdy plik tutaj jest unikalny.', summary: 'Grupy: {groups} · do odzyskania {wasted} · porównano plików: {scanned}',
  copies: 'Identyczne kopie: {count} · po {size}', keepOldest: 'Zachowaj najstarszy', keepNewest: 'Zachowaj najnowszy',
  keepShortest: 'Zachowaj najkrótszą ścieżkę', clear: 'Wyczyść wybór', kept: 'Zachowany', toRecycle: 'Do kosza',
  reveal: 'Pokaż w folderze', apply: 'Przenieś do kosza ({count})', frees: 'zwolni {size}',
  done: 'Przeniesiono do kosza: {count}', failed: 'Nie przeniesiono: {count}', changed: 'Zmieniony od skanowania: nie przeniesiono',
  stop: 'Zatrzymaj', close: 'Zamknij',
  safety: 'Zawsze zostaje jedna kopia każdego pliku. Pliki trafiają do kosza, nigdy nie są usuwane na stałe.',
  protected: 'Folder systemowy lub aplikacji: nic nie jest stąd przenoszone',
  choose: 'Nic nie jest zaznaczone: wybierz przyciskami powyżej, którą kopię zachować, albo zaznacz kopie do usunięcia.',
};
const TR: Dict = {
  button: 'Kopyaları bul', title: 'Birebir kopyalar', scope: '{folder} ve alt klasörlerinde',
  listing: 'Dosyalar listeleniyor… {count}', hashing: 'İçerikler karşılaştırılıyor… {done} / {total}',
  none: 'Kopya yok: buradaki her dosya benzersiz.', summary: '{groups} grup · {wasted} boşaltılabilir · {scanned} dosya karşılaştırıldı',
  copies: '{count} aynı kopya · her biri {size}', keepOldest: 'En eskiyi tut', keepNewest: 'En yeniyi tut',
  keepShortest: 'En kısa yolu tut', clear: 'Seçimi temizle', kept: 'Tutuldu', toRecycle: 'Geri dönüşüme',
  reveal: 'Klasörde göster', apply: '{count} dosyayı geri dönüşüm kutusuna taşı', frees: '{size} boşaltır',
  done: '{count} geri dönüşüm kutusuna taşındı', failed: '{count} taşınmadı', changed: 'Taramadan sonra değişti: taşınmadı',
  stop: 'Durdur', close: 'Kapat',
  safety: 'Her dosyanın bir kopyası her zaman kalır. Dosyalar geri dönüşüm kutusuna gider, kalıcı olarak silinmez.',
  protected: 'Sistem veya uygulama klasörü: buradan hiçbir şey taşınmaz',
  choose: 'Hiçbir şey işaretli değil: yukarıdaki düğmelerle hangi kopyanın kalacağını seçin veya kaldırılacak kopyaları işaretleyin.',
};
const RU: Dict = {
  button: 'Найти дубликаты', title: 'Точные дубликаты', scope: 'В {folder} и вложенных папках',
  listing: 'Список файлов… {count}', hashing: 'Сравнение содержимого… {done} / {total}',
  none: 'Дубликатов нет: каждый файл здесь уникален.', summary: 'Групп: {groups} · можно освободить {wasted} · сравнено файлов: {scanned}',
  copies: 'Одинаковых копий: {count} · по {size}', keepOldest: 'Оставить самый старый', keepNewest: 'Оставить самый новый',
  keepShortest: 'Оставить самый короткий путь', clear: 'Снять выбор', kept: 'Оставлен', toRecycle: 'В корзину',
  reveal: 'Показать в папке', apply: 'Переместить в корзину ({count})', frees: 'освободит {size}',
  done: 'Перемещено в корзину: {count}', failed: 'Не перемещено: {count}', changed: 'Изменён после проверки: не перемещён',
  stop: 'Остановить', close: 'Закрыть',
  safety: 'Одна копия каждого файла остаётся всегда. Файлы попадают в корзину и не удаляются навсегда.',
  protected: 'Системная папка или папка приложения: отсюда ничего не перемещается',
  choose: 'Ничего не отмечено: выберите кнопками выше, какую копию оставить, или отметьте копии для удаления.',
};
const AR: Dict = {
  button: 'البحث عن النسخ المكررة', title: 'نسخ مكررة تمامًا', scope: 'في {folder} ومجلداته الفرعية',
  listing: 'جارٍ سرد الملفات… {count}', hashing: 'جارٍ مقارنة المحتوى… {done} / {total}',
  none: 'لا توجد نسخ مكررة: كل ملف هنا فريد.', summary: '{groups} مجموعة · يمكن تحرير {wasted} · قورن {scanned} ملف',
  copies: '{count} نسخ متطابقة · {size} لكل منها', keepOldest: 'إبقاء الأقدم', keepNewest: 'إبقاء الأحدث',
  keepShortest: 'إبقاء أقصر مسار', clear: 'إلغاء التحديد', kept: 'مُبقى', toRecycle: 'إلى سلة المحذوفات',
  reveal: 'إظهار في المجلد', apply: 'نقل {count} إلى سلة المحذوفات', frees: 'يحرر {size}',
  done: 'نُقل {count} إلى سلة المحذوفات', failed: 'لم يُنقل {count}', changed: 'تغيّر بعد الفحص: لم يُنقل',
  stop: 'إيقاف', close: 'إغلاق',
  safety: 'تبقى دائمًا نسخة من كل ملف. تذهب الملفات إلى سلة المحذوفات ولا تُحذف نهائيًا.',
  protected: 'مجلد النظام أو أحد التطبيقات: لا يُنقل منه شيء',
  choose: 'لا شيء محدد: اختر النسخة التي تريد الاحتفاظ بها بالأزرار أعلاه، أو حدّد النسخ المراد إزالتها.',
};
const SV: Dict = {
  button: 'Hitta dubbletter', title: 'Exakta dubbletter', scope: 'I {folder} och undermappar',
  listing: 'Listar filer… {count}', hashing: 'Jämför innehåll… {done} / {total}',
  none: 'Inga dubbletter: varje fil här är unik.', summary: '{groups} grupper · {wasted} kan frigöras · {scanned} filer jämförda',
  copies: '{count} identiska kopior · {size} var', keepOldest: 'Behåll den äldsta', keepNewest: 'Behåll den nyaste',
  keepShortest: 'Behåll kortaste sökvägen', clear: 'Rensa markering', kept: 'Behålls', toRecycle: 'Till papperskorgen',
  reveal: 'Visa i mappen', apply: 'Flytta {count} till papperskorgen', frees: 'frigör {size}',
  done: '{count} flyttade till papperskorgen', failed: '{count} inte flyttade', changed: 'Ändrad sedan sökningen: inte flyttad',
  stop: 'Stoppa', close: 'Stäng',
  safety: 'En kopia av varje fil finns alltid kvar. Filerna hamnar i papperskorgen, aldrig raderade för gott.',
  protected: 'System- eller programmapp: inget flyttas härifrån',
  choose: 'Inget är markerat: välj vilken kopia som ska behållas med knapparna ovan, eller markera kopiorna som ska tas bort.',
};
const JA: Dict = {
  button: '重複を探す', title: '完全な重複', scope: '{folder} とそのサブフォルダー',
  listing: 'ファイルを一覧中… {count}', hashing: '内容を比較中… {done} / {total}',
  none: '重複はありません。ここのファイルはすべて一意です。', summary: '{groups} グループ · {wasted} 解放可能 · {scanned} ファイルを比較',
  copies: '同一のコピー {count} 個 · 各 {size}', keepOldest: '最も古いものを残す', keepNewest: '最も新しいものを残す',
  keepShortest: '最も短いパスを残す', clear: '選択を解除', kept: '残す', toRecycle: 'ごみ箱へ',
  reveal: 'フォルダーで表示', apply: '{count} 個をごみ箱へ移動', frees: '{size} を解放',
  done: '{count} 個をごみ箱へ移動しました', failed: '{count} 個は移動されませんでした', changed: '確認後に変更されたため移動しません',
  stop: '停止', close: '閉じる',
  safety: '各ファイルのコピーが必ず 1 つ残ります。ファイルはごみ箱へ移動され、完全には削除されません。',
  protected: 'システムまたはアプリのフォルダー：ここからは何も移動しません',
  choose: '何も選択されていません。上のボタンで残すコピーを選ぶか、削除するコピーにチェックを入れてください。',
};
const KO: Dict = {
  button: '중복 찾기', title: '완전 중복', scope: '{folder} 및 하위 폴더',
  listing: '파일 목록 작성 중… {count}', hashing: '내용 비교 중… {done} / {total}',
  none: '중복 없음: 여기의 모든 파일이 고유합니다.', summary: '그룹 {groups}개 · {wasted} 확보 가능 · 파일 {scanned}개 비교',
  copies: '동일한 사본 {count}개 · 각 {size}', keepOldest: '가장 오래된 것 유지', keepNewest: '가장 최신 것 유지',
  keepShortest: '가장 짧은 경로 유지', clear: '선택 해제', kept: '유지', toRecycle: '휴지통으로',
  reveal: '폴더에서 보기', apply: '{count}개를 휴지통으로 이동', frees: '{size} 확보',
  done: '{count}개를 휴지통으로 이동함', failed: '{count}개 이동 안 됨', changed: '검사 후 변경됨: 이동 안 됨',
  stop: '중지', close: '닫기',
  safety: '각 파일의 사본 하나는 항상 남습니다. 파일은 휴지통으로 이동하며 영구 삭제되지 않습니다.',
  protected: '시스템 또는 앱 폴더: 여기서는 아무것도 이동하지 않습니다',
  choose: '선택된 항목이 없습니다. 위 버튼으로 남길 사본을 고르거나 제거할 사본을 선택하세요.',
};
const ZH: Dict = {
  button: '查找重复文件', title: '完全重复的文件', scope: '在 {folder} 及其子文件夹中',
  listing: '正在列出文件… {count}', hashing: '正在比较内容… {done} / {total}',
  none: '没有重复：这里的每个文件都是唯一的。', summary: '{groups} 组 · 可释放 {wasted} · 已比较 {scanned} 个文件',
  copies: '{count} 个相同副本 · 每个 {size}', keepOldest: '保留最早的', keepNewest: '保留最新的',
  keepShortest: '保留路径最短的', clear: '清除选择', kept: '保留', toRecycle: '移到回收站',
  reveal: '在文件夹中显示', apply: '将 {count} 个移到回收站', frees: '释放 {size}',
  done: '已将 {count} 个移到回收站', failed: '{count} 个未移动', changed: '扫描后已更改：未移动',
  stop: '停止', close: '关闭',
  safety: '每个文件始终保留一个副本。文件进入回收站，不会被永久删除。',
  protected: '系统或应用程序文件夹：不会移动其中的任何内容',
  choose: '未勾选任何内容：请用上方按钮选择要保留的副本，或勾选要移除的副本。',
};

export const DUP_STRINGS: Record<AppLanguageCode, Dict> = {
  en: EN, fr: FR, es: ES, de: DE, it: IT, pt: PT, nl: NL, pl: PL, tr: TR, ru: RU, ar: AR,
  sv: SV, ja: JA, ko: KO, zh: ZH,
};

export const DUP_STRING_KEYS = Object.keys(EN) as DupStringKey[];

export function dupString(lang: AppLanguageCode, key: DupStringKey, vars?: Record<string, string | number>): string {
  const raw = DUP_STRINGS[lang]?.[key] ?? EN[key];
  if (!vars) return raw;
  return raw.replace(/\{(\w+)\}/g, (_m, name: string) => (vars[name] !== undefined ? String(vars[name]) : ''));
}
