import { useState, useEffect } from 'react';

/**
 * Dynamically computes a scale multiplier for a fixed 1920x1080 stage canvas,
 * centering and scaling it to fill any window without distortion or clipping.
 */
export function useStageScale(disabled: boolean = false): number {
  const [scale, setScale] = useState<number>(() => {
    if (disabled || typeof window === 'undefined') return 1;
    return Math.min(window.innerWidth / 1920, window.innerHeight / 1080);
  });

  useEffect(() => {
    if (disabled) return undefined;
    const handleResize = () => {
      const s = Math.min(window.innerWidth / 1920, window.innerHeight / 1080);
      setScale(s);
    };

    window.addEventListener('resize', handleResize);
    handleResize();

    return () => window.removeEventListener('resize', handleResize);
  }, [disabled]);

  return scale;
}

/**
 * Computes extra horizontal/vertical virtual stage units outside the 1920x1080
 * safe frame so full-bleed slides (e.g. PAGE_1_MARATHON_BRAND_WELCOME) fill
 * 4:3, 16:9, 4K, and ultrawide viewports edge-to-edge without letterboxing.
 */
export function useViewportExpansion(
  scale: number,
  disableExpansion: boolean = false
): { extraX: number; extraY: number } {
  const [expansion, setExpansion] = useState<{ extraX: number; extraY: number }>(() => {
    if (disableExpansion || typeof window === 'undefined' || scale <= 0) {
      return { extraX: 0, extraY: 0 };
    }
    const vw = window.innerWidth / scale;
    const vh = window.innerHeight / scale;
    return {
      extraX: Math.max(0, (vw - 1920) / 2),
      extraY: Math.max(0, (vh - 1080) / 2),
    };
  });

  useEffect(() => {
    if (disableExpansion) {
      setExpansion({ extraX: 0, extraY: 0 });
      return;
    }
    const update = () => {
      const s = scale > 0 ? scale : Math.min(window.innerWidth / 1920, window.innerHeight / 1080);
      if (s <= 0) return;
      const vw = window.innerWidth / s;
      const vh = window.innerHeight / s;
      setExpansion({
        extraX: Math.max(0, (vw - 1920) / 2),
        extraY: Math.max(0, (vh - 1080) / 2),
      });
    };

    window.addEventListener('resize', update);
    update();
    return () => window.removeEventListener('resize', update);
  }, [scale, disableExpansion]);

  return expansion;
}

/**
 * Tracks user mouse activity and returns true when the user has been idle for delayMs.
 */
export function useIdle(delayMs: number = 2500, disabled: boolean = false): boolean {
  const [idle, setIdle] = useState(false);

  useEffect(() => {
    if (disabled) {
      setIdle(false);
      return undefined;
    }
    let timer: number;

    const resetIdle = () => {
      setIdle(false);
      window.clearTimeout(timer);
      timer = window.setTimeout(() => setIdle(true), delayMs);
    };

    window.addEventListener('mousemove', resetIdle);
    window.addEventListener('mousedown', resetIdle);
    window.addEventListener('keydown', resetIdle);
    resetIdle();

    return () => {
      window.removeEventListener('mousemove', resetIdle);
      window.removeEventListener('mousedown', resetIdle);
      window.removeEventListener('keydown', resetIdle);
      window.clearTimeout(timer);
    };
  }, [delayMs, disabled]);

  return idle;
}

