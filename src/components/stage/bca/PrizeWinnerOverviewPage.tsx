import React, { memo, useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  ANIMATION_SETTING_BOUNDS,
  DEFAULT_ANIMATION_SETTINGS,
} from '@/constants/animationSettings';
import {
  type DrawAnimationSettings,
  type DrawRecord,
  PAGE_3_PRIZE_WINNER_OVERVIEW,
  type Prize,
} from '@/types';
import {
  buildWinnerListRows,
  paginateRows,
  type WinnerHistoryRow,
} from '@/utils/prizeWinnerOverview';

export interface PrizeWinnerOverviewPageProps {
  prizes: Prize[];
  confirmedWinners: DrawRecord[];
  eligiblePoolCount?: number;
  preparedPrize?: Prize | null;
  animationSettings?: DrawAnimationSettings;
  isPaused?: boolean;
  className?: string;
}

const WINNER_ROWS_PER_TABLE = 25;
const WINNER_ROWS_PER_PAGE = WINNER_ROWS_PER_TABLE * 2; // 50 winners per screen across 2 side-by-side tables

/**
 * PAGE_3_PRIZE_WINNER_OVERVIEW — Official Dual-Table Winner List Board (50 Winners / Screen)
 *
 * Audience-facing stage announcement board displaying DAFTAR PEMENANG across
 * 2 side-by-side tables (25 rows left + 25 rows right = 50 winners simultaneously).
 */
