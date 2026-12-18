import type { AppLanguageCode } from './translations';

/** Strings of the document toolbar, page tabs and the autofill form (kept apart from translations.ts). */
const EN = {
  continuous: 'Continuous', continuousTip: 'Continuous vertical scrolling',
  onePage: '1 Page', onePageTip: 'One page at a time',
  twoPages: '2 Pages', splitView: 'Split view', splitTip: 'Side-by-side view: read an annex or a second tab at the same time (Ctrl+\\)',
  excerpt: 'Snippet', pagesTab: 'Pages ({count})', notesTab: 'Notes ({count})', pageN: 'Page {n}', images: 'Images',
  fullName: 'Full name', role: 'Role / Title', company: 'Company', city: 'City', address: 'Street address', phone: 'Phone',
  snippets: 'Custom quick mentions ({date}, {city}):', snippetEx: 'e.g. Approved on {date}', addSnippet: 'Add snippet',
  themeNormal: 'Light', themeIvory: 'Ivory', themeDark: 'Dark', themeViolet: 'Violet', themeEmerald: 'Emerald', themeOcean: 'Ocean', themeRose: 'Rose',
};
type Dict = typeof EN;
export type ViewerStringKey = keyof Dict;

const FR: Dict = {
  continuous: 'Continu', continuousTip: 'Défilement vertical continu',
  onePage: '1 page', onePageTip: 'Affichage page par page',
  twoPages: '2 pages', splitView: 'Vue scindée', splitTip: 'Vue côte à côte : consulter une annexe ou un second onglet en parallèle (Ctrl+\\)',
  excerpt: 'Extrait', pagesTab: 'Pages ({count})', notesTab: 'Notes ({count})', pageN: 'Page {n}', images: 'Images',
  fullName: 'Nom complet', role: 'Fonction / Titre', company: 'Société / Organisation', city: 'Ville', address: 'Adresse postale', phone: 'Téléphone',
  snippets: 'Mentions rapides personnalisées ({date}, {city}) :', snippetEx: 'Ex : Bon pour accord le {date}', addSnippet: 'Ajouter la mention',
  themeNormal: 'Clair', themeIvory: 'Ivoire', themeDark: 'Sombre', themeViolet: 'Violet', themeEmerald: 'Émeraude', themeOcean: 'Océan', themeRose: 'Rose',
};
const ES: Dict = {
  continuous: 'Continuo', continuousTip: 'Desplazamiento vertical continuo',
  onePage: '1 página', onePageTip: 'Una página cada vez',
  twoPages: '2 páginas', splitView: 'Vista dividida', splitTip: 'Vista en paralelo: consultar un anexo o una segunda pestaña a la vez (Ctrl+\\)',
  excerpt: 'Fragmento', pagesTab: 'Páginas ({count})', notesTab: 'Notas ({count})', pageN: 'Página {n}', images: 'Imágenes',
  fullName: 'Nombre completo', role: 'Cargo / Título', company: 'Empresa', city: 'Ciudad', address: 'Dirección postal', phone: 'Teléfono',
  snippets: 'Menciones rápidas personalizadas ({date}, {city}):', snippetEx: 'Ej.: Conforme el {date}', addSnippet: 'Añadir mención',
  themeNormal: 'Claro', themeIvory: 'Marfil', themeDark: 'Oscuro', themeViolet: 'Violeta', themeEmerald: 'Esmeralda', themeOcean: 'Océano', themeRose: 'Rosa',
};
const DE: Dict = {
  continuous: 'Fortlaufend', continuousTip: 'Fortlaufendes vertikales Scrollen',
  onePage: '1 Seite', onePageTip: 'Seite für Seite',
  twoPages: '2 Seiten', splitView: 'Geteilte Ansicht', splitTip: 'Nebeneinander: Anhang oder zweiten Tab parallel ansehen (Strg+\\)',
  excerpt: 'Ausschnitt', pagesTab: 'Seiten ({count})', notesTab: 'Notizen ({count})', pageN: 'Seite {n}', images: 'Bilder',
  fullName: 'Vollständiger Name', role: 'Funktion / Titel', company: 'Firma', city: 'Stadt', address: 'Postanschrift', phone: 'Telefon',
  snippets: 'Eigene Kurzvermerke ({date}, {city}):', snippetEx: 'z. B. Einverstanden am {date}', addSnippet: 'Vermerk hinzufügen',
  themeNormal: 'Hell', themeIvory: 'Elfenbein', themeDark: 'Dunkel', themeViolet: 'Violett', themeEmerald: 'Smaragd', themeOcean: 'Ozean', themeRose: 'Rosa',
};
const IT: Dict = {
  continuous: 'Continuo', continuousTip: 'Scorrimento verticale continuo',
  onePage: '1 pagina', onePageTip: 'Una pagina alla volta',
  twoPages: '2 pagine', splitView: 'Vista divisa', splitTip: 'Vista affiancata: consultare un allegato o una seconda scheda in parallelo (Ctrl+\\)',
  excerpt: 'Estratto', pagesTab: 'Pagine ({count})', notesTab: 'Note ({count})', pageN: 'Pagina {n}', images: 'Immagini',
  fullName: 'Nome completo', role: 'Ruolo / Titolo', company: 'Azienda', city: 'Città', address: 'Indirizzo postale', phone: 'Telefono',
  snippets: 'Menzioni rapide personalizzate ({date}, {city}):', snippetEx: 'Es.: Per accettazione il {date}', addSnippet: 'Aggiungi menzione',
  themeNormal: 'Chiaro', themeIvory: 'Avorio', themeDark: 'Scuro', themeViolet: 'Viola', themeEmerald: 'Smeraldo', themeOcean: 'Oceano', themeRose: 'Rosa',
};
const PT: Dict = {
  continuous: 'Contínuo', continuousTip: 'Rolagem vertical contínua',
  onePage: '1 página', onePageTip: 'Uma página de cada vez',
  twoPages: '2 páginas', splitView: 'Vista dividida', splitTip: 'Vista lado a lado: consultar um anexo ou um segundo separador em paralelo (Ctrl+\\)',
  excerpt: 'Excerto', pagesTab: 'Páginas ({count})', notesTab: 'Notas ({count})', pageN: 'Página {n}', images: 'Imagens',
  fullName: 'Nome completo', role: 'Função / Título', company: 'Empresa', city: 'Cidade', address: 'Morada postal', phone: 'Telefone',
  snippets: 'Menções rápidas personalizadas ({date}, {city}):', snippetEx: 'Ex.: De acordo em {date}', addSnippet: 'Adicionar menção',
  themeNormal: 'Claro', themeIvory: 'Marfim', themeDark: 'Escuro', themeViolet: 'Violeta', themeEmerald: 'Esmeralda', themeOcean: 'Oceano', themeRose: 'Rosa',
};
const NL: Dict = {
  continuous: 'Doorlopend', continuousTip: 'Doorlopend verticaal scrollen',
  onePage: '1 pagina', onePageTip: 'Pagina voor pagina',
  twoPages: '2 pagina’s', splitView: 'Gesplitste weergave', splitTip: 'Naast elkaar: een bijlage of een tweede tabblad tegelijk bekijken (Ctrl+\\)',
  excerpt: 'Fragment', pagesTab: 'Pagina’s ({count})', notesTab: 'Notities ({count})', pageN: 'Pagina {n}', images: 'Afbeeldingen',
  fullName: 'Volledige naam', role: 'Functie / Titel', company: 'Bedrijf', city: 'Plaats', address: 'Postadres', phone: 'Telefoon',
  snippets: 'Eigen snelle vermeldingen ({date}, {city}):', snippetEx: 'bijv. Akkoord op {date}', addSnippet: 'Vermelding toevoegen',
  themeNormal: 'Licht', themeIvory: 'Ivoor', themeDark: 'Donker', themeViolet: 'Violet', themeEmerald: 'Smaragd', themeOcean: 'Oceaan', themeRose: 'Roze',
};
const PL: Dict = {
  continuous: 'Ciągły', continuousTip: 'Ciągłe przewijanie w pionie',
  onePage: '1 strona', onePageTip: 'Strona po stronie',
  twoPages: '2 strony', splitView: 'Widok podzielony', splitTip: 'Obok siebie: przeglądaj załącznik lub drugą kartę równolegle (Ctrl+\\)',
  excerpt: 'Fragment', pagesTab: 'Strony ({count})', notesTab: 'Notatki ({count})', pageN: 'Strona {n}', images: 'Obrazy',
  fullName: 'Imię i nazwisko', role: 'Stanowisko / Tytuł', company: 'Firma', city: 'Miasto', address: 'Adres pocztowy', phone: 'Telefon',
  snippets: 'Własne szybkie wzmianki ({date}, {city}):', snippetEx: 'np. Zatwierdzono dnia {date}', addSnippet: 'Dodaj wzmiankę',
  themeNormal: 'Jasny', themeIvory: 'Kość słoniowa', themeDark: 'Ciemny', themeViolet: 'Fiolet', themeEmerald: 'Szmaragd', themeOcean: 'Ocean', themeRose: 'Róż',
};
const TR: Dict = {
  continuous: 'Sürekli', continuousTip: 'Sürekli dikey kaydırma',
  onePage: '1 sayfa', onePageTip: 'Sayfa sayfa görünüm',
  twoPages: '2 sayfa', splitView: 'Bölünmüş görünüm', splitTip: 'Yan yana görünüm: bir eki veya ikinci sekmeyi aynı anda incele (Ctrl+\\)',
  excerpt: 'Alıntı', pagesTab: 'Sayfalar ({count})', notesTab: 'Notlar ({count})', pageN: 'Sayfa {n}', images: 'Görseller',
  fullName: 'Ad soyad', role: 'Görev / Unvan', company: 'Şirket', city: 'Şehir', address: 'Posta adresi', phone: 'Telefon',
  snippets: 'Özel hızlı notlar ({date}, {city}):', snippetEx: 'örn. {date} tarihinde onaylandı', addSnippet: 'Not ekle',
  themeNormal: 'Açık', themeIvory: 'Fildişi', themeDark: 'Koyu', themeViolet: 'Mor', themeEmerald: 'Zümrüt', themeOcean: 'Okyanus', themeRose: 'Pembe',
};
const RU: Dict = {
  continuous: 'Непрерывно', continuousTip: 'Непрерывная вертикальная прокрутка',
  onePage: '1 страница', onePageTip: 'По одной странице',
  twoPages: '2 страницы', splitView: 'Разделённый вид', splitTip: 'Рядом: просматривайте приложение или вторую вкладку одновременно (Ctrl+\\)',
  excerpt: 'Фрагмент', pagesTab: 'Страницы ({count})', notesTab: 'Заметки ({count})', pageN: 'Страница {n}', images: 'Изображения',
  fullName: 'Полное имя', role: 'Должность / Звание', company: 'Компания', city: 'Город', address: 'Почтовый адрес', phone: 'Телефон',
  snippets: 'Свои быстрые пометки ({date}, {city}):', snippetEx: 'напр. Согласовано {date}', addSnippet: 'Добавить пометку',
  themeNormal: 'Светлая', themeIvory: 'Слоновая кость', themeDark: 'Тёмная', themeViolet: 'Фиолетовая', themeEmerald: 'Изумруд', themeOcean: 'Океан', themeRose: 'Розовая',
};
const AR: Dict = {
  continuous: 'متواصل', continuousTip: 'تمرير عمودي متواصل',
  onePage: 'صفحة واحدة', onePageTip: 'صفحة بصفحة',
  twoPages: 'صفحتان', splitView: 'عرض مقسّم', splitTip: 'عرض جنبًا إلى جنب: اطّلع على ملحق أو على علامة تبويب ثانية في الوقت نفسه (Ctrl+\\)',
  excerpt: 'مقتطف', pagesTab: 'الصفحات ({count})', notesTab: 'الملاحظات ({count})', pageN: 'صفحة {n}', images: 'صور',
  fullName: 'الاسم الكامل', role: 'الوظيفة / اللقب', company: 'الشركة', city: 'المدينة', address: 'العنوان البريدي', phone: 'الهاتف',
  snippets: 'عبارات سريعة مخصّصة ({date}، {city}):', snippetEx: 'مثال: تمت الموافقة بتاريخ {date}', addSnippet: 'إضافة العبارة',
  themeNormal: 'فاتح', themeIvory: 'عاجي', themeDark: 'داكن', themeViolet: 'بنفسجي', themeEmerald: 'زمردي', themeOcean: 'محيطي', themeRose: 'وردي',
};
const SV: Dict = {
  continuous: 'Löpande', continuousTip: 'Löpande vertikal rullning',
  onePage: '1 sida', onePageTip: 'En sida i taget',
  twoPages: '2 sidor', splitView: 'Delad vy', splitTip: 'Sida vid sida: visa en bilaga eller en andra flik samtidigt (Ctrl+\\)',
  excerpt: 'Utdrag', pagesTab: 'Sidor ({count})', notesTab: 'Anteckningar ({count})', pageN: 'Sida {n}', images: 'Bilder',
  fullName: 'Fullständigt namn', role: 'Befattning / Titel', company: 'Företag', city: 'Ort', address: 'Postadress', phone: 'Telefon',
  snippets: 'Egna snabbtexter ({date}, {city}):', snippetEx: 't.ex. Godkänt den {date}', addSnippet: 'Lägg till text',
  themeNormal: 'Ljust', themeIvory: 'Elfenben', themeDark: 'Mörkt', themeViolet: 'Violett', themeEmerald: 'Smaragd', themeOcean: 'Hav', themeRose: 'Rosa',
};
const JA: Dict = {
  continuous: '連続', continuousTip: '縦方向に連続スクロール',
  onePage: '1ページ', onePageTip: '1ページずつ表示',
  twoPages: '2ページ', splitView: '分割表示', splitTip: '並べて表示：付属書類や2つ目のタブを同時に確認（Ctrl+\\）',
  excerpt: '抜粋', pagesTab: 'ページ（{count}）', notesTab: 'メモ（{count}）', pageN: '{n}ページ', images: '画像',
  fullName: '氏名', role: '役職 / 肩書き', company: '会社', city: '市区町村', address: '住所', phone: '電話番号',
  snippets: 'カスタム定型文（{date}、{city}）：', snippetEx: '例：{date}承認済み', addSnippet: '定型文を追加',
  themeNormal: 'ライト', themeIvory: 'アイボリー', themeDark: 'ダーク', themeViolet: 'バイオレット', themeEmerald: 'エメラルド', themeOcean: 'オーシャン', themeRose: 'ローズ',
};
const KO: Dict = {
  continuous: '연속', continuousTip: '세로 연속 스크롤',
  onePage: '1페이지', onePageTip: '한 페이지씩 보기',
  twoPages: '2페이지', splitView: '분할 보기', splitTip: '나란히 보기: 첨부 문서나 두 번째 탭을 동시에 확인 (Ctrl+\\)',
  excerpt: '발췌', pagesTab: '페이지 ({count})', notesTab: '메모 ({count})', pageN: '{n}페이지', images: '이미지',
  fullName: '이름', role: '직책 / 직함', company: '회사', city: '도시', address: '우편 주소', phone: '전화번호',
  snippets: '사용자 지정 빠른 문구 ({date}, {city}):', snippetEx: '예: {date} 승인', addSnippet: '문구 추가',
  themeNormal: '라이트', themeIvory: '아이보리', themeDark: '다크', themeViolet: '바이올렛', themeEmerald: '에메랄드', themeOcean: '오션', themeRose: '로즈',
};
const ZH: Dict = {
  continuous: '连续', continuousTip: '垂直连续滚动',
  onePage: '单页', onePageTip: '逐页显示',
  twoPages: '双页', splitView: '分屏视图', splitTip: '并排查看：同时查看附件或第二个标签页（Ctrl+\\）',
  excerpt: '摘录', pagesTab: '页面（{count}）', notesTab: '批注（{count}）', pageN: '第 {n} 页', images: '图片',
  fullName: '姓名', role: '职务 / 头衔', company: '公司', city: '城市', address: '通信地址', phone: '电话',
  snippets: '自定义快捷用语（{date}、{city}）：', snippetEx: '例如：{date} 已批准', addSnippet: '添加用语',
  themeNormal: '浅色', themeIvory: '象牙白', themeDark: '深色', themeViolet: '紫罗兰', themeEmerald: '翡翠绿', themeOcean: '海洋', themeRose: '玫瑰',
};

