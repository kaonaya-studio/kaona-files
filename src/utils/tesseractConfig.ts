/**
 * 100% Offline Local Tesseract Configuration for Kaona Files.
 * Avoids any runtime network calls to jsDelivr CDN and complies strictly
 * with Chrome Web Store MV3 CSP and desktop privacy guarantees.
 */

export interface LocalTesseractOptions {
  workerPath: string;
  corePath: string;
  langPath: string;
  workerBlobURL: boolean;
}

export function getLocalTesseractWorkerOptions(): LocalTesseractOptions {
  const base = typeof window !== 'undefined' && window.location ? window.location.href : '';
  const workerPath = new URL('tesseract/worker.min.js', base).href;
  const corePath = new URL('tesseract/', base).href;
  const langPath = new URL('tesseract/lang-data', base).href;

  return {
    workerPath,
    corePath,
    langPath,
    workerBlobURL: false,
  };
}
