import type { AppLanguageCode } from './translations';

/** Strings of the batch audio tag editor (kept apart from translations.ts, like libraryStrings). */
const EN = {
  button: 'Edit tags',
  title: 'Audio tags',
  files: '{count} files',
  colFile: 'File',
  title_: 'Title',
  artist: 'Artist',
  album: 'Album',
  albumArtist: 'Album artist',
  year: 'Year',
  track: 'Track',
  disc: 'Disc',
  genre: 'Genre',
  composer: 'Composer',
  comment: 'Comment',
  mixed: '‹ keep each value ›',
  clearField: 'Clear this field in every file',
  cover: 'Cover',
  replaceCover: 'Replace…',
  removeCover: 'Remove',
  noCover: 'No cover',
  coverPending: 'New cover for every file',
  coverRemovePending: 'Cover will be removed',
  tools: 'Tools',
  titleCase: 'Capitalise words',
  numberTracks: 'Number tracks in this order',
  fromName: 'Tags from file name',
  pattern: 'Pattern',
  apply: 'Apply',
  noMatchName: '{count} names do not match the pattern',
  save: 'Save {count} file(s)',
  saving: 'Saving {done} / {total}…',
  saved: '{count} file(s) updated',
  failed: '{count} file(s) not modified',
  nothing: 'Nothing changed',
  reading: 'Reading tags…',
  errUnsupported: 'Tag format not supported (ID3v2.2, unsynchronised or encrypted)',
  errLocked: 'File in use or read-only',
  errGeneric: 'Could not be read',
  close: 'Close',
  discard: 'Discard changes',
  onlyFormats: 'MP3 and FLAC for now',
};

export type TagStringKey = keyof typeof EN;
type Dict = Partial<Record<TagStringKey, string>>;

const FR: Dict = {
  button: 'Éditer les tags', title: 'Tags audio', files: '{count} fichiers', colFile: 'Fichier',
  title_: 'Titre', artist: 'Artiste', album: 'Album', albumArtist: "Artiste de l'album", year: 'Année',
  track: 'Piste', disc: 'Disque', genre: 'Genre', composer: 'Compositeur', comment: 'Commentaire',
  mixed: '‹ garder chaque valeur ›', clearField: 'Vider ce champ dans tous les fichiers',
  cover: 'Pochette', replaceCover: 'Remplacer…', removeCover: 'Retirer', noCover: 'Pas de pochette',
  coverPending: 'Nouvelle pochette pour tous les fichiers', coverRemovePending: 'La pochette sera retirée',
  tools: 'Outils', titleCase: 'Majuscule à chaque mot', numberTracks: 'Numéroter les pistes dans cet ordre',
  fromName: 'Tags depuis le nom de fichier', pattern: 'Modèle', apply: 'Appliquer',
  noMatchName: '{count} noms ne suivent pas le modèle', save: 'Enregistrer {count} fichier(s)',
  saving: 'Enregistrement {done} / {total}…', saved: '{count} fichier(s) mis à jour',
  failed: '{count} fichier(s) non modifié(s)', nothing: 'Aucun changement', reading: 'Lecture des tags…',
  errUnsupported: 'Format de tag non pris en charge (ID3v2.2, désynchronisé ou chiffré)',
  errLocked: 'Fichier ouvert ailleurs ou en lecture seule', errGeneric: 'Lecture impossible',
  close: 'Fermer', discard: 'Annuler les changements', onlyFormats: 'MP3 et FLAC pour l’instant',
};

