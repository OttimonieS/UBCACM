/**
 * BCA × CitraLand Marathon — THE GRAND DRAW: ORBIT TO REVEAL (GSAP Timelines)
 *
 * Continuous, interrupt-safe, configurable GSAP choreography combining the
 * Original BCA DrawBox (`ShuffleState`) with the 3-Card Vertical Slot & Digit Lock Reveal:
 * 1. BoxEntranceTimeline          — Closed BCA DrawBox stage entrance (READY)
 * 2. BibGatherTimeline            — Scene 01 Elliptical Orbit -> Scene 02 Gather into Open Box
 * 3. BoxShakeTimeline             — Lid floats open (-120px, -7deg) -> Snaps shut -> Box shakes with seam leak
 * 4. BoxOpeningTimeline           — Lid pops off (-520px, -32deg, opacity 0) with conic rays & golden flash -> 3-Card Reel emerges
 * 5. WinnerTicketRevealTimeline   — Scene 06 Final Winner Expansion, Backdrop Dimming & Golden Spotlight
 * 6. WinnerConfirmationTimeline   — Official Winner Confirmation Seal
 * 7. NextDrawTransitionTimeline   — Retracts winner & restores closed BCA DrawBox cleanly for next single draw
 *
 * Zero React state updates per animation frame; zero audio side effects.
 */

import gsap from 'gsap';
import type { DrawAnimationSettings, StageAudioCueMeta, StageAudioCueName } from '@/types';

export type StageAudioCueFn = (cue: StageAudioCueName, meta?: StageAudioCueMeta) => void;
import {
  DEFAULT_ANIMATION_SETTINGS,
  resolveDrawSchedule,
  resolveGrandPrizeExperienceSettings,
  sanitizeAnimationSettings,
} from '@/constants/animationSettings';
import { resolveBibCardExplosionSchedule } from '@/utils/presetAnimations';

/**
 * Explicit 8-state Winner Card Reveal & Celebration state machine:
 * 1. INITIAL
 * 2. NUMBER_ROLLING
 * 3. NUMBER_COMPLETED
 * 4. CHALLENGE_BADGE_REVEAL
 * 5. WINNER_NAME_REVEAL
 * 6. PRIZE_INFORMATION_REVEAL
 * 7. CELEBRATION
 * 8. WINNER_IDLE
 */
export type WinnerRevealAnimationState =
  | 'INITIAL'
  | 'NUMBER_ROLLING'
  | 'NUMBER_COMPLETED'
  | 'CHALLENGE_BADGE_REVEAL'
  | 'WINNER_NAME_REVEAL'
  | 'PRIZE_INFORMATION_REVEAL'
  | 'CELEBRATION'
  | 'WINNER_IDLE';

export const WINNER_REVEAL_STATE_ORDER: readonly WinnerRevealAnimationState[] = [
  'INITIAL',
  'NUMBER_ROLLING',
  'NUMBER_COMPLETED',
  'CHALLENGE_BADGE_REVEAL',
  'WINNER_NAME_REVEAL',
  'PRIZE_INFORMATION_REVEAL',
  'CELEBRATION',
  'WINNER_IDLE',
] as const;

export interface GrandBoxRefs {
  stageGroup: HTMLDivElement | null;
  backdropDimVeil: HTMLDivElement | null;
  boxAssembly: HTMLDivElement | null;
  boxShaker?: HTMLDivElement | null;
  boxGlow?: HTMLDivElement | null;
  boxRays?: HTMLDivElement | null;
  boxRays2?: HTMLDivElement | null;
  boxBody: HTMLDivElement | null;
  boxLid: HTMLDivElement | null;
  boxBow: HTMLSpanElement | HTMLDivElement | null;
  ribbonVertical: HTMLSpanElement | HTMLDivElement | null;
  seamGlow: HTMLSpanElement | HTMLDivElement | null;
  cavityGlow: HTMLDivElement | null;
  burstFlash: HTMLDivElement | null;
  floorShadow: HTMLDivElement | null;
  spotlight: HTMLDivElement | null;
  reelStageContainer: HTMLDivElement | null;
  winnerTicket: HTMLDivElement | null;
  winnerBibText: HTMLSpanElement | null;
  winnerMeta: HTMLDivElement | null;
  winnerHeaderLabel: HTMLDivElement | null;
  winnerCongratsLabel: HTMLDivElement | null;
  confirmedBadge: HTMLDivElement | null;
  // Staged Winner Reveal & Celebration Idle Refs
  winnerCategoryBadge?: HTMLSpanElement | HTMLDivElement | null;
  winnerOdometerRow?: HTMLDivElement | null;
  winnerBibSweep?: HTMLDivElement | null;
  winnerDividerEl?: HTMLDivElement | null;
  winnerNameEl?: HTMLDivElement | null;
  winnerNameShimmer?: HTMLSpanElement | HTMLDivElement | null;
  winnerPrizeRowEl?: HTMLDivElement | null;
  winnerPrizeLabelEl?: HTMLSpanElement | HTMLDivElement | null;
  winnerPrizeValueEl?: HTMLSpanElement | HTMLDivElement | null;
  winnerAmbientGlow?: HTMLDivElement | null;
  winnerBorderSweep?: HTMLDivElement | null;
  winnerCardParticles?: HTMLDivElement | null;
  onWinnerRevealStateChange?: ((state: WinnerRevealAnimationState) => void) | null;
  // Photorealistic 4-Asset Image Layers
  boxClosedLayer?: HTMLDivElement | null;
  boxOpenedLayer?: HTMLDivElement | null;
  boxOpenedBodyLayer?: HTMLDivElement | null;
  boxLidLayer?: HTMLDivElement | null;
  boxRadianceLayer?: HTMLDivElement | null;
  boxHitArea?: HTMLDivElement | HTMLButtonElement | null;
  // Enhanced Box Idle & Opening Layers
  boxSheenLayer?: HTMLDivElement | null;
  boxDynamicLightLayer?: HTMLDivElement | null;
  boxOpeningParticlesLayer?: HTMLDivElement | null;
  // Grand Prize Exclusive Box & Winner Celebration Layers
  boxLandingShockwave?: HTMLDivElement | null;
  boxOuterHaloLayer?: HTMLDivElement | null;
  boxFloatingGoldParticlesLayer?: HTMLDivElement | null;
  boxEnergyWaveLayer?: HTMLDivElement | null;
  boxGrandExplosionRing?: HTMLDivElement | null;
  winnerGrandBadge?: HTMLDivElement | HTMLSpanElement | null;
  winnerSparkleStars?: HTMLDivElement | null;
  winnerPrizeAccents?: HTMLDivElement | null;
  // Cinematic Flying Prize Showcase & Glossy Reflection Refs
  prizeShowcaseWrapper?: HTMLElement | null;
  prizeShowcaseHeader?: HTMLDivElement | null;
  prizeShowcaseCard?: HTMLElement | null;
  prizeShowcaseFloat?: HTMLDivElement | null;
  prizeGlossSweep?: HTMLDivElement | null;
  prizeTrailGlow?: HTMLDivElement | null;
  persistentPrizeDisplay?: HTMLDivElement | null;
}

export interface BibOrbitState {
  active: boolean;
  intakeComplete: boolean;
  conveyorRunId: number;
  streamAlpha: number;
  gatherProgress: number;
  orbitSpeed: number;
  convergence: number;
  cardAlpha: number;
  seamSparkIntensity: number;
  burstTriggerCount: number;
  celebrationRunId: number;
  winnerIdleCelebrationActive?: boolean;
  celebratedDrawKey?: string | null;
}

export function createInitialBibOrbitState(): BibOrbitState {
  return {
    active: false,
    intakeComplete: false,
    conveyorRunId: 0,
    streamAlpha: 0,
    gatherProgress: 0,
    orbitSpeed: 1,
    convergence: 0,
    cardAlpha: 0,
    seamSparkIntensity: 0,
    burstTriggerCount: 0,
    celebrationRunId: 0,
    winnerIdleCelebrationActive: false,
    celebratedDrawKey: null,
  };
}

/**
 * Synchronizes the authoritative WinnerRevealAnimationState onto DOM attributes and optional observer callback.
 */
export function setWinnerRevealStateAttribute(
  refs: GrandBoxRefs,
  state: WinnerRevealAnimationState
): void {
  if (refs.winnerTicket) {
    refs.winnerTicket.setAttribute('data-winner-reveal-state', state);
  }
  if (refs.reelStageContainer) {
    refs.reelStageContainer.setAttribute('data-winner-reveal-state', state);
  }
  if (refs.winnerCategoryBadge) {
    const badgeVisible =
      state === 'CHALLENGE_BADGE_REVEAL' ||
      state === 'WINNER_NAME_REVEAL' ||
      state === 'PRIZE_INFORMATION_REVEAL' ||
      state === 'CELEBRATION' ||
      state === 'WINNER_IDLE';
    refs.winnerCategoryBadge.setAttribute('data-badge-visible', badgeVisible ? 'true' : 'false');
  }
  refs.onWinnerRevealStateChange?.(state);
}

/**
 * Resets all Winner Card staged reveal & celebration idle elements back to `INITIAL`
 * so the next draw never inherits the previous winner's animation state.
 */
export function resetWinnerCardRevealState(
  refs: GrandBoxRefs,
  orbitState?: BibOrbitState
): void {
  setWinnerRevealStateAttribute(refs, 'INITIAL');

  if (orbitState) {
    orbitState.winnerIdleCelebrationActive = false;
  }

  if (refs.winnerCategoryBadge) {
    gsap.set(refs.winnerCategoryBadge, {
      opacity: 0,
      scale: 0.78,
      y: -6,
      boxShadow: 'none',
    });
  }
  if (refs.winnerOdometerRow) {
    gsap.set(refs.winnerOdometerRow, {
      scale: 1,
      filter: 'none',
    });
  }
  if (refs.winnerBibSweep) {
    gsap.set(refs.winnerBibSweep, {
      xPercent: -135,
      opacity: 0,
    });
  }
  if (refs.winnerDividerEl) {
    gsap.set(refs.winnerDividerEl, {
      scaleX: 0.25,
      opacity: 0,
    });
  }
  if (refs.winnerNameEl) {
    gsap.set(refs.winnerNameEl, {
      y: 16,
      scale: 0.92,
      opacity: 0,
    });
  }
  if (refs.winnerNameShimmer) {
    gsap.set(refs.winnerNameShimmer, {
      xPercent: -135,
      opacity: 0,
    });
  }
  if (refs.winnerPrizeLabelEl) {
    gsap.set(refs.winnerPrizeLabelEl, {
      y: 10,
      opacity: 0,
    });
  }
  if (refs.winnerPrizeValueEl) {
    gsap.set(refs.winnerPrizeValueEl, {
      y: 12,
      scale: 0.95,
      opacity: 0,
    });
  }
  if (refs.winnerAmbientGlow) {
    gsap.set(refs.winnerAmbientGlow, {
      opacity: 0,
      scale: 0.94,
    });
  }
  if (refs.winnerBorderSweep) {
    gsap.set(refs.winnerBorderSweep, {
      opacity: 0,
      rotation: 0,
    });
  }
  if (refs.winnerCardParticles) {
    gsap.set(refs.winnerCardParticles, {
      opacity: 0,
      y: 8,
    });
  }
  if (refs.winnerGrandBadge) {
    gsap.set(refs.winnerGrandBadge, {
      opacity: 0,
      scale: 0.78,
      y: -8,
    });
  }
  if (refs.winnerSparkleStars) {
    gsap.set(refs.winnerSparkleStars, {
      opacity: 0,
      scale: 0.9,
    });
  }
  if (refs.winnerPrizeAccents) {
    gsap.set(refs.winnerPrizeAccents, {
      opacity: 0,
      scaleX: 0.7,
    });
  }
}

const activeManagedTimelines = new Set<gsap.core.Timeline>();

function registerManagedTimeline(tl: gsap.core.Timeline): gsap.core.Timeline {
  activeManagedTimelines.add(tl);
  return tl;
}

function getReelStageBaseYPercent(
  reelStage: HTMLDivElement,
  isMultiDrawOverride?: boolean
): number {
  return isMultiDrawOverride || reelStage.classList.contains('is-multi-winner-stage')
    ? 0
    : -50;
}

/**
 * Safely kills all active GSAP tweens & managed timelines targeting the BCA DrawBox,
 * Flying Prize Showcase & Reel Stage elements in-place without snapping live transforms.
 */
export function killActiveBoxTweens(refs: GrandBoxRefs, orbitState?: BibOrbitState): void {
  if (activeManagedTimelines.size > 0) {
    for (const tl of activeManagedTimelines) {
      tl.kill();
    }
    activeManagedTimelines.clear();
  }

  const elements = [
    refs.stageGroup,
    refs.backdropDimVeil,
    refs.boxAssembly,
    refs.boxShaker,
    refs.boxGlow,
    refs.boxRays,
    refs.boxRays2,
    refs.boxBody,
    refs.boxLid,
    refs.boxBow,
    refs.ribbonVertical,
    refs.seamGlow,
    refs.cavityGlow,
    refs.burstFlash,
    refs.floorShadow,
    refs.spotlight,
    refs.reelStageContainer,
    refs.winnerTicket,
    refs.winnerMeta,
    refs.winnerHeaderLabel,
    refs.winnerCongratsLabel,
    refs.confirmedBadge,
    refs.winnerCategoryBadge,
    refs.winnerOdometerRow,
    refs.winnerBibSweep,
    refs.winnerDividerEl,
    refs.winnerNameEl,
    refs.winnerNameShimmer,
    refs.winnerPrizeRowEl,
    refs.winnerPrizeLabelEl,
    refs.winnerPrizeValueEl,
    refs.winnerAmbientGlow,
    refs.winnerBorderSweep,
    refs.winnerCardParticles,
    refs.winnerGrandBadge,
    refs.winnerSparkleStars,
    refs.winnerPrizeAccents,
    refs.boxClosedLayer,
    refs.boxOpenedLayer,
    refs.boxOpenedBodyLayer,
    refs.boxLidLayer,
    refs.boxRadianceLayer,
    refs.boxHitArea,
    refs.boxSheenLayer,
    refs.boxDynamicLightLayer,
    refs.boxOpeningParticlesLayer,
    refs.boxLandingShockwave,
    refs.boxOuterHaloLayer,
    refs.boxFloatingGoldParticlesLayer,
    refs.boxEnergyWaveLayer,
    refs.boxGrandExplosionRing,
    refs.prizeShowcaseWrapper,
    refs.prizeShowcaseHeader,
    refs.prizeShowcaseCard,
    refs.prizeShowcaseFloat,
    refs.prizeGlossSweep,
    refs.prizeTrailGlow,
  ].filter(Boolean);

  if (elements.length > 0) {
    gsap.killTweensOf(elements);
  }
  if (orbitState) {
    gsap.killTweensOf(orbitState);
  }
}

/**
 * Prepares the box for a seamless state transition (e.g. Idle -> Countdown -> Box Animation -> Opening)
 * by halting active timelines IN-PLACE without resetting `boxAssembly`, `boxShaker`, `boxGlow`,
 * or `floorShadow` transforms. Ensures zero visual jump or gap between consecutive animations.
 */
export function prepareBoxForSeamlessTransition(
  refs: GrandBoxRefs,
  orbitState?: BibOrbitState,
  options?: { preservePrizeShowcase?: boolean }
): void {
  killActiveBoxTweens(refs, orbitState);

  if (orbitState) {
    orbitState.active = false;
    orbitState.intakeComplete = false;
    orbitState.streamAlpha = 0;
    orbitState.cardAlpha = 0;
    orbitState.gatherProgress = 0;
    orbitState.orbitSpeed = 1;
    orbitState.convergence = 0;
    orbitState.seamSparkIntensity = 0;
    orbitState.winnerIdleCelebrationActive = false;
  }

  // Never allow an interrupted flying prize showcase card to remain stuck/frozen on screen
  if (!options?.preservePrizeShowcase) {
    if (refs.prizeShowcaseWrapper) {
      gsap.set(refs.prizeShowcaseWrapper, { opacity: 0 });
    }
    if (refs.prizeShowcaseCard) {
      gsap.set(refs.prizeShowcaseCard, { opacity: 0 });
    }
    if (refs.prizeShowcaseHeader) {
      gsap.set(refs.prizeShowcaseHeader, { opacity: 0 });
    }
    if (refs.prizeTrailGlow) {
      gsap.set(refs.prizeTrailGlow, { opacity: 0 });
    }
  }

  if (refs.backdropDimVeil) {
    gsap.set(refs.backdropDimVeil, { opacity: 0 });
  }
  if (refs.burstFlash) {
    gsap.set(refs.burstFlash, { opacity: 0, scale: 1 });
  }
  if (refs.reelStageContainer) {
    gsap.set(refs.reelStageContainer, {
      yPercent: getReelStageBaseYPercent(refs.reelStageContainer),
      y: 84,
      scale: 0.86,
      opacity: 0,
    });
  }
  if (refs.winnerTicket) {
    gsap.set(refs.winnerTicket, { y: 0, scale: 1, opacity: 0, rotation: 0 });
  }
  if (refs.winnerMeta) {
    gsap.set(refs.winnerMeta, { y: 12, opacity: 0 });
  }
  if (refs.winnerHeaderLabel) {
    gsap.set(refs.winnerHeaderLabel, { y: -8, opacity: 0 });
  }
  if (refs.winnerCongratsLabel) {
    gsap.set(refs.winnerCongratsLabel, { y: 8, opacity: 0 });
  }
  if (refs.confirmedBadge) {
    gsap.set(refs.confirmedBadge, { scale: 0.85, opacity: 0 });
  }
  resetWinnerCardRevealState(refs, orbitState);
}

/**
 * Resets the Original BCA DrawBox immediately into its clean CLOSED resting posture at stage center.
 */
export function resetBoxToClosedPosture(refs: GrandBoxRefs, orbitState?: BibOrbitState): void {
  killActiveBoxTweens(refs, orbitState);

  if (orbitState) {
    // Closed resting posture: strictly zero bib cards active on stage
    orbitState.active = false;
    orbitState.intakeComplete = false;
    orbitState.streamAlpha = 0;
    orbitState.cardAlpha = 0;
    orbitState.gatherProgress = 0;
    orbitState.orbitSpeed = 1;
    orbitState.convergence = 0;
    orbitState.seamSparkIntensity = 0;
    orbitState.winnerIdleCelebrationActive = false;
  }

  if (refs.backdropDimVeil) {
    gsap.set(refs.backdropDimVeil, { opacity: 0 });
  }
  if (refs.boxAssembly) {
    gsap.set(refs.boxAssembly, {
      x: 0,
      y: 0,
      rotation: 0,
      rotationX: 0,
      rotationY: 0,
      rotationZ: 0,
      scaleX: 1,
      scaleY: 1,
      opacity: 1,
      transformOrigin: '50% 88%',
    });
  }
  if (refs.boxShaker) {
    gsap.set(refs.boxShaker, {
      x: 0,
      y: 0,
      rotation: 0,
      scaleX: 1,
      scaleY: 1,
      transformOrigin: '50% 88%',
    });
  }
  if (refs.boxGlow) {
    gsap.set(refs.boxGlow, { x: 0, y: 0, opacity: 0.85, scale: 1 });
  }
  if (refs.boxRays) {
    gsap.set(refs.boxRays, { opacity: 0, scale: 0.1, rotation: 0 });
  }
  if (refs.boxRays2) {
    gsap.set(refs.boxRays2, { opacity: 0, scale: 0.1, rotation: 8 });
  }
  if (refs.boxBody) {
    gsap.set(refs.boxBody, { y: 0, scaleX: 1, scaleY: 1, opacity: 1 });
  }
  if (refs.boxLid) {
    gsap.set(refs.boxLid, { x: 0, y: 0, rotation: 0, rotationX: 0, scale: 1, opacity: 1 });
  }
  if (refs.boxBow) {
    gsap.set(refs.boxBow, { x: 0, y: 0, rotation: 0, scale: 1 });
  }
  if (refs.ribbonVertical) {
    gsap.set(refs.ribbonVertical, { scaleX: 1, opacity: 1 });
  }
  if (refs.seamGlow) {
    gsap.set(refs.seamGlow, { opacity: 0, scaleX: 1, scaleY: 1 });
  }
  if (refs.cavityGlow) {
    gsap.set(refs.cavityGlow, { opacity: 0, scale: 0.8 });
  }
  if (refs.burstFlash) {
    gsap.set(refs.burstFlash, { opacity: 0, scale: 1 });
  }
  if (refs.floorShadow) {
    gsap.set(refs.floorShadow, { y: 0, scaleX: 1, scaleY: 1, opacity: 0.88 });
  }
  if (refs.spotlight) {
    gsap.set(refs.spotlight, { opacity: 0.85, scale: 1 });
  }
  if (refs.reelStageContainer) {
    gsap.set(refs.reelStageContainer, {
      yPercent: getReelStageBaseYPercent(refs.reelStageContainer),
      y: 84,
      scale: 0.86,
      opacity: 0,
    });
  }
  if (refs.winnerTicket) {
    gsap.set(refs.winnerTicket, { y: 0, scale: 1, opacity: 0, rotation: 0 });
  }
  if (refs.winnerMeta) {
    gsap.set(refs.winnerMeta, { y: 12, opacity: 0 });
  }
  if (refs.winnerHeaderLabel) {
    gsap.set(refs.winnerHeaderLabel, { y: -8, opacity: 0 });
  }
  if (refs.winnerCongratsLabel) {
    gsap.set(refs.winnerCongratsLabel, { y: 8, opacity: 0 });
  }
  if (refs.confirmedBadge) {
    gsap.set(refs.confirmedBadge, { scale: 0.85, opacity: 0 });
  }
  resetWinnerCardRevealState(refs, orbitState);
  // Photorealistic Gift Box Image Layers
  if (refs.boxClosedLayer) {
    gsap.set(refs.boxClosedLayer, { x: 0, y: 0, opacity: 1, scale: 1 });
  }
  if (refs.boxOpenedLayer) {
    gsap.set(refs.boxOpenedLayer, { opacity: 0 });
  }
  if (refs.boxOpenedBodyLayer) {
    gsap.set(refs.boxOpenedBodyLayer, { x: 0, y: 0, opacity: 0, scale: 1 });
  }
  if (refs.boxLidLayer) {
    gsap.set(refs.boxLidLayer, { x: 0, y: 155, rotation: 10, scale: 0.96, opacity: 0 });
  }
  if (refs.boxRadianceLayer) {
    gsap.set(refs.boxRadianceLayer, { opacity: 0, scale: 0.72 });
  }
  if (refs.boxSheenLayer) {
    gsap.set(refs.boxSheenLayer, { xPercent: -135, yPercent: -90, opacity: 0 });
  }
  if (refs.boxDynamicLightLayer) {
    gsap.set(refs.boxDynamicLightLayer, { opacity: 0.52, scale: 1, rotation: 0 });
  }
  if (refs.boxOpeningParticlesLayer) {
    gsap.set(refs.boxOpeningParticlesLayer, { opacity: 0, y: 18, scale: 0.84 });
  }
  if (refs.boxLandingShockwave) {
    gsap.set(refs.boxLandingShockwave, { opacity: 0, scale: 0.45 });
  }
  if (refs.boxOuterHaloLayer) {
    gsap.set(refs.boxOuterHaloLayer, { opacity: 0.72, scale: 1 });
  }
  if (refs.boxFloatingGoldParticlesLayer) {
    gsap.set(refs.boxFloatingGoldParticlesLayer, { opacity: 0, y: 0, scale: 1 });
  }
  if (refs.boxEnergyWaveLayer) {
    gsap.set(refs.boxEnergyWaveLayer, { opacity: 0, scale: 0.82 });
  }
  if (refs.boxGrandExplosionRing) {
    gsap.set(refs.boxGrandExplosionRing, { opacity: 0, scale: 0.35, rotation: 0 });
  }
  if (refs.prizeShowcaseWrapper) {
    gsap.set(refs.prizeShowcaseWrapper, { opacity: 0 });
  }
}

