// Kaona Files Extension Popup — 15 Languages + Auto OS/Browser Locale Resolution

const STORAGE_KEYS = {
  AUTO_INTERCEPT: 'kaona_ext_auto_intercept',
  INTERCEPT_ATTACHMENTS: 'kaona_ext_intercept_attachments',
};

const COPY = {
  en: {
    subtitle: 'Local PDF, EPUB & Sign Studio',
    openCurrent: 'Open current tab in Kaona Files',
    openStudio: 'Open Kaona Files Studio',
    autoTitle: 'Read PDFs in browser',
    autoDesc: 'Automatically open web & local PDFs in Kaona Files instead of the default viewer',
    attTitle: 'Intercept forced PDF downloads',
    attDesc: 'Also open attachment-header PDFs directly in a tab',
    fileTip: 'Allow local file:// PDF access in extension settings →',
    privacy: '100% Local • Zero Cloud',
    bug: 'Report a Bug',
    settings: 'Settings',
  },
  fr: {
    subtitle: 'Studio PDF, EPUB & Signature local',
    openCurrent: 'Ouvrir cet onglet dans Kaona Files',
    openStudio: 'Ouvrir Kaona Files Studio',
    autoTitle: 'Lire les PDF dans le navigateur',
    autoDesc: 'Ouvre automatiquement les PDF web et locaux dans Kaona Files à la place d’Adobe',
    attTitle: 'Intercepter aussi les téléchargements PDF',
    attDesc: 'Ouvre dans un onglet les PDF forcés en pièce jointe',
    fileTip: 'Autoriser l’accès aux fichiers locaux (file://) →',
    privacy: '100 % Local • Zéro Cloud',
    bug: 'Signaler un bug',
    settings: 'Paramètres',
  },
  es: {
    subtitle: 'Estudio local de PDF, EPUB y Firma',
    openCurrent: 'Abrir esta pestaña en Kaona Files',
    openStudio: 'Abrir Kaona Files Studio',
    autoTitle: 'Leer PDF en el navegador',
    autoDesc: 'Abre automáticamente los PDF web y locales en Kaona Files',
    attTitle: 'Interceptar descargas forzadas de PDF',
    attDesc: 'Abrir también los PDF adjuntos directamente en una pestaña',
    fileTip: 'Permitir acceso a archivos locales (file://) →',
    privacy: '100 % Local • Cero Nube',
    bug: 'Informar de un error',
    settings: 'Ajustes',
  },
  de: {
    subtitle: 'Lokales PDF-, EPUB- & Signatur-Studio',
    openCurrent: 'Aktuellen Tab in Kaona Files öffnen',
    openStudio: 'Kaona Files Studio öffnen',
    autoTitle: 'PDFs direkt im Browser lesen',
    autoDesc: 'Öffnet Web- und lokale PDFs automatisch in Kaona Files statt im Standard-Viewer',
    attTitle: 'Erzwungene PDF-Downloads abfangen',
    attDesc: 'Auch PDF-Anhänge direkt in einem Tab öffnen',
    fileTip: 'Zugriff auf lokale Datei-URLs (file://) aktivieren →',
    privacy: '100 % Lokal • Ohne Cloud',
    bug: 'Fehler melden',
    settings: 'Einstellungen',
  },
  it: {
    subtitle: 'Studio locale PDF, EPUB e Firma',
    openCurrent: 'Apri questa scheda in Kaona Files',
    openStudio: 'Apri Kaona Files Studio',
    autoTitle: 'Leggi i PDF nel browser',
    autoDesc: 'Apre automaticamente i PDF web e locali in Kaona Files',
    attTitle: 'Intercetta download PDF forzati',
    attDesc: 'Apri anche i PDF allegati direttamente in una scheda',
    fileTip: 'Consenti accesso agli URL di file locali (file://) →',
    privacy: '100% Locale • Zero Cloud',
    bug: 'Segnala un bug',
    settings: 'Impostazioni',
  },
  pt: {
    subtitle: 'Estúdio local de PDF, EPUB e Assinatura',
    openCurrent: 'Abrir este separador no Kaona Files',
    openStudio: 'Abrir Kaona Files Studio',
    autoTitle: 'Ler PDFs no navegador',
    autoDesc: 'Abre automaticamente PDFs da web e locais no Kaona Files',
    attTitle: 'Intercetar transferências forçadas de PDF',
    attDesc: 'Abrir também PDFs de anexo diretamente num separador',
    fileTip: 'Permitir acesso a URLs de ficheiros locais (file://) →',
    privacy: '100% Local • Zero Nuvem',
    bug: ' Comunicar erro',
    settings: 'Definições',
  },
  nl: {
    subtitle: 'Lokale PDF-, EPUB- & Ondertekenstudio',
    openCurrent: 'Huidig tabblad openen in Kaona Files',
    openStudio: 'Kaona Files Studio openen',
    autoTitle: 'PDF’s lezen in de browser',
    autoDesc: 'Open web- en lokale PDF’s automatisch in Kaona Files',
    attTitle: 'Geforceerde PDF-downloads onderscheppen',
    attDesc: 'Open bijlage-PDF’s ook direct in een tabblad',
    fileTip: 'Toegang tot lokale bestands-URL’s (file://) toestaan →',
    privacy: '100% Lokaal • Geen Cloud',
    bug: 'Bug melden',
    settings: 'Instellingen',
  },
  pl: {
    subtitle: 'Lokalne studio PDF, EPUB i podpisu',
    openCurrent: 'Otwórz bieżącą kartę w Kaona Files',
    openStudio: 'Otwórz Kaona Files Studio',
    autoTitle: 'Czytaj pliki PDF w przeglądarce',
    autoDesc: 'Automatycznie otwieraj pliki PDF z sieci i dysku w Kaona Files',
    attTitle: 'Przechwytuj wymuszone pobieranie PDF',
    attDesc: 'Otwieraj również załączniki PDF bezpośrednio w karcie',
    fileTip: 'Zezwól na dostęp do lokalnych plików (file://) →',
    privacy: '100% Lokalnie • Bez Chmury',
    bug: 'Zgłoś błąd',
    settings: 'Ustawienia',
  },
  tr: {
    subtitle: 'Yerel PDF, EPUB ve İmza Stüdyosu',
    openCurrent: 'Geçerli sekmeyi Kaona Files ile aç',
    openStudio: 'Kaona Files Studio’yu aç',
    autoTitle: 'PDF’leri tarayıcıda oku',
    autoDesc: 'Web ve yerel PDF dosyalarını otomatik olarak Kaona Files içinde aç',
    attTitle: 'Zorunlu PDF indirmelerini yakala',
    attDesc: 'Ek olarak gönderilen PDF’leri de doğrudan sekmede aç',
    fileTip: 'Yerel dosya (file://) erişimine izin ver →',
    privacy: '%100 Yerel • Sıfır Bulut',
    bug: 'Hata bildir',
    settings: 'Ayarlar',
  },
  ru: {
    subtitle: 'Локальная студия PDF, EPUB и подписи',
    openCurrent: 'Открыть текущую вкладку в Kaona Files',
    openStudio: 'Открыть Kaona Files Studio',
    autoTitle: 'Читать PDF прямо в браузере',
    autoDesc: 'Автоматически открывать веб- и локальные PDF в Kaona Files',
    attTitle: 'Перехватывать принудительные загрузки PDF',
    attDesc: 'Открывать вложенные PDF прямо во вкладке',
    fileTip: 'Разрешить доступ к локальным файлам (file://) →',
    privacy: '100% Локально • Без Облака',
    bug: 'Сообщить об ошибке',
    settings: 'Настройки',
  },
  ar: {
    subtitle: 'استوديو PDF وEPUB والتوقيع المحلي',
    openCurrent: 'فتح علامة التبويب الحالية في Kaona Files',
    openStudio: 'فتح استوديو Kaona Files',
    autoTitle: 'قراءة ملفات PDF داخل المتصفح',
    autoDesc: 'فتح ملفات PDF تلقائياً في Kaona Files بدلاً من العارض الافتراضي',
    attTitle: 'اعتراض تنزيلات PDF القسرية',
    attDesc: 'فتح مرفقات PDF مباشرة في علامة تبويب',
    fileTip: 'السماح بالوصول إلى الملفات المحلية (file://) ←',
    privacy: 'محلي 100% • بدون سحابة',
    bug: 'الإبلاغ عن خطأ',
    settings: 'الإعدادات',
  },
  sv: {
    subtitle: 'Lokal PDF-, EPUB- och signeringsstudio',
    openCurrent: 'Öppna aktuell flik i Kaona Files',
    openStudio: 'Öppna Kaona Files Studio',
    autoTitle: 'Läs PDF-filer i webbläsaren',
    autoDesc: 'Öppna automatiskt webb- och lokala PDF-filer i Kaona Files',
    attTitle: 'Fånga påtvingade PDF-nedladdningar',
    attDesc: 'Öppna även bifogade PDF-filer direkt i en flik',
    fileTip: 'Tillåt åtkomst till lokala fil-URL:er (file://) →',
    privacy: '100 % Lokalt • Inget Moln',
    bug: 'Rapportera ett fel',
    settings: 'Inställningar',
  },
  ja: {
    subtitle: 'ローカル PDF・EPUB・署名スタジオ',
    openCurrent: '現在のタブを Kaona Files で開く',
    openStudio: 'Kaona Files Studio を開く',
    autoTitle: 'ブラウザで PDF を直接開く',
    autoDesc: 'Web およびローカルの PDF を自動的に Kaona Files で表示します',
    attTitle: '強制ダウンロード PDF もタブで開く',
    attDesc: '添付形式の PDF もブラウザ内で直接プレビュー',
    fileTip: 'ローカルファイル (file://) へのアクセスを許可 →',
    privacy: '100% ローカル • クラウド送信なし',
    bug: 'バグを報告',
    settings: '設定',
  },
  ko: {
    subtitle: '로컬 PDF · EPUB · 전자서명 스튜디오',
    openCurrent: '현재 탭을 Kaona Files로 열기',
    openStudio: 'Kaona Files Studio 열기',
    autoTitle: '브라우저에서 PDF 바로 읽기',
    autoDesc: '웹 및 로컬 PDF를 기본 뷰어 대신 Kaona Files에서 자동으로 엽니다',
    attTitle: '강제 다운로드 PDF도 탭에서 열기',
    attDesc: '첨부 파일 헤더 PDF도 새 탭에서 바로 열기',
    fileTip: '로컬 파일(file://) URL 액세스 허용 →',
    privacy: '100% 로컬 처리 • 클라우드 없음',
    bug: '버그 신고',
    settings: '설정',
  },
  zh: {
    subtitle: '本地 PDF、EPUB 与签名工作室',
    openCurrent: '在 Kaona Files 中打开当前标签页',
    openStudio: '打开 Kaona Files 工作室',
    autoTitle: '在浏览器中直接阅读 PDF',
    autoDesc: '自动使用 Kaona Files 打开网页与本地 PDF，替代默认阅读器',
    attTitle: '拦截强制下载的 PDF',
    attDesc: '将附件形式的 PDF 也直接在标签页中打开',
    fileTip: '允许访问本地文件网址 (file://) →',
    privacy: '100% 本地运行 • 零云端上传',
    bug: '报告问题',
    settings: '设置',
  },
};

