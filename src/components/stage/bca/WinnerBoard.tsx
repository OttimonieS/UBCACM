import React, { useEffect, useState } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { BadgeCheck } from 'lucide-react';
import { burst } from './celebrate';
import PrizeIcon from './PrizeIcon';
import type { Prize } from '@/types';

export interface WinnerItem {
  id: string;
  bib: string;
  name: string;
  category: string;
  redrawn?: boolean;
}

export interface WinnerBoardProps {
  mode: 'draw' | 'reveal' | 'confirm';
  prize: Prize;
  winners: WinnerItem[];
  drawIndex?: number;
  totalEligibleCount?: number;
  sampleBibs?: string[];
}

const REDRAW_MS = 2400;
const DIGIT_GAP = 140;
const DIGIT_SETTLE = 950;
const SETTLE_ALL = 4 * DIGIT_GAP + DIGIT_SETTLE;

const landTimes = (n: number) => {
  const base = n === 1 ? 1200 : 500;
  const gap = n === 1 ? 0 : Math.min(600, 2800 / n);
  return Array.from({ length: n }, (_, i) => base + i * gap);
};

const sizeFor = (n: number) => (n === 1 ? 'xl' : n <= 3 ? 'l' : n <= 5 ? 'm' : 's');

const STRIP_ELEMENTS = Array.from({ length: 30 }, (_, i) => (
  <span key={i}>{i % 10}</span>
));

interface ReelProps {
  value: string;
  stop: boolean;
  delay: number;
  offset: number;
}

function Reel({ value, stop, delay, offset }: ReelProps) {
  const [stopped, setStopped] = useState(stop);

  useEffect(() => {
    if (!stop) {
      setStopped(false);
      return undefined;
    }
    if (stopped) return undefined;
    const t = window.setTimeout(() => {
      setStopped(true);
    }, delay);
    return () => window.clearTimeout(t);
  }, [stop, delay, stopped]);

  const num = Number(value);
  const digitValue = isNaN(num) ? 0 : num;

  return (
    <span className="reel">
      <span
        className={`reel-strip ${stopped ? 'stopped' : 'spinning'}`}
        style={
          stopped
            ? { transform: `translateY(-${(20 + digitValue) * 1.2}em)` }
            : { animationDelay: `-${offset}s` }
        }
      >
        {STRIP_ELEMENTS}
      </span>
    </span>
  );
}

interface SlotProps {
  winner: WinnerItem;
  index: number;
  mode: 'draw' | 'reveal' | 'confirm';
  landAt: number;
  label: string;
}

