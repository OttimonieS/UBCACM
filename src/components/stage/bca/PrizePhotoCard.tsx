import React from 'react';
import { motion } from 'framer-motion';
import { Award, Camera, Sparkles, Trophy } from 'lucide-react';
import type { Prize } from '@/types';
import { computePrizeImageStyle } from '@/utils/imageAdjustments';

interface PrizePhotoCardProps {
  prize: Prize;
  className?: string;
}

export const PrizePhotoCard: React.FC<PrizePhotoCardProps> = ({ prize, className = '' }) => {
  const isGrand = prize.prize_tier === 'grand';
  const tierLabel = isGrand ? 'GRAND EDITION' : `TIER ${prize.prize_tier.toUpperCase()}`;
  const { containerStyle, imageStyle } = computePrizeImageStyle(prize.image_settings);

  return (
    <motion.aside
      className={`prize-photo-card ${isGrand ? 'is-grand-prize' : ''} ${className}`}
      initial={{ opacity: 0, x: -30 }}
      animate={{ opacity: 1, x: 0 }}
      transition={{ duration: 0.7, ease: [0.16, 1, 0.3, 1] }}
      data-testid="prize-photo-card"
    >
      {/* Top Header Tag */}
      <div className="prize-photo-header">
        <div className="prize-photo-eyebrow">
          <Award size={14} className="text-teal" />
          <span>OFFICIAL PRIZE SHOWCASE</span>
        </div>
        <span className={`prize-tier-badge ${isGrand ? 'grand' : ''}`}>
          {tierLabel}
        </span>
      </div>

      {/* The Prize Photo Frame */}
      <div
        className="prize-photo-frame"
        data-testid="prize-photo-frame"
        style={prize.image_path ? containerStyle : undefined}
      >
        {prize.image_path ? (
          <img
            src={prize.image_path}
            alt={prize.name}
            className="prize-photo-image"
            style={imageStyle}
          />
        ) : (
          /* Blank Luxury Photo Placeholder */
          <div className="prize-photo-blank">
            {/* Ambient Radial Spotlight inside the frame */}
            <div className="blank-spotlight" />

            {/* Giant Trophy Watermark Icon in background */}
            <div className="blank-watermark">
              <Trophy size={96} strokeWidth={0.8} />
            </div>

            {/* Center Chip & Placeholder Details */}
            <div className="blank-content">
              <div className="blank-camera-pill">
                <Camera size={16} />
                <span>PRIZE PHOTO</span>
              </div>
              <h4 className="blank-prize-name">{prize.name}</h4>
              <p className="blank-subtext">OFFICIAL MARATHON AWARD</p>
            </div>

            {/* Four Corner Metallic Gold Brackets */}
            <div className="photo-corner tl" />
            <div className="photo-corner tr" />
            <div className="photo-corner bl" />
            <div className="photo-corner br" />

            {/* Diagonal Lens Glass Sheen Reflection */}
            <div className="photo-lens-sheen" />
          </div>
        )}
      </div>

      {/* Prize Details Under Photo */}
      <div className="prize-photo-details">
        <div className="prize-rule-row">
          <span className="single-rule-pill">
            <Sparkles size={13} /> 1 WINNER PER DRAW
          </span>
          <span className="prize-category-tag">
            {prize.animation_style || 'CHAMPIONSHIP'}
          </span>
        </div>

        <h3 className="prize-showcase-title">{prize.name}</h3>

        <p className="prize-showcase-desc">
          {prize.description ||
            'Exclusive premium sports runner award presented by BCA and CitraLand.'}
        </p>
      </div>

      {/* Card Base Accent Line */}
      <div className="prize-card-glow-bar" />
    </motion.aside>
  );
};

export default PrizePhotoCard;

