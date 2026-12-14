import type { AppLanguageCode } from './translations';

/** Strings of the photo metadata cleaner (kept apart from translations.ts, like tagStrings). */
const EN = {
  button: 'Remove location',
  title: 'Photo privacy',
  items: '{count} photos',
  onlyFormats: 'JPEG, PNG, WebP and HEIC',
  colFile: 'Photo',
  colLocation: 'Location',
  colCamera: 'Camera',
  colDate: 'Date taken',
  colOther: 'Other',
  yes: 'Yes',
  reading: 'Reading photos…',
  modeTitle: 'What to remove',
  modeLocation: 'Location only',
  modeLocationHelp: 'GPS coordinates, city and country. Camera, date and descriptions stay.',
  modeAll: 'All metadata',
  modeAllHelp: 'Camera, settings, descriptions, comments and location. The orientation stays, so photos are not turned.',
  keepDate: 'Keep the date taken',
  outputTitle: 'Where',
  outputCopy: 'Create copies next to the originals',
  outputReplace: 'Replace the originals',
  suffix: 'Copy name ends with',
  suffixLocation: ' (no location)',
  suffixAll: ' (no metadata)',
  withLocation: '{count} with a location',
  nothing: 'Nothing to remove',
  apply: 'Clean {count} photo(s)',
  running: 'Cleaning {done} / {total}…',
  done: '{count} photo(s) cleaned',
  failed: '{count} not modified',
  close: 'Close',
  trailer: 'Device data after the image: removed too',
  secondary: '{count} extra image(s) inside: cleaned too',
  eUnsupported: 'Format not supported',
  eMotion: 'Motion photo: the attached video is not supported',
  eCorrupt: 'Could not be read with certainty: not modified',
  eExists: 'A file with the copy name already exists',
  eLocked: 'File in use or read-only',
  eVerify: 'Check failed: not modified',
  eLink: 'Shortcut or link: not modified',
  eNotAllowed: 'Outside the Library',
  eTooLarge: 'File too large',
  eGeneric: 'Could not clean',
};

type Dict = typeof EN;
export type PhotoMetaStringKey = keyof Dict;

const FR: Dict = {
  button: 'Retirer la position', title: 'Confidentialité des photos', items: '{count} photos',
  onlyFormats: 'JPEG, PNG, WebP et HEIC', colFile: 'Photo', colLocation: 'Position', colCamera: 'Appareil',
  colDate: 'Prise de vue', colOther: 'Autres', yes: 'Oui', reading: 'Lecture des photos…',
  modeTitle: 'Que retirer', modeLocation: 'La position seulement',
  modeLocationHelp: 'Coordonnées GPS, ville et pays. L’appareil, la date et les descriptions restent.',
  modeAll: 'Toutes les métadonnées',
  modeAllHelp: 'Appareil, réglages, descriptions, commentaires et position. L’orientation reste, pour que les photos ne pivotent pas.',
  keepDate: 'Garder la date de prise de vue', outputTitle: 'Où', outputCopy: 'Créer des copies à côté des originaux',
  outputReplace: 'Remplacer les originaux', suffix: 'Le nom des copies finit par', suffixLocation: ' (sans position)',
  suffixAll: ' (sans métadonnées)', withLocation: '{count} avec une position', nothing: 'Rien à retirer',
  apply: 'Nettoyer {count} photo(s)', running: 'Nettoyage {done} / {total}…', done: '{count} photo(s) nettoyée(s)',
  failed: '{count} non modifiée(s)', close: 'Fermer', trailer: 'Données de l’appareil après l’image : retirées aussi',
  secondary: '{count} image(s) secondaire(s) à l’intérieur : nettoyée(s) aussi', eUnsupported: 'Format non pris en charge',
  eMotion: 'Photo animée : la vidéo jointe n’est pas prise en charge',
  eCorrupt: 'Lecture incertaine : non modifiée', eExists: 'Un fichier porte déjà le nom de la copie',
  eLocked: 'Fichier utilisé ou en lecture seule', eVerify: 'Vérification échouée : non modifiée',
  eLink: 'Raccourci ou lien : non modifié', eNotAllowed: 'Hors de la Library', eTooLarge: 'Fichier trop volumineux',
  eGeneric: 'Nettoyage impossible',
};

