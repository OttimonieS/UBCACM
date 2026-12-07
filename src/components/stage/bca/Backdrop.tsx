import React, { memo } from 'react';
import { ArenaCanvas } from './ArenaCanvas';
import { STAGE_BG_8K, STAGE_BG_FHD, useIsEmbeddedPreview } from './stageBrandAssets';
import type { RenderingQuality } from '@/types';

export interface BackdropProps {
  phase: string;
  enableAtmosphericParticles?: boolean;
  renderingQuality?: RenderingQuality;
}

export const Backdrop: React.FC<BackdropProps> = ({
  phase,
  enableAtmosphericParticles = true,
  renderingQuality = 'balanced',
}) => {
  const isEmbedded = useIsEmbeddedPreview();
  return (
    <div
      className={`backdrop backdrop-${phase}`}
      aria-hidden="true"
      data-testid="arena-background"
    >
      <img
        src={isEmbedded ? STAGE_BG_FHD : STAGE_BG_8K}
        alt=""
        decoding={isEmbedded ? 'async' : undefined}
        className="brand-welcome-bg-image"
        draggable={false}
      />
      <div className="bd-atmosphere" />
      <ArenaCanvas
        phase={phase}
        enableAtmosphericParticles={enableAtmosphericParticles}
        renderingQuality={renderingQuality}
      />
      <div className="bd-spot" />
    </div>
  );
};

export default memo(Backdrop);