const ES: Dict = {
  button: 'Editar etiquetas', title: 'Etiquetas de audio', files: '{count} archivos', colFile: 'Archivo',
  title_: 'Título', artist: 'Artista', album: 'Álbum', albumArtist: 'Artista del álbum', year: 'Año',
  track: 'Pista', disc: 'Disco', genre: 'Género', composer: 'Compositor', comment: 'Comentario',
  mixed: '‹ mantener cada valor ›', clearField: 'Vaciar este campo en todos los archivos',
  cover: 'Portada', replaceCover: 'Reemplazar…', removeCover: 'Quitar', noCover: 'Sin portada',
  coverPending: 'Nueva portada para todos los archivos', coverRemovePending: 'Se quitará la portada',
  tools: 'Herramientas', titleCase: 'Mayúscula en cada palabra', numberTracks: 'Numerar pistas en este orden',
  fromName: 'Etiquetas desde el nombre', pattern: 'Patrón', apply: 'Aplicar',
  noMatchName: '{count} nombres no siguen el patrón', save: 'Guardar {count} archivo(s)',
  saving: 'Guardando {done} / {total}…', saved: '{count} archivo(s) actualizados',
  failed: '{count} archivo(s) sin modificar', nothing: 'Sin cambios', reading: 'Leyendo etiquetas…',
  errUnsupported: 'Formato de etiqueta no compatible (ID3v2.2, desincronizado o cifrado)',
  errLocked: 'Archivo en uso o de solo lectura', errGeneric: 'No se pudo leer', close: 'Cerrar',
  discard: 'Descartar cambios', onlyFormats: 'MP3 y FLAC por ahora',
};

const DE: Dict = {
  button: 'Tags bearbeiten', title: 'Audio-Tags', files: '{count} Dateien', colFile: 'Datei',
  title_: 'Titel', artist: 'Interpret', album: 'Album', albumArtist: 'Albuminterpret', year: 'Jahr',
  track: 'Titelnr.', disc: 'CD', genre: 'Genre', composer: 'Komponist', comment: 'Kommentar',
  mixed: '‹ jeden Wert behalten ›', clearField: 'Dieses Feld in allen Dateien leeren',
  cover: 'Cover', replaceCover: 'Ersetzen…', removeCover: 'Entfernen', noCover: 'Kein Cover',
  coverPending: 'Neues Cover für alle Dateien', coverRemovePending: 'Das Cover wird entfernt',
  tools: 'Werkzeuge', titleCase: 'Wörter großschreiben', numberTracks: 'Titel in dieser Reihenfolge nummerieren',
  fromName: 'Tags aus dem Dateinamen', pattern: 'Muster', apply: 'Anwenden',
  noMatchName: '{count} Namen passen nicht zum Muster', save: '{count} Datei(en) speichern',
  saving: 'Speichern {done} / {total}…', saved: '{count} Datei(en) aktualisiert',
  failed: '{count} Datei(en) nicht geändert', nothing: 'Keine Änderungen', reading: 'Tags werden gelesen…',
  errUnsupported: 'Tag-Format nicht unterstützt (ID3v2.2, unsynchronisiert oder verschlüsselt)',
  errLocked: 'Datei in Verwendung oder schreibgeschützt', errGeneric: 'Konnte nicht gelesen werden',
  close: 'Schließen', discard: 'Änderungen verwerfen', onlyFormats: 'Vorerst MP3 und FLAC',
};

const IT: Dict = {
  button: 'Modifica tag', title: 'Tag audio', files: '{count} file', colFile: 'File',
  title_: 'Titolo', artist: 'Artista', album: 'Album', albumArtist: "Artista dell'album", year: 'Anno',
  track: 'Traccia', disc: 'Disco', genre: 'Genere', composer: 'Compositore', comment: 'Commento',
  mixed: '‹ mantieni ogni valore ›', clearField: 'Svuota questo campo in tutti i file',
  cover: 'Copertina', replaceCover: 'Sostituisci…', removeCover: 'Rimuovi', noCover: 'Nessuna copertina',
  coverPending: 'Nuova copertina per tutti i file', coverRemovePending: 'La copertina verrà rimossa',
  tools: 'Strumenti', titleCase: 'Maiuscola a ogni parola', numberTracks: 'Numera le tracce in questo ordine',
  fromName: 'Tag dal nome del file', pattern: 'Modello', apply: 'Applica',
  noMatchName: '{count} nomi non seguono il modello', save: 'Salva {count} file',
  saving: 'Salvataggio {done} / {total}…', saved: '{count} file aggiornati',
  failed: '{count} file non modificati', nothing: 'Nessuna modifica', reading: 'Lettura dei tag…',
  errUnsupported: 'Formato tag non supportato (ID3v2.2, non sincronizzato o cifrato)',
  errLocked: 'File in uso o di sola lettura', errGeneric: 'Impossibile leggere', close: 'Chiudi',
  discard: 'Annulla modifiche', onlyFormats: 'Per ora MP3 e FLAC',
};

