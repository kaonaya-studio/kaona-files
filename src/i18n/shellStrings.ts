import type { AppLanguageCode } from './translations';

/**
 * Strings of the desktop window shell (sidebar, details panel, light/dark choice), kept apart
 * from translations.ts like the other feature dictionaries.
 */
const EN = {
  collapse: 'Collapse sidebar',
  expand: 'Expand sidebar',
  groupLibrary: 'Library',
  groupCleanup: 'Clean Up',
  groupTools: 'Tools',
  home: 'Home',
  details: 'Details',
  pages: 'Pages',
  size: 'Size',
  opened: 'Last opened',
  type: 'Type',
  open: 'Open',
  sign: 'Sign',
  compress: 'Compress',
  noSelection: 'Select a recent document to see its details here.',
};

export type ShellStringKey = keyof typeof EN;
type Dict = Record<ShellStringKey, string>;

const FR: Dict = {
  collapse: 'Replier la barre', expand: 'Déplier la barre', groupLibrary: 'Bibliothèque',
  groupCleanup: 'Nettoyage', groupTools: 'Outils', home: 'Accueil', details: 'Détails', pages: 'Pages', size: 'Taille',
  opened: 'Ouvert', type: 'Type', open: 'Ouvrir', sign: 'Signer', compress: 'Compresser',
  noSelection: 'Sélectionnez un document récent pour voir ses détails ici.',
};
const ES: Dict = {
  collapse: 'Contraer la barra', expand: 'Expandir la barra', groupLibrary: 'Biblioteca',
  groupCleanup: 'Limpieza', groupTools: 'Herramientas', home: 'Inicio', details: 'Detalles', pages: 'Páginas', size: 'Tamaño',
  opened: 'Abierto', type: 'Tipo', open: 'Abrir', sign: 'Firmar', compress: 'Comprimir',
  noSelection: 'Selecciona un documento reciente para ver sus detalles aquí.',
};
const DE: Dict = {
  collapse: 'Seitenleiste einklappen', expand: 'Seitenleiste ausklappen', groupLibrary: 'Bibliothek',
  groupCleanup: 'Aufräumen', groupTools: 'Werkzeuge', home: 'Start', details: 'Details', pages: 'Seiten', size: 'Größe',
  opened: 'Geöffnet', type: 'Typ', open: 'Öffnen', sign: 'Signieren', compress: 'Komprimieren',
  noSelection: 'Wähle ein zuletzt geöffnetes Dokument, um hier seine Details zu sehen.',
};
const IT: Dict = {
  collapse: 'Comprimi la barra', expand: 'Espandi la barra', groupLibrary: 'Libreria',
  groupCleanup: 'Pulizia', groupTools: 'Strumenti', home: 'Home', details: 'Dettagli', pages: 'Pagine', size: 'Dimensione',
  opened: 'Aperto', type: 'Tipo', open: 'Apri', sign: 'Firma', compress: 'Comprimi',
  noSelection: 'Seleziona un documento recente per vederne qui i dettagli.',
};
const PT: Dict = {
  collapse: 'Recolher a barra', expand: 'Expandir a barra', groupLibrary: 'Biblioteca',
  groupCleanup: 'Limpeza', groupTools: 'Ferramentas', home: 'Início', details: 'Detalhes', pages: 'Páginas', size: 'Tamanho',
  opened: 'Aberto', type: 'Tipo', open: 'Abrir', sign: 'Assinar', compress: 'Comprimir',
  noSelection: 'Selecione um documento recente para ver aqui os seus detalhes.',
};
const NL: Dict = {
  collapse: 'Zijbalk inklappen', expand: 'Zijbalk uitklappen', groupLibrary: 'Bibliotheek',
  groupCleanup: 'Opruimen', groupTools: 'Hulpmiddelen', home: 'Start', details: 'Details', pages: "Pagina's", size: 'Grootte',
  opened: 'Geopend', type: 'Type', open: 'Openen', sign: 'Ondertekenen', compress: 'Comprimeren',
  noSelection: 'Kies een recent document om hier de details te zien.',
};
const PL: Dict = {
  collapse: 'Zwiń pasek', expand: 'Rozwiń pasek', groupLibrary: 'Biblioteka',
  groupCleanup: 'Porządki', groupTools: 'Narzędzia', home: 'Start', details: 'Szczegóły', pages: 'Strony', size: 'Rozmiar',
  opened: 'Otwarto', type: 'Typ', open: 'Otwórz', sign: 'Podpisz', compress: 'Kompresuj',
  noSelection: 'Wybierz ostatni dokument, aby zobaczyć tutaj jego szczegóły.',
};
const TR: Dict = {
  collapse: 'Kenar çubuğunu daralt', expand: 'Kenar çubuğunu genişlet', groupLibrary: 'Kitaplık',
  groupCleanup: 'Temizlik', groupTools: 'Araçlar', home: 'Ana sayfa', details: 'Ayrıntılar', pages: 'Sayfalar', size: 'Boyut',
  opened: 'Açıldı', type: 'Tür', open: 'Aç', sign: 'İmzala', compress: 'Sıkıştır',
  noSelection: 'Ayrıntılarını burada görmek için son belgelerden birini seçin.',
};
const RU: Dict = {
  collapse: 'Свернуть панель', expand: 'Развернуть панель', groupLibrary: 'Библиотека',
  groupCleanup: 'Очистка', groupTools: 'Инструменты', home: 'Главная', details: 'Сведения', pages: 'Страницы', size: 'Размер',
  opened: 'Открыт', type: 'Тип', open: 'Открыть', sign: 'Подписать', compress: 'Сжать',
  noSelection: 'Выберите недавний документ, чтобы увидеть здесь его сведения.',
};
const AR: Dict = {
  collapse: 'طي الشريط الجانبي', expand: 'توسيع الشريط الجانبي', groupLibrary: 'المكتبة',
  groupCleanup: 'تنظيف', groupTools: 'الأدوات', home: 'الرئيسية', details: 'التفاصيل', pages: 'الصفحات', size: 'الحجم',
  opened: 'فُتح', type: 'النوع', open: 'فتح', sign: 'توقيع', compress: 'ضغط',
  noSelection: 'اختر مستندًا حديثًا لعرض تفاصيله هنا.',
};
const SV: Dict = {
  collapse: 'Fäll ihop sidofältet', expand: 'Fäll ut sidofältet', groupLibrary: 'Bibliotek',
  groupCleanup: 'Städa', groupTools: 'Verktyg', home: 'Hem', details: 'Detaljer', pages: 'Sidor', size: 'Storlek',
  opened: 'Öppnad', type: 'Typ', open: 'Öppna', sign: 'Signera', compress: 'Komprimera',
  noSelection: 'Välj ett nyligen öppnat dokument för att se detaljerna här.',
};
const JA: Dict = {
  collapse: 'サイドバーを折りたたむ', expand: 'サイドバーを展開', groupLibrary: 'ライブラリ',
  groupCleanup: 'クリーンアップ', groupTools: 'ツール', home: 'ホーム', details: '詳細', pages: 'ページ', size: 'サイズ',
  opened: '最終オープン', type: '種類', open: '開く', sign: '署名', compress: '圧縮',
  noSelection: '最近の書類を選ぶと、ここに詳細が表示されます。',
};
const KO: Dict = {
  collapse: '사이드바 접기', expand: '사이드바 펼치기', groupLibrary: '라이브러리',
  groupCleanup: '정리', groupTools: '도구', home: '홈', details: '세부 정보', pages: '페이지', size: '크기',
  opened: '최근 열기', type: '유형', open: '열기', sign: '서명', compress: '압축',
  noSelection: '최근 문서를 선택하면 여기에 세부 정보가 표시됩니다.',
};
const ZH: Dict = {
  collapse: '收起侧边栏', expand: '展开侧边栏', groupLibrary: '资料库',
  groupCleanup: '清理', groupTools: '工具', home: '主页', details: '详细信息', pages: '页数', size: '大小',
  opened: '上次打开', type: '类型', open: '打开', sign: '签名', compress: '压缩',
  noSelection: '选择一个最近的文档，即可在此查看详细信息。',
};

export const SHELL_STRINGS: Record<AppLanguageCode, Dict> = {
  en: EN, fr: FR, es: ES, de: DE, it: IT, pt: PT, nl: NL, pl: PL, tr: TR, ru: RU, ar: AR,
  sv: SV, ja: JA, ko: KO, zh: ZH,
};

export const SHELL_STRING_KEYS = Object.keys(EN) as ShellStringKey[];

export function shellString(lang: AppLanguageCode, key: ShellStringKey): string {
  return SHELL_STRINGS[lang]?.[key] ?? EN[key];
}