function resolveLocale() {
  const saved = (localStorage.getItem('kaona:locale') || localStorage.getItem('kaona_pdf_language') || 'auto').trim().toLowerCase();
  if (saved !== 'auto' && COPY[saved]) return saved;

  const candidates = [
    ...(navigator.languages || []),
    chrome.i18n?.getUILanguage?.() || '',
    navigator.language || '',
  ];
  for (const raw of candidates) {
    const base = String(raw || '').toLowerCase().split(/[-_]/)[0];
    if (COPY[base]) return base;
  }
  return 'en';
}

function applyTranslations() {
  const lang = resolveLocale();
  const dict = COPY[lang] || COPY.en;
  document.documentElement.lang = lang;
  document.documentElement.dir = lang === 'ar' ? 'rtl' : 'ltr';

  document.getElementById('lbl-subtitle').textContent = dict.subtitle;
  document.getElementById('lbl-open-current').textContent = dict.openCurrent;
  document.getElementById('lbl-open-studio').textContent = dict.openStudio;
  document.getElementById('lbl-auto-title').textContent = dict.autoTitle;
  document.getElementById('lbl-auto-desc').textContent = dict.autoDesc;
  document.getElementById('lbl-att-title').textContent = dict.attTitle;
  document.getElementById('lbl-att-desc').textContent = dict.attDesc;
  document.getElementById('lbl-file-tip').textContent = dict.fileTip;
  document.getElementById('lbl-privacy').textContent = dict.privacy;
  document.getElementById('btn-bug').title = dict.bug;
  document.getElementById('btn-settings').title = dict.settings;

  const ver = chrome.runtime.getManifest?.()?.version || '2.4.0';
  document.getElementById('lbl-version').textContent = `v${ver}`;
}

