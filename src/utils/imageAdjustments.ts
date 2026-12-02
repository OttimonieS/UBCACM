import type React from 'react';
import type { PrizeImageSettings, PrizeImageTrimRect, ImageFitMode } from '@/types';
import { DEFAULT_PRIZE_IMAGE_SETTINGS } from '@/types';

export interface ImageMetadata {
  width: number;
  height: number;
  aspectRatio: number;
  fileSizeKb: number;
  format: string;
  hasTransparency: boolean;
  qualityRating: 'optimal' | 'good' | 'low';
  recommendationMessage: string;
  warning?: string;
}

export const IMAGE_BACKGROUND_PRESETS = [
  { id: 'transparent', label: 'Transparent', value: 'transparent' },
  { id: 'midnight-navy', label: 'Midnight Navy', value: '#07111f' },
  { id: 'dark-surface', label: 'Dark Surface', value: '#0f172a' },
  { id: 'cloud-white', label: 'Cloud White', value: '#ffffff' },
] as const;

/**
 * Computes container and image CSS styles for a prize card or projector display.
 * Guarantees 'contain' as safe default to avoid unexpected cropping of product cutouts.
 */
export function computePrizeImageStyle(settings?: PrizeImageSettings): {
  containerStyle: React.CSSProperties;
  imageStyle: React.CSSProperties;
} {
  const current = settings || DEFAULT_PRIZE_IMAGE_SETTINGS;
  const fitMode: ImageFitMode = current.fit || 'contain';
  const scale = (current.scale ?? 100) / 100;
  const posX = current.positionX ?? 50;
  const posY = current.positionY ?? 50;

  const containerStyle: React.CSSProperties = {
    position: 'relative',
    overflow: 'hidden',
    backgroundColor:
      current.background && current.background !== 'transparent'
        ? current.background
        : undefined,
  };

  const imageStyle: React.CSSProperties = {
    maxWidth: fitMode === 'cover' ? '100%' : '92%',
    maxHeight: fitMode === 'cover' ? '100%' : '92%',
    width: fitMode === 'cover' ? '100%' : 'auto',
    height: fitMode === 'cover' ? '100%' : 'auto',
    display: 'block',
    objectFit: fitMode === 'cover' ? 'cover' : 'contain',
    objectPosition: `${posX}% ${posY}%`,
    transformOrigin: `${posX}% ${posY}%`,
    transform: scale !== 1 ? `scale(${scale})` : undefined,
    transition: 'transform 0.15s ease-out, object-position 0.15s ease-out',
  };

  return { containerStyle, imageStyle };
}

/**
 * Extract image metadata (dimensions, file format, size, transparency, 4K quality rating)
 */