const ES: Dict = {
  button: 'Quitar ubicación', title: 'Privacidad de fotos', items: '{count} fotos', onlyFormats: 'JPEG, PNG, WebP y HEIC',
  colFile: 'Foto', colLocation: 'Ubicación', colCamera: 'Cámara', colDate: 'Fecha de captura', colOther: 'Otros', yes: 'Sí',
  reading: 'Leyendo fotos…', modeTitle: 'Qué quitar', modeLocation: 'Solo la ubicación',
  modeLocationHelp: 'Coordenadas GPS, ciudad y país. La cámara, la fecha y las descripciones se mantienen.',
  modeAll: 'Todos los metadatos',
  modeAllHelp: 'Cámara, ajustes, descripciones, comentarios y ubicación. La orientación se mantiene para que las fotos no giren.',
  keepDate: 'Mantener la fecha de captura', outputTitle: 'Dónde', outputCopy: 'Crear copias junto a los originales',
  outputReplace: 'Reemplazar los originales', suffix: 'El nombre de la copia termina en', suffixLocation: ' (sin ubicación)',
  suffixAll: ' (sin metadatos)', withLocation: '{count} con ubicación', nothing: 'Nada que quitar',
  apply: 'Limpiar {count} foto(s)', running: 'Limpiando {done} / {total}…', done: '{count} foto(s) limpiada(s)',
  failed: '{count} sin modificar', close: 'Cerrar', trailer: 'Datos del dispositivo tras la imagen: también se quitan',
  secondary: '{count} imagen(es) secundaria(s) dentro: también limpiada(s)', eUnsupported: 'Formato no compatible',
  eMotion: 'Foto con movimiento: el vídeo adjunto no es compatible', eCorrupt: 'Lectura no segura: sin modificar',
  eExists: 'Ya existe un archivo con el nombre de la copia', eLocked: 'Archivo en uso o de solo lectura',
  eVerify: 'Falló la comprobación: sin modificar', eLink: 'Acceso directo o enlace: sin modificar',
  eNotAllowed: 'Fuera de la Library', eTooLarge: 'Archivo demasiado grande', eGeneric: 'No se pudo limpiar',
};

const DE: Dict = {
  button: 'Standort entfernen', title: 'Foto-Datenschutz', items: '{count} Fotos', onlyFormats: 'JPEG, PNG, WebP und HEIC',
  colFile: 'Foto', colLocation: 'Standort', colCamera: 'Kamera', colDate: 'Aufnahmedatum', colOther: 'Sonstiges', yes: 'Ja',
  reading: 'Fotos werden gelesen…', modeTitle: 'Was entfernen', modeLocation: 'Nur den Standort',
  modeLocationHelp: 'GPS-Koordinaten, Stadt und Land. Kamera, Datum und Beschreibungen bleiben.',
  modeAll: 'Alle Metadaten',
  modeAllHelp: 'Kamera, Einstellungen, Beschreibungen, Kommentare und Standort. Die Ausrichtung bleibt, damit Fotos nicht gedreht werden.',
  keepDate: 'Aufnahmedatum behalten', outputTitle: 'Wohin', outputCopy: 'Kopien neben den Originalen anlegen',
  outputReplace: 'Originale ersetzen', suffix: 'Name der Kopie endet auf', suffixLocation: ' (ohne Standort)',
  suffixAll: ' (ohne Metadaten)', withLocation: '{count} mit Standort', nothing: 'Nichts zu entfernen',
  apply: '{count} Foto(s) bereinigen', running: 'Bereinigung {done} / {total}…', done: '{count} Foto(s) bereinigt',
  failed: '{count} nicht geändert', close: 'Schließen', trailer: 'Gerätedaten nach dem Bild: werden ebenfalls entfernt',
  secondary: '{count} zusätzliche(s) Bild(er) enthalten: ebenfalls bereinigt', eUnsupported: 'Format nicht unterstützt',
  eMotion: 'Bewegtes Foto: das angehängte Video wird nicht unterstützt', eCorrupt: 'Nicht sicher lesbar: nicht geändert',
  eExists: 'Eine Datei mit dem Namen der Kopie existiert bereits', eLocked: 'Datei in Verwendung oder schreibgeschützt',
  eVerify: 'Prüfung fehlgeschlagen: nicht geändert', eLink: 'Verknüpfung oder Link: nicht geändert',
  eNotAllowed: 'Außerhalb der Library', eTooLarge: 'Datei zu groß', eGeneric: 'Bereinigung nicht möglich',
};

