import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';
import { PDFDocument, PDFOperator, PDFOperatorNames, PDFNumber, popGraphicsState, pushGraphicsState, StandardFonts } from 'pdf-lib';
import { getPdfjsProxy, clearPdfjsCache } from './pdfEngine';

export type MediaKind = 'image' | 'video' | 'pdf' | 'audio';
export type VideoCompressionPreset = 'compact' | 'balanced' | 'high';
export type AudioCompressionPreset = 'compact' | 'balanced' | 'high';
export type ImageOutputFormat = 'jpeg' | 'heic' | 'webp';
export type PdfCompressionPreset = 'lossless' | 'balanced' | 'compact' | 'extreme';

export interface MediaCompressorSettings {
  videoPreset: VideoCompressionPreset;
  preferHevc: boolean;
  imageQuality: number; // 0.30 .. 0.92
  imageMaxDimension: number; // 0 = original, 2560, 1920, 1280, 1024
  imageFormat: ImageOutputFormat;
  stripExif: boolean;
  pdfPreset: PdfCompressionPreset;
  /** AAC bitrate on iPhone and Android: 64, 128 or 192 kbit/s (stereo) */
  audioPreset: AudioCompressionPreset;
}

export const DEFAULT_MEDIA_COMPRESSOR_SETTINGS: MediaCompressorSettings = {
  videoPreset: 'balanced',
  preferHevc: false,
  imageQuality: 0.72,
  imageMaxDimension: 1920,
  imageFormat: 'jpeg',
  stripExif: true,
  pdfPreset: 'balanced',
  audioPreset: 'balanced',
};

export interface PickedNativeMediaItem {
  id: string;
  fileName: string;
  kind: MediaKind;
  localPath: string;
  originalBytes: number;
  width: number;
  height: number;
  durationSec?: number;
  thumbnailDataUrl?: string;
}

export interface MediaQueueItem {
  id: string;
  fileName: string;
  kind: MediaKind;
  originalBytes: number;
  width: number;
  height: number;
  durationSec?: number;
  thumbnailDataUrl?: string;
  // Source handles (either iOS native localPath or Web File object)
  nativeLocalPath?: string;
  webFile?: File;
  // Status & Output
  status: 'pending' | 'compressing' | 'done' | 'error';
  progress: number; // 0..100
  errorMessage?: string;
  compressedBytes?: number;
  compressedWidth?: number;
  compressedHeight?: number;
  outputFileName?: string;
  outputMimeType?: string;
  nativeOutputPath?: string;
  outputBlob?: Blob;
  outputPreviewUrl?: string;
  savedToPhotos?: boolean;
}

interface KaonaMediaCompressorNativePlugin {
  pickPhotosAndVideos(options?: {
    allowMultiple?: boolean;
    mediaFilter?: 'all' | 'images' | 'videos';
  }): Promise<{ canceled: boolean; items: PickedNativeMediaItem[] }>;
  pickFiles(options?: {
    allowMultiple?: boolean;
    mediaFilter?: 'all' | 'images' | 'audio';
  }): Promise<{ canceled: boolean; items: PickedNativeMediaItem[] }>;
  compressMedia(options: {
    id: string;
    localPath: string;
    kind: MediaKind;
    videoPreset?: VideoCompressionPreset;
    preferHevc?: boolean;
    imageQuality?: number;
    imageMaxDimension?: number;
    imageFormat?: 'jpeg' | 'heic' | 'webp';
    stripExif?: boolean;
    audioPreset?: AudioCompressionPreset;
  }): Promise<{
    outputPath: string;
    outputFileName: string;
    mimeType: string;
    compressedBytes: number;
    width: number;
    height: number;
    thumbnailDataUrl?: string;
  }>;
  saveToPhotos(options: {
    outputPath: string;
    kind: MediaKind;
  }): Promise<{ ok: boolean }>;
  shareFiles(options: {
    outputPaths: string[];
  }): Promise<{ ok: boolean }>;
  readFileBase64(options: {
    outputPath: string;
  }): Promise<{ base64: string; sizeBytes: number }>;
  cleanupTempFiles(options?: {
    paths?: string[];
  }): Promise<{ ok: boolean }>;
  stripPhotoMetadata(options: { localPath: string; mode: PhotoPrivacyMode }): Promise<{
    outputPath: string;
    outputFileName: string;
    mimeType: string;
    compressedBytes: number;
    hadLocation: boolean;
  }>;
  addListener(
    eventName: 'compressionProgress',
    listenerFunc: (data: { id: string; progress: number }) => void
  ): Promise<PluginListenerHandle>;
}