/**
 * 0. BoxIdleTimeline
 * Continuous, premium idle animation for the closed gift box during idle / DRAW_PREPARATION / READY:
 * - Gentle floating & vertical bobbing (sine.inOut y: -11px <-> 0px)
 * - Subtle 3D rotation / tilt & breathing scale variation (1.0 <-> 1.016)
 * - Soft ambient glow surrounding the box & subtle dynamic lighting
 * - Occasional diagonal light reflections across the box surface (`boxSheenLayer`)
 * - Subtle periodic anticipation micro-wobble (`repeatDelay: 4.2`)
 * - Refined grounded shadow movement (`floorShadow`) scaling inversely with floating height
 * - When `isGrandPrize` and Grand Prize Experience is enabled:
 *   - Multi-layered golden ambient halo (`boxOuterHaloLayer`) scaled by `ambientGlowIntensity` & `radialGlowSize`
 *   - Floating gold particles (`boxFloatingGoldParticlesLayer`) around the box
 *   - Subtle energy waves emerging from the box (`boxEnergyWaveLayer`)
 *   - Enhanced 3D idle motion scaled by `boxIdleAnimationIntensity`
 */
export function BoxIdleTimeline(
  refs: GrandBoxRefs,
  rawSettings?: Partial<DrawAnimationSettings> | null,
  isGrandPrize: boolean = false
): gsap.core.Timeline {
  const cfg = sanitizeAnimationSettings(rawSettings);
  const gp = resolveGrandPrizeExperienceSettings(cfg);
  const isGrandActive = Boolean(isGrandPrize && gp.enabled);
  const idleFactor = isGrandActive
    ? Math.max(0.35, Math.min(1.6, gp.boxIdleAnimationIntensity / 85))
    : 1;
  const ambientFactor = isGrandActive ? gp.ambientGlowIntensity / 100 : 0.85;
  const radialScale = isGrandActive ? gp.radialGlowSize / 100 : 1;
  const allowLightSweeps = isGrandActive ? gp.enableAnimatedLightSweeps : true;

  const tl = registerManagedTimeline(gsap.timeline());
  const assembly = refs.boxAssembly;
  const shaker = refs.boxShaker ?? refs.boxAssembly;
  const shadow = refs.floorShadow;
  const glow = refs.boxGlow;
  const outerHalo = refs.boxOuterHaloLayer;
  const floatParticles = refs.boxFloatingGoldParticlesLayer;
  const energyWave = refs.boxEnergyWaveLayer;
  const sheen = refs.boxSheenLayer;
  const dynamicLight = refs.boxDynamicLightLayer;
  const seam = refs.seamGlow;

  const floatDur = isGrandActive ? 2.1 : 2.3;

  if (shaker) {
    // 1. Gentle floating & vertical bobbing: smooth sine wave oscillation
    const floatTween = gsap.to(shaker, {
      y: -(isGrandActive ? 14 : 11) * idleFactor,
      duration: floatDur,
      ease: 'sine.inOut',
      yoyo: true,
      repeat: -1,
    });
    tl.add(floatTween, 0);

    // 2. Subtle periodic anticipation micro-wobble every ~4.2 seconds
    const wobbleTl = registerManagedTimeline(
      gsap.timeline({ repeat: -1, repeatDelay: 4.2 })
    );
    const wAmp = isGrandActive ? 1.35 * idleFactor : 1;
    wobbleTl.to(shaker, {
      keyframes: [
        { x: -1.8 * wAmp, rotation: -0.45 * wAmp, duration: 0.09, ease: 'sine.inOut' },
        { x: 2.0 * wAmp, rotation: 0.5 * wAmp, duration: 0.09, ease: 'sine.inOut' },
        { x: -1.2 * wAmp, rotation: -0.28 * wAmp, duration: 0.09, ease: 'sine.inOut' },
        { x: 0, rotation: 0, duration: 0.12, ease: 'sine.out' },
      ],
    });
    tl.add(wobbleTl, 1.6);
  }

  // 3. Subtle 3D rotation / tilt and breathing-like scale variation
  if (assembly) {
    const breathScale = 1 + (isGrandActive ? 0.024 : 0.016) * idleFactor;
    const tiltBreathTween = gsap.to(assembly, {
      scaleX: breathScale,
      scaleY: breathScale,
      rotationZ: (isGrandActive ? 1.25 : 0.85) * idleFactor,
      rotationX: (isGrandActive ? 2.4 : 1.6) * idleFactor,
      rotationY: -(isGrandActive ? 3.2 : 2.0) * idleFactor,
      duration: floatDur,
      ease: 'sine.inOut',
      yoyo: true,
      repeat: -1,
    });
    tl.add(tiltBreathTween, 0);
  }

  // 4. Refined grounded contact shadow synchronized inversely with floating height
  if (shadow) {
    const shadowTween = gsap.to(shadow, {
      scaleX: 0.86,
      scaleY: 0.82,
      opacity: 0.56,
      duration: floatDur,
      ease: 'sine.inOut',
      yoyo: true,
      repeat: -1,
    });
    tl.add(shadowTween, 0);
  }

  // 5. Soft directional environmental lighting wash (BCA blue / teal — no harsh circular halo)
  if (glow) {
    const glowTween = gsap.to(glow, {
      opacity: isGrandActive ? Math.min(0.86, 0.78 * ambientFactor) : 0.74,
      scale: isGrandActive ? 1.04 * radialScale : 1.02,
      y: -5,
      duration: floatDur,
      ease: 'sine.inOut',
      yoyo: true,
      repeat: -1,
    });
    tl.add(glowTween, 0);
  }

  // 5B. Grand Prize Exclusive Layered Studio Backlight, Subtle Sparks & Emerging Energy
  if (isGrandActive && outerHalo) {
    gsap.set(outerHalo, { opacity: 0.44 * ambientFactor, scale: 0.96 * radialScale });
    const haloTween = gsap.to(outerHalo, {
      opacity: Math.min(0.68, 0.58 * ambientFactor),
      scale: 1.04 * radialScale,
      duration: floatDur,
      ease: 'sine.inOut',
      yoyo: true,
      repeat: -1,
    });
    tl.add(haloTween, 0);
  }

  if (isGrandActive && floatParticles) {
    gsap.set(floatParticles, { opacity: Math.min(0.76, (gp.goldenParticleQuantity / 90) * 0.72), y: 4 });
    const floatGoldTween = gsap.to(floatParticles, {
      y: -14,
      scale: 1.06,
      duration: 2.5,
      ease: 'sine.inOut',
      yoyo: true,
      repeat: -1,
    });
    tl.add(floatGoldTween, 0);
  }

  if (isGrandActive && energyWave) {
    const energyTl = registerManagedTimeline(
      gsap.timeline({ repeat: -1, repeatDelay: 1.8 })
    );
    energyTl.fromTo(
      energyWave,
      { opacity: 0, scale: 0.78 },
      {
        keyframes: [
          { opacity: Math.min(0.85, 0.75 * ambientFactor), scale: 1.04, duration: 0.7, ease: 'sine.out' },
          { opacity: 0, scale: 1.28, duration: 0.9, ease: 'power2.out' },
        ],
      }
    );
    tl.add(energyTl, 0.35);
  }

  // 6. Subtle dynamic rim & top lighting
  if (dynamicLight) {
    const lightTween = gsap.to(dynamicLight, {
      opacity: isGrandActive ? Math.min(1, 0.96 * ambientFactor) : 0.84,
      scale: isGrandActive ? 1.1 : 1.05,
      rotation: 3,
      duration: 2.3,
      ease: 'sine.inOut',
      yoyo: true,
      repeat: -1,
    });
    tl.add(lightTween, 0);
  }

  if (seam) {
    const seamTween = gsap.to(seam, {
      opacity: isGrandActive ? 0.45 : 0.24,
      scaleY: isGrandActive ? 1.28 : 1.12,
      duration: 2.3,
      ease: 'sine.inOut',
      yoyo: true,
      repeat: -1,
    });
    tl.add(seamTween, 0);
  }

  // 7. Occasional diagonal light reflections across the box surface
  if (sheen && allowLightSweeps) {
    const sheenTl = registerManagedTimeline(
      gsap.timeline({ repeat: -1, repeatDelay: isGrandActive ? 2.4 : 3.4 })
    );
    sheenTl.fromTo(
      sheen,
      { xPercent: -135, yPercent: -90, opacity: 0 },
      {
        keyframes: [
          {
            xPercent: -10,
            yPercent: 0,
            opacity: isGrandActive ? 0.92 : 0.72,
            duration: 0.68,
            ease: 'sine.in',
          },
          { xPercent: 135, yPercent: 90, opacity: 0, duration: 0.78, ease: 'sine.out' },
        ],
      }
    );
    tl.add(sheenTl, 0.75);
  }

  return tl;
}

/**
 * BoxPresentationOpeningTimeline
 * Cinematic 7-step presentation opening sequence (strictly visual, never draws):
 * Flows directly from the live idle animation state without any reset jump:
 * 1. Box compresses smoothly from its current floating posture (anticipation / squash ~0.24s)
 * 2. Box lid lifts upward with natural physical tilt
 * 3. Ribbon & dynamic lighting react naturally to the movement
 * 4. Golden light & subtle energy motes emerge from inside the box cavity
 * 5. Lid continues opening into suspended hover
 * 6. Interior of the box becomes visible (`Box_Bottom_Open.png`)
 * 7. Box settles into its final opened position with gentle open hover
 */
export function BoxPresentationOpeningTimeline(
  refs: GrandBoxRefs,
  onComplete?: () => void
): gsap.core.Timeline {
  killActiveBoxTweens(refs);
  const tl = registerManagedTimeline(
    gsap.timeline({
      onComplete: () => {
        onComplete?.();
      },
    })
  );

  const assembly = refs.boxAssembly;
  const shaker = refs.boxShaker ?? refs.boxAssembly;
  const closed = refs.boxClosedLayer;
  const body = refs.boxOpenedBodyLayer;
  const lid = refs.boxLidLayer;
  const radiance = refs.boxRadianceLayer;
  const particles = refs.boxOpeningParticlesLayer;
  const dynamicLight = refs.boxDynamicLightLayer;
  const shadow = refs.floorShadow;
  const glow = refs.boxGlow;

  // Smoothly blend shaker from its current idle floating offset to center during anticipation squash (zero snap!)
  if (shaker && shaker !== assembly) {
    tl.to(
      shaker,
      {
        x: 0,
        y: 0,
        rotation: 0,
        duration: 0.22,
        ease: 'power2.inOut',
      },
      0
    );
  }

  // Step 1: Closed box performs smooth anticipation compression from current idle posture
  if (assembly) {
    tl.to(
      assembly,
      {
        x: 0,
        y: 6,
        rotation: 0,
        rotationX: 0,
        rotationY: 0,
        rotationZ: 0,
        scaleX: 1.032,
        scaleY: 0.968,
        duration: 0.22,
        ease: 'power2.in',
      },
      0
    );
  }

  if (shadow) {
    tl.to(
      shadow,
      {
        scaleX: 1.06,
        scaleY: 1.04,
        opacity: 0.94,
        duration: 0.22,
        ease: 'power2.in',
      },
      0
    );
  }

  // Step 2: Golden illumination behind box increases (`Gold_Elipse.png`)
  if (glow) {
    tl.to(
      glow,
      {
        opacity: 0.96,
        y: -26,
        scale: 1.06,
        duration: 0.55,
        ease: 'power2.out',
      },
      0.06
    );
  }

  if (dynamicLight) {
    tl.to(
      dynamicLight,
      {
        opacity: 0.95,
        scale: 1.1,
        duration: 0.48,
        ease: 'power2.out',
      },
      0.08
    );
  }

  const tLift = 0.22;
  if (assembly) {
    tl.to(
      assembly,
      {
        y: 0,
        scaleX: 1,
        scaleY: 1,
        duration: 0.38,
        ease: 'back.out(1.7)',
      },
      tLift
    );
  }

  if (shadow) {
    tl.to(
      shadow,
      {
        scaleX: 0.98,
        scaleY: 0.98,
        opacity: 0.86,
        duration: 0.38,
        ease: 'power2.out',
      },
      tLift
    );
  }

  // Step 3: Transition smoothly into stationary open box body (`Box_Bottom_Open.png`)
  if (closed && body) {
    tl.to(body, { opacity: 1, duration: 0.22, ease: 'power2.out' }, tLift);
    tl.to(closed, { opacity: 0, duration: 0.22, ease: 'power2.out' }, tLift);
  }

  // Steps 4, 5 & 7: Separate & lift independent `Box_Lid_Open.png` vertically with natural tilt into suspended open posture
  if (lid) {
    tl.fromTo(
      lid,
      { x: 0, y: 155, rotation: 10, scale: 0.96, opacity: 0 },
      { opacity: 1, duration: 0.14, ease: 'power2.out' },
      tLift
    );
    tl.to(
      lid,
      {
        x: 0,
        y: 0,
        rotation: 0,
        scale: 1,
        duration: 0.66,
        ease: 'expo.out',
      },
      tLift
    );
  }

  // Step 6: Golden light & subtle energy particles emerge from inside the open cavity
  if (radiance) {
    tl.fromTo(
      radiance,
      { opacity: 0, scale: 0.72 },
      {
        opacity: 0.76,
        scale: 1.05,
        duration: 0.52,
        ease: 'power2.out',
      },
      tLift + 0.06
    );
    tl.to(
      radiance,
      {
        opacity: 0.62,
        scale: 1.0,
        duration: 0.45,
        ease: 'sine.out',
      },
      tLift + 0.62
    );
  }

  if (particles) {
    tl.fromTo(
      particles,
      { opacity: 0, y: 18, scale: 0.84 },
      {
        opacity: 0.9,
        y: -14,
        scale: 1.04,
        duration: 0.62,
        ease: 'power2.out',
      },
      tLift + 0.08
    );
  }

  return tl;
}

/**
 * BoxPresentationResetTimeline
 * Smooth reverse transition back to closed state (`Box_Closed.png`):
 * - Interior golden radiance fades smoothly
 * - Independent `Box_Lid_Open.png` lowers onto the box body
 * - `Box_Closed.png` crossfades seamlessly back in
 */
export function BoxPresentationResetTimeline(
  refs: GrandBoxRefs,
  onComplete?: () => void
): gsap.core.Timeline {
  killActiveBoxTweens(refs);
  const tl = registerManagedTimeline(
    gsap.timeline({
      onComplete: () => {
        onComplete?.();
      },
    })
  );

  const assembly = refs.boxAssembly;
  const closed = refs.boxClosedLayer;
  const body = refs.boxOpenedBodyLayer;
  const lid = refs.boxLidLayer;
  const radiance = refs.boxRadianceLayer;
  const particles = refs.boxOpeningParticlesLayer;
  const glow = refs.boxGlow;

  if (radiance) {
    tl.to(radiance, { opacity: 0, scale: 0.78, duration: 0.3, ease: 'power2.in' }, 0);
  }
  if (particles) {
    tl.to(particles, { opacity: 0, y: 12, scale: 0.84, duration: 0.26, ease: 'power2.in' }, 0);
  }

  if (lid) {
    tl.to(
      lid,
      {
        y: -10,
        rotation: -1.5,
        duration: 0.18,
        ease: 'power2.out',
      },
      0.04
    );
    tl.to(
      lid,
      {
        x: 0,
        y: 155,
        rotation: 10,
        scale: 0.96,
        duration: 0.44,
        ease: 'back.out(1.6)',
      },
      0.22
    );
    tl.to(lid, { opacity: 0, duration: 0.18 }, 0.48);
  }

  if (closed) {
    tl.to(closed, { opacity: 1, duration: 0.26, ease: 'power2.out' }, 0.44);
  }
  if (body) {
    tl.to(body, { opacity: 0, duration: 0.2 }, 0.48);
  }

  if (glow) {
    tl.to(glow, { opacity: 0.85, y: 0, scale: 1, duration: 0.4, ease: 'sine.out' }, 0.22);
  }

  if (assembly) {
    tl.to(
      assembly,
      {
        keyframes: [
          { y: 3, scaleX: 1.015, scaleY: 0.985, duration: 0.12, ease: 'power2.out' },
          { y: 0, scaleX: 1, scaleY: 1, duration: 0.24, ease: 'sine.out' },
        ],
      },
      0.56
    );
  }

  return tl;
}

/**
 * 1A. PrizeShowcaseSequenceTimeline
 * Dedicated 4-phase full-viewport cinematic flying prize presentation before the Prize Box drops:
 * - Phase A (0.00s .. 1.32s): Prize starts completely beyond the extreme LEFT edge and flies across the full width on a smooth 3D curved orbital trajectory
 * - Phase B (1.32s .. 6.32s, exact 5.0s hold): Stabilizes large at CENTER with gentle floating & slight zoom-in emphasis
 * - Phase C (during Phase B): Diagonal glossy light reflection travels smoothly across the prize surface
 * - Phase D (6.32s .. 7.50s): Gradually zooms out and accelerates toward the RIGHT across the full screen until completely off-screen beyond the right edge
 */
export const PRIZE_ENTRANCE_DURATION_SEC = 1.32;
export const PRIZE_CENTER_HOLD_DURATION_SEC = 5.0;
export const PRIZE_EXIT_DURATION_SEC = 1.18;

