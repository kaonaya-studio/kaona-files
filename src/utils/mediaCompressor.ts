import { Capacitor, registerPlugin, type PluginListenerHandle } from '@capacitor/core';
import { PDFDocument, PDFOperator, PDFOperatorNames, PDFNumber, popGraphicsState, pushGraphicsState, StandardFonts } from 'pdf-lib';
import { getPdfjsProxy, clearPdfjsCache } from './pdfEngine';
import {
  createAbortError,
  searchTargetSize,
  targetMbToBytes,
  throwIfAborted,
  videoBitrateForTarget,
} from './targetSize';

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
  /** Largest output wanted, in MB (0 = off). Used by the browser and desktop paths. */
  targetMaxMb: number;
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
  targetMaxMb: 0,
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
  /** Size asked for, and whether the output fits under it (set only when a target was given). */
  targetBytes?: number;
  targetReached?: boolean;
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
  onProgress?: (pct: number) => void,
  signal?: AbortSignal
): Promise<Partial<MediaQueueItem>> {
  throwIfAborted(signal);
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
    return compressPdfInBrowser(item.webFile, settings, onProgress, signal);
  }

  if (item.kind === 'image') {
    return compressImageInBrowser(item.webFile, settings, onProgress, signal);
  }

  if (item.kind === 'audio') {
    throw new Error('Audio compression needs the iPhone or Android app.');
  }

  return compressVideoInBrowser(item.webFile, settings, onProgress, signal, item.durationSec);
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

function canvasToBlob(canvas: HTMLCanvasElement, mime: string, quality: number): Promise<Blob> {
  return new Promise<Blob>((resolve, reject) => {
    canvas.toBlob(
      (b) => (b ? resolve(b) : reject(new Error('Image compression failed.'))),
      mime,
      quality
    );
  });
}

async function compressImageInBrowser(
  file: File,
  settings: MediaCompressorSettings,
  onProgress?: (pct: number) => void,
  signal?: AbortSignal
): Promise<Partial<MediaQueueItem>> {
  onProgress?.(20);
  const bmp = await createImageBitmap(file);
  const canvas = document.createElement('canvas');
  try {
    throwIfAborted(signal);
    const origW = bmp.width;
    const origH = bmp.height;
    const longest = Math.max(origW, origH, 1);
    const scale =
      settings.imageMaxDimension > 0 && longest > settings.imageMaxDimension
        ? settings.imageMaxDimension / longest
        : 1;
    const baseW = Math.max(1, Math.round(origW * scale));
    const baseH = Math.max(1, Math.round(origH * scale));
    const mimeType = settings.imageFormat === 'webp' ? 'image/webp' : 'image/jpeg';
    const ext = settings.imageFormat === 'webp' ? 'webp' : 'jpg';
    const targetBytes = targetMbToBytes(settings.targetMaxMb);

    const draw = (w: number, h: number) => {
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (!ctx) throw new Error('Canvas 2D context unavailable.');
      ctx.drawImage(bmp, 0, 0, w, h);
    };

    let blob: Blob;
    let outW = baseW;
    let outH = baseH;
    let targetReached: boolean | undefined;

    if (targetBytes > 0) {
      // Best quality that fits; if even the lowest quality is too big, the picture is made smaller.
      const tierScales = [1, 0.75, 0.55, 0.4, 0.28];
      const found = await searchTargetSize<{ blob: Blob; w: number; h: number }>({
        targetBytes,
        tiers: tierScales.length,
        minQuality: 0.2,
        maxQuality: 0.92,
        maxAttempts: 16,
        signal,
        onAttempt: (n) => onProgress?.(Math.min(90, 20 + n * 5)),
        attempt: async (tier, quality) => {
          const w = Math.max(1, Math.round(baseW * tierScales[tier]));
          const h = Math.max(1, Math.round(baseH * tierScales[tier]));
          draw(w, h);
          const b = await canvasToBlob(canvas, mimeType, quality);
          return { bytes: b.size, payload: { blob: b, w, h } };
        },
      });
      blob = found.payload.blob;
      outW = found.payload.w;
      outH = found.payload.h;
      targetReached = found.reachedTarget;
    } else {
      draw(baseW, baseH);
      onProgress?.(65);
      blob = await canvasToBlob(canvas, mimeType, Math.max(0.15, Math.min(0.95, settings.imageQuality)));
    }

    throwIfAborted(signal);
    const baseName = file.name.replace(/\.[^.]+$/, '') || 'photo';
    const outputPreviewUrl = URL.createObjectURL(blob);
    onProgress?.(100);
    return {
      status: 'done',
      progress: 100,
      compressedBytes: blob.size,
      ...(targetBytes > 0 ? { targetBytes, targetReached } : {}),
      compressedWidth: outW,
      compressedHeight: outH,
      outputFileName: `${baseName}_kaona.${ext}`,
      outputMimeType: mimeType,
      outputBlob: blob,
      outputPreviewUrl,
    };
  } finally {
    bmp.close();
    canvas.width = 0;
    canvas.height = 0;
  }
}