const KaonaMediaCompressorNative = registerPlugin<KaonaMediaCompressorNativePlugin>(
  'KaonaMediaCompressor'
);

/** 'ios' or 'android' when the native compressor plugin is there (AVFoundation / MediaCodec), else null. */
export function nativeMediaPlatform(): 'ios' | 'android' | null {
  try {
    if (!Capacitor.isNativePlatform() || !Capacitor.isPluginAvailable('KaonaMediaCompressor')) return null;
    const p = Capacitor.getPlatform();
    return p === 'ios' || p === 'android' ? p : null;
  } catch {
    return null;
  }
}

/** Native compressor on iPhone or Android (the name is kept from when it was iOS-only). */
export function hasNativeIosMediaCompressor(): boolean {
  return nativeMediaPlatform() !== null;
}

export type PhotoPrivacyMode = 'location' | 'all';

/**
 * Copy of a picked photo without its position (or without any metadata), made natively without
 * re-encoding; the native side re-reads the copy and rejects it if a position is still there.
 */
export async function stripPhotoMetadataNative(localPath: string, mode: PhotoPrivacyMode) {
  return KaonaMediaCompressorNative.stripPhotoMetadata({ localPath, mode });
}

export async function subscribeNativeCompressionProgress(
  callback: (itemId: string, progress: number) => void
): Promise<(() => void) | null> {
  if (!hasNativeIosMediaCompressor()) return null;
  try {
    const handle = await KaonaMediaCompressorNative.addListener(
      'compressionProgress',
      (payload) => {
        if (payload && payload.id) {
          callback(payload.id, Math.max(0, Math.min(100, Number(payload.progress) || 0)));
        }
      }
    );
    return () => {
      handle.remove().catch(() => {});
    };
  } catch {
    return null;
  }
}

export async function pickIosCameraRollMedia(
  mediaFilter: 'all' | 'images' | 'videos' = 'all'
): Promise<PickedNativeMediaItem[]> {
  if (!hasNativeIosMediaCompressor()) return [];
  const res = await KaonaMediaCompressorNative.pickPhotosAndVideos({
    allowMultiple: true,
    mediaFilter,
  });
  return res.canceled ? [] : res.items || [];
}

export async function pickIosFilesMedia(
  mediaFilter: 'all' | 'images' | 'audio' = 'all'
): Promise<PickedNativeMediaItem[]> {
  if (!hasNativeIosMediaCompressor()) return [];
  const res = await KaonaMediaCompressorNative.pickFiles({ allowMultiple: true, mediaFilter });
  return res.canceled ? [] : res.items || [];
}

export async function saveIosCompressedToPhotos(
  outputPath: string,
  kind: MediaKind
): Promise<void> {
  await KaonaMediaCompressorNative.saveToPhotos({ outputPath, kind });
}

export async function shareIosCompressedFiles(outputPaths: string[]): Promise<void> {
  if (outputPaths.length === 0) return;
  await KaonaMediaCompressorNative.shareFiles({ outputPaths });
}

export async function cleanupIosMediaCache(paths?: string[]): Promise<void> {
  if (!hasNativeIosMediaCompressor()) return;
  await KaonaMediaCompressorNative.cleanupTempFiles(paths ? { paths } : {}).catch(() => {});
}

