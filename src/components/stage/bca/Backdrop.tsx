import React, { memo } from 'react';
import { ArenaCanvas } from './ArenaCanvas';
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
  return (
    <div
      className={`backdrop backdrop-${phase}`}
      aria-hidden="true"
      data-testid="arena-background"
    >
      <img
        src="/assets/brand-welcome/BG_New.jpeg"
        alt=""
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