const IT: Dict = {
  button: 'Rimuovi posizione', title: 'Privacy delle foto', items: '{count} foto', onlyFormats: 'JPEG, PNG, WebP e HEIC',
  colFile: 'Foto', colLocation: 'Posizione', colCamera: 'Fotocamera', colDate: 'Data di scatto', colOther: 'Altro', yes: 'Sì',
  reading: 'Lettura delle foto…', modeTitle: 'Cosa rimuovere', modeLocation: 'Solo la posizione',
  modeLocationHelp: 'Coordinate GPS, città e paese. Fotocamera, data e descrizioni restano.',
  modeAll: 'Tutti i metadati',
  modeAllHelp: 'Fotocamera, impostazioni, descrizioni, commenti e posizione. L’orientamento resta, così le foto non ruotano.',
  keepDate: 'Mantieni la data di scatto', outputTitle: 'Dove', outputCopy: 'Crea copie accanto agli originali',
  outputReplace: 'Sostituisci gli originali', suffix: 'Il nome della copia finisce con', suffixLocation: ' (senza posizione)',
  suffixAll: ' (senza metadati)', withLocation: '{count} con posizione', nothing: 'Niente da rimuovere',
  apply: 'Pulisci {count} foto', running: 'Pulizia {done} / {total}…', done: '{count} foto pulite',
  failed: '{count} non modificate', close: 'Chiudi', trailer: 'Dati del dispositivo dopo l’immagine: rimossi anche',
  secondary: '{count} immagine/i secondaria/e all’interno: pulite anche', eUnsupported: 'Formato non supportato',
  eMotion: 'Foto animata: il video allegato non è supportato', eCorrupt: 'Lettura non sicura: non modificata',
  eExists: 'Esiste già un file con il nome della copia', eLocked: 'File in uso o di sola lettura',
  eVerify: 'Verifica non riuscita: non modificata', eLink: 'Collegamento: non modificato', eNotAllowed: 'Fuori dalla Library',
  eTooLarge: 'File troppo grande', eGeneric: 'Pulizia impossibile',
};

const PT: Dict = {
  button: 'Remover localização', title: 'Privacidade das fotos', items: '{count} fotos', onlyFormats: 'JPEG, PNG, WebP e HEIC',
  colFile: 'Foto', colLocation: 'Localização', colCamera: 'Câmara', colDate: 'Data da foto', colOther: 'Outros', yes: 'Sim',
  reading: 'A ler fotos…', modeTitle: 'O que remover', modeLocation: 'Só a localização',
  modeLocationHelp: 'Coordenadas GPS, cidade e país. A câmara, a data e as descrições ficam.',
  modeAll: 'Todos os metadados',
  modeAllHelp: 'Câmara, definições, descrições, comentários e localização. A orientação fica, para as fotos não rodarem.',
  keepDate: 'Manter a data da foto', outputTitle: 'Onde', outputCopy: 'Criar cópias ao lado dos originais',
  outputReplace: 'Substituir os originais', suffix: 'O nome da cópia termina em', suffixLocation: ' (sem localização)',
  suffixAll: ' (sem metadados)', withLocation: '{count} com localização', nothing: 'Nada a remover',
  apply: 'Limpar {count} foto(s)', running: 'A limpar {done} / {total}…', done: '{count} foto(s) limpa(s)',
  failed: '{count} não alterada(s)', close: 'Fechar', trailer: 'Dados do dispositivo após a imagem: também removidos',
  secondary: '{count} imagem(ns) secundária(s) dentro: também limpa(s)', eUnsupported: 'Formato não suportado',
  eMotion: 'Foto animada: o vídeo anexado não é suportado', eCorrupt: 'Leitura incerta: não alterada',
  eExists: 'Já existe um ficheiro com o nome da cópia', eLocked: 'Ficheiro em uso ou só de leitura',
  eVerify: 'A verificação falhou: não alterada', eLink: 'Atalho ou ligação: não alterado', eNotAllowed: 'Fora da Library',
  eTooLarge: 'Ficheiro demasiado grande', eGeneric: 'Não foi possível limpar',
};