function Slot({ winner, index, mode, landAt, label }: SlotProps) {
  const initial = mode === 'confirm' && !winner.redrawn;
  const [stopping, setStopping] = useState(initial);
  const [landed, setLanded] = useState(initial);

  useEffect(() => {
    if (landed) return undefined;
    const timers: number[] = [];

    const stopAfter = (ms: number, onLand: () => void) => {
      timers.push(window.setTimeout(() => setStopping(true), ms));
      timers.push(
        window.setTimeout(() => {
          setLanded(true);
          onLand();
        }, ms + SETTLE_ALL)
      );
    };

    if (winner.redrawn) {
      stopAfter(REDRAW_MS, () => {
        burst(false);
      });
    } else if (mode === 'confirm') {
      setStopping(true);
      setLanded(true);
    } else if (mode === 'reveal') {
      stopAfter(landAt, () => {});
    }

    return () => {
      timers.forEach(window.clearTimeout);
    };
  }, [mode, landAt, winner.redrawn, landed]);

  const bibDigits = (winner.bib || '0000').split('');

  return (
    <motion.div
      className={`slot ${landed ? 'landed' : 'rolling'} ${
        mode === 'confirm' && landed ? 'confirmed' : ''
      }`}
      data-testid={`winner-slot-${index + 1}`}
      initial={{ opacity: 0, y: 60, scale: 0.6 }}
      animate={{ opacity: 1, y: 0, scale: 1 }}
      transition={{
        duration: 0.8,
        delay: winner.redrawn ? 0 : index * 0.06,
        ease: [0.16, 1, 0.3, 1],
      }}
    >
      <div className="slot-top">
        <span className="slot-index">{label}</span>
        {landed && (
          <span
            className="slot-cat"
            data-testid={`winner-slot-${index + 1}-category`}
          >
            {winner.category || 'FULL MARATHON'}
          </span>
        )}
      </div>

      <div className="slot-bib">
        <div className="reel-window" aria-hidden="true">
          {bibDigits.map((d, j) => (
            <Reel
              key={j}
              value={d}
              stop={stopping}
              delay={j * DIGIT_GAP}
              offset={(index * 5 + j) * 0.047}
            />
          ))}
          <i className="payline" />
        </div>
        <span className="sr-only" data-testid={`winner-slot-${index + 1}-bib`}>
          {landed ? winner.bib : ''}
        </span>
      </div>

      <div className="slot-name-wrap">
        <AnimatePresence>
          {landed && (
            <motion.div
              className="slot-name"
              data-testid={`winner-slot-${index + 1}-name`}
              initial={{ opacity: 0, y: 14 }}
              animate={{ opacity: 1, y: 0 }}
              transition={{ duration: 0.5, delay: 0.15 }}
            >
              {winner.name}
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {mode === 'confirm' && landed && (
        <motion.div
          className="slot-confirm"
          initial={{ opacity: 0, scale: 1.4 }}
          animate={{ opacity: 1, scale: 1 }}
        >
          <BadgeCheck size={18} /> CONFIRMED
        </motion.div>
      )}

      <div className="slot-sheen" />
    </motion.div>
  );
}

const HEADLINE: Record<'draw' | 'reveal' | 'confirm', string> = {
  draw: 'SPINNING THE REELS',
  reveal: 'AND THE BIB GOES TO',
  confirm: 'OFFICIAL WINNERS · CONGRATULATIONS',
};

export const WinnerBoard: React.FC<WinnerBoardProps> = ({
  mode,
  prize,
  winners,
  drawIndex = 0,
  totalEligibleCount = 4800,
}) => {
  const isGrand = prize.prize_tier === 'grand';
  const label = isGrand
    ? 'GRAND PRIZE WINNER'
    : `WINNER ${drawIndex + 1} OF ${prize.quantity}`;
  const times = landTimes(winners.length);
  const size = sizeFor(winners.length);
  const cols = winners.length <= 5 ? winners.length : Math.ceil(winners.length / 2);

  useEffect(() => {
    if (mode !== 'reveal') return undefined;
    const t = window.setTimeout(() => {
      burst(isGrand);
    }, times[times.length - 1] + SETTLE_ALL + 150);

    return () => window.clearTimeout(t);
  }, [mode, isGrand, times]);

  const testId =
    mode === 'draw'
      ? 'grand-draw-state'
      : mode === 'reveal'
      ? 'winner-reveal-state'
      : 'winner-confirmation-state';

  return (
    <section
      className={`scene-board mode-${mode} size-${size}`}
      data-testid={testId}
    >
      <div className="board-head">
        <span className="board-icon">
          <PrizeIcon name={prize.animation_style || prize.name} size={34} />
        </span>
        <div>
          <AnimatePresence mode="wait">
            <motion.p
              key={mode}
              className="eyebrow"
              initial={{ opacity: 0, y: 8 }}
              animate={{ opacity: 1, y: 0 }}
              exit={{ opacity: 0, y: -8 }}
            >
              {HEADLINE[mode]}
            </motion.p>
          </AnimatePresence>
          <h2 data-testid="board-prize-name">{prize.name}</h2>
        </div>
        <div className="board-count" data-testid="board-draw-count">
          <strong>{drawIndex + 1}</strong>
          <span>OF {prize.quantity}</span>
        </div>
      </div>

      <div
        className="slot-grid"
        style={{ '--cols': cols } as React.CSSProperties}
      >
        {winners.map((w, i) => (
          <Slot
            key={w.id || `winner-${i}`}
            winner={w}
            index={i}
            mode={mode}
            landAt={times[i]}
            label={label}
          />
        ))}
      </div>

      {mode === 'draw' && (
        <div className="draw-status" data-testid="draw-status">
          <i />
          SELECTING AT RANDOM FROM {totalEligibleCount.toLocaleString('en-US')} BIBS
        </div>
      )}
    </section>
  );
};

export default WinnerBoard;
