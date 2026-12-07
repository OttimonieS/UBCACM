import type {
  DigitRevealDirection,
  DrawAnimationPresetId,
  DrawAnimationSettings,
  GrandPrizeExperienceSettings,
  GrandPrizeIntensityPreset,
  OrbitDirection,
  ParticleDensityLevel,
  PresentationTimingTemplateFields,
  PresentationTimingTemplateId,
  Prize,
  PrizeTier,
  RenderingQuality,
  SlideshowPageOrder,
  SlideshowTransitionStyle,
  StageBrandingSettings,
} from '@/types';

export const DEFAULT_STAGE_BRANDING: StageBrandingSettings = {
  tagline: 'Every runner has a chance. Official BCA × CitraLand Marathon Draw.',
  showTagline: true,
};

export const DEFAULT_GRAND_PRIZE_CONFETTI_PALETTE: string[] = [
  '#F5B942', // Royal Gold
  '#FDE68A', // Champagne Gold
  '#FFFBEB', // Ivory White
  '#0068B5', // BCA Blue
  '#25C6C0', // CitraLand Teal
  '#1E3A8A', // Deep Navy Accent
];

export const DEFAULT_GRAND_PRIZE_PARTICLE_PALETTE: string[] = [
  '#F5B942', // Royal Gold
  '#FDE68A', // Champagne Gold
  '#FFFFFF', // Pure White Star
  '#38BDF8', // Luminous Sapphire Blue
];

export const DEFAULT_GRAND_PRIZE_EXPERIENCE_SETTINGS: GrandPrizeExperienceSettings = {
  intensityPreset: 'high',

  // A. Animation Settings
  enabled: true,
  boxEntranceDuration: 1.15,
  boxLandingBounceIntensity: 85,
  boxIdleAnimationIntensity: 85,
  boxOpeningAnimationDuration: 1.65,
  prizeRevealDuration: 4.5,
  winnerRevealTransitionSpeed: 0.95,
  enableCinematicZoom: true,

  // B. Confetti Settings
  confettiEnabled: true,
  confettiParticleQuantity: 160,
  confettiSize: 115,
  confettiFallingSpeed: 100,
  confettiSpreadIntensity: 135,
  confettiRotationSpeed: 120,
  celebrationWavesCount: 3,
  confettiWaveInterval: 0.85,
  confettiDuration: 6.5,
  enableContinuousAmbientParticles: true,

  // C. Particle and Lighting Settings
  goldenParticleQuantity: 90,
  sparkleIntensity: 90,
  ambientGlowIntensity: 92,
  goldenLightBurstIntensity: 95,
  radialGlowSize: 128,
  borderGlowIntensity: 95,
  enableAnimatedLightSweeps: true,
  enableBackgroundLightingEffects: true,

  // D. Color Customization
  primaryCelebrationColor: '#F5B942',
  secondaryCelebrationColor: '#FDE68A',
  confettiColorPalette: [...DEFAULT_GRAND_PRIZE_CONFETTI_PALETTE],
  particleColorPalette: [...DEFAULT_GRAND_PRIZE_PARTICLE_PALETTE],
  glowColor: '#F5B942',
  winnerCardAccentColor: '#F5B942',

  // E. Celebration Timing
  initialCelebrationDuration: 3.8,
  confettiWaveTiming: 0.65,
  secondaryParticleTiming: 1.2,
  winnerCardIdleAnimationDuration: 4.5,
  autoTransitionToNextState: false,
  autoTransitionDelaySeconds: 10.0,

  // F. Sound Effects
  soundEnabled: true,
  boxLandingSound: true,
  boxOpeningSound: true,
  grandPrizeRevealSound: true,
  winnerCelebrationSound: true,
  soundVolume: 80,
};

export const GRAND_PRIZE_INTENSITY_PRESETS: Record<
  GrandPrizeIntensityPreset,
  Partial<GrandPrizeExperienceSettings>
> = {
  low: {
    intensityPreset: 'low',
    boxLandingBounceIntensity: 55,
    boxIdleAnimationIntensity: 55,
    confettiParticleQuantity: 64,
    confettiSize: 95,
    confettiSpreadIntensity: 95,
    celebrationWavesCount: 1,
    confettiDuration: 4.0,
    goldenParticleQuantity: 36,
    sparkleIntensity: 55,
    ambientGlowIntensity: 65,
    goldenLightBurstIntensity: 65,
    radialGlowSize: 100,
    borderGlowIntensity: 65,
    initialCelebrationDuration: 2.6,
  },
  medium: {
    intensityPreset: 'medium',
    boxLandingBounceIntensity: 70,
    boxIdleAnimationIntensity: 72,
    confettiParticleQuantity: 112,
    confettiSize: 105,
    confettiSpreadIntensity: 115,
    celebrationWavesCount: 2,
    confettiDuration: 5.2,
    goldenParticleQuantity: 64,
    sparkleIntensity: 75,
    ambientGlowIntensity: 80,
    goldenLightBurstIntensity: 80,
    radialGlowSize: 115,
    borderGlowIntensity: 80,
    initialCelebrationDuration: 3.2,
  },
  high: {
    intensityPreset: 'high',
    boxLandingBounceIntensity: 85,
    boxIdleAnimationIntensity: 85,
    confettiParticleQuantity: 160,
    confettiSize: 115,
    confettiSpreadIntensity: 135,
    celebrationWavesCount: 3,
    confettiDuration: 6.5,
    goldenParticleQuantity: 90,
    sparkleIntensity: 90,
    ambientGlowIntensity: 92,
    goldenLightBurstIntensity: 95,
    radialGlowSize: 128,
    borderGlowIntensity: 95,
    initialCelebrationDuration: 3.8,
  },
  epic: {
    intensityPreset: 'epic',
    boxLandingBounceIntensity: 98,
    boxIdleAnimationIntensity: 100,
    confettiParticleQuantity: 220,
    confettiSize: 130,
    confettiSpreadIntensity: 165,
    celebrationWavesCount: 5,
    confettiDuration: 8.5,
    goldenParticleQuantity: 140,
    sparkleIntensity: 100,
    ambientGlowIntensity: 100,
    goldenLightBurstIntensity: 100,
    radialGlowSize: 155,
    borderGlowIntensity: 100,
    initialCelebrationDuration: 5.0,
  },
};

