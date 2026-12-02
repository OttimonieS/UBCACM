import { useEffect, useMemo, useState } from 'react';
import type { BadgeTone } from '@/components/ui';
import { apiRequest } from '@/services/apiClient';
import { realtimeClient } from '@/services/realtimeClient';
import type { PrizeTierDefinition, PrizeTierTone } from '@/types';

export const DEFAULT_PRIZE_TIERS: PrizeTierDefinition[] = [
  {
    id: 'tier-grand',
    code: 'grand',
    label: 'Grand Prize',
    badge_tone: 'gold',
    description: 'Pinnacle flagship marathon awards & exclusive celebration',
    display_order: 1,
    is_active: true,
  },
  {
    id: 'tier-main',
    code: 'main',
    label: 'Main Prize',
    badge_tone: 'blue',
    description: 'Featured primary event prizes',
    display_order: 2,
    is_active: true,
  },
  {
    id: 'tier-special',
    code: 'special',
    label: 'Special Prize',
    badge_tone: 'teal',
    description: 'Special category and performance prizes',
    display_order: 3,
    is_active: true,
  },
  {
    id: 'tier-lucky',
    code: 'lucky',
    label: 'Lucky Draw',
    badge_tone: 'neutral',
    description: 'General runner doorprize & appreciation tier',
    display_order: 4,
    is_active: true,
  },
];

let cachedTiers: PrizeTierDefinition[] = [...DEFAULT_PRIZE_TIERS];
let hasHydratedFromServer = false;
let inflightRefresh: Promise<PrizeTierDefinition[]> | null = null;
const listeners = new Set<(tiers: PrizeTierDefinition[]) => void>();

function normalizeTone(tone?: string | null): PrizeTierTone {
  switch ((tone || '').trim().toLowerCase()) {
    case 'gold':
      return 'gold';
    case 'blue':
      return 'blue';
    case 'teal':
      return 'teal';
    default:
      return 'neutral';
  }
}

function sortTiers(list: PrizeTierDefinition[]): PrizeTierDefinition[] {
  return [...list]
    .map((t) => ({
      ...t,
      code: String(t.code || '').trim(),
      label: String(t.label || '').trim() || String(t.code || '').trim(),
      badge_tone: normalizeTone(t.badge_tone),
    }))
    .filter((t) => t.code.length > 0)
    .sort((a, b) => a.display_order - b.display_order || a.label.localeCompare(b.label));
}

function notify() {
  const snapshot = [...cachedTiers];
  listeners.forEach((fn) => {
    try {
      fn(snapshot);
    } catch {
      // ignore subscriber errors
    }
  });
}

export function getCachedPrizeTiers(): PrizeTierDefinition[] {
  return [...cachedTiers];
}

export function setPrizeTiersCache(tiers: PrizeTierDefinition[]): void {
  if (!Array.isArray(tiers) || tiers.length === 0) return;
  cachedTiers = sortTiers(tiers);
  hasHydratedFromServer = true;
  notify();
}

export function subscribePrizeTiers(listener: (tiers: PrizeTierDefinition[]) => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export async function refreshPrizeTiersCatalog(): Promise<PrizeTierDefinition[]> {
  if (typeof window === 'undefined') {
    return cachedTiers;
  }
  if (inflightRefresh) return inflightRefresh;
  inflightRefresh = apiRequest<PrizeTierDefinition[]>('/api/prize-tiers', {
    skipAuth: true,
    timeoutMs: 8000,
  })
    .then((rows) => {
      if (Array.isArray(rows) && rows.length > 0) {
        cachedTiers = sortTiers(rows);
        hasHydratedFromServer = true;
        notify();
      }
      return cachedTiers;
    })
    .catch(() => cachedTiers)
    .finally(() => {
      inflightRefresh = null;
    });
  return inflightRefresh;
}

export function slugifyPrizeTierCode(rawLabel: string): string {
  return rawLabel
    .trim()
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 64);
}

function humanizeFallbackCode(code?: string | null): string {
  const trimmed = (code || '').trim();
  if (!trimmed) return 'Lucky Draw';
  const builtIn = DEFAULT_PRIZE_TIERS.find(
    (t) => t.code.toLowerCase() === trimmed.toLowerCase()
  );
  if (builtIn) return builtIn.label;
  return trimmed
    .replace(/[-_]+/g, ' ')
    .replace(/\b\w/g, (c) => c.toUpperCase());
}

export function findPrizeTierDefinition(
  tierCode?: string | null,
  tiers: PrizeTierDefinition[] = cachedTiers
): PrizeTierDefinition | undefined {
  const needle = (tierCode || '').trim().toLowerCase();
  if (!needle) return undefined;
  return (
    tiers.find((t) => t.code.toLowerCase() === needle) ??
    tiers.find((t) => t.label.toLowerCase() === needle)
  );
}

export function formatPrizeTierLabel(
  tierCode?: string | null,
  tiers: PrizeTierDefinition[] = cachedTiers
): string {
  const match = findPrizeTierDefinition(tierCode, tiers);
  if (match) return match.label;
  return humanizeFallbackCode(tierCode);
}

export function getPrizeTierBadgeMeta(
  tierCode?: string | null,
  tiers: PrizeTierDefinition[] = cachedTiers
): { label: string; tone: BadgeTone } {
  const match = findPrizeTierDefinition(tierCode, tiers);
  if (match) {
    return {
      label: match.label.toUpperCase(),
      tone: match.badge_tone,
    };
  }
  const needle = (tierCode || '').trim().toLowerCase();
  const fallbackTone: BadgeTone =
    needle === 'grand'
      ? 'gold'
      : needle === 'main'
        ? 'blue'
        : needle === 'special'
          ? 'teal'
          : 'neutral';
  return {
    label: humanizeFallbackCode(tierCode).toUpperCase(),
    tone: fallbackTone,
  };
}

export function usePrizeTiers(): {
  tiers: PrizeTierDefinition[];
  activeTiers: PrizeTierDefinition[];
  refresh: () => Promise<PrizeTierDefinition[]>;
} {
  const [tiers, setTiers] = useState<PrizeTierDefinition[]>(() => getCachedPrizeTiers());

  useEffect(() => {
    const unsubCache = subscribePrizeTiers(setTiers);
    const unsubWs = realtimeClient.subscribeMany(
      ['prize_tier.updated', 'prize.updated', '__reconnected__'],
      () => {
        void refreshPrizeTiersCatalog();
      }
    );
    if (!hasHydratedFromServer) {
      void refreshPrizeTiersCatalog();
    }
    return () => {
      unsubCache();
      unsubWs();
    };
  }, []);

  const activeTiers = useMemo(() => {
    const enabled = tiers.filter((t) => t.is_active !== false);
    return enabled.length > 0 ? enabled : tiers;
  }, [tiers]);

  return {
    tiers,
    activeTiers,
    refresh: refreshPrizeTiersCatalog,
  };
}