const VIEWER_STRINGS: Record<AppLanguageCode, Dict> = {
  en: EN, fr: FR, es: ES, de: DE, it: IT, pt: PT, nl: NL, pl: PL, tr: TR, ru: RU, ar: AR, sv: SV, ja: JA, ko: KO, zh: ZH,
};

export function viewerString(lang: AppLanguageCode, key: ViewerStringKey, vars?: Record<string, string | number>): string {
  const raw = VIEWER_STRINGS[lang]?.[key] ?? EN[key];
  if (!vars) return raw;
  return raw.replace(/\{(\w+)\}/g, (_m, name: string) => (vars[name] !== undefined ? String(vars[name]) : `{${name}}`));
}

/** Short label of a reading theme in the interface language ("OLED" is the same everywhere). */
export function themeShortLabel(lang: AppLanguageCode, id: string, fallback: string): string {
  const key: Record<string, ViewerStringKey> = {
    normal: 'themeNormal', 'claude-warm': 'themeIvory', 'dark-paper': 'themeDark', 'violet-kaona': 'themeViolet',
    'emerald-cyber': 'themeEmerald', 'ocean-midnight': 'themeOcean', 'rose-dawn': 'themeRose',
  };
  return key[id] ? viewerString(lang, key[id]) : fallback;
}
