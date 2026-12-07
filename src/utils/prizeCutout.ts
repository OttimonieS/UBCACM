/**
 * Studio white-point backdrop normalizer for Prize Card images.
 * When an uploaded product photo has an opaque light-gray / off-white rectangular
 * studio backdrop, bilinearly lifts the outer studio corners to pure #FFFFFF so it
 * merges invisibly into the white prize card frame without ever erasing white
 * product parts (e.g. white watch straps or light metallic edges).
 */

export interface ProcessedPrizeImage {
  url: string;
  hasAlpha: boolean;
}

const processedCache = new Map<string, ProcessedPrizeImage>();
const inflightCache = new Map<string, Promise<ProcessedPrizeImage>>();

function samplePatchMean(
  data: Uint8ClampedArray,
  w: number,
  h: number,
  x0: number,
  y0: number,
  x1: number,
  y1: number
): { r: number; g: number; b: number; minAlpha: number } {
  let sumR = 0;
  let sumG = 0;
  let sumB = 0;
  let count = 0;
  let minAlpha = 255;

  const sx = Math.max(0, Math.min(w - 1, x0));
  const ex = Math.max(0, Math.min(w - 1, x1));
  const sy = Math.max(0, Math.min(h - 1, y0));
  const ey = Math.max(0, Math.min(h - 1, y1));

  for (let y = sy; y <= ey; y++) {
    for (let x = sx; x <= ex; x++) {
      const off = (y * w + x) * 4;
      const a = data[off + 3];
      if (a < minAlpha) minAlpha = a;
      sumR += data[off];
      sumG += data[off + 1];
      sumB += data[off + 2];
      count += 1;
    }
  }

  return count > 0
    ? { r: sumR / count, g: sumG / count, b: sumB / count, minAlpha }
    : { r: 255, g: 255, b: 255, minAlpha: 255 };
}

function isNeutralBrightStudio(c: { r: number; g: number; b: number }): boolean {
  const minC = Math.min(c.r, c.g, c.b);
  const maxC = Math.max(c.r, c.g, c.b);
  return minC >= 182 && maxC - minC <= 34;
}

export async function processTransparentPrizeImage(src: string): Promise<ProcessedPrizeImage> {
  const cleanSrc = src.trim();
  if (!cleanSrc || typeof window === 'undefined' || typeof document === 'undefined') {
    return { url: src, hasAlpha: false };
  }

  const cached = processedCache.get(cleanSrc);
  if (cached) return cached;

  const existingInflight = inflightCache.get(cleanSrc);
  if (existingInflight) return existingInflight;

  const job = new Promise<ProcessedPrizeImage>((resolve) => {
    const img = new Image();
    if (!cleanSrc.startsWith('data:')) {
      img.crossOrigin = 'anonymous';
    }

    img.onload = () => {
      try {
        const natW = img.naturalWidth || img.width;
        const natH = img.naturalHeight || img.height;
        if (natW < 8 || natH < 8) {
          resolve({ url: cleanSrc, hasAlpha: false });
          return;
        }

        const maxDim = 960;
        const ratio = Math.min(1, maxDim / Math.max(natW, natH));
        const w = Math.max(1, Math.round(natW * ratio));
        const h = Math.max(1, Math.round(natH * ratio));

        const canvas = document.createElement('canvas');
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext('2d', { willReadFrequently: true });
        if (!ctx) {
          resolve({ url: cleanSrc, hasAlpha: false });
          return;
        }

        ctx.drawImage(img, 0, 0, w, h);
        const imageData = ctx.getImageData(0, 0, w, h);
        const data = imageData.data;

        const pad = Math.min(4, Math.floor(Math.min(w, h) * 0.04));
        const tl = samplePatchMean(data, w, h, 0, 0, pad, pad);
        const tr = samplePatchMean(data, w, h, w - 1 - pad, 0, w - 1, pad);
        const bl = samplePatchMean(data, w, h, 0, h - 1 - pad, pad, h - 1);
        const br = samplePatchMean(data, w, h, w - 1 - pad, h - 1 - pad, w - 1, h - 1);

        // If already transparent PNG/WebP, keep crisp original asset untouched
        if (Math.min(tl.minAlpha, tr.minAlpha, bl.minAlpha, br.minAlpha) < 235) {
          const out = { url: cleanSrc, hasAlpha: true };
          processedCache.set(cleanSrc, out);
          resolve(out);
          return;
        }

        // Only normalize opaque images whose 4 corners are bright/neutral studio background
        const corners = [tl, tr, bl, br];
        if (!corners.every(isNeutralBrightStudio)) {
          const out = { url: cleanSrc, hasAlpha: false };
          processedCache.set(cleanSrc, out);
          resolve(out);
          return;
        }

        // Already exact pure white across all corners -> zero processing needed
        if (
          Math.min(
            tl.r, tl.g, tl.b,
            tr.r, tr.g, tr.b,
            bl.r, bl.g, bl.b,
            br.r, br.g, br.b
          ) >= 252
        ) {
          const out = { url: cleanSrc, hasAlpha: false };
          processedCache.set(cleanSrc, out);
          resolve(out);
          return;
        }

        // Bilinearly stretch studio background corners smoothly to exact pure #FFFFFF (255,255,255)
        // Subtract a tiny headroom (2) so compressed JPEG noise along edges hits clean 255
        for (let y = 0; y < h; y++) {
          const ty = h > 1 ? y / (h - 1) : 0;
          const invTy = 1 - ty;
          const rowStart = y * w * 4;

          for (let x = 0; x < w; x++) {
            const tx = w > 1 ? x / (w - 1) : 0;
            const invTx = 1 - tx;

            const wTl = invTx * invTy;
            const wTr = tx * invTy;
            const wBl = invTx * ty;
            const wBr = tx * ty;

            const bgR = Math.max(180, wTl * tl.r + wTr * tr.r + wBl * bl.r + wBr * br.r - 2);
            const bgG = Math.max(180, wTl * tl.g + wTr * tr.g + wBl * bl.g + wBr * br.g - 2);
            const bgB = Math.max(180, wTl * tl.b + wTr * tr.b + wBl * bl.b + wBr * br.b - 2);

            const off = rowStart + x * 4;
            data[off] = Math.min(255, Math.round((data[off] * 255) / bgR));
            data[off + 1] = Math.min(255, Math.round((data[off + 1] * 255) / bgG));
            data[off + 2] = Math.min(255, Math.round((data[off + 2] * 255) / bgB));
          }
        }

        ctx.putImageData(imageData, 0, 0);
        const resultUrl = canvas.toDataURL('image/png');
        if (processedCache.size > 100) {
          const oldest = processedCache.keys().next().value;
          if (oldest) processedCache.delete(oldest);
        }
        const out = { url: resultUrl, hasAlpha: false };
        processedCache.set(cleanSrc, out);
        resolve(out);
      } catch {
        const out = { url: cleanSrc, hasAlpha: false };
        processedCache.set(cleanSrc, out);
        resolve(out);
      }
    };

    img.onerror = () => resolve({ url: cleanSrc, hasAlpha: false });
    img.src = cleanSrc;
  }).finally(() => {
    inflightCache.delete(cleanSrc);
  });

  inflightCache.set(cleanSrc, job);
  return job;
}
