import type { AppLanguageCode } from './translations';

/** Strings of the book information editor (EPUB). */
const EN = {
  button: 'Book info',
  title: 'Book information',
  books: '{count} books',
  colBook: 'Book',
  bookTitle: 'Title',
  authors: 'Authors (one per line)',
  series: 'Series',
  seriesIndex: 'Number in series',
  publisher: 'Publisher',
  language: 'Language',
  date: 'Date',
  subjects: 'Tags (one per line)',
  description: 'Description',
  mixed: '‹ keep each value ›',
  cover: 'Cover',
  replaceCover: 'Replace…',
  noCover: 'No cover',
  coverPending: 'New cover',
  onlyOne: 'Title, date and description are edited one book at a time',
  save: 'Save {count} book(s)',
  saving: 'Saving {done} / {total}…',
  saved: '{count} book(s) updated',
  failed: '{count} not modified',
  nothing: 'Nothing changed',
  reading: 'Reading books…',
  errRead: 'Could not read this book',
  close: 'Close',
};

type Dict = typeof EN;
export type BookStringKey = keyof Dict;

const FR: Dict = {
  button: 'Infos du livre', title: 'Informations des livres', books: '{count} livres', colBook: 'Livre', bookTitle: 'Titre',
  authors: 'Auteurs (un par ligne)', series: 'Série', seriesIndex: 'Numéro dans la série', publisher: 'Éditeur', language: 'Langue',
  date: 'Date', subjects: 'Étiquettes (une par ligne)', description: 'Résumé', mixed: '‹ garder chaque valeur ›', cover: 'Couverture',
  replaceCover: 'Remplacer…', noCover: 'Pas de couverture', coverPending: 'Nouvelle couverture',
  onlyOne: 'Le titre, la date et le résumé se modifient livre par livre', save: 'Enregistrer {count} livre(s)',
  saving: 'Enregistrement {done} / {total}…', saved: '{count} livre(s) modifié(s)', failed: '{count} non modifié(s)',
  nothing: 'Rien n’a changé', reading: 'Lecture des livres…', errRead: 'Livre illisible', close: 'Fermer',
};
const ES: Dict = {
  button: 'Info del libro', title: 'Información de los libros', books: '{count} libros', colBook: 'Libro', bookTitle: 'Título',
  authors: 'Autores (uno por línea)', series: 'Serie', seriesIndex: 'Número en la serie', publisher: 'Editorial', language: 'Idioma',
  date: 'Fecha', subjects: 'Etiquetas (una por línea)', description: 'Descripción', mixed: '‹ conservar cada valor ›', cover: 'Portada',
  replaceCover: 'Reemplazar…', noCover: 'Sin portada', coverPending: 'Nueva portada',
  onlyOne: 'El título, la fecha y la descripción se editan libro por libro', save: 'Guardar {count} libro(s)',
  saving: 'Guardando {done} / {total}…', saved: '{count} libro(s) actualizado(s)', failed: '{count} sin modificar',
  nothing: 'Nada cambió', reading: 'Leyendo libros…', errRead: 'No se pudo leer el libro', close: 'Cerrar',
};
const DE: Dict = {
  button: 'Buchinfo', title: 'Buchinformationen', books: '{count} Bücher', colBook: 'Buch', bookTitle: 'Titel',
  authors: 'Autoren (einer pro Zeile)', series: 'Reihe', seriesIndex: 'Nummer in der Reihe', publisher: 'Verlag', language: 'Sprache',
  date: 'Datum', subjects: 'Schlagwörter (eins pro Zeile)', description: 'Beschreibung', mixed: '‹ jeden Wert behalten ›', cover: 'Cover',
  replaceCover: 'Ersetzen…', noCover: 'Kein Cover', coverPending: 'Neues Cover',
  onlyOne: 'Titel, Datum und Beschreibung werden Buch für Buch bearbeitet', save: '{count} Buch/Bücher speichern',
  saving: 'Speichern {done} / {total}…', saved: '{count} Buch/Bücher aktualisiert', failed: '{count} nicht geändert',
  nothing: 'Nichts geändert', reading: 'Bücher werden gelesen…', errRead: 'Buch nicht lesbar', close: 'Schließen',
};
const IT: Dict = {
  button: 'Info libro', title: 'Informazioni sui libri', books: '{count} libri', colBook: 'Libro', bookTitle: 'Titolo',
  authors: 'Autori (uno per riga)', series: 'Serie', seriesIndex: 'Numero nella serie', publisher: 'Editore', language: 'Lingua',
  date: 'Data', subjects: 'Etichette (una per riga)', description: 'Descrizione', mixed: '‹ mantieni ogni valore ›', cover: 'Copertina',
  replaceCover: 'Sostituisci…', noCover: 'Nessuna copertina', coverPending: 'Nuova copertina',
  onlyOne: 'Titolo, data e descrizione si modificano un libro alla volta', save: 'Salva {count} libro/i',
  saving: 'Salvataggio {done} / {total}…', saved: '{count} libro/i aggiornato/i', failed: '{count} non modificato/i',
  nothing: 'Nessuna modifica', reading: 'Lettura dei libri…', errRead: 'Libro illeggibile', close: 'Chiudi',
};
const PT: Dict = {
  button: 'Info do livro', title: 'Informações dos livros', books: '{count} livros', colBook: 'Livro', bookTitle: 'Título',
  authors: 'Autores (um por linha)', series: 'Série', seriesIndex: 'Número na série', publisher: 'Editora', language: 'Idioma',
  date: 'Data', subjects: 'Etiquetas (uma por linha)', description: 'Descrição', mixed: '‹ manter cada valor ›', cover: 'Capa',
  replaceCover: 'Substituir…', noCover: 'Sem capa', coverPending: 'Nova capa',
  onlyOne: 'O título, a data e a descrição editam-se livro a livro', save: 'Guardar {count} livro(s)',
  saving: 'A guardar {done} / {total}…', saved: '{count} livro(s) atualizado(s)', failed: '{count} não alterado(s)',
  nothing: 'Nada mudou', reading: 'A ler livros…', errRead: 'Livro ilegível', close: 'Fechar',
};
const NL: Dict = {
  button: 'Boekinfo', title: 'Boekinformatie', books: '{count} boeken', colBook: 'Boek', bookTitle: 'Titel',
  authors: 'Auteurs (één per regel)', series: 'Reeks', seriesIndex: 'Nummer in reeks', publisher: 'Uitgever', language: 'Taal',
  date: 'Datum', subjects: 'Labels (één per regel)', description: 'Beschrijving', mixed: '‹ elke waarde houden ›', cover: 'Omslag',
  replaceCover: 'Vervangen…', noCover: 'Geen omslag', coverPending: 'Nieuwe omslag',
  onlyOne: 'Titel, datum en beschrijving wijzig je per boek', save: '{count} boek(en) opslaan',
  saving: 'Opslaan {done} / {total}…', saved: '{count} boek(en) bijgewerkt', failed: '{count} niet gewijzigd',
  nothing: 'Niets gewijzigd', reading: 'Boeken lezen…', errRead: 'Boek onleesbaar', close: 'Sluiten',
};
const PL: Dict = {
  button: 'Informacje o książce', title: 'Informacje o książkach', books: 'Książki: {count}', colBook: 'Książka', bookTitle: 'Tytuł',
  authors: 'Autorzy (jeden w wierszu)', series: 'Seria', seriesIndex: 'Numer w serii', publisher: 'Wydawca', language: 'Język',
  date: 'Data', subjects: 'Etykiety (jedna w wierszu)', description: 'Opis', mixed: '‹ zachowaj każdą wartość ›', cover: 'Okładka',
  replaceCover: 'Zastąp…', noCover: 'Brak okładki', coverPending: 'Nowa okładka',
  onlyOne: 'Tytuł, datę i opis zmienia się dla jednej książki naraz', save: 'Zapisz książki ({count})',
  saving: 'Zapisywanie {done} / {total}…', saved: 'Zaktualizowano książki: {count}', failed: 'Bez zmian: {count}',
  nothing: 'Nic się nie zmieniło', reading: 'Odczyt książek…', errRead: 'Nie można odczytać książki', close: 'Zamknij',
};
const TR: Dict = {
  button: 'Kitap bilgisi', title: 'Kitap bilgileri', books: '{count} kitap', colBook: 'Kitap', bookTitle: 'Başlık',
  authors: 'Yazarlar (her satıra bir)', series: 'Seri', seriesIndex: 'Serideki sıra', publisher: 'Yayıncı', language: 'Dil',
  date: 'Tarih', subjects: 'Etiketler (her satıra bir)', description: 'Açıklama', mixed: '‹ her değeri koru ›', cover: 'Kapak',
  replaceCover: 'Değiştir…', noCover: 'Kapak yok', coverPending: 'Yeni kapak',
  onlyOne: 'Başlık, tarih ve açıklama kitap kitap düzenlenir', save: '{count} kitabı kaydet',
  saving: 'Kaydediliyor {done} / {total}…', saved: '{count} kitap güncellendi', failed: '{count} değiştirilmedi',
  nothing: 'Değişiklik yok', reading: 'Kitaplar okunuyor…', errRead: 'Kitap okunamadı', close: 'Kapat',
};
const RU: Dict = {
  button: 'О книге', title: 'Сведения о книгах', books: 'Книг: {count}', colBook: 'Книга', bookTitle: 'Название',
  authors: 'Авторы (по одному в строке)', series: 'Серия', seriesIndex: 'Номер в серии', publisher: 'Издатель', language: 'Язык',
  date: 'Дата', subjects: 'Метки (по одной в строке)', description: 'Описание', mixed: '‹ сохранить каждое значение ›', cover: 'Обложка',
  replaceCover: 'Заменить…', noCover: 'Нет обложки', coverPending: 'Новая обложка',
  onlyOne: 'Название, дата и описание меняются для одной книги', save: 'Сохранить книги ({count})',
  saving: 'Сохранение {done} / {total}…', saved: 'Обновлено книг: {count}', failed: 'Не изменено: {count}',
  nothing: 'Ничего не изменилось', reading: 'Чтение книг…', errRead: 'Не удалось прочитать книгу', close: 'Закрыть',
};
const AR: Dict = {
  button: 'معلومات الكتاب', title: 'معلومات الكتب', books: '{count} كتاب', colBook: 'الكتاب', bookTitle: 'العنوان',
  authors: 'المؤلفون (واحد في كل سطر)', series: 'السلسلة', seriesIndex: 'الرقم في السلسلة', publisher: 'الناشر', language: 'اللغة',
  date: 'التاريخ', subjects: 'الوسوم (واحد في كل سطر)', description: 'الوصف', mixed: '‹ إبقاء كل قيمة ›', cover: 'الغلاف',
  replaceCover: 'استبدال…', noCover: 'بلا غلاف', coverPending: 'غلاف جديد',
  onlyOne: 'يُعدَّل العنوان والتاريخ والوصف لكل كتاب على حدة', save: 'حفظ {count} كتاب',
  saving: 'جارٍ الحفظ {done} / {total}…', saved: 'حُدّث {count} كتاب', failed: 'لم يُعدَّل {count}',
  nothing: 'لا تغيير', reading: 'جارٍ قراءة الكتب…', errRead: 'تعذرت قراءة الكتاب', close: 'إغلاق',
};
const SV: Dict = {
  button: 'Bokinfo', title: 'Bokinformation', books: '{count} böcker', colBook: 'Bok', bookTitle: 'Titel',
  authors: 'Författare (en per rad)', series: 'Serie', seriesIndex: 'Nummer i serien', publisher: 'Förlag', language: 'Språk',
  date: 'Datum', subjects: 'Etiketter (en per rad)', description: 'Beskrivning', mixed: '‹ behåll varje värde ›', cover: 'Omslag',
  replaceCover: 'Ersätt…', noCover: 'Inget omslag', coverPending: 'Nytt omslag',
  onlyOne: 'Titel, datum och beskrivning ändras en bok i taget', save: 'Spara {count} bok/böcker',
  saving: 'Sparar {done} / {total}…', saved: '{count} bok/böcker uppdaterade', failed: '{count} inte ändrade',
  nothing: 'Inget ändrat', reading: 'Läser böcker…', errRead: 'Boken kunde inte läsas', close: 'Stäng',
};
const JA: Dict = {
  button: '本の情報', title: '本の情報', books: '{count} 冊', colBook: '本', bookTitle: 'タイトル',
  authors: '著者 (1 行に 1 人)', series: 'シリーズ', seriesIndex: 'シリーズ番号', publisher: '出版社', language: '言語',
  date: '日付', subjects: 'タグ (1 行に 1 つ)', description: '説明', mixed: '‹ 各値を保持 ›', cover: '表紙',
  replaceCover: '置き換え…', noCover: '表紙なし', coverPending: '新しい表紙',
  onlyOne: 'タイトル、日付、説明は 1 冊ずつ編集します', save: '{count} 冊を保存',
  saving: '保存中 {done} / {total}…', saved: '{count} 冊を更新しました', failed: '{count} 冊は変更なし',
  nothing: '変更はありません', reading: '本を読み込み中…', errRead: 'この本を読み取れません', close: '閉じる',
};
const KO: Dict = {
  button: '책 정보', title: '책 정보', books: '책 {count}권', colBook: '책', bookTitle: '제목',
  authors: '저자 (한 줄에 한 명)', series: '시리즈', seriesIndex: '시리즈 번호', publisher: '출판사', language: '언어',
  date: '날짜', subjects: '태그 (한 줄에 하나)', description: '설명', mixed: '‹ 각 값 유지 ›', cover: '표지',
  replaceCover: '바꾸기…', noCover: '표지 없음', coverPending: '새 표지',
  onlyOne: '제목, 날짜, 설명은 한 권씩 편집합니다', save: '책 {count}권 저장',
  saving: '저장 중 {done} / {total}…', saved: '책 {count}권 업데이트됨', failed: '{count}권 변경 안 됨',
  nothing: '변경 없음', reading: '책 읽는 중…', errRead: '책을 읽을 수 없음', close: '닫기',
};
const ZH: Dict = {
  button: '图书信息', title: '图书信息', books: '{count} 本书', colBook: '图书', bookTitle: '书名',
  authors: '作者（每行一个）', series: '丛书', seriesIndex: '丛书编号', publisher: '出版社', language: '语言',
  date: '日期', subjects: '标签（每行一个）', description: '简介', mixed: '‹ 保留各自的值 ›', cover: '封面',
  replaceCover: '替换…', noCover: '无封面', coverPending: '新封面',
  onlyOne: '书名、日期和简介需逐本编辑', save: '保存 {count} 本书',
  saving: '正在保存 {done} / {total}…', saved: '已更新 {count} 本书', failed: '{count} 本未修改',
  nothing: '没有更改', reading: '正在读取图书…', errRead: '无法读取此书', close: '关闭',
};

export const BOOK_STRINGS: Record<AppLanguageCode, Dict> = {
  en: EN, fr: FR, es: ES, de: DE, it: IT, pt: PT, nl: NL, pl: PL, tr: TR, ru: RU, ar: AR,
  sv: SV, ja: JA, ko: KO, zh: ZH,
};

export const BOOK_STRING_KEYS = Object.keys(EN) as BookStringKey[];

export function bookString(lang: AppLanguageCode, key: BookStringKey, vars?: Record<string, string | number>): string {
  const raw = BOOK_STRINGS[lang]?.[key] ?? EN[key];
  if (!vars) return raw;
  return raw.replace(/\{(\w+)\}/g, (_m, name: string) => (vars[name] !== undefined ? String(vars[name]) : ''));
}