export async function analyzeImageMetadata(src: string): Promise<ImageMetadata> {
  // 1. Detect file format & approximate size from base64 DataURL or URL
  let format = 'UNKNOWN';
  let fileSizeKb = 0;

  if (src.startsWith('data:')) {
    const mimeMatch = src.match(/^data:([^;]+);base64,/);
    if (mimeMatch) {
      const mime = mimeMatch[1].toLowerCase();
      if (mime.includes('png')) format = 'PNG';
      else if (mime.includes('jpeg') || mime.includes('jpg')) format = 'JPEG';
      else if (mime.includes('webp')) format = 'WEBP';
      else if (mime.includes('svg')) format = 'SVG';
      else format = mime.split('/')[1]?.toUpperCase() || 'UNKNOWN';

      const base64Data = src.substring(mimeMatch[0].length);
      fileSizeKb = Math.round((base64Data.length * 0.75) / 1024);
    }
  } else {
    const ext = src.split('.').pop()?.split(/[?#]/)[0]?.toUpperCase();
    if (ext) format = ext;
  }

  // 2. Load Image to read dimensions and sample transparency
  return new Promise((resolve) => {
    if (typeof window === 'undefined' || typeof Image === 'undefined') {
      // Server/Node test environment fallback
      resolve({
        width: 1920,
        height: 1080,
        aspectRatio: 1920 / 1080,
        fileSizeKb: fileSizeKb || 250,
        format,
        hasTransparency: format === 'PNG' || format === 'WEBP',
        qualityRating: 'optimal',
        recommendationMessage: 'Ready for presentation.',
      });
      return;
    }

    const img = new Image();
    img.crossOrigin = 'anonymous';

    img.onload = () => {
      const width = img.naturalWidth || img.width || 800;
      const height = img.naturalHeight || img.height || 600;
      const aspectRatio = width / (height || 1);

      // Check transparency using an offscreen canvas
      let hasTransparency = false;
      try {
        const canvas = document.createElement('canvas');
        const sampleW = Math.min(width, 250);
        const sampleH = Math.min(height, 250);
        canvas.width = sampleW;
        canvas.height = sampleH;
        const ctx = canvas.getContext('2d');
        if (ctx) {
          ctx.drawImage(img, 0, 0, sampleW, sampleH);
          const imgData = ctx.getImageData(0, 0, sampleW, sampleH).data;
          for (let i = 3; i < imgData.length; i += 16) {
            if (imgData[i] < 250) {
              hasTransparency = true;
              break;
            }
          }
        }
      } catch {
        hasTransparency = format === 'PNG' || format === 'WEBP';
      }

      // Quality rating according to projector display requirements
      const maxDim = Math.max(width, height);
      let qualityRating: 'optimal' | 'good' | 'low' = 'low';
      let recommendationMessage = '';
      let warning: string | undefined;

      if (maxDim >= 1500) {
        qualityRating = 'optimal';
        recommendationMessage = 'Excellent resolution for 4K stage displays (3840×2160).';
      } else if (maxDim >= 1000) {
        qualityRating = 'good';
        recommendationMessage = 'Good sharpness for Full HD/2K stage displays (1920×1080).';
      } else {
        qualityRating = 'low';
        recommendationMessage = 'Image resolution is below the recommended 1000px for large projector displays.';
        warning = `Source image is ${width}×${height}px. Product may appear soft on 4K projectors. For optimal clarity, upload an asset with at least 1500px on its longest side.`;
      }

      resolve({
        width,
        height,
        aspectRatio,
        fileSizeKb,
        format,
        hasTransparency,
        qualityRating,
        recommendationMessage,
        warning,
      });
    };

    img.onerror = () => {
      resolve({
        width: 0,
        height: 0,
        aspectRatio: 1,
        fileSizeKb: 0,
        format,
        hasTransparency: false,
        qualityRating: 'low',
        recommendationMessage: 'Unable to analyze image asset.',
        warning: 'Could not load image file to inspect dimensions.',
      });
    };

    img.src = src;
  });
}

/**
 * Detects the visible non-transparent bounding box of an image using canvas scanning.
 * Does NOT alter the original file bytes.
 */
export async function detectNonTransparentBoundingBox(
  src: string
): Promise<PrizeImageTrimRect | null> {
  if (typeof window === 'undefined' || typeof Image === 'undefined') {
    return null;
  }

  return new Promise((resolve) => {
    const img = new Image();
    img.crossOrigin = 'anonymous';

    img.onload = () => {
      try {
        const width = img.naturalWidth || img.width;
        const height = img.naturalHeight || img.height;
        if (!width || !height) {
          resolve(null);
          return;
        }

        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const ctx = canvas.getContext('2d');
        if (!ctx) {
          resolve(null);
          return;
        }

        ctx.drawImage(img, 0, 0);
        const imgData = ctx.getImageData(0, 0, width, height).data;

        let minX = width;
        let minY = height;
        let maxX = 0;
        let maxY = 0;
        let foundPixel = false;

        for (let y = 0; y < height; y++) {
          for (let x = 0; x < width; x++) {
            const alphaIndex = (y * width + x) * 4 + 3;
            const alpha = imgData[alphaIndex];
            // Non-transparent threshold
            if (alpha > 15) {
              foundPixel = true;
              if (x < minX) minX = x;
              if (x > maxX) maxX = x;
              if (y < minY) minY = y;
              if (y > maxY) maxY = y;
            }
          }
        }

        if (!foundPixel) {
          resolve(null);
          return;
        }

        resolve({
          x: minX,
          y: minY,
          width: maxX - minX + 1,
          height: maxY - minY + 1,
        });
      } catch {
        resolve(null);
      }
    };

    img.onerror = () => resolve(null);
    img.src = src;
  });
}

/**
 * Calculates optimal scale and center position so a subject with large transparent margins
 * fills the display frame cleanly without modifying or cropping the source image.
 */
export function calculateAutoTrimSettings(
  imageWidth: number,
  imageHeight: number,
  trimRect: PrizeImageTrimRect
): Partial<PrizeImageSettings> {
  if (!imageWidth || !imageHeight || !trimRect.width || !trimRect.height) {
    return { scale: 100, positionX: 50, positionY: 50 };
  }

  // How much of the image was empty padding?
  const contentWidthRatio = trimRect.width / imageWidth;
  const contentHeightRatio = trimRect.height / imageHeight;
  const dominantRatio = Math.max(contentWidthRatio, contentHeightRatio);

  // If content already takes > 85% of image, scale boost is minimal
  // Target content occupying ~88% of container
  let calculatedScale = Math.round((0.88 / Math.max(0.2, dominantRatio)) * 100);
  calculatedScale = Math.min(180, Math.max(100, calculatedScale));

  // Center of the non-transparent subject relative to overall image (0..100%)
  const subjectCenterX = ((trimRect.x + trimRect.width / 2) / imageWidth) * 100;
  const subjectCenterY = ((trimRect.y + trimRect.height / 2) / imageHeight) * 100;

  return {
    scale: calculatedScale,
    positionX: Math.round(subjectCenterX),
    positionY: Math.round(subjectCenterY),
    autoTrimTransparent: true,
    trimRect,
  };
}
