import React, { useState, useEffect, useRef, useMemo, useCallback } from 'react';
import { AnimatePresence, motion } from 'framer-motion';
import {
  PAGE_1_MARATHON_BRAND_WELCOME,
  PAGE_2_ORBITAL_PRIZE_SHOWCASE,
  PAGE_3_PRIZE_WINNER_OVERVIEW,
  type CanonicalStageScene,
  type DrawAnimationSettings,
  type DrawRecord,
  type Prize,
  type StageBrandingSettings,
  type WelcomeSlideId,
} from '@/types';
import { TodaysPrizesState } from './TodaysPrizesState';
import { MarathonBrandWelcomePage } from './MarathonBrandWelcomePage';
import { OrbitalPrizeShowcasePage } from './OrbitalPrizeShowcasePage';
import { PrizeWinnerOverviewPage } from './PrizeWinnerOverviewPage';
import { stageSync } from '@/services/stageSync';
import { STAGE_BG_8K, STAGE_BG_FHD, useIsEmbeddedPreview } from './stageBrandAssets';

export interface WelcomeSlideshowProps {
  runnerCount?: number;
  totalWinners?: number;
  prizes: Prize[];
  confirmedWinners?: DrawRecord[];
  preparedPrize?: Prize | null;
  branding?: StageBrandingSettings;
  tagline?: string;
  showTagline?: boolean;
  animationSettings: DrawAnimationSettings;
  stageScale?: number;
  previewGrandNonce?: number;
  activeScene?: CanonicalStageScene;
  isEmbeddedPreview?: boolean;
  previewSlideOverride?: WelcomeSlideId | null;
  previewSlideNonce?: number;
  /** Optional prize tier/grouping filter for 3D Orbital Prize Showcase (null / 'all' = all prizes) */
  orbitalShowcaseTierFilter?: string | null;
  onActiveSlideChange?: (slide: WelcomeSlideId) => void;
}

const ease = [0.16, 1, 0.3, 1] as const;

