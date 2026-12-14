// Kaona Files — Lightweight Content-Script Fallback
// Zero overhead on HTML pages; catches any MIME-sniffed PDF document that bypassed DNR headers.

(() => {
  if (document.contentType !== 'application/pdf') {
    return;
  }

  const currentUrl = document.URL || window.location.href;
  if (!currentUrl || !/^(https?|file):/i.test(currentUrl)) {
    return;
  }

  try {
    chrome.runtime.sendMessage(
      {
        type: 'KAONA_INTERCEPT_FALLBACK_PDF_DOC',
        url: currentUrl,
      },
      () => {
        // Ignore chrome.runtime.lastError if service worker handled redirect
        void chrome.runtime.lastError;
      }
    );
  } catch {
    // Ignore
  }
})();
