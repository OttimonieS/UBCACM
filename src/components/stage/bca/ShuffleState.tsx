import React, { useEffect, useMemo, useState } from 'react';
import { motion, type TargetAndTransition, type Transition } from 'framer-motion';
import { SHUFFLE_TIMING } from '@/constants/showConfig';
import type { Prize } from '@/types';

const ease = [0.16, 1, 0.3, 1] as const;

const LID: Record<string, TargetAndTransition> = {
  float: { y: -120, rotate: -7, opacity: 1 },
  gather: { y: -120, rotate: -7, opacity: 1 },
  shake: { y: 0, rotate: 0, opacity: 1 },
  open: { y: -520, rotate: -32, opacity: 0 },
};

const LID_TRANSITION: Record<string, Transition> = {
  shake: { type: 'spring', stiffness: 520, damping: 16 },
  open: { duration: 0.9, ease: [0.2, 0.8, 0.2, 1] },
};

const CAPTION: Record<string, string> = {
  float: 'EVERY BIB IS IN THE DRAW',
  gather: 'SEALING THE DRAW BOX',
  shake: 'THE BOX IS READY…',
  open: 'LET THE REELS DECIDE',
};

interface BibCardData {
  key: string;
  bib: string;
  category: string;
  x: number;
  y: number;
  r: number;
  s: number;
  d: number;
  order: number;
}

const CATEGORIES = ['FULL MARATHON', 'HALF MARATHON', '10K RUN', '5K FUN RUN'];

const makeCards = (count: number, sampleBibs: string[] = []): BibCardData[] => {
  return Array.from({ length: count }, (_, i) => {
    let bib = String((Math.random() * 9000 + 1000) | 0);
    if (sampleBibs.length > 0) {
      bib = sampleBibs[i % sampleBibs.length];
    }
    const category = CATEGORIES[i % CATEGORIES.length];
    const a = (i / count) * Math.PI * 2 + Math.random() * 0.25;
    const rr = 0.58 + Math.random() * 0.42;

    return {
      key: `card-${bib}-${i}`,
      bib,
      category,
      x: Math.cos(a) * 800 * rr,
      y: Math.sin(a) * 350 * rr,
      r: Math.random() * 36 - 18,
      s: 0.75 + Math.random() * 0.4,
      d: Math.random() * 5,
      order: Math.random(),
    };
  });
};

function BibCards({ cards, gathering }: { cards: BibCardData[]; gathering: boolean }) {
  return (
    <div className="shuffle-cards">
      {cards.map((c, i) => (
        <motion.div
          key={c.key}
          className="bib-card"
          initial={{ x: c.x * 0.2, y: c.y * 0.2, scale: 0, opacity: 0, rotate: 0 }}
          animate={
            gathering
              ? { x: 0, y: -40, scale: 0.12, opacity: [1, 1, 0], rotate: c.r * 4 }
              : { x: c.x, y: c.y, scale: c.s, opacity: 1, rotate: c.r }
          }
          transition={
            gathering
              ? { duration: 0.85, delay: c.order * 0.7, ease: [0.55, 0, 0.85, 0.35] }
              : { duration: 1.1, delay: i * 0.012, ease }
          }
        >
          <div className="bib-card-inner" style={{ animationDelay: `-${c.d}s` }}>
            <small>{c.category}</small>
            <b>{c.bib}</b>
          </div>
        </motion.div>
      ))}
    </div>
  );
}

function DrawBox({ step, grand }: { step: string; grand: boolean }) {
  return (
    <motion.div
      className={`draw-box ${grand ? 'grand-box' : ''}`}
      data-testid="draw-box"
      initial={{ scale: 0.4, opacity: 0, y: 80 }}
      animate={{ scale: grand && step === 'shake' ? 1.12 : 1, opacity: 1, y: 0 }}
      transition={{ duration: grand && step === 'shake' ? 3 : 1, ease }}
    >
      <div className="box-glow" />
      <div className="box-rays" />
      {grand && <div className="box-rays rays-2" />}
      <div className="box-shaker">
        <motion.div
          className="box-lid"
          animate={LID[step]}
          transition={LID_TRANSITION[step] || { duration: 0.8, ease }}
        >
          <span className="ribbon" />
          <span className="bow" />
        </motion.div>
        <div className="box-body">
          <span className="box-seam" />
          <span className="ribbon" />
          <div className="box-label">
            <small>BCA × CITRALAND</small>
            <b>{grand ? 'GRAND PRIZE' : 'GRAND DRAW'}</b>
          </div>
        </div>
      </div>
    </motion.div>
  );
}

export interface ShuffleStateProps {
  prize: Prize;
  remaining: number;
  drawLabel: string;
  sampleBibs?: string[];
  onComplete?: () => void;
}

export const ShuffleState: React.FC<ShuffleStateProps> = ({
  prize,
  remaining,
  drawLabel,
  sampleBibs = [],
  onComplete,
}) => {
  const [step, setStep] = useState<'float' | 'gather' | 'shake' | 'open'>('float');
  const isGrand = prize.prize_tier === 'grand';
  const cards = useMemo(() => makeCards(isGrand ? 84 : 56, sampleBibs), [isGrand, sampleBibs]);

  useEffect(() => {
    const t = SHUFFLE_TIMING[isGrand ? 'grand' : 'normal'];
    const timers = [
      window.setTimeout(() => setStep('gather'), t.gather),
      window.setTimeout(() => setStep('shake'), t.shake),
      window.setTimeout(() => setStep('open'), t.open),
      window.setTimeout(() => {
        if (onComplete) onComplete();
      }, t.end),
    ];

    return () => timers.forEach(window.clearTimeout);
  }, [isGrand, onComplete]);

  return (
    <section
      className={`scene-shuffle step-${step} ${isGrand ? 'grand' : ''}`}
      data-testid="shuffle-state"
      data-step={step}
    >
      <BibCards cards={cards} gathering={step !== 'float'} />
      <DrawBox step={step} grand={isGrand} />
      <div className="shuffle-flash" />
      <div className="shuffle-caption">
        <motion.p
          key={step}
          className="eyebrow"
          initial={{ opacity: 0, y: 10 }}
          animate={{ opacity: 1, y: 0 }}
          data-testid="shuffle-caption"
        >
          {isGrand && step === 'shake' ? 'THE GRAND PRIZE AWAITS…' : CAPTION[step]}
        </motion.p>
        <span>
          {remaining.toLocaleString('en-US')} BIBS · {drawLabel} · {prize.name.toUpperCase()}
        </span>
      </div>
    </section>
  );
};

export default ShuffleState;

