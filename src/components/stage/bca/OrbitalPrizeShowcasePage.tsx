import React, { memo, useCallback, useLayoutEffect, useRef, useState } from 'react';
import {
  DEFAULT_ANIMATION_SETTINGS,
  getTaglineDisplayLines,
} from '@/constants/animationSettings';
import {
  type DrawAnimationSettings,
  PAGE_2_ORBITAL_PRIZE_SHOWCASE,
  type Prize,
} from '@/types';
import { PrizeOrbit } from './PrizeOrbit';
import { STAGE_BG_8K, STAGE_BG_FHD, useIsEmbeddedPreview } from './stageBrandAssets';
import { formatPrizeTierLabel, usePrizeTiers } from '@/utils/prizeTierCatalog';

export const ORBITAL_SHOWCASE_ARENA_WIDTH = 1040;
export const ORBITAL_SHOWCASE_ARENA_HEIGHT = 760;

export interface OrbitalPrizeShowcasePageProps {
  /** Live prizes synchronized from CRM / SQLite */
  prizes: Prize[];
  /** Editable supporting description displayed beneath fixed TITLE.png */
  tagline?: string;
  /** Whether the supporting description is visible */
  showTagline?: boolean;
  /** Animation settings from CRM controlling orbital speed, spacing, depth & grand spotlight */
  animationSettings?: DrawAnimationSettings;
  /** Parent stage scale factor (reserved for consistent stage-level motion timing) */
  stageScale?: number;
  /** Nonce incremented by CRM to preview the Grand Prize spotlight pulse */
  previewGrandNonce?: number;
  /** Pause rotation when hidden behind an inactive slide or draw scene */
  isPaused?: boolean;
  /** Optional static fallback flag */
  staticFallback?: boolean;
  /** Optional prize tier filter active on the 3D Orbital Showcase */
  tierFilter?: string | null;
  /** Optional custom empty state message when filtered group has no active prizes */
  emptyMessage?: string;
  /** Optional class name override */
  className?: string;
}

/**
 * PAGE_2_ORBITAL_PRIZE_SHOWCASE
 *
 * Audience-facing split-composition projector welcome page combining:
 * - Identical header, logos, and composited background to PAGE_1_MARATHON_BRAND_WELCOME
 * - Left section: Fixed eyebrow, reduced-size fixed TITLE.png artwork, and configurable description
 * - Right section: Existing approved 3D <PrizeOrbit /> live-synced to CRM prize records
 */