export async function readCompressedQueueItemBytes(
  item: MediaQueueItem
): Promise<{ bytes: Uint8Array; fileName: string; mimeType: string } | null> {
  if (item.outputBlob) {
    const ab = await item.outputBlob.arrayBuffer();
    return {
      bytes: new Uint8Array(ab),
      fileName: item.outputFileName || item.fileName,
      mimeType: item.outputMimeType || (item.kind === 'video' ? 'video/mp4' : 'image/jpeg'),
    };
  }
  if (item.nativeOutputPath && hasNativeIosMediaCompressor()) {
    const res = await KaonaMediaCompressorNative.readFileBase64({
      outputPath: item.nativeOutputPath,
    });
    const bin = atob(res.base64);
    const out = new Uint8Array(bin.length);
    for (let i = 0; i < bin.length; i++) {
      out[i] = bin.charCodeAt(i) & 0xff;
    }
    return {
      bytes: out,
      fileName: item.outputFileName || item.fileName,
      mimeType: item.outputMimeType || (item.kind === 'video' ? 'video/mp4' : 'image/jpeg'),
    };
  }
  return null;
}

export async function compressMediaQueueItem(
  item: MediaQueueItem,
  settings: MediaCompressorSettings,
  onProgress?: (pct: number) => void
): Promise<Partial<MediaQueueItem>> {
  // Fast native hardware-accelerated path on iPhone / iPad
  if (hasNativeIosMediaCompressor() && item.nativeLocalPath) {
    // iOS writes JPEG or HEIC, Android JPEG or WebP
    const platform = nativeMediaPlatform();
    const nativeFormat: 'jpeg' | 'heic' | 'webp' =
      platform === 'ios' && settings.imageFormat === 'heic'
        ? 'heic'
        : platform === 'android' && settings.imageFormat === 'webp'
          ? 'webp'
          : 'jpeg';
    const res = await KaonaMediaCompressorNative.compressMedia({
      id: item.id,
      localPath: item.nativeLocalPath,
      kind: item.kind,
      videoPreset: settings.videoPreset,
      preferHevc: settings.preferHevc,
      imageQuality: settings.imageQuality,
      imageMaxDimension: settings.imageMaxDimension,
      imageFormat: nativeFormat,
      stripExif: settings.stripExif,
      audioPreset: settings.audioPreset,
    });
    return {
      status: 'done',
      progress: 100,
      compressedBytes: res.compressedBytes,
      compressedWidth: res.width,
      compressedHeight: res.height,
      outputFileName: res.outputFileName,
      outputMimeType: res.mimeType,
      nativeOutputPath: res.outputPath,
      thumbnailDataUrl: res.thumbnailDataUrl || item.thumbnailDataUrl,
    };
  }

  // Browser / Desktop / Android WebView fallback
  if (!item.webFile) {
    throw new Error('Source file unavailable.');
  }

  if (item.kind === 'pdf') {
    return compressPdfInBrowser(item.webFile, settings, onProgress);
  }

  if (item.kind === 'image') {
    return compressImageInBrowser(item.webFile, settings, onProgress);
  }

  if (item.kind === 'audio') {
    throw new Error('Audio compression needs the iPhone or Android app.');
  }

  return compressVideoInBrowser(item.webFile, settings, onProgress);
}

