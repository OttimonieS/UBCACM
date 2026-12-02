import React from 'react';
import type { Prize } from '@/types';
import { getPrizeTierConfig } from '@/constants/theme';
import { Award, Trophy } from 'lucide-react';

interface PrizeShowcaseProps {
  prize: Prize;
  size?: 'compact' | 'standard' | 'large';
  showDetails?: boolean;
}

export const PrizeShowcase: React.FC<PrizeShowcaseProps> = ({
  prize,
  size = 'standard',
  showDetails = true,
}) => {
  const tierConfig = getPrizeTierConfig(prize.prize_tier);

  // Detect product category from prize name/description
  const nameLower = (prize.name + ' ' + prize.description).toLowerCase();

  const isShoes = nameLower.includes('shoe') || nameLower.includes('sneaker') || nameLower.includes('footwear');
  const isWatch = nameLower.includes('watch') || nameLower.includes('gps') || nameLower.includes('smartwatch');
  const isHydration = nameLower.includes('hydro') || nameLower.includes('vest') || nameLower.includes('flask') || nameLower.includes('pack');
  const isTrophyOrTour = nameLower.includes('tour') || nameLower.includes('trophy') || nameLower.includes('trip') || nameLower.includes('major');
  const isMedal = nameLower.includes('medal') || nameLower.includes('gold');

  const containerSizes = {
    compact: 'w-48 h-48',
    standard: 'w-64 h-64 sm:w-72 sm:h-72',
    large: 'w-80 h-80 sm:w-96 sm:h-96',
  };

  return (
    <div className="flex flex-col items-center justify-center relative group font-display">
      {/* Subtle Top Studio Spotlight */}
      <div className="absolute -top-24 left-1/2 -translate-x-1/2 w-48 sm:w-64 h-56 bg-gradient-to-b from-[#d4af37]/10 via-transparent to-transparent blur-2xl pointer-events-none" />

      {/* Clean Corporate Event Prize Showcase Card */}
      <div
        className={`relative ${containerSizes[size]} flex items-center justify-center rounded-2xl bg-gradient-to-b from-[#10263F] via-[#0B1D34] to-[#071425] border ${
          prize.prize_tier === 'grand' ? 'border-[#D4AF37]/80' : 'border-[#254467]'
        } shadow-[0_18px_40px_rgba(2,10,22,0.55)] overflow-hidden transition-transform duration-500 group-hover:scale-[1.015]`}
      >
        {/* Subtle Top Directional Sheen */}
        <div
          className="absolute inset-0 rounded-2xl pointer-events-none"
          style={{
            background: 'linear-gradient(175deg, rgba(255,255,255,0.04) 0%, transparent 45%)',
          }}
        />

        {/* Product Visual Illustration */}
        <div className="relative z-10 flex items-center justify-center transform transition-transform duration-700 group-hover:-translate-y-1">
          {prize.image_path ? (
            <img
              src={prize.image_path}
              alt={prize.name}
              style={{
                transform: (prize.image_settings?.scale ?? 100) !== 100 ? `scale(${(prize.image_settings?.scale ?? 100) / 100})` : undefined,
                objectPosition: `${prize.image_settings?.positionX ?? 50}% ${prize.image_settings?.positionY ?? 50}%`,
              }}
              className="max-h-48 sm:max-h-56 max-w-full object-contain filter drop-shadow-[0_12px_20px_rgba(0,0,0,0.55)]"
            />
          ) : isShoes ? (
            // Carbon Racing SuperShoes Illustration
            <div className="relative flex flex-col items-center">
              <svg
                viewBox="0 0 240 140"
                className="w-48 sm:w-56 h-32 sm:h-36 drop-shadow-[0_10px_18px_rgba(0,0,0,0.45)]"
                fill="none"
                xmlns="http://www.w3.org/2000/svg"
              >
                <defs>
                  <linearGradient id="shoeUpper" x1="0%" y1="0%" x2="100%" y2="100%">
                    <stop offset="0%" stopColor="#1e2536" />
                    <stop offset="50%" stopColor="#0c101a" />
                    <stop offset="100%" stopColor="#07090e" />
                  </linearGradient>
                  <linearGradient id="goldPlate" x1="0%" y1="0%" x2="100%" y2="0%">
                    <stop offset="0%" stopColor="#E5C158" />
                    <stop offset="50%" stopColor="#D4AF37" />
                    <stop offset="100%" stopColor="#A98520" />
                  </linearGradient>
                  <linearGradient id="foamMidsole" x1="0%" y1="0%" x2="100%" y2="100%">
                    <stop offset="0%" stopColor="#ffffff" />
                    <stop offset="100%" stopColor="#cbd5e1" />
                  </linearGradient>
                </defs>
                {/* Outsole & Carbon Flyplate */}
                <path
                  d="M20 115 C50 118, 120 120, 215 110 C225 108, 230 102, 225 98 C200 95, 140 92, 90 98 C50 102, 25 106, 20 115 Z"
                  fill="url(#goldPlate)"
                />
                {/* High-Stack Cushion Midsole */}
                <path
                  d="M22 105 C60 108, 130 108, 215 98 C225 96, 225 82, 205 82 C160 82, 110 85, 70 88 C40 90, 24 95, 22 105 Z"
                  fill="url(#foamMidsole)"
                  opacity="0.9"
                />
                {/* Aerodynamic Engineered Upper */}
                <path
                  d="M35 90 C50 70, 75 50, 110 42 C135 36, 160 55, 175 68 C195 72, 205 80, 205 82 C160 82, 110 85, 70 88 C50 89, 40 90, 35 90 Z"
                  fill="url(#shoeUpper)"
                  stroke="#D4AF37"
                  strokeWidth="1.25"
                />
                {/* Gold Speed Swoosh / Racing Stripes */}
                <path
                  d="M65 72 C95 62, 145 60, 185 75 C160 70, 110 68, 80 78 Z"
                  fill="url(#goldPlate)"
                />
                <circle cx="120" cy="52" r="2" fill="#E5C158" />
                <circle cx="135" cy="56" r="2" fill="#E5C158" />
                <circle cx="150" cy="62" r="2" fill="#E5C158" />
              </svg>
              <span className="text-[10px] font-display font-semibold tracking-[0.16em] text-[#E2BE5A] uppercase mt-1">
                CARBON-PLATE SPEED RACER
              </span>
            </div>
          ) : isWatch ? (
            // Titanium GPS Sports Smartwatch Illustration
            <div className="relative flex flex-col items-center">
              <svg
                viewBox="0 0 160 160"
                className="w-40 sm:w-48 h-40 sm:h-48 drop-shadow-[0_12px_20px_rgba(0,0,0,0.45)]"
                fill="none"
                xmlns="http://www.w3.org/2000/svg"
              >
                {/* Sports Silicone Straps */}
                <rect x="58" y="10" width="44" height="40" rx="8" fill="#141926" stroke="#283248" strokeWidth="1.5" />
                <rect x="58" y="110" width="44" height="40" rx="8" fill="#141926" stroke="#283248" strokeWidth="1.5" />
                {/* Watch Case Outer Titanium Ring */}
                <circle cx="80" cy="80" r="46" fill="#0c101a" stroke="url(#goldBezel)" strokeWidth="3" />
                {/* Screen Bezel */}
                <circle cx="80" cy="80" r="38" fill="#040609" />
                {/* Screen Metrics Display */}
                <circle cx="80" cy="80" r="32" stroke="#D4AF37" strokeWidth="1.2" strokeDasharray="160 40" />
                <text x="80" y="74" textAnchor="middle" fill="#E5C158" fontSize="12" fontFamily="Montserrat, sans-serif" fontWeight="700">
                  42.195
                </text>
                <text x="80" y="86" textAnchor="middle" fill="#94a3b8" fontSize="8" fontFamily="Montserrat, sans-serif" fontWeight="500">
                  KM • 02:45:10
                </text>
                <text x="80" y="98" textAnchor="middle" fill="#4DD4C0" fontSize="7" fontFamily="Montserrat, sans-serif" fontWeight="600">
                  VO2 MAX 68
                </text>
                <defs>
                  <linearGradient id="goldBezel" x1="0%" y1="0%" x2="100%" y2="100%">
                    <stop offset="0%" stopColor="#E5C158" />
                    <stop offset="50%" stopColor="#A98520" />
                    <stop offset="100%" stopColor="#D4AF37" />
                  </linearGradient>
                </defs>
              </svg>
              <span className="text-[10px] font-display font-semibold tracking-[0.16em] text-[#E2BE5A] uppercase mt-1">
                TITANIUM GPS TELEMETRY
              </span>
            </div>
          ) : isHydration ? (
            // High-Performance Hydration Vest
            <div className="relative flex flex-col items-center">
              <svg
                viewBox="0 0 180 160"
                className="w-44 sm:w-52 h-40 sm:h-44 drop-shadow-[0_10px_18px_rgba(0,0,0,0.45)]"
                fill="none"
                xmlns="http://www.w3.org/2000/svg"
              >
                {/* Vest Straps & Body */}
                <path
                  d="M50 25 C65 25, 75 40, 80 55 C85 40, 95 25, 110 25 C130 25, 145 60, 140 125 C135 140, 115 145, 90 145 C65 145, 45 140, 40 125 C35 60, 30 25, 50 25 Z"
                  fill="#0e1320"
                  stroke="#2b3650"
                  strokeWidth="1.75"
                />
                {/* Twin Soft Flasks */}
                <rect x="48" y="70" width="22" height="52" rx="6" fill="#1e273a" stroke="#D4AF37" strokeWidth="1.25" />
                <rect x="90" y="70" width="22" height="52" rx="6" fill="#1e273a" stroke="#D4AF37" strokeWidth="1.25" />
                {/* Golden Reflective Webbing */}
                <path d="M48 60 L112 60" stroke="#D4AF37" strokeWidth="2" />
                <path d="M48 95 L112 95" stroke="#D4AF37" strokeWidth="1.5" />
                <circle cx="59" cy="78" r="3" fill="#E5C158" />
                <circle cx="101" cy="78" r="3" fill="#E5C158" />
              </svg>
              <span className="text-[10px] font-display font-semibold tracking-[0.16em] text-[#E2BE5A] uppercase mt-1">
                PRO MARATHON FLASK HARNESS
              </span>
            </div>
          ) : isTrophyOrTour ? (
            // Grand Championship Trophy
            <div className="relative flex flex-col items-center">
              <div className="w-28 sm:w-32 h-28 sm:h-32 rounded-full border border-[#D4AF37]/50 bg-[#0B1D34]/90 flex items-center justify-center">
                <Trophy className="w-14 sm:w-16 h-14 sm:h-16 text-[#E5C158]" strokeWidth={1.5} />
              </div>
              <span className="text-[10px] font-display font-semibold tracking-[0.16em] text-[#E2BE5A] uppercase mt-3">
                PINNACLE TOUR &amp; TROPHY
              </span>
            </div>
          ) : isMedal ? (
            // Olympic Laurel Medal
            <div className="relative flex flex-col items-center">
              <div className="w-28 sm:w-32 h-28 sm:h-32 rounded-full border border-[#D4AF37]/45 bg-[#0B1D34]/90 flex items-center justify-center">
                <Award className="w-14 h-14 text-[#E5C158]" strokeWidth={1.5} />
              </div>
              <span className="text-[10px] font-display font-semibold tracking-[0.16em] text-[#E2BE5A] uppercase mt-3">
                CHAMPIONSHIP GOLD MEDAL
              </span>
            </div>
          ) : (
            // Clean Architectural Ceremony Crest Fallback
            <div className="relative flex flex-col items-center">
              <div className="w-28 sm:w-32 h-28 sm:h-32 rounded-full border border-[#D4AF37]/45 bg-[#0B1D34]/90 flex items-center justify-center">
                <Award className="w-14 h-14 text-[#E5C158]" strokeWidth={1.5} />
              </div>
              <span className="text-[10px] font-display font-semibold tracking-[0.16em] text-[#E2BE5A] uppercase mt-3">
                OFFICIAL CEREMONY AWARD
              </span>
            </div>
          )}
        </div>

        {/* Clean Category Label Badge */}
        <div className="absolute top-3.5 right-3.5 z-20">
          <span
            className={`text-[10px] font-display font-bold tracking-[0.16em] uppercase px-2.5 py-1 rounded-md border ${tierConfig.badgeClass}`}
          >
            {prize.prize_tier}
          </span>
        </div>
      </div>

      {/* Prize Details Card beneath Visual */}
      {showDetails && (
        <div className="mt-4 text-center max-w-sm sm:max-w-md px-2 font-display">
          <h3 className="font-display font-extrabold text-xl sm:text-2xl text-white tracking-tight leading-snug">
            {prize.name}
          </h3>
          <p className="text-xs sm:text-sm text-[#A6BBD0] font-display font-medium mt-1.5 line-clamp-2 leading-relaxed">
            {prize.description}
          </p>
          <div className="mt-2.5 inline-flex items-center gap-2 text-[11px] font-display font-semibold tracking-[0.1em] uppercase text-[#E2BE5A] bg-[#0B1D34] px-3 py-1 rounded-md border border-[#254467]">
            <span>{prize.remaining_quantity} Units Remaining</span>
          </div>
        </div>
      )}
    </div>
  );
};
