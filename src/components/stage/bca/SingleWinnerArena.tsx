import React, { useEffect, useState, useMemo } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import { BadgeCheck, Sparkles, Trophy } from 'lucide-react';
import { burst } from './celebrate';
import PrizeIcon from './PrizeIcon';
import FloatingBibSwarm from './FloatingBibSwarm';
import MysteryVaultBox from './MysteryVaultBox';
import SlotMachineReels from './SlotMachineReels';
import PrizePhotoCard from './PrizePhotoCard';
import type { Prize } from '@/types';

export interface SingleWinnerItem {
  id: string;
  bib: string;
  name: string;
  category: string;
}

export interface SingleWinnerArenaProps {
  mode: 'prep' | 'drawing' | 'reveal' | 'confirm';
  prize: Prize;
  winner: SingleWinnerItem | null;
  drawIndex?: number;
  totalDraws?: number;
  eligibleCount: number;
  sampleBibs?: string[];
}

type DrawChoreographyPhase = 'prep' | 'swarm' | 'ingest' | 'rattle' | 'open_slot' | 'reveal';

export const SingleWinnerArena: React.FC<SingleWinnerArenaProps> = ({
  mode,
  prize,
  winner,
  eligibleCount,
  sampleBibs = [],
}) => {
  const isGrand = prize.prize_tier === 'grand';

  // Internal choreography state machine for the cinematic draw
  const [phase, setPhase] = useState<DrawChoreographyPhase>(() => {
    if (mode === 'reveal' || mode === 'confirm') return 'reveal';
    if (mode === 'drawing') return 'swarm';
    return 'prep';
  });

  // Winning bib resolution - strictly 1 winner per draw
  const targetBib = useMemo(() => {
    if (winner && winner.bib) return winner.bib;
    if (sampleBibs && sampleBibs.length > 0) return sampleBibs[0];
    return '0381';
  }, [winner, sampleBibs]);

  // Master choreography effect
  useEffect(() => {
    if (mode === 'reveal' || mode === 'confirm') {
      setPhase('reveal');
      if (mode === 'reveal') {
        burst(isGrand);
      }
      return undefined;
    }

    if (mode === 'prep') {
      setPhase('prep');
      return undefined;
    }

    // mode === 'drawing' -> Execute the master cinematic draw progression
    setPhase('swarm');

    // Stage 1 -> Stage 2: Swarm to Ingestion into the box (at 1500ms)
    const t1 = window.setTimeout(() => {
      setPhase('ingest');
    }, 1500);

    // Stage 2 -> Stage 3: Ingestion to Box Rattle / Anticipation ("Box want to open") (at 3000ms)
    const t2 = window.setTimeout(() => {
      setPhase('rattle');
    }, 3000);

    // Stage 3 -> Stage 4: Box bursts open & Slot Machine Reel spin begins (at 4200ms)
    const t3 = window.setTimeout(() => {
      setPhase('open_slot');
    }, 4200);

    // Stage 4 -> Stage 5: Final Reel Lock and Winner Fanfare Reveal (at 6500ms)
    const t4 = window.setTimeout(() => {
      setPhase('reveal');
      burst(isGrand);
    }, 6500);

    return () => {
      window.clearTimeout(t1);
      window.clearTimeout(t2);
      window.clearTimeout(t3);
      window.clearTimeout(t4);
    };
  }, [mode, isGrand]);

  // Determine container testid for test compliance
  const containerTestId =
    mode === 'drawing'
      ? 'grand-draw-state'
      : mode === 'reveal'
      ? 'winner-reveal-state'
      : mode === 'confirm'
      ? 'winner-confirmation-state'
      : 'draw-preparation-state';

  const isBoxOpen = phase === 'open_slot' || phase === 'reveal';
  const isBoxRattling = phase === 'rattle';
  const isIngesting = phase === 'ingest';
  const isSlotSpinning = phase === 'open_slot';
  const isSlotLocked = phase === 'reveal';

  return (
    <section
      className={`single-winner-stage mode-${mode} stage-phase-${phase} ${isGrand ? 'is-grand' : ''}`}
      data-testid={containerTestId}
    >
      {/* Top Meta Bar */}
      <div className="single-stage-top">
        <div className="single-prize-tag">
          <span className="single-prize-icon">
            <PrizeIcon name={prize.animation_style || prize.name} size={28} />
          </span>
          <div>
            <span className="single-prize-eyebrow">CURRENT PRIZE</span>
            <h3 data-testid="board-prize-name">{prize.name}</h3>
          </div>
        </div>

        <div className="single-eligible-tag">
          <span className="eligible-label">ELIGIBLE CANDIDATES</span>
          <span className="eligible-value">
            <strong>{eligibleCount.toLocaleString('en-US')}</strong> BIBS
          </span>
        </div>
      </div>

      {/* Main Dramatic Visual Arena */}
      <div className="single-arena-core">
        {/* Floating Bib Cards Swarm in 3D Space */}
        <FloatingBibSwarm
          sampleBibs={sampleBibs}
          phase={
            phase === 'prep'
              ? 'idle'
              : phase === 'swarm'
              ? 'swarm'
              : phase === 'ingest'
              ? 'ingest'
              : 'hidden'
          }
        />

        {/* Focused Volumetric Spotlight Beam on Reveal / Confirm */}
        {isSlotLocked && (
          <motion.div
            className="hero-spotlight-beam"
            initial={{ opacity: 0, scaleY: 0 }}
            animate={{ opacity: 1, scaleY: 1 }}
            transition={{ duration: 0.8, ease: [0.16, 1, 0.3, 1] }}
          />
        )}

        {/* Dynamic Horizon Light Ring in Tunnel */}
        <div className="tunnel-horizon-ring" />

        {/* Dual Layout: Left Prize Photo Showcase Card + Center Grand Prize Box & Slot Machine */}
        <div className="arena-split-layout">
          {/* Left Column: Official Prize Photo Card (Blank photo frame per user request) */}
          <div className="arena-prize-column">
            <PrizePhotoCard prize={prize} />
          </div>

          {/* Right/Center Column: Grand Prize Box & Slot Machine Drum */}
          <div className="arena-box-column">
            <div
              className={`single-hero-card cinematic-vault-card ${mode} ${isSlotLocked ? 'locked' : 'rolling'}`}
              data-testid="winner-slot-1"
            >
              {/* Header Tag */}
              <div className="hero-card-header">
                {phase === 'prep' && (
                  <span className="prep-badge">
                    <i className="pulse-dot-cyan" /> READY TO DRAW 1 WINNER
                  </span>
                )}
                {(phase === 'swarm' || phase === 'ingest') && (
                  <span className="rolling-badge">
                    <i className="pulse-dot-gold" /> POOL INGESTION · SELECTING 1 WINNER
                  </span>
                )}
                {phase === 'rattle' && (
                  <span className="rolling-badge highlight-gold">
                    <i className="pulse-dot-gold" /> GRAND PRIZE BOX UNLOCKING...
                  </span>
                )}
                {phase === 'open_slot' && (
                  <span className="rolling-badge highlight-cyan">
                    <i className="pulse-dot-cyan" /> LIVE SLOT DRUM REEL RANDOMIZATION
                  </span>
                )}
                {phase === 'reveal' && (
                  <motion.span
                    className="winner-badge"
                    initial={{ opacity: 0, y: -10 }}
                    animate={{ opacity: 1, y: 0 }}
                    transition={{ duration: 0.5 }}
                  >
                    <Trophy size={16} /> 1 OFFICIAL WINNER
                  </motion.span>
                )}
              </div>

              {/* Grand Prize Box with Slot Machine Inside */}
              <div className="hero-bib-container" data-testid="winner-slot-1-bib">
                <MysteryVaultBox
                  isOpen={isBoxOpen}
                  isRattling={isBoxRattling}
                  isIngesting={isIngesting}
                  isLocked={isSlotLocked}
                  isGrand={isGrand}
                >
                  <SlotMachineReels
                    targetBib={targetBib}
                    isSpinning={isSlotSpinning}
                    isLocked={isSlotLocked}
                  />
                </MysteryVaultBox>
              </div>

              {/* Participant Details Revealed Underneath */}
              <div className="hero-winner-details">
                <AnimatePresence>
                  {isSlotLocked && winner && (
                    <motion.div
                      className="winner-identity"
                      initial={{ opacity: 0, y: 24 }}
                      animate={{ opacity: 1, y: 0 }}
                      transition={{ duration: 0.6, delay: 0.25, ease: [0.16, 1, 0.3, 1] }}
                    >
                      <h2
                        className="hero-winner-name"
                        data-testid="winner-slot-1-name"
                      >
                        {winner.name}
                      </h2>
                      <div className="hero-winner-meta">
                        <span
                          className="hero-category-pill"
                          data-testid="winner-slot-1-category"
                        >
                          {winner.category || 'FULL MARATHON'}
                        </span>
                        <span className="hero-congrats">
                          <Sparkles size={16} /> CONGRATULATIONS!
                        </span>
                      </div>
                    </motion.div>
                  )}
                </AnimatePresence>
              </div>

              {/* Confirmation Banner */}
              {mode === 'confirm' && (
                <motion.div
                  className="hero-confirmed-stamp"
                  initial={{ opacity: 0, scale: 1.5, y: 10 }}
                  animate={{ opacity: 1, scale: 1, y: 0 }}
                  transition={{ type: 'spring', stiffness: 400, damping: 22 }}
                >
                  <BadgeCheck size={22} /> WINNER CONFIRMED
                </motion.div>
              )}

              {/* Bottom Scanner Bar during drawing */}
              {(phase === 'swarm' || phase === 'ingest' || phase === 'rattle' || phase === 'open_slot') && (
                <div className="hero-scanner-line" />
              )}

              {/* Luminous Sheen sweep */}
              <div className="hero-card-sheen" />
            </div>
          </div>
        </div>
      </div>
    </section>
  );
};

export default SingleWinnerArena;