const PT: Dict = {
  button: 'Editar tags', title: 'Tags de áudio', files: '{count} arquivos', colFile: 'Arquivo',
  title_: 'Título', artist: 'Artista', album: 'Álbum', albumArtist: 'Artista do álbum', year: 'Ano',
  track: 'Faixa', disc: 'Disco', genre: 'Gênero', composer: 'Compositor', comment: 'Comentário',
  mixed: '‹ manter cada valor ›', clearField: 'Esvaziar este campo em todos os arquivos',
  cover: 'Capa', replaceCover: 'Substituir…', removeCover: 'Remover', noCover: 'Sem capa',
  coverPending: 'Nova capa para todos os arquivos', coverRemovePending: 'A capa será removida',
  tools: 'Ferramentas', titleCase: 'Maiúscula em cada palavra', numberTracks: 'Numerar faixas nesta ordem',
  fromName: 'Tags a partir do nome', pattern: 'Modelo', apply: 'Aplicar',
  noMatchName: '{count} nomes não seguem o modelo', save: 'Salvar {count} arquivo(s)',
  saving: 'Salvando {done} / {total}…', saved: '{count} arquivo(s) atualizados',
  failed: '{count} arquivo(s) não modificados', nothing: 'Nenhuma alteração', reading: 'Lendo tags…',
  errUnsupported: 'Formato de tag não suportado (ID3v2.2, dessincronizado ou cifrado)',
  errLocked: 'Arquivo em uso ou somente leitura', errGeneric: 'Não foi possível ler', close: 'Fechar',
  discard: 'Descartar alterações', onlyFormats: 'MP3 e FLAC por enquanto',
};

const NL: Dict = {
  button: 'Tags bewerken', title: 'Audiotags', files: '{count} bestanden', colFile: 'Bestand',
  title_: 'Titel', artist: 'Artiest', album: 'Album', albumArtist: 'Albumartiest', year: 'Jaar',
  track: 'Nummer', disc: 'Schijf', genre: 'Genre', composer: 'Componist', comment: 'Opmerking',
  mixed: '‹ elke waarde behouden ›', clearField: 'Dit veld in alle bestanden leegmaken',
  cover: 'Hoes', replaceCover: 'Vervangen…', removeCover: 'Verwijderen', noCover: 'Geen hoes',
  coverPending: 'Nieuwe hoes voor alle bestanden', coverRemovePending: 'De hoes wordt verwijderd',
  tools: 'Gereedschap', titleCase: 'Hoofdletter per woord', numberTracks: 'Nummers in deze volgorde nummeren',
  fromName: 'Tags uit bestandsnaam', pattern: 'Patroon', apply: 'Toepassen',
  noMatchName: '{count} namen volgen het patroon niet', save: '{count} bestand(en) opslaan',
  saving: 'Opslaan {done} / {total}…', saved: '{count} bestand(en) bijgewerkt',
  failed: '{count} bestand(en) niet gewijzigd', nothing: 'Geen wijzigingen', reading: 'Tags lezen…',
  errUnsupported: 'Tagformaat niet ondersteund (ID3v2.2, niet-gesynchroniseerd of versleuteld)',
  errLocked: 'Bestand in gebruik of alleen-lezen', errGeneric: 'Kan niet worden gelezen', close: 'Sluiten',
  discard: 'Wijzigingen negeren', onlyFormats: 'Voorlopig MP3 en FLAC',
};

const PL: Dict = {
  button: 'Edytuj tagi', title: 'Tagi audio', files: 'Pliki: {count}', colFile: 'Plik',
  title_: 'Tytuł', artist: 'Wykonawca', album: 'Album', albumArtist: 'Wykonawca albumu', year: 'Rok',
  track: 'Utwór', disc: 'Płyta', genre: 'Gatunek', composer: 'Kompozytor', comment: 'Komentarz',
  mixed: '‹ zachowaj każdą wartość ›', clearField: 'Wyczyść to pole we wszystkich plikach',
  cover: 'Okładka', replaceCover: 'Zamień…', removeCover: 'Usuń', noCover: 'Brak okładki',
  coverPending: 'Nowa okładka dla wszystkich plików', coverRemovePending: 'Okładka zostanie usunięta',
  tools: 'Narzędzia', titleCase: 'Wielka litera w każdym słowie', numberTracks: 'Numeruj utwory w tej kolejności',
  fromName: 'Tagi z nazwy pliku', pattern: 'Wzorzec', apply: 'Zastosuj',
  noMatchName: 'Nazwy niezgodne ze wzorcem: {count}', save: 'Zapisz pliki: {count}',
  saving: 'Zapisywanie {done} / {total}…', saved: 'Zaktualizowane pliki: {count}',
  failed: 'Niezmienione pliki: {count}', nothing: 'Brak zmian', reading: 'Odczyt tagów…',
  errUnsupported: 'Nieobsługiwany format tagu (ID3v2.2, niesynchronizowany lub szyfrowany)',
  errLocked: 'Plik w użyciu lub tylko do odczytu', errGeneric: 'Nie można odczytać', close: 'Zamknij',
  discard: 'Odrzuć zmiany', onlyFormats: 'Na razie MP3 i FLAC',
};

