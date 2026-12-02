import type { DrawRecord, Prize, PrizeTier } from '@/types';
import { formatPrizeTierLabel } from './prizeTierCatalog';

export type WinnerStatusTone =
  | 'confirmed'
  | 'called'
  | 'pending'
  | 'received'
  | 'skipped';

export interface WinnerHistoryRow {
  drawId: string;
  rowNumber: number;
  bibNumber: string;
  winnerName: string;
  category: string;
  prizeId: string;
  prizeName: string;
  prizeTier: PrizeTier;
  categoryLabel: string;
  isGrand: boolean;
  isSkipped: boolean;
  statusLabel: string;
  statusTone: WinnerStatusTone;
  drawnAt: string;
}

export interface RemainingPrizeRow {
  prize: Prize;
  categoryLabel: string;
  isGrand: boolean;
  totalQuota: number;
  drawnCount: number;
  remainingQuota: number;
}

const CATEGORY_LABEL_MAP: Record<PrizeTier, string> = {
  grand: 'Grand Prize',
  special: 'Special Prize',
  main: 'Main Prize',
  lucky: 'Lucky Draw',
};

/**
 * Formats a prize tier into its official display category label.
 */
export function getPrizeCategoryLabel(tier: PrizeTier | string): string {
  return CATEGORY_LABEL_MAP[tier as PrizeTier] ?? formatPrizeTierLabel(tier);
}

/**
 * Maps a confirmed draw record's call & handover state into its actual display status.
 * Keeps `Dilewati` distinct for winner history while supporting active & handed-over states.
 */
export function resolveWinnerStatusMeta(draw: DrawRecord): {
  statusLabel: string;
  statusTone: WinnerStatusTone;
  isSkipped: boolean;
} {
  if (draw.call_status === 'skipped') {
    return {
      statusLabel: 'Dilewati',
      statusTone: 'skipped',
      isSkipped: true,
    };
  }
  if (draw.receipt_status === 'handed_over') {
    return {
      statusLabel: 'Hadiah Diterima',
      statusTone: 'received',
      isSkipped: false,
    };
  }
  if (draw.call_status === 'confirmed') {
    return {
      statusLabel: 'Terkonfirmasi',
      statusTone: 'confirmed',
      isSkipped: false,
    };
  }
  if (draw.call_status === 'called') {
    return {
      statusLabel: 'Sudah Dipanggil',
      statusTone: 'called',
      isSkipped: false,
    };
  }
  return {
    statusLabel: 'Menunggu Pemanggilan',
    statusTone: 'pending',
    isSkipped: false,
  };
}

/**
 * Builds one-row-per-winner records for the main DAFTAR PEMENANG table.
 * Excludes `Dilewati` (`call_status === 'skipped'`), `invalidated`, and unconfirmed draws.
 * Sorted newest-first so newly drawn winners immediately appear at the top.
 */
export function buildWinnerListRows(
  prizes: Prize[],
  draws: DrawRecord[]
): WinnerHistoryRow[] {
  const prizeById = new Map<string, Prize>();
  for (const p of prizes) {
    prizeById.set(p.id, p);
  }

  const confirmedDraws = draws
    .filter((d) => d.draw_status === 'confirmed' && d.call_status !== 'skipped')
    .slice()
    .sort((a, b) => {
      const timeCmp = b.drawn_at.localeCompare(a.drawn_at);
      if (timeCmp !== 0) return timeCmp;
      return b.id.localeCompare(a.id);
    });

  return confirmedDraws.map((draw, idx) => {
    const matchedPrize = prizeById.get(draw.prize_id);
    const tier = matchedPrize?.prize_tier ?? draw.prize_tier;
    const prizeName = matchedPrize?.name ?? draw.prize_name;
    const { statusLabel, statusTone, isSkipped } = resolveWinnerStatusMeta(draw);

    return {
      drawId: draw.id,
      rowNumber: idx + 1,
      bibNumber: draw.bib_number_snapshot,
      winnerName: draw.participant_name_snapshot,
      category: draw.category_snapshot,
      prizeId: draw.prize_id,
      prizeName,
      prizeTier: tier,
      categoryLabel: getPrizeCategoryLabel(tier),
      isGrand: tier === 'grand',
      isSkipped,
      statusLabel,
      statusTone,
      drawnAt: draw.drawn_at,
    };
  });
}

/**
 * Builds prize catalog rows for LIST HADIAH, including active & already-drawn prizes,
 * sorted by CRM `display_order`.
 * Skipped (`call_status === 'skipped'`) and `invalidated` draws never reduce quota.
 */
export function buildPrizeCatalogRows(
  prizes: Prize[],
  draws: DrawRecord[]
): RemainingPrizeRow[] {
  const validCountByPrize = new Map<string, number>();
  for (const d of draws) {
    if (d.draw_status !== 'confirmed') continue;
    if (d.call_status === 'skipped') continue;
    validCountByPrize.set(d.prize_id, (validCountByPrize.get(d.prize_id) ?? 0) + 1);
  }

  return prizes
    .filter((p) => p.status !== 'archived')
    .slice()
    .sort((a, b) => a.display_order - b.display_order)
    .map((prize) => {
      const totalQuota = Math.max(0, prize.quantity);
      const validDrawn = validCountByPrize.get(prize.id) ?? 0;
      const drawnCount = Math.min(totalQuota, validDrawn);
      const remainingQuota = Math.max(0, totalQuota - drawnCount);

      return {
        prize,
        categoryLabel: getPrizeCategoryLabel(prize.prize_tier),
        isGrand: prize.prize_tier === 'grand',
        totalQuota,
        drawnCount,
        remainingQuota,
      };
    });
}

/**
 * Builds remaining-quota rows for callers needing only prizes with `remainingQuota > 0`.
 */
export function buildRemainingPrizesRows(
  prizes: Prize[],
  draws: DrawRecord[]
): RemainingPrizeRow[] {
  return buildPrizeCatalogRows(prizes, draws).filter((row) => row.remainingQuota > 0);
}

/**
 * Splits items into fixed-size pages so neither 1080p nor 4K viewports overflow or shrink typography.
 */
export function paginateRows<T>(items: T[], pageSize: number): T[][] {
  if (items.length === 0) return [];
  const size = Math.max(1, Math.floor(pageSize));
  const pages: T[][] = [];
  for (let i = 0; i < items.length; i += size) {
    pages.push(items.slice(i, i + size));
  }
  return pages;
}
