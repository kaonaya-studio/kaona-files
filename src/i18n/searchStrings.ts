import type { AppLanguageCode } from './translations';

/** Strings of "search everywhere" in the Library (kept apart, like libraryStrings). */
const EN = {
  everywhere: 'Search everywhere',
  backToFolder: 'Back to this folder',
  placeholder: 'Search every indexed file…',
  indexed: '{count} items indexed',
  updated: 'updated {ago}',
  building: 'Indexing… {count} items',
  firstBuild: 'Building the index for the first time. Results appear as soon as it is ready.',
  rebuild: 'Update now',
  scope: 'Indexed places',
  always: 'Always indexed: home folder, known folders and your folders',
  drives: 'Whole drives (can take a few minutes)',
  skipped: 'Never indexed: {list}',
  localOnly: 'The index stays on this computer.',
  results: '{count} results',
  best: 'best {shown} of {total} shown',
  tips: 'Tips: ext:pdf · folder: · "exact words" · *.jpg · folder\\name',
  noResult: 'Nothing found in the index',
};

type Dict = typeof EN;
export type SearchStringKey = keyof Dict;

const FR: Dict = {
  everywhere: 'Chercher partout', backToFolder: 'Revenir à ce dossier', placeholder: 'Chercher dans tous les fichiers indexés…',
  indexed: '{count} éléments indexés', updated: 'mis à jour {ago}', building: 'Indexation… {count} éléments',
  firstBuild: 'Première indexation en cours. Les résultats arrivent dès qu’elle est prête.', rebuild: 'Mettre à jour',
  scope: 'Lieux indexés', always: 'Toujours indexés : dossier personnel, dossiers connus et vos dossiers',
  drives: 'Disques entiers (peut prendre quelques minutes)', skipped: 'Jamais indexés : {list}',
  localOnly: 'L’index reste sur cet ordinateur.', results: '{count} résultats', best: '{shown} meilleurs sur {total}',
  tips: 'Astuces : ext:pdf · dossier: · "mots exacts" · *.jpg · dossier\\nom', noResult: 'Rien trouvé dans l’index',
};
const ES: Dict = {
  everywhere: 'Buscar en todo', backToFolder: 'Volver a esta carpeta', placeholder: 'Buscar en todos los archivos indexados…',
  indexed: '{count} elementos indexados', updated: 'actualizado {ago}', building: 'Indexando… {count} elementos',
  firstBuild: 'Creando el índice por primera vez. Los resultados aparecerán en cuanto esté listo.', rebuild: 'Actualizar ahora',
  scope: 'Lugares indexados', always: 'Siempre indexados: carpeta personal, carpetas conocidas y tus carpetas',
  drives: 'Discos completos (puede tardar unos minutos)', skipped: 'Nunca indexados: {list}',
  localOnly: 'El índice se queda en este ordenador.', results: '{count} resultados', best: 'los {shown} mejores de {total}',
  tips: 'Consejos: ext:pdf · folder: · "palabras exactas" · *.jpg · carpeta\\nombre', noResult: 'Nada en el índice',
};
const DE: Dict = {
  everywhere: 'Überall suchen', backToFolder: 'Zurück zu diesem Ordner', placeholder: 'Alle indexierten Dateien durchsuchen…',
  indexed: '{count} Elemente indexiert', updated: 'aktualisiert {ago}', building: 'Indexierung… {count} Elemente',
  firstBuild: 'Der Index wird zum ersten Mal erstellt. Ergebnisse erscheinen, sobald er bereit ist.', rebuild: 'Jetzt aktualisieren',
  scope: 'Indexierte Orte', always: 'Immer indexiert: Benutzerordner, bekannte Ordner und deine Ordner',
  drives: 'Ganze Laufwerke (kann einige Minuten dauern)', skipped: 'Nie indexiert: {list}',
  localOnly: 'Der Index bleibt auf diesem Computer.', results: '{count} Ergebnisse', best: 'die besten {shown} von {total}',
  tips: 'Tipps: ext:pdf · folder: · "genaue Wörter" · *.jpg · ordner\\name', noResult: 'Nichts im Index gefunden',
};
const IT: Dict = {
  everywhere: 'Cerca ovunque', backToFolder: 'Torna a questa cartella', placeholder: 'Cerca in tutti i file indicizzati…',
  indexed: '{count} elementi indicizzati', updated: 'aggiornato {ago}', building: 'Indicizzazione… {count} elementi',
  firstBuild: 'Prima indicizzazione in corso. I risultati arrivano appena è pronta.', rebuild: 'Aggiorna ora',
  scope: 'Luoghi indicizzati', always: 'Sempre indicizzati: cartella personale, cartelle note e le tue cartelle',
  drives: 'Dischi interi (può richiedere qualche minuto)', skipped: 'Mai indicizzati: {list}',
  localOnly: 'L’indice resta su questo computer.', results: '{count} risultati', best: 'i migliori {shown} su {total}',
  tips: 'Suggerimenti: ext:pdf · folder: · "parole esatte" · *.jpg · cartella\\nome', noResult: 'Niente nell’indice',
};
const PT: Dict = {
  everywhere: 'Procurar em tudo', backToFolder: 'Voltar a esta pasta', placeholder: 'Procurar em todos os ficheiros indexados…',
  indexed: '{count} itens indexados', updated: 'atualizado {ago}', building: 'A indexar… {count} itens',
  firstBuild: 'A criar o índice pela primeira vez. Os resultados surgem assim que estiver pronto.', rebuild: 'Atualizar agora',
  scope: 'Locais indexados', always: 'Sempre indexados: pasta pessoal, pastas conhecidas e as suas pastas',
  drives: 'Discos inteiros (pode demorar alguns minutos)', skipped: 'Nunca indexados: {list}',
  localOnly: 'O índice fica neste computador.', results: '{count} resultados', best: 'os {shown} melhores de {total}',
  tips: 'Dicas: ext:pdf · folder: · "palavras exatas" · *.jpg · pasta\\nome', noResult: 'Nada no índice',
};
const NL: Dict = {
  everywhere: 'Overal zoeken', backToFolder: 'Terug naar deze map', placeholder: 'Zoek in alle geïndexeerde bestanden…',
  indexed: '{count} items geïndexeerd', updated: 'bijgewerkt {ago}', building: 'Indexeren… {count} items',
  firstBuild: 'De index wordt voor het eerst opgebouwd. Resultaten verschijnen zodra hij klaar is.', rebuild: 'Nu bijwerken',
  scope: 'Geïndexeerde plaatsen', always: 'Altijd geïndexeerd: thuismap, bekende mappen en je eigen mappen',
  drives: 'Hele schijven (kan enkele minuten duren)', skipped: 'Nooit geïndexeerd: {list}',
  localOnly: 'De index blijft op deze computer.', results: '{count} resultaten', best: 'beste {shown} van {total}',
  tips: 'Tips: ext:pdf · folder: · "exacte woorden" · *.jpg · map\\naam', noResult: 'Niets gevonden in de index',
};
const PL: Dict = {
  everywhere: 'Szukaj wszędzie', backToFolder: 'Wróć do tego folderu', placeholder: 'Szukaj we wszystkich zindeksowanych plikach…',
  indexed: 'Zindeksowano: {count}', updated: 'aktualizacja {ago}', building: 'Indeksowanie… {count}',
  firstBuild: 'Pierwsze tworzenie indeksu. Wyniki pojawią się, gdy będzie gotowy.', rebuild: 'Aktualizuj teraz',
  scope: 'Indeksowane miejsca', always: 'Zawsze indeksowane: folder domowy, znane foldery i twoje foldery',
  drives: 'Całe dyski (może potrwać kilka minut)', skipped: 'Nigdy nieindeksowane: {list}',
  localOnly: 'Indeks zostaje na tym komputerze.', results: 'Wyniki: {count}', best: 'najlepsze {shown} z {total}',
  tips: 'Wskazówki: ext:pdf · folder: · "dokładne słowa" · *.jpg · folder\\nazwa', noResult: 'Nic nie znaleziono w indeksie',
};
const TR: Dict = {
  everywhere: 'Her yerde ara', backToFolder: 'Bu klasöre dön', placeholder: 'Dizine eklenen tüm dosyalarda ara…',
  indexed: '{count} öğe dizinde', updated: '{ago} güncellendi', building: 'Dizinleniyor… {count} öğe',
  firstBuild: 'Dizin ilk kez oluşturuluyor. Hazır olur olmaz sonuçlar görünür.', rebuild: 'Şimdi güncelle',
  scope: 'Dizinlenen yerler', always: 'Her zaman dizinlenir: ana klasör, bilinen klasörler ve klasörleriniz',
  drives: 'Tüm sürücüler (birkaç dakika sürebilir)', skipped: 'Asla dizinlenmez: {list}',
  localOnly: 'Dizin bu bilgisayarda kalır.', results: '{count} sonuç', best: '{total} sonuçtan en iyi {shown}',
  tips: 'İpuçları: ext:pdf · folder: · "tam kelimeler" · *.jpg · klasör\\ad', noResult: 'Dizinde bir şey bulunamadı',
};
const RU: Dict = {
  everywhere: 'Искать везде', backToFolder: 'Вернуться к папке', placeholder: 'Поиск по всем проиндексированным файлам…',
  indexed: 'Проиндексировано: {count}', updated: 'обновлено {ago}', building: 'Индексация… {count}',
  firstBuild: 'Индекс создаётся впервые. Результаты появятся, как только он будет готов.', rebuild: 'Обновить сейчас',
  scope: 'Индексируемые места', always: 'Всегда индексируются: домашняя папка, известные папки и ваши папки',
  drives: 'Диски целиком (может занять несколько минут)', skipped: 'Никогда не индексируются: {list}',
  localOnly: 'Индекс остаётся на этом компьютере.', results: 'Результатов: {count}', best: 'лучшие {shown} из {total}',
  tips: 'Подсказки: ext:pdf · folder: · "точные слова" · *.jpg · папка\\имя', noResult: 'В индексе ничего не найдено',
};
const AR: Dict = {
  everywhere: 'البحث في كل مكان', backToFolder: 'العودة إلى هذا المجلد', placeholder: 'ابحث في كل الملفات المفهرسة…',
  indexed: '{count} عنصر مفهرس', updated: 'حُدّث {ago}', building: 'جارٍ الفهرسة… {count} عنصر',
  firstBuild: 'يتم إنشاء الفهرس لأول مرة. تظهر النتائج فور جاهزيته.', rebuild: 'تحديث الآن', scope: 'الأماكن المفهرسة',
  always: 'مفهرسة دائمًا: المجلد الشخصي والمجلدات المعروفة ومجلداتك', drives: 'أقراص كاملة (قد يستغرق بضع دقائق)',
  skipped: 'لا تُفهرس أبدًا: {list}', localOnly: 'يبقى الفهرس على هذا الكمبيوتر.', results: '{count} نتيجة',
  best: 'أفضل {shown} من {total}', tips: 'تلميحات: ext:pdf · folder: · "كلمات دقيقة" · *.jpg · مجلد\\اسم',
  noResult: 'لم يُعثر على شيء في الفهرس',
};
const SV: Dict = {
  everywhere: 'Sök överallt', backToFolder: 'Tillbaka till mappen', placeholder: 'Sök i alla indexerade filer…',
  indexed: '{count} objekt indexerade', updated: 'uppdaterat {ago}', building: 'Indexerar… {count} objekt',
  firstBuild: 'Indexet byggs för första gången. Resultat visas när det är klart.', rebuild: 'Uppdatera nu',
  scope: 'Indexerade platser', always: 'Alltid indexerade: hemmapp, kända mappar och dina mappar',
  drives: 'Hela enheter (kan ta några minuter)', skipped: 'Indexeras aldrig: {list}',
  localOnly: 'Indexet stannar på den här datorn.', results: '{count} resultat', best: 'bästa {shown} av {total}',
  tips: 'Tips: ext:pdf · folder: · "exakta ord" · *.jpg · mapp\\namn', noResult: 'Inget hittades i indexet',
};
const JA: Dict = {
  everywhere: 'すべてを検索', backToFolder: 'このフォルダーに戻る', placeholder: 'インデックス済みのすべてのファイルを検索…',
  indexed: '{count} 件をインデックス済み', updated: '{ago}に更新', building: 'インデックス作成中… {count} 件',
  firstBuild: '初回のインデックスを作成中です。完了すると結果が表示されます。', rebuild: '今すぐ更新', scope: 'インデックス対象',
  always: '常に対象: ホームフォルダー、既知のフォルダー、追加したフォルダー', drives: 'ドライブ全体 (数分かかることがあります)',
  skipped: '対象外: {list}', localOnly: 'インデックスはこのコンピューターにのみ保存されます。', results: '{count} 件',
  best: '{total} 件中上位 {shown} 件', tips: 'ヒント: ext:pdf · folder: · "完全一致" · *.jpg · フォルダー\\名前',
  noResult: 'インデックスに見つかりません',
};
const KO: Dict = {
  everywhere: '전체 검색', backToFolder: '이 폴더로 돌아가기', placeholder: '색인된 모든 파일 검색…',
  indexed: '{count}개 항목 색인됨', updated: '{ago} 업데이트', building: '색인 중… {count}개 항목',
  firstBuild: '처음으로 색인을 만드는 중입니다. 준비되면 결과가 표시됩니다.', rebuild: '지금 업데이트', scope: '색인 위치',
  always: '항상 색인: 홈 폴더, 알려진 폴더, 내 폴더', drives: '드라이브 전체 (몇 분 걸릴 수 있음)',
  skipped: '색인하지 않음: {list}', localOnly: '색인은 이 컴퓨터에만 저장됩니다.', results: '결과 {count}개',
  best: '{total}개 중 상위 {shown}개', tips: '팁: ext:pdf · folder: · "정확한 단어" · *.jpg · 폴더\\이름',
  noResult: '색인에서 찾을 수 없음',
};
const ZH: Dict = {
  everywhere: '全局搜索', backToFolder: '返回此文件夹', placeholder: '搜索所有已索引的文件…', indexed: '已索引 {count} 项',
  updated: '{ago}更新', building: '正在索引… {count} 项', firstBuild: '正在首次建立索引。准备好后即可显示结果。',
  rebuild: '立即更新', scope: '索引位置', always: '始终索引：主文件夹、常用文件夹和你添加的文件夹',
  drives: '整个磁盘（可能需要几分钟）', skipped: '从不索引：{list}', localOnly: '索引仅保存在这台电脑上。',
  results: '{count} 个结果', best: '显示 {total} 个中最佳的 {shown} 个', tips: '提示：ext:pdf · folder: · "精确词语" · *.jpg · 文件夹\\名称',
  noResult: '索引中没有找到',
};

export const SEARCH_STRINGS: Record<AppLanguageCode, Dict> = {
  en: EN, fr: FR, es: ES, de: DE, it: IT, pt: PT, nl: NL, pl: PL, tr: TR, ru: RU, ar: AR,
  sv: SV, ja: JA, ko: KO, zh: ZH,
};

export const SEARCH_STRING_KEYS = Object.keys(EN) as SearchStringKey[];

export function searchString(lang: AppLanguageCode, key: SearchStringKey, vars?: Record<string, string | number>): string {
  const raw = SEARCH_STRINGS[lang]?.[key] ?? EN[key];
  if (!vars) return raw;
  return raw.replace(/\{(\w+)\}/g, (_m, name: string) => (vars[name] !== undefined ? String(vars[name]) : ''));
}