export const GRAND_PRIZE_EXPERIENCE_BOUNDS = {
  boxEntranceDuration: { min: 0.4, max: 3.0, step: 0.05 },
  boxLandingBounceIntensity: { min: 0, max: 100, step: 5 },
  boxIdleAnimationIntensity: { min: 0, max: 100, step: 5 },
  boxOpeningAnimationDuration: { min: 0.4, max: 4.0, step: 0.05 },
  prizeRevealDuration: { min: 1.0, max: 8.0, step: 0.25 },
  winnerRevealTransitionSpeed: { min: 0.3, max: 3.0, step: 0.05 },

  confettiParticleQuantity: { min: 20, max: 240, step: 10 },
  confettiSize: { min: 50, max: 200, step: 5 },
  confettiFallingSpeed: { min: 40, max: 200, step: 5 },
  confettiSpreadIntensity: { min: 40, max: 200, step: 5 },
  confettiRotationSpeed: { min: 25, max: 250, step: 5 },
  celebrationWavesCount: { min: 1, max: 6, step: 1 },
  confettiWaveInterval: { min: 0.3, max: 3.0, step: 0.05 },
  confettiDuration: { min: 2.0, max: 15.0, step: 0.5 },

  goldenParticleQuantity: { min: 10, max: 160, step: 5 },
  sparkleIntensity: { min: 0, max: 100, step: 5 },
  ambientGlowIntensity: { min: 0, max: 100, step: 5 },
  goldenLightBurstIntensity: { min: 0, max: 100, step: 5 },
  radialGlowSize: { min: 60, max: 180, step: 5 },
  borderGlowIntensity: { min: 0, max: 100, step: 5 },

  initialCelebrationDuration: { min: 1.0, max: 10.0, step: 0.2 },
  confettiWaveTiming: { min: 0.2, max: 3.0, step: 0.05 },
  secondaryParticleTiming: { min: 0.3, max: 5.0, step: 0.1 },
  winnerCardIdleAnimationDuration: { min: 1.5, max: 10.0, step: 0.25 },
  autoTransitionDelaySeconds: { min: 3.0, max: 30.0, step: 1.0 },

  soundVolume: { min: 0, max: 100, step: 5 },
} as const;

export const DEFAULT_ANIMATION_SETTINGS: DrawAnimationSettings = {
  // 0. Selectable Lucky Draw Animation Preset (Preset A default)
  animationPreset: 'floating-bib-cards',

  // 1. Orbit & Convergence Settings
  orbitDuration: 9,
  orbitSpeed: 100,
  orbitRadius: 640,
  orbitDirection: 'clockwise',
  bibCardDensity: 96,
  orbitalBibDensity: 'balanced',
  convergenceDuration: 2.25,

  // 2. Vertical Gift Box Settings
  prizePreviewHoldDuration: 5.0,
  boxShakeDuration: 2.2,
  boxShakeIntensity: 65,
  boxOpeningDuration: 1.3,
  boxLightIntensity: 70,

  // 3. Static Three-Card Presentation Settings
  reelSpinDuration: 3.5,
  reelSpeed: 1350,
  reelAcceleration: 1.0,
  reelDeceleration: 2.6,
  reelCardHeight: 148,
  cardTransitionDuration: 0.45,
  visibleCards: 3,

  // 4. Individual Digit Reveal Settings (Sequential Left-to-Right Odometer)
  digitRevealInterval: 600,
  digitSpinDuration: 2.0,
  digitLockDuration: 0.4,
  revealDirection: 'left-to-right',
  finalWinnerHoldDuration: 4,

  // 5. Final Winner Reveal & 4K Quality Settings
  winnerCardEntranceDuration: 0.85,
  spotlightTransitionDuration: 1.2,
  goldParticleIntensity: 65,
  celebrationDuration: 3.5,
  transitionDuration: 0.8,

  renderingQuality: 'balanced',
  particleDensity: 'medium',
  enableAtmosphericParticles: true,

  // 6. Welcome Screen — 3D Elliptical Prize Orbit Settings
  prizeOrbitSpeed: 100,
  prizeOrbitTransitionDuration: 1.8,
  prizeFrontHoldDuration: 2,
  prizeFrontScale: 1.0,
  prizeBackScale: 0.75,
  prizeOrbitWidth: 380,
  prizeOrbitHeight: 200,

  // 6B. Grand Prize Spotlight Animation Settings
  enableGrandPrizeAnimation: true,
  grandPrizeHoldDuration: 4,
  grandPrizeScaleMultiplier: 1.15,
  grandSpotlightIntensity: 85,
  grandRingIntensity: 75,
  grandParticleIntensity: 70,
  grandCardEntranceDuration: 0.75,
  grandLightSweepDuration: 0.9,
  grandPrizeExitDuration: 0.7,

  // 7. Presentation Settings — Welcome Description
  tagline: DEFAULT_STAGE_BRANDING.tagline,
  showTagline: DEFAULT_STAGE_BRANDING.showTagline,

  // 8. Presentation Settings — Welcome Slideshow
  slideshowEnabled: true,
  slideshowPage2Duration: 15,
  slideshowBrandWelcomeDuration: 15,
  slideshowOrbitalShowcaseDuration: 15,
  slideshowOverviewDuration: 20,
  slideshowOverviewTablePageDuration: 8,
  slideshowTransitionStyle: 'fade',
  slideshowTransitionDuration: 1.2,
  slideshowPageOrder: 'brand-welcome-orbital',
  slideshowEnablePage2: true,
  slideshowEnableBrandWelcome: true,
  slideshowEnableOrbitalShowcase: true,
  slideshowEnableOverview: true,

  // 9. Exclusive Grand Prize Experience Settings
  grandPrizeExperience: {
    ...DEFAULT_GRAND_PRIZE_EXPERIENCE_SETTINGS,
    confettiColorPalette: [...DEFAULT_GRAND_PRIZE_CONFETTI_PALETTE],
    particleColorPalette: [...DEFAULT_GRAND_PRIZE_PARTICLE_PALETTE],
  },
};

export const ANIMATION_SETTING_BOUNDS = {
  orbitDuration: { min: 4, max: 20, step: 0.5 },
  orbitSpeed: { min: 25, max: 250, step: 5 },
  orbitRadius: { min: 360, max: 820, step: 10 },
  bibCardDensity: { min: 16, max: 240, step: 4 },
  convergenceDuration: { min: 1, max: 5, step: 0.25 },

  prizePreviewHoldDuration: { min: 0, max: 15, step: 0.5 },
  boxShakeDuration: { min: 0.5, max: 5, step: 0.1 },
  boxShakeIntensity: { min: 0, max: 100, step: 5 },
  boxOpeningDuration: { min: 0.3, max: 4, step: 0.1 },
  boxLightIntensity: { min: 0, max: 100, step: 5 },

  reelSpinDuration: { min: 3, max: 15, step: 0.5 },
  reelSpeed: { min: 400, max: 2800, step: 50 },
  reelAcceleration: { min: 0.2, max: 4, step: 0.1 },
  reelDeceleration: { min: 0.5, max: 6, step: 0.1 },
  reelCardHeight: { min: 128, max: 184, step: 4 },
  cardTransitionDuration: { min: 0.15, max: 1.5, step: 0.05 },

  digitRevealInterval: { min: 150, max: 1000, step: 25 },
  digitSpinDuration: { min: 0.5, max: 5.0, step: 0.1 },
  digitLockDuration: { min: 0.15, max: 1.2, step: 0.05 },
  finalWinnerHoldDuration: { min: 2, max: 10, step: 0.5 },

  winnerCardEntranceDuration: { min: 0.2, max: 3, step: 0.05 },
  spotlightTransitionDuration: { min: 0.2, max: 4, step: 0.1 },
  goldParticleIntensity: { min: 0, max: 100, step: 5 },
  celebrationDuration: { min: 1, max: 10, step: 0.5 },
  transitionDuration: { min: 0.2, max: 3, step: 0.1 },

  prizeOrbitSpeed: { min: 25, max: 250, step: 5 },
  prizeOrbitTransitionDuration: { min: 0.6, max: 5, step: 0.1 },
  prizeFrontHoldDuration: { min: 0.5, max: 8, step: 0.25 },
  prizeFrontScale: { min: 0.85, max: 1.2, step: 0.05 },
  prizeBackScale: { min: 0.5, max: 0.95, step: 0.05 },
  prizeOrbitWidth: { min: 240, max: 520, step: 10 },
  prizeOrbitHeight: { min: 110, max: 280, step: 10 },

  grandPrizeHoldDuration: { min: 1.5, max: 10, step: 0.25 },
  grandPrizeScaleMultiplier: { min: 1.0, max: 1.35, step: 0.01 },
  grandSpotlightIntensity: { min: 0, max: 100, step: 5 },
  grandRingIntensity: { min: 0, max: 100, step: 5 },
  grandParticleIntensity: { min: 0, max: 100, step: 5 },
  grandCardEntranceDuration: { min: 0.25, max: 2.5, step: 0.05 },
  grandLightSweepDuration: { min: 0.3, max: 2.5, step: 0.05 },
  grandPrizeExitDuration: { min: 0.25, max: 2.5, step: 0.05 },

  slideshowPage2Duration: { min: 10, max: 20, step: 1 },
  slideshowBrandWelcomeDuration: { min: 10, max: 20, step: 1 },
  slideshowOrbitalShowcaseDuration: { min: 10, max: 20, step: 1 },
  slideshowOverviewDuration: { min: 8, max: 60, step: 1 },
  slideshowOverviewTablePageDuration: { min: 4, max: 20, step: 1 },
  slideshowTransitionDuration: { min: 0.4, max: 3.0, step: 0.1 },
} as const;