const TR: Dict = {
  button: 'Etiketleri düzenle', title: 'Ses etiketleri', files: '{count} dosya', colFile: 'Dosya',
  title_: 'Başlık', artist: 'Sanatçı', album: 'Albüm', albumArtist: 'Albüm sanatçısı', year: 'Yıl',
  track: 'Parça', disc: 'Disk', genre: 'Tür', composer: 'Besteci', comment: 'Yorum',
  mixed: '‹ her değeri koru ›', clearField: 'Bu alanı tüm dosyalarda temizle',
  cover: 'Kapak', replaceCover: 'Değiştir…', removeCover: 'Kaldır', noCover: 'Kapak yok',
  coverPending: 'Tüm dosyalar için yeni kapak', coverRemovePending: 'Kapak kaldırılacak',
  tools: 'Araçlar', titleCase: 'Her kelimenin ilk harfi büyük', numberTracks: 'Parçaları bu sırayla numarala',
  fromName: 'Dosya adından etiketler', pattern: 'Desen', apply: 'Uygula',
  noMatchName: '{count} ad desene uymuyor', save: '{count} dosyayı kaydet',
  saving: 'Kaydediliyor {done} / {total}…', saved: '{count} dosya güncellendi',
  failed: '{count} dosya değiştirilmedi', nothing: 'Değişiklik yok', reading: 'Etiketler okunuyor…',
  errUnsupported: 'Desteklenmeyen etiket biçimi (ID3v2.2, senkronize edilmemiş veya şifreli)',
  errLocked: 'Dosya kullanımda veya salt okunur', errGeneric: 'Okunamadı', close: 'Kapat',
  discard: 'Değişiklikleri at', onlyFormats: 'Şimdilik MP3 ve FLAC',
};

const RU: Dict = {
  button: 'Изменить теги', title: 'Аудиотеги', files: 'Файлов: {count}', colFile: 'Файл',
  title_: 'Название', artist: 'Исполнитель', album: 'Альбом', albumArtist: 'Исполнитель альбома', year: 'Год',
  track: 'Трек', disc: 'Диск', genre: 'Жанр', composer: 'Композитор', comment: 'Комментарий',
  mixed: '‹ сохранить каждое значение ›', clearField: 'Очистить это поле во всех файлах',
  cover: 'Обложка', replaceCover: 'Заменить…', removeCover: 'Удалить', noCover: 'Нет обложки',
  coverPending: 'Новая обложка для всех файлов', coverRemovePending: 'Обложка будет удалена',
  tools: 'Инструменты', titleCase: 'Каждое слово с заглавной', numberTracks: 'Пронумеровать треки в этом порядке',
  fromName: 'Теги из имени файла', pattern: 'Шаблон', apply: 'Применить',
  noMatchName: 'Не подходят под шаблон: {count}', save: 'Сохранить файлов: {count}',
  saving: 'Сохранение {done} / {total}…', saved: 'Обновлено файлов: {count}',
  failed: 'Не изменено файлов: {count}', nothing: 'Нет изменений', reading: 'Чтение тегов…',
  errUnsupported: 'Формат тега не поддерживается (ID3v2.2, без синхронизации или зашифрован)',
  errLocked: 'Файл занят или только для чтения', errGeneric: 'Не удалось прочитать', close: 'Закрыть',
  discard: 'Отменить изменения', onlyFormats: 'Пока только MP3 и FLAC',
};

