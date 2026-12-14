/**
 * High-DPI Signature, Initials, Stamp & Image Background Removal Engine for Kaona Files
 */

/**
 * Auto-crops transparent pixels from a canvas and adds a small clean margin.
 */
export function autoCropCanvas(sourceCanvas: HTMLCanvasElement, padding = 14): string {
  const ctx = sourceCanvas.getContext('2d');
  if (!ctx) return sourceCanvas.toDataURL('image/png');

  const { width, height } = sourceCanvas;
  const imageData = ctx.getImageData(0, 0, width, height);
  const { data } = imageData;

  let minX = width;
  let minY = height;
  let maxX = 0;
  let maxY = 0;
  let found = false;

  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      const alpha = data[(y * width + x) * 4 + 3];
      if (alpha > 12) {
        if (x < minX) minX = x;
        if (y < minY) minY = y;
        if (x > maxX) maxX = x;
        if (y > maxY) maxY = y;
        found = true;
      }
    }
  }

  if (!found) {
    return sourceCanvas.toDataURL('image/png');
  }

  const cropX = Math.max(0, minX - padding);
  const cropY = Math.max(0, minY - padding);
  const cropW = Math.min(width - cropX, maxX - minX + 1 + padding * 2);
  const cropH = Math.min(height - cropY, maxY - minY + 1 + padding * 2);

  const out = document.createElement('canvas');
  out.width = Math.max(40, cropW);
  out.height = Math.max(24, cropH);
  const outCtx = out.getContext('2d')!;
  outCtx.drawImage(sourceCanvas, cropX, cropY, cropW, cropH, 0, 0, cropW, cropH);

  return out.toDataURL('image/png');
}

/**
 * Renders a lettered/typed signature into a high-DPI transparent PNG DataURL.
 */
export async function renderLetteredSignature(options: {
  text: string;
  fontCss: string;
  color: string;
  slantDeg?: number;
  withFlourish?: boolean;
}): Promise<string> {
  const { text, fontCss, color, slantDeg = -4, withFlourish = false } = options;
  const cleanText = text.trim() || 'Kaona Sign';

  try {
    if (document.fonts && document.fonts.ready) {
      await document.fonts.ready;
    }
  } catch {
    // ignore font loading wait errors
  }

  const canvas = document.createElement('canvas');
  canvas.width = 1200;
  canvas.height = 420;
  const ctx = canvas.getContext('2d')!;

  ctx.save();
  ctx.translate(canvas.width / 2, canvas.height / 2);
  if (slantDeg !== 0) {
    const rad = (slantDeg * Math.PI) / 180;
    ctx.transform(1, 0, Math.tan(rad), 1, 0, 0);
  }

  // Adaptive font size for longer names
  const baseFontSize = cleanText.length > 20 ? 96 : cleanText.length > 14 ? 116 : 134;
  ctx.font = `${baseFontSize}px ${fontCss}`;
  ctx.fillStyle = color;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  ctx.fillText(cleanText, 0, -10);

  if (withFlourish) {
    const metrics = ctx.measureText(cleanText);
    const w = Math.min(canvas.width * 0.75, Math.max(180, metrics.width * 0.88));
    ctx.beginPath();
    ctx.strokeStyle = color;
    ctx.lineWidth = 4.2;
    ctx.lineCap = 'round';
    const startX = -w / 2 + 10;
    const endX = w / 2 - 5;
    const y = baseFontSize * 0.36;
    ctx.moveTo(startX, y + 6);
    ctx.bezierCurveTo(
      -w * 0.1,
      y - 12,
      w * 0.25,
      y + 14,
      endX,
      y - 4
    );
    // Subtle loop back
    ctx.bezierCurveTo(
      endX - 30,
      y + 18,
      endX - 95,
      y + 16,
      endX - 130,
      y + 8
    );
    ctx.stroke();
  }

  ctx.restore();
  return autoCropCanvas(canvas, 20);
}

/**
 * Removes paper background from an uploaded signature photo/scan and optionally recolors ink.
 */