function clampNumber(value: unknown, min: number, max: number, fallback: number): number {
  const num = typeof value === 'number' ? value : Number(value);
  if (!Number.isFinite(num)) return fallback;
  return Math.min(max, Math.max(min, Number(num.toFixed(3))));
}

function sanitizeQuality(value: unknown): RenderingQuality {
  if (value === 'performance' || value === 'balanced' || value === 'high') {
    return value;
  }
  return DEFAULT_ANIMATION_SETTINGS.renderingQuality;
}

function sanitizeDensity(value: unknown): ParticleDensityLevel {
  if (value === 'low' || value === 'medium' || value === 'high') {
    return value;
  }
  return DEFAULT_ANIMATION_SETTINGS.particleDensity;
}

function sanitizeOrbitDirection(value: unknown): OrbitDirection {
  if (value === 'clockwise' || value === 'counterclockwise') {
    return value;
  }
  return DEFAULT_ANIMATION_SETTINGS.orbitDirection;
}

function sanitizeRevealDirection(value: unknown): DigitRevealDirection {
  if (value === 'left-to-right' || value === 'right-to-left') {
    return value;
  }
  return DEFAULT_ANIMATION_SETTINGS.revealDirection;
}

function sanitizeTransitionStyle(value: unknown): SlideshowTransitionStyle {
  if (value === 'fade' || value === 'slide' || value === 'zoom') {
    return value;
  }
  return DEFAULT_ANIMATION_SETTINGS.slideshowTransitionStyle;
}

function sanitizePageOrder(
  value: unknown,
  isLegacyPreOrbitalShowcase: boolean = false
): SlideshowPageOrder {
  if (
    value === 'brand-welcome-orbital' ||
    value === 'overview-brand-orbital' ||
    value === 'brand-overview-orbital'
  ) {
    return value;
  }
  if (value === 'prizes-brand-welcome') {
    if (isLegacyPreOrbitalShowcase) {
      return DEFAULT_ANIMATION_SETTINGS.slideshowPageOrder;
    }
    return value;
  }
  return DEFAULT_ANIMATION_SETTINGS.slideshowPageOrder;
}

export function sanitizeStageBranding(
  raw?: Partial<StageBrandingSettings> | Record<string, unknown> | null
): StageBrandingSettings {
  const src = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;

  const tagline =
    typeof src.tagline === 'string'
      ? src.tagline.replace(/[^\S\r\n]+/g, ' ').replace(/\r\n/g, '\n').trim().slice(0, 180)
      : DEFAULT_STAGE_BRANDING.tagline;

  const showTagline =
    typeof src.showTagline === 'boolean'
      ? src.showTagline
      : DEFAULT_STAGE_BRANDING.showTagline;

  return {
    tagline,
    showTagline,
  };
}

/**
 * Splits a stage description into clean display lines while preserving the
 * two-line visual rhythm of the default marathon copy.
 */
export function getTaglineDisplayLines(
  tagline?: string,
  showTagline: boolean = true
): string[] | null {
  if (!showTagline) return null;
  const resolved = (tagline ?? DEFAULT_STAGE_BRANDING.tagline).trim();
  if (!resolved) return null;
  if (resolved.includes('\n')) {
    const lines = resolved
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter(Boolean);
    return lines.length > 0 ? lines : null;
  }
  if (resolved === DEFAULT_STAGE_BRANDING.tagline) {
    return ['Every runner has a chance.', 'Official BCA X Citraland Marathon Draw.'];
  }
  return [resolved];
}

/**
 * Validates, clamps, and normalizes any partial or persisted animation settings object.
 * Enforces `visibleCards: 3` unconditionally so the 3-card vertical reel rule can never be violated.
 */
export const VALID_ANIMATION_PRESETS: readonly DrawAnimationPresetId[] = [
  'floating-bib-cards',
  'stadium-tornado',
  'bib-explosion',
  'hyperspace-tunnel',
  'roulette-orbit',
  'meteor-shower',
  'neon-pulse-arena',
  'golden-celebration',
  'bib-card-explosion',
] as const;

export function sanitizeAnimationPreset(value: unknown): DrawAnimationPresetId {
  if (typeof value === 'string' && (VALID_ANIMATION_PRESETS as readonly string[]).includes(value)) {
    return value as DrawAnimationPresetId;
  }
  return 'floating-bib-cards';
}