export const PrizeWinnerOverviewPage: React.FC<PrizeWinnerOverviewPageProps> = memo(
  ({
    prizes,
    confirmedWinners,
    animationSettings = DEFAULT_ANIMATION_SETTINGS,
    isPaused = false,
    className = '',
  }) => {
    const winnerRows = useMemo(
      () => buildWinnerListRows(prizes, confirmedWinners),
      [prizes, confirmedWinners]
    );

    const winnerPages = useMemo(
      () => paginateRows(winnerRows, WINNER_ROWS_PER_PAGE),
      [winnerRows]
    );

    const [winnerPageIdx, setWinnerPageIdx] = useState(0);

    const pageIntervalMs = useMemo(() => {
      const bounds = ANIMATION_SETTING_BOUNDS.slideshowOverviewTablePageDuration;
      const rawSec =
        animationSettings.slideshowOverviewTablePageDuration ??
        DEFAULT_ANIMATION_SETTINGS.slideshowOverviewTablePageDuration;
      const clampedSec = Math.min(bounds.max, Math.max(bounds.min, rawSec));
      return clampedSec * 1000;
    }, [animationSettings.slideshowOverviewTablePageDuration]);

    useEffect(() => {
      setWinnerPageIdx((prev) => (winnerPages.length === 0 || prev >= winnerPages.length ? 0 : prev));
    }, [winnerPages.length]);

    useEffect(() => {
      if (isPaused || winnerPages.length <= 1) return;
      const timer = window.setInterval(() => {
        setWinnerPageIdx((prev) => (prev + 1) % winnerPages.length);
      }, pageIntervalMs);
      return () => window.clearInterval(timer);
    }, [isPaused, winnerPages.length, pageIntervalMs]);

    const visibleWinners = winnerPages[winnerPageIdx] ?? [];
    const leftTableWinners = visibleWinners.slice(0, WINNER_ROWS_PER_TABLE);
    const rightTableWinners = visibleWinners.slice(WINNER_ROWS_PER_TABLE, WINNER_ROWS_PER_PAGE);
    const pageStartRank = winnerPageIdx * WINNER_ROWS_PER_PAGE;

    const renderWinnerRows = (rows: WinnerHistoryRow[], emptyMessage: string) => {
      if (rows.length === 0) {
        return (
          <tr>
            <td colSpan={5} className="pwo-empty-cell">
              {emptyMessage}
            </td>
          </tr>
        );
      }
      return rows.map((row) => (
        <tr
          key={row.drawId}
          data-testid={`pwo-winner-row-${row.drawId}`}
          data-skipped={row.isSkipped ? 'true' : 'false'}
          className={`pwo-winner-row ${row.isGrand ? 'is-grand' : ''} ${
            row.isSkipped ? 'is-skipped' : ''
          }`.trim()}
        >
          <td className="wcol-no">{row.rowNumber}</td>
          <td className="wcol-bib">
            <span className="pwo-bib-code">{row.bibNumber}</span>
          </td>
          <td className="wcol-name" title={row.winnerName}>
            {row.winnerName}
          </td>
          <td className="wcol-prize" title={row.prizeName}>
            {row.prizeName}
          </td>
          <td className="wcol-tier">
            <span className={`pwo-tier-badge tier-${row.prizeTier}`}>
              {row.categoryLabel}
            </span>
          </td>
        </tr>
      ));
    };

    return (
      <section
        className={`scene-brand-welcome scene-prize-winner-overview ${className}`.trim()}
        data-testid="prize-winner-overview-page"
        data-page-id={PAGE_3_PRIZE_WINNER_OVERVIEW}
        aria-label="Daftar Pemenang dan Sisa Hadiah BCA x CitraLand Marathon 2026"
      >
        {/* Official Background: BG_New.jpeg (contains CitraLand top-left, BCA top-right, and sponsor footer) */}
        <div className="brand-welcome-bg" aria-hidden="true">
          <img
            src="/assets/brand-welcome/BG_New.jpeg"
            alt=""
            className="brand-welcome-bg-image"
            draggable={false}
          />
        </div>

        {/* Top Header Spacer preserving CitraLand (left) and BCA (right) from BG_New.jpeg without duplicating logos */}
        <header className="brand-welcome-header pwo-top-header-spacer" data-testid="pwo-brand-header">
          <div className="pwo-header-meta">
            <img
              src="/assets/brand-welcome/TITLE.png"
              alt="BCA CitraLand Marathon 2026"
              className="todays-prizes-header-title-lockup"
              draggable={false}
            />
          </div>
        </header>

        {/* Full-Width Dual-Table DAFTAR PEMENANG Layout (25 Left + 25 Right = 50 Winners) */}
        <div className="pwo-body" data-testid="pwo-body">
          <section
            className="pwo-section pwo-winners-section"
            data-testid="pwo-winners-section"
          >
            <div className="pwo-section-header">
              <div className="pwo-section-title-group">
                <div>
                  <h1 className="pwo-section-title" data-testid="pwo-winners-title">
                    DAFTAR PEMENANG
                  </h1>
                  <p className="pwo-section-subtitle">
                    Pengumuman resmi pemenang undian BCA x CitraLand Marathon 2026
                  </p>
                </div>
              </div>

              <div className="pwo-header-badges">
                <span className="pwo-count-pill" data-testid="pwo-winner-total-count">
                  {winnerRows.length} Pemenang Tercatat
                </span>
                {winnerPages.length > 1 && (
                  <span className="pwo-page-pill" data-testid="pwo-winners-pagination">
                    Halaman {winnerPageIdx + 1} / {winnerPages.length}
                  </span>
                )}
              </div>
            </div>

            <div className="pwo-dual-tables-grid" data-testid="pwo-dual-tables-grid">
              {/* LEFT TABLE: Winners 1..25 (or pageStartRank+1 .. pageStartRank+25) */}
              <div className="pwo-subtable-card">
                <table className="pwo-table pwo-winners-table" data-testid="pwo-winners-table">
                  <thead>
                    <tr>
                      <th className="wcol-no">No.</th>
                      <th className="wcol-bib">No. BIB</th>
                      <th className="wcol-name">Nama Pemenang</th>
                      <th className="wcol-prize">Hadiah</th>
                      <th className="wcol-tier">Kategori</th>
                    </tr>
                  </thead>
                  <AnimatePresence mode="wait" initial={false}>
                    <motion.tbody
                      key={`winners-left-page-${winnerPageIdx}`}
                      initial={{ opacity: 0, y: 4 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: -4 }}
                      transition={{ duration: 0.26, ease: [0.16, 1, 0.3, 1] }}
                    >
                      {renderWinnerRows(
                        leftTableWinners,
                        'Belum ada pemenang yang terpilih pada sesi undian saat ini.'
                      )}
                    </motion.tbody>
                  </AnimatePresence>
                </table>
              </div>

              {/* RIGHT TABLE: Winners 26..50 (or pageStartRank+26 .. pageStartRank+50) */}
              <div className="pwo-subtable-card">
                <table className="pwo-table pwo-winners-table" data-testid="pwo-winners-table-right">
                  <thead>
                    <tr>
                      <th className="wcol-no">No.</th>
                      <th className="wcol-bib">No. BIB</th>
                      <th className="wcol-name">Nama Pemenang</th>
                      <th className="wcol-prize">Hadiah</th>
                      <th className="wcol-tier">Kategori</th>
                    </tr>
                  </thead>
                  <AnimatePresence mode="wait" initial={false}>
                    <motion.tbody
                      key={`winners-right-page-${winnerPageIdx}`}
                      initial={{ opacity: 0, y: 4 }}
                      animate={{ opacity: 1, y: 0 }}
                      exit={{ opacity: 0, y: -4 }}
                      transition={{ duration: 0.26, ease: [0.16, 1, 0.3, 1] }}
                    >
                      {renderWinnerRows(
                        rightTableWinners,
                        `Menunggu pemenang urutan #${pageStartRank + WINNER_ROWS_PER_TABLE + 1} – #${
                          pageStartRank + WINNER_ROWS_PER_PAGE
                        }.`
                      )}
                    </motion.tbody>
                  </AnimatePresence>
                </table>
              </div>
            </div>
          </section>
        </div>
      </section>
    );
  }
);

PrizeWinnerOverviewPage.displayName = 'PrizeWinnerOverviewPage';
