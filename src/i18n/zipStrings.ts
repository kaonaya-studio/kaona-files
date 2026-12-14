import type { AppLanguageCode } from './translations';

/** Strings of the ZIP archive viewer and creator (kept apart from translations.ts). */
const EN = {
  open: 'Open archive',
  entries: '{count} items · {size} unpacked',
  extractAll: 'Extract all',
  extractSel: 'Extract selected ({count})',
  extracted: 'Extracted to “{folder}” ({count} files)',
  skipped: '{count} not extracted',
  encrypted: 'Encrypted: not supported',
  method: 'Compression method not supported',
  unsafe: 'Unsafe name: not extracted',
  exists: 'Already exists: not overwritten',
  crc: 'Damaged file (check failed)',
  notZip: 'Not a ZIP archive, or damaged',
  compress: 'Compress to ZIP',
  zipName: 'Archive name',
  create: 'Create',
  creating: 'Compressing… {done} / {total}',
  created: 'Archive created: {name}',
  badName: 'Invalid name',
  zipExists: 'A file with this name already exists',
  otherArchive: 'Browsing .{ext} archives is not supported yet',
  close: 'Close',
  colName: 'Name',
  colSize: 'Size',
  colPacked: 'Packed',
  colModified: 'Modified',
  openHint: 'Double-click a document to open it (read only)',
  failed: 'Could not complete',
  cancel: 'Cancel',
  canceled: 'Stopped: {count} files extracted',
  noSpace: 'Not enough free space on this disk to extract the archive',
  suspicious: 'Suspicious archive (several entries share the same data): not extracted',
};

type Dict = typeof EN;
export type ZipStringKey = keyof Dict;