const AR: Dict = {
  button: 'تحرير الوسوم', title: 'وسوم الصوت', files: '{count} ملف', colFile: 'الملف',
  title_: 'العنوان', artist: 'الفنان', album: 'الألبوم', albumArtist: 'فنان الألبوم', year: 'السنة',
  track: 'المقطع', disc: 'القرص', genre: 'النوع', composer: 'الملحن', comment: 'تعليق',
  mixed: '‹ الإبقاء على كل قيمة ›', clearField: 'إفراغ هذا الحقل في كل الملفات',
  cover: 'الغلاف', replaceCover: 'استبدال…', removeCover: 'إزالة', noCover: 'لا يوجد غلاف',
  coverPending: 'غلاف جديد لكل الملفات', coverRemovePending: 'ستتم إزالة الغلاف',
  tools: 'الأدوات', titleCase: 'حرف كبير لكل كلمة', numberTracks: 'ترقيم المقاطع بهذا الترتيب',
  fromName: 'الوسوم من اسم الملف', pattern: 'النمط', apply: 'تطبيق',
  noMatchName: '{count} اسم لا يطابق النمط', save: 'حفظ {count} ملف',
  saving: 'جارٍ الحفظ {done} / {total}…', saved: 'تم تحديث {count} ملف',
  failed: 'لم يتم تعديل {count} ملف', nothing: 'لا تغييرات', reading: 'جارٍ قراءة الوسوم…',
  errUnsupported: 'تنسيق وسوم غير مدعوم (ID3v2.2 أو غير متزامن أو مشفر)',
  errLocked: 'الملف قيد الاستخدام أو للقراءة فقط', errGeneric: 'تعذرت القراءة', close: 'إغلاق',
  discard: 'تجاهل التغييرات', onlyFormats: 'MP3 و FLAC حاليًا',
};

const SV: Dict = {
  button: 'Redigera taggar', title: 'Ljudtaggar', files: '{count} filer', colFile: 'Fil',
  title_: 'Titel', artist: 'Artist', album: 'Album', albumArtist: 'Albumartist', year: 'År',
  track: 'Spår', disc: 'Skiva', genre: 'Genre', composer: 'Kompositör', comment: 'Kommentar',
  mixed: '‹ behåll varje värde ›', clearField: 'Töm fältet i alla filer',
  cover: 'Omslag', replaceCover: 'Ersätt…', removeCover: 'Ta bort', noCover: 'Inget omslag',
  coverPending: 'Nytt omslag för alla filer', coverRemovePending: 'Omslaget tas bort',
  tools: 'Verktyg', titleCase: 'Versal i varje ord', numberTracks: 'Numrera spåren i den här ordningen',
  fromName: 'Taggar från filnamnet', pattern: 'Mönster', apply: 'Använd',
  noMatchName: '{count} namn följer inte mönstret', save: 'Spara {count} fil(er)',
  saving: 'Sparar {done} / {total}…', saved: '{count} fil(er) uppdaterade',
  failed: '{count} fil(er) ändrades inte', nothing: 'Inga ändringar', reading: 'Läser taggar…',
  errUnsupported: 'Taggformatet stöds inte (ID3v2.2, osynkroniserat eller krypterat)',
  errLocked: 'Filen används eller är skrivskyddad', errGeneric: 'Kunde inte läsas', close: 'Stäng',
  discard: 'Ignorera ändringar', onlyFormats: 'MP3 och FLAC tills vidare',
};

const JA: Dict = {
  button: 'タグを編集', title: 'オーディオタグ', files: '{count} ファイル', colFile: 'ファイル',
  title_: 'タイトル', artist: 'アーティスト', album: 'アルバム', albumArtist: 'アルバムアーティスト', year: '年',
  track: 'トラック', disc: 'ディスク', genre: 'ジャンル', composer: '作曲者', comment: 'コメント',
  mixed: '‹ 各値を保持 ›', clearField: 'すべてのファイルでこの項目を空にする',
  cover: 'カバー', replaceCover: '置き換え…', removeCover: '削除', noCover: 'カバーなし',
  coverPending: 'すべてのファイルに新しいカバー', coverRemovePending: 'カバーを削除します',
  tools: 'ツール', titleCase: '単語の先頭を大文字に', numberTracks: 'この順番でトラック番号を付ける',
  fromName: 'ファイル名からタグ', pattern: 'パターン', apply: '適用',
  noMatchName: '{count} 件の名前がパターンに一致しません', save: '{count} ファイルを保存',
  saving: '保存中 {done} / {total}…', saved: '{count} ファイルを更新しました',
  failed: '{count} ファイルは変更されませんでした', nothing: '変更なし', reading: 'タグを読み込み中…',
  errUnsupported: '対応していないタグ形式（ID3v2.2、非同期化、暗号化）',
  errLocked: '使用中または読み取り専用のファイル', errGeneric: '読み込めませんでした', close: '閉じる',
  discard: '変更を破棄', onlyFormats: '現在は MP3 と FLAC のみ',
};

