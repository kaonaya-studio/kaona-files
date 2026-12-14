// Kaona Files — Manifest V3 Background Service Worker (Chrome / Brave / Edge / Vivaldi / Arc)
// Uses Chromium 128+ native C++ declarativeNetRequest `responseHeaders` redirects so dynamic
// authenticated PDF streams without `.pdf` in the URL (e.g. Bandcamp print_labels, Stripe, ERPs)
// are intercepted in 0ms BEFORE Brave/Chrome's built-in MimeHandlerView PDFium viewer starts,
// even when the MV3 Service Worker is asleep.

const STORAGE_KEYS = {
  AUTO_INTERCEPT: 'kaona_ext_auto_intercept',
  INTERCEPT_ATTACHMENTS: 'kaona_ext_intercept_attachments',
};

// Session rule ID ranges used for temporary rules (cleaned on every service-worker start)
const STRICT_COOKIE_RULE_ID_MIN = 9500;
const STRICT_COOKIE_RULE_ID_MAX = 9999;
const NATIVE_VIEWER_RULE_ID_MIN = 5000;
const NATIVE_VIEWER_RULE_ID_MAX = 8999;
let nextStrictCookieRuleId = STRICT_COOKIE_RULE_ID_MIN;
// Strict-cookie fetches are serialized so two temporary Cookie rules never coexist
let strictCookieQueue = Promise.resolve();

