import React, { useEffect, useState } from 'react';
import { processTransparentPrizeImage } from '@/utils/prizeCutout';

export interface PrizeCutoutImageProps
  extends Omit<React.ImgHTMLAttributes<HTMLImageElement>, 'src'> {
  src: string;
}

/**
 * Renders a prize product image with studio white-point normalization
 * so off-white/light-gray JPG studio backdrops blend seamlessly into
 * the pure white card frame without eroding white product highlights.
 */
export const PrizeCutoutImage: React.FC<PrizeCutoutImageProps> = ({ src, ...rest }) => {
  const [processed, setProcessed] = useState<{
    source: string;
    url: string;
    hasAlpha: boolean;
  } | null>(null);

  useEffect(() => {
    let cancelled = false;
    void processTransparentPrizeImage(src).then((result) => {
      if (!cancelled && result) {
        setProcessed({ source: src, url: result.url, hasAlpha: result.hasAlpha });
      }
    });
    return () => {
      cancelled = true;
    };
  }, [src]);

  const activeMatch = processed && processed.source === src ? processed : null;
  const resolvedSrc = activeMatch ? activeMatch.url : src;
  const hasAlpha = activeMatch ? activeMatch.hasAlpha : false;

  return <img src={resolvedSrc} data-has-alpha={hasAlpha ? 'true' : 'false'} {...rest} />;
};

export default PrizeCutoutImage;