const FR: Dict = {
  open: 'Ouvrir l’archive', entries: '{count} éléments · {size} décompressés', extractAll: 'Tout extraire',
  extractSel: 'Extraire la sélection ({count})', extracted: 'Extrait dans « {folder} » ({count} fichiers)',
  skipped: '{count} non extraits', encrypted: 'Chiffré : non pris en charge', method: 'Méthode de compression non prise en charge',
  unsafe: 'Nom dangereux : non extrait', exists: 'Existe déjà : non écrasé', crc: 'Fichier abîmé (contrôle échoué)',
  notZip: 'Ce n’est pas une archive ZIP, ou elle est abîmée', compress: 'Compresser en ZIP', zipName: 'Nom de l’archive',
  create: 'Créer', creating: 'Compression… {done} / {total}', created: 'Archive créée : {name}', badName: 'Nom invalide',
  zipExists: 'Un fichier porte déjà ce nom', otherArchive: 'Parcourir les archives .{ext} n’est pas encore possible',
  close: 'Fermer', colName: 'Nom', colSize: 'Taille', colPacked: 'Compressé', colModified: 'Modifié',
  openHint: 'Double-cliquez un document pour l’ouvrir (lecture seule)', failed: 'Opération impossible',
  cancel: 'Annuler',
  canceled: 'Arrêté : {count} fichiers extraits',
  noSpace: 'Pas assez de place libre sur ce disque pour extraire l’archive',
  suspicious: 'Archive suspecte (plusieurs entrées partagent les mêmes données) : non extraite',
};
const ES: Dict = {
  open: 'Abrir archivo comprimido', entries: '{count} elementos · {size} descomprimidos', extractAll: 'Extraer todo',
  extractSel: 'Extraer selección ({count})', extracted: 'Extraído en «{folder}» ({count} archivos)', skipped: '{count} sin extraer',
  encrypted: 'Cifrado: no compatible', method: 'Método de compresión no compatible', unsafe: 'Nombre peligroso: no extraído',
  exists: 'Ya existe: no sobrescrito', crc: 'Archivo dañado (falló la comprobación)', notZip: 'No es un ZIP o está dañado',
  compress: 'Comprimir en ZIP', zipName: 'Nombre del archivo', create: 'Crear', creating: 'Comprimiendo… {done} / {total}',
  created: 'Archivo creado: {name}', badName: 'Nombre no válido', zipExists: 'Ya existe un archivo con este nombre',
  otherArchive: 'Aún no se pueden explorar archivos .{ext}', close: 'Cerrar', colName: 'Nombre', colSize: 'Tamaño',
  colPacked: 'Comprimido', colModified: 'Modificado', openHint: 'Doble clic en un documento para abrirlo (solo lectura)',
  failed: 'No se pudo completar',
  cancel: 'Cancelar',
  canceled: 'Detenido: {count} archivos extraídos',
  noSpace: 'No hay espacio libre suficiente en este disco para extraer el archivo',
  suspicious: 'Archivo sospechoso (varias entradas comparten los mismos datos): no extraído',
};
const DE: Dict = {
  open: 'Archiv öffnen', entries: '{count} Elemente · {size} entpackt', extractAll: 'Alles entpacken',
  extractSel: 'Auswahl entpacken ({count})', extracted: 'Entpackt nach „{folder}“ ({count} Dateien)', skipped: '{count} nicht entpackt',
  encrypted: 'Verschlüsselt: nicht unterstützt', method: 'Kompressionsverfahren nicht unterstützt', unsafe: 'Unsicherer Name: nicht entpackt',
  exists: 'Existiert bereits: nicht überschrieben', crc: 'Beschädigte Datei (Prüfung fehlgeschlagen)', notZip: 'Kein ZIP-Archiv oder beschädigt',
  compress: 'Als ZIP komprimieren', zipName: 'Archivname', create: 'Erstellen', creating: 'Komprimieren… {done} / {total}',
  created: 'Archiv erstellt: {name}', badName: 'Ungültiger Name', zipExists: 'Eine Datei mit diesem Namen existiert bereits',
  otherArchive: '.{ext}-Archive können noch nicht durchsucht werden', close: 'Schließen', colName: 'Name', colSize: 'Größe',
  colPacked: 'Gepackt', colModified: 'Geändert', openHint: 'Dokument doppelklicken zum Öffnen (schreibgeschützt)',
  failed: 'Nicht möglich',
  cancel: 'Abbrechen',
  canceled: 'Abgebrochen: {count} Dateien entpackt',
  noSpace: 'Nicht genug freier Speicherplatz auf diesem Laufwerk zum Entpacken',
  suspicious: 'Verdächtiges Archiv (mehrere Einträge teilen dieselben Daten): nicht entpackt',
};
const IT: Dict = {
  open: 'Apri archivio', entries: '{count} elementi · {size} estratti', extractAll: 'Estrai tutto',
  extractSel: 'Estrai selezione ({count})', extracted: 'Estratto in «{folder}» ({count} file)', skipped: '{count} non estratti',
  encrypted: 'Cifrato: non supportato', method: 'Metodo di compressione non supportato', unsafe: 'Nome pericoloso: non estratto',
  exists: 'Esiste già: non sovrascritto', crc: 'File danneggiato (controllo fallito)', notZip: 'Non è un archivio ZIP o è danneggiato',
  compress: 'Comprimi in ZIP', zipName: 'Nome dell’archivio', create: 'Crea', creating: 'Compressione… {done} / {total}',
  created: 'Archivio creato: {name}', badName: 'Nome non valido', zipExists: 'Esiste già un file con questo nome',
  otherArchive: 'Non è ancora possibile sfogliare archivi .{ext}', close: 'Chiudi', colName: 'Nome', colSize: 'Dimensione',
  colPacked: 'Compresso', colModified: 'Modificato', openHint: 'Doppio clic su un documento per aprirlo (sola lettura)',
  failed: 'Operazione non riuscita',
  cancel: 'Annulla',
  canceled: 'Interrotto: {count} file estratti',
  noSpace: 'Spazio libero insufficiente su questo disco per estrarre l’archivio',
  suspicious: 'Archivio sospetto (più voci condividono gli stessi dati): non estratto',
};
const PT: Dict = {
  open: 'Abrir arquivo', entries: '{count} itens · {size} descomprimidos', extractAll: 'Extrair tudo',
  extractSel: 'Extrair seleção ({count})', extracted: 'Extraído para «{folder}» ({count} ficheiros)', skipped: '{count} não extraídos',
  encrypted: 'Cifrado: não suportado', method: 'Método de compressão não suportado', unsafe: 'Nome perigoso: não extraído',
  exists: 'Já existe: não substituído', crc: 'Ficheiro danificado (verificação falhou)', notZip: 'Não é um ZIP ou está danificado',
  compress: 'Comprimir em ZIP', zipName: 'Nome do arquivo', create: 'Criar', creating: 'A comprimir… {done} / {total}',
  created: 'Arquivo criado: {name}', badName: 'Nome inválido', zipExists: 'Já existe um ficheiro com este nome',
  otherArchive: 'Ainda não é possível explorar arquivos .{ext}', close: 'Fechar', colName: 'Nome', colSize: 'Tamanho',
  colPacked: 'Comprimido', colModified: 'Modificado', openHint: 'Duplo clique num documento para o abrir (só leitura)',
  failed: 'Não foi possível concluir',
  cancel: 'Cancelar',
  canceled: 'Interrompido: {count} ficheiros extraídos',
  noSpace: 'Espaço livre insuficiente neste disco para extrair o arquivo',
  suspicious: 'Arquivo suspeito (várias entradas partilham os mesmos dados): não extraído',
};
const NL: Dict = {
  open: 'Archief openen', entries: '{count} items · {size} uitgepakt', extractAll: 'Alles uitpakken',
  extractSel: 'Selectie uitpakken ({count})', extracted: 'Uitgepakt naar “{folder}” ({count} bestanden)', skipped: '{count} niet uitgepakt',
  encrypted: 'Versleuteld: niet ondersteund', method: 'Compressiemethode niet ondersteund', unsafe: 'Onveilige naam: niet uitgepakt',
  exists: 'Bestaat al: niet overschreven', crc: 'Beschadigd bestand (controle mislukt)', notZip: 'Geen ZIP-archief of beschadigd',
  compress: 'Comprimeren naar ZIP', zipName: 'Naam van het archief', create: 'Maken', creating: 'Comprimeren… {done} / {total}',
  created: 'Archief gemaakt: {name}', badName: 'Ongeldige naam', zipExists: 'Er bestaat al een bestand met deze naam',
  otherArchive: '.{ext}-archieven bekijken kan nog niet', close: 'Sluiten', colName: 'Naam', colSize: 'Grootte',
  colPacked: 'Gecomprimeerd', colModified: 'Gewijzigd', openHint: 'Dubbelklik op een document om het te openen (alleen-lezen)',
  failed: 'Niet gelukt',
  cancel: 'Annuleren',
  canceled: 'Gestopt: {count} bestanden uitgepakt',
  noSpace: 'Niet genoeg vrije ruimte op deze schijf om het archief uit te pakken',
  suspicious: 'Verdacht archief (meerdere items delen dezelfde gegevens): niet uitgepakt',
};
const PL: Dict = {
  open: 'Otwórz archiwum', entries: 'Elementy: {count} · po rozpakowaniu {size}', extractAll: 'Rozpakuj wszystko',
  extractSel: 'Rozpakuj zaznaczone ({count})', extracted: 'Rozpakowano do „{folder}” (plików: {count})', skipped: 'Nie rozpakowano: {count}',
  encrypted: 'Zaszyfrowane: nieobsługiwane', method: 'Nieobsługiwana metoda kompresji', unsafe: 'Niebezpieczna nazwa: nie rozpakowano',
  exists: 'Już istnieje: nie nadpisano', crc: 'Uszkodzony plik (kontrola nieudana)', notZip: 'To nie jest archiwum ZIP lub jest uszkodzone',
  compress: 'Kompresuj do ZIP', zipName: 'Nazwa archiwum', create: 'Utwórz', creating: 'Kompresowanie… {done} / {total}',
  created: 'Utworzono archiwum: {name}', badName: 'Nieprawidłowa nazwa', zipExists: 'Plik o tej nazwie już istnieje',
  otherArchive: 'Przeglądanie archiwów .{ext} nie jest jeszcze możliwe', close: 'Zamknij', colName: 'Nazwa', colSize: 'Rozmiar',
  colPacked: 'Skompresowany', colModified: 'Zmodyfikowano', openHint: 'Kliknij dwukrotnie dokument, aby go otworzyć (tylko do odczytu)',
  failed: 'Nie udało się',
  cancel: 'Anuluj',
  canceled: 'Zatrzymano: rozpakowano plików: {count}',
  noSpace: 'Za mało wolnego miejsca na tym dysku, aby rozpakować archiwum',
  suspicious: 'Podejrzane archiwum (kilka wpisów współdzieli te same dane): nie rozpakowano',
};
const TR: Dict = {
  open: 'Arşivi aç', entries: '{count} öğe · açıldığında {size}', extractAll: 'Tümünü çıkar',
  extractSel: 'Seçileni çıkar ({count})', extracted: '“{folder}” içine çıkarıldı ({count} dosya)', skipped: '{count} çıkarılmadı',
  encrypted: 'Şifreli: desteklenmiyor', method: 'Sıkıştırma yöntemi desteklenmiyor', unsafe: 'Güvensiz ad: çıkarılmadı',
  exists: 'Zaten var: üzerine yazılmadı', crc: 'Bozuk dosya (denetim başarısız)', notZip: 'ZIP arşivi değil veya bozuk',
  compress: 'ZIP olarak sıkıştır', zipName: 'Arşiv adı', create: 'Oluştur', creating: 'Sıkıştırılıyor… {done} / {total}',
  created: 'Arşiv oluşturuldu: {name}', badName: 'Geçersiz ad', zipExists: 'Bu adda bir dosya zaten var',
  otherArchive: '.{ext} arşivlerine göz atmak henüz mümkün değil', close: 'Kapat', colName: 'Ad', colSize: 'Boyut',
  colPacked: 'Sıkıştırılmış', colModified: 'Değiştirilme', openHint: 'Açmak için bir belgeye çift tıklayın (salt okunur)',
  failed: 'Tamamlanamadı',
  cancel: 'İptal',
  canceled: 'Durduruldu: {count} dosya çıkarıldı',
  noSpace: 'Arşivi çıkarmak için bu diskte yeterli boş alan yok',
  suspicious: 'Şüpheli arşiv (birden çok giriş aynı veriyi paylaşıyor): çıkarılmadı',
};
const RU: Dict = {
  open: 'Открыть архив', entries: 'Элементов: {count} · {size} в распакованном виде', extractAll: 'Извлечь всё',
  extractSel: 'Извлечь выбранное ({count})', extracted: 'Извлечено в «{folder}» (файлов: {count})', skipped: 'Не извлечено: {count}',
  encrypted: 'Зашифровано: не поддерживается', method: 'Метод сжатия не поддерживается', unsafe: 'Опасное имя: не извлечено',
  exists: 'Уже существует: не перезаписано', crc: 'Файл повреждён (проверка не пройдена)', notZip: 'Не архив ZIP или он повреждён',
  compress: 'Сжать в ZIP', zipName: 'Имя архива', create: 'Создать', creating: 'Сжатие… {done} / {total}',
  created: 'Архив создан: {name}', badName: 'Недопустимое имя', zipExists: 'Файл с таким именем уже существует',
  otherArchive: 'Просмотр архивов .{ext} пока недоступен', close: 'Закрыть', colName: 'Имя', colSize: 'Размер',
  colPacked: 'Сжато', colModified: 'Изменён', openHint: 'Дважды щёлкните документ, чтобы открыть (только чтение)',
  failed: 'Не удалось выполнить',
  cancel: 'Отмена',
  canceled: 'Остановлено: извлечено файлов: {count}',
  noSpace: 'На этом диске недостаточно свободного места для извлечения архива',
  suspicious: 'Подозрительный архив (несколько записей используют одни и те же данные): не извлечён',
};
const AR: Dict = {
  open: 'فتح الأرشيف', entries: '{count} عنصر · {size} بعد فك الضغط', extractAll: 'استخراج الكل',
  extractSel: 'استخراج المحدد ({count})', extracted: 'استُخرج إلى «{folder}» ({count} ملف)', skipped: 'لم يُستخرج {count}',
  encrypted: 'مشفر: غير مدعوم', method: 'طريقة الضغط غير مدعومة', unsafe: 'اسم غير آمن: لم يُستخرج',
  exists: 'موجود مسبقًا: لم يُستبدل', crc: 'ملف تالف (فشل التحقق)', notZip: 'ليس أرشيف ZIP أو أنه تالف',
  compress: 'ضغط إلى ZIP', zipName: 'اسم الأرشيف', create: 'إنشاء', creating: 'جارٍ الضغط… {done} / {total}',
  created: 'أُنشئ الأرشيف: {name}', badName: 'اسم غير صالح', zipExists: 'يوجد ملف بهذا الاسم',
  otherArchive: 'تصفح أرشيفات .{ext} غير متاح بعد', close: 'إغلاق', colName: 'الاسم', colSize: 'الحجم',
  colPacked: 'مضغوط', colModified: 'آخر تعديل', openHint: 'انقر نقرًا مزدوجًا على مستند لفتحه (للقراءة فقط)',
  failed: 'تعذر الإكمال',
  cancel: 'إلغاء',
  canceled: 'تم الإيقاف: استُخرج {count} ملف',
  noSpace: 'لا توجد مساحة حرة كافية على هذا القرص لاستخراج الأرشيف',
  suspicious: 'أرشيف مشبوه (عدة إدخالات تشترك في البيانات نفسها): لم يُستخرج',
};
const SV: Dict = {
  open: 'Öppna arkiv', entries: '{count} objekt · {size} uppackat', extractAll: 'Packa upp allt',
  extractSel: 'Packa upp markerade ({count})', extracted: 'Uppackat till ”{folder}” ({count} filer)', skipped: '{count} inte uppackade',
  encrypted: 'Krypterad: stöds inte', method: 'Komprimeringsmetoden stöds inte', unsafe: 'Osäkert namn: inte uppackad',
  exists: 'Finns redan: inte överskriven', crc: 'Skadad fil (kontroll misslyckades)', notZip: 'Inte ett ZIP-arkiv eller skadat',
  compress: 'Komprimera till ZIP', zipName: 'Arkivnamn', create: 'Skapa', creating: 'Komprimerar… {done} / {total}',
  created: 'Arkiv skapat: {name}', badName: 'Ogiltigt namn', zipExists: 'En fil med det namnet finns redan',
  otherArchive: 'Det går inte att bläddra i .{ext}-arkiv än', close: 'Stäng', colName: 'Namn', colSize: 'Storlek',
  colPacked: 'Packad', colModified: 'Ändrad', openHint: 'Dubbelklicka på ett dokument för att öppna det (skrivskyddat)',
  failed: 'Det gick inte',
  cancel: 'Avbryt',
  canceled: 'Stoppat: {count} filer extraherade',
  noSpace: 'Inte tillräckligt med ledigt utrymme på disken för att extrahera arkivet',
  suspicious: 'Misstänkt arkiv (flera poster delar samma data): inte extraherat',
};
const JA: Dict = {
  open: 'アーカイブを開く', entries: '{count} 項目 · 展開後 {size}', extractAll: 'すべて展開',
  extractSel: '選択項目を展開 ({count})', extracted: '「{folder}」に展開しました ({count} ファイル)', skipped: '{count} 件は展開されませんでした',
  encrypted: '暗号化: 非対応', method: '非対応の圧縮方式', unsafe: '危険な名前: 展開しません', exists: '既に存在: 上書きしません',
  crc: '破損したファイル (検査失敗)', notZip: 'ZIP アーカイブではないか、破損しています', compress: 'ZIP に圧縮', zipName: 'アーカイブ名',
  create: '作成', creating: '圧縮中… {done} / {total}', created: 'アーカイブを作成しました: {name}', badName: '無効な名前',
  zipExists: '同じ名前のファイルがあります', otherArchive: '.{ext} アーカイブの閲覧はまだできません', close: '閉じる',
  colName: '名前', colSize: 'サイズ', colPacked: '圧縮後', colModified: '更新日時',
  openHint: 'ドキュメントをダブルクリックすると開きます (読み取り専用)', failed: '完了できませんでした',
  cancel: 'キャンセル',
  canceled: '中止しました：{count} 個のファイルを展開',
  noSpace: 'このディスクには展開に必要な空き容量がありません',
  suspicious: '不審なアーカイブ（複数の項目が同じデータを共有）：展開しませんでした',
};
const KO: Dict = {
  open: '압축 파일 열기', entries: '항목 {count}개 · 압축 해제 시 {size}', extractAll: '모두 풀기',
  extractSel: '선택 항목 풀기 ({count})', extracted: '“{folder}”에 풀었습니다 (파일 {count}개)', skipped: '{count}개 풀지 못함',
  encrypted: '암호화됨: 지원 안 함', method: '지원하지 않는 압축 방식', unsafe: '위험한 이름: 풀지 않음', exists: '이미 있음: 덮어쓰지 않음',
  crc: '손상된 파일 (검사 실패)', notZip: 'ZIP 압축 파일이 아니거나 손상됨', compress: 'ZIP으로 압축', zipName: '압축 파일 이름',
  create: '만들기', creating: '압축 중… {done} / {total}', created: '압축 파일을 만들었습니다: {name}', badName: '잘못된 이름',
  zipExists: '같은 이름의 파일이 이미 있음', otherArchive: '.{ext} 압축 파일 탐색은 아직 지원하지 않습니다', close: '닫기',
  colName: '이름', colSize: '크기', colPacked: '압축됨', colModified: '수정한 날짜',
  openHint: '문서를 두 번 클릭하면 열립니다 (읽기 전용)', failed: '완료할 수 없음',
  cancel: '취소',
  canceled: '중지됨: 파일 {count}개 추출',
  noSpace: '이 디스크에 압축을 풀 여유 공간이 부족합니다',
  suspicious: '의심스러운 압축 파일(여러 항목이 같은 데이터를 공유): 추출하지 않음',
};
const ZH: Dict = {
  open: '打开压缩包', entries: '{count} 项 · 解压后 {size}', extractAll: '全部解压', extractSel: '解压所选 ({count})',
  extracted: '已解压到“{folder}”（{count} 个文件）', skipped: '{count} 个未解压', encrypted: '已加密：不支持', method: '不支持的压缩方式',
  unsafe: '名称不安全：未解压', exists: '已存在：未覆盖', crc: '文件已损坏（校验失败）', notZip: '不是 ZIP 压缩包或已损坏',
  compress: '压缩为 ZIP', zipName: '压缩包名称', create: '创建', creating: '正在压缩… {done} / {total}', created: '已创建压缩包：{name}',
  badName: '名称无效', zipExists: '已存在同名文件', otherArchive: '暂不支持浏览 .{ext} 压缩包', close: '关闭', colName: '名称',
  colSize: '大小', colPacked: '压缩后', colModified: '修改时间', openHint: '双击文档即可打开（只读）', failed: '无法完成',
  cancel: '取消',
  canceled: '已停止：已解压 {count} 个文件',
  noSpace: '此磁盘的可用空间不足，无法解压该压缩包',
  suspicious: '可疑的压缩包（多个条目共用同一数据）：未解压',
};