const NL: Dict = {
  button: 'Locatie verwijderen', title: 'Fotoprivacy', items: "{count} foto's", onlyFormats: 'JPEG, PNG, WebP en HEIC',
  colFile: 'Foto', colLocation: 'Locatie', colCamera: 'Camera', colDate: 'Opnamedatum', colOther: 'Overig', yes: 'Ja',
  reading: "Foto's lezen…", modeTitle: 'Wat verwijderen', modeLocation: 'Alleen de locatie',
  modeLocationHelp: 'GPS-coördinaten, stad en land. Camera, datum en beschrijvingen blijven.',
  modeAll: 'Alle metadata',
  modeAllHelp: "Camera, instellingen, beschrijvingen, opmerkingen en locatie. De oriëntatie blijft, zodat foto's niet draaien.",
  keepDate: 'Opnamedatum behouden', outputTitle: 'Waar', outputCopy: 'Kopieën naast de originelen maken',
  outputReplace: 'Originelen vervangen', suffix: 'Naam van de kopie eindigt op', suffixLocation: ' (zonder locatie)',
  suffixAll: ' (zonder metadata)', withLocation: '{count} met locatie', nothing: 'Niets te verwijderen',
  apply: "{count} foto('s) opschonen", running: 'Opschonen {done} / {total}…', done: "{count} foto('s) opgeschoond",
  failed: '{count} niet gewijzigd', close: 'Sluiten', trailer: 'Apparaatgegevens na de afbeelding: ook verwijderd',
  secondary: '{count} extra afbeelding(en) binnenin: ook opgeschoond', eUnsupported: 'Formaat niet ondersteund',
  eMotion: 'Bewegende foto: de bijgevoegde video wordt niet ondersteund', eCorrupt: 'Niet zeker leesbaar: niet gewijzigd',
  eExists: 'Er bestaat al een bestand met de naam van de kopie', eLocked: 'Bestand in gebruik of alleen-lezen',
  eVerify: 'Controle mislukt: niet gewijzigd', eLink: 'Snelkoppeling of link: niet gewijzigd', eNotAllowed: 'Buiten de Library',
  eTooLarge: 'Bestand te groot', eGeneric: 'Opschonen niet mogelijk',
};

const PL: Dict = {
  button: 'Usuń lokalizację', title: 'Prywatność zdjęć', items: 'Zdjęcia: {count}', onlyFormats: 'JPEG, PNG, WebP i HEIC',
  colFile: 'Zdjęcie', colLocation: 'Lokalizacja', colCamera: 'Aparat', colDate: 'Data wykonania', colOther: 'Inne', yes: 'Tak',
  reading: 'Odczyt zdjęć…', modeTitle: 'Co usunąć', modeLocation: 'Tylko lokalizację',
  modeLocationHelp: 'Współrzędne GPS, miasto i kraj. Aparat, data i opisy zostają.', modeAll: 'Wszystkie metadane',
  modeAllHelp: 'Aparat, ustawienia, opisy, komentarze i lokalizacja. Orientacja zostaje, więc zdjęcia się nie obracają.',
  keepDate: 'Zachowaj datę wykonania', outputTitle: 'Gdzie', outputCopy: 'Utwórz kopie obok oryginałów',
  outputReplace: 'Zastąp oryginały', suffix: 'Nazwa kopii kończy się na', suffixLocation: ' (bez lokalizacji)',
  suffixAll: ' (bez metadanych)', withLocation: 'Z lokalizacją: {count}', nothing: 'Nic do usunięcia',
  apply: 'Wyczyść zdjęcia ({count})', running: 'Czyszczenie {done} / {total}…', done: 'Wyczyszczono zdjęcia: {count}',
  failed: 'Niezmienione: {count}', close: 'Zamknij', trailer: 'Dane urządzenia po obrazie: również usunięte',
  secondary: 'Dodatkowe obrazy w środku ({count}): również wyczyszczone', eUnsupported: 'Nieobsługiwany format',
  eMotion: 'Ruchome zdjęcie: dołączone wideo nie jest obsługiwane', eCorrupt: 'Niepewny odczyt: bez zmian',
  eExists: 'Plik o nazwie kopii już istnieje', eLocked: 'Plik w użyciu lub tylko do odczytu',
  eVerify: 'Kontrola nieudana: bez zmian', eLink: 'Skrót lub link: bez zmian', eNotAllowed: 'Poza Library',
  eTooLarge: 'Plik zbyt duży', eGeneric: 'Nie można wyczyścić',
};