export async function inspectWebMediaFile(file: File): Promise<MediaQueueItem> {
  const isPdf = file.type === 'application/pdf' || /\.pdf$/i.test(file.name);
  const isVideo =
    file.type.startsWith('video/') ||
    /\.(mp4|mov|m4v|webm|mkv|avi|3gp)$/i.test(file.name);
  const id = `web_${Date.now()}_${Math.random().toString(36).slice(2, 7)}`;

  if (isPdf) {
    let width = 595;
    let height = 842;
    let thumbnailDataUrl: string | undefined;
    let pageCount = 1;
    try {
      const buffer = await file.arrayBuffer();
      const bytes = new Uint8Array(buffer);
      const tempId = `thumb_${id}`;
      const proxyDoc = await getPdfjsProxy({
        id: tempId,
        name: file.name,
        bytes,
        pageCount: 1,
      });
      pageCount = proxyDoc.numPages;
      if (pageCount > 0) {
        const page1 = await proxyDoc.getPage(1);
        const vp = page1.getViewport({ scale: 1 });
        width = Math.round(vp.width);
        height = Math.round(vp.height);
        const thumbScale = Math.min(1, 240 / Math.max(width, height, 1));
        const thumbVp = page1.getViewport({ scale: thumbScale });
        const canvas = document.createElement('canvas');
        canvas.width = Math.max(1, Math.round(thumbVp.width));
        canvas.height = Math.max(1, Math.round(thumbVp.height));
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, canvas.width, canvas.height);
          await page1.render({ canvasContext: ctx, viewport: thumbVp }).promise;
          thumbnailDataUrl = canvas.toDataURL('image/jpeg', 0.75);
        }
      }
      clearPdfjsCache(tempId);
    } catch {
      // Fallback
    }
    return {
      id,
      fileName: file.name,
      kind: 'pdf',
      originalBytes: file.size,
      width,
      height,
      durationSec: pageCount, // store page count for display
      thumbnailDataUrl,
      webFile: file,
      status: 'pending',
      progress: 0,
    };
  }

  if (!isVideo) {
    let width = 0;
    let height = 0;
    let thumbnailDataUrl: string | undefined;
    try {
      const bmp = await createImageBitmap(file);
      width = bmp.width;
      height = bmp.height;
      const maxThumb = 240;
      const scale = Math.min(1, maxThumb / Math.max(width, height, 1));
      const tw = Math.max(1, Math.round(width * scale));
      const th = Math.max(1, Math.round(height * scale));
      const canvas = document.createElement('canvas');
      canvas.width = tw;
      canvas.height = th;
      const ctx = canvas.getContext('2d');
      if (ctx) {
        ctx.drawImage(bmp, 0, 0, tw, th);
        thumbnailDataUrl = canvas.toDataURL('image/jpeg', 0.72);
      }
      bmp.close();
    } catch {
      // Fallback if format needs <img>
    }
    return {
      id,
      fileName: file.name,
      kind: 'image',
      originalBytes: file.size,
      width,
      height,
      thumbnailDataUrl,
      webFile: file,
      status: 'pending',
      progress: 0,
    };
  }

  const videoInfo = await inspectWebVideoMetadata(file);
  return {
    id,
    fileName: file.name,
    kind: 'video',
    originalBytes: file.size,
    width: videoInfo.width,
    height: videoInfo.height,
    durationSec: videoInfo.durationSec,
    thumbnailDataUrl: videoInfo.thumbnailDataUrl,
    webFile: file,
    status: 'pending',
    progress: 0,
  };
}

function inspectWebVideoMetadata(file: File): Promise<{
  width: number;
  height: number;
  durationSec?: number;
  thumbnailDataUrl?: string;
}> {
  return new Promise((resolve) => {
    const objUrl = URL.createObjectURL(file);
    const video = document.createElement('video');
    video.preload = 'metadata';
    video.muted = true;
    video.playsInline = true;
    let settled = false;

    const finish = (res: {
      width: number;
      height: number;
      durationSec?: number;
      thumbnailDataUrl?: string;
    }) => {
      if (settled) return;
      settled = true;
      URL.revokeObjectURL(objUrl);
      video.src = '';
      resolve(res);
    };

    const timer = window.setTimeout(() => {
      finish({ width: 0, height: 0 });
    }, 3500);

    video.onloadedmetadata = () => {
      const w = video.videoWidth || 0;
      const h = video.videoHeight || 0;
      const dur = Number.isFinite(video.duration) ? Math.round(video.duration * 10) / 10 : undefined;
      video.currentTime = Math.min(0.4, (dur || 0) * 0.25);
      video.onseeked = () => {
        window.clearTimeout(timer);
        let thumb: string | undefined;
        try {
          if (w > 0 && h > 0) {
            const scale = Math.min(1, 240 / Math.max(w, h));
            const canvas = document.createElement('canvas');
            canvas.width = Math.max(1, Math.round(w * scale));
            canvas.height = Math.max(1, Math.round(h * scale));
            const ctx = canvas.getContext('2d');
            if (ctx) {
              ctx.drawImage(video, 0, 0, canvas.width, canvas.height);
              thumb = canvas.toDataURL('image/jpeg', 0.72);
            }
          }
        } catch {
          // Ignore thumbnail error
        }
        finish({ width: w, height: h, durationSec: dur, thumbnailDataUrl: thumb });
      };
    };

    video.onerror = () => {
      window.clearTimeout(timer);
      finish({ width: 0, height: 0 });
    };

    video.src = objUrl;
  });
}

