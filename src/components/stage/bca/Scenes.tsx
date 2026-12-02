import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { Check, Sparkles } from 'lucide-react';
import PrizeIcon from './PrizeIcon';
import KineticNumber from './KineticNumber';
import { FinalCeremonyBackground, FinalCeremonyHeader } from './FinalCeremonyTheme';
import type { Prize, DrawRecord } from '@/types';

const ease = [0.16, 1, 0.3, 1] as const;
const rise = (delay = 0) => ({
  initial: { opacity: 0, y: 40 },
  animate: { opacity: 1, y: 0 },
  transition: { duration: 0.9, delay, ease },
});

export interface PrizePhotoProps {
  prize: Prize & { photo?: string; tier?: string; value?: string };
}

export const PrizePhoto: React.FC<PrizePhotoProps> = ({ prize }) => {
  const isGrand = prize.prize_tier === 'grand';
  const tierName = isGrand ? 'GRAND PRIZE' : (prize.tier || prize.prize_tier || 'TIER').toUpperCase();

  return (
    <motion.div
      className={`prize-photo ${prize.photo ? 'has-photo' : 'is-blank'} ${isGrand ? 'grand' : ''}`}
      data-testid="prize-photo"
      initial={{ opacity: 0, scale: 0.85, rotate: -3 }}
      animate={{ opacity: 1, scale: 1, rotate: -1.5 }}
      transition={{ duration: 1.1, ease }}
    >
      {prize.photo ? (
        <img src={prize.photo} alt={prize.name} />
      ) : (
        <div className="photo-blank" data-testid="prize-photo-blank">
          <PrizeIcon prize={prize} size={64} strokeWidth={1} />
          <span>PRIZE PHOTO</span>
        </div>
      )}
      <span className="photo-tag">{tierName}</span>
      <i className="corner tl" />
      <i className="corner tr" />
      <i className="corner bl" />
      <i className="corner br" />
    </motion.div>
  );
};

export interface PrizeIntroStateProps {
  prize: Prize;
  tierIndex: number;
  totalTiers?: number;
  remaining: number;
  drawIndex?: number;
  totalDraws?: number;
}

export const PrizeIntroState: React.FC<PrizeIntroStateProps> = ({
  prize,
  tierIndex,
  totalTiers = 4,
  remaining,
  drawIndex = 0,
  totalDraws,
}) => {
  const isGrand = prize.prize_tier === 'grand';
  const effectiveTotalDraws = totalDraws ?? prize.quantity;
  const currentDraw = drawIndex + 1;

  return (
    <section
      className={`scene-intro ${isGrand ? 'grand' : ''}`}
      data-testid="prize-introduction-state"
    >
      <PrizePhoto prize={prize} />

      <div className="intro-copy">
        <motion.p className="eyebrow" {...rise(0.2)}>
          PRIZE {tierIndex + 1} OF {totalTiers} ·{' '}
          {isGrand ? 'THE FINAL DRAW' : `DRAW ${currentDraw} OF ${effectiveTotalDraws}`}
        </motion.p>
        <motion.h2 data-testid="prize-name" {...rise(0.3)}>
          {prize.name}
        </motion.h2>
        <motion.p className="intro-desc" {...rise(0.45)}>
          {prize.description || 'Exclusive runner distinction awarded by BCA and CitraLand.'}
        </motion.p>
        <motion.div className="intro-stats" {...rise(0.6)}>
          <div>
            <span>THIS DRAW</span>
            <strong data-testid="prize-draw-number">
              {currentDraw}
              <small>/{effectiveTotalDraws}</small>
            </strong>
          </div>
          <div>
            <span>PRIZE VALUE</span>
            <strong>{isGrand ? 'GRAND EDITION' : 'CHAMPIONSHIP'}</strong>
          </div>
          <div>
            <span>ELIGIBLE RUNNERS</span>
            <strong>
              <KineticNumber value={remaining} />
            </strong>
          </div>
          <div style={{ display: 'none' }}>
            {/* Kept for testid backwards compatibility */}
            <strong data-testid="prize-winner-count">{prize.quantity}</strong>
          </div>
        </motion.div>
      </div>
    </section>
  );
};

export interface CountdownStateProps {
  prize: Prize;
  initialCount?: number;
  drawLabel?: string;
  drawIndex?: number;
  totalDraws?: number;
  onFinished?: () => void;
}

export const CountdownState: React.FC<CountdownStateProps> = ({
  prize,
  initialCount = 3,
  drawLabel,
  drawIndex = 0,
  totalDraws,
  onFinished,
}) => {
  const [n, setN] = useState(initialCount);
  const effectiveTotalDraws = totalDraws ?? prize.quantity;
  const label =
    drawLabel ||
    (prize.prize_tier === 'grand'
      ? 'THE GRAND DRAW'
      : `DRAW ${drawIndex + 1} OF ${effectiveTotalDraws}`);

  useEffect(() => {
    const id = window.setInterval(() => {
      setN((v) => {
        if (v <= 1) {
          window.clearInterval(id);
          if (onFinished) onFinished();
          return 1;
        }
        return v - 1;
      });
    }, 950);

    return () => window.clearInterval(id);
  }, [onFinished]);

  return (
    <section className="scene-countdown" data-testid="countdown-state">
      <p className="eyebrow">
        {label} · {prize.name.toUpperCase()}
      </p>
      <div className="count-wrap">
        <svg className="count-ring" viewBox="0 0 200 200">
          <circle cx="100" cy="100" r="92" />
          <circle key={n} className="sweep" cx="100" cy="100" r="92" />
        </svg>

        <AnimatePresence mode="popLayout">
          <motion.div
            key={n}
            className={`countdown-number ${n === 1 ? 'is-one' : ''}`}
            data-digit={n}
            data-testid="countdown-number"
            initial={{ opacity: 0, scale: 1.6, filter: 'blur(12px)' }}
            animate={{ opacity: 1, scale: 1, filter: 'blur(0px)' }}
            exit={{ opacity: 0, scale: 0.6 }}
            transition={{ duration: 0.55, ease: [0.16, 1, 0.3, 1] }}
          >
            {n}
          </motion.div>
        </AnimatePresence>
      </div>
      <p className="count-caption">ON YOUR MARKS</p>
    </section>
  );
};