export function PrizeShowcaseSequenceTimeline(
  refs: GrandBoxRefs,
  rawSettings?: Partial<DrawAnimationSettings> | null,
  isGrandPrize: boolean = false,
  onAudioCue?: StageAudioCueFn
): gsap.core.Timeline {
  const cfg = sanitizeAnimationSettings(rawSettings);
  const gp = resolveGrandPrizeExperienceSettings(cfg);
  const grandActive = isGrandPrize && gp.enabled;
  const configuredHoldSec =
    typeof cfg.prizePreviewHoldDuration === 'number' && Number.isFinite(cfg.prizePreviewHoldDuration)
      ? Math.max(0, cfg.prizePreviewHoldDuration)
      : PRIZE_CENTER_HOLD_DURATION_SEC;
  const holdDurSec = grandActive
    ? Math.max(0, gp.prizeRevealDuration)
    : configuredHoldSec;

  const tl = registerManagedTimeline(gsap.timeline());
  const wrapper = refs.prizeShowcaseWrapper;
  const header = refs.prizeShowcaseHeader;
  const card = refs.prizeShowcaseCard;
  const floatAnchor = refs.prizeShowcaseFloat;
  const gloss = refs.prizeGlossSweep;
  const trail = refs.prizeTrailGlow;

  if (!card || holdDurSec <= 0) {
    if (wrapper) gsap.set(wrapper, { opacity: 0 });
    return tl;
  }

  // Measure actual unscaled Stage Room width & card dimensions so flight reaches true screen edges
  const stageContainerW = wrapper && wrapper.offsetWidth > 400 ? wrapper.offsetWidth : 1920;
  const cardOuterW = card.offsetWidth > 140 ? card.offsetWidth : 590;
  const offscreenX = Math.round(Math.max(1520, stageContainerW * 0.5 + cardOuterW * 0.72 + 220));
  const startLeftX = -offscreenX;
  const exitRightX = offscreenX;

  const tHoldStart = PRIZE_ENTRANCE_DURATION_SEC;
  const tExitStart = tHoldStart + holdDurSec;
  const tExitEnd = tExitStart + PRIZE_EXIT_DURATION_SEC;

  if (onAudioCue) {
    tl.call(() => onAudioCue('prize_whoosh', { isGrand: grandActive }), [], 0.04);
    tl.call(() => onAudioCue('prize_whoosh', { isGrand: grandActive }), [], tExitStart + 0.05);
  }

  if (wrapper) {
    gsap.set(wrapper, { opacity: 1 });
  }
  if (header) {
    gsap.set(header, { y: -24, opacity: 0 });
  }
  if (floatAnchor) {
    gsap.set(floatAnchor, {
      x: 0,
      y: 0,
      rotationX: 0,
      rotationY: 0,
      rotationZ: 0,
    });
  }
  gsap.set(card, {
    x: startLeftX,
    y: 52,
    z: -260,
    rotationY: 32,
    rotationX: 6,
    rotationZ: -7.5,
    scale: 0.72,
    opacity: 0,
    transformPerspective: 1500,
    transformOrigin: '50% 50%',
  });
  if (trail) {
    gsap.set(trail, {
      x: startLeftX - 40,
      y: 44,
      scaleX: 1.5,
      scaleY: 0.94,
      rotation: -5,
      opacity: 0,
    });
  }
  if (gloss) {
    gsap.set(gloss, { xPercent: -130, yPercent: -110, opacity: 0 });
  }

  // Phase A: Full-width Entrance from outside EXTREME LEFT edge along curved orbital arc
  tl.to(
    card,
    {
      keyframes: [
        {
          x: Math.round(startLeftX * 0.76),
          y: 12,
          z: -165,
          rotationY: 25,
          rotationX: 5,
          rotationZ: -5.5,
          scale: 0.81,
          opacity: 1,
          duration: PRIZE_ENTRANCE_DURATION_SEC * 0.14,
          ease: 'sine.out',
        },
        {
          x: Math.round(startLeftX * 0.36),
          y: -62,
          z: -42,
          rotationY: 13,
          rotationX: 3.2,
          rotationZ: -2.6,
          scale: 0.93,
          opacity: 1,
          duration: PRIZE_ENTRANCE_DURATION_SEC * 0.36,
          ease: 'sine.inOut',
        },
        {
          x: 0,
          y: 0,
          z: 0,
          rotationY: 0,
          rotationX: 0,
          rotationZ: 0,
          scale: 1.0,
          opacity: 1,
          duration: PRIZE_ENTRANCE_DURATION_SEC * 0.5,
          ease: 'power3.out',
        },
      ],
    },
    0
  );

  if (trail) {
    tl.to(
      trail,
      {
        keyframes: [
          {
            x: Math.round(startLeftX * 0.78),
            y: 10,
            scaleX: 1.46,
            scaleY: 0.98,
            rotation: -4,
            opacity: 0.65,
            duration: PRIZE_ENTRANCE_DURATION_SEC * 0.14,
            ease: 'sine.out',
          },
          {
            x: Math.round(startLeftX * 0.38),
            y: -56,
            scaleX: 1.32,
            scaleY: 1.04,
            rotation: -2,
            opacity: 0.78,
            duration: PRIZE_ENTRANCE_DURATION_SEC * 0.36,
            ease: 'sine.inOut',
          },
          {
            x: 0,
            y: 0,
            scaleX: 1.0,
            scaleY: 1.0,
            rotation: 0,
            opacity: grandActive ? 0.58 : 0.42,
            duration: PRIZE_ENTRANCE_DURATION_SEC * 0.5,
            ease: 'power3.out',
          },
        ],
      },
      0
    );
  }

  if (header) {
    tl.to(
      header,
      {
        y: 0,
        opacity: 1,
        duration: 0.68,
        ease: 'power3.out',
      },
      0.32
    );
  }

  // Phase B: Center Presentation — hold at center for holdDurSec with slight zoom-in & floating
  tl.to(
    card,
    {
      scale: grandActive ? 1.085 : 1.068,
      duration: holdDurSec,
      ease: 'sine.inOut',
    },
    tHoldStart
  );

  const floatTarget = floatAnchor ?? card;
  tl.to(
    floatTarget,
    {
      keyframes: [
        {
          y: -10,
          rotationY: 2.4,
          rotationX: 1.5,
          rotationZ: -0.45,
          duration: holdDurSec * 0.25,
          ease: 'sine.inOut',
        },
        {
          y: 4,
          rotationY: -2.2,
          rotationX: -1.3,
          rotationZ: 0.4,
          duration: holdDurSec * 0.25,
          ease: 'sine.inOut',
        },
        {
          y: -9,
          rotationY: 1.8,
          rotationX: 1.1,
          rotationZ: -0.35,
          duration: holdDurSec * 0.25,
          ease: 'sine.inOut',
        },
        {
          y: 0,
          rotationY: 0,
          rotationX: 0,
          rotationZ: 0,
          duration: holdDurSec * 0.25,
          ease: 'sine.inOut',
        },
      ],
    },
    tHoldStart
  );

  if (trail) {
    tl.to(
      trail,
      {
        keyframes: [
          {
            scaleX: grandActive ? 1.16 : 1.08,
            scaleY: grandActive ? 1.16 : 1.08,
            opacity: grandActive ? 0.78 : 0.58,
            duration: holdDurSec * 0.5,
            ease: 'sine.inOut',
          },
          {
            scaleX: 1.0,
            scaleY: 1.0,
            opacity: grandActive ? 0.58 : 0.44,
            duration: holdDurSec * 0.5,
            ease: 'sine.inOut',
          },
        ],
      },
      tHoldStart
    );
  }

  // Phase C: Diagonal Glossy Light Sweep traveling from upper-left toward lower-left across the prize surface
  if (gloss && (!grandActive || gp.enableAnimatedLightSweeps)) {
    tl.fromTo(
      gloss,
      { xPercent: -125, yPercent: -115, opacity: 0 },
      {
        keyframes: [
          {
            xPercent: -12,
            yPercent: 0,
            opacity: 0.92,
            duration: 0.85,
            ease: 'sine.in',
          },
          {
            xPercent: 118,
            yPercent: 115,
            opacity: 0,
            duration: 1.0,
            ease: 'sine.out',
          },
        ],
      },
      tHoldStart + Math.min(0.65, holdDurSec * 0.14)
    );

    // Subtle secondary specular pass before zoom-out
    tl.fromTo(
      gloss,
      { xPercent: -125, yPercent: -115, opacity: 0 },
      {
        keyframes: [
          {
            xPercent: -8,
            yPercent: 4,
            opacity: 0.54,
            duration: 0.68,
            ease: 'sine.in',
          },
          {
            xPercent: 118,
            yPercent: 115,
            opacity: 0,
            duration: 0.78,
            ease: 'sine.out',
          },
        ],
      },
      tHoldStart + Math.min(2.9, holdDurSec * 0.56)
    );
  }

  // Phase D: Smoothly zoom out & accelerate past EXTREME RIGHT edge along curved orbital trajectory
  tl.to(
    card,
    {
      keyframes: [
        {
          x: Math.round(exitRightX * 0.28),
          y: -48,
          z: -36,
          rotationY: -12,
          rotationX: 3.5,
          rotationZ: 3.2,
          scale: 0.95,
          opacity: 1,
          duration: PRIZE_EXIT_DURATION_SEC * 0.3,
          ease: 'power1.in',
        },
        {
          x: Math.round(exitRightX * 0.8),
          y: 26,
          z: -165,
          rotationY: -27,
          rotationX: -3.5,
          rotationZ: 6.8,
          scale: 0.79,
          opacity: 1,
          duration: PRIZE_EXIT_DURATION_SEC * 0.48,
          ease: 'sine.in',
        },
        {
          x: exitRightX,
          y: 68,
          z: -260,
          rotationY: -34,
          rotationX: -5,
          rotationZ: 8.5,
          scale: 0.72,
          opacity: 0,
          duration: PRIZE_EXIT_DURATION_SEC * 0.22,
          ease: 'power2.in',
        },
      ],
    },
    tExitStart
  );

  if (trail) {
    tl.to(
      trail,
      {
        keyframes: [
          {
            x: Math.round(exitRightX * 0.26),
            y: -42,
            scaleX: 1.32,
            opacity: 0.66,
            duration: PRIZE_EXIT_DURATION_SEC * 0.3,
            ease: 'power1.in',
          },
          {
            x: Math.round(exitRightX * 0.78),
            y: 24,
            scaleX: 1.44,
            opacity: 0.5,
            duration: PRIZE_EXIT_DURATION_SEC * 0.48,
            ease: 'sine.in',
          },
          {
            x: exitRightX + 40,
            y: 64,
            scaleX: 1.5,
            opacity: 0,
            duration: PRIZE_EXIT_DURATION_SEC * 0.22,
            ease: 'power2.in',
          },
        ],
      },
      tExitStart
    );
  }

  if (header) {
    tl.to(
      header,
      {
        y: -20,
        opacity: 0,
        duration: 0.48,
        ease: 'power2.in',
      },
      tExitStart + 0.12
    );
  }

  if (wrapper) {
    tl.set(wrapper, { opacity: 0 }, tExitEnd);
  }

  return tl;
}

/**
 * 1. BoxEntranceTimeline
 * Prize Box Falling From Above into Center Stage:
 * - Starts positioned above the visible screen area (`y: -680`, or `-760` for Grand Prize)
 * - Falls naturally toward the center (`y: 0`) with realistic acceleration due to gravity (`power2.in`)
 * - Lands in the center with a controlled bounce and subtle squash-and-stretch impact
 * - On Grand Prize: triggers a golden shockwave / light burst upon landing + multi-layered golden halo
 * - Settles naturally into its idle origin `{ x: 0, y: 0, scaleX: 1, scaleY: 1, rotation: 0 }`
 */
export function BoxEntranceTimeline(
  refs: GrandBoxRefs,
  orbitState?: BibOrbitState,
  rawSettings?: Partial<DrawAnimationSettings> | null,
  skipReset: boolean = false,
  isGrandPrize: boolean = false,
  onAudioCue?: StageAudioCueFn
): gsap.core.Timeline {
  const cfg = sanitizeAnimationSettings(rawSettings);
  const gp = resolveGrandPrizeExperienceSettings(cfg);
  const grandActive = isGrandPrize && gp.enabled;

  const totalEntranceTarget = grandActive
    ? gp.boxEntranceDuration
    : Math.max(0.75, Math.min(1.65, cfg.transitionDuration * 1.45));
  const k = grandActive
    ? Math.max(0.55, Math.min(2.6, totalEntranceTarget / 1.17))
    : Math.max(0.75, Math.min(1.35, cfg.transitionDuration / 0.8));
  const bounceFactor = grandActive
    ? Math.max(0.25, Math.min(1.45, gp.boxLandingBounceIntensity / 75))
    : 1;
  const lightScale = grandActive
    ? Math.max(0.6, gp.ambientGlowIntensity / 75)
    : cfg.boxLightIntensity / 80;

  if (!skipReset) {
    resetBoxToClosedPosture(refs, orbitState);
  }

  if (orbitState) {
    // Closed resting posture on stage entrance: zero bib cards active
    orbitState.active = false;
    orbitState.streamAlpha = 0;
    orbitState.cardAlpha = 0;
  }

  const tl = registerManagedTimeline(gsap.timeline());
  const fallDur = 0.56 * k;
  const startDropY = grandActive ? -760 : -680;

  if (refs.spotlight) {
    tl.fromTo(
      refs.spotlight,
      { opacity: 0, scale: 0.82 },
      {
        opacity: grandActive ? 0.96 : 0.88,
        scale: grandActive ? 1.12 : 1,
        duration: 0.85 * k,
        ease: 'power2.out',
      },
      0
    );
  }

  if (refs.boxGlow) {
    tl.fromTo(
      refs.boxGlow,
      { opacity: 0, y: -120, scale: 0.58 },
      {
        keyframes: [
          {
            opacity: Math.min(1, 0.82 * lightScale),
            y: 0,
            scale: 0.98,
            duration: fallDur,
            ease: 'power2.in',
          },
          {
            opacity: Math.min(1, 0.98 * lightScale),
            y: 4,
            scale: grandActive ? 1.18 : 1.08,
            duration: 0.09 * k,
            ease: 'power2.out',
          },
          {
            opacity: Math.min(1, 0.88 * lightScale),
            y: 0,
            scale: grandActive ? 1.06 : 1,
            duration: 0.45 * k,
            ease: 'sine.out',
          },
        ],
      },
      0
    );
  }

  // Grand Prize Exclusive: Golden Shockwave & Light Burst when the box lands at t = fallDur
  if (grandActive && refs.boxLandingShockwave) {
    const burstScale = Math.max(0.4, gp.goldenLightBurstIntensity / 85);
    const radialScale = Math.max(0.6, gp.radialGlowSize / 115);
    tl.fromTo(
      refs.boxLandingShockwave,
      { opacity: 0, scale: 0.28 },
      {
        keyframes: [
          {
            opacity: Math.min(1, 0.96 * burstScale),
            scale: 1.18 * radialScale,
            duration: 0.14 * k,
            ease: 'power3.out',
          },
          {
            opacity: 0,
            scale: 1.72 * radialScale,
            duration: 0.48 * k,
            ease: 'expo.out',
          },
        ],
      },
      fallDur - 0.02
    );
  }

  if (grandActive && refs.boxOuterHaloLayer) {
    const radialScale = Math.max(0.6, gp.radialGlowSize / 115);
    tl.fromTo(
      refs.boxOuterHaloLayer,
      { opacity: 0, scale: 0.65 },
      {
        opacity: Math.min(1, 0.85 * lightScale),
        scale: 1.04 * radialScale,
        duration: 0.52 * k,
        ease: 'power2.out',
      },
      fallDur - 0.04
    );
  }

  if (refs.floorShadow) {
    tl.fromTo(
      refs.floorShadow,
      { scaleX: 0.32, scaleY: 0.32, opacity: 0 },
      {
        keyframes: [
          {
            scaleX: 0.96,
            scaleY: 0.96,
            opacity: 0.82,
            duration: fallDur,
            ease: 'power2.in',
          },
          {
            scaleX: 1 + 0.12 * bounceFactor,
            scaleY: 1 + 0.08 * bounceFactor,
            opacity: 0.96,
            duration: 0.09 * k,
            ease: 'power2.out',
          },
          {
            scaleX: 1 - 0.12 * bounceFactor,
            scaleY: 1 - 0.12 * bounceFactor,
            opacity: 0.68,
            duration: 0.2 * k,
            ease: 'power2.out',
          },
          {
            scaleX: 1 + 0.03 * bounceFactor,
            scaleY: 1 + 0.02 * bounceFactor,
            opacity: 0.91,
            duration: 0.14 * k,
            ease: 'power2.in',
          },
          {
            scaleX: 1,
            scaleY: 1,
            opacity: 0.88,
            duration: 0.18 * k,
            ease: 'sine.out',
          },
        ],
      },
      0
    );
  }

  if (refs.boxAssembly) {
    tl.fromTo(
      refs.boxAssembly,
      {
        x: 0,
        y: startDropY,
        rotation: -1.5,
        rotationX: grandActive ? 8 : 0,
        rotationY: grandActive ? -6 : 0,
        rotationZ: -1.5,
        scaleX: 0.94,
        scaleY: 1.06,
        opacity: 0,
        transformOrigin: '50% 88%',
      },
      {
        keyframes: [
          // Gravity-accelerated descent from above screen to stage center
          {
            opacity: 1,
            y: startDropY * 0.7,
            rotation: -1.0,
            rotationX: grandActive ? 4 : 0,
            rotationY: grandActive ? -3 : 0,
            rotationZ: -1.0,
            scaleX: 0.95,
            scaleY: 1.05,
            duration: fallDur * 0.28,
            ease: 'power1.in',
          },
          {
            y: 0,
            rotation: 0,
            rotationX: 0,
            rotationY: 0,
            rotationZ: 0,
            scaleX: 0.96,
            scaleY: 1.04,
            duration: fallDur * 0.72,
            ease: 'power2.in',
          },
          // Landing Impact 1: Controlled squash-and-stretch giving physical weight
          {
            y: Math.round(14 * bounceFactor),
            scaleX: Number((1 + 0.075 * bounceFactor).toFixed(3)),
            scaleY: Number((1 - 0.075 * bounceFactor).toFixed(3)),
            rotation: 0,
            rotationZ: 0,
            duration: 0.09 * k,
            ease: 'power2.out',
          },
          // Controlled Bounce Rebound
          {
            y: Math.round(-24 * bounceFactor),
            scaleX: Number((1 - 0.026 * bounceFactor).toFixed(3)),
            scaleY: Number((1 + 0.028 * bounceFactor).toFixed(3)),
            rotation: -0.5 * bounceFactor,
            rotationZ: -0.5 * bounceFactor,
            duration: 0.2 * k,
            ease: 'power2.out',
          },
          // Secondary Soft Landing Compression
          {
            y: Math.round(4 * bounceFactor),
            scaleX: Number((1 + 0.024 * bounceFactor).toFixed(3)),
            scaleY: Number((1 - 0.022 * bounceFactor).toFixed(3)),
            rotation: 0.25 * bounceFactor,
            rotationZ: 0.25 * bounceFactor,
            duration: 0.14 * k,
            ease: 'power2.in',
          },
          // Smooth Settle into exact Idle Origin
          {
            x: 0,
            y: 0,
            rotation: 0,
            rotationX: 0,
            rotationY: 0,
            rotationZ: 0,
            scaleX: 1,
            scaleY: 1,
            duration: 0.18 * k,
            ease: 'sine.out',
          },
        ],
      },
      0
    );
  }

  if (refs.persistentPrizeDisplay) {
    tl.fromTo(
      refs.persistentPrizeDisplay,
      { scale: 1 },
      {
        keyframes: [
          { scale: grandActive ? 1.04 : 1.028, duration: 0.22 * k, ease: 'power2.out' },
          { scale: 1, duration: 0.36 * k, ease: 'sine.out' },
        ],
      },
      Math.max(0, fallDur - 0.02)
    );
  }

  if (onAudioCue) {
    tl.call(
      () => onAudioCue('box_landing', { isGrand: grandActive }),
      [],
      Math.max(0.02, fallDur - 0.03)
    );
  }

  return tl;
}

/**
 * 1-Full. PrizeAndBoxStageIntroTimeline
 * Unified master timeline executing the complete pre-draw stage presentation:
 * 1. Prize flies in from the LEFT on a curved orbital trajectory with 3D rotation
 * 2. Prize stabilizes in the CENTER and presents for 5.0 seconds (or `prizeRevealDuration` on Grand Prize) with floating + slight zoom-in
 * 3. Diagonal glossy reflection sweeps across the prize surface from upper-left toward lower-left
 * 4. Prize smoothly zooms out and flies toward the RIGHT until completely off-screen
 * 5. Prize Box falls from ABOVE with gravity acceleration, lands in CENTER with bounce & squash
 * 6. Box transitions directly into its continuous improved BoxIdleTimeline
 */
export function PrizeAndBoxStageIntroTimeline(
  refs: GrandBoxRefs,
  orbitState?: BibOrbitState,
  rawSettings?: Partial<DrawAnimationSettings> | null,
  isGrandPrize: boolean = false,
  onAudioCue?: StageAudioCueFn
): gsap.core.Timeline {
  resetBoxToClosedPosture(refs, orbitState);

  // Position the box above the screen while the flying prize showcase owns the stage
  if (refs.boxAssembly) {
    gsap.set(refs.boxAssembly, {
      x: 0,
      y: isGrandPrize ? -760 : -680,
      scaleX: 0.94,
      scaleY: 1.06,
      opacity: 0,
      transformOrigin: '50% 88%',
    });
  }
  if (refs.floorShadow) {
    gsap.set(refs.floorShadow, { scaleX: 0.32, scaleY: 0.32, opacity: 0 });
  }
  if (refs.boxGlow) {
    gsap.set(refs.boxGlow, { opacity: 0, y: -120, scale: 0.58 });
  }

  const masterTl = registerManagedTimeline(gsap.timeline());

  if (refs.prizeShowcaseCard) {
    const prizeTl = PrizeShowcaseSequenceTimeline(refs, rawSettings, isGrandPrize, onAudioCue);
    masterTl.add(prizeTl, 0);
  }

  const boxDropTl = BoxEntranceTimeline(refs, orbitState, rawSettings, true, isGrandPrize, onAudioCue);
  masterTl.add(boxDropTl);
  masterTl.add(BoxIdleTimeline(refs, rawSettings, isGrandPrize));

  return masterTl;
}