const TR: Dict = {
  button: 'Konumu kaldır', title: 'Fotoğraf gizliliği', items: '{count} fotoğraf', onlyFormats: 'JPEG, PNG, WebP ve HEIC',
  colFile: 'Fotoğraf', colLocation: 'Konum', colCamera: 'Kamera', colDate: 'Çekim tarihi', colOther: 'Diğer', yes: 'Evet',
  reading: 'Fotoğraflar okunuyor…', modeTitle: 'Ne kaldırılsın', modeLocation: 'Yalnızca konum',
  modeLocationHelp: 'GPS koordinatları, şehir ve ülke. Kamera, tarih ve açıklamalar kalır.', modeAll: 'Tüm meta veriler',
  modeAllHelp: 'Kamera, ayarlar, açıklamalar, yorumlar ve konum. Yön bilgisi kalır, böylece fotoğraflar dönmez.',
  keepDate: 'Çekim tarihini koru', outputTitle: 'Nereye', outputCopy: 'Orijinallerin yanına kopya oluştur',
  outputReplace: 'Orijinalleri değiştir', suffix: 'Kopya adının sonu', suffixLocation: ' (konumsuz)',
  suffixAll: ' (meta verisiz)', withLocation: '{count} konumlu', nothing: 'Kaldırılacak bir şey yok',
  apply: '{count} fotoğrafı temizle', running: 'Temizleniyor {done} / {total}…', done: '{count} fotoğraf temizlendi',
  failed: '{count} değiştirilmedi', close: 'Kapat', trailer: 'Görüntüden sonraki cihaz verileri: bunlar da kaldırılır',
  secondary: 'İçinde {count} ek görüntü: bunlar da temizlendi', eUnsupported: 'Desteklenmeyen biçim',
  eMotion: 'Hareketli fotoğraf: ekli video desteklenmiyor', eCorrupt: 'Kesin okunamadı: değiştirilmedi',
  eExists: 'Kopya adında bir dosya zaten var', eLocked: 'Dosya kullanımda veya salt okunur',
  eVerify: 'Denetim başarısız: değiştirilmedi', eLink: 'Kısayol veya bağlantı: değiştirilmedi', eNotAllowed: 'Library dışında',
  eTooLarge: 'Dosya çok büyük', eGeneric: 'Temizlenemedi',
};

const RU: Dict = {
  button: 'Убрать геопозицию', title: 'Приватность фото', items: 'Фото: {count}', onlyFormats: 'JPEG, PNG, WebP и HEIC',
  colFile: 'Фото', colLocation: 'Геопозиция', colCamera: 'Камера', colDate: 'Дата съёмки', colOther: 'Прочее', yes: 'Да',
  reading: 'Чтение фото…', modeTitle: 'Что убрать', modeLocation: 'Только геопозицию',
  modeLocationHelp: 'Координаты GPS, город и страна. Камера, дата и описания остаются.', modeAll: 'Все метаданные',
  modeAllHelp: 'Камера, настройки, описания, комментарии и геопозиция. Ориентация остаётся, чтобы фото не поворачивались.',
  keepDate: 'Сохранить дату съёмки', outputTitle: 'Куда', outputCopy: 'Создать копии рядом с оригиналами',
  outputReplace: 'Заменить оригиналы', suffix: 'Имя копии заканчивается на', suffixLocation: ' (без геопозиции)',
  suffixAll: ' (без метаданных)', withLocation: 'С геопозицией: {count}', nothing: 'Нечего убирать',
  apply: 'Очистить фото ({count})', running: 'Очистка {done} / {total}…', done: 'Очищено фото: {count}',
  failed: 'Не изменено: {count}', close: 'Закрыть', trailer: 'Данные устройства после изображения: тоже удаляются',
  secondary: 'Дополнительные изображения внутри ({count}): тоже очищены', eUnsupported: 'Формат не поддерживается',
  eMotion: 'Живое фото: вложенное видео не поддерживается', eCorrupt: 'Не удалось надёжно прочитать: не изменено',
  eExists: 'Файл с именем копии уже существует', eLocked: 'Файл занят или только для чтения',
  eVerify: 'Проверка не пройдена: не изменено', eLink: 'Ярлык или ссылка: не изменено', eNotAllowed: 'Вне Library',
  eTooLarge: 'Файл слишком большой', eGeneric: 'Не удалось очистить',
};