const KO: Dict = {
  button: '태그 편집', title: '오디오 태그', files: '파일 {count}개', colFile: '파일',
  title_: '제목', artist: '아티스트', album: '앨범', albumArtist: '앨범 아티스트', year: '연도',
  track: '트랙', disc: '디스크', genre: '장르', composer: '작곡가', comment: '설명',
  mixed: '‹ 각 값 유지 ›', clearField: '모든 파일에서 이 항목 비우기',
  cover: '커버', replaceCover: '바꾸기…', removeCover: '제거', noCover: '커버 없음',
  coverPending: '모든 파일에 새 커버', coverRemovePending: '커버가 제거됩니다',
  tools: '도구', titleCase: '단어 첫 글자 대문자', numberTracks: '이 순서로 트랙 번호 매기기',
  fromName: '파일 이름에서 태그', pattern: '패턴', apply: '적용',
  noMatchName: '{count}개 이름이 패턴과 맞지 않습니다', save: '파일 {count}개 저장',
  saving: '저장 중 {done} / {total}…', saved: '파일 {count}개 업데이트됨',
  failed: '파일 {count}개 변경 안 됨', nothing: '변경 사항 없음', reading: '태그 읽는 중…',
  errUnsupported: '지원하지 않는 태그 형식(ID3v2.2, 비동기화 또는 암호화)',
  errLocked: '사용 중이거나 읽기 전용 파일', errGeneric: '읽을 수 없음', close: '닫기',
  discard: '변경 취소', onlyFormats: '현재 MP3와 FLAC만',
};

const ZH: Dict = {
  button: '编辑标签', title: '音频标签', files: '{count} 个文件', colFile: '文件',
  title_: '标题', artist: '艺术家', album: '专辑', albumArtist: '专辑艺术家', year: '年份',
  track: '音轨', disc: '碟片', genre: '流派', composer: '作曲', comment: '注释',
  mixed: '‹ 保留各自的值 ›', clearField: '在所有文件中清空此字段',
  cover: '封面', replaceCover: '替换…', removeCover: '移除', noCover: '无封面',
  coverPending: '所有文件使用新封面', coverRemovePending: '将移除封面',
  tools: '工具', titleCase: '每个单词首字母大写', numberTracks: '按此顺序编号音轨',
  fromName: '从文件名读取标签', pattern: '模式', apply: '应用',
  noMatchName: '{count} 个文件名不符合模式', save: '保存 {count} 个文件',
  saving: '正在保存 {done} / {total}…', saved: '已更新 {count} 个文件',
  failed: '{count} 个文件未修改', nothing: '没有更改', reading: '正在读取标签…',
  errUnsupported: '不支持的标签格式（ID3v2.2、非同步或加密）',
  errLocked: '文件正在使用或为只读', errGeneric: '无法读取', close: '关闭',
  discard: '放弃更改', onlyFormats: '目前仅支持 MP3 和 FLAC',
};

export const TAG_STRINGS: Record<AppLanguageCode, Dict> = {
  en: EN, fr: FR, es: ES, de: DE, it: IT, pt: PT, nl: NL, pl: PL, tr: TR, ru: RU, ar: AR,
  sv: SV, ja: JA, ko: KO, zh: ZH,
};

export const TAG_STRING_KEYS = Object.keys(EN) as TagStringKey[];

export function tagString(lang: AppLanguageCode, key: TagStringKey, vars?: Record<string, string | number>): string {
  const raw = TAG_STRINGS[lang]?.[key] ?? EN[key];
  if (!vars) return raw;
  return raw.replace(/\{(\w+)\}/g, (_m, name: string) => (vars[name] !== undefined ? String(vars[name]) : ''));
}