export function sanitizeAnimationSettings(
  raw?: Partial<DrawAnimationSettings> | Record<string, unknown> | null
): DrawAnimationSettings {
  const src = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const b = ANIMATION_SETTING_BOUNDS;
  const d = DEFAULT_ANIMATION_SETTINGS;

  return {
    animationPreset: sanitizeAnimationPreset(src.animationPreset),

    // 1. Orbit & Convergence
    orbitDuration: clampNumber(
      src.orbitDuration,
      b.orbitDuration.min,
      b.orbitDuration.max,
      d.orbitDuration
    ),
    orbitSpeed: clampNumber(src.orbitSpeed, b.orbitSpeed.min, b.orbitSpeed.max, d.orbitSpeed),
    orbitRadius: clampNumber(src.orbitRadius, b.orbitRadius.min, b.orbitRadius.max, d.orbitRadius),
    orbitDirection: sanitizeOrbitDirection(src.orbitDirection),
    orbitalBibDensity:
      src.orbitalBibDensity === 'performance' ||
      src.orbitalBibDensity === 'balanced' ||
      src.orbitalBibDensity === 'high' ||
      src.orbitalBibDensity === 'ultra' ||
      src.orbitalBibDensity === 'maximum' ||
      src.orbitalBibDensity === 'auto'
        ? src.orbitalBibDensity
        : d.orbitalBibDensity,
    bibCardDensity: Math.round(
      clampNumber(
        src.bibCardDensity ??
          (src.orbitalBibDensity === 'performance'
            ? 72
            : src.orbitalBibDensity === 'high'
            ? 144
            : src.orbitalBibDensity === 'ultra'
            ? 180
            : src.orbitalBibDensity === 'maximum'
            ? 240
            : 96),
        b.bibCardDensity.min,
        b.bibCardDensity.max,
        d.bibCardDensity
      )
    ),
    convergenceDuration: clampNumber(
      src.convergenceDuration,
      b.convergenceDuration.min,
      b.convergenceDuration.max,
      d.convergenceDuration
    ),

    // 2. Vertical Gift Box
    prizePreviewHoldDuration: clampNumber(
      src.prizePreviewHoldDuration,
      b.prizePreviewHoldDuration.min,
      b.prizePreviewHoldDuration.max,
      d.prizePreviewHoldDuration ?? 5.0
    ),
    boxShakeDuration: clampNumber(
      src.boxShakeDuration,
      b.boxShakeDuration.min,
      b.boxShakeDuration.max,
      d.boxShakeDuration
    ),
    boxShakeIntensity: clampNumber(
      src.boxShakeIntensity,
      b.boxShakeIntensity.min,
      b.boxShakeIntensity.max,
      d.boxShakeIntensity
    ),
    boxOpeningDuration: clampNumber(
      src.boxOpeningDuration,
      b.boxOpeningDuration.min,
      b.boxOpeningDuration.max,
      d.boxOpeningDuration
    ),
    boxLightIntensity: clampNumber(
      src.boxLightIntensity,
      b.boxLightIntensity.min,
      b.boxLightIntensity.max,
      d.boxLightIntensity
    ),

    // 3. Vertical Three-Card Reel
    reelSpinDuration: clampNumber(
      src.reelSpinDuration,
      b.reelSpinDuration.min,
      b.reelSpinDuration.max,
      d.reelSpinDuration
    ),
    reelSpeed: clampNumber(src.reelSpeed, b.reelSpeed.min, b.reelSpeed.max, d.reelSpeed),
    reelAcceleration: clampNumber(
      src.reelAcceleration,
      b.reelAcceleration.min,
      b.reelAcceleration.max,
      d.reelAcceleration
    ),
    reelDeceleration: clampNumber(
      src.reelDeceleration,
      b.reelDeceleration.min,
      b.reelDeceleration.max,
      d.reelDeceleration
    ),
    reelCardHeight: Math.round(
      clampNumber(src.reelCardHeight, b.reelCardHeight.min, b.reelCardHeight.max, d.reelCardHeight)
    ),
    cardTransitionDuration: clampNumber(
      src.cardTransitionDuration,
      b.cardTransitionDuration.min,
      b.cardTransitionDuration.max,
      d.cardTransitionDuration
    ),
    visibleCards: 3,

    // 4. Individual Digit Reveal
    digitRevealInterval: Math.round(
      clampNumber(
        src.digitRevealInterval,
        b.digitRevealInterval.min,
        b.digitRevealInterval.max,
        d.digitRevealInterval
      )
    ),
    digitSpinDuration: (() => {
      const rawSpin = src.digitSpinDuration ?? src.digitRollingDuration;
      const numericSpin = typeof rawSpin === 'number' ? rawSpin : Number(rawSpin);
      // Accept either seconds (0.5..5.0) or milliseconds (500..5000)
      const normalizedSec =
        Number.isFinite(numericSpin) && numericSpin > 10 ? numericSpin / 1000 : rawSpin;
      return clampNumber(
        normalizedSec,
        b.digitSpinDuration.min,
        b.digitSpinDuration.max,
        d.digitSpinDuration
      );
    })(),
    digitLockDuration: clampNumber(
      src.digitLockDuration,
      b.digitLockDuration.min,
      b.digitLockDuration.max,
      d.digitLockDuration
    ),
    revealDirection: sanitizeRevealDirection(src.revealDirection),
    finalWinnerHoldDuration: clampNumber(
      src.finalWinnerHoldDuration,
      b.finalWinnerHoldDuration.min,
      b.finalWinnerHoldDuration.max,
      d.finalWinnerHoldDuration
    ),

    // 5. Final Winner Reveal & Quality
    winnerCardEntranceDuration: clampNumber(
      src.winnerCardEntranceDuration ?? src.winnerTicketEntranceDuration,
      b.winnerCardEntranceDuration.min,
      b.winnerCardEntranceDuration.max,
      d.winnerCardEntranceDuration
    ),
    spotlightTransitionDuration: clampNumber(
      src.spotlightTransitionDuration ?? src.spotlightDuration,
      b.spotlightTransitionDuration.min,
      b.spotlightTransitionDuration.max,
      d.spotlightTransitionDuration
    ),
    goldParticleIntensity: clampNumber(
      src.goldParticleIntensity ?? src.particleIntensity,
      b.goldParticleIntensity.min,
      b.goldParticleIntensity.max,
      d.goldParticleIntensity
    ),
    celebrationDuration: clampNumber(
      src.celebrationDuration ?? src.revealDuration,
      b.celebrationDuration.min,
      b.celebrationDuration.max,
      d.celebrationDuration
    ),
    transitionDuration: clampNumber(
      src.transitionDuration,
      b.transitionDuration.min,
      b.transitionDuration.max,
      d.transitionDuration
    ),

    renderingQuality: sanitizeQuality(src.renderingQuality),
    particleDensity: sanitizeDensity(src.particleDensity),
    enableAtmosphericParticles:
      typeof src.enableAtmosphericParticles === 'boolean'
        ? src.enableAtmosphericParticles
        : d.enableAtmosphericParticles,

    // 6. Welcome Screen — 3D Elliptical Prize Orbit
    prizeOrbitSpeed: clampNumber(
      src.prizeOrbitSpeed,
      b.prizeOrbitSpeed.min,
      b.prizeOrbitSpeed.max,
      d.prizeOrbitSpeed
    ),
    prizeOrbitTransitionDuration: clampNumber(
      src.prizeOrbitTransitionDuration,
      b.prizeOrbitTransitionDuration.min,
      b.prizeOrbitTransitionDuration.max,
      d.prizeOrbitTransitionDuration
    ),
    prizeFrontHoldDuration: clampNumber(
      src.prizeFrontHoldDuration,
      b.prizeFrontHoldDuration.min,
      b.prizeFrontHoldDuration.max,
      d.prizeFrontHoldDuration
    ),
    prizeFrontScale: clampNumber(
      src.prizeFrontScale,
      b.prizeFrontScale.min,
      b.prizeFrontScale.max,
      d.prizeFrontScale
    ),
    prizeBackScale: Math.min(
      clampNumber(
        src.prizeFrontScale,
        b.prizeFrontScale.min,
        b.prizeFrontScale.max,
        d.prizeFrontScale
      ),
      clampNumber(
        src.prizeBackScale,
        b.prizeBackScale.min,
        b.prizeBackScale.max,
        d.prizeBackScale
      )
    ),
    prizeOrbitWidth: Math.round(
      clampNumber(
        src.prizeOrbitWidth,
        b.prizeOrbitWidth.min,
        b.prizeOrbitWidth.max,
        d.prizeOrbitWidth
      )
    ),
    prizeOrbitHeight: Math.round(
      clampNumber(
        src.prizeOrbitHeight,
        b.prizeOrbitHeight.min,
        b.prizeOrbitHeight.max,
        d.prizeOrbitHeight
      )
    ),

    // 6B. Grand Prize Spotlight Animation Settings
    enableGrandPrizeAnimation:
      typeof src.enableGrandPrizeAnimation === 'boolean'
        ? src.enableGrandPrizeAnimation
        : d.enableGrandPrizeAnimation,
    grandPrizeHoldDuration: clampNumber(
      src.grandPrizeHoldDuration,
      b.grandPrizeHoldDuration.min,
      b.grandPrizeHoldDuration.max,
      d.grandPrizeHoldDuration
    ),
    grandPrizeScaleMultiplier: clampNumber(
      src.grandPrizeScaleMultiplier,
      b.grandPrizeScaleMultiplier.min,
      b.grandPrizeScaleMultiplier.max,
      d.grandPrizeScaleMultiplier
    ),
    grandSpotlightIntensity: clampNumber(
      src.grandSpotlightIntensity,
      b.grandSpotlightIntensity.min,
      b.grandSpotlightIntensity.max,
      d.grandSpotlightIntensity
    ),
    grandRingIntensity: clampNumber(
      src.grandRingIntensity,
      b.grandRingIntensity.min,
      b.grandRingIntensity.max,
      d.grandRingIntensity
    ),
    grandParticleIntensity: clampNumber(
      src.grandParticleIntensity,
      b.grandParticleIntensity.min,
      b.grandParticleIntensity.max,
      d.grandParticleIntensity
    ),
    grandCardEntranceDuration: clampNumber(
      src.grandCardEntranceDuration,
      b.grandCardEntranceDuration.min,
      b.grandCardEntranceDuration.max,
      d.grandCardEntranceDuration
    ),
    grandLightSweepDuration: clampNumber(
      src.grandLightSweepDuration,
      b.grandLightSweepDuration.min,
      b.grandLightSweepDuration.max,
      d.grandLightSweepDuration
    ),
    grandPrizeExitDuration: clampNumber(
      src.grandPrizeExitDuration,
      b.grandPrizeExitDuration.min,
      b.grandPrizeExitDuration.max,
      d.grandPrizeExitDuration
    ),

    // 7. Stage Content & Branding
    ...sanitizeStageBranding(src),

    // 8. Presentation Settings — Welcome Slideshow
    slideshowEnabled:
      typeof src.slideshowEnabled === 'boolean'
        ? src.slideshowEnabled
        : d.slideshowEnabled,
    slideshowPage2Duration: Math.round(
      clampNumber(
        src.slideshowPage2Duration,
        b.slideshowPage2Duration.min,
        b.slideshowPage2Duration.max,
        d.slideshowPage2Duration
      )
    ),
    slideshowBrandWelcomeDuration: Math.round(
      clampNumber(
        src.slideshowBrandWelcomeDuration,
        b.slideshowBrandWelcomeDuration.min,
        b.slideshowBrandWelcomeDuration.max,
        d.slideshowBrandWelcomeDuration
      )
    ),
    slideshowOrbitalShowcaseDuration: Math.round(
      clampNumber(
        src.slideshowOrbitalShowcaseDuration,
        b.slideshowOrbitalShowcaseDuration.min,
        b.slideshowOrbitalShowcaseDuration.max,
        d.slideshowOrbitalShowcaseDuration
      )
    ),
    slideshowOverviewDuration: Math.round(
      clampNumber(
        src.slideshowOverviewDuration,
        b.slideshowOverviewDuration.min,
        b.slideshowOverviewDuration.max,
        d.slideshowOverviewDuration
      )
    ),
    slideshowOverviewTablePageDuration: Math.round(
      clampNumber(
        src.slideshowOverviewTablePageDuration,
        b.slideshowOverviewTablePageDuration.min,
        b.slideshowOverviewTablePageDuration.max,
        d.slideshowOverviewTablePageDuration
      )
    ),
    slideshowTransitionStyle: sanitizeTransitionStyle(src.slideshowTransitionStyle),
    slideshowTransitionDuration: clampNumber(
      src.slideshowTransitionDuration,
      b.slideshowTransitionDuration.min,
      b.slideshowTransitionDuration.max,
      d.slideshowTransitionDuration
    ),
    slideshowPageOrder: sanitizePageOrder(
      src.slideshowPageOrder,
      src.slideshowEnableOrbitalShowcase === undefined
    ),
    slideshowEnablePage2:
      typeof src.slideshowEnablePage2 === 'boolean'
        ? src.slideshowEnablePage2
        : d.slideshowEnablePage2,
    slideshowEnableBrandWelcome:
      typeof src.slideshowEnableBrandWelcome === 'boolean'
        ? src.slideshowEnableBrandWelcome
        : d.slideshowEnableBrandWelcome,
    slideshowEnableOrbitalShowcase:
      typeof src.slideshowEnableOrbitalShowcase === 'boolean'
        ? src.slideshowEnableOrbitalShowcase
        : d.slideshowEnableOrbitalShowcase,
    slideshowEnableOverview:
      typeof src.slideshowEnableOverview === 'boolean'
        ? src.slideshowEnableOverview
        : d.slideshowEnableOverview,

    // 9. Exclusive Grand Prize Experience Settings (Independent from standard prize tiers)
    grandPrizeExperience: sanitizeGrandPrizeExperienceSettings(
      src.grandPrizeExperience as Partial<GrandPrizeExperienceSettings> | Record<string, unknown> | null
    ),
  };
}

