import confetti from 'canvas-confetti';
import type { GrandPrizeExperienceSettings } from '@/types';

export interface ConfettiDispatchPayload {
  nonce: number;
  isGrand: boolean;
  originX?: number | null;
  originY?: number | null;
  gpSettings?: GrandPrizeExperienceSettings;
}

type ConfettiListener = (payload: ConfettiDispatchPayload) => void;

const listeners = new Set<ConfettiListener>();
let lastDispatchNonce = 0;

export function hasMountedConfettiLayer(): boolean {
  return listeners.size > 0;
}

export function subscribeConfettiEvents(listener: ConfettiListener): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function dispatchConfettiBurst(
  options: Omit<ConfettiDispatchPayload, 'nonce'> & { nonce?: number }
): void {
  const nextNonce =
    typeof options.nonce === 'number' && options.nonce > 0
      ? options.nonce
      : Math.max(Date.now(), lastDispatchNonce + 1);
  lastDispatchNonce = Math.max(lastDispatchNonce, nextNonce);

  const payload: ConfettiDispatchPayload = {
    nonce: nextNonce,
    isGrand: Boolean(options.isGrand),
    originX: options.originX ?? null,
    originY: options.originY ?? null,
    gpSettings: options.gpSettings,
  };

  listeners.forEach((fn) => {
    try {
      fn(payload);
    } catch {
      // Ignore isolated listener error
    }
  });
}

/**
 * Triggers confetti across the active Stage Display viewport.
 * Delegates to FullScreenConfettiLayer when mounted (100vw x 100vh multi-emitter canvas),
 * or falls back to canvas-confetti outside Stage contexts.
 */
export function burst(
  grand: boolean = false,
  options?: {
    originX?: number | null;
    originY?: number | null;
    gpSettings?: GrandPrizeExperienceSettings;
    nonce?: number;
  }
): void {
  if (typeof window === 'undefined') return;

  if (hasMountedConfettiLayer()) {
    dispatchConfettiBurst({
      isGrand: grand,
      originX: options?.originX ?? null,
      originY: options?.originY ?? null,
      gpSettings: options?.gpSettings,
      nonce: options?.nonce,
    });
    return;
  }

  try {
    const ox = typeof options?.originX === 'number' ? options.originX : 0.5;
    const oy = typeof options?.originY === 'number' ? options.originY : 0.6;
    if (grand) {
      confetti({
        particleCount: 160,
        spread: 140,
        origin: { x: ox, y: oy },
        colors: ['#F5B942', '#FDE68A', '#25C6C0', '#FFFFFF', '#005BAC'],
      });
      setTimeout(() => {
        confetti({
          particleCount: 110,
          angle: 55,
          spread: 85,
          origin: { x: 0.02, y: 0.6 },
          colors: ['#F5B942', '#FDE68A', '#25C6C0', '#FFFFFF', '#005BAC'],
        });
        confetti({
          particleCount: 110,
          angle: 125,
          spread: 85,
          origin: { x: 0.98, y: 0.6 },
          colors: ['#F5B942', '#FDE68A', '#25C6C0', '#FFFFFF', '#005BAC'],
        });
      }, 220);
    } else {
      confetti({
        particleCount: 65,
        spread: 75,
        origin: { x: ox, y: oy },
        colors: ['#25C6C0', '#FFFFFF', '#0068B5', '#F5B942'],
      });
    }
  } catch (err) {
    console.warn('Confetti burst error:', err);
  }
}