const AR: Dict = {
  button: 'إزالة الموقع', title: 'خصوصية الصور', items: '{count} صورة', onlyFormats: 'JPEG وPNG وWebP وHEIC',
  colFile: 'الصورة', colLocation: 'الموقع', colCamera: 'الكاميرا', colDate: 'تاريخ الالتقاط', colOther: 'أخرى', yes: 'نعم',
  reading: 'جارٍ قراءة الصور…', modeTitle: 'ما الذي يُزال', modeLocation: 'الموقع فقط',
  modeLocationHelp: 'إحداثيات GPS والمدينة والبلد. تبقى الكاميرا والتاريخ والأوصاف.', modeAll: 'كل البيانات الوصفية',
  modeAllHelp: 'الكاميرا والإعدادات والأوصاف والتعليقات والموقع. يبقى الاتجاه حتى لا تدور الصور.',
  keepDate: 'إبقاء تاريخ الالتقاط', outputTitle: 'أين', outputCopy: 'إنشاء نسخ بجانب الأصول',
  outputReplace: 'استبدال الأصول', suffix: 'ينتهي اسم النسخة بـ', suffixLocation: ' (بدون موقع)',
  suffixAll: ' (بدون بيانات وصفية)', withLocation: '{count} بموقع', nothing: 'لا شيء لإزالته',
  apply: 'تنظيف {count} صورة', running: 'جارٍ التنظيف {done} / {total}…', done: 'نُظفت {count} صورة',
  failed: 'لم تُعدَّل {count}', close: 'إغلاق', trailer: 'بيانات الجهاز بعد الصورة: تُزال أيضًا',
  secondary: '{count} صورة إضافية بالداخل: نُظفت أيضًا', eUnsupported: 'صيغة غير مدعومة',
  eMotion: 'صورة متحركة: الفيديو المرفق غير مدعوم', eCorrupt: 'تعذرت القراءة بثقة: لم تُعدَّل',
  eExists: 'يوجد ملف باسم النسخة', eLocked: 'الملف قيد الاستخدام أو للقراءة فقط', eVerify: 'فشل التحقق: لم تُعدَّل',
  eLink: 'اختصار أو رابط: لم يُعدَّل', eNotAllowed: 'خارج Library', eTooLarge: 'الملف كبير جدًا', eGeneric: 'تعذر التنظيف',
};

const SV: Dict = {
  button: 'Ta bort plats', title: 'Fotointegritet', items: '{count} foton', onlyFormats: 'JPEG, PNG, WebP och HEIC',
  colFile: 'Foto', colLocation: 'Plats', colCamera: 'Kamera', colDate: 'Tagningsdatum', colOther: 'Övrigt', yes: 'Ja',
  reading: 'Läser foton…', modeTitle: 'Vad ska tas bort', modeLocation: 'Bara platsen',
  modeLocationHelp: 'GPS-koordinater, stad och land. Kamera, datum och beskrivningar finns kvar.', modeAll: 'All metadata',
  modeAllHelp: 'Kamera, inställningar, beskrivningar, kommentarer och plats. Orienteringen finns kvar så att foton inte vänds.',
  keepDate: 'Behåll tagningsdatum', outputTitle: 'Var', outputCopy: 'Skapa kopior bredvid originalen',
  outputReplace: 'Ersätt originalen', suffix: 'Kopians namn slutar med', suffixLocation: ' (utan plats)',
  suffixAll: ' (utan metadata)', withLocation: '{count} med plats', nothing: 'Inget att ta bort',
  apply: 'Rensa {count} foto(n)', running: 'Rensar {done} / {total}…', done: '{count} foto(n) rensade',
  failed: '{count} inte ändrade', close: 'Stäng', trailer: 'Enhetsdata efter bilden: tas också bort',
  secondary: '{count} extra bild(er) inuti: rensade också', eUnsupported: 'Format stöds inte',
  eMotion: 'Rörligt foto: den bifogade videon stöds inte', eCorrupt: 'Kunde inte läsas säkert: inte ändrad',
  eExists: 'En fil med kopians namn finns redan', eLocked: 'Filen används eller är skrivskyddad',
  eVerify: 'Kontrollen misslyckades: inte ändrad', eLink: 'Genväg eller länk: inte ändrad', eNotAllowed: 'Utanför Library',
  eTooLarge: 'Filen är för stor', eGeneric: 'Kunde inte rensa',
};

