import React from 'react';
import ArenaCanvas from './ArenaCanvas';
import { STAGE_BG_8K, STAGE_BG_FHD, useIsEmbeddedPreview } from './stageBrandAssets';
import type { RenderingQuality } from '@/types';

export interface FinalCeremonyBackgroundProps {
  enableAtmosphericParticles?: boolean;
  renderingQuality?: RenderingQuality;
}

/**
 * Shared Final Ceremony Backdrop (Entrance & Destination Screen)
 * Deep navy championship stadium atmosphere with running track perspective lanes,
 * diagonal lighting beams, and radial spotlights — zero legacy event photo or old jpg backdrops.
 */
export const FinalCeremonyBackground: React.FC<FinalCeremonyBackgroundProps> = ({
  enableAtmosphericParticles = true,
  renderingQuality = 'high',
}) => {
  const isEmbedded = useIsEmbeddedPreview();
  return (
    <div
      className="fc-background"
      data-testid="final-ceremony-background"
      aria-hidden="true"
    >
      {/* Official background (contains CitraLand top-left, BCA top-right, and sponsor footer) */}
      <img
        src={isEmbedded ? STAGE_BG_FHD : STAGE_BG_8K}
        alt=""
        decoding={isEmbedded ? 'async' : undefined}
        className="brand-welcome-bg-image"
        draggable={false}
      />

      {/* Crisp Procedural Running Track Perspective & Volumetric Diagonal Beams */}
      <ArenaCanvas
        phase="FINAL_CELEBRATION"
        enableAtmosphericParticles={enableAtmosphericParticles}
        renderingQuality={renderingQuality}
      />

      {/* Elegant Diagonal Light Sweeps & Crown Spotlight */}
      <div className="fc-diagonal-beam fc-beam-blue" />
      <div className="fc-diagonal-beam fc-beam-teal" />
      <div className="fc-diagonal-beam fc-beam-gold" />
      <div className="fc-spot-crown" />
    </div>
  );
};

export interface FinalCeremonyHeaderProps {
  eventName?: string;
  eventYear?: string;
}

/**
 * Shared Final Ceremony Branding Header (Entrance & Destination Screen)
 * Avoids duplicating CitraLand & BCA logos already embedded in BG_New.jpeg.
 */
export const FinalCeremonyHeader: React.FC<FinalCeremonyHeaderProps> = () => {
  return (
    <header
      className="fc-header"
      data-testid="final-ceremony-header"
    >
      <div className="fc-header-brand" data-testid="final-ceremony-branding" />

      <div className="fc-header-right">
        <span className="fc-ceremony-pill">
          <i className="fc-ceremony-dot" aria-hidden="true" />
          FINAL CEREMONY · OFFICIAL WINNERS
        </span>
      </div>
    </header>
  );
};