function compressVideoInBrowser(
  file: File,
  settings: MediaCompressorSettings,
  onProgress?: (pct: number) => void,
  signal?: AbortSignal,
  knownDurationSec?: number
): Promise<Partial<MediaQueueItem>> {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) {
      reject(createAbortError());
      return;
    }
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
    const targetBytes = targetMbToBytes(settings.targetMaxMb);
    const presetBitrate =
      settings.videoPreset === 'compact'
        ? 950_000
        : settings.videoPreset === 'high'
        ? 3_200_000
        : 1_800_000;
    // With a size target, the bitrate comes from the clip length (target / duration, audio taken out).
    let aborted = false;
    let rafId = 0;
    let recorderRef: MediaRecorder | null = null;
    const onAbort = () => {
      aborted = true;
      cancelAnimationFrame(rafId);
      try {
        video.pause();
      } catch {
        // already gone
      }
      if (recorderRef && recorderRef.state !== 'inactive') {
        try {
          recorderRef.stop();
        } catch {
          // already stopped
        }
      }
      video.removeAttribute('src');
      video.load();
      URL.revokeObjectURL(objUrl);
      reject(createAbortError());
    };
    signal?.addEventListener('abort', onAbort, { once: true });
    const detach = () => signal?.removeEventListener('abort', onAbort);

    video.onloadedmetadata = () => {
      if (aborted) return;
      const duration = Number.isFinite(video.duration) && video.duration > 0 ? video.duration : knownDurationSec || 0;
      const fromTarget = targetBytes > 0 ? videoBitrateForTarget(targetBytes, duration) : 0;
      const targetBitrate = fromTarget > 0 ? Math.min(presetBitrate * 4, fromTarget) : presetBitrate;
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
        detach();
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
        detach();
        URL.revokeObjectURL(objUrl);
        reject(new Error('Impossible d’initialiser l’encodeur vidéo dans ce navigateur.'));
        return;
      }

      recorder.ondataavailable = (ev) => {
        if (ev.data && ev.data.size > 0) chunks.push(ev.data);
      };

      recorderRef = recorder;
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
        detach();
        if (aborted) {
          chunks.length = 0;
          return;
        }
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
          ...(targetBytes > 0 ? { targetBytes, targetReached: blob.size <= targetBytes } : {}),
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
          if (aborted) return;
          detach();
          if (recorder.state !== 'inactive') recorder.stop();
          URL.revokeObjectURL(objUrl);
          reject(err);
        });
    };

    video.onerror = () => {
      if (aborted) return;
      detach();
      URL.revokeObjectURL(objUrl);
      reject(new Error('Format vidéo non décodable sur cette plateforme.'));
    };

    video.src = objUrl;
  });
}

interface PdfTextSpan {
  str: string;
  x: number;
  y: number;
  size: number;
  widthPt: number;
}

