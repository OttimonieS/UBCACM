import React from 'react';
import PrizeIcon from '@/components/stage/bca/PrizeIcon';
import type { Prize } from '@/types';
import { computePrizeImageStyle } from '@/utils/imageAdjustments';

export interface PrizeVisualProps {
  prize: Prize;
  className?: string;
  iconSize?: number;
}

export const PrizeVisual: React.FC<PrizeVisualProps> = ({
  prize,
  className = '',
  iconSize = 44,
}) => {
  const isGrand = prize.prize_tier === 'grand';

  if (prize.image_path && prize.image_path.trim().length > 0) {
    const { containerStyle, imageStyle } = computePrizeImageStyle(prize.image_settings);
    return (
      <div
        className={`relative overflow-hidden bg-gradient-to-b from-[#0d223f] to-[#050e1c] border border-[#1f3048] flex items-center justify-center p-2.5 ${className}`}
        style={containerStyle}
      >
        <img
          src={prize.image_path}
          alt={prize.name}
          style={imageStyle}
          className="max-w-[92%] max-h-[92%] drop-shadow-[0_10px_20px_rgba(0,0,0,0.5)]"
          loading="lazy"
        />
      </div>
    );
  }

  return (
    <div
      className={`relative overflow-hidden flex flex-col items-center justify-center select-none ${
        isGrand
          ? 'bg-[#0b192c] border border-[#f5b942]/35 text-[#f5b942]'
          : 'bg-[#091525] border border-[#1e314a] text-[#25c6c0]'
      } ${className}`}
    >
      {/* Clean geometric grid lines */}
      <svg
        className="absolute inset-0 w-full h-full opacity-20 pointer-events-none"
        viewBox="0 0 320 180"
        preserveAspectRatio="none"
      >
        <line x1="0" y1="45" x2="320" y2="45" stroke="currentColor" strokeWidth="0.5" />
        <line x1="0" y1="135" x2="320" y2="135" stroke="currentColor" strokeWidth="0.5" />
        <line x1="80" y1="0" x2="80" y2="180" stroke="currentColor" strokeWidth="0.5" />
        <line x1="240" y1="0" x2="240" y2="180" stroke="currentColor" strokeWidth="0.5" />
        <circle cx="160" cy="90" r="56" fill="none" stroke="currentColor" strokeWidth="0.75" strokeDasharray="3 3" />
      </svg>

      <div className="relative z-10 flex flex-col items-center gap-2">
        <PrizeIcon name={prize.animation_style || prize.name} size={iconSize} strokeWidth={1.4} />
        <span className="font-mono text-[10px] tracking-[0.22em] uppercase text-[#89a0b7]">
          {isGrand ? 'GRAND PRIZE AWARD' : 'OFFICIAL MARATHON PRIZE'}
        </span>
      </div>
    </div>
  );
};