export interface NextDrawStateProps {
  done: Prize;
  upcoming: Prize;
  winner?: { bib?: string; name?: string } | null;
  upcomingDraw?: number;
  doneCount?: number;
}

export const NextDrawState: React.FC<NextDrawStateProps> = ({
  done,
  upcoming,
  winner,
  upcomingDraw = 1,
  doneCount = 1,
}) => {
  const isGrand = upcoming.prize_tier === 'grand';
  const sameTier = upcoming.id === done.id;

  return (
    <section className="scene-next" data-testid="next-draw-state">
      <motion.div className="next-done" {...rise(0)}>
        <span className="check">
          <Check size={22} />
        </span>
        {done.name.toUpperCase()} ·{' '}
        {winner ? `BIB ${winner.bib} ${winner.name}` : `${doneCount} WINNER`}{' '}
        CONFIRMED
      </motion.div>
      <motion.p className="eyebrow" {...rise(0.15)}>
        {isGrand
          ? "AND NOW, THE MOMENT YOU'VE BEEN WAITING FOR"
          : sameTier
          ? `NEXT DRAW · ${upcomingDraw} OF ${upcoming.quantity}`
          : 'NEXT PRIZE'}
      </motion.p>
      <motion.h2
        data-testid="next-prize-name"
        initial={{ opacity: 0, letterSpacing: '0.2em' }}
        animate={{ opacity: 1, letterSpacing: '-0.03em' }}
        transition={{ duration: 1.2, delay: 0.25, ease }}
      >
        {upcoming.name}
      </motion.h2>
      <motion.div className="next-meta" {...rise(0.5)}>
        <PrizeIcon prize={upcoming} size={30} />
        {isGrand ? 'GRAND PRIZE' : upcoming.prize_tier.toUpperCase()} · DRAW{' '}
        {upcomingDraw} OF {upcoming.quantity}
      </motion.div>
      <motion.div
        className="next-bar"
        initial={{ scaleX: 0 }}
        animate={{ scaleX: 1 }}
        transition={{ duration: 1.6, delay: 0.3, ease }}
      />
    </section>
  );
};

export interface FinalStateProps {
  prizes: Prize[];
  allWinners: DrawRecord[];
  showStandaloneTheme?: boolean;
}

export const FinalState: React.FC<FinalStateProps> = ({
  prizes,
  allWinners,
  showStandaloneTheme = false,
}) => {
  const reversedPrizes = [...prizes].reverse();

  return (
    <section
      className="scene-final"
      data-testid="final-ceremony-state"
      data-final-theme="championship-navy"
    >
      {showStandaloneTheme && (
        <>
          <FinalCeremonyBackground />
          <FinalCeremonyHeader />
        </>
      )}
      <motion.div
        className="fc-hero-block"
        initial={{ opacity: 0, y: 26 }}
        animate={{ opacity: 1, y: 0 }}
        transition={{ duration: 0.72, ease }}
      >
        <motion.p className="eyebrow" {...rise(0.05)}>
          <Sparkles size={14} /> FINAL CEREMONY · BCA × CITRALAND MARATHON 2026
        </motion.p>
        <motion.h2 {...rise(0.12)}>
          Congratulations, <em>champions.</em>
        </motion.h2>
        <motion.div
          className="fc-hero-rule"
          initial={{ scaleX: 0, opacity: 0 }}
          animate={{ scaleX: 1, opacity: 1 }}
          transition={{ duration: 0.85, delay: 0.22, ease }}
          aria-hidden="true"
        />
      </motion.div>
      <div className="final-grid">
        {reversedPrizes.map((p, i) => {
          const isGrand = p.prize_tier === 'grand';
          const tierWinners = allWinners.filter(
            (w) => w.prize_id === p.id && w.call_status !== 'skipped'
          );
          const tierLabel = isGrand
            ? 'GRAND PRIZE'
            : `TIER ${String(prizes.length - i).padStart(2, '0')}`;

          return (
            <motion.div
              key={p.id}
              className={`final-col glass ${isGrand ? 'grand' : ''}`}
              data-testid={`final-tier-${p.id}`}
              initial={{ opacity: 0, y: 48, scale: 0.96 }}
              animate={{ opacity: 1, y: 0, scale: 1 }}
              transition={{ delay: 0.28 + i * 0.11, duration: 0.78, ease }}
            >
              <div className="final-head">
                <PrizeIcon prize={p} size={24} />
                <div>
                  <small>{tierLabel}</small>
                  {p.name}
                </div>
              </div>
              <ul>
                {tierWinners.length > 0 ? (
                  tierWinners.map((w) => (
                    <li key={w.id}>
                      <b>{w.bib_number_snapshot}</b>
                      <span>{w.participant_name_snapshot}</span>
                    </li>
                  ))
                ) : (
                  <li className="text-gray-400 text-sm py-4 italic">No confirmed records</li>
                )}
              </ul>
            </motion.div>
          );
        })}
      </div>
      <motion.p className="final-thanks" {...rise(0.88)}>
        THANK YOU FOR RUNNING WITH BCA × CITRALAND · SEE YOU AT THE START LINE
      </motion.p>
    </section>
  );
};