export async function processUploadedSignatureImage(
  imageSrc: string,
  options: {
    threshold: number; // 0..255 (default ~200)
    recolorHex?: string | null; // null = keep original dark colors
  }
): Promise<string> {
  return new Promise((resolve, reject) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';
    img.onload = () => {
      const maxDim = 1000;
      const scale = Math.min(1, maxDim / Math.max(img.width, img.height));
      const w = Math.max(1, Math.round(img.width * scale));
      const h = Math.max(1, Math.round(img.height * scale));

      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d')!;
      ctx.drawImage(img, 0, 0, w, h);

      const imgData = ctx.getImageData(0, 0, w, h);
      const data = imgData.data;
      const threshold = options.threshold;

      let targetR = 0;
      let targetG = 0;
      let targetB = 0;
      const useRecolor = Boolean(options.recolorHex);
      if (options.recolorHex) {
        const hex = options.recolorHex.replace('#', '');
        targetR = parseInt(hex.substring(0, 2), 16) || 0;
        targetG = parseInt(hex.substring(2, 4), 16) || 0;
        targetB = parseInt(hex.substring(4, 6), 16) || 0;
      }

      for (let i = 0; i < data.length; i += 4) {
        const r = data[i];
        const g = data[i + 1];
        const b = data[i + 2];
        const a = data[i + 3];

        if (a < 15) {
          data[i + 3] = 0;
          continue;
        }

        // Perceived luminance
        const lum = 0.299 * r + 0.587 * g + 0.114 * b;
        if (lum >= threshold) {
          data[i + 3] = 0; // Transparent background
        } else {
          // Smooth anti-aliased alpha ramp near threshold
          const darkness = Math.min(1, (threshold - lum) / Math.max(25, threshold * 0.45));
          const finalAlpha = Math.round(Math.min(255, a * Math.pow(darkness, 0.75) * 1.25));
          if (useRecolor) {
            data[i] = targetR;
            data[i + 1] = targetG;
            data[i + 2] = targetB;
          }
          data[i + 3] = finalAlpha;
        }
      }

      ctx.putImageData(imgData, 0, 0);
      resolve(autoCropCanvas(canvas, 14));
    };
    img.onerror = (err) => reject(err);
    img.src = imageSrc;
  });
}

/**
 * Renders a rubber stamp badge (e.g. APPROVED, DIGITALLY SIGNED, CONFIDENTIAL) to a transparent PNG.
 */
export function renderStampBadge(options: {
  label: string;
  subtext?: string;
  color: string;
  includeDate?: boolean;
}): string {
  const { label, subtext = '', color, includeDate = true } = options;
  const canvas = document.createElement('canvas');
  canvas.width = 680;
  canvas.height = 240;
  const ctx = canvas.getContext('2d')!;

  const pad = 16;
  const w = canvas.width - pad * 2;
  const h = canvas.height - pad * 2;

  ctx.save();
  ctx.strokeStyle = color;
  ctx.fillStyle = color;

  // Outer thick border
  ctx.lineWidth = 8;
  roundRect(ctx, pad, pad, w, h, 18);
  ctx.stroke();

  // Inner thin border
  ctx.lineWidth = 2.5;
  roundRect(ctx, pad + 10, pad + 10, w - 20, h - 20, 12);
  ctx.stroke();

  // Main label
  const cleanLabel = label.toUpperCase();
  const fontSize = cleanLabel.length > 14 ? 46 : cleanLabel.length > 10 ? 54 : 64;
  ctx.font = `800 ${fontSize}px 'Inter', system-ui, sans-serif`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';

  const hasSub = Boolean(subtext.trim() || includeDate);
  ctx.fillText(cleanLabel, canvas.width / 2, hasSub ? canvas.height / 2 - 22 : canvas.height / 2);

  if (hasSub) {
    const dateStr = includeDate ? new Date().toISOString().slice(0, 10) : '';
    const bottomLine = [subtext.trim().toUpperCase(), dateStr].filter(Boolean).join(' • ');
    ctx.font = `700 22px 'JetBrains Mono', monospace`;
    ctx.fillText(bottomLine, canvas.width / 2, canvas.height / 2 + 42);
  }

  ctx.restore();
  return autoCropCanvas(canvas, 8);
}

function roundRect(
  ctx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  r: number
) {
  ctx.beginPath();
  ctx.moveTo(x + r, y);
  ctx.lineTo(x + w - r, y);
  ctx.quadraticCurveTo(x + w, y, x + w, y + r);
  ctx.lineTo(x + w, y + h - r);
  ctx.quadraticCurveTo(x + w, y + h, x + w - r, y + h);
  ctx.lineTo(x + r, y + h);
  ctx.quadraticCurveTo(x, y + h, x, y + h - r);
  ctx.lineTo(x, y + r);
  ctx.quadraticCurveTo(x, y, x + r, y);
  ctx.closePath();
}
