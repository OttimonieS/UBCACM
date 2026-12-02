import type { Prize } from '@/types';
import { formatPrizeTierLabel } from './prizeTierCatalog';

const INDONESIAN_ORDINALS: Record<number, string> = {
  1: 'PERTAMA',
  2: 'KEDUA',
  3: 'KETIGA',
  4: 'KEEMPAT',
  5: 'KELIMA',
  6: 'KEENAM',
  7: 'KETUJUH',
  8: 'KEDELAPAN',
  9: 'KESEMBILAN',
  10: 'KESEPULUH',
  11: 'KESEBELAS',
};

const PRIZE_TIER_DISPLAY: Record<Prize['prize_tier'], string> = {
  grand: 'Grand Prize',
  main: 'Main Prize',
  special: 'Special Prize',
  lucky: 'Lucky Draw',
};

/**
 * Formats an ordinal Indonesian draw sequence header such as:
 * 1 -> "UNDIAN PERTAMA", 2 -> "UNDIAN KEDUA", 12 -> "UNDIAN KE-12".
 */
export function formatDrawSequenceLabel(orderNumber: number): string {
  const normalized = Number.isFinite(orderNumber)
    ? Math.max(1, Math.floor(orderNumber))
    : 1;
  const word = INDONESIAN_ORDINALS[normalized];
  return word ? `UNDIAN ${word}` : `UNDIAN KE-${normalized}`;
}

export interface ResolvePreviewDrawSequenceOptions {
  confirmedDrawsCount?: number;
  prizes?: Prize[];
  drawNumber?: number;
}

/**
 * Resolves the 1-based draw sequence order from persisted database state
 * (prior confirmed draws and remaining catalog slots).
 */
export function resolvePreviewDrawSequenceNumber(
  options: ResolvePreviewDrawSequenceOptions
): number {
  const confirmedFromWinners = Math.max(
    0,
    Math.floor(options.confirmedDrawsCount ?? 0)
  );
  const drawnAcrossCatalog = (options.prizes ?? []).reduce((sum, prize) => {
    const qty = Math.max(0, prize.quantity || 0);
    const rem = Math.max(0, prize.remaining_quantity ?? 0);
    return sum + Math.max(0, qty - rem);
  }, 0);
  const priorFromPerPrize = Math.max(
    0,
    Math.floor((options.drawNumber ?? 1) - 1)
  );

  return Math.max(confirmedFromWinners, drawnAcrossCatalog, priorFromPerPrize) + 1;
}

export function getPrizeTierDisplayLabel(tier: Prize['prize_tier']): string {
  return PRIZE_TIER_DISPLAY[tier] ?? formatPrizeTierLabel(tier);
}