type PdfjsDocProxy = Awaited<ReturnType<typeof getPdfjsProxy>>;

/**
 * One raster pass: every page is drawn at `scale`, encoded as JPEG at `quality` and put back with
 * an invisible text layer so the result stays searchable. Pages are released one by one and the
 * pass stops between pages when `signal` fires.
 */
async function buildRasterPdf(
  proxyDoc: PdfjsDocProxy,
  opts: {
    scale: number;
    quality: number;
    textCache: Map<number, PdfTextSpan[]>;
    onPage?: (done: number, total: number) => void;
    signal?: AbortSignal;
  }
): Promise<Uint8Array> {
  const numPages = proxyDoc.numPages;
  const outPdf = await PDFDocument.create();
  const invisibleFont = await outPdf.embedFont(StandardFonts.Helvetica);
  const cv = document.createElement('canvas');
  try {
    for (let p = 1; p <= numPages; p++) {
      throwIfAborted(opts.signal);
      const page = await proxyDoc.getPage(p);
      try {
        const baseVp = page.getViewport({ scale: 1 });
        const renderVp = page.getViewport({ scale: opts.scale });

        // Text content, read once per page, so the compressed PDF stays searchable (Ctrl+F)
        let textSpans = opts.textCache.get(p);
        if (!textSpans) {
          textSpans = [];
          try {
            const tc = await page.getTextContent();
            for (const item of tc.items as Array<{
              str?: string;
              transform?: number[];
              width?: number;
            }>) {
              if (!item.str || !item.transform) continue;
              const tr = item.transform;
              textSpans.push({
                str: item.str,
                x: Number(tr[4]) || 0,
                y: Number(tr[5]) || 0,
                size: Math.max(4, Math.hypot(tr[2] || 0, tr[3] || 10)),
                widthPt: typeof item.width === 'number' && item.width > 0 ? item.width : 0,
              });
            }
          } catch {
            textSpans = [];
          }
          opts.textCache.set(p, textSpans);
        }

        cv.width = Math.max(1, Math.round(renderVp.width));
        cv.height = Math.max(1, Math.round(renderVp.height));
        const ctx = cv.getContext('2d');
        if (ctx) {
          ctx.fillStyle = '#ffffff';
          ctx.fillRect(0, 0, cv.width, cv.height);
          await page.render({ canvasContext: ctx, viewport: renderVp }).promise;
        }
        throwIfAborted(opts.signal);

        // Blob instead of a data URL: no base64 copy of every page
        const jpgBlob = await canvasToBlob(cv, 'image/jpeg', opts.quality);
        const embeddedJpg = await outPdf.embedJpg(new Uint8Array(await jpgBlob.arrayBuffer()));
        const newPage = outPdf.addPage([baseVp.width, baseVp.height]);
        newPage.drawImage(embeddedJpg, { x: 0, y: 0, width: baseVp.width, height: baseVp.height });

        if (textSpans.length > 0) {
          // Invisible selectable text layer (rendering mode 3 Tr)
          newPage.pushOperators(
            pushGraphicsState(),
            PDFOperator.of(PDFOperatorNames.SetTextRenderingMode, [PDFNumber.of(3)])
          );
          for (const sp of textSpans) {
            const baseWidth = Math.max(0.5, invisibleFont.widthOfTextAtSize(sp.str, sp.size));
            const tz =
              sp.widthPt > 0.5 ? Math.max(35, Math.min(260, (sp.widthPt / baseWidth) * 100)) : 100;
            newPage.pushOperators(
              PDFOperator.of(PDFOperatorNames.SetTextHorizontalScaling, [PDFNumber.of(tz)])
            );
            newPage.drawText(sp.str, { x: sp.x, y: sp.y, size: sp.size, font: invisibleFont });
          }
          newPage.pushOperators(
            PDFOperator.of(PDFOperatorNames.SetTextHorizontalScaling, [PDFNumber.of(100)]),
            popGraphicsState()
          );
        }
      } finally {
        page.cleanup();
      }
      opts.onPage?.(p, numPages);
    }
    throwIfAborted(opts.signal);
    return await outPdf.save({ useObjectStreams: true });
  } finally {
    cv.width = 0;
    cv.height = 0;
  }
}