function escapeRegex(str) {
  return String(str).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

function isFromKaonaViewerPage(sender) {
  if (!sender || sender.id !== chrome.runtime.id) return false;
  const viewerBase = chrome.runtime.getURL('index.html');
  return typeof sender.url === 'string' && sender.url.startsWith(viewerBase);
}

// Remove temporary session rules left behind if a previous service worker was killed mid-request
void (async () => {
  try {
    const rules = await chrome.declarativeNetRequest.getSessionRules();
    const stale = rules
      .map((r) => r.id)
      .filter(
        (id) =>
          (id >= STRICT_COOKIE_RULE_ID_MIN && id <= STRICT_COOKIE_RULE_ID_MAX) ||
          (id >= NATIVE_VIEWER_RULE_ID_MIN && id <= NATIVE_VIEWER_RULE_ID_MAX)
      );
    if (stale.length > 0) {
      await chrome.declarativeNetRequest.updateSessionRules({ removeRuleIds: stale });
    }
  } catch {
    // Ignore
  }
})();

// Track recent POST main_frame navigations so we don't re-issue GET on non-idempotent POST streams
const recentPostByTab = new Map();
// One-time native-viewer bypass per tab
const memoryBypassByTab = new Map();

async function getExtensionPrefs() {
  try {
    const stored = await chrome.storage.local.get([
      STORAGE_KEYS.AUTO_INTERCEPT,
      STORAGE_KEYS.INTERCEPT_ATTACHMENTS,
    ]);
    return {
      autoIntercept:
        typeof stored[STORAGE_KEYS.AUTO_INTERCEPT] === 'boolean'
          ? stored[STORAGE_KEYS.AUTO_INTERCEPT]
          : true,
      interceptAttachments: Boolean(stored[STORAGE_KEYS.INTERCEPT_ATTACHMENTS]),
    };
  } catch {
    return { autoIntercept: true, interceptAttachments: false };
  }
}

async function markTabBypass(tabId, url) {
  const exp = Date.now() + 25000;
  memoryBypassByTab.set(tabId, { url, exp });
  try {
    await chrome.storage.session.set({ [`bypass_${tabId}`]: { url, exp } });
  } catch {
    // Ignore
  }
}

async function isTabBypassed(tabId, url) {
  const now = Date.now();
  const mem = memoryBypassByTab.get(tabId);
  if (mem) {
    if (now < mem.exp && mem.url === url) return true;
    if (now >= mem.exp) memoryBypassByTab.delete(tabId);
  }
  try {
    const key = `bypass_${tabId}`;
    const stored = await chrome.storage.session.get(key);
    const entry = stored?.[key];
    if (entry && now < entry.exp && entry.url === url) return true;
  } catch {
    // Ignore
  }
  return false;
}

// Per-install secret added to every viewer URL built by the extension itself (context menu,
// popup, redirect rules). The viewer asks for confirmation when it is missing, i.e. when a web
// page crafted the viewer URL to make it fetch an address with the user's session.
const NAV_KEY_STORAGE_KEY = 'kaona_ext_nav_key';
let navKeyInFlight = null;

function getNavKey() {
  if (navKeyInFlight) return navKeyInFlight;
  navKeyInFlight = (async () => {
    const stored = await chrome.storage.local.get(NAV_KEY_STORAGE_KEY);
    let key = stored?.[NAV_KEY_STORAGE_KEY];
    if (typeof key !== 'string' || !/^[a-f0-9]{32}$/.test(key)) {
      key = Array.from(crypto.getRandomValues(new Uint8Array(16)), (b) =>
        b.toString(16).padStart(2, '0')
      ).join('');
      await chrome.storage.local.set({ [NAV_KEY_STORAGE_KEY]: key });
    }
    return key;
  })().catch((err) => {
    navKeyInFlight = null;
    throw err;
  });
  return navKeyInFlight;
}

async function buildViewerUrl(sourceUrl, fileName) {
  const base = chrome.runtime.getURL('index.html');
  let out = `${base}?kaona_src=${encodeURIComponent(sourceUrl)}`;
  if (fileName) {
    out += `&kaona_name=${encodeURIComponent(fileName)}`;
  }
  try {
    out += `&kaona_k=${await getNavKey()}`;
  } catch {
    // Without the key the viewer simply asks the user to confirm
  }
  return out;
}

// Verify that Chromium 128+ supports `condition.responseHeaders` in declarativeNetRequest
async function isDnrResponseHeadersSupported() {
  const probeRuleId = 99901;
  try {
    await chrome.declarativeNetRequest.updateSessionRules({
      removeRuleIds: [probeRuleId],
      addRules: [
        {
          id: probeRuleId,
          condition: {
            responseHeaders: [{ header: 'content-type' }],
            urlFilter: '|kaona_dnr_probe_never_match',
          },
          action: { type: 'block' },
        },
      ],
    });
  } catch {
    return false;
  }

  try {
    // An empty responseHeaders array MUST throw a validation error when the feature is truly enabled
    await chrome.declarativeNetRequest.updateSessionRules({
      removeRuleIds: [probeRuleId],
      addRules: [
        {
          id: probeRuleId,
          condition: {
            responseHeaders: [],
            urlFilter: '|kaona_dnr_probe_never_match',
          },
          action: { type: 'block' },
        },
      ],
    });
    return false;
  } catch {
    return true;
  } finally {
    await chrome.declarativeNetRequest
      .updateSessionRules({ removeRuleIds: [probeRuleId] })
      .catch(() => {});
  }
}

let syncInFlight = null;

function syncDeclarativeRedirectRules() {
  if (syncInFlight) return syncInFlight;
  syncInFlight = (async () => {
    try {
      const prefs = await getExtensionPrefs();
      const viewerUrl = chrome.runtime.getURL('index.html');
      const navKey = await getNavKey();
      const existing = await chrome.declarativeNetRequest.getDynamicRules();
      const removeRuleIds = existing.map((r) => r.id);

      const ACTION_ALLOW = { type: 'allow' };
      const ACTION_REDIRECT = {
        type: 'redirect',
        redirect: {
          regexSubstitution: `${viewerUrl}#kaona_k=${navKey}&kaona_raw_src=\\0`,
        },
      };

      const rulesSpec = [];

      if (prefs.autoIntercept) {
        const supportsHeaderRules = await isDnrResponseHeadersSupported();

        // 1. Explicit bypass parameter allowlist
        rulesSpec.push({
          condition: {
            urlFilter: 'kaona_native_pdf=1',
            resourceTypes: ['main_frame', 'sub_frame'],
          },
          action: ACTION_ALLOW,
        });

        // 2. Local file:// PDFs, EPUBs & Markdown (when file scheme access is enabled)
        rulesSpec.push({
          condition: {
            regexFilter: '^file://.*\\.(pdf|epub|fb2|cbz|md|markdown)([?#].*)?$',
            isUrlFilterCaseSensitive: false,
            resourceTypes: ['main_frame'],
          },
          action: ACTION_REDIRECT,
        });

        if (supportsHeaderRules) {
          // 3. Respect explicit download attachments when interceptAttachments is OFF
          if (!prefs.interceptAttachments) {
            // Sites like Google Drive / explicit =download links with Content-Disposition: attachment
            rulesSpec.push({
              condition: {
                urlFilter: '=download',
                resourceTypes: ['main_frame'],
                responseHeaders: [
                  {
                    header: 'content-disposition',
                    values: ['attachment*'],
                  },
                ],
              },
              action: ACTION_ALLOW,
            });
          }

          // 4. ALL HTTP/HTTPS main_frame GET responses with Content-Type: application/pdf
          //    Catches Bandcamp `/print_labels?format=a4_2x4...`, Stripe, banks, ERPs & `.pdf` URLs!
          rulesSpec.push({
            condition: {
              regexFilter: '^https?://.*$',
              excludedRequestMethods: ['post'],
              resourceTypes: ['main_frame'],
              responseHeaders: [
                {
                  header: 'content-type',
                  values: [
                    'application/pdf',
                    'application/pdf;*',
                    'application/x-pdf',
                    'application/x-pdf;*',
                  ],
                },
              ],
            },
            action: ACTION_REDIRECT,
          });

          // 5. Servers returning Content-Type: application/octet-stream on a `.pdf` URL
          rulesSpec.push({
            condition: {
              regexFilter: '^https?://.*\\.pdf([?#].*)?$',
              isUrlFilterCaseSensitive: false,
              excludedRequestMethods: ['post'],
              resourceTypes: ['main_frame'],
              responseHeaders: [
                {
                  header: 'content-type',
                  values: [
                    'application/octet-stream',
                    'application/octet-stream;*',
                    'binary/octet-stream',
                    'binary/octet-stream;*',
                  ],
                },
              ],
            },
            action: ACTION_REDIRECT,
          });

          // 6. Dynamic URLs without `.pdf` in path, served as application/octet-stream
          //    with `.pdf` inside Content-Disposition filename
          rulesSpec.push({
            condition: {
              regexFilter: '^https?://.*$',
              excludedRequestMethods: ['post'],
              resourceTypes: ['main_frame'],
              responseHeaders: [
                {
                  header: 'content-disposition',
                  values: ['*.pdf', '*.pdf"*', "*.pdf'*", '*.pdf;*'],
                },
              ],
              excludedResponseHeaders: [
                {
                  header: 'content-type',
                  excludedValues: [
                    'application/octet-stream',
                    'application/octet-stream;*',
                    'binary/octet-stream',
                    'binary/octet-stream;*',
                  ],
                },
              ],
            },
            action: ACTION_REDIRECT,
          });
        } else {
          // Legacy Chromium < 128 fallback: URL extension rule
          rulesSpec.push({
            condition: {
              regexFilter: '^https?://[^?#]+\\.pdf([?#].*)?$',
              isUrlFilterCaseSensitive: false,
              excludedRequestMethods: ['post'],
              resourceTypes: ['main_frame'],
            },
            action: ACTION_REDIRECT,
          });
        }
      }

      // Assign unique rule IDs (1001..1000+N) and descending priorities (highest first)
      const addRules = rulesSpec.map((spec, idx) => ({
        id: 1001 + idx,
        priority: 50 - idx,
        action: spec.action,
        condition: spec.condition,
      }));

      await chrome.declarativeNetRequest.updateDynamicRules({
        removeRuleIds,
        addRules,
      });

      if (prefs.autoIntercept) {
        await chrome.action.setBadgeText({ text: '' });
      } else {
        await chrome.action.setBadgeBackgroundColor({ color: '#374151' });
        await chrome.action.setBadgeText({ text: 'OFF' });
      }
    } catch (err) {
      console.error('[Kaona Files] Failed to sync DNR rules:', err);
    } finally {
      syncInFlight = null;
    }
  })();

  return syncInFlight;
}

// Ensure DNR rules are registered at least once per browser session (including unpacked reloads)
chrome.storage.session.get({ kaonaDnrInitializedV241: false }, async (items) => {
  if (!items?.kaonaDnrInitializedV241) {
    await syncDeclarativeRedirectRules();
    chrome.storage.session.set({ kaonaDnrInitializedV241: true }).catch(() => {});
  }
});

// Track main_frame POST requests so contentscript fallback knows not to re-GET a POST response
chrome.webRequest.onBeforeRequest.addListener(
  (details) => {
    if (details.type !== 'main_frame' || details.tabId < 0) return;
    if (details.method === 'POST') {
      recentPostByTab.set(details.tabId, { url: details.url, time: Date.now() });
    } else if (details.method === 'GET') {
      recentPostByTab.delete(details.tabId);
    }
  },
  { urls: ['http://*/*', 'https://*/*'], types: ['main_frame'] }
);

// Catch local file:// navigations even when "Allow access to file URLs" has not been toggled yet
// so Kaona Files opens and presents the 1-click button to enable file:// access.
chrome.webNavigation.onBeforeNavigate.addListener(
  (details) => {
    if (details.frameId !== 0) return;
    if (!/\.(pdf|epub|fb2|cbz|md|markdown)([?#].*)?$/i.test(details.url)) return;

    chrome.extension.isAllowedFileSchemeAccess(async (isAllowed) => {
      if (isAllowed) {
        // Handled natively by DNR rule #2
        return;
      }
      const prefs = await getExtensionPrefs();
      if (!prefs.autoIntercept) return;
      if (await isTabBypassed(details.tabId, details.url)) return;
      chrome.tabs.update(details.tabId, { url: await buildViewerUrl(details.url, '') }).catch(() => {});
    });
  },
  { url: [{ urlPrefix: 'file://' }] }
);

function setupContextMenus() {
  try {
    chrome.contextMenus.removeAll(() => {
      chrome.contextMenus.create({
        id: 'kaona-open-link',
        title: chrome.i18n.getMessage('ctxOpenLink') || 'Open link in Kaona Files',
        contexts: ['link'],
      });
      chrome.contextMenus.create({
        id: 'kaona-open-page',
        title: chrome.i18n.getMessage('ctxOpenPage') || 'Open in Kaona Files',
        contexts: ['page'],
      });
      chrome.contextMenus.create({
        id: 'kaona-open-studio',
        title: chrome.i18n.getMessage('ctxOpenStudio') || 'Open Kaona Files Studio',
        contexts: ['action'],
      });
    });
  } catch {
    // Ignore
  }
}

chrome.contextMenus.onClicked.addListener(async (info, tab) => {
  if (info.menuItemId === 'kaona-open-link' && info.linkUrl) {
    chrome.tabs.create({ url: await buildViewerUrl(info.linkUrl, '') });
    return;
  }
  if (info.menuItemId === 'kaona-open-page') {
    const targetUrl = info.pageUrl || tab?.url || '';
    if (
      targetUrl &&
      !targetUrl.startsWith('chrome-extension://') &&
      !targetUrl.startsWith('chrome://') &&
      !targetUrl.startsWith('brave://')
    ) {
      const viewerTarget = await buildViewerUrl(targetUrl, '');
      if (tab?.id != null) {
        chrome.tabs.update(tab.id, { url: viewerTarget });
      } else {
        chrome.tabs.create({ url: viewerTarget });
      }
    } else {
      chrome.tabs.create({ url: chrome.runtime.getURL('index.html') });
    }
    return;
  }
  if (info.menuItemId === 'kaona-open-studio') {
    chrome.tabs.create({ url: chrome.runtime.getURL('index.html') });
  }
});

function arrayBufferToBase64(buffer) {
  const bytes = new Uint8Array(buffer);
  const chunkSize = 0x8000;
  let binary = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const slice = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode.apply(null, slice);
  }
  return btoa(binary);
}

// Runtime messaging bridge with viewer, popup & contentscript
chrome.runtime.onMessage.addListener((msg, sender, sendResponse) => {
  if (!msg || typeof msg.type !== 'string') return false;

  if (msg.type === 'KAONA_SYNC_PREFS') {
    void syncDeclarativeRedirectRules().then(async () => {
      const rules = await chrome.declarativeNetRequest.getDynamicRules().catch(() => []);
      sendResponse({ ok: true, ruleCount: rules.length });
    });
    return true;
  }

  if (msg.type === 'KAONA_GET_STATUS') {
    void (async () => {
      let rules = await chrome.declarativeNetRequest.getDynamicRules().catch(() => []);
      const prefs = await getExtensionPrefs();
      if (prefs.autoIntercept && rules.length < 3) {
        await syncDeclarativeRedirectRules();
        rules = await chrome.declarativeNetRequest.getDynamicRules().catch(() => []);
      }
      sendResponse({ ok: true, ruleCount: rules.length, autoIntercept: prefs.autoIntercept });
    })();
    return true;
  }

  if (msg.type === 'KAONA_INTERCEPT_FALLBACK_PDF_DOC' && typeof msg.url === 'string') {
    // The URL must be the top-level document the content script actually runs in (set by the browser)
    if (sender?.id !== chrome.runtime.id || sender.frameId !== 0 || sender.url !== msg.url) {
      sendResponse({ ok: false });
      return false;
    }
    const tabId = sender?.tab?.id;
    const targetUrl = msg.url;
    void (async () => {
      if (typeof tabId !== 'number') {
        sendResponse({ ok: false });
        return;
      }
      const prefs = await getExtensionPrefs();
      if (!prefs.autoIntercept) {
        sendResponse({ ok: false });
        return;
      }
      if (await isTabBypassed(tabId, targetUrl)) {
        sendResponse({ ok: false });
        return;
      }
      const postEntry = recentPostByTab.get(tabId);
      if (postEntry && postEntry.url === targetUrl && Date.now() - postEntry.time < 15000) {
        // Verify whether the endpoint also serves the PDF via GET before redirecting
        try {
          const probe = await fetch(targetUrl, {
            method: 'GET',
            credentials: 'include',
            cache: 'no-store',
          });
          const probeCt = (probe.headers.get('content-type') || '').toLowerCase();
          if (!probe.ok || !probeCt.includes('pdf')) {
            sendResponse({ ok: false, reason: 'post-only' });
            return;
          }
        } catch {
          sendResponse({ ok: false, reason: 'post-error' });
          return;
        }
      }
      await chrome.tabs.update(tabId, { url: await buildViewerUrl(targetUrl, '') }).catch(() => {});
      sendResponse({ ok: true });
    })();
    return true;
  }

  if (msg.type === 'KAONA_OPEN_NATIVE_VIEWER' && typeof msg.url === 'string') {
    if (!isFromKaonaViewerPage(sender) || !/^(https?|file):/i.test(msg.url)) {
      sendResponse({ ok: false, error: 'Forbidden' });
      return false;
    }
    const tabId = sender?.tab?.id;
    const targetUrl = msg.url;
    void (async () => {
      try {
        if (typeof tabId === 'number') {
          const allowRuleId = NATIVE_VIEWER_RULE_ID_MIN + (tabId % (NATIVE_VIEWER_RULE_ID_MAX - NATIVE_VIEWER_RULE_ID_MIN + 1));
          await markTabBypass(tabId, targetUrl);
          await chrome.declarativeNetRequest.updateSessionRules({
            removeRuleIds: [allowRuleId],
            addRules: [
              {
                id: allowRuleId,
                priority: 250,
                action: { type: 'allow' },
                condition: {
                  regexFilter: '^https?://.*$|^file://.*$',
                  tabIds: [tabId],
                  resourceTypes: ['main_frame', 'sub_frame'],
                },
              },
            ],
          });
          await chrome.tabs.update(tabId, { url: targetUrl });
          setTimeout(() => {
            chrome.declarativeNetRequest
              .updateSessionRules({ removeRuleIds: [allowRuleId] })
              .catch(() => {});
          }, 15000);
        } else {
          await chrome.tabs.create({ url: targetUrl });
        }
        sendResponse({ ok: true });
      } catch (err) {
        sendResponse({ ok: false, error: String(err) });
      }
    })();
    return true;
  }

  if (msg.type === 'KAONA_FETCH_WITH_STRICT_COOKIES' && typeof msg.url === 'string') {
    if (!isFromKaonaViewerPage(sender)) {
      sendResponse({ ok: false, error: 'Forbidden' });
      return false;
    }
    const targetUrl = msg.url;
    const run = async () => {
      let ruleId = null;
      try {
        const parsed = new URL(targetUrl);
        if (parsed.protocol !== 'https:' && parsed.protocol !== 'http:') {
          sendResponse({ ok: false, error: 'Unsupported scheme' });
          return;
        }
        const cookies = await chrome.cookies.getAll({ url: targetUrl });
        const cookieHeader = cookies.map((c) => `${c.name}=${c.value}`).join('; ');

        if (cookieHeader) {
          ruleId = nextStrictCookieRuleId;
          nextStrictCookieRuleId =
            nextStrictCookieRuleId >= STRICT_COOKIE_RULE_ID_MAX
              ? STRICT_COOKIE_RULE_ID_MIN
              : nextStrictCookieRuleId + 1;
          // Scoped to the exact origin of the requested document (no parent domain, no other host)
          await chrome.declarativeNetRequest.updateSessionRules({
            removeRuleIds: [ruleId],
            addRules: [
              {
                id: ruleId,
                priority: 300,
                action: {
                  type: 'modifyHeaders',
                  requestHeaders: [
                    { header: 'Cookie', operation: 'set', value: cookieHeader },
                    { header: 'Referer', operation: 'set', value: `${parsed.origin}/` },
                  ],
                },
                condition: {
                  regexFilter: `^${escapeRegex(parsed.origin)}/`,
                  tabIds: [-1],
                  resourceTypes: ['xmlhttprequest', 'other'],
                },
              },
            ],
          });
        }

        try {
          const res = await fetch(targetUrl, {
            method: 'GET',
            credentials: 'include',
            cache: 'no-store',
            redirect: 'follow',
            headers: {
              Accept: 'application/pdf,application/octet-stream,*/*;q=0.9',
            },
          });
          if (!res.ok) {
            sendResponse({ ok: false, status: res.status });
            return;
          }
          const buf = await res.arrayBuffer();
          sendResponse({
            ok: true,
            base64: arrayBufferToBase64(buf),
            contentType: res.headers.get('content-type') || '',
            contentDisposition: res.headers.get('content-disposition') || '',
          });
        } finally {
          if (ruleId !== null) {
            await chrome.declarativeNetRequest
              .updateSessionRules({ removeRuleIds: [ruleId] })
              .catch(() => {});
          }
        }
      } catch (err) {
        sendResponse({ ok: false, error: String(err) });
      }
    };
    strictCookieQueue = strictCookieQueue.then(run, run);
    return true;
  }

  return false;
});

chrome.storage.onChanged.addListener((changes, areaName) => {
  if (
    areaName === 'local' &&
    (changes[STORAGE_KEYS.AUTO_INTERCEPT] || changes[STORAGE_KEYS.INTERCEPT_ATTACHMENTS])
  ) {
    void syncDeclarativeRedirectRules();
  }
});

chrome.runtime.onInstalled.addListener(() => {
  setupContextMenus();
  void syncDeclarativeRedirectRules();
});

chrome.runtime.onStartup.addListener(() => {
  setupContextMenus();
  void syncDeclarativeRedirectRules();
});