async function compressImageInBrowser(
  file: File,
  settings: MediaCompressorSettings,
  onProgress?: (pct: number) => void
): Promise<Partial<MediaQueueItem>> {
  onProgress?.(20);
  const bmp = await createImageBitmap(file);
  const origW = bmp.width;
  const origH = bmp.height;
  const longest = Math.max(origW, origH, 1);
  const scale =
    settings.imageMaxDimension > 0 && longest > settings.imageMaxDimension
      ? settings.imageMaxDimension / longest
      : 1;

  const targetW = Math.max(1, Math.round(origW * scale));
  const targetH = Math.max(1, Math.round(origH * scale));

  const canvas = document.createElement('canvas');
  canvas.width = targetW;
  canvas.height = targetH;
  const ctx = canvas.getContext('2d');
  if (!ctx) {
    bmp.close();
    throw new Error('Canvas 2D context unavailable.');
  }
  ctx.drawImage(bmp, 0, 0, targetW, targetH);
  bmp.close();

  onProgress?.(65);
  const mimeType = settings.imageFormat === 'webp' ? 'image/webp' : 'image/jpeg';
  const ext = settings.imageFormat === 'webp' ? 'webp' : 'jpg';
  const quality = Math.max(0.15, Math.min(0.95, settings.imageQuality));

  const blob = await new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (b) => {
        if (b) resolve(b);
        else reject(new Error('Image compression failed.'));
      },
      mimeType,
      quality
    );
  });

  const baseName = file.name.replace(/\.[^.]+$/, '') || 'photo';
  const outputPreviewUrl = URL.createObjectURL(blob);
  onProgress?.(100);

  return {
    status: 'done',
    progress: 100,
    compressedBytes: blob.size,
    compressedWidth: targetW,
    compressedHeight: targetH,
    outputFileName: `${baseName}_kaona.${ext}`,
    outputMimeType: mimeType,
    outputBlob: blob,
    outputPreviewUrl,
  };
}

function compressVideoInBrowser(
  file: File,
  settings: MediaCompressorSettings,
  onProgress?: (pct: number) => void
): Promise<Partial<MediaQueueItem>> {
  return new Promise((resolve, reject) => {
    if (typeof MediaRecorder === 'undefined') {
      reject(
        new Error(
          'La compression vidéo dans ce navigateur nécessite l’application iOS/Desktop native.'
        )
      );
      return;
    }

    const objUrl = URL.createObjectURL(file);
    const video = document.createElement('video');
    video.playsInline = true;
    video.muted = true;
    video.crossOrigin = 'anonymous';

    const maxLongEdge =
      settings.videoPreset === 'compact'
        ? 854
        : settings.videoPreset === 'high'
        ? 1920
        : 1280;
    const targetBitrate =
      settings.videoPreset === 'compact'
        ? 950_000
        : settings.videoPreset === 'high'
        ? 3_200_000
        : 1_800_000;

    video.onloadedmetadata = () => {
      const vw = video.videoWidth || 1280;
      const vh = video.videoHeight || 720;
      const scale = Math.min(1, maxLongEdge / Math.max(vw, vh, 1));
      const tw = Math.max(2, Math.round((vw * scale) / 2) * 2);
      const th = Math.max(2, Math.round((vh * scale) / 2) * 2);

      const canvas = document.createElement('canvas');
      canvas.width = tw;
      canvas.height = th;
      const ctx = canvas.getContext('2d');
      if (!ctx || typeof canvas.captureStream !== 'function') {
        URL.revokeObjectURL(objUrl);
        reject(new Error('Capture vidéo non supportée par ce moteur Web.'));
        return;
      }

      const stream = canvas.captureStream(30);
      const videoCapture = video as HTMLVideoElement & {
        captureStream?: () => MediaStream;
      };
      if (typeof videoCapture.captureStream === 'function') {
        const audioTracks = videoCapture.captureStream().getAudioTracks();
        audioTracks.forEach((tr) => stream.addTrack(tr));
      }

      const mimeCandidates = [
        'video/mp4;codecs=avc1.42E01E',
        'video/webm;codecs=vp9',
        'video/webm;codecs=vp8',
        'video/webm',
      ];
      const chosenMime =
        mimeCandidates.find((m) => MediaRecorder.isTypeSupported(m)) || 'video/webm';

      const chunks: BlobPart[] = [];
      let recorder: MediaRecorder;
      try {
        recorder = new MediaRecorder(stream, {
          mimeType: chosenMime,
          videoBitsPerSecond: targetBitrate,
        });
      } catch {
        URL.revokeObjectURL(objUrl);
        reject(new Error('Impossible d’initialiser l’encodeur vidéo dans ce navigateur.'));
        return;
      }

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) chunks.push(ev.data);
      };

      let rafId = 0;
      const drawFrame = () => {
        if (video.paused || video.ended) return;
        ctx.drawImage(video, 0, 0, tw, th);
        if (video.duration > 0) {
          onProgress?.(Math.min(98, Math.round((video.currentTime / video.duration) * 100)));
        }
        rafId = requestAnimationFrame(drawFrame);
      };

      recorder.onstop = () => {
        cancelAnimationFrame(rafId);
        URL.revokeObjectURL(objUrl);
        const blob = new Blob(chunks, { type: chosenMime });
        const ext = chosenMime.includes('mp4') ? 'mp4' : 'webm';
        const baseName = file.name.replace(/\.[^.]+$/, '') || 'video';
        onProgress?.(100);
        resolve({
          status: 'done',
          progress: 100,
          compressedBytes: blob.size,
          compressedWidth: tw,
          compressedHeight: th,
          outputFileName: `${baseName}_kaona.${ext}`,
          outputMimeType: chosenMime,
          outputBlob: blob,
          outputPreviewUrl: URL.createObjectURL(blob),
        });
      };

      video.onended = () => {
        if (recorder.state !== 'inactive') {
          recorder.stop();
        }
      };

      recorder.start(250);
      video
        .play()
        .then(() => {
          drawFrame();
        })
        .catch((err) => {
          if (recorder.state !== 'inactive') recorder.stop();
          URL.revokeObjectURL(objUrl);
          reject(err);
        });
    };

    video.onerror = () => {
      URL.revokeObjectURL(objUrl);
      reject(new Error('Format vidéo non décodable sur cette plateforme.'));
    };

    video.src = objUrl;
  });
}

