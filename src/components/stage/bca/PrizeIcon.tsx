import React from 'react';
import type { LucideProps } from 'lucide-react';
import { resolvePrizeIconQuery } from '@/utils/prizeOrbitMath';
import {
  Car,
  Gift,
  Home,
  Plane,
  Smartphone,
  Trophy,
  Watch,
  Headphones,
  Medal,
  Bike,
  Laptop,
  Footprints,
  Award,
} from 'lucide-react';

const ICONS: Record<string, React.ComponentType<LucideProps>> = {
  car: Car,
  home: Home,
  house: Home,
  gift: Gift,
  plane: Plane,
  phone: Smartphone,
  watch: Watch,
  headphones: Headphones,
  medal: Medal,
  bike: Bike,
  laptop: Laptop,
  shoe: Footprints,
  shoes: Footprints,
  voucher: Award,
  trophy: Trophy,
};

function resolvePrizeIconKey(rawName: string): string {
  const trimmed = rawName.trim();
  const normalizedKey = trimmed.toLowerCase().replace(/[^a-z]/g, '');
  if (ICONS[normalizedKey]) return normalizedKey;

  const lower = trimmed.toLowerCase();
  if (/\b(rumah|house|home|villa|apartemen|apartment|property|hunian)\b/.test(lower)) {
    return 'home';
  }
  if (lower.includes('shoe') || lower.includes('footwear') || lower.includes('sepatu')) {
    return 'shoe';
  }
  if (/\b(car|mobil|vehicle|ev|suv|sedan)\b/.test(lower)) {
    return 'car';
  }
  if (lower.includes('watch') || lower.includes('gps') || lower.includes('garmin') || lower.includes('jam')) {
    return 'watch';
  }
  if (lower.includes('phone') || lower.includes('iphone') || lower.includes('galaxy') || lower.includes('hp')) {
    return 'phone';
  }
  if (lower.includes('plane') || lower.includes('flight') || lower.includes('runcation') || lower.includes('tiket')) {
    return 'plane';
  }
  if (lower.includes('bike') || lower.includes('cycle') || lower.includes('sepeda') || lower.includes('motor')) {
    return 'bike';
  }
  if (lower.includes('laptop') || lower.includes('macbook')) {
    return 'laptop';
  }
  if (lower.includes('headphone') || lower.includes('earbud') || lower.includes('audio') || lower.includes('tws')) {
    return 'headphones';
  }
  if (lower.includes('hydro') || lower.includes('pack') || lower.includes('vest') || lower.includes('jersey')) {
    return 'gift';
  }
  if (lower.includes('voucher') || lower.includes('cash') || lower.includes('saldo') || lower.includes('flazz')) {
    return 'voucher';
  }
  if (lower.includes('gift')) {
    return 'gift';
  }
  return 'trophy';
}

export interface PrizeIconProps {
  name?: string;
  prize?: { name?: string; animation_style?: string | null } | null;
  size?: number;
  strokeWidth?: number;
  className?: string;
}

export const PrizeIcon: React.FC<PrizeIconProps> = ({
  name,
  prize,
  size = 48,
  strokeWidth = 1.4,
  className = '',
}) => {
  const query = prize ? resolvePrizeIconQuery(prize) : (name || 'trophy');
  const iconKey = resolvePrizeIconKey(query);
  const Icon = ICONS[iconKey] || Trophy;
  return <Icon size={size} strokeWidth={strokeWidth} className={className} />;
};

export default PrizeIcon;