function sanitizeHexColor(value: unknown, fallback: string): string {
  if (typeof value !== 'string') return fallback;
  const trimmed = value.trim();
  if (/^#([0-9a-fA-F]{3}|[0-9a-fA-F]{6}|[0-9a-fA-F]{8})$/.test(trimmed)) {
    return trimmed.toUpperCase();
  }
  return fallback;
}

function sanitizeColorPalette(value: unknown, fallback: string[]): string[] {
  if (!Array.isArray(value)) return [...fallback];
  const cleaned = value
    .map((item, idx) => sanitizeHexColor(item, fallback[idx % fallback.length] || '#F5B942'))
    .filter(Boolean)
    .slice(0, 12);
  return cleaned.length > 0 ? cleaned : [...fallback];
}

function sanitizeIntensityPreset(value: unknown): GrandPrizeIntensityPreset {
  if (value === 'low' || value === 'medium' || value === 'high' || value === 'epic') {
    return value;
  }
  return DEFAULT_GRAND_PRIZE_EXPERIENCE_SETTINGS.intensityPreset;
}

export function sanitizeGrandPrizeExperienceSettings(
  raw?: Partial<GrandPrizeExperienceSettings> | Record<string, unknown> | null
): GrandPrizeExperienceSettings {
  const src = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  const d = DEFAULT_GRAND_PRIZE_EXPERIENCE_SETTINGS;
  const b = GRAND_PRIZE_EXPERIENCE_BOUNDS;

  return {
    intensityPreset: sanitizeIntensityPreset(src.intensityPreset),

    // A. Animation Settings
    enabled: typeof src.enabled === 'boolean' ? src.enabled : d.enabled,
    boxEntranceDuration: clampNumber(
      src.boxEntranceDuration,
      b.boxEntranceDuration.min,
      b.boxEntranceDuration.max,
      d.boxEntranceDuration
    ),
    boxLandingBounceIntensity: clampNumber(
      src.boxLandingBounceIntensity,
      b.boxLandingBounceIntensity.min,
      b.boxLandingBounceIntensity.max,
      d.boxLandingBounceIntensity
    ),
    boxIdleAnimationIntensity: clampNumber(
      src.boxIdleAnimationIntensity,
      b.boxIdleAnimationIntensity.min,
      b.boxIdleAnimationIntensity.max,
      d.boxIdleAnimationIntensity
    ),
    boxOpeningAnimationDuration: clampNumber(
      src.boxOpeningAnimationDuration,
      b.boxOpeningAnimationDuration.min,
      b.boxOpeningAnimationDuration.max,
      d.boxOpeningAnimationDuration
    ),
    prizeRevealDuration: clampNumber(
      src.prizeRevealDuration,
      b.prizeRevealDuration.min,
      b.prizeRevealDuration.max,
      d.prizeRevealDuration
    ),
    winnerRevealTransitionSpeed: clampNumber(
      src.winnerRevealTransitionSpeed,
      b.winnerRevealTransitionSpeed.min,
      b.winnerRevealTransitionSpeed.max,
      d.winnerRevealTransitionSpeed
    ),
    enableCinematicZoom:
      typeof src.enableCinematicZoom === 'boolean'
        ? src.enableCinematicZoom
        : d.enableCinematicZoom,

    // B. Confetti Settings
    confettiEnabled:
      typeof src.confettiEnabled === 'boolean' ? src.confettiEnabled : d.confettiEnabled,
    confettiParticleQuantity: Math.round(
      clampNumber(
        src.confettiParticleQuantity,
        b.confettiParticleQuantity.min,
        b.confettiParticleQuantity.max,
        d.confettiParticleQuantity
      )
    ),
    confettiSize: clampNumber(
      src.confettiSize,
      b.confettiSize.min,
      b.confettiSize.max,
      d.confettiSize
    ),
    confettiFallingSpeed: clampNumber(
      src.confettiFallingSpeed,
      b.confettiFallingSpeed.min,
      b.confettiFallingSpeed.max,
      d.confettiFallingSpeed
    ),
    confettiSpreadIntensity: clampNumber(
      src.confettiSpreadIntensity,
      b.confettiSpreadIntensity.min,
      b.confettiSpreadIntensity.max,
      d.confettiSpreadIntensity
    ),
    confettiRotationSpeed: clampNumber(
      src.confettiRotationSpeed,
      b.confettiRotationSpeed.min,
      b.confettiRotationSpeed.max,
      d.confettiRotationSpeed
    ),
    celebrationWavesCount: Math.round(
      clampNumber(
        src.celebrationWavesCount,
        b.celebrationWavesCount.min,
        b.celebrationWavesCount.max,
        d.celebrationWavesCount
      )
    ),
    confettiWaveInterval: clampNumber(
      src.confettiWaveInterval,
      b.confettiWaveInterval.min,
      b.confettiWaveInterval.max,
      d.confettiWaveInterval
    ),
    confettiDuration: clampNumber(
      src.confettiDuration,
      b.confettiDuration.min,
      b.confettiDuration.max,
      d.confettiDuration
    ),
    enableContinuousAmbientParticles:
      typeof src.enableContinuousAmbientParticles === 'boolean'
        ? src.enableContinuousAmbientParticles
        : d.enableContinuousAmbientParticles,

    // C. Particle and Lighting Settings
    goldenParticleQuantity: Math.round(
      clampNumber(
        src.goldenParticleQuantity,
        b.goldenParticleQuantity.min,
        b.goldenParticleQuantity.max,
        d.goldenParticleQuantity
      )
    ),
    sparkleIntensity: clampNumber(
      src.sparkleIntensity,
      b.sparkleIntensity.min,
      b.sparkleIntensity.max,
      d.sparkleIntensity
    ),
    ambientGlowIntensity: clampNumber(
      src.ambientGlowIntensity,
      b.ambientGlowIntensity.min,
      b.ambientGlowIntensity.max,
      d.ambientGlowIntensity
    ),
    goldenLightBurstIntensity: clampNumber(
      src.goldenLightBurstIntensity,
      b.goldenLightBurstIntensity.min,
      b.goldenLightBurstIntensity.max,
      d.goldenLightBurstIntensity
    ),
    radialGlowSize: clampNumber(
      src.radialGlowSize,
      b.radialGlowSize.min,
      b.radialGlowSize.max,
      d.radialGlowSize
    ),
    borderGlowIntensity: clampNumber(
      src.borderGlowIntensity,
      b.borderGlowIntensity.min,
      b.borderGlowIntensity.max,
      d.borderGlowIntensity
    ),
    enableAnimatedLightSweeps:
      typeof src.enableAnimatedLightSweeps === 'boolean'
        ? src.enableAnimatedLightSweeps
        : d.enableAnimatedLightSweeps,
    enableBackgroundLightingEffects:
      typeof src.enableBackgroundLightingEffects === 'boolean'
        ? src.enableBackgroundLightingEffects
        : d.enableBackgroundLightingEffects,

    // D. Color Customization
    primaryCelebrationColor: sanitizeHexColor(
      src.primaryCelebrationColor,
      d.primaryCelebrationColor
    ),
    secondaryCelebrationColor: sanitizeHexColor(
      src.secondaryCelebrationColor,
      d.secondaryCelebrationColor
    ),
    confettiColorPalette: sanitizeColorPalette(
      src.confettiColorPalette,
      DEFAULT_GRAND_PRIZE_CONFETTI_PALETTE
    ),
    particleColorPalette: sanitizeColorPalette(
      src.particleColorPalette,
      DEFAULT_GRAND_PRIZE_PARTICLE_PALETTE
    ),
    glowColor: sanitizeHexColor(src.glowColor, d.glowColor),
    winnerCardAccentColor: sanitizeHexColor(
      src.winnerCardAccentColor,
      d.winnerCardAccentColor
    ),

    // E. Celebration Timing
    initialCelebrationDuration: clampNumber(
      src.initialCelebrationDuration,
      b.initialCelebrationDuration.min,
      b.initialCelebrationDuration.max,
      d.initialCelebrationDuration
    ),
    confettiWaveTiming: clampNumber(
      src.confettiWaveTiming,
      b.confettiWaveTiming.min,
      b.confettiWaveTiming.max,
      d.confettiWaveTiming
    ),
    secondaryParticleTiming: clampNumber(
      src.secondaryParticleTiming,
      b.secondaryParticleTiming.min,
      b.secondaryParticleTiming.max,
      d.secondaryParticleTiming
    ),
    winnerCardIdleAnimationDuration: clampNumber(
      src.winnerCardIdleAnimationDuration,
      b.winnerCardIdleAnimationDuration.min,
      b.winnerCardIdleAnimationDuration.max,
      d.winnerCardIdleAnimationDuration
    ),
    autoTransitionToNextState:
      typeof src.autoTransitionToNextState === 'boolean'
        ? src.autoTransitionToNextState
        : d.autoTransitionToNextState,
    autoTransitionDelaySeconds: clampNumber(
      src.autoTransitionDelaySeconds,
      b.autoTransitionDelaySeconds.min,
      b.autoTransitionDelaySeconds.max,
      d.autoTransitionDelaySeconds
    ),

    // F. Sound Effects
    soundEnabled: typeof src.soundEnabled === 'boolean' ? src.soundEnabled : d.soundEnabled,
    boxLandingSound:
      typeof src.boxLandingSound === 'boolean' ? src.boxLandingSound : d.boxLandingSound,
    boxOpeningSound:
      typeof src.boxOpeningSound === 'boolean' ? src.boxOpeningSound : d.boxOpeningSound,
    grandPrizeRevealSound:
      typeof src.grandPrizeRevealSound === 'boolean'
        ? src.grandPrizeRevealSound
        : d.grandPrizeRevealSound,
    winnerCelebrationSound:
      typeof src.winnerCelebrationSound === 'boolean'
        ? src.winnerCelebrationSound
        : d.winnerCelebrationSound,
    soundVolume: clampNumber(
      src.soundVolume,
      b.soundVolume.min,
      b.soundVolume.max,
      d.soundVolume
    ),
  };
}

