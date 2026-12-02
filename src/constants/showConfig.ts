/**
 * BCA × CitraLand Marathon 2026
 * Stage Presentation & Shuffle Configuration
 */

export const SHUFFLE_TIMING = {
  normal: { gather: 1100, shake: 2100, open: 3600, end: 4800 },
  grand: { gather: 1400, shake: 2600, open: 5200, end: 6800 },
} as const;

export const EVENT = {
  name: 'BCA × CitraLand Marathon',
  tagline: 'The starting line of something special.',
  year: '2026',
} as const;

export const DEFAULT_PRIZES = [
  {
    id: 'p1',
    tier: 'Tier 01',
    name: 'Lucky Runner Hydro Pack',
    description: 'BCA ergonomic hydration vest for long-distance training.',
    winners: 5,
    value: 'IDR 1,500,000',
    icon: 'gift',
  },
  {
    id: 'p2',
    tier: 'Tier 02',
    name: 'GPS Multisport Running Watch',
    description: 'Precision dual-frequency satellite tracking and wrist heart rate monitor.',
    winners: 4,
    value: 'IDR 8,500,000',
    icon: 'watch',
  },
  {
    id: 'p3',
    tier: 'Tier 03',
    name: 'Flagship Performance Smartphone',
    description: 'Next-gen display and flagship camera for marathon race memories.',
    winners: 2,
    value: 'IDR 18,000,000',
    icon: 'phone',
  },
  {
    id: 'p4',
    tier: 'Grand Prize',
    name: 'Brand-New Electric Car',
    description: 'The ultimate podium award: zero-emission electric vehicle courtesy of BCA.',
    winners: 1,
    value: 'GRAND PRIZE',
    icon: 'car',
    grand: true,
  },
];