/**
 * 1B. BoxCountdownAnticipationTimeline
 * Seamless anticipation vibration & breathing energy on the closed Gift Box during `COUNTDOWN`
 * before the lid lifts open.
 * Begins directly from the live visual state of `BoxIdleTimeline` (zero reset snap, zero dead gap),
 * and runs a continuous tail vibration until `BOX_ANIMATION` begins.
 */
export function BoxCountdownAnticipationTimeline(
  refs: GrandBoxRefs,
  orbitState?: BibOrbitState,
  rawSettings?: Partial<DrawAnimationSettings> | null,
  onAudioCue?: StageAudioCueFn
): gsap.core.Timeline {
  const cfg = sanitizeAnimationSettings(rawSettings);
  const lightScale = cfg.boxLightIntensity / 80;

  const boxCurrentY = refs.boxAssembly
    ? Number(gsap.getProperty(refs.boxAssembly, 'y')) || 0
    : 0;
  const boxCurrentOpacity = refs.boxAssembly
    ? Number(gsap.getProperty(refs.boxAssembly, 'opacity'))
    : 1;
  const isBoxStillAboveStage = boxCurrentY < -80 || boxCurrentOpacity < 0.4;

  prepareBoxForSeamlessTransition(refs, orbitState, { preservePrizeShowcase: true });

  const tl = registerManagedTimeline(gsap.timeline());
  const assembly = refs.boxAssembly;
  const shaker = refs.boxShaker ?? refs.boxAssembly;
  const seam = refs.seamGlow;
  const glow = refs.boxGlow;
  const shadow = refs.floorShadow;

  // If operator clicked Start Draw early while prize was still flying, whisk prize right & drop box fast
  if (refs.prizeShowcaseWrapper) {
    const wrapperOpacity = Number(gsap.getProperty(refs.prizeShowcaseWrapper, 'opacity')) || 0;
    if (wrapperOpacity > 0.05) {
      if (refs.prizeShowcaseCard) {
        const quickExitW =
          refs.prizeShowcaseWrapper && refs.prizeShowcaseWrapper.offsetWidth > 400
            ? refs.prizeShowcaseWrapper.offsetWidth
            : 1920;
        const quickExitCardW =
          refs.prizeShowcaseCard.offsetWidth > 140 ? refs.prizeShowcaseCard.offsetWidth : 590;
        const quickExitX = Math.max(1580, Math.round(quickExitW * 0.5 + quickExitCardW * 0.75 + 220));
        tl.to(
          refs.prizeShowcaseCard,
          {
            x: quickExitX,
            y: 48,
            rotationY: -28,
            rotationZ: 7,
            scale: 0.76,
            opacity: 0,
            duration: 0.34,
            ease: 'power2.in',
          },
          0
        );
      }
      tl.to(refs.prizeShowcaseWrapper, { opacity: 0, duration: 0.34, ease: 'power2.in' }, 0);
    }
  }

  let anticipationStart = 0;

  if (isBoxStillAboveStage && assembly) {
    // Fast gravity drop + bounce so the box is grounded for countdown
    anticipationStart = 0.52;
    tl.to(
      assembly,
      {
        keyframes: [
          { x: 0, y: 0, opacity: 1, scaleX: 0.96, scaleY: 1.04, rotation: 0, rotationX: 0, rotationY: 0, rotationZ: 0, duration: 0.32, ease: 'power2.in' },
          { y: 10, scaleX: 1.06, scaleY: 0.94, duration: 0.07, ease: 'power2.out' },
          { y: -12, scaleX: 0.98, scaleY: 1.02, duration: 0.08, ease: 'power2.out' },
          { y: 0, scaleX: 1, scaleY: 1, duration: 0.05, ease: 'sine.out' },
        ],
      },
      0
    );
    if (shadow) {
      tl.to(shadow, { scaleX: 1, scaleY: 1, opacity: 0.88, duration: 0.38, ease: 'power2.out' }, 0);
    }
    if (onAudioCue) {
      tl.call(() => onAudioCue('box_landing'), [], 0.31);
    }
  } else if (assembly) {
    // Smoothly level 3D idle tilt from current live transform into centered anticipation
    tl.to(
      assembly,
      {
        x: 0,
        y: 0,
        rotation: 0,
        rotationX: 0,
        rotationY: 0,
        rotationZ: 0,
        scaleX: 1.018,
        scaleY: 0.984,
        opacity: 1,
        duration: 0.24,
        ease: 'sine.inOut',
      },
      0
    );
  }

  if (shaker) {
    // Starts at t = anticipationStart (0s when box is already in idle) with zero delay!
    tl.to(
      shaker,
      {
        keyframes: [
          { x: 0, y: -3, scaleX: 0.992, scaleY: 1.01, rotation: -0.6, duration: 0.26, ease: 'sine.inOut' },
          { x: 0, y: 2, scaleX: 1.014, scaleY: 0.986, rotation: 0.6, duration: 0.24, ease: 'sine.inOut' },
          { x: -2.5, y: -2, rotation: -0.9, duration: 0.2, ease: 'sine.inOut' },
          { x: 2.5, y: 1.5, rotation: 0.9, duration: 0.2, ease: 'sine.inOut' },
          { x: -3.4, y: -2.5, rotation: -1.2, duration: 0.18, ease: 'sine.inOut' },
          { x: 3.4, y: 2, rotation: 1.2, duration: 0.18, ease: 'sine.inOut' },
        ],
      },
      anticipationStart
    );

    // Continuous tail anticipation tremor so the box NEVER freezes while waiting for BOX_ANIMATION
    const tailTremor = registerManagedTimeline(gsap.timeline({ repeat: -1 }));
    tailTremor.to(shaker, {
      keyframes: [
        { x: -2.8, y: -1.5, rotation: -0.95, scaleX: 1.012, scaleY: 0.988, duration: 0.12, ease: 'sine.inOut' },
        { x: 2.8, y: 1.5, rotation: 0.95, scaleX: 0.99, scaleY: 1.01, duration: 0.12, ease: 'sine.inOut' },
      ],
    });
    tl.add(tailTremor, anticipationStart + 1.26);
  }

  if (seam) {
    tl.to(
      seam,
      {
        opacity: Math.min(0.85, 0.65 * lightScale),
        scaleY: 1.35,
        duration: 1.6,
        ease: 'power2.in',
      },
      anticipationStart
    );
  }

  if (glow) {
    tl.to(
      glow,
      {
        opacity: Math.min(1, 0.96 * lightScale),
        y: -8,
        scale: 1.07,
        duration: 1.6,
        ease: 'sine.inOut',
      },
      anticipationStart
    );
  }

  return tl;
}

/**
 * 2. BibGatherTimeline
 * Drives Scene 01 (Elliptical Bib Orbit) -> Scene 02 (Gather into Floating-Lid DrawBox)
 * -> Sealed-Box Seam Spark Shimmer during `boxShakeDuration`.
 */
export function BibGatherTimeline(
  orbitState: BibOrbitState,
  rawSettings?: Partial<DrawAnimationSettings> | number | null
): gsap.core.Timeline {
  gsap.killTweensOf(orbitState);

  const cfg =
    typeof rawSettings === 'number'
      ? sanitizeAnimationSettings({ ...DEFAULT_ANIMATION_SETTINGS, orbitDuration: rawSettings })
      : sanitizeAnimationSettings(rawSettings);

  const sched = resolveDrawSchedule(cfg);
  const entranceDur = Math.min(0.65, sched.orbitSec * 0.25);
  const gatherEndSec = sched.orbitSec + sched.convergenceSec;

  orbitState.active = true;
  orbitState.intakeComplete = false;
  orbitState.conveyorRunId += 1;
  orbitState.streamAlpha = 0;
  orbitState.cardAlpha = 0;
  orbitState.gatherProgress = 0;
  orbitState.convergence = 0;
  orbitState.seamSparkIntensity = 0;
  orbitState.orbitSpeed = cfg.orbitSpeed / 100;

  const tl = gsap.timeline();

  if (cfg.animationPreset === 'bib-card-explosion') {
    const expSched = resolveBibCardExplosionSchedule(
      sched.orbitSec,
      sched.convergenceSec,
      cfg.boxShakeDuration
    );
    // Keep canvas loop active from t=0 through all 7 phases of BIB CARD EXPLOSION
    orbitState.streamAlpha = 1;
    orbitState.cardAlpha = 1;
    orbitState.gatherProgress = 1;
    orbitState.seamSparkIntensity = 0.35;

    // Phase 1: Building seam sparks while box is closed in suspense
    tl.to(
      orbitState,
      {
        seamSparkIntensity: 0.9,
        duration: Math.max(0.2, expSched.tPhase1End),
        ease: 'power2.in',
      },
      0
    );

    // Phase 4: Turn off box seam sparks as box dissolves completely
    tl.to(
      orbitState,
      {
        seamSparkIntensity: 0,
        duration: Math.max(0.15, expSched.tPhase4End - expSched.tPhase3End),
        ease: 'power2.out',
      },
      expSched.tPhase3End
    );

    // Phase 7 end: Fade out canvas stream right as final convergence flash completes
    tl.to(
      orbitState,
      {
        streamAlpha: 0,
        cardAlpha: 0,
        duration: 0.16,
        ease: 'power2.out',
        onComplete: () => {
          orbitState.active = false;
        },
      },
      Math.max(0.2, expSched.tPhase7End - 0.16)
    );

    return tl;
  }

  // Smooth fade-in of the stadium marathon bib orbit around the central BCA DrawBox
  tl.to(
    orbitState,
    {
      streamAlpha: 1,
      cardAlpha: 1,
      gatherProgress: 1,
      duration: Math.max(0.15, entranceDur),
      ease: 'power2.out',
    },
    0
  );

  // During Scene 02 Gather, emit subtle golden sparks as bibs pour into the open DrawBox
  tl.to(
    orbitState,
    {
      seamSparkIntensity: 0.85,
      duration: sched.convergenceSec * 0.85,
      ease: 'power2.in',
    },
    sched.orbitSec
  );

  // Once all bibs have gathered inside, turn off orbit stream while keeping subtle seam sparks during shake
  tl.to(
    orbitState,
    {
      streamAlpha: 0,
      cardAlpha: 0,
      seamSparkIntensity: 0.65,
      duration: 0.18,
      ease: 'power2.out',
    },
    gatherEndSec
  );

  tl.to(
    orbitState,
    {
      seamSparkIntensity: 0,
      duration: 0.2,
      ease: 'power2.out',
      onComplete: () => {
        orbitState.active = false;
      },
    },
    Math.max(gatherEndSec + 0.18, sched.boxPhaseTotalSec - 0.2)
  );

  return tl;
}

/**
 * 3. BoxShakeTimeline
 * Restores the iconic `ShuffleState` BCA DrawBox sequence:
 * - Float & Gather (`0 .. delayStartSec`): Lid floats open (`y: -120, rotation: -7`) while bibs gather inside.
 * - Seal (`t = delayStartSec`): Floating lid snaps shut (`y: 0, rotation: 0`) with a crisp spring impact!
 * - Shake (`delayStartSec .. + boxShakeDuration`): `.box-shaker` shakes with `.box-seam` golden light leak & `.box-glow` pulse.
 */
export function BoxShakeTimeline(
  refs: GrandBoxRefs,
  rawSettings?: Partial<DrawAnimationSettings> | number | null,
  delayStartSec: number = 0,
  isGrandPrize: boolean = false,
  onAudioCue?: StageAudioCueFn
): gsap.core.Timeline {
  const cfg =
    typeof rawSettings === 'number'
      ? sanitizeAnimationSettings({ ...DEFAULT_ANIMATION_SETTINGS, boxShakeDuration: rawSettings })
      : sanitizeAnimationSettings(rawSettings);

  const shakeDur = cfg.boxShakeDuration;
  const amp = cfg.boxShakeIntensity / 65;
  const lightScale = cfg.boxLightIntensity / 80;

  const tl = registerManagedTimeline(gsap.timeline());
  const box = refs.boxAssembly;
  const shaker = refs.boxShaker ?? refs.boxAssembly;
  const lid = refs.boxLid;
  const seam = refs.seamGlow;
  const cavity = refs.cavityGlow;
  const glow = refs.boxGlow;
  const shadow = refs.floorShadow;
  const particles = refs.boxOpeningParticlesLayer;
  const dynamicLight = refs.boxDynamicLightLayer;

  if (!box) return tl;

  const tSeal = Math.max(0, delayStartSec);

  // Guarantee any prior flying prize showcase is completely cleared and the box is visible at center
  if (refs.prizeShowcaseWrapper) {
    gsap.set(refs.prizeShowcaseWrapper, { opacity: 0 });
  }
  if (refs.prizeShowcaseCard) {
    gsap.set(refs.prizeShowcaseCard, { opacity: 0 });
  }

  const boxCurOpacity = Number(gsap.getProperty(box, 'opacity'));
  const boxCurY = Number(gsap.getProperty(box, 'y')) || 0;
  if (boxCurOpacity < 0.5 || boxCurY < -120) {
    gsap.set(box, { x: 0, y: 0, scaleX: 1, scaleY: 1, rotation: 0, opacity: 1 });
    if (shadow) {
      gsap.set(shadow, { y: 0, scaleX: 1, scaleY: 1, opacity: 0.88 });
    }
  }

  // Smoothly align outer assembly if any residual float offset exists
  tl.to(
    box,
    {
      x: 0,
      y: 0,
      opacity: 1,
      scaleX: 1,
      scaleY: 1,
      rotation: 0,
      duration: 0.16,
      ease: 'power2.out',
    },
    0
  );

  if (tSeal > 0.75) {
    // 1. Subtle compression of the closed box before lid lifts off — starts from current live transform
    tl.to(
      shaker,
      {
        keyframes: [
          { y: 6, scaleX: 1.032, scaleY: 0.96, rotationX: 0, rotationY: 0, rotationZ: 0, duration: 0.14, ease: 'power2.in' },
          { y: -2, scaleX: 0.992, scaleY: 1.01, duration: 0.22, ease: 'power2.out' },
          { y: 0, scaleX: 1, scaleY: 1, duration: 0.24, ease: 'sine.out' },
        ],
      },
      0
    );
  }

  if (tSeal > 0.05) {
    // 2. Golden illumination behind box increases cleanly (`Gold_Elipse.png`)
    if (glow) {
      tl.to(
        glow,
        {
          opacity: Math.min(1, 0.96 * lightScale),
          y: -26,
          scale: 1.05,
          duration: Math.min(0.65, tSeal * 0.35),
          ease: 'power2.out',
        },
        0
      );
    }

    // 3. Transition seamlessly from closed gift box to open stationary box body (`Box_Bottom_Open.png`)
    if (refs.boxOpenedBodyLayer && refs.boxClosedLayer) {
      tl.to(refs.boxOpenedBodyLayer, { opacity: 1, duration: 0.28, ease: 'power2.out' }, 0.12);
      tl.to(refs.boxClosedLayer, { opacity: 0, duration: 0.26, ease: 'power2.out' }, 0.12);
    }

    if (onAudioCue) {
      tl.call(() => onAudioCue('card_intake_whoosh', { isGrand: isGrandPrize }), [], 0.2);
    }

    // 4-7. Separate & lift `Box_Lid_Open.png` vertically with natural tilt rotation into suspended open pose (`Live_Draw_Open.png`)
    if (refs.boxLidLayer) {
      const floatInDur = Math.min(0.68, tSeal * 0.36);
      tl.fromTo(
        refs.boxLidLayer,
        { x: 0, y: 155, rotation: 10, scale: 0.96, opacity: 0 },
        { opacity: 1, duration: 0.16, ease: 'power2.out' },
        0.1
      );
      tl.to(
        refs.boxLidLayer,
        {
          x: 0,
          y: 0,
          rotation: 0,
          scale: 1,
          duration: floatInDur,
          ease: 'expo.out',
        },
        0.12
      );

      // Gentle buoyant hover in suspended open position while cards stream into top cavity
      const hoverStart = 0.12 + floatInDur;
      const hoverDur = Math.max(0, tSeal - hoverStart - 0.05);
      if (hoverDur > 0.4) {
        const halfSteps = Math.max(2, Math.round(hoverDur / 1.1));
        const stepDur = hoverDur / halfSteps;
        const hoverFrames: gsap.TweenVars[] = [];
        for (let s = 0; s < halfSteps; s++) {
          const up = s % 2 === 0;
          hoverFrames.push({
            y: up ? -6 : 2,
            rotation: up ? -1.4 : 1.0,
            duration: stepDur,
            ease: 'sine.inOut',
          });
        }
        tl.to(refs.boxLidLayer, { keyframes: hoverFrames }, hoverStart);
      }
    }

    // 6. Golden light & subtle energy particles become visible from inside the open box cavity
    if (refs.boxRadianceLayer) {
      tl.to(
        refs.boxRadianceLayer,
        {
          opacity: Math.min(0.72, 0.62 * lightScale),
          scale: 1.02,
          duration: Math.min(0.55, tSeal * 0.3),
          ease: 'power2.out',
        },
        0.18
      );
    }

    if (particles) {
      tl.fromTo(
        particles,
        { opacity: 0, y: 18, scale: 0.84 },
        {
          opacity: Math.min(0.92, 0.82 * lightScale),
          y: -16,
          scale: 1.06,
          duration: Math.min(0.65, tSeal * 0.35),
          ease: 'power2.out',
        },
        0.16
      );
    }

    if (dynamicLight) {
      tl.to(
        dynamicLight,
        {
          opacity: Math.min(0.95, 0.85 * lightScale),
          scale: 1.08,
          duration: Math.min(0.55, tSeal * 0.3),
          ease: 'power2.out',
        },
        0.12
      );
    }

    if (lid) {
      const floatInDur = Math.min(0.8, tSeal * 0.35);
      tl.to(
        lid,
        {
          x: 0,
          y: -120,
          rotation: -7,
          opacity: 1,
          duration: floatInDur,
          ease: 'expo.out',
        },
        0
      );

      const hoverDur = Math.max(0, tSeal - floatInDur - 0.05);
      if (hoverDur > 0.4) {
        const halfSteps = Math.max(2, Math.round(hoverDur / 1.1));
        const stepDur = hoverDur / halfSteps;
        const hoverFrames: gsap.TweenVars[] = [];
        for (let s = 0; s < halfSteps; s++) {
          const up = s % 2 === 0;
          hoverFrames.push({
            y: up ? -128 : -118,
            rotation: up ? -8 : -6.2,
            duration: stepDur,
            ease: 'sine.inOut',
          });
        }
        tl.to(lid, { keyframes: hoverFrames }, floatInDur);
      }
    }

    if (cavity) {
      tl.to(
        cavity,
        {
          opacity: Math.min(0.85, 0.72 * lightScale),
          scale: 1.04,
          duration: Math.min(0.7, tSeal * 0.3),
          ease: 'power2.out',
        },
        0.14
      );
    }

    if (seam) {
      tl.to(
        seam,
        {
          opacity: Math.min(0.65, 0.55 * lightScale),
          scaleY: 1.35,
          duration: Math.min(0.5, tSeal * 0.25),
          ease: 'power2.out',
        },
        0.12
      );
    }

    // Physical box reaction (subtle bounce/vibration) as participant cards enter through the top opening during Convergence
    const convDur = Math.max(0.5, cfg.convergenceDuration);
    const convStart = Math.max(0.6, tSeal - convDur);
    if (shaker && tSeal - convStart > 0.4) {
      const collectWindow = tSeal - convStart;
      const pulses = Math.max(3, Math.round(collectWindow / 0.32));
      const pulseDur = collectWindow / pulses;
      const collectFrames: gsap.TweenVars[] = [];
      for (let p = 0; p < pulses; p++) {
        const dir = p % 2 === 0 ? 1 : -1;
        collectFrames.push(
          {
            y: 3.2,
            x: dir * 1.8,
            rotation: dir * 0.55,
            duration: pulseDur * 0.45,
            ease: 'power2.out',
          },
          {
            y: 0,
            x: 0,
            rotation: 0,
            duration: pulseDur * 0.55,
            ease: 'sine.inOut',
          }
        );
      }
      tl.to(shaker, { keyframes: collectFrames }, convStart);
    }
  } else if (lid) {
    // Direct Shake Preview: Start poised open
    gsap.set(lid, { x: 0, y: -120, rotation: -7, opacity: 1 });
  }

  // SEALING THE DRAW BOX: All cards have entered, box settles, golden radiance intensifies, then lid lowers & seals cleanly!
  const snapDur = Math.min(0.36, shakeDur * 0.34);

  // Settle box
  if (shaker) {
    tl.to(shaker, { x: 0, y: 0, rotation: 0, duration: 0.14 }, tSeal);
  }

  // Gradually increase the golden interior glow right before lid seals
  if (refs.boxRadianceLayer) {
    tl.to(
      refs.boxRadianceLayer,
      {
        opacity: Math.min(0.92, 0.85 * lightScale),
        scale: 1.08,
        duration: 0.24,
        ease: 'power2.out',
      },
      tSeal
    );
  }

  // Floating 3D lid (`Box_Lid_Open.png`) lowers smoothly back onto the box body
  if (refs.boxLidLayer) {
    tl.to(
      refs.boxLidLayer,
      {
        x: 0,
        y: 155,
        rotation: 10,
        scale: 0.96,
        duration: snapDur,
        ease: 'back.out(2.1)',
      },
      tSeal + 0.12
    );
    tl.to(
      refs.boxLidLayer,
      { opacity: 0, duration: 0.16 },
      tSeal + 0.12 + snapDur * 0.55
    );
  }

  if (refs.boxClosedLayer && refs.boxOpenedBodyLayer) {
    tl.to(refs.boxClosedLayer, { opacity: 1, duration: 0.18 }, tSeal + 0.12 + snapDur * 0.45);
    tl.to(refs.boxOpenedBodyLayer, { opacity: 0, duration: 0.18 }, tSeal + 0.12 + snapDur * 0.55);
  }
  if (onAudioCue && tSeal > 0.05) {
    tl.call(
      () => onAudioCue('box_seal_snap', { isGrand: isGrandPrize }),
      [],
      tSeal + 0.12 + snapDur * 0.45
    );
  }

  if (refs.boxRadianceLayer) {
    tl.to(refs.boxRadianceLayer, { opacity: 0, duration: 0.2 }, tSeal + 0.12 + snapDur * 0.6);
  }
  if (particles) {
    tl.to(particles, { opacity: 0, y: 8, scale: 0.86, duration: 0.22 }, tSeal + 0.12 + snapDur * 0.5);
  }
  if (glow) {
    tl.to(glow, { y: 0, duration: 0.28, ease: 'power2.out' }, tSeal + 0.12);
  }

  if (lid) {
    tl.to(
      lid,
      {
        x: 0,
        y: 0,
        rotation: 0,
        opacity: 1,
        duration: snapDur,
        ease: 'back.out(2.35)',
      },
      tSeal + 0.12
    );
  }

  if (cavity) {
    tl.to(
      cavity,
      {
        opacity: 0,
        scale: 0.75,
        duration: Math.min(0.2, snapDur),
        ease: 'power2.in',
      },
      tSeal + 0.12 + snapDur * 0.45
    );
  }

  // Tactile impact thud on box assembly when lid snaps shut (+ Grand Prize scale swell to 1.12)
  const targetGrandScale = isGrandPrize ? 1.12 : 1;
  tl.to(
    box,
    {
      keyframes: [
        {
          y: 6 * Math.min(1.2, Math.max(0.4, amp)),
          scaleX: 1.03,
          scaleY: 0.97,
          duration: snapDur * 0.45,
          ease: 'power2.out',
        },
        {
          y: 0,
          scaleX: targetGrandScale,
          scaleY: targetGrandScale,
          duration: Math.max(0.25, shakeDur - snapDur * 0.45),
          ease: 'power2.out',
        },
      ],
    },
    tSeal
  );

  if (shadow) {
    tl.to(
      shadow,
      {
        scaleX: isGrandPrize ? 1.12 : 1.04,
        opacity: 0.95,
        duration: shakeDur * 0.5,
        ease: 'power2.out',
      },
      tSeal
    );
  }

  // THE BOX IS READY: `ShuffleState` `boxShake` + golden `.box-seam` light leak + rapid `.box-glow` pulse
  const shakeStart = tSeal + snapDur * 0.65;
  const activeShakeDur = Math.max(0.22, shakeDur - snapDur * 0.65);

  if (onAudioCue) {
    tl.call(
      () =>
        onAudioCue('box_charge_rumble_start', {
          durationSec: activeShakeDur,
          isGrand: isGrandPrize,
        }),
      [],
      shakeStart
    );
  }

  if (amp > 0.001 && shaker) {
    const cycleTargetSec = isGrandPrize ? 0.32 : 0.46;
    const cycles = Math.max(1, Math.round(activeShakeDur / cycleTargetSec));
    const singleCycleSec = activeShakeDur / cycles;
    const shakeKeyframes: gsap.TweenVars[] = [];

    for (let c = 0; c < cycles; c++) {
      // Progressive build-up across cycles matching `boxShake` (-7,-3,-2.5deg -> 6,2,2deg -> -5,-4,-1.5deg -> 7,1,2.5deg)
      const ramp = cycles === 1 ? 1 : 0.65 + 0.45 * (c / (cycles - 1));
      const kAmp = amp * ramp;
      shakeKeyframes.push(
        {
          x: -7 * kAmp,
          y: -3 * kAmp,
          rotation: -2.5 * kAmp,
          duration: singleCycleSec * 0.2,
          ease: 'sine.inOut',
        },
        {
          x: 6 * kAmp,
          y: 2 * kAmp,
          rotation: 2.0 * kAmp,
          duration: singleCycleSec * 0.2,
          ease: 'sine.inOut',
        },
        {
          x: -5 * kAmp,
          y: -4 * kAmp,
          rotation: -1.5 * kAmp,
          duration: singleCycleSec * 0.2,
          ease: 'sine.inOut',
        },
        {
          x: 7 * kAmp,
          y: 1 * kAmp,
          rotation: 2.5 * kAmp,
          duration: singleCycleSec * 0.2,
          ease: 'sine.inOut',
        },
        {
          x: 0,
          y: 0,
          rotation: 0,
          duration: singleCycleSec * 0.2,
          ease: 'sine.inOut',
        }
      );
    }

    tl.to(shaker, { keyframes: shakeKeyframes }, shakeStart);

    // Continuous high-energy tail vibration so the box never stops dead before BOX_REVEAL arrives
    const continuousShakeTail = registerManagedTimeline(gsap.timeline({ repeat: -1 }));
    const tailAmp = amp * 1.05;
    continuousShakeTail.to(shaker, {
      keyframes: [
        { x: -5.5 * tailAmp, y: -2.5 * tailAmp, rotation: -2.0 * tailAmp, duration: 0.075, ease: 'sine.inOut' },
        { x: 5.5 * tailAmp, y: 2.0 * tailAmp, rotation: 2.0 * tailAmp, duration: 0.075, ease: 'sine.inOut' },
      ],
    });
    tl.add(continuousShakeTail, shakeStart + activeShakeDur);
  }

  if (seam) {
    const seamPulses = Math.max(2, Math.round(activeShakeDur / 0.25));
    const seamStep = activeShakeDur / seamPulses;
    const seamFrames: gsap.TweenVars[] = [];
    for (let i = 0; i < seamPulses; i++) {
      const peak = i % 2 === 0;
      seamFrames.push({
        opacity: Math.min(1, (peak ? 1.0 : 0.35) * lightScale),
        scaleY: peak ? 1.8 : 1,
        duration: seamStep,
        ease: 'sine.inOut',
      });
    }
    tl.to(seam, { keyframes: seamFrames }, shakeStart);
  }

  if (glow) {
    const glowPulses = Math.max(2, Math.round(activeShakeDur / 0.25));
    const glowStep = activeShakeDur / glowPulses;
    const glowFrames: gsap.TweenVars[] = [];
    for (let i = 0; i < glowPulses; i++) {
      const peak = i % 2 === 0;
      glowFrames.push({
        scale: peak ? 1.08 : 0.94,
        opacity: Math.min(1, (peak ? 1.0 : 0.76) * lightScale),
        duration: glowStep,
        ease: 'sine.inOut',
      });
    }
    tl.to(glow, { keyframes: glowFrames }, shakeStart);
  }

  return tl;
}