export const ZIP_STRINGS: Record<AppLanguageCode, Dict> = {
  en: EN, fr: FR, es: ES, de: DE, it: IT, pt: PT, nl: NL, pl: PL, tr: TR, ru: RU, ar: AR,
  sv: SV, ja: JA, ko: KO, zh: ZH,
};

export const ZIP_STRING_KEYS = Object.keys(EN) as ZipStringKey[];

export function zipString(lang: AppLanguageCode, key: ZipStringKey, vars?: Record<string, string | number>): string {
  const raw = ZIP_STRINGS[lang]?.[key] ?? EN[key];
  if (!vars) return raw;
  return raw.replace(/\{(\w+)\}/g, (_m, name: string) => (vars[name] !== undefined ? String(vars[name]) : ''));
}

export function zipErrorKey(code?: string): ZipStringKey {
  if (code === 'encrypted') return 'encrypted';
  if (code === 'method-unsupported') return 'method';
  if (code === 'unsafe-name') return 'unsafe';
  if (code === 'EEXIST' || code === 'exists') return 'exists';
  if (code === 'crc-mismatch' || code === 'zip-corrupt') return 'crc';
  if (code === 'not-zip') return 'notZip';
  if (code === 'bad-name') return 'badName';
  if (code === 'zip-overlap') return 'suspicious';
  if (code === 'no-space' || code === 'too-large' || code === 'ENOSPC' || code === 'EDQUOT') return 'noSpace';
  return 'failed';
}
