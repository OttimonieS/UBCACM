import React from 'react';
import { STAGE_BG_8K, STAGE_BG_FHD } from '@/components/stage/bca/stageBrandAssets';

export interface StageBrandBackdropProps {
  /** 'fixed' spans the viewport behind scrollable pages; 'absolute' fills a positioned parent. */
  position?: 'fixed' | 'absolute';
  /** Opacity of the background layer (defaults to 1 for full visual fidelity). */
  photoOpacity?: number;
  /** 'backstage' uses lightweight 1920x1080 FHD (~8 MB VRAM); 'stage' uses full 8K for full-screen displays. */
  variant?: 'backstage' | 'stage';
  className?: string;
}

/**
 * Shared Stage-identical background layer rendering the marathon brand backdrop
 * full-screen with preserved aspect ratio (object-fit: cover).
 */
export const StageBrandBackdrop: React.FC<StageBrandBackdropProps> = ({
  position = 'fixed',
  photoOpacity = 1,
  variant = 'backstage',
  className = '',
}) => {
  const src = variant === 'stage' ? STAGE_BG_8K : STAGE_BG_FHD;
  return (
    <div
      aria-hidden="true"
      className={`${position} inset-0 z-0 bg-[#002236] overflow-hidden pointer-events-none select-none ${className}`.trim()}
      data-testid="stage-brand-backdrop"
    >
      <img
        src={src}
        alt=""
        decoding="async"
        style={photoOpacity < 1 ? { opacity: photoOpacity } : undefined}
        className="absolute inset-0 w-full h-full object-cover object-center block"
        draggable={false}
      />
    </div>
  );
};

export interface StageBrandLogosProps {
  /** Logo height preset matching compact toolbars vs full headers/login cards. */
  size?: 'xs' | 'sm' | 'md' | 'lg';
  className?: string;
}

const SIZE_CLASSES: Record<
  NonNullable<StageBrandLogosProps['size']>,
  { wrap: string; bca: string; divider: string; citraland: string }
> = {
  xs: {
    wrap: 'gap-1.5',
    bca: 'h-5 w-auto',
    divider: 'w-px h-4',
    citraland: 'h-[18px] w-auto',
  },
  sm: {
    wrap: 'gap-2',
    bca: 'h-6 w-auto',
    divider: 'w-[1.5px] h-5',
    citraland: 'h-[22px] w-auto',
  },
  md: {
    wrap: 'gap-2.5',
    bca: 'h-8 w-auto',
    divider: 'w-[1.5px] h-7',
    citraland: 'h-[30px] w-auto',
  },
  lg: {
    wrap: 'gap-3',
    bca: 'h-10 w-auto',
    divider: 'w-[2px] h-8',
    citraland: 'h-9 w-auto',
  },
};

/**
 * Official BCA × CitraLand dual-brand logo lockup matching the Stage header.
 */
export const StageBrandLogos: React.FC<StageBrandLogosProps> = ({
  size = 'sm',
  className = '',
}) => {
  const s = SIZE_CLASSES[size];
  return (
    <div className={`inline-flex items-center shrink-0 ${s.wrap} ${className}`.trim()}>
      <img
        src="/assets/brand-welcome/Citraland_Logo.png"
        alt="CitraLand The Singapore of Surabaya"
        className={`${s.citraland} object-contain block shrink-0`}
        draggable={false}
      />
      <span
        aria-hidden="true"
        className={`${s.divider} bg-white/85 shrink-0`}
      />
      <img
        src="/assets/brand-welcome/BCA_Logo.png"
        alt="BCA"
        className={`${s.bca} object-contain block shrink-0`}
        draggable={false}
      />
    </div>
  );
};