/**
 * 3B. BibCardExplosionBoxTimeline
 * Executes the 7-phase box choreography for Preset I (`'bib-card-explosion'`):
 * - Phase 1 (`0 .. tPhase1End`): Box remains closed, visible, and grounded at center with building vibration & glowing seams.
 * - Phase 2 (`tPhase1End .. tPhase2End`): Box physically opens (lid lifts & pivots, interior light & rays emerge); box stays visible.
 * - Phase 3 (`tPhase2End .. tPhase3End`): Bib cards rise out of the open box interior while the open box remains 100% visible underneath.
 * - Phase 4 (`tPhase3End .. tPhase4End`): Box body and lid dissolve into upward-flowing energy particles and reach opacity 0 before Phase 5.
 * - Phase 5 (`tPhase4End .. tPhase5End`): Box is completely gone (opacity 0); triggers detonation flash & particle burst as cards explode outward.
 * - Phase 6 & 7 (`tPhase5End .. tPhase7End`): Box stays gone; center spotlight & final convergence flash build into winner reveal.
 */
export function BibCardExplosionBoxTimeline(
  refs: GrandBoxRefs,
  orbitState?: BibOrbitState,
  rawSettings?: Partial<DrawAnimationSettings> | null,
  _isGrandPrize: boolean = false,
  onAudioCue?: StageAudioCueFn
): gsap.core.Timeline {
  const cfg = sanitizeAnimationSettings(rawSettings);
  const sched = resolveBibCardExplosionSchedule(
    cfg.orbitDuration,
    cfg.convergenceDuration,
    cfg.boxShakeDuration
  );
  const lightScale = Math.max(0.5, cfg.boxLightIntensity / 80);
  const amp = Math.max(0.4, cfg.boxShakeIntensity / 65);

  const tl = registerManagedTimeline(gsap.timeline());
  const box = refs.boxAssembly;
  const shaker = refs.boxShaker ?? refs.boxAssembly;
  const lid = refs.boxLid;
  const seam = refs.seamGlow;
  const cavity = refs.cavityGlow;
  const glow = refs.boxGlow;
  const rays = refs.boxRays;
  const flash = refs.burstFlash;
  const shadow = refs.floorShadow;
  const spotlight = refs.spotlight;
  const particles = refs.boxOpeningParticlesLayer;
  const dynamicLight = refs.boxDynamicLightLayer;

  if (!box) return tl;

  // =========================================================================
  // PHASE 1: PRIZE BOX ENTRANCE AND SUSPENSE (0 .. tPhase1End)
  // Box is closed, grounded, and clearly visible with building anticipation
  // =========================================================================
  if (refs.prizeShowcaseWrapper) {
    gsap.set(refs.prizeShowcaseWrapper, { opacity: 0 });
  }
  if (refs.prizeShowcaseCard) {
    gsap.set(refs.prizeShowcaseCard, { opacity: 0 });
  }
  gsap.set(box, {
    x: 0,
    y: 0,
    scaleX: 1,
    scaleY: 1,
    rotation: 0,
    rotationX: 0,
    rotationY: 0,
    rotationZ: 0,
    opacity: 1,
  });
  if (refs.boxClosedLayer) gsap.set(refs.boxClosedLayer, { opacity: 1, scale: 1, x: 0, y: 0 });
  if (refs.boxOpenedBodyLayer) gsap.set(refs.boxOpenedBodyLayer, { opacity: 0, scale: 1, x: 0, y: 0 });
  if (refs.boxLidLayer) gsap.set(refs.boxLidLayer, { opacity: 0, x: 0, y: 155, rotation: 10, scale: 0.96 });
  if (lid) gsap.set(lid, { x: 0, y: 0, rotation: 0, opacity: 1 });
  if (shadow) gsap.set(shadow, { y: 0, scaleX: 1, scaleY: 1, opacity: 0.88 });

  const p1Dur = Math.max(0.25, sched.tPhase1End);
  if (onAudioCue) {
    tl.call(
      () => onAudioCue('box_charge_rumble_start', { durationSec: p1Dur, isGrand: _isGrandPrize }),
      [],
      0.04
    );
  }
  if (shaker) {
    const steps = Math.max(4, Math.round(p1Dur / 0.14));
    const stepDur = p1Dur / steps;
    const p1Frames: gsap.TweenVars[] = [];
    for (let i = 0; i < steps; i++) {
      const progress = (i + 1) / steps;
      const dir = i % 2 === 0 ? 1 : -1;
      const mag = (1.2 + progress * 3.8) * amp;
      p1Frames.push({
        x: dir * mag,
        y: (i % 2 === 0 ? -1.5 : 1.5) * progress * amp,
        rotation: dir * (0.4 + progress * 1.1) * amp,
        scaleX: 1 + (i % 2 === 0 ? 0.012 : -0.008) * progress,
        scaleY: 1 + (i % 2 === 0 ? -0.012 : 0.008) * progress,
        duration: stepDur,
        ease: 'sine.inOut',
      });
    }
    tl.to(shaker, { keyframes: p1Frames }, 0);
  }

  if (seam) {
    tl.fromTo(
      seam,
      { opacity: 0.18, scaleY: 1 },
      { opacity: Math.min(1, 0.92 * lightScale), scaleY: 1.65, duration: p1Dur, ease: 'power2.in' },
      0
    );
  }
  if (glow) {
    tl.to(
      glow,
      { opacity: Math.min(1, 0.95 * lightScale), scale: 1.08, y: -12, duration: p1Dur, ease: 'power2.in' },
      0
    );
  }

  // =========================================================================
  // PHASE 2: BOX OPENING (tPhase1End .. tPhase2End)
  // Lid physically lifts & pivots open; light rays & particles emerge; box stays visible
  // =========================================================================
  const p2Start = sched.tPhase1End;
  const p2Dur = Math.max(0.25, sched.tPhase2End - sched.tPhase1End);
  const squashDur = Math.min(0.18, p2Dur * 0.22);
  const openLiftDur = Math.max(0.2, p2Dur - squashDur);

  if (shaker) {
    tl.to(
      shaker,
      {
        keyframes: [
          { x: 0, y: 7, scaleX: 1.045, scaleY: 0.948, rotation: 0, duration: squashDur, ease: 'power2.in' },
          { x: 0, y: -4, scaleX: 0.99, scaleY: 1.015, rotation: 0, duration: openLiftDur * 0.45, ease: 'power2.out' },
          { x: 0, y: 0, scaleX: 1, scaleY: 1, rotation: 0, duration: openLiftDur * 0.55, ease: 'sine.out' },
        ],
      },
      p2Start
    );
  }

  const tLidRelease = p2Start + squashDur;
  tl.call(
    () => {
      if (orbitState) {
        orbitState.burstTriggerCount += 1;
      }
      onAudioCue?.('box_pop', { isGrand: _isGrandPrize });
    },
    [],
    tLidRelease
  );

  if (refs.boxOpenedBodyLayer && refs.boxClosedLayer) {
    tl.to(refs.boxOpenedBodyLayer, { opacity: 1, duration: 0.24, ease: 'power2.out' }, tLidRelease);
    tl.to(refs.boxClosedLayer, { opacity: 0, duration: 0.22, ease: 'power2.out' }, tLidRelease);
  }

  if (refs.boxLidLayer) {
    tl.fromTo(
      refs.boxLidLayer,
      { x: 0, y: 155, rotation: 10, scale: 0.96, opacity: 0 },
      { opacity: 1, duration: 0.14, ease: 'power2.out' },
      tLidRelease
    );
    tl.to(
      refs.boxLidLayer,
      {
        x: 0,
        y: -8,
        rotation: -4,
        scale: 1,
        duration: openLiftDur,
        ease: 'expo.out',
      },
      tLidRelease
    );
  }

  if (lid) {
    tl.to(
      lid,
      {
        x: 0,
        y: -125,
        rotation: -7.5,
        opacity: 1,
        duration: openLiftDur,
        ease: 'expo.out',
      },
      tLidRelease
    );
  }

  if (refs.boxRadianceLayer) {
    tl.to(
      refs.boxRadianceLayer,
      { opacity: Math.min(0.95, 0.85 * lightScale), scale: 1.08, duration: openLiftDur * 0.7, ease: 'power2.out' },
      tLidRelease
    );
  }
  if (cavity) {
    tl.to(
      cavity,
      { opacity: Math.min(0.95, 0.85 * lightScale), scale: 1.06, duration: openLiftDur * 0.7, ease: 'power2.out' },
      tLidRelease
    );
  }
  if (particles) {
    tl.fromTo(
      particles,
      { opacity: 0, y: 18, scale: 0.84 },
      { opacity: 0.95, y: -22, scale: 1.12, duration: openLiftDur * 0.85, ease: 'power2.out' },
      tLidRelease
    );
  }
  if (rays) {
    tl.fromTo(
      rays,
      { opacity: 0, scale: 0.15, rotation: 0 },
      { opacity: 0.48 * lightScale, scale: 0.92, rotation: 8, duration: openLiftDur, ease: 'power2.out' },
      tLidRelease
    );
  }
  if (dynamicLight) {
    tl.to(dynamicLight, { opacity: 0.95, scale: 1.12, duration: openLiftDur * 0.7 }, tLidRelease);
  }

  // =========================================================================
  // PHASE 3: BIB CARDS RISING FROM THE BOX (tPhase2End .. tPhase3End)
  // Open box remains 100% visible underneath the rising cards with energetic hum
  // =========================================================================
  const p3Start = sched.tPhase2End;
  const p3Dur = Math.max(0.25, sched.tPhase3End - sched.tPhase2End);
  if (onAudioCue) {
    tl.call(() => onAudioCue('card_out_whoosh', { isGrand: _isGrandPrize }), [], p3Start + 0.05);
  }
  if (shaker) {
    const humCycles = Math.max(3, Math.round(p3Dur / 0.35));
    const humStep = p3Dur / humCycles;
    const humFrames: gsap.TweenVars[] = [];
    for (let h = 0; h < humCycles; h++) {
      const up = h % 2 === 0;
      humFrames.push({
        y: up ? -2.8 : 2.2,
        x: up ? -1.4 : 1.4,
        rotation: up ? -0.45 : 0.45,
        duration: humStep,
        ease: 'sine.inOut',
      });
    }
    tl.to(shaker, { keyframes: humFrames }, p3Start);
  }
  if (refs.boxLidLayer) {
    tl.to(
      refs.boxLidLayer,
      {
        keyframes: [
          { y: -18, rotation: -6, duration: p3Dur * 0.5, ease: 'sine.inOut' },
          { y: -10, rotation: -3.5, duration: p3Dur * 0.5, ease: 'sine.inOut' },
        ],
      },
      p3Start
    );
  }

  // =========================================================================
  // PHASE 4: BOX DISAPPEARANCE (tPhase3End .. tPhase4End)
  // Box dissolves into glowing particles flowing upward into the hovering card cluster;
  // by tPhase4End, the prize box is completely gone (opacity = 0)!
  // =========================================================================
  const p4Start = sched.tPhase3End;
  const p4Dur = Math.max(0.18, sched.tPhase4End - sched.tPhase3End - 0.02);

  if (refs.boxLidLayer) {
    tl.to(
      refs.boxLidLayer,
      {
        y: -72,
        scale: 0.84,
        opacity: 0,
        duration: p4Dur * 0.85,
        ease: 'power2.in',
      },
      p4Start
    );
  }
  if (lid) {
    tl.to(
      lid,
      {
        y: -190,
        scale: 0.84,
        opacity: 0,
        duration: p4Dur * 0.85,
        ease: 'power2.in',
      },
      p4Start
    );
  }
  if (refs.boxOpenedBodyLayer) {
    tl.to(
      refs.boxOpenedBodyLayer,
      {
        y: -24,
        scale: 0.88,
        opacity: 0,
        duration: p4Dur,
        ease: 'power2.inOut',
      },
      p4Start
    );
  }
  if (box) {
    tl.to(
      box,
      {
        y: -26,
        scaleX: 0.86,
        scaleY: 1.08,
        opacity: 0,
        duration: p4Dur,
        ease: 'power2.inOut',
      },
      p4Start
    );
  }
  if (shadow) {
    tl.to(
      shadow,
      {
        scaleX: 0.45,
        scaleY: 0.45,
        opacity: 0,
        duration: p4Dur,
        ease: 'power2.inOut',
      },
      p4Start
    );
  }
  if (seam) {
    tl.to(seam, { opacity: 0, duration: p4Dur * 0.7 }, p4Start);
  }
  if (cavity) {
    tl.to(cavity, { opacity: 0, scale: 1.25, duration: p4Dur * 0.85 }, p4Start);
  }
  if (refs.boxRadianceLayer) {
    tl.to(refs.boxRadianceLayer, { opacity: 0, scale: 1.35, duration: p4Dur }, p4Start);
  }
  if (particles) {
    tl.to(particles, { y: -76, scale: 1.38, opacity: 0, duration: p4Dur }, p4Start);
  }

  // =========================================================================
  // PHASE 5: CARD EXPLOSION DETONATION AT t = tPhase4End (Box is 100% gone!)
  // =========================================================================
  const tBlast = sched.tPhase4End;
  tl.call(
    () => {
      if (orbitState) {
        orbitState.burstTriggerCount += 1;
      }
      onAudioCue?.('box_explosion', { isGrand: _isGrandPrize });
    },
    [],
    tBlast
  );

  if (flash) {
    tl.fromTo(
      flash,
      { opacity: 0, scale: 0.75 },
      {
        keyframes: [
          { opacity: 0.68, scale: 1.15, duration: 0.12, ease: 'power3.out' },
          { opacity: 0, scale: 1.45, duration: 0.36, ease: 'expo.out' },
        ],
      },
      tBlast
    );
  }
  if (rays) {
    tl.to(
      rays,
      {
        keyframes: [
          { opacity: 0.65 * lightScale, scale: 1.18, rotation: 22, duration: 0.22, ease: 'power3.out' },
          { opacity: 0.18 * lightScale, scale: 1.04, rotation: 34, duration: 0.9, ease: 'sine.out' },
        ],
      },
      tBlast
    );
  }

  // =========================================================================
  // PHASE 7: FINAL CONVERGENCE FLASH AT t = tPhase6End .. tPhase7End
  // =========================================================================
  const p7FlashTime = Math.max(sched.tPhase6End, sched.tPhase7End - 0.24);
  if (flash) {
    tl.to(
      flash,
      {
        keyframes: [
          { opacity: 0.74, scale: 1.12, duration: 0.12, ease: 'power2.out' },
          { opacity: 0, scale: 1.35, duration: 0.25, ease: 'power2.out' },
        ],
      },
      p7FlashTime
    );
  }
  if (spotlight) {
    tl.to(
      spotlight,
      { opacity: 0.96, scale: 1.14, duration: Math.max(0.25, sched.tPhase7End - sched.tPhase5End) },
      sched.tPhase5End
    );
  }

  return tl;
}

