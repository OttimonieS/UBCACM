import React, { memo } from 'react';
import { motion } from 'framer-motion';
import type { DrawAnimationSettings, Prize } from '@/types';
import { PrizeOrbit } from './PrizeOrbit';
import { STAGE_BG_8K, STAGE_BG_FHD, useIsEmbeddedPreview } from './stageBrandAssets';

export interface TodaysPrizesStateProps {
  prizes: Prize[];
  animationSettings?: DrawAnimationSettings;
  stageScale?: number;
  previewGrandNonce?: number;
  isPaused?: boolean;
  emptyMessage?: string;
}

const ease = [0.16, 1, 0.3, 1] as const;

export const TodaysPrizesState: React.FC<TodaysPrizesStateProps> = memo(
  ({
    prizes,
    animationSettings,
    stageScale = 1,
    previewGrandNonce = 0,
    isPaused = false,
    emptyMessage,
  }) => {
    const isEmbedded = useIsEmbeddedPreview();
    return (
      <section
        className="scene-brand-welcome scene-todays-prizes"
        data-testid="todays-prizes-state"
        aria-label="BCA x CitraLand Marathon 2026 Today's Prizes Showcase"
      >
        {/* Official Background (contains CitraLand top-left, BCA top-right, and sponsor footer) */}
        <div className="brand-welcome-bg" aria-hidden="true">
          <img
            src={isEmbedded ? STAGE_BG_FHD : STAGE_BG_8K}
            alt=""
            decoding={isEmbedded ? 'async' : undefined}
            className="brand-welcome-bg-image"
            draggable={false}
          />
        </div>

        {/* Centered Today's Prizes Header aligned with official brand typography */}
        <motion.div
          className="todays-prizes-header"
          initial={{ opacity: 0, y: -18 }}
          animate={{ opacity: 1, y: 0 }}
          transition={{ duration: 0.75, delay: 0.08, ease }}
        >
          <p className="todays-prizes-eyebrow" data-testid="todays-prizes-eyebrow">
            OFFICIAL PODIUM AWARDS &amp; FINISHER PRIZES
          </p>
          <h1 className="todays-prizes-title" data-testid="todays-prizes-title">
            TODAY&apos;S PRIZES
          </h1>
          <span className="todays-prizes-title-rule" aria-hidden="true" />
        </motion.div>

        {/* Fullscreen 3D Overlapping Prize Deck (Center Hero + Left/Right Flanking) */}
        <motion.div
          className="todays-prizes-deck-container"
          initial={{ opacity: 0, scale: 0.97 }}
          animate={{ opacity: 1, scale: 1 }}
          transition={{ duration: 0.85, delay: 0.16, ease }}
        >
          <PrizeOrbit
            prizes={prizes}
            animationSettings={animationSettings}
            stageScale={stageScale}
            arenaWidth={1400}
            arenaHeight={720}
            className="prize-orbit-fullscreen"
            previewGrandNonce={previewGrandNonce}
            isPaused={isPaused}
            emptyMessage={emptyMessage}
          />
        </motion.div>
      </section>
    );
  }
);

TodaysPrizesState.displayName = 'TodaysPrizesState';

export default TodaysPrizesState;