export const WelcomeSlideshow: React.FC<WelcomeSlideshowProps> = ({
  runnerCount = 0,
  prizes,
  confirmedWinners = [],
  preparedPrize = null,
  branding,
  tagline,
  showTagline,
  animationSettings,
  stageScale = 1,
  previewGrandNonce = 0,
  activeScene = 'WELCOME',
  isEmbeddedPreview = false,
  previewSlideOverride = null,
  previewSlideNonce = 0,
  orbitalShowcaseTierFilter,
  onActiveSlideChange,
}) => {
  const contextEmbedded = useIsEmbeddedPreview();
  const effectiveBranding = useMemo<StageBrandingSettings>(
    () => ({
      tagline:
        tagline ??
        branding?.tagline ??
        'Every runner has a chance. Official BCA × CitraLand Marathon Draw.',
      showTagline: showTagline ?? branding?.showTagline ?? true,
    }),
    [branding, tagline, showTagline]
  );
  const {
    slideshowEnabled = true,
    slideshowPage2Duration = 15,
    slideshowBrandWelcomeDuration = 15,
    slideshowOrbitalShowcaseDuration = 15,
    slideshowOverviewDuration = 20,
    slideshowTransitionStyle = 'fade',
    slideshowTransitionDuration = 1.2,
    slideshowPageOrder = 'brand-welcome-orbital',
    slideshowEnablePage2 = true,
    slideshowEnableBrandWelcome = true,
    slideshowEnableOrbitalShowcase = true,
    slideshowEnableOverview = true,
  } = animationSettings;

  // Compute ordered slides:
  // Default ('brand-welcome-orbital'):
  //   PAGE_1_MARATHON_BRAND_WELCOME ('brand-welcome') -> PAGE_2_ORBITAL_PRIZE_SHOWCASE ('orbital-prize-showcase') -> PAGE_3_PRIZE_WINNER_OVERVIEW ('prize-winner-overview') -> Repeat
  const allowedSlides = useMemo<WelcomeSlideId[]>(() => {
    const list: WelcomeSlideId[] = [];
    if (slideshowPageOrder === 'overview-brand-orbital') {
      if (slideshowEnableOverview) list.push('prize-winner-overview');
      if (slideshowEnableBrandWelcome) list.push('brand-welcome');
      if (slideshowEnableOrbitalShowcase) list.push('orbital-prize-showcase');
    } else if (slideshowPageOrder === 'brand-overview-orbital') {
      if (slideshowEnableBrandWelcome) list.push('brand-welcome');
      if (slideshowEnableOverview) list.push('prize-winner-overview');
      if (slideshowEnableOrbitalShowcase) list.push('orbital-prize-showcase');
    } else if (slideshowPageOrder === 'prizes-brand-welcome') {
      if (slideshowEnablePage2) list.push('prizes');
      if (slideshowEnableBrandWelcome) list.push('brand-welcome');
      if (slideshowEnableOrbitalShowcase) list.push('orbital-prize-showcase');
      if (slideshowEnableOverview) list.push('prize-winner-overview');
    } else {
      if (slideshowEnableBrandWelcome) list.push('brand-welcome');
      if (slideshowEnableOrbitalShowcase) list.push('orbital-prize-showcase');
      if (slideshowEnableOverview) list.push('prize-winner-overview');
    }
    if (list.length === 0) {
      if (slideshowEnableOverview) list.push('prize-winner-overview');
      else if (slideshowEnablePage2) list.push('prizes');
      else list.push('brand-welcome');
    }
    return list;
  }, [
    slideshowPageOrder,
    slideshowEnablePage2,
    slideshowEnableBrandWelcome,
    slideshowEnableOrbitalShowcase,
    slideshowEnableOverview,
  ]);

  // Determine initial slide (honoring optional ?slide= debug override when valid)
  const explicitUrlSlide = useMemo<WelcomeSlideId | null>(() => {
    if (typeof window !== 'undefined' && window.location?.search) {
      const param = new URLSearchParams(window.location.search).get('slide');
      if (param === 'brand-welcome' || param === PAGE_1_MARATHON_BRAND_WELCOME || param === 'welcome') {
        return 'brand-welcome';
      }
      if (param === 'orbital-prize-showcase' || param === PAGE_2_ORBITAL_PRIZE_SHOWCASE) {
        return 'orbital-prize-showcase';
      }
      if (param === 'prize-winner-overview' || param === PAGE_3_PRIZE_WINNER_OVERVIEW || param === 'overview') {
        return 'prize-winner-overview';
      }
      if (param === 'prizes') {
        return 'prizes';
      }
    }
    return null;
  }, []);

  const initialSnap = useMemo(() => stageSync.getSnapshot(), []);

  const initialSlide = useMemo<WelcomeSlideId>(() => {
    if (explicitUrlSlide) return explicitUrlSlide;
    if (!isEmbeddedPreview && initialSnap.activeWelcomeSlide && initialSnap.slideshowManualNonce) {
      return initialSnap.activeWelcomeSlide;
    }
    return allowedSlides[0] ?? 'brand-welcome';
  }, [explicitUrlSlide, isEmbeddedPreview, initialSnap, allowedSlides]);

  const [activeSlide, setActiveSlide] = useState<WelcomeSlideId>(initialSlide);
  const [syncedOrbitalTierFilter, setSyncedOrbitalTierFilter] = useState<string | null>(
    () => initialSnap.orbitalShowcaseTierFilter ?? null
  );
  const timerRef = useRef<number | null>(null);
  const lastManualNonceRef = useRef<number>(
    !isEmbeddedPreview && !explicitUrlSlide && initialSnap.slideshowManualNonce
      ? initialSnap.slideshowManualNonce
      : 0
  );
  const manualPinnedSlideRef = useRef<WelcomeSlideId | null>(
    explicitUrlSlide ??
      (!isEmbeddedPreview && initialSnap.activeWelcomeSlide && initialSnap.slideshowManualNonce
        ? initialSnap.activeWelcomeSlide
        : null)
  );
  const allowedSlidesKey = allowedSlides.join(',');
  const prevAllowedSlidesKeyRef = useRef<string>(allowedSlidesKey);

  const effectiveOrbitalTierFilter = useMemo(() => {
    const raw = (
      orbitalShowcaseTierFilter !== undefined ? orbitalShowcaseTierFilter : syncedOrbitalTierFilter
    )?.trim();
    if (!raw || raw.toLowerCase() === 'all') return null;
    return raw.toLowerCase();
  }, [orbitalShowcaseTierFilter, syncedOrbitalTierFilter]);

  const orbitalShowcasePrizes = useMemo(() => {
    if (!effectiveOrbitalTierFilter) return prizes;
    return prizes.filter(
      (p) => (p.prize_tier || '').trim().toLowerCase() === effectiveOrbitalTierFilter
    );
  }, [prizes, effectiveOrbitalTierFilter]);

  const orbitalEmptyMessage = effectiveOrbitalTierFilter
    ? 'NO ACTIVE PRIZES IN THIS GROUP'
    : undefined;

  useEffect(() => {
    onActiveSlideChange?.(activeSlide);
  }, [activeSlide, onActiveSlideChange]);

  // Apply explicit embedded preview override locally without leaking pins to live stage
  useEffect(() => {
    if (!isEmbeddedPreview) return;
    if (previewSlideOverride) {
      manualPinnedSlideRef.current = previewSlideOverride;
      setActiveSlide(previewSlideOverride);
    } else {
      manualPinnedSlideRef.current = null;
      setActiveSlide(allowedSlides[0]);
    }
  }, [isEmbeddedPreview, previewSlideOverride, previewSlideNonce, allowedSlides]);

  // Subscribe to real-time CRM manual slide preview/switch commands on non-embedded / live displays
  useEffect(() => {
    if (isEmbeddedPreview) return undefined;
    const unsub = stageSync.subscribe((payload) => {
      setSyncedOrbitalTierFilter(payload.orbitalShowcaseTierFilter ?? null);
      if (
        payload.activeWelcomeSlide &&
        payload.slideshowManualNonce &&
        payload.slideshowManualNonce !== lastManualNonceRef.current
      ) {
        lastManualNonceRef.current = payload.slideshowManualNonce;
        manualPinnedSlideRef.current = payload.activeWelcomeSlide;
        setActiveSlide(payload.activeWelcomeSlide);
      } else if (
        payload.scene === 'WELCOME' &&
        !payload.activeWelcomeSlide &&
        !payload.slideshowManualNonce &&
        manualPinnedSlideRef.current &&
        manualPinnedSlideRef.current !== explicitUrlSlide
      ) {
        manualPinnedSlideRef.current = explicitUrlSlide;
        setActiveSlide(explicitUrlSlide ?? allowedSlides[0]);
      }
    });
    return unsub;
  }, [isEmbeddedPreview, explicitUrlSlide, allowedSlides]);

  // Whenever slide enablement or page order changes, unpin stale manual previews & snap to allowed slides
  useEffect(() => {
    if (prevAllowedSlidesKeyRef.current !== allowedSlidesKey) {
      prevAllowedSlidesKeyRef.current = allowedSlidesKey;
      if (!isEmbeddedPreview || !previewSlideOverride) {
        manualPinnedSlideRef.current = explicitUrlSlide;
        if (!allowedSlides.includes(activeSlide)) {
          setActiveSlide(explicitUrlSlide ?? allowedSlides[0]);
        }
      }
    }
  }, [allowedSlidesKey, allowedSlides, activeSlide, explicitUrlSlide, isEmbeddedPreview, previewSlideOverride]);

  // Ensure activeSlide is in allowedSlides (only allow explicit URL ?slide= or temporary Overview live pin)
  useEffect(() => {
    if (explicitUrlSlide && manualPinnedSlideRef.current === explicitUrlSlide) {
      return;
    }
    if (isEmbeddedPreview && previewSlideOverride && manualPinnedSlideRef.current === previewSlideOverride) {
      return;
    }
    if (!allowedSlides.includes(activeSlide)) {
      if (
        (manualPinnedSlideRef.current === 'prize-winner-overview' &&
          activeSlide === 'prize-winner-overview') ||
        (manualPinnedSlideRef.current === 'orbital-prize-showcase' &&
          activeSlide === 'orbital-prize-showcase')
      ) {
        return;
      }
      manualPinnedSlideRef.current = null;
      setActiveSlide(allowedSlides[0]);
    }
  }, [allowedSlides, activeSlide, explicitUrlSlide, isEmbeddedPreview, previewSlideOverride]);

  // Clear timer safely
  const clearSlideTimer = useCallback(() => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  // Automatic slide rotation: strictly active ONLY when activeScene === 'WELCOME'
  useEffect(() => {
    clearSlideTimer();

    // 1. Immediately pause/stop when not in WELCOME state (e.g. active draw, countdown, ceremony)
    if (activeScene !== 'WELCOME') {
      return;
    }

    // 2. Pause if automatic slideshow is disabled or fewer than 2 slides are enabled
    if (!slideshowEnabled || allowedSlides.length < 2) {
      return;
    }

    // 3. Determine current slide duration
    const currentDurationSec =
      activeSlide === 'prizes'
        ? slideshowPage2Duration
        : activeSlide === 'orbital-prize-showcase'
          ? slideshowOrbitalShowcaseDuration
          : activeSlide === 'prize-winner-overview'
            ? slideshowOverviewDuration
            : slideshowBrandWelcomeDuration;
    const minMs = activeSlide === 'prize-winner-overview' ? 8000 : 10000;
    const durationMs = Math.max(minMs, currentDurationSec * 1000);

    timerRef.current = window.setTimeout(() => {
      setActiveSlide((prev) => {
        const nextIdx = (allowedSlides.indexOf(prev) + 1) % allowedSlides.length;
        return allowedSlides[nextIdx];
      });
    }, durationMs);

    return () => {
      clearSlideTimer();
    };
  }, [
    activeScene,
    activeSlide,
    slideshowEnabled,
    slideshowPage2Duration,
    slideshowBrandWelcomeDuration,
    slideshowOrbitalShowcaseDuration,
    slideshowOverviewDuration,
    allowedSlides,
    clearSlideTimer,
  ]);

  // Reset to first slide when returning to WELCOME from an active draw
  const prevSceneRef = useRef<CanonicalStageScene>(activeScene);
  useEffect(() => {
    if (prevSceneRef.current !== 'WELCOME' && activeScene === 'WELCOME') {
      manualPinnedSlideRef.current = explicitUrlSlide;
      setActiveSlide(explicitUrlSlide ?? allowedSlides[0]);
    }
    prevSceneRef.current = activeScene;
  }, [activeScene, allowedSlides, explicitUrlSlide]);

  // Overlapping synchronous transition variants based on configured style (fade, slide, or zoom)
  // Keeping mode="sync" + initial={false} prevents the split-second gap/flash between slides.
  const isOfficialBrandSlide =
    activeSlide === 'brand-welcome' ||
    activeSlide === 'orbital-prize-showcase' ||
    activeSlide === 'prize-winner-overview' ||
    activeSlide === 'prizes';

  const transitionVariants = useMemo(() => {
    const dur = Math.min(3.0, Math.max(0.4, slideshowTransitionDuration));
    if (slideshowTransitionStyle === 'slide') {
      return {
        initial: { opacity: 0, x: 60, scale: 1, zIndex: 2 },
        animate: { opacity: 1, x: 0, scale: 1, zIndex: 2 },
        exit: { opacity: 0, x: -60, scale: 1, zIndex: 1 },
        transition: { duration: dur, ease },
      };
    }
    if (slideshowTransitionStyle === 'zoom') {
      return {
        initial: { opacity: 0, x: 0, scale: 0.95, zIndex: 2 },
        animate: { opacity: 1, x: 0, scale: 1, zIndex: 2 },
        exit: { opacity: 0, x: 0, scale: 1.04, zIndex: 1 },
        transition: { duration: dur, ease },
      };
    }
    return {
      initial: { opacity: 0, x: 0, scale: 1, zIndex: 2 },
      animate: { opacity: 1, x: 0, scale: 1, zIndex: 2 },
      // Keep outgoing opaque beneath the incoming cross-dissolve so background/header never dip through.
      exit: { opacity: 0.999, x: 0, scale: 1, zIndex: 1 },
      transition: { duration: dur, ease },
    };
  }, [slideshowTransitionStyle, slideshowTransitionDuration]);

  return (
    <div
      className="welcome-slideshow-container"
      data-testid="welcome-slideshow"
      data-active-slide={activeSlide}
      data-active-page={
        activeSlide === 'brand-welcome'
          ? PAGE_1_MARATHON_BRAND_WELCOME
          : activeSlide === 'orbital-prize-showcase'
            ? PAGE_2_ORBITAL_PRIZE_SHOWCASE
            : activeSlide === 'prize-winner-overview'
              ? PAGE_3_PRIZE_WINNER_OVERVIEW
              : activeSlide
      }
      data-slideshow-enabled={slideshowEnabled ? 'true' : 'false'}
    >
      {isOfficialBrandSlide && (
        <div className="welcome-slideshow-brand-backdrop" aria-hidden="true">
          <img
            src={isEmbeddedPreview || contextEmbedded ? STAGE_BG_FHD : STAGE_BG_8K}
            alt=""
            decoding={isEmbeddedPreview || contextEmbedded ? 'async' : undefined}
            className="brand-welcome-bg-image"
            draggable={false}
          />
        </div>
      )}

      <AnimatePresence mode="sync" initial={false}>
        {activeSlide === 'brand-welcome' && (
          <motion.div
            key="slide-brand-welcome"
            className="welcome-slide welcome-slide-brand"
            data-testid="slide-brand-welcome"
            {...transitionVariants}
          >
            <MarathonBrandWelcomePage
              tagline={effectiveBranding.tagline}
              showTagline={effectiveBranding.showTagline}
            />
          </motion.div>
        )}

        {activeSlide === 'orbital-prize-showcase' && (
          <motion.div
            key="slide-orbital-prize-showcase"
            className="welcome-slide welcome-slide-orbital-showcase"
            data-testid="slide-orbital-prize-showcase"
            {...transitionVariants}
          >
            <OrbitalPrizeShowcasePage
              prizes={orbitalShowcasePrizes}
              tagline={effectiveBranding.tagline}
              showTagline={effectiveBranding.showTagline}
              animationSettings={animationSettings}
              stageScale={stageScale}
              previewGrandNonce={previewGrandNonce}
              isPaused={activeSlide !== 'orbital-prize-showcase'}
              tierFilter={effectiveOrbitalTierFilter}
              emptyMessage={orbitalEmptyMessage}
            />
          </motion.div>
        )}

        {activeSlide === 'prize-winner-overview' && (
          <motion.div
            key="slide-prize-winner-overview"
            className="welcome-slide welcome-slide-overview"
            data-testid="slide-prize-winner-overview"
            {...transitionVariants}
          >
            <PrizeWinnerOverviewPage
              prizes={prizes}
              confirmedWinners={confirmedWinners}
              eligiblePoolCount={runnerCount}
              preparedPrize={preparedPrize}
              animationSettings={animationSettings}
              isPaused={activeSlide !== 'prize-winner-overview' || activeScene !== 'WELCOME'}
            />
          </motion.div>
        )}

        {activeSlide === 'prizes' && (
          <motion.div
            key="slide-prizes"
            className="welcome-slide welcome-slide-prizes"
            data-testid="slide-prizes"
            {...transitionVariants}
          >
            <TodaysPrizesState
              prizes={orbitalShowcasePrizes}
              animationSettings={animationSettings}
              stageScale={stageScale}
              previewGrandNonce={previewGrandNonce}
              isPaused={activeSlide !== 'prizes'}
              emptyMessage={orbitalEmptyMessage}
            />
          </motion.div>
        )}
      </AnimatePresence>
    </div>
  );
};

export default WelcomeSlideshow;