/**
 * 4. BoxOpeningTimeline
 * Scene 03 Opening (`ShuffleState` `open`):
 * - `.box-lid` pops off cleanly (`y: -520, rotation: -32, opacity: 0`)!
 * - `.box-rays` (and `.rays-2` on Grand Prize) burst outward (`scale: 0.1 -> 1`)!
 * - On Grand Prize: triggers a large golden light explosion (`boxGrandExplosionRing`),
 *   golden light escaping from inside, and dramatic radial glow (`radialGlowSize`, `goldenLightBurstIntensity`).
 * - `.shuffle-flash` flashes golden-white!
 * - Right inside that golden flash, the DrawBox yields center stage as the
 *   Three-Card Vertical Slot (`VerticalThreeCardReel`) emerges cleanly!
 */
export function BoxOpeningTimeline(
  refs: GrandBoxRefs,
  onTriggerParticleBurst?: () => void,
  rawSettings?: Partial<DrawAnimationSettings> | null,
  orbitState?: BibOrbitState,
  isGrandPrize: boolean = false,
  onAudioCue?: StageAudioCueFn
): gsap.core.Timeline {
  const cfg = sanitizeAnimationSettings(rawSettings);
  const gp = resolveGrandPrizeExperienceSettings(cfg);
  const grandActive = isGrandPrize && gp.enabled;

  const openDur = grandActive ? gp.boxOpeningAnimationDuration : cfg.boxOpeningDuration;
  const cardInDur = cfg.cardTransitionDuration;
  const lightScale = grandActive
    ? Math.max(0.65, gp.goldenLightBurstIntensity / 75)
    : cfg.boxLightIntensity / 80;
  const radialScale = grandActive
    ? Math.max(0.65, gp.radialGlowSize / 115)
    : 1;
  const k = openDur / 1.2;

  const tl = registerManagedTimeline(gsap.timeline());
  const box = refs.boxAssembly;
  const shaker = refs.boxShaker;
  const lid = refs.boxLid;
  const seam = refs.seamGlow;
  const glow = refs.boxGlow;
  const rays = refs.boxRays;
  const rays2 = refs.boxRays2;
  const flash = refs.burstFlash;
  const spotlight = refs.spotlight;
  const shadow = refs.floorShadow;
  const reelStage = refs.reelStageContainer;
  const particles = refs.boxOpeningParticlesLayer;
  const dynamicLight = refs.boxDynamicLightLayer;
  const grandExplosion = refs.boxGrandExplosionRing;
  const outerHalo = refs.boxOuterHaloLayer;

  const tRelease = 0.08 * k;

  // For Preset I (`'bib-card-explosion'`), the box already opened in Phase 2 and dissolved in Phase 4!
  // Keep the box completely invisible (`opacity: 0`) during BOX_REVEAL and transition smoothly from the
  // Phase 7 convergence shockwave flash into the 3-Card / Winning Odometer Reel Stage!
  if (cfg.animationPreset === 'bib-card-explosion') {
    if (orbitState) {
      gsap.killTweensOf(orbitState);
      orbitState.seamSparkIntensity = 0;
      orbitState.streamAlpha = 0;
      orbitState.cardAlpha = 0;
      orbitState.active = false;
    }
    if (box) gsap.set(box, { opacity: 0, y: 44, scaleX: 0.9, scaleY: 0.9 });
    if (refs.boxClosedLayer) gsap.set(refs.boxClosedLayer, { opacity: 0 });
    if (refs.boxOpenedBodyLayer) gsap.set(refs.boxOpenedBodyLayer, { opacity: 0 });
    if (refs.boxLidLayer) gsap.set(refs.boxLidLayer, { opacity: 0 });
    if (lid) gsap.set(lid, { opacity: 0, y: -520 });
    if (shadow) gsap.set(shadow, { opacity: 0.35, scaleX: 0.88 });

    tl.call(
      () => {
        onTriggerParticleBurst?.();
        onAudioCue?.('box_explosion', { isGrand: grandActive });
      },
      [],
      0.04
    );
    if (onAudioCue) {
      tl.call(() => onAudioCue('card_out_whoosh', { isGrand: grandActive }), [], 0.09);
    }

    if (flash) {
      tl.fromTo(
        flash,
        { opacity: 0.55, scale: 0.96 },
        { opacity: 0, scale: 1.28, duration: 0.48 * k, ease: 'power2.out' },
        0
      );
    }
    if (rays) {
      tl.fromTo(
        rays,
        { opacity: 0.58 * lightScale, scale: 0.92, rotation: 8 },
        { opacity: 0.16 * lightScale, scale: 1.04, rotation: 18, duration: 0.65 * k, ease: 'expo.out' },
        0
      );
    }
    if (spotlight) {
      tl.to(spotlight, { opacity: 0.98, scale: 1.14, duration: 0.45 * k, ease: 'power2.out' }, 0);
    }
    if (reelStage) {
      const baseYPercent = getReelStageBaseYPercent(reelStage);
      tl.fromTo(
        reelStage,
        { yPercent: baseYPercent, y: 72, scale: 0.84, opacity: 0 },
        {
          yPercent: baseYPercent,
          y: 0,
          scale: 1,
          opacity: 1,
          duration: Math.max(0.25, cardInDur),
          ease: 'expo.out',
        },
        0.06
      );
    }
    return tl;
  }

  // Smoothly blend shaker from active shake/idle posture to 0 over tRelease (no abrupt gsap.set snap!)
  if (shaker) {
    tl.to(
      shaker,
      {
        x: 0,
        y: 0,
        rotation: 0,
        scaleX: 1,
        scaleY: 1,
        duration: Math.max(0.06, tRelease),
        ease: 'power2.out',
      },
      0
    );
  }

  if (orbitState) {
    gsap.killTweensOf(orbitState);
    orbitState.seamSparkIntensity = 0;
    tl.to(
      orbitState,
      {
        streamAlpha: 0,
        cardAlpha: 0,
        duration: Math.min(0.2, openDur * 0.25),
        ease: 'power2.out',
        onComplete: () => {
          orbitState.active = false;
        },
      },
      0
    );
  }

  if (box) {
    tl.to(
      box,
      {
        x: 0,
        y: grandActive ? 11 : 8,
        rotation: 0,
        rotationX: 0,
        rotationY: 0,
        rotationZ: 0,
        scaleX: grandActive ? 1.07 : 1.05,
        scaleY: grandActive ? 0.92 : 0.94,
        duration: Math.max(0.06, tRelease),
        ease: 'power2.in',
      },
      0
    );
  }

  tl.call(
    () => {
      onTriggerParticleBurst?.();
      onAudioCue?.(grandActive ? 'box_explosion' : 'box_pop', { isGrand: grandActive });
    },
    [],
    tRelease
  );
  if (onAudioCue) {
    tl.call(() => onAudioCue('card_out_whoosh', { isGrand: grandActive }), [], tRelease + 0.14 * k);
  }

  // Transition to open box body (`Box_Bottom_Open.png`) & lift independent `Box_Lid_Open.png` cleanly as 3-card odometer emerges
  if (refs.boxOpenedBodyLayer && refs.boxClosedLayer) {
    tl.to(refs.boxOpenedBodyLayer, { opacity: 1, duration: 0.22 * k, ease: 'power2.out' }, 0);
    tl.to(refs.boxClosedLayer, { opacity: 0, duration: 0.22 * k, ease: 'power2.out' }, 0);
  }

  // Original `ShuffleState` lid pop-off (`y: -520, rotation: -32, opacity: 0`)
  if (lid) {
    tl.to(
      lid,
      {
        x: -44,
        y: grandActive ? -580 : -520,
        rotation: grandActive ? -36 : -32,
        opacity: 0,
        duration: 0.9 * k,
        ease: 'power3.out',
      },
      tRelease
    );
  }
  if (refs.boxLidLayer) {
    tl.fromTo(
      refs.boxLidLayer,
      { x: 0, y: 155, rotation: 10, scale: 0.96, opacity: 0 },
      { opacity: 1, duration: 0.14 * k, ease: 'power2.out' },
      0
    );
    tl.to(
      refs.boxLidLayer,
      {
        x: 0,
        y: grandActive ? -115 : -70,
        rotation: grandActive ? -16 : -12,
        scale: grandActive ? 1.06 : 1,
        duration: 0.65 * k,
        ease: 'power3.out',
      },
      tRelease
    );
    tl.to(
      refs.boxLidLayer,
      { opacity: 0, duration: 0.35 * k, ease: 'power2.inOut' },
      tRelease + 0.28 * k
    );
  }

  // Grand Prize Exclusive: Interior Cavity Explosion & Upward Studio Bloom (originates from box mouth, never behind box)
  if (grandActive && grandExplosion) {
    tl.fromTo(
      grandExplosion,
      { opacity: 0, scale: 0.25, y: 12 },
      {
        keyframes: [
          {
            opacity: Math.min(0.95, 0.88 * lightScale),
            scale: 1.18 * radialScale,
            y: -18,
            duration: 0.24 * k,
            ease: 'power3.out',
          },
          {
            opacity: 0,
            scale: 1.56 * radialScale,
            y: -36,
            duration: 0.62 * k,
            ease: 'expo.out',
          },
        ],
      },
      tRelease
    );
  }

  if (grandActive && outerHalo) {
    tl.fromTo(
      outerHalo,
      { opacity: 0.38, scale: 0.94 },
      {
        keyframes: [
          {
            opacity: Math.min(0.68, 0.62 * lightScale),
            scale: 1.1 * radialScale,
            duration: 0.34 * k,
            ease: 'power2.out',
          },
          {
            opacity: Math.min(0.52, 0.44 * lightScale),
            scale: 1.04 * radialScale,
            duration: 0.64 * k,
            ease: 'sine.out',
          },
        ],
      },
      tRelease
    );
  }

  // Golden interior radiance bloom (`Gold_Elipse.png` inside cavity mouth) + emerging light particles
  if (refs.boxRadianceLayer) {
    tl.fromTo(
      refs.boxRadianceLayer,
      { opacity: 0, scale: 0.72 },
      {
        opacity: Math.min(1, (grandActive ? 0.96 : 0.78) * lightScale),
        scale: (grandActive ? 1.24 : 1.08) * radialScale,
        duration: 0.38 * k,
        ease: 'power2.out',
      },
      tRelease
    );
    tl.to(
      refs.boxRadianceLayer,
      {
        opacity: 0,
        scale: (grandActive ? 1.42 : 1.18) * radialScale,
        duration: 0.45 * k,
        ease: 'power2.inOut',
      },
      tRelease + 0.3 * k
    );
  }

  if (particles) {
    tl.fromTo(
      particles,
      { opacity: 0, y: 16, scale: 0.84 },
      {
        opacity: 0.98,
        y: grandActive ? -48 : -36,
        scale: (grandActive ? 1.38 : 1.22) * radialScale,
        duration: 0.36 * k,
        ease: 'power2.out',
      },
      tRelease
    );
    tl.to(
      particles,
      {
        opacity: 0,
        y: grandActive ? -84 : -64,
        scale: (grandActive ? 1.54 : 1.32) * radialScale,
        duration: 0.42 * k,
        ease: 'power2.out',
      },
      tRelease + 0.3 * k
    );
  }

  if (dynamicLight) {
    tl.to(
      dynamicLight,
      {
        opacity: 1,
        scale: (grandActive ? 1.28 : 1.16) * radialScale,
        duration: 0.32 * k,
        ease: 'power2.out',
      },
      tRelease
    );
  }

  // Conic sunburst rays during Box Opening (`raysOut`: scale 0.1 -> 1 -> subtle fade)
  if (rays) {
    tl.fromTo(
      rays,
      { opacity: 0, scale: 0.1, rotation: 0 },
      {
        opacity: Math.min(grandActive ? 0.85 : 0.58, (grandActive ? 0.78 : 0.52) * lightScale),
        scale: (grandActive ? 1.14 : 0.96) * radialScale,
        rotation: 10,
        duration: 0.34 * k,
        ease: 'power2.out',
      },
      tRelease
    );
    tl.to(
      rays,
      {
        opacity: Math.min(grandActive ? 0.28 : 0.16, (grandActive ? 0.18 : 0.08) * lightScale),
        scale: (grandActive ? 1.22 : 1.0) * radialScale,
        rotation: 18,
        duration: 0.78 * k,
        ease: 'expo.out',
      },
      tRelease + 0.34 * k
    );
  }

  if (rays2) {
    tl.fromTo(
      rays2,
      { opacity: 0, scale: 0.1, rotation: 8 },
      {
        opacity: Math.min(grandActive ? 0.68 : 0.45, (grandActive ? 0.62 : 0.42) * lightScale),
        scale: (grandActive ? 1.1 : 0.94) * radialScale,
        rotation: -6,
        duration: 0.38 * k,
        ease: 'power2.out',
      },
      tRelease + 0.1 * k
    );
    tl.to(
      rays2,
      {
        opacity: Math.min(grandActive ? 0.22 : 0.12, (grandActive ? 0.14 : 0.06) * lightScale),
        scale: (grandActive ? 1.18 : 1.0) * radialScale,
        rotation: -14,
        duration: 0.78 * k,
        ease: 'expo.out',
      },
      tRelease + 0.48 * k
    );
  }

  // Golden-white `.shuffle-flash` burst (`flash`: 0 -> 0.72 -> 0)
  if (flash) {
    tl.fromTo(
      flash,
      { opacity: 0, scale: 0.88 },
      {
        opacity: Math.min(grandActive ? 0.88 : 0.72, (grandActive ? 0.82 : 0.68) * lightScale),
        scale: (grandActive ? 1.12 : 1.04) * radialScale,
        duration: 0.16 * k,
        ease: 'power2.out',
      },
      tRelease
    );
    tl.to(
      flash,
      {
        opacity: 0,
        scale: (grandActive ? 1.32 : 1.18) * radialScale,
        duration: 0.72 * k,
        ease: 'power2.out',
      },
      tRelease + 0.16 * k
    );
  }

  if (seam) {
    tl.to(seam, { opacity: 0, duration: 0.2 * k }, tRelease);
  }

  // Smoothly release the DrawBox body inside the golden flash so the 3-Card Vertical Slot owns center stage cleanly
  if (box) {
    tl.to(
      box,
      {
        y: 44,
        scaleX: 0.9,
        scaleY: 0.9,
        opacity: 0,
        duration: 0.48 * k,
        ease: 'power2.inOut',
      },
      tRelease + 0.14 * k
    );
  }

  if (shadow) {
    tl.to(
      shadow,
      {
        y: 28,
        scaleX: 0.92,
        opacity: 0.42,
        duration: 0.55 * k,
        ease: 'expo.out',
      },
      tRelease + 0.14 * k
    );
  }

  if (glow) {
    tl.to(
      glow,
      {
        opacity: Math.min(1, (grandActive ? 0.88 : 0.7) * lightScale),
        scale: (grandActive ? 1.18 : 1.06) * radialScale,
        duration: 0.65 * k,
        ease: 'power2.out',
      },
      tRelease
    );
  }

  if (spotlight) {
    tl.to(
      spotlight,
      {
        opacity: grandActive ? 1 : 0.96,
        scale: grandActive ? 1.24 * radialScale : 1.12,
        duration: openDur * 0.85,
        ease: 'power2.out',
      },
      tRelease
    );
  }

  // Emerge the Vertical Three-Card Slot Viewport smoothly out of the golden flash!
  if (reelStage) {
    const baseYPercent = getReelStageBaseYPercent(reelStage);
    tl.fromTo(
      reelStage,
      { yPercent: baseYPercent, y: 96, scale: 0.84, opacity: 0 },
      {
        yPercent: baseYPercent,
        y: 0,
        scale: 1,
        opacity: 1,
        duration: Math.max(0.25, cardInDur),
        ease: 'expo.out',
      },
      tRelease + 0.14 * k
    );
  }

  return tl;
}

/**
 * 5A. WinnerChallengeBadgeRevealTimeline
 * Triggered immediately once ALL six number digits have completely stopped rolling
 * (`NUMBER_COMPLETED` -> `CHALLENGE_BADGE_REVEAL`):
 * - Stage A (`NUMBER_COMPLETED`): Briefly emphasizes the completed 6-digit bib number row
 *   with a subtle scale pulse and a reflective light sweep.
 * - Stage B (`CHALLENGE_BADGE_REVEAL`): Animates the top-right Challenge Category Badge
 *   (10K, 21K, 42K, etc.) and (when Grand Prize) the Grand Prize Exclusive Badge into view
 *   from opacity 0, reduced scale, and vertical offset, applying a brief highlight glow
 *   before settling into its normal position.
 */
export function WinnerChallengeBadgeRevealTimeline(
  refs: GrandBoxRefs,
  isGrandPrize: boolean = false,
  options?: { unmanaged?: boolean }
): gsap.core.Timeline {
  const rawTl = gsap.timeline();
  const tl = options?.unmanaged ? rawTl : registerManagedTimeline(rawTl);
  const odometerRow = refs.winnerOdometerRow;
  const bibSweep = refs.winnerBibSweep;
  const badge = refs.winnerCategoryBadge;
  const grandBadge = refs.winnerGrandBadge;

  // Stage A: NUMBER_COMPLETED — emphasize completed 6-digit number
  tl.call(() => {
    setWinnerRevealStateAttribute(refs, 'NUMBER_COMPLETED');
  }, [], 0);

  if (odometerRow) {
    tl.to(
      odometerRow,
      {
        keyframes: [
          {
            scale: isGrandPrize ? 1.042 : 1.032,
            filter: isGrandPrize
              ? 'drop-shadow(0 0 24px rgba(245, 185, 66, 0.82))'
              : 'drop-shadow(0 0 18px rgba(245, 185, 66, 0.55))',
            duration: 0.14,
            ease: 'power2.out',
          },
          {
            scale: 1,
            filter: 'drop-shadow(0 0 6px rgba(245, 185, 66, 0.18))',
            duration: 0.18,
            ease: 'sine.out',
          },
        ],
      },
      0
    );
  }

  if (bibSweep) {
    tl.fromTo(
      bibSweep,
      { xPercent: -135, opacity: 0 },
      {
        keyframes: [
          { xPercent: 0, opacity: 0.88, duration: 0.22, ease: 'sine.in' },
          { xPercent: 135, opacity: 0, duration: 0.26, ease: 'sine.out' },
        ],
      },
      0.02
    );
  }

  // Stage B: CHALLENGE_BADGE_REVEAL — smooth entrance + highlight glow + settle
  const tBadgeStart = 0.22;
  tl.call(() => {
    setWinnerRevealStateAttribute(refs, 'CHALLENGE_BADGE_REVEAL');
  }, [], tBadgeStart);

  if (badge) {
    tl.fromTo(
      badge,
      {
        opacity: 0,
        scale: 0.78,
        y: -6,
        boxShadow: '0 0 0px rgba(245, 185, 66, 0)',
      },
      {
        keyframes: [
          {
            opacity: 1,
            scale: 1.09,
            y: 1,
            boxShadow:
              '0 0 22px rgba(245, 185, 66, 0.92), 0 0 12px rgba(37, 198, 192, 0.72)',
            duration: 0.24,
            ease: 'back.out(2.1)',
          },
          {
            opacity: 1,
            scale: 1,
            y: 0,
            boxShadow: '0 0 10px rgba(37, 198, 192, 0.24)',
            duration: 0.18,
            ease: 'sine.out',
          },
        ],
      },
      tBadgeStart
    );
  }

  if (isGrandPrize && grandBadge) {
    tl.fromTo(
      grandBadge,
      {
        opacity: 0,
        scale: 0.76,
        y: -8,
      },
      {
        keyframes: [
          {
            opacity: 1,
            scale: 1.12,
            y: 1,
            duration: 0.26,
            ease: 'back.out(2.2)',
          },
          {
            opacity: 1,
            scale: 1,
            y: 0,
            duration: 0.18,
            ease: 'sine.out',
          },
        ],
      },
      tBadgeStart + 0.04
    );
  }

  return tl;
}