async function compressPdfInBrowser(
  file: File,
  settings: MediaCompressorSettings,
  onProgress?: (pct: number) => void
): Promise<Partial<MediaQueueItem>> {
  onProgress?.(10);
  const buffer = await file.arrayBuffer();
  const inputBytes = new Uint8Array(buffer);
  const tempId = `comp_pdf_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;

  try {
    const proxyDoc = await getPdfjsProxy({
      id: tempId,
      name: file.name,
      bytes: inputBytes,
      pageCount: 1,
    });
    const numPages = proxyDoc.numPages;

    // Presets configuration:
    // lossless: object streams + font deduplication without rasterization
    // balanced: 150 DPI, 75% quality, preserves vector text for Ctrl+F
    // compact: 120 DPI, 60% quality, preserves vector text for Ctrl+F
    // extreme: 90 DPI, 45% quality, preserves vector text for Ctrl+F
    const preset = settings.pdfPreset || 'balanced';

    if (preset === 'lossless') {
      onProgress?.(40);
      const doc = await PDFDocument.load(inputBytes, { ignoreEncryption: true });
      onProgress?.(80);
      const outBytes = await doc.save({ useObjectStreams: true });
      const blob = new Blob([new Uint8Array(outBytes)], { type: 'application/pdf' });
      const baseName = file.name.replace(/\.[^.]+$/, '') || 'document';
      const outputFileName = `${baseName}_compressed.pdf`;
      onProgress?.(100);
      return {
        status: 'done',
        progress: 100,
        compressedBytes: blob.size,
        outputFileName,
        outputMimeType: 'application/pdf',
        outputBlob: blob,
        outputPreviewUrl: URL.createObjectURL(blob),
      };
    }

    const passConfig =
      preset === 'extreme'
        ? { scale: 1.25, quality: 0.48 }
        : preset === 'compact'
        ? { scale: 1.5, quality: 0.62 }
        : { scale: 1.85, quality: 0.74 }; // balanced

    const outPdf = await PDFDocument.create();
    const invisibleFont = await outPdf.embedFont(StandardFonts.Helvetica);

    for (let p = 1; p <= numPages; p++) {
      const pct = Math.round(15 + (p / numPages) * 75);
      onProgress?.(pct);

      const page = await proxyDoc.getPage(p);
      const baseVp = page.getViewport({ scale: 1 });
      const renderVp = page.getViewport({ scale: passConfig.scale });

      // Extract text content so compressed PDF remains searchable (Ctrl+F)
      let textSpans: Array<{ str: string; x: number; y: number; size: number; widthPt: number }> = [];
      try {
        const tc = await page.getTextContent();
        for (const item of tc.items as Array<{
          str?: string;
          transform?: number[];
          width?: number;
          height?: number;
        }>) {
          if (!item.str || !item.transform) continue;
          const tr = item.transform;
          const fontH = Math.max(4, Math.hypot(tr[2] || 0, tr[3] || 10));
          textSpans.push({
            str: item.str,
            x: Number(tr[4]) || 0,
            y: Number(tr[5]) || 0,
            size: fontH,
            widthPt: typeof item.width === 'number' && item.width > 0 ? item.width : 0,
          });
        }
      } catch {
        textSpans = [];
      }

      const cv = document.createElement('canvas');
      cv.width = Math.max(1, Math.round(renderVp.width));
      cv.height = Math.max(1, Math.round(renderVp.height));
      const ctx = cv.getContext('2d');
      if (ctx) {
        ctx.fillStyle = '#ffffff';
        ctx.fillRect(0, 0, cv.width, cv.height);
        await page.render({ canvasContext: ctx, viewport: renderVp }).promise;
      }

      const jpgDataUrl = cv.toDataURL('image/jpeg', passConfig.quality);
      const base64 = jpgDataUrl.split(',')[1] || '';
      const bin = atob(base64);
      const jpgBytes = new Uint8Array(bin.length);
      for (let k = 0; k < bin.length; k++) jpgBytes[k] = bin.charCodeAt(k);

      const embeddedJpg = await outPdf.embedJpg(jpgBytes);
      const newPage = outPdf.addPage([baseVp.width, baseVp.height]);
      newPage.drawImage(embeddedJpg, {
        x: 0,
        y: 0,
        width: baseVp.width,
        height: baseVp.height,
      });

      // Overlay invisible selectable text layer (rendering mode 3 Tr)
      if (textSpans.length > 0) {
        newPage.pushOperators(
          pushGraphicsState(),
          PDFOperator.of(PDFOperatorNames.SetTextRenderingMode, [PDFNumber.of(3)])
        );
        for (const sp of textSpans) {
          const baseWidth = Math.max(0.5, invisibleFont.widthOfTextAtSize(sp.str, sp.size));
          const tz =
            sp.widthPt > 0.5
              ? Math.max(35, Math.min(260, (sp.widthPt / baseWidth) * 100))
              : 100;
          newPage.pushOperators(
            PDFOperator.of(PDFOperatorNames.SetTextHorizontalScaling, [PDFNumber.of(tz)])
          );
          newPage.drawText(sp.str, {
            x: sp.x,
            y: sp.y,
            size: sp.size,
            font: invisibleFont,
          });
        }
        newPage.pushOperators(
          PDFOperator.of(PDFOperatorNames.SetTextHorizontalScaling, [PDFNumber.of(100)]),
          popGraphicsState()
        );
      }
    }

    onProgress?.(92);
    const outBytes = await outPdf.save({ useObjectStreams: true });
    const blob = new Blob([new Uint8Array(outBytes)], { type: 'application/pdf' });
    const baseName = file.name.replace(/\.[^.]+$/, '') || 'document';
    const outputFileName = `${baseName}_compressed.pdf`;

    onProgress?.(100);
    return {
      status: 'done',
      progress: 100,
      compressedBytes: blob.size,
      outputFileName,
      outputMimeType: 'application/pdf',
      outputBlob: blob,
      outputPreviewUrl: URL.createObjectURL(blob),
    };
  } finally {
    clearPdfjsCache(tempId);
  }
}

export function formatDurationLabel(seconds?: number): string {
  if (!seconds || !Number.isFinite(seconds)) return '';
  const total = Math.max(0, Math.round(seconds));
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}