export function applyGrandPrizeIntensityPreset(
  current: GrandPrizeExperienceSettings | undefined | null,
  preset: GrandPrizeIntensityPreset
): GrandPrizeExperienceSettings {
  const base = sanitizeGrandPrizeExperienceSettings(current);
  const overrides = GRAND_PRIZE_INTENSITY_PRESETS[preset] || GRAND_PRIZE_INTENSITY_PRESETS.high;
  return sanitizeGrandPrizeExperienceSettings({
    ...base,
    ...overrides,
    intensityPreset: preset,
  });
}

export function resolveGrandPrizeExperienceSettings(
  settings?: DrawAnimationSettings | null
): GrandPrizeExperienceSettings {
  return sanitizeGrandPrizeExperienceSettings(settings?.grandPrizeExperience);
}

/**
 * Automatic Tier Detection:
 * Identifies whether a prize or tier string is the exclusive 'grand' tier
 * (vs 'lucky', 'special', or 'main').
 */
export function isGrandPrizeTier(
  prizeOrTier?: Prize | PrizeTier | string | null
): boolean {
  if (!prizeOrTier) return false;
  if (typeof prizeOrTier === 'string') {
    return prizeOrTier.trim().toLowerCase() === 'grand';
  }
  const tier = prizeOrTier.prize_tier ?? prizeOrTier.tier;
  return typeof tier === 'string' && tier.trim().toLowerCase() === 'grand';
}