/**
 * 5B. WinnerCelebrationIdleTimeline
 * Continuous, subtle Winner Celebration Idle animation (`WINNER_IDLE`) that begins
 * right after the initial celebration sequence so the Winner Card never feels static:
 * - A. Ambient Card Glow: Soft outer BCA blue / CitraLand teal & gold glow pulsing slowly.
 * - B. Animated Border: Moving gradient light highlight traveling smoothly along the card border.
 * - C. Winner Name Emphasis: Subtle breathing scale & periodic soft highlight shimmer.
 * - D. Bib Number Highlight: Left-to-right reflective sweep across the six number boxes.
 * - E. Ambient Particles: Restrained gold, blue, and white floating particles behind the text/digits.
 * - F. Grand Prize Exclusive: Sparkling star halo around the Winner Card & celebratory prize accents.
 */
export function WinnerCelebrationIdleTimeline(
  refs: GrandBoxRefs,
  orbitState?: BibOrbitState,
  rawSettings?: Partial<DrawAnimationSettings> | null,
  isGrandPrize: boolean = false,
  options?: { unmanaged?: boolean }
): gsap.core.Timeline {
  const cfg = sanitizeAnimationSettings(rawSettings);
  const gp = resolveGrandPrizeExperienceSettings(cfg);
  const grandActive = isGrandPrize && gp.enabled;

  const idleCycleSec = grandActive
    ? Math.max(1.2, Math.min(8.0, gp.winnerCardIdleAnimationDuration))
    : 2.5;
  const ambientGlowFactor = grandActive
    ? Math.max(0.2, gp.ambientGlowIntensity / 85)
    : 1;
  const borderGlowFactor = grandActive
    ? Math.max(0, gp.borderGlowIntensity / 88)
    : 1;
  const allowLightSweeps = !grandActive || gp.enableAnimatedLightSweeps;
  const sparkleFactor = grandActive
    ? Math.max(0.15, gp.sparkleIntensity / 85)
    : 0;

  const rawTl = gsap.timeline();
  const tl = options?.unmanaged ? rawTl : registerManagedTimeline(rawTl);

  tl.call(() => {
    setWinnerRevealStateAttribute(refs, 'WINNER_IDLE');
    if (orbitState) {
      orbitState.winnerIdleCelebrationActive = !grandActive || gp.enableContinuousAmbientParticles;
    }
  }, [], 0);

  // A. Ambient Card Glow around the entire Winner Card
  if (refs.winnerAmbientGlow) {
    gsap.set(refs.winnerAmbientGlow, {
      opacity: Math.min(1, 0.56 * ambientGlowFactor),
      scale: 0.99,
    });
    const glowPulse = gsap.to(refs.winnerAmbientGlow, {
      opacity: Math.min(1, (grandActive ? 0.98 : 0.92) * ambientGlowFactor),
      scale: grandActive ? 1.055 : 1.035,
      duration: idleCycleSec,
      ease: 'sine.inOut',
      yoyo: true,
      repeat: -1,
    });
    tl.add(glowPulse, 0);
  }

  // B. Animated Border gradient light sweep around the card perimeter
  if (refs.winnerBorderSweep) {
    if (allowLightSweeps && borderGlowFactor > 0.02) {
      gsap.set(refs.winnerBorderSweep, {
        opacity: Math.min(1, (grandActive ? 0.96 : 0.86) * borderGlowFactor),
        rotation: 0,
      });
      const borderSpin = gsap.to(refs.winnerBorderSweep, {
        rotation: 360,
        duration: Math.max(2.6, idleCycleSec * 2.1),
        ease: 'none',
        repeat: -1,
      });
      tl.add(borderSpin, 0);
    } else {
      gsap.set(refs.winnerBorderSweep, { opacity: 0 });
    }
  }

  // C. Winner Name Emphasis: subtle breathing (1.0 <-> 1.012 / 1.018) + occasional soft shimmer
  if (refs.winnerNameEl) {
    const nameBreathe = gsap.to(refs.winnerNameEl, {
      scale: grandActive ? 1.018 : 1.012,
      duration: idleCycleSec * 0.96,
      ease: 'sine.inOut',
      yoyo: true,
      repeat: -1,
    });
    tl.add(nameBreathe, 0);
  }

  if (refs.winnerNameShimmer && allowLightSweeps) {
    const rawNameShimmerTl = gsap.timeline({
      repeat: -1,
      repeatDelay: Math.max(2.2, idleCycleSec * 1.35),
    });
    const nameShimmerTl = options?.unmanaged
      ? rawNameShimmerTl
      : registerManagedTimeline(rawNameShimmerTl);
    nameShimmerTl.fromTo(
      refs.winnerNameShimmer,
      { xPercent: -135, opacity: 0 },
      {
        keyframes: [
          { xPercent: 0, opacity: grandActive ? 0.88 : 0.78, duration: 0.55, ease: 'sine.in' },
          { xPercent: 135, opacity: 0, duration: 0.65, ease: 'sine.out' },
        ],
      }
    );
    tl.add(nameShimmerTl, 0.8);
  }

  // D. Bib Number Highlight: reflective left-to-right sweep across the six number boxes
  if (refs.winnerBibSweep && allowLightSweeps) {
    const rawBibSweepTl = gsap.timeline({
      repeat: -1,
      repeatDelay: Math.max(2.0, idleCycleSec * 1.2),
    });
    const bibSweepTl = options?.unmanaged
      ? rawBibSweepTl
      : registerManagedTimeline(rawBibSweepTl);
    bibSweepTl.fromTo(
      refs.winnerBibSweep,
      { xPercent: -135, opacity: 0 },
      {
        keyframes: [
          { xPercent: 0, opacity: grandActive ? 0.92 : 0.82, duration: 0.62, ease: 'sine.in' },
          { xPercent: 135, opacity: 0, duration: 0.72, ease: 'sine.out' },
        ],
      }
    );
    tl.add(bibSweepTl, 0.35);
  }

  // E. Ambient Particles: restrained gold, blue, and white particles behind text & number boxes
  if (refs.winnerCardParticles) {
    tl.to(
      refs.winnerCardParticles,
      {
        opacity: grandActive ? Math.min(1, 0.96 * ambientGlowFactor) : 0.88,
        y: 0,
        duration: 0.45,
        ease: 'power2.out',
      },
      0
    );
    const particlesFloat = gsap.to(refs.winnerCardParticles, {
      y: grandActive ? -10 : -7,
      duration: idleCycleSec * 1.1,
      ease: 'sine.inOut',
      yoyo: true,
      repeat: -1,
    });
    tl.add(particlesFloat, 0.45);
  }

  // F. Grand Prize Exclusive: Sparkling stars around the Winner Card & celebratory prize accents
  if (grandActive && refs.winnerSparkleStars) {
    tl.to(
      refs.winnerSparkleStars,
      {
        opacity: Math.min(1, 0.95 * sparkleFactor),
        scale: 1,
        duration: 0.45,
        ease: 'power2.out',
      },
      0
    );
    const starPulse = gsap.to(refs.winnerSparkleStars, {
      opacity: Math.min(1, 0.62 * sparkleFactor),
      scale: 1.045,
      duration: idleCycleSec * 0.72,
      ease: 'sine.inOut',
      yoyo: true,
      repeat: -1,
    });
    tl.add(starPulse, 0.45);
  }

  if (grandActive && refs.winnerPrizeAccents) {
    const accentPulse = gsap.to(refs.winnerPrizeAccents, {
      scale: 1.03,
      opacity: 1,
      duration: idleCycleSec * 0.85,
      ease: 'sine.inOut',
      yoyo: true,
      repeat: -1,
    });
    tl.add(accentPulse, 0);
  }

  return tl;
}

/**
 * 5. WinnerTicketRevealTimeline
 * Scene 06: Coordinated 5-Stage (8-Phase on Grand Prize) Cinematic Winner Card Reveal & Celebration!
 * - Stage A (`NUMBER_COMPLETED`): Emphasizes the locked 6-digit winning bib number.
 * - Stage B (`CHALLENGE_BADGE_REVEAL`): Reveals the top-right dynamic Challenge Category Badge (+ Grand Prize Exclusive Badge).
 * - Stage C (`WINNER_NAME_REVEAL`): Smooth fade-in + upward movement + emphasis scale of Winner Name.
 * - Stage D (`PRIZE_INFORMATION_REVEAL`): Staggered reveal of `PRIZE WON` label, prize name, and Grand Prize celebratory accents.
 * - Stage E (`CELEBRATION`): Triggers the main celebratory confetti burst ONLY after all winner info is visible,
 *   followed by secondary left/right confetti waves and top golden particle showers on Grand Prize.
 * - Stage F (`WINNER_IDLE`): Transitions into the continuous Winner Celebration Idle animation.
 */
export function WinnerTicketRevealTimeline(
  refs: GrandBoxRefs,
  winningBib: string,
  _candidateBibs: string[] = [],
  options?: {
    immediateLock?: boolean;
    durationSec?: number;
    settings?: Partial<DrawAnimationSettings> | null;
    orbitState?: BibOrbitState;
    drawKey?: string;
    isGrandPrize?: boolean;
    isMultiDraw?: boolean;
    multiWinnerCount?: number;
  }
): gsap.core.Timeline {
  const immediate = Boolean(options?.immediateLock);
  const isMultiDraw = Boolean(options?.isMultiDraw);
  const multiWinnerCount = Math.max(1, options?.multiWinnerCount ?? 1);
  const cfg = sanitizeAnimationSettings(options?.settings);
  const gp = resolveGrandPrizeExperienceSettings(cfg);
  const grandActive = Boolean(options?.isGrandPrize) && gp.enabled;

  const transitionScale = grandActive
    ? Math.max(0.45, Math.min(1.85, gp.winnerRevealTransitionSpeed / 0.85))
    : 1;
  const entranceDur = immediate
    ? 0.32
    : (options?.durationSec ?? cfg.winnerCardEntranceDuration) * transitionScale;
  const spotDur = cfg.spotlightTransitionDuration * transitionScale;

  const tl = registerManagedTimeline(gsap.timeline());

  const veil = refs.backdropDimVeil;
  const box = refs.boxAssembly;
  const lid = refs.boxLid;
  const glow = refs.boxGlow;
  const rays = refs.boxRays;
  const spotlight = refs.spotlight;
  const shadow = refs.floorShadow;
  const reelStage = refs.reelStageContainer;
  const ticket = isMultiDraw ? null : refs.winnerTicket;
  const bibSpan = isMultiDraw ? null : refs.winnerBibText;
  const meta = isMultiDraw ? null : refs.winnerMeta;
  const headerLbl = refs.winnerHeaderLabel;
  const congratsLbl = refs.winnerCongratsLabel;
  const badge = isMultiDraw ? null : refs.winnerCategoryBadge;
  const grandBadge = isMultiDraw ? null : refs.winnerGrandBadge;
  const odometerRow = isMultiDraw ? null : refs.winnerOdometerRow;
  const bibSweep = isMultiDraw ? null : refs.winnerBibSweep;
  const divider = isMultiDraw ? null : refs.winnerDividerEl;
  const nameEl = isMultiDraw ? null : refs.winnerNameEl;
  const prizeLabelEl = isMultiDraw ? null : refs.winnerPrizeLabelEl;
  const prizeValueEl = isMultiDraw ? null : refs.winnerPrizeValueEl;
  const prizeAccents = isMultiDraw ? null : refs.winnerPrizeAccents;
  const sparkleStars = isMultiDraw ? null : refs.winnerSparkleStars;
  const ambientGlow = isMultiDraw ? null : refs.winnerAmbientGlow;

  if (bibSpan) {
    bibSpan.textContent = winningBib;
  }

  if (options?.orbitState) {
    options.orbitState.active = false;
    options.orbitState.streamAlpha = 0;
    options.orbitState.winnerIdleCelebrationActive = false;
  }

  if (reelStage) {
    gsap.set(reelStage, {
      yPercent: getReelStageBaseYPercent(reelStage, isMultiDraw),
      y: 0,
      scale: 1,
      opacity: 1,
    });
  }
  if (box) {
    gsap.set(box, { opacity: 0 });
  }
  if (lid) {
    gsap.set(lid, { y: -520, rotation: -32, opacity: 0 });
  }

  // Darken background slightly so the Final Winning Bib commands 100% visual hierarchy
  if (veil) {
    tl.to(
      veil,
      { opacity: grandActive ? 0.62 : 0.54, duration: spotDur, ease: 'power2.out' },
      0
    );
  }

  // Intensify overhead golden spotlight & restrained warm halo
  if (spotlight) {
    tl.to(
      spotlight,
      {
        opacity: grandActive ? 1 : 0.92,
        scale: grandActive ? 1.32 : 1.22,
        duration: spotDur,
        ease: 'power2.out',
      },
      0
    );
  }
  if (glow) {
    tl.to(
      glow,
      {
        opacity: grandActive ? 0.72 : 0.52,
        scale: grandActive ? 1.18 : 1.08,
        duration: spotDur,
        ease: 'power2.out',
      },
      0
    );
  }
  if (rays) {
    tl.to(
      rays,
      {
        opacity: grandActive ? 0.28 : 0.16,
        scale: grandActive ? 1.14 : 1.02,
        rotation: 28,
        duration: spotDur,
        ease: 'power2.out',
      },
      0
    );
  }
  if (shadow) {
    tl.to(shadow, { y: 36, opacity: 0.45, duration: entranceDur }, 0);
  }

  // Expand the Center Active Card into the Heroic Final Winner Presentation
  // Keep y: 0 and controlled scale: 1.02 so top border never collides with CONGRATULATIONS! header
  if (ticket) {
    if (immediate) {
      tl.fromTo(
        ticket,
        { y: 20, scale: 0.95, opacity: 0.85, rotation: 0 },
        { y: 0, scale: 1.02, opacity: 1, rotation: 0, duration: entranceDur, ease: 'expo.out' },
        0
      );
    } else {
      tl.to(
        ticket,
        {
          y: 0,
          scale: 1.02,
          opacity: 1,
          rotation: 0,
          duration: entranceDur,
          ease: 'expo.out',
        },
        0
      );
    }
  }

  // Check if Challenge Badge was already revealed at the tail of NUMBER_SELECTION
  const badgeAlreadyVisible =
    badge?.getAttribute('data-badge-visible') === 'true' &&
    Number(gsap.getProperty(badge, 'opacity')) > 0.85;

  // Stage A: NUMBER_COMPLETED (0.00s .. 0.24s)
  const tStageA = 0;
  const tStageB = (badgeAlreadyVisible ? 0.08 : 0.24) * transitionScale;
  const tStageC = (badgeAlreadyVisible ? 0.22 : 0.62) * transitionScale;
  const tStageD = (badgeAlreadyVisible ? 0.58 : 0.98) * transitionScale;
  const multiStaggerSlack = isMultiDraw
    ? Math.min(0.45, Math.max(0, multiWinnerCount - 1) * 0.05)
    : 0;
  const tStageE =
    (badgeAlreadyVisible ? 0.98 : 1.38) * transitionScale + multiStaggerSlack;
  const tStageF =
    tStageE + (grandActive ? Math.max(0.42, gp.secondaryParticleTiming + 0.32) : 0.48);

  // Prepare hidden state for sequential stages C & D so they never flash prematurely
  if (meta) {
    gsap.set(meta, { y: 0, opacity: 1 });
  }
  if (divider) {
    gsap.set(divider, { scaleX: 0.25, opacity: 0 });
  }
  if (nameEl) {
    gsap.set(nameEl, { y: 16, scale: 0.92, opacity: 0 });
  }
  if (prizeLabelEl) {
    gsap.set(prizeLabelEl, { y: 10, opacity: 0 });
  }
  if (prizeValueEl) {
    gsap.set(prizeValueEl, { y: 12, scale: 0.95, opacity: 0 });
  }
  if (prizeAccents) {
    gsap.set(prizeAccents, { scale: 0.82, opacity: 0 });
  }
  if (sparkleStars) {
    gsap.set(sparkleStars, { scale: 0.88, opacity: 0 });
  }

  if (!badgeAlreadyVisible) {
    tl.call(() => {
      setWinnerRevealStateAttribute(refs, 'NUMBER_COMPLETED');
    }, [], tStageA);

    if (odometerRow) {
      tl.to(
        odometerRow,
        {
          keyframes: [
            {
              scale: grandActive ? 1.042 : 1.032,
              filter: grandActive
                ? 'drop-shadow(0 0 24px rgba(245, 185, 66, 0.82))'
                : 'drop-shadow(0 0 18px rgba(245, 185, 66, 0.55))',
              duration: 0.12 * transitionScale,
              ease: 'power2.out',
            },
            {
              scale: 1,
              filter: 'drop-shadow(0 0 6px rgba(245, 185, 66, 0.18))',
              duration: 0.14 * transitionScale,
              ease: 'sine.out',
            },
          ],
        },
        tStageA
      );
    }

    if (bibSweep) {
      tl.fromTo(
        bibSweep,
        { xPercent: -135, opacity: 0 },
        {
          keyframes: [
            { xPercent: 0, opacity: 0.86, duration: 0.2 * transitionScale, ease: 'sine.in' },
            { xPercent: 135, opacity: 0, duration: 0.24 * transitionScale, ease: 'sine.out' },
          ],
        },
        tStageA + 0.02
      );
    }

    // Stage B: CHALLENGE_BADGE_REVEAL
    tl.call(() => {
      setWinnerRevealStateAttribute(refs, 'CHALLENGE_BADGE_REVEAL');
    }, [], tStageB);

    if (badge) {
      tl.fromTo(
        badge,
        {
          opacity: 0,
          scale: 0.78,
          y: -6,
          boxShadow: '0 0 0px rgba(245, 185, 66, 0)',
        },
        {
          keyframes: [
            {
              opacity: 1,
              scale: 1.09,
              y: 1,
              boxShadow:
                '0 0 22px rgba(245, 185, 66, 0.92), 0 0 12px rgba(37, 198, 192, 0.72)',
              duration: 0.22 * transitionScale,
              ease: 'back.out(2.1)',
            },
            {
              opacity: 1,
              scale: 1,
              y: 0,
              boxShadow: '0 0 10px rgba(37, 198, 192, 0.24)',
              duration: 0.16 * transitionScale,
              ease: 'sine.out',
            },
          ],
        },
        tStageB
      );
    }

    if (grandActive && grandBadge) {
      tl.fromTo(
        grandBadge,
        { opacity: 0, scale: 0.76, y: -8 },
        {
          keyframes: [
            { opacity: 1, scale: 1.12, y: 1, duration: 0.24 * transitionScale, ease: 'back.out(2.2)' },
            { opacity: 1, scale: 1, y: 0, duration: 0.16 * transitionScale, ease: 'sine.out' },
          ],
        },
        tStageB + 0.04
      );
    }
  } else {
    if (badge) {
      gsap.set(badge, {
        opacity: 1,
        scale: 1,
        y: 0,
        boxShadow: '0 0 10px rgba(37, 198, 192, 0.24)',
      });
    }
    if (grandActive && grandBadge) {
      gsap.set(grandBadge, { opacity: 1, scale: 1, y: 0 });
    }
  }

  // Stage C: WINNER_NAME_REVEAL — dramatic entrance + upward movement + emphasis scale
  tl.call(() => {
    setWinnerRevealStateAttribute(refs, 'WINNER_NAME_REVEAL');
  }, [], tStageC);

  if (headerLbl) {
    tl.fromTo(
      headerLbl,
      { y: -16, opacity: 0 },
      { y: 0, opacity: 1, duration: 0.34 * transitionScale, ease: 'power2.out' },
      tStageC
    );
  }

  if (divider) {
    tl.to(
      divider,
      { scaleX: 1, opacity: 1, duration: 0.28 * transitionScale, ease: 'power2.out' },
      tStageC
    );
  }

  if (nameEl) {
    tl.fromTo(
      nameEl,
      { y: grandActive ? 22 : 16, scale: grandActive ? 0.88 : 0.92, opacity: 0 },
      {
        keyframes: [
          {
            y: grandActive ? -3 : -2,
            scale: grandActive ? 1.055 : 1.036,
            opacity: 1,
            duration: 0.28 * transitionScale,
            ease: 'power3.out',
          },
          {
            y: 0,
            scale: 1,
            opacity: 1,
            duration: 0.18 * transitionScale,
            ease: 'sine.out',
          },
        ],
      },
      tStageC + 0.04
    );
  }

  // Stage D: PRIZE_INFORMATION_REVEAL — staggered PRIZE WON label, prize name, & celebratory accents
  tl.call(() => {
    setWinnerRevealStateAttribute(refs, 'PRIZE_INFORMATION_REVEAL');
  }, [], tStageD);

  if (prizeLabelEl) {
    tl.fromTo(
      prizeLabelEl,
      { y: 10, opacity: 0 },
      { y: 0, opacity: 1, duration: 0.24 * transitionScale, ease: 'power2.out' },
      tStageD
    );
  }

  if (prizeValueEl) {
    tl.fromTo(
      prizeValueEl,
      { y: 12, scale: 0.95, opacity: 0 },
      {
        y: 0,
        scale: 1,
        opacity: 1,
        duration: 0.3 * transitionScale,
        ease: 'back.out(1.6)',
      },
      tStageD + 0.11
    );
  }

  if (grandActive && prizeAccents) {
    tl.fromTo(
      prizeAccents,
      { scale: 0.82, opacity: 0 },
      {
        scale: 1,
        opacity: 1,
        duration: 0.34 * transitionScale,
        ease: 'back.out(1.8)',
      },
      tStageD + 0.14
    );
  }

  if (congratsLbl) {
    tl.fromTo(
      congratsLbl,
      { y: 8, opacity: 0 },
      { y: 0, opacity: 1, duration: 0.3 * transitionScale, ease: 'power3.out' },
      tStageD + 0.08
    );
  }

  // Stage E: CELEBRATION — Trigger main confetti burst ONLY AFTER all winner info has appeared!
  tl.call(() => {
    setWinnerRevealStateAttribute(refs, 'CELEBRATION');
    const orb = options?.orbitState;
    if (orb) {
      const celebrationKey = options?.drawKey || winningBib;
      if (orb.celebratedDrawKey !== celebrationKey) {
        orb.celebratedDrawKey = celebrationKey;
        orb.celebrationRunId += 1;
      }
    }
  }, [], tStageE);

  // Subtle celebratory camera-like zoom on Grand Prize when enableCinematicZoom is enabled
  if (grandActive && gp.enableCinematicZoom && reelStage) {
    tl.to(
      reelStage,
      {
        keyframes: [
          { scale: 1.038, duration: 0.36, ease: 'power2.out' },
          { scale: 1.018, duration: 0.56, ease: 'sine.out' },
        ],
      },
      tStageE
    );
  }

  // Sparkling stars around the Winner Card on Grand Prize
  if (grandActive && sparkleStars) {
    const sparkleDelay = tStageE + Math.max(0.05, gp.secondaryParticleTiming * 0.5);
    tl.fromTo(
      sparkleStars,
      { opacity: 0, scale: 0.86 },
      {
        opacity: Math.min(1, gp.sparkleIntensity / 85),
        scale: 1,
        duration: 0.42,
        ease: 'back.out(1.7)',
      },
      sparkleDelay
    );
  }

  if (ambientGlow) {
    tl.fromTo(
      ambientGlow,
      { opacity: 0, scale: 0.92 },
      {
        opacity: grandActive ? Math.min(1, gp.ambientGlowIntensity / 90) : 0.72,
        scale: grandActive ? 1.04 : 1.02,
        duration: 0.42,
        ease: 'power2.out',
      },
      tStageE
    );
  }

  // Stage F: WINNER_IDLE — Continuous subtle Winner Celebration Idle state
  tl.add(
    WinnerCelebrationIdleTimeline(
      refs,
      options?.orbitState,
      options?.settings,
      Boolean(options?.isGrandPrize)
    ),
    tStageF
  );

  return tl;
}