async function compressPdfInBrowser(
  file: File,
  settings: MediaCompressorSettings,
  onProgress?: (pct: number) => void,
  signal?: AbortSignal
): Promise<Partial<MediaQueueItem>> {
  onProgress?.(10);
  const buffer = await file.arrayBuffer();
  const inputBytes = new Uint8Array(buffer);
  const tempId = `comp_pdf_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`;
  const baseName = file.name.replace(/\.[^.]+$/, '') || 'document';
  const targetBytes = targetMbToBytes(settings.targetMaxMb);

  const finish = (outBytes: Uint8Array, extra: Partial<MediaQueueItem> = {}): Partial<MediaQueueItem> => {
    const blob = new Blob([new Uint8Array(outBytes)], { type: 'application/pdf' });
    onProgress?.(100);
    return {
      status: 'done',
      progress: 100,
      compressedBytes: blob.size,
      ...(targetBytes > 0 ? { targetBytes, targetReached: blob.size <= targetBytes } : {}),
      ...extra,
      outputFileName: `${baseName}_compressed.pdf`,
      outputMimeType: 'application/pdf',
      outputBlob: blob,
      outputPreviewUrl: URL.createObjectURL(blob),
    };
  };

  try {
    // Presets: lossless = object streams only, no rasterization. The others redraw each page as a
    // JPEG (150 / 120 / 90 DPI) under an invisible text layer.
    const preset = settings.pdfPreset || 'balanced';

    // A target first tries the lossless pass: if the document already fits, nothing is rasterized.
    if (preset === 'lossless' || targetBytes > 0) {
      onProgress?.(25);
      const doc = await PDFDocument.load(inputBytes, { ignoreEncryption: true });
      throwIfAborted(signal);
      onProgress?.(45);
      const lossless = await doc.save({ useObjectStreams: true });
      throwIfAborted(signal);
      if (preset === 'lossless' || lossless.byteLength <= targetBytes) return finish(lossless);
    }

    const proxyDoc = await getPdfjsProxy({ id: tempId, name: file.name, bytes: inputBytes, pageCount: 1 });
    const textCache = new Map<number, PdfTextSpan[]>();

    if (targetBytes > 0) {
      // Largest resolution and JPEG quality that fit under the target, tried page after page.
      const tierScales = [1.85, 1.4, 1.0, 0.75, 0.55];
      let attemptNo = 0;
      const found = await searchTargetSize<Uint8Array>({
        targetBytes,
        tiers: tierScales.length,
        minQuality: 0.3,
        maxQuality: 0.85,
        stepsPerTier: 3,
        maxAttempts: 10,
        signal,
        attempt: async (tier, quality) => {
          attemptNo += 1;
          const bytes = await buildRasterPdf(proxyDoc, {
            scale: tierScales[tier],
            quality,
            textCache,
            signal,
            onPage: (done, total) =>
              onProgress?.(Math.min(95, Math.round(15 + ((attemptNo - 1 + done / total) / 6) * 80))),
          });
          return { bytes: bytes.byteLength, payload: bytes };
        },
      });
      return finish(found.payload);
    }

    const passConfig =
      preset === 'extreme'
        ? { scale: 1.25, quality: 0.48 }
        : preset === 'compact'
        ? { scale: 1.5, quality: 0.62 }
        : { scale: 1.85, quality: 0.74 }; // balanced
    const outBytes = await buildRasterPdf(proxyDoc, {
      ...passConfig,
      textCache,
      signal,
      onPage: (done, total) => onProgress?.(Math.round(15 + (done / total) * 75)),
    });
    onProgress?.(92);
    return finish(outBytes);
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