export function isGrandPrizeExperienceActive(
  prizeOrTier?: Prize | PrizeTier | string | null,
  settings?: DrawAnimationSettings | null
): boolean {
  if (!isGrandPrizeTier(prizeOrTier)) return false;
  const gp = resolveGrandPrizeExperienceSettings(settings);
  return gp.enabled !== false;
}

export function parseAnimationSettingsJson(json?: string | null): DrawAnimationSettings {
  if (!json || typeof json !== 'string' || !json.trim()) {
    return { ...DEFAULT_ANIMATION_SETTINGS };
  }
  try {
    const parsed = JSON.parse(json) as Partial<DrawAnimationSettings>;
    return sanitizeAnimationSettings(parsed);
  } catch {
    return { ...DEFAULT_ANIMATION_SETTINGS };
  }
}

export interface ResolvedDrawSchedule {
  // Scene 01 & 02 (BOX_ANIMATION)
  orbitSec: number;
  convergenceSec: number;
  boxAnticipationPauseSec: number;
  boxPhaseTotalSec: number;

  // Scene 03 (BOX_REVEAL)
  boxOpeningSec: number;

  // Scene 04 (Vertical 3-Card Reel inside NUMBER_SELECTION)
  reelAccelSec: number;
  reelCruiseSec: number;
  reelDecelSec: number;
  reelSpinSec: number;

  // Scene 05 (Progressive Digit Lock inside NUMBER_SELECTION)
  digitCount: number;
  digitSpinSec: number;
  digitIntervalSec: number;
  digitLockSec: number;
  digitRevealTotalSec: number;
  selectionPhaseTotalSec: number;

  // Scene 06 (WINNER_REVEAL)
  winnerEntranceSec: number;
  spotlightTransitionSec: number;
  celebrationSec: number;
  finalHoldSec: number;

  // Cumulative milestones after countdown completes (seconds)
  tConvergenceStartSec: number;
  tBoxRevealStartSec: number;
  tSelectionStartSec: number;
  tDigitRevealStartSec: number;
  tWinnerRevealStartSec: number;
  totalSequenceAfterCountdownSec: number;
}

/**
 * Resolves exact synchronized phase timings for THE GRAND DRAW: ORBIT TO REVEAL
 * so Operator orchestration, Canvas Orbit, Vertical Gift Box, 3-Card Slot Reel,
 * and Progressive Digit Odometer align seamlessly with zero drift.
 * Automatically applies Grand Prize timing overrides ONLY when `isGrandPrize` is true
 * and `grandPrizeExperience.enabled` is true.
 */
export function resolveDrawSchedule(
  rawCfg?: DrawAnimationSettings | null,
  bibDigitCount: number = 6,
  isGrandPrize: boolean = false
): ResolvedDrawSchedule {
  const cfg = sanitizeAnimationSettings(rawCfg);
  const gp = resolveGrandPrizeExperienceSettings(cfg);
  const useGrandOverrides = Boolean(isGrandPrize && gp.enabled);
  const safeDigitCount = Math.max(1, Math.min(12, Math.round(bibDigitCount || 6)));

  // Scene 01 & 02: Floating-lid Orbit -> Convergence into open box -> Lid snaps shut & shakes
  const orbitSec = cfg.orbitDuration;
  const convergenceSec = cfg.convergenceDuration;
  const boxAnticipationPauseSec = cfg.boxShakeDuration;
  const boxPhaseTotalSec = orbitSec + convergenceSec + boxAnticipationPauseSec;

  // Scene 03: BCA DrawBox Lid Pop-Off + Rays & Flash -> 3-Card Slot Emergence
  const boxOpeningSec = useGrandOverrides ? gp.boxOpeningAnimationDuration : cfg.boxOpeningDuration;

  // Scene 04: Vertical Three-Card Slot Reel kinematics
  const reelSpinSec = cfg.reelSpinDuration;
  const requestedAccelDecel = cfg.reelAcceleration + cfg.reelDeceleration;
  const accelDecelScale =
    requestedAccelDecel > reelSpinSec * 0.92
      ? (reelSpinSec * 0.92) / Math.max(0.1, requestedAccelDecel)
      : 1;
  const reelAccelSec = Math.max(0.15, cfg.reelAcceleration * accelDecelScale);
  const reelDecelSec = Math.max(0.4, cfg.reelDeceleration * accelDecelScale);
  const reelCruiseSec = Math.max(0, reelSpinSec - reelAccelSec - reelDecelSec);

  // Scene 05: Progressive Left-to-Right Mechanical Digit Roller inside the single winning card
  // Each digit rolls and stops progressively from left to right after `digitSpinDuration` (500ms..5000ms, default 2000ms)
  const digitSpinSec = cfg.digitSpinDuration;
  const digitIntervalSec = cfg.digitSpinDuration;
  const digitLockSec = cfg.digitLockDuration;
  const digitRevealTotalSec =
    safeDigitCount * digitSpinSec + digitLockSec + 0.25;

  // Static Three-Card Display + Progressive Digit Reveal (zero full-card reel spin)
  const selectionPhaseTotalSec = digitRevealTotalSec + cfg.cardTransitionDuration;

  // Scene 06: Final Winner Expansion & Spotlight
  const winnerEntranceSec = useGrandOverrides
    ? gp.winnerRevealTransitionSpeed
    : cfg.winnerCardEntranceDuration;
  const spotlightTransitionSec = cfg.spotlightTransitionDuration;
  const celebrationSec = useGrandOverrides
    ? gp.initialCelebrationDuration
    : cfg.celebrationDuration;
  const finalHoldSec = cfg.finalWinnerHoldDuration;

  const tConvergenceStartSec = orbitSec;
  const tBoxRevealStartSec = boxPhaseTotalSec;
  const tSelectionStartSec = tBoxRevealStartSec + boxOpeningSec;
  const tDigitRevealStartSec = tSelectionStartSec;
  const tWinnerRevealStartSec = tSelectionStartSec + selectionPhaseTotalSec;
  const totalSequenceAfterCountdownSec = tWinnerRevealStartSec;

  return {
    orbitSec,
    convergenceSec,
    boxAnticipationPauseSec,
    boxPhaseTotalSec,
    boxOpeningSec,
    reelAccelSec,
    reelCruiseSec,
    reelDecelSec,
    reelSpinSec,
    digitCount: safeDigitCount,
    digitSpinSec,
    digitIntervalSec,
    digitLockSec,
    digitRevealTotalSec,
    selectionPhaseTotalSec,
    winnerEntranceSec,
    spotlightTransitionSec,
    celebrationSec,
    finalHoldSec,
    tConvergenceStartSec,
    tBoxRevealStartSec,
    tSelectionStartSec,
    tDigitRevealStartSec,
    tWinnerRevealStartSec,
    totalSequenceAfterCountdownSec,
  };
}