/**
 * 6. WinnerConfirmationTimeline
 * Locks official confirmed seal onto the expanded winner card while preserving
 * the continuous `WINNER_IDLE` celebration state.
 */
export function WinnerConfirmationTimeline(
  refs: GrandBoxRefs,
  winningBib: string,
  orbitState?: BibOrbitState,
  rawSettings?: Partial<DrawAnimationSettings> | null,
  isGrandPrize: boolean = false,
  options?: { isMultiDraw?: boolean }
): gsap.core.Timeline {
  killActiveBoxTweens(refs, orbitState);
  const tl = registerManagedTimeline(gsap.timeline());
  const isMultiDraw = Boolean(options?.isMultiDraw);

  if (refs.backdropDimVeil) {
    gsap.set(refs.backdropDimVeil, { opacity: isGrandPrize ? 0.62 : 0.56 });
  }
  if (refs.boxAssembly) {
    gsap.set(refs.boxAssembly, { opacity: 0 });
  }
  if (refs.boxLid) {
    gsap.set(refs.boxLid, { y: -520, rotation: -32, opacity: 0 });
  }
  if (refs.reelStageContainer) {
    gsap.set(refs.reelStageContainer, {
      yPercent: getReelStageBaseYPercent(refs.reelStageContainer, isMultiDraw),
      y: 0,
      scale: 1,
      opacity: 1,
    });
  }
  if (!isMultiDraw && refs.winnerTicket) {
    gsap.set(refs.winnerTicket, { y: -6, scale: 1.1, opacity: 1, rotation: 0 });
  }
  if (!isMultiDraw && refs.winnerBibText) {
    refs.winnerBibText.textContent = winningBib;
  }
  if (refs.winnerHeaderLabel) {
    gsap.set(refs.winnerHeaderLabel, { y: 0, opacity: 1 });
  }
  if (!isMultiDraw && refs.winnerMeta) {
    gsap.set(refs.winnerMeta, { y: 0, opacity: 1 });
  }
  if (refs.winnerCongratsLabel) {
    gsap.set(refs.winnerCongratsLabel, { y: 0, opacity: 1 });
  }
  if (!isMultiDraw && refs.winnerCategoryBadge) {
    gsap.set(refs.winnerCategoryBadge, {
      opacity: 1,
      scale: 1,
      y: 0,
      boxShadow: '0 0 10px rgba(37, 198, 192, 0.24)',
    });
  }
  if (!isMultiDraw && isGrandPrize && refs.winnerGrandBadge) {
    gsap.set(refs.winnerGrandBadge, { opacity: 1, scale: 1, y: 0 });
  }
  if (!isMultiDraw && refs.winnerDividerEl) {
    gsap.set(refs.winnerDividerEl, { scaleX: 1, opacity: 1 });
  }
  if (!isMultiDraw && refs.winnerNameEl) {
    gsap.set(refs.winnerNameEl, { y: 0, scale: 1, opacity: 1 });
  }
  if (!isMultiDraw && refs.winnerPrizeLabelEl) {
    gsap.set(refs.winnerPrizeLabelEl, { y: 0, opacity: 1 });
  }
  if (!isMultiDraw && refs.winnerPrizeValueEl) {
    gsap.set(refs.winnerPrizeValueEl, { y: 0, scale: 1, opacity: 1 });
  }
  if (!isMultiDraw && isGrandPrize && refs.winnerPrizeAccents) {
    gsap.set(refs.winnerPrizeAccents, { scale: 1, opacity: 1 });
  }
  if (!isMultiDraw && isGrandPrize && refs.winnerSparkleStars) {
    gsap.set(refs.winnerSparkleStars, { scale: 1, opacity: 0.92 });
  }

  if (!isMultiDraw && refs.winnerTicket) {
    tl.fromTo(
      refs.winnerTicket,
      { scale: 1.1 },
      { scale: 1.135, duration: 0.18, yoyo: true, repeat: 1, ease: 'power2.out' },
      0
    );
  }

  if (!isMultiDraw && refs.confirmedBadge) {
    tl.fromTo(
      refs.confirmedBadge,
      { scale: 0.82, opacity: 0, y: 8 },
      { scale: 1, opacity: 1, y: 0, duration: 0.38, ease: 'back.out(1.8)' },
      0.06
    );
  }

  // Resume continuous Winner Celebration Idle state seamlessly
  tl.add(
    WinnerCelebrationIdleTimeline(
      isMultiDraw ? ({} as GrandBoxRefs) : refs,
      orbitState,
      rawSettings,
      isGrandPrize
    ),
    0.12
  );

  return tl;
}

/**
 * Coordinates an individual Winner Card Unit's staged reveal & continuous idle celebration
 * inside the Multiple Draw Winner Cards Grid without interfering with global managed timelines.
 */
export function MultiCardWinnerRevealTimeline(
  cardRefs: GrandBoxRefs,
  options: {
    settings?: Partial<DrawAnimationSettings> | null;
    isGrandPrize?: boolean;
    staggerDelaySec?: number;
    isConfirmed?: boolean;
  }
): gsap.core.Timeline {
  const cfg = sanitizeAnimationSettings(options.settings);
  const gp = resolveGrandPrizeExperienceSettings(cfg);
  const grandActive = Boolean(options.isGrandPrize) && gp.enabled;
  const stagger = Math.max(0, options.staggerDelaySec ?? 0);
  const transitionScale = grandActive
    ? Math.max(0.45, Math.min(1.85, gp.winnerRevealTransitionSpeed / 0.85))
    : 1;

  const tl = gsap.timeline();

  const ticket = cardRefs.winnerTicket;
  const meta = cardRefs.winnerMeta;
  const badge = cardRefs.winnerCategoryBadge;
  const grandBadge = cardRefs.winnerGrandBadge;
  const divider = cardRefs.winnerDividerEl;
  const nameEl = cardRefs.winnerNameEl;
  const prizeLabelEl = cardRefs.winnerPrizeLabelEl;
  const prizeValueEl = cardRefs.winnerPrizeValueEl;
  const prizeAccents = cardRefs.winnerPrizeAccents;
  const sparkleStars = cardRefs.winnerSparkleStars;
  const ambientGlow = cardRefs.winnerAmbientGlow;
  const confirmedBadge = cardRefs.confirmedBadge;

  const badgeAlreadyVisible =
    badge?.getAttribute('data-badge-visible') === 'true' &&
    Number(gsap.getProperty(badge, 'opacity')) > 0.85;

  if (options.isConfirmed) {
    // Immediate settled confirmed state + idle celebration loop
    if (ticket) {
      gsap.set(ticket, { y: 0, scale: 1.015, opacity: 1, rotation: 0 });
      tl.fromTo(
        ticket,
        { scale: 1.015 },
        { scale: 1.04, duration: 0.16, yoyo: true, repeat: 1, ease: 'power2.out' },
        stagger * 0.5
      );
    }
    if (badge) {
      gsap.set(badge, {
        opacity: 1,
        scale: 1,
        y: 0,
        boxShadow: '0 0 10px rgba(37, 198, 192, 0.24)',
      });
    }
    if (grandActive && grandBadge) {
      gsap.set(grandBadge, { opacity: 1, scale: 1, y: 0 });
    }
    if (meta) gsap.set(meta, { y: 0, opacity: 1 });
    if (divider) gsap.set(divider, { scaleX: 1, opacity: 1 });
    if (nameEl) gsap.set(nameEl, { y: 0, scale: 1, opacity: 1 });
    if (prizeLabelEl) gsap.set(prizeLabelEl, { y: 0, opacity: 1 });
    if (prizeValueEl) gsap.set(prizeValueEl, { y: 0, scale: 1, opacity: 1 });
    if (grandActive && prizeAccents) gsap.set(prizeAccents, { scale: 1, opacity: 1 });
    if (grandActive && sparkleStars) gsap.set(sparkleStars, { scale: 1, opacity: 0.92 });
    if (confirmedBadge) {
      tl.fromTo(
        confirmedBadge,
        { scale: 0.82, opacity: 0, y: 8 },
        { scale: 1, opacity: 1, y: 0, duration: 0.34, ease: 'back.out(1.8)' },
        0.04 + stagger * 0.5
      );
    }
    tl.add(
      WinnerCelebrationIdleTimeline(cardRefs, undefined, cfg, Boolean(options.isGrandPrize), {
        unmanaged: true,
      }),
      0.1 + stagger * 0.5
    );
    return tl;
  }

  // Reveal sequence: ensure badge visible -> winner name -> prize info -> ambient glow -> idle
  if (meta) gsap.set(meta, { y: 0, opacity: 1 });
  if (divider) gsap.set(divider, { scaleX: 0.25, opacity: 0 });
  if (nameEl) gsap.set(nameEl, { y: 14, scale: 0.92, opacity: 0 });
  if (prizeLabelEl) gsap.set(prizeLabelEl, { y: 8, opacity: 0 });
  if (prizeValueEl) gsap.set(prizeValueEl, { y: 10, scale: 0.95, opacity: 0 });
  if (prizeAccents) gsap.set(prizeAccents, { scale: 0.82, opacity: 0 });
  if (sparkleStars) gsap.set(sparkleStars, { scale: 0.88, opacity: 0 });

  if (ticket) {
    tl.to(
      ticket,
      {
        y: 0,
        scale: 1.02,
        opacity: 1,
        rotation: 0,
        duration: 0.42 * transitionScale,
        ease: 'expo.out',
      },
      stagger
    );
  }

  const tBadge = stagger + (badgeAlreadyVisible ? 0.04 : 0.14) * transitionScale;
  const tName = stagger + (badgeAlreadyVisible ? 0.18 : 0.42) * transitionScale;
  const tPrize = stagger + (badgeAlreadyVisible ? 0.48 : 0.72) * transitionScale;
  const tCelebrate = stagger + (badgeAlreadyVisible ? 0.82 : 1.06) * transitionScale;
  const tIdle = tCelebrate + 0.38;

  if (!badgeAlreadyVisible) {
    tl.add(
      WinnerChallengeBadgeRevealTimeline(cardRefs, Boolean(options.isGrandPrize), {
        unmanaged: true,
      }),
      tBadge
    );
  } else {
    if (badge) {
      gsap.set(badge, {
        opacity: 1,
        scale: 1,
        y: 0,
        boxShadow: '0 0 10px rgba(37, 198, 192, 0.24)',
      });
    }
    if (grandActive && grandBadge) {
      gsap.set(grandBadge, { opacity: 1, scale: 1, y: 0 });
    }
  }

  tl.call(() => {
    setWinnerRevealStateAttribute(cardRefs, 'WINNER_NAME_REVEAL');
  }, [], tName);

  if (divider) {
    tl.to(
      divider,
      { scaleX: 1, opacity: 1, duration: 0.24 * transitionScale, ease: 'power2.out' },
      tName
    );
  }

  if (nameEl) {
    tl.fromTo(
      nameEl,
      { y: grandActive ? 18 : 14, scale: grandActive ? 0.88 : 0.92, opacity: 0 },
      {
        keyframes: [
          {
            y: -2,
            scale: grandActive ? 1.045 : 1.03,
            opacity: 1,
            duration: 0.26 * transitionScale,
            ease: 'power3.out',
          },
          {
            y: 0,
            scale: 1,
            opacity: 1,
            duration: 0.16 * transitionScale,
            ease: 'sine.out',
          },
        ],
      },
      tName + 0.03
    );
  }

  tl.call(() => {
    setWinnerRevealStateAttribute(cardRefs, 'PRIZE_INFORMATION_REVEAL');
  }, [], tPrize);

  if (prizeLabelEl) {
    tl.fromTo(
      prizeLabelEl,
      { y: 8, opacity: 0 },
      { y: 0, opacity: 1, duration: 0.22 * transitionScale, ease: 'power2.out' },
      tPrize
    );
  }

  if (prizeValueEl) {
    tl.fromTo(
      prizeValueEl,
      { y: 10, scale: 0.95, opacity: 0 },
      {
        y: 0,
        scale: 1,
        opacity: 1,
        duration: 0.26 * transitionScale,
        ease: 'back.out(1.6)',
      },
      tPrize + 0.09
    );
  }

  if (grandActive && prizeAccents) {
    tl.fromTo(
      prizeAccents,
      { scale: 0.82, opacity: 0 },
      { scale: 1, opacity: 1, duration: 0.28 * transitionScale, ease: 'back.out(1.8)' },
      tPrize + 0.12
    );
  }

  tl.call(() => {
    setWinnerRevealStateAttribute(cardRefs, 'CELEBRATION');
  }, [], tCelebrate);

  if (ambientGlow) {
    tl.fromTo(
      ambientGlow,
      { opacity: 0, scale: 0.92 },
      {
        opacity: grandActive ? Math.min(1, gp.ambientGlowIntensity / 90) : 0.72,
        scale: grandActive ? 1.04 : 1.02,
        duration: 0.36,
        ease: 'power2.out',
      },
      tCelebrate
    );
  }

  if (grandActive && sparkleStars) {
    tl.fromTo(
      sparkleStars,
      { opacity: 0, scale: 0.86 },
      {
        opacity: Math.min(1, gp.sparkleIntensity / 85),
        scale: 1,
        duration: 0.36,
        ease: 'back.out(1.7)',
      },
      tCelebrate + 0.05
    );
  }

  tl.add(
    WinnerCelebrationIdleTimeline(cardRefs, undefined, cfg, Boolean(options.isGrandPrize), {
      unmanaged: true,
    }),
    tIdle
  );

  return tl;
}

/**
 * 7. NextDrawTransitionTimeline
 * Smoothly retracts previous winner card and restores the closed Original BCA DrawBox at center stage.
 */
export function NextDrawTransitionTimeline(
  refs: GrandBoxRefs,
  orbitState?: BibOrbitState,
  onComplete?: () => void,
  rawSettings?: Partial<DrawAnimationSettings> | null
): gsap.core.Timeline {
  killActiveBoxTweens(refs, orbitState);
  const cfg = sanitizeAnimationSettings(rawSettings);
  const dur = cfg.transitionDuration;
  const k = dur / 0.8;

  const tl = gsap.timeline({
    onComplete: () => {
      resetBoxToClosedPosture(refs, orbitState);
      onComplete?.();
    },
  });

  if (refs.confirmedBadge) {
    tl.to(refs.confirmedBadge, { opacity: 0, scale: 0.85, duration: 0.18 * k }, 0);
  }
  if (refs.winnerCongratsLabel) {
    tl.to(refs.winnerCongratsLabel, { opacity: 0, y: 6, duration: 0.18 * k }, 0);
  }
  if (refs.winnerMeta) {
    tl.to(refs.winnerMeta, { opacity: 0, y: 8, duration: 0.2 * k }, 0);
  }
  if (refs.winnerHeaderLabel) {
    tl.to(refs.winnerHeaderLabel, { opacity: 0, y: -6, duration: 0.2 * k }, 0);
  }
  if (refs.reelStageContainer) {
    tl.to(
      refs.reelStageContainer,
      {
        yPercent: getReelStageBaseYPercent(refs.reelStageContainer),
        y: 92,
        scale: 0.8,
        opacity: 0,
        duration: 0.42 * k,
        ease: 'power3.in',
      },
      0.04 * k
    );
  }
  if (refs.backdropDimVeil) {
    tl.to(refs.backdropDimVeil, { opacity: 0, duration: 0.45 * k }, 0.08 * k);
  }
  if (refs.boxRays) {
    tl.to(refs.boxRays, { opacity: 0, scale: 0.1, duration: 0.35 * k }, 0.06 * k);
  }
  if (refs.boxRays2) {
    tl.to(refs.boxRays2, { opacity: 0, scale: 0.1, duration: 0.35 * k }, 0.06 * k);
  }
  if (refs.burstFlash) {
    tl.to(refs.burstFlash, { opacity: 0, scale: 1, duration: 0.28 * k }, 0.08 * k);
  }

  // Restore closed BCA DrawBox cleanly at stage center
  if (refs.boxLid) {
    gsap.set(refs.boxLid, { x: 0, y: 0, rotation: 0, scale: 1, opacity: 1 });
  }
  if (refs.boxShaker) {
    gsap.set(refs.boxShaker, { x: 0, y: 0, rotation: 0 });
  }
  if (refs.seamGlow) {
    gsap.set(refs.seamGlow, { opacity: 0, scaleX: 1, scaleY: 1 });
  }
  if (refs.boxAssembly) {
    tl.fromTo(
      refs.boxAssembly,
      { x: 0, y: 48, rotation: 0, scaleX: 0.88, scaleY: 0.88, opacity: 0 },
      {
        x: 0,
        y: 0,
        rotation: 0,
        scaleX: 1,
        scaleY: 1,
        opacity: 1,
        duration: 0.52 * k,
        ease: 'expo.out',
      },
      0.22 * k
    );
  }
  if (refs.floorShadow) {
    tl.to(
      refs.floorShadow,
      { y: 0, scaleX: 1, opacity: 0.88, duration: 0.52 * k, ease: 'power3.inOut' },
      0.22 * k
    );
  }
  if (refs.boxGlow) {
    tl.to(refs.boxGlow, { opacity: 0.85, scale: 1, duration: 0.45 * k }, 0.22 * k);
  }
  if (refs.spotlight) {
    tl.to(refs.spotlight, { opacity: 0.85, scale: 1, duration: 0.45 * k }, 0.24 * k);
  }

  return tl;
}