async function initPopup() {
  applyTranslations();

  // Kaona Kit 1.0.0 sounds in popup only (never in MV3 service worker)
  const playSon = (id) => {
    try {
      globalThis.KaonaSons?.jouer?.(id);
    } catch {
      // ignore
    }
  };
  try {
    globalThis.KaonaSons?.ecouter?.(document);
  } catch {
    // ignore
  }

  const chkAuto = document.getElementById('chk-auto-intercept');
  const chkAtt = document.getElementById('chk-attachments');
  const btnOpenCurrent = document.getElementById('btn-open-current');
  const btnOpenStudio = document.getElementById('btn-open-studio');
  const btnFileTip = document.getElementById('btn-file-access-tip');
  const btnBug = document.getElementById('btn-bug');
  const btnSettings = document.getElementById('btn-settings');

  [btnOpenCurrent, btnOpenStudio, btnFileTip, btnBug, btnSettings].forEach((el) => {
    if (!el) return;
    el.setAttribute('data-kaona-survol', 'hover');
    el.setAttribute('data-kaona-son', 'click');
  });

  const stored = await chrome.storage.local.get([
    STORAGE_KEYS.AUTO_INTERCEPT,
    STORAGE_KEYS.INTERCEPT_ATTACHMENTS,
  ]);
  chkAuto.checked =
    typeof stored[STORAGE_KEYS.AUTO_INTERCEPT] === 'boolean'
      ? stored[STORAGE_KEYS.AUTO_INTERCEPT]
      : true;
  chkAtt.checked = Boolean(stored[STORAGE_KEYS.INTERCEPT_ATTACHMENTS]);

  chkAuto.addEventListener('change', async () => {
    playSon(chkAuto.checked ? 'toggle-on' : 'toggle-off');
    await chrome.storage.local.set({ [STORAGE_KEYS.AUTO_INTERCEPT]: chkAuto.checked });
    chrome.runtime.sendMessage({ type: 'KAONA_SYNC_PREFS' });
  });

  chkAtt.addEventListener('change', async () => {
    playSon(chkAtt.checked ? 'toggle-on' : 'toggle-off');
    await chrome.storage.local.set({ [STORAGE_KEYS.INTERCEPT_ATTACHMENTS]: chkAtt.checked });
    chrome.runtime.sendMessage({ type: 'KAONA_SYNC_PREFS' });
  });

  // Check active tab to offer 1-click "Open current tab in Kaona Files" if viewing a PDF or HTTP/file URL.
  // No "tabs" permission; the host permissions are what expose activeTab.url here.
  try {
    const [activeTab] = await chrome.tabs.query({ active: true, currentWindow: true });
    const url = activeTab?.url || '';
    if (
      url &&
      /^(https?|file):/i.test(url) &&
      !url.startsWith(chrome.runtime.getURL(''))
    ) {
      btnOpenCurrent.classList.remove('hidden');
      btnOpenCurrent.addEventListener('click', async () => {
        let viewerUrl = `${chrome.runtime.getURL('index.html')}?kaona_src=${encodeURIComponent(url)}`;
        try {
          // Same per-install key as the background worker: marks the URL as built by the extension
          const stored = await chrome.storage.local.get('kaona_ext_nav_key');
          const navKey = stored?.kaona_ext_nav_key;
          if (typeof navKey === 'string' && /^[a-f0-9]{32}$/.test(navKey)) {
            viewerUrl += `&kaona_k=${navKey}`;
          }
        } catch {
          // Without the key the viewer asks the user to confirm
        }
        if (activeTab?.id != null) {
          chrome.tabs.update(activeTab.id, { url: viewerUrl });
        } else {
          chrome.tabs.create({ url: viewerUrl });
        }
        window.close();
      });
    }
  } catch {
    // Ignore tab query errors
  }

  btnOpenStudio.addEventListener('click', () => {
    chrome.tabs.create({ url: chrome.runtime.getURL('index.html') });
    window.close();
  });

  btnBug.addEventListener('click', () => {
    chrome.tabs.create({ url: `${chrome.runtime.getURL('index.html')}?kaona_modal=bug` });
    window.close();
  });

  btnSettings.addEventListener('click', () => {
    chrome.tabs.create({ url: `${chrome.runtime.getURL('index.html')}?kaona_modal=settings` });
    window.close();
  });

  // Ensure background DNR responseHeaders rules are synced and active
  try {
    chrome.runtime.sendMessage({ type: 'KAONA_GET_STATUS' }, () => {
      void chrome.runtime.lastError;
    });
  } catch {
    // Ignore
  }

  // Check if local file:// scheme access is enabled; if not, display helpful 1-click shortcut
  try {
    chrome.extension.isAllowedFileSchemeAccess((isAllowed) => {
      if (!isAllowed) {
        btnFileTip.classList.remove('hidden');
        btnFileTip.addEventListener('click', () => {
          chrome.tabs.create({ url: `chrome://extensions/?id=${chrome.runtime.id}` });
          window.close();
        });
      }
    });
  } catch {
    // Ignore
  }
}

document.addEventListener('DOMContentLoaded', () => {
  void initPopup();
});