const JA: Dict = {
  button: '位置情報を削除', title: '写真のプライバシー', items: '{count} 枚', onlyFormats: 'JPEG、PNG、WebP、HEIC',
  colFile: '写真', colLocation: '位置情報', colCamera: 'カメラ', colDate: '撮影日', colOther: 'その他', yes: 'あり',
  reading: '写真を読み込み中…', modeTitle: '削除する内容', modeLocation: '位置情報のみ',
  modeLocationHelp: 'GPS 座標、都市、国。カメラ、日付、説明は残ります。', modeAll: 'すべてのメタデータ',
  modeAllHelp: 'カメラ、設定、説明、コメント、位置情報。写真が回転しないよう向きは残ります。',
  keepDate: '撮影日を残す', outputTitle: '保存先', outputCopy: '元のファイルの隣にコピーを作成',
  outputReplace: '元のファイルを置き換え', suffix: 'コピー名の末尾', suffixLocation: ' (位置情報なし)',
  suffixAll: ' (メタデータなし)', withLocation: '位置情報あり {count} 枚', nothing: '削除するものはありません',
  apply: '{count} 枚を処理', running: '処理中 {done} / {total}…', done: '{count} 枚を処理しました',
  failed: '{count} 枚は変更なし', close: '閉じる', trailer: '画像の後にある端末データ: これも削除',
  secondary: '内部の追加画像 {count} 枚: これも処理', eUnsupported: '対応していない形式',
  eMotion: '動く写真: 添付の動画には対応していません', eCorrupt: '確実に読み取れません: 変更なし',
  eExists: 'コピー名のファイルが既にあります', eLocked: 'ファイルが使用中か読み取り専用です',
  eVerify: '確認に失敗: 変更なし', eLink: 'ショートカットまたはリンク: 変更なし', eNotAllowed: 'Library の外',
  eTooLarge: 'ファイルが大きすぎます', eGeneric: '処理できません',
};

const KO: Dict = {
  button: '위치 정보 제거', title: '사진 개인정보', items: '사진 {count}장', onlyFormats: 'JPEG, PNG, WebP, HEIC',
  colFile: '사진', colLocation: '위치', colCamera: '카메라', colDate: '촬영 날짜', colOther: '기타', yes: '있음',
  reading: '사진 읽는 중…', modeTitle: '제거할 항목', modeLocation: '위치만',
  modeLocationHelp: 'GPS 좌표, 도시, 국가. 카메라, 날짜, 설명은 유지됩니다.', modeAll: '모든 메타데이터',
  modeAllHelp: '카메라, 설정, 설명, 댓글, 위치. 사진이 회전되지 않도록 방향은 유지됩니다.',
  keepDate: '촬영 날짜 유지', outputTitle: '저장 위치', outputCopy: '원본 옆에 사본 만들기',
  outputReplace: '원본 바꾸기', suffix: '사본 이름 끝', suffixLocation: ' (위치 없음)', suffixAll: ' (메타데이터 없음)',
  withLocation: '위치 있음 {count}장', nothing: '제거할 항목 없음', apply: '사진 {count}장 정리',
  running: '정리 중 {done} / {total}…', done: '사진 {count}장 정리됨', failed: '{count}장 변경 안 됨', close: '닫기',
  trailer: '이미지 뒤의 기기 데이터: 함께 제거', secondary: '내부 추가 이미지 {count}개: 함께 정리',
  eUnsupported: '지원하지 않는 형식', eMotion: '움직이는 사진: 첨부된 동영상은 지원하지 않음',
  eCorrupt: '확실히 읽을 수 없음: 변경 안 됨', eExists: '사본 이름의 파일이 이미 있음',
  eLocked: '파일이 사용 중이거나 읽기 전용', eVerify: '확인 실패: 변경 안 됨', eLink: '바로 가기 또는 링크: 변경 안 됨',
  eNotAllowed: 'Library 밖', eTooLarge: '파일이 너무 큼', eGeneric: '정리할 수 없음',
};