/**
 * Computes bounded burst particle count from Gold Particle Intensity + Particle Density + Quality.
 * When `isGrandPrize` is active and Grand Prize experience is enabled, resolves from `confettiParticleQuantity`.
 */
export function resolveBurstParticleCount(
  cfg: DrawAnimationSettings,
  isGrandPrize: boolean = false
): number {
  const gp = resolveGrandPrizeExperienceSettings(cfg);
  if (isGrandPrize && gp.enabled) {
    if (!gp.confettiEnabled && gp.goldenParticleQuantity <= 0) return 0;
    const qualityFactor =
      cfg.renderingQuality === 'performance'
        ? 0.72
        : cfg.renderingQuality === 'high'
        ? 1.15
        : 1.0;
    const baseGrandCount = gp.confettiEnabled
      ? gp.confettiParticleQuantity
      : gp.goldenParticleQuantity;
    return Math.min(240, Math.max(12, Math.round(baseGrandCount * qualityFactor)));
  }

  if (cfg.goldParticleIntensity <= 0) return 0;
  const densityBase =
    cfg.particleDensity === 'low' ? 28 : cfg.particleDensity === 'high' ? 86 : 54;
  const qualityFactor =
    cfg.renderingQuality === 'performance'
      ? 0.65
      : cfg.renderingQuality === 'high'
      ? 1.15
      : 1.0;
  return Math.min(
    112,
    Math.max(0, Math.round(densityBase * (cfg.goldParticleIntensity / 100) * qualityFactor))
  );
}

export interface PresentationTimingTemplateDefinition {
  id: PresentationTimingTemplateId;
  label: string;
  badge: string;
  description: string;
  settings: PresentationTimingTemplateFields;
}

/**
 * Curated Presentation Setting templates for Door Prize and Grand Prize.
 * Strictly modifies ONLY Orbit Nomor BIB and Penguncian Nomor fields, leaving
 * Branding, Slideshow, Showcase Hadiah, Kotak Undian, and Grand Prize & 4K untouched.
 */
export const PRESENTATION_TIMING_TEMPLATES: Record<
  PresentationTimingTemplateId,
  PresentationTimingTemplateDefinition
> = {
  'door-prize': {
    id: 'door-prize',
    label: 'Template Door Prize',
    badge: 'Ritme Cepat & Lincah',
    description:
      'Preset cepat untuk pengundian Door Prize / Lucky Draw agar acara mengalir dinamis tanpa menunggu terlalu lama.',
    settings: {
      // 1. Orbit Nomor BIB
      orbitDuration: 5,
      orbitSpeed: 135,
      orbitRadius: 600,
      orbitDirection: 'clockwise',
      orbitalBibDensity: 'balanced',
      bibCardDensity: 96,
      convergenceDuration: 1.5,

      // 3 & 4. Penguncian Nomor (Reel 3-Kartu & Penguncian Digit)
      reelSpinDuration: 3,
      reelSpeed: 1650,
      reelAcceleration: 0.6,
      reelDeceleration: 1.6,
      reelCardHeight: 144,
      cardTransitionDuration: 0.3,
      digitRevealInterval: 350,
      digitSpinDuration: 0.9,
      digitLockDuration: 0.25,
      revealDirection: 'left-to-right',
      finalWinnerHoldDuration: 2.5,
    },
  },
  'grand-prize': {
    id: 'grand-prize',
    label: 'Template Grand Prize',
    badge: 'Dramatis & Ketegangan Tinggi',
    description:
      'Preset megah untuk hadiah utama — orbit kartu BIB lebih luas & penuh, penyerapan halus, dan penguncian digit penuh ketegangan.',
    settings: {
      // 1. Orbit Nomor BIB
      orbitDuration: 12,
      orbitSpeed: 90,
      orbitRadius: 720,
      orbitDirection: 'clockwise',
      orbitalBibDensity: 'high',
      bibCardDensity: 144,
      convergenceDuration: 3.0,

      // 3 & 4. Penguncian Nomor (Reel 3-Kartu & Penguncian Digit)
      reelSpinDuration: 5,
      reelSpeed: 1200,
      reelAcceleration: 1.2,
      reelDeceleration: 3.2,
      reelCardHeight: 156,
      cardTransitionDuration: 0.6,
      digitRevealInterval: 750,
      digitSpinDuration: 2.5,
      digitLockDuration: 0.55,
      revealDirection: 'left-to-right',
      finalWinnerHoldDuration: 6.0,
    },
  },
};

const PRESENTATION_TIMING_TEMPLATE_KEYS = Object.keys(
  PRESENTATION_TIMING_TEMPLATES['door-prize'].settings
) as (keyof PresentationTimingTemplateFields)[];

/**
 * Applies either the Door Prize or Grand Prize presentation template strictly onto
 * the Orbit Nomor BIB and Penguncian Nomor settings while preserving all other tabs.
 */
export function applyPresentationTimingTemplate(
  current: DrawAnimationSettings | undefined | null,
  templateId: PresentationTimingTemplateId
): DrawAnimationSettings {
  const base = sanitizeAnimationSettings(current);
  const template = PRESENTATION_TIMING_TEMPLATES[templateId];
  return sanitizeAnimationSettings({
    ...base,
    ...template.settings,
  });
}

/**
 * Detects whether the active Orbit Nomor BIB + Penguncian Nomor values exactly match
 * either built-in presentation template (`door-prize` or `grand-prize`), or `null` if customized.
 */
export function detectActivePresentationTimingTemplate(
  settings: DrawAnimationSettings | undefined | null
): PresentationTimingTemplateId | null {
  const current = sanitizeAnimationSettings(settings);
  for (const templateId of ['door-prize', 'grand-prize'] as const) {
    const templateSettings = PRESENTATION_TIMING_TEMPLATES[templateId].settings;
    const isExactMatch = PRESENTATION_TIMING_TEMPLATE_KEYS.every(
      (key) => current[key] === templateSettings[key]
    );
    if (isExactMatch) {
      return templateId;
    }
  }
  return null;
}