export const OrbitalPrizeShowcasePage: React.FC<OrbitalPrizeShowcasePageProps> = memo(
  ({
    prizes,
    tagline,
    showTagline = true,
    animationSettings = DEFAULT_ANIMATION_SETTINGS,
    stageScale = 1,
    previewGrandNonce = 0,
    isPaused = false,
    staticFallback = false,
    tierFilter = null,
    emptyMessage,
    className = '',
  }) => {
    const taglineLines = getTaglineDisplayLines(tagline, showTagline);
    const isEmbedded = useIsEmbeddedPreview();
    const { tiers } = usePrizeTiers();
    const cleanTierFilter = tierFilter && tierFilter.trim().toLowerCase() !== 'all' ? tierFilter.trim() : null;
    const activeTierHeading = cleanTierFilter
      ? formatPrizeTierLabel(cleanTierFilter, tiers).toUpperCase()
      : null;
    const isGrandTierHeading = cleanTierFilter?.toLowerCase() === 'grand';
    const rightSlotRef = useRef<HTMLDivElement>(null);
    const [orbitScale, setOrbitScale] = useState(1);

    const updateScale = useCallback(() => {
      const slot = rightSlotRef.current;
      if (!slot) return;
      const rect = slot.getBoundingClientRect();
      // In scaled stage containers, measure layout offsetWidth/offsetHeight so CSS scale matches
      // the parent .stage local coordinate system without double-multiplying stageScale.
      const width = slot.clientWidth || rect.width;
      const height = slot.clientHeight || rect.height;
      if (width <= 0 || height <= 0) return;

      const nextScale = Math.min(
        width / ORBITAL_SHOWCASE_ARENA_WIDTH,
        height / ORBITAL_SHOWCASE_ARENA_HEIGHT,
        1.18
      );
      setOrbitScale((prev) => (Math.abs(prev - nextScale) > 0.004 ? nextScale : prev));
    }, []);

    useLayoutEffect(() => {
      updateScale();
      const slot = rightSlotRef.current;
      if (!slot || typeof ResizeObserver === 'undefined') return;
      const observer = new ResizeObserver(() => updateScale());
      observer.observe(slot);
      return () => observer.disconnect();
    }, [updateScale]);

    return (
      <section
        className={`scene-brand-welcome scene-orbital-prize-showcase ${className}`.trim()}
        data-testid="orbital-prize-showcase-page"
        data-page-id={PAGE_2_ORBITAL_PRIZE_SHOWCASE}
        aria-label="BCA x CitraLand Marathon 2026 Orbital Prize Showcase"
      >
        {/* Full-screen background (contains CitraLand top-left, BCA top-right, and sponsor footer) */}
        <div className="brand-welcome-bg" aria-hidden="true">
          <img
            src={isEmbedded ? STAGE_BG_FHD : STAGE_BG_8K}
            alt=""
            decoding={isEmbedded ? 'async' : undefined}
            className="brand-welcome-bg-image"
            draggable={false}
          />
        </div>

        {/* Split Composition Body: Fixed Brand Identity (Left) + Live 3D Prize Orbit (Right) */}
        <div className="orbital-showcase-body" data-testid="orbital-showcase-body">
          <div className="orbital-showcase-left" data-testid="orbital-showcase-left">
            <img
              src="/assets/brand-welcome/TITLE.png"
              alt="BCA CitraLand Marathon 2026 - Grit, Growth, Glory"
              className="orbital-showcase-title-artwork"
              data-testid="orbital-showcase-title-artwork"
              draggable={false}
            />

            {taglineLines && (
              <p className="orbital-showcase-tagline" data-testid="orbital-showcase-tagline">
                {taglineLines.map((line, idx) => (
                  <React.Fragment key={idx}>
                    {idx > 0 && <br />}
                    <span>{line}</span>
                  </React.Fragment>
                ))}
              </p>
            )}
          </div>

          <div
            className={`orbital-showcase-right ${activeTierHeading ? 'has-tier-heading' : ''}`.trim()}
            data-testid="orbital-showcase-right"
          >
            {activeTierHeading && (
              <div
                className={`orbital-showcase-tier-heading ${isGrandTierHeading ? 'is-grand' : ''}`.trim()}
                data-testid="orbital-showcase-tier-heading"
              >
                <span className="orbital-tier-heading-rule" aria-hidden="true" />
                <h2 className="orbital-tier-heading-text">{activeTierHeading}</h2>
                <span className="orbital-tier-heading-rule" aria-hidden="true" />
              </div>
            )}

            <div ref={rightSlotRef} className="orbital-showcase-orbit-slot">
              <div
                className="orbital-showcase-orbit-scaler"
                style={{
                  width: `${ORBITAL_SHOWCASE_ARENA_WIDTH}px`,
                  height: `${ORBITAL_SHOWCASE_ARENA_HEIGHT}px`,
                  transform: `scale(${orbitScale})`,
                }}
              >
                <PrizeOrbit
                  prizes={prizes}
                  animationSettings={animationSettings}
                  stageScale={stageScale}
                  staticFallback={staticFallback}
                  previewGrandNonce={previewGrandNonce}
                  arenaWidth={ORBITAL_SHOWCASE_ARENA_WIDTH}
                  arenaHeight={ORBITAL_SHOWCASE_ARENA_HEIGHT}
                  className="prize-orbit-split"
                  isPaused={isPaused}
                  hideGrandLabel={Boolean(isGrandTierHeading)}
                  emptyMessage={emptyMessage}
                />
              </div>
            </div>
          </div>
        </div>
      </section>
    );
  }
);

OrbitalPrizeShowcasePage.displayName = 'OrbitalPrizeShowcasePage';

export default OrbitalPrizeShowcasePage;