const ZH: Dict = {
  button: '移除位置', title: '照片隐私', items: '{count} 张照片', onlyFormats: 'JPEG、PNG、WebP 和 HEIC', colFile: '照片',
  colLocation: '位置', colCamera: '相机', colDate: '拍摄日期', colOther: '其他', yes: '有', reading: '正在读取照片…',
  modeTitle: '移除内容', modeLocation: '仅位置', modeLocationHelp: 'GPS 坐标、城市和国家。相机、日期和描述保留。',
  modeAll: '全部元数据', modeAllHelp: '相机、设置、描述、注释和位置。保留方向信息，照片不会被旋转。',
  keepDate: '保留拍摄日期', outputTitle: '保存位置', outputCopy: '在原文件旁创建副本', outputReplace: '替换原文件',
  suffix: '副本名称结尾', suffixLocation: ' (无位置)', suffixAll: ' (无元数据)', withLocation: '{count} 张有位置',
  nothing: '没有可移除的内容', apply: '清理 {count} 张照片', running: '正在清理 {done} / {total}…',
  done: '已清理 {count} 张照片', failed: '{count} 张未修改', close: '关闭', trailer: '图像后的设备数据：一并移除',
  secondary: '内部 {count} 张附加图像：一并清理', eUnsupported: '不支持的格式', eMotion: '动态照片：不支持附带的视频',
  eCorrupt: '无法可靠读取：未修改', eExists: '已存在同名副本文件', eLocked: '文件正在使用或只读', eVerify: '校验失败：未修改',
  eLink: '快捷方式或链接：未修改', eNotAllowed: '不在 Library 中', eTooLarge: '文件过大', eGeneric: '无法清理',
};

export const PHOTO_META_STRINGS: Record<AppLanguageCode, Dict> = {
  en: EN, fr: FR, es: ES, de: DE, it: IT, pt: PT, nl: NL, pl: PL, tr: TR, ru: RU, ar: AR,
  sv: SV, ja: JA, ko: KO, zh: ZH,
};

export const PHOTO_META_STRING_KEYS = Object.keys(EN) as PhotoMetaStringKey[];

export function photoMetaString(lang: AppLanguageCode, key: PhotoMetaStringKey, vars?: Record<string, string | number>): string {
  const raw = PHOTO_META_STRINGS[lang]?.[key] ?? EN[key];
  if (!vars) return raw;
  return raw.replace(/\{(\w+)\}/g, (_m, name: string) => (vars[name] !== undefined ? String(vars[name]) : ''));
}

/** Error code (Electron side) to string key. */
export function photoMetaErrorKey(code?: string): PhotoMetaStringKey {
  if (!code) return 'eGeneric';
  if (code === 'unsupported-format' || code === 'format-mismatch' || code === 'heic-unsupported') return 'eUnsupported';
  if (code === 'motion-photo') return 'eMotion';
  if (code === 'exists') return 'eExists';
  if (code === 'link') return 'eLink';
  if (code === 'not-allowed') return 'eNotAllowed';
  if (code === 'too-large') return 'eTooLarge';
  if (/^verify-|write-mismatch/.test(code)) return 'eVerify';
  if (/^(EBUSY|EPERM|EACCES|EROFS)$/.test(code)) return 'eLocked';
  if (/corrupt|unsupported|trailer|xmp-extended|exif-too-small/.test(code)) return 'eCorrupt';
  return 'eGeneric';
}
