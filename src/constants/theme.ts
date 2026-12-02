import type { DrawSettings, PrizeTier } from '@/types';
import { getPrizeTierBadgeMeta } from '@/utils/prizeTierCatalog';
import { DEFAULT_ANIMATION_SETTINGS } from './animationSettings';

export const DEFAULT_DRAW_SETTINGS: DrawSettings = {
  id: 'default',
  event_name: 'BCA × CITRALAND MARATHON',
  event_subtitle: '2026 OFFICIAL GRAND BIB DRAW',
  event_logo_url: '',
  allow_multiple_wins: false,
  animation_duration_seconds: 10,
  countdown_seconds: 2,
  accent_color: '#f5b942',
  sound_enabled: true,
  bgm_volume: 0.65,
  sfx_volume: 0.85,
  animation_config_json: JSON.stringify(DEFAULT_ANIMATION_SETTINGS),
  animation_settings: { ...DEFAULT_ANIMATION_SETTINGS },
};

export const PRIZE_TIER_CONFIG: Record<
  PrizeTier,
  {
    label: string;
    sublabel: string;
    badgeClass: string;
    glowClass: string;
    borderClass: string;
    textColor: string;
    accentColor: string;
  }
> = {
  lucky: {
    label: 'LUCKY DRAW',
    sublabel: 'Runner Appreciation Award',
    badgeClass: 'bg-amber-950/40 text-amber-300 border-amber-600/30',
    glowClass: 'shadow-[0_0_20px_rgba(217,119,6,0.15)]',
    borderClass: 'border-amber-600/40',
    textColor: 'text-amber-200',
    accentColor: '#d97706',
  },
  special: {
    label: 'SPECIAL PRIZE',
    sublabel: 'Excellence In Motion Award',
    badgeClass: 'bg-slate-800/60 text-slate-200 border-slate-500/40',
    glowClass: 'shadow-[0_0_25px_rgba(203,213,225,0.2)]',
    borderClass: 'border-slate-400/50',
    textColor: 'text-slate-100',
    accentColor: '#94a3b8',
  },
  main: {
    label: 'MAIN PRIZE',
    sublabel: 'Marathon Championship Category',
    badgeClass: 'bg-yellow-950/50 text-yellow-300 border-yellow-500/50',
    glowClass: 'shadow-[0_0_35px_rgba(234,179,8,0.3)]',
    borderClass: 'border-yellow-500/60',
    textColor: 'text-yellow-300',
    accentColor: '#eab308',
  },
  grand: {
    label: 'GRAND PINNACLE PRIZE',
    sublabel: 'The Ultimate Marathon Honor',
    badgeClass: 'bg-gradient-to-r from-amber-500/20 via-yellow-400/30 to-amber-600/20 text-yellow-200 border-yellow-300/70',
    glowClass: 'shadow-[0_0_50px_rgba(254,210,45,0.45)]',
    borderClass: 'border-yellow-400/80',
    textColor: 'text-gold-gradient font-black',
    accentColor: '#ffd700',
  },
};

export function getPrizeTierConfig(tier?: string) {
  const normalized = (tier || 'lucky').trim().toLowerCase();
  const meta = getPrizeTierBadgeMeta(normalized);
  const templateKey =
    normalized in PRIZE_TIER_CONFIG
      ? normalized
      : meta.tone === 'gold'
        ? 'grand'
        : meta.tone === 'blue'
          ? 'main'
          : meta.tone === 'teal'
            ? 'special'
            : 'lucky';
  const base = PRIZE_TIER_CONFIG[templateKey] || PRIZE_TIER_CONFIG.lucky;
  return {
    ...base,
    label: meta.label.toUpperCase(),
  };
}
