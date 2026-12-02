/**
 * BCA × CitraLand Marathon — 3D ROTATING PRIZE CARD CAROUSEL & GRAND PRIZE SPOTLIGHT
 * Pure mathematical controller separating:
 *  1. Prize data binding & Grand Prize classification (`preparePrizeOrbitItems`, `findGrandPrizeOrbitIndex`)
 *  2. Responsive 3D carousel, 3:4 portrait card geometry & per-step schedule (`resolvePrizeOrbitGeometry`)
 *  3. 360-degree revolution around a fixed central vertical axis (`computePrizeOrbitPosition`)
 *  4. CSS 3D perspective projection (`projectOrbitPoint`)
 *  5. Continuous depth factor (`depthFactor = (z + radiusZ) / (2 * radiusZ)`) & hierarchy
 *  6. Normal 2s front spotlight vs. Grand Prize Spotlight (`Approach -> Entrance -> 4s Hold -> Exit`) (`samplePrizeOrbitTimeline`)
 *
 * 3D Carousel Mechanism (fixed central vertical axis, stationary reference ring):
 *   theta = relative angle around central vertical axis (0 = FRONT, +PI/2 = RIGHT, PI = BACK, -PI/2 = LEFT)
 *   x = sin(theta) * radiusX
 *   z = cos(theta) * radiusZ + emergeZ
 *   depthFactor = (cos(theta) * radiusZ + radiusZ) / (2 * radiusZ)   ∈ [0, 1]
 *   The reference orbit ring remains 100% stationary while the cards revolve 360° around the central axis.
 */

import type { DrawAnimationSettings, Prize } from '@/types';
import { sanitizeAnimationSettings } from '@/constants/animationSettings';

export const PRIZE_ORBIT_ARENA_WIDTH = 780;
export const PRIZE_ORBIT_ARENA_HEIGHT = 680;
export const PRIZE_ORBIT_PERSPECTIVE_PX = 1200;
export const FRONT_ANCHOR_ANGLE_RAD = 0; // 0 rad: frontmost position closest to audience (x = 0, z = +radiusZ)
export const PRIZE_ORBIT_MAX_YAW_DEG = 34; // Compact 3D carousel perspective angle on side cards matching reference video

export type GrandPrizeSpotlightPhase =
  | 'none'
  | 'approaching'
  | 'entering'
  | 'holding'
  | 'exiting';

export function resolvePrizeIconQuery(
  prize: { name?: string; animation_style?: string | null } | null | undefined
): string {
  if (!prize) return 'trophy';
  const style = (prize.animation_style || '').trim().toLowerCase();
  if (
    style &&
    style !== 'standard' &&
    style !== 'confetti' &&
    style !== 'spotlight' &&
    style !== 'gift'
  ) {
    return style;
  }
  return `${prize.name || ''} ${style}`.trim();
}

export interface PreparedPrizeOrbitItem {
  prize: Prize;
  orbitIndex: number;
  isGrand: boolean;
  tierLabel: string;
  quantityLabel: string;
  remainingLabel: string;
}

export interface PrizeOrbitStepSchedule {
  stepIndex: number;
  isGrandStep: boolean;
  approachesGrandNext: boolean;
  startTimeSec: number;
  holdSec: number;
  transitionSec: number;
  totalStepSec: number;
}

export interface PrizeOrbitGeometry {
  arenaWidth: number;
  arenaHeight: number;
  perspectivePx: number;
  centerX: number; // Fixed central vertical axis X inside arena (px)
  centerY: number; // Fixed central vertical axis Y inside arena (px)
  rx: number; // Horizontal carousel radius around central axis (px)
  ry: number; // Stationary orbit ring vertical perspective semi-axis (px)
  elevation: number; // Subtle camera elevation tilt front-to-back (px)
  depth: number; // Z radius (`radiusZ`) of the 3D carousel (px)
  emergePx: number; // Extra translateZ when a normal front card emerges into spotlight (px)
  grandEmergePx: number; // Extra translateZ when the Grand Prize card physically steps forward (px)
  cardWidth: number; // Large 3:4 portrait card width (px)
  cardHeight: number; // Large 3:4 portrait card height (px)
  frontScale: number;
  backScale: number;
  frontVisualScale: number; // Total on-screen visual scale of a normal docked front card
  grandVisualScale: number; // Total on-screen visual scale of the Grand Prize front card
  holdSec: number; // Stationary pause at front-center for normal prizes (default 2.0s)
  effectiveTransitionSec: number;
  stepCycleSec: number;
  fullLoopSec: number;
  // Grand Prize Spotlight configuration & per-step schedule
  enableGrandPrizeAnimation: boolean;
  grandOrbitIndex: number; // -1 when no Grand Prize is active or special animation is disabled
  grandHoldSec: number; // Stationary pause for Grand Prize (default 4.0s)
  grandScaleMultiplier: number; // Default 1.15
  grandEntranceSec: number; // Default 0.75s
  grandLightSweepSec: number; // Default 0.9s
  grandExitSec: number; // Default 0.7s
  grandApproachTransitionSec: number; // Extended decelerating transition into Grand Prize
  grandDepartureTransitionSec: number; // Smooth exit transition out of Grand Prize
  grandSpotlightIntensity: number; // 0..1
  grandRingIntensity: number; // 0..1
  grandParticleIntensity: number; // 0..1
  stepSchedules: PrizeOrbitStepSchedule[];
}

export interface PrizeOrbitDepthMetrics {
  depth: number; // depthFactor = (z + radiusZ) / (2 * radiusZ) ∈ [0.0 (back) .. 1.0 (front)]
  scale: number; // Intrinsic scale multiplier from depthFactor
  opacity: number;
  dimOverlayOpacity: number;
  zIndex: number;
}

export interface PrizeFrontHighlightMetrics {
  angularDistanceRad: number;
  highlightStrength: number;
  foregroundOffsetPx: number; // Extra translateZ toward audience at front
  isFrontCard: boolean;
}

export interface OrbitPoint3D {
  x: number;
  y: number;
  z: number;
}

export interface ProjectedOrbitPoint {
  x: number; // Projected screen offset from central axis (px)
  y: number;
  magnification: number; // perspective / (perspective - z)
}

export interface PrizeOrbitCardTransform {
  orbitIndex: number;
  angleRad: number;
  /** 3D transform values applied via CSS `translate3d` under `perspective` */
  tx: number;
  ty: number;
  tz: number;
  rotateYDeg: number;
  rotateXDeg: number;
  rotateZDeg: number;
  cssScale: number;
  /** Projected on-screen coordinates & effective visual scale */
  x: number;
  y: number;
  scale: number; // Total visual scale = perspective magnification × cssScale
  opacity: number;
  dimOverlayOpacity: number;
  zIndex: number;
  depth: number; // depthFactor ∈ [0, 1]
  highlightStrength: number;
  isFrontCard: boolean;
  isGrandCard: boolean;
  holdProgress: number;
  floatOffsetY: number;
  grandCardBoost: number;
  grandLightSweepProgress: number;
  grandLightSweepOpacity: number;
}

export interface PrizeOrbitFrameSnapshot {
  virtualStep: number;
  activeFrontIndex: number;
  isHoldingFront: boolean;
  holdProgress: number;
  grandPhase: GrandPrizeSpotlightPhase;
  isGrandFrontActive: boolean;
  grandStageBlend: number;
  grandApproachProgress: number;
  grandEntranceProgress: number;
  grandLabelProgress: number;
  grandRingProgress: number;
  grandRingScale: number;
  grandRingOpacity: number;
  grandSpotlightOpacity: number;
  grandParticleOpacity: number;
  grandOrbitGoldAccent: number;
  cards: PrizeOrbitCardTransform[];
}

export function normalizeSignedAngle(rad: number): number {
  const twoPi = Math.PI * 2;
  let a = ((rad + Math.PI) % twoPi + twoPi) % twoPi - Math.PI;
  if (a <= -Math.PI) a += twoPi;
  return a;
}

/**
 * C2-continuous quintic ease-in-out (smootherstep): zero velocity and acceleration at both ends,
 * guaranteeing smooth departure from and arrival into the front card hold.
 */
export function quinticEaseInOut(u: number): number {
  const t = Math.min(1, Math.max(0, u));
  return t * t * t * (10 - 15 * t + 6 * t * t);
}

/**
 * Asymmetric C2-continuous deceleration curve used when the carousel approaches the Grand Prize.
 * Starts smoothly from rest (`u = 0`) and stretches the deceleration tail (`u -> 1`) so the
 * carousel visibly slows down with ceremony as the Grand Prize glides into the foreground.
 */
export function grandApproachEaseInOut(u: number): number {
  const q = quinticEaseInOut(u);
  return 1 - Math.pow(Math.max(0, 1 - q), 1.38);
}

/**
 * Binds real database `Prize[]` records into ordered carousel items without mutating source data.
 * Identifies the Grand Prize strictly via database classification (`prize.prize_tier === 'grand'`),
 * never by matching the prize name text. Only one prize is marked `isGrand: true` (the primary
 * Grand Prize in showcase order); if no Grand Prize is configured, all items have `isGrand: false`.
 */
export function preparePrizeOrbitItems(prizes: Prize[]): PreparedPrizeOrbitItem[] {
  if (!Array.isArray(prizes) || prizes.length === 0) return [];

  const activePrizes = prizes.filter((p) => p && p.status !== 'archived');
  if (activePrizes.length === 0) return [];

  const total = activePrizes.length;
  const sortedByOrder = [...activePrizes].sort(
    (a, b) =>
      (Number(a.display_order) || 0) - (Number(b.display_order) || 0) ||
      (a.created_at || '').localeCompare(b.created_at || '')
  );
  const ordered = sortedByOrder.reverse();

  let grandAssigned = false;

  return ordered.map((prize, idx) => {
    const isGrand = !grandAssigned && prize.prize_tier === 'grand';
    if (isGrand) {
      grandAssigned = true;
    }
    const tierNumber = Math.max(1, total - idx);
    const tierLabel = isGrand
      ? 'GRAND PRIZE'
      : `TIER ${String(tierNumber).padStart(2, '0')}`;
    const qty = Math.max(1, Number(prize.quantity) || 1);
    const rem = Math.max(0, Number(prize.remaining_quantity ?? qty));

    return {
      prize,
      orbitIndex: idx,
      isGrand,
      tierLabel,
      quantityLabel: `×${qty}`,
      remainingLabel:
        rem === qty
          ? `${qty} ${qty === 1 ? 'WINNER' : 'WINNERS'}`
          : `${rem} OF ${qty} REMAINING`,
    };
  });
}

/**
 * Returns the `orbitIndex` of the Grand Prize item (`isGrand === true`), or `-1` if no Grand Prize exists.
 */
export function findGrandPrizeOrbitIndex(items: PreparedPrizeOrbitItem[]): number {
  if (!Array.isArray(items) || items.length === 0) return -1;
  return items.findIndex((item) => item.isGrand);
}

/** CSS perspective magnification for a point at depth `z`. */
export function perspectiveMagnification(z: number, perspectivePx: number): number {
  const safeDen = Math.max(perspectivePx * 0.25, perspectivePx - z);
  return perspectivePx / safeDen;
}

/** Projects a 3D carousel point into 2D screen offsets relative to `(centerX, centerY)`. */
export function projectOrbitPoint(p: OrbitPoint3D, perspectivePx: number): ProjectedOrbitPoint {
  const m = perspectiveMagnification(p.z, perspectivePx);
  return { x: p.x * m, y: p.y * m, magnification: m };
}

/**
 * 3D Rotating Carousel position around the fixed vertical central axis:
 *   - `angleRad = 0`     -> FRONT (`x = 0`, `z = +depth + forwardOffsetPx`)
 *   - `angleRad = +PI/2` -> RIGHT SIDE (`x = +rx`, `z = 0`)
 *   - `angleRad = ±PI`   -> BACK (`x = 0`, `z = -depth`)
 *   - `angleRad = -PI/2` -> LEFT SIDE (`x = -rx`, `z = 0`)
 */
export function computePrizeOrbitPosition(
  angleRad: number,
  rx: number,
  elevation: number,
  depth: number,
  forwardOffsetPx: number = 0
): OrbitPoint3D {
  const sinA = Math.sin(angleRad);
  const cosA = Math.cos(angleRad); // +1 at front, 0 at sides, -1 at back
  const depthFactor = (cosA + 1) * 0.5; // (z + radiusZ) / (2 * radiusZ) ∈ [0, 1]

  return {
    x: sinA * rx,
    // 3D turntable camera tilt: rear cards sit higher in perspective, front card steps down into foreground
    y: cosA * (elevation * 0.62) - (1 - depthFactor) * (elevation * 1.42),
    z: cosA * depth + forwardOffsetPx,
  };
}

/**
 * Generates the stationary 3D reference orbit ring paths (split into far/rear arc and near/front arc).
 * The orbit ring never rotates; only the cards revolve 360° around the central axis.
 */
export function buildProjectedOrbitPaths(
  geom: PrizeOrbitGeometry,
  radialOffsetPx: number = 0,
  segments: number = 96
): { far: string; near: string } {
  const ringRx = Math.min(geom.arenaWidth * 0.46, geom.rx * 1.54) + radialOffsetPx;
  const ringDepth = geom.depth * 1.08 + radialOffsetPx * 0.6;
  const ringYOffset = 22; // Waist plane of the 3D carousel

  const pt = (theta: number) => {
    const sinT = Math.sin(theta);
    const cosT = Math.cos(theta);
    const p3: OrbitPoint3D = {
      x: sinT * ringRx,
      y: ringYOffset + cosT * (geom.ry * 1.45),
      z: cosT * ringDepth,
    };
    const p = projectOrbitPoint(p3, geom.perspectivePx);
    return `${(geom.centerX + p.x).toFixed(1)} ${(geom.centerY + p.y).toFixed(1)}`;
  };

  const half = Math.max(12, Math.round(segments / 2));
  const near: string[] = [];
  const far: string[] = [];

  for (let i = 0; i <= half; i++) {
    // Near half of stationary ring: theta ∈ [-PI/2, +PI/2] where cos(theta) >= 0 (z >= 0)
    const thetaNear = -Math.PI * 0.5 + (Math.PI * i) / half;
    near.push(pt(thetaNear));

    // Far half of stationary ring: theta ∈ [+PI/2, +3*PI/2] where cos(theta) <= 0 (z <= 0)
    const thetaFar = Math.PI * 0.5 + (Math.PI * i) / half;
    far.push(pt(thetaFar));
  }

  return {
    near: `M ${near.join(' L ')}`,
    far: `M ${far.join(' L ')}`,
  };
}

function buildStepSchedules(
  safeCount: number,
  effectiveGrandIndex: number,
  holdSec: number,
  grandHoldSec: number,
  effectiveTransitionSec: number,
  grandApproachTransitionSec: number,
  grandDepartureTransitionSec: number
): { stepSchedules: PrizeOrbitStepSchedule[]; fullLoopSec: number } {
  const stepSchedules: PrizeOrbitStepSchedule[] = [];
  let cursorSec = 0;

  for (let k = 0; k < safeCount; k++) {
    const isGrandStep = effectiveGrandIndex >= 0 && k === effectiveGrandIndex;
    const approachesGrandNext =
      effectiveGrandIndex >= 0 &&
      safeCount > 1 &&
      (k + 1) % safeCount === effectiveGrandIndex;

    const stepHoldSec = isGrandStep ? grandHoldSec : holdSec;
    const stepTransitionSec =
      safeCount === 1
        ? effectiveTransitionSec
        : isGrandStep
        ? grandDepartureTransitionSec
        : approachesGrandNext
        ? grandApproachTransitionSec
        : effectiveTransitionSec;
    const totalStepSec = Number((stepHoldSec + stepTransitionSec).toFixed(4));

    stepSchedules.push({
      stepIndex: k,
      isGrandStep,
      approachesGrandNext,
      startTimeSec: Number(cursorSec.toFixed(4)),
      holdSec: stepHoldSec,
      transitionSec: stepTransitionSec,
      totalStepSec,
    });

    cursorSec += totalStepSec;
  }

  return {
    stepSchedules,
    fullLoopSec: Number(cursorSec.toFixed(4)),
  };
}

/**
 * Computes responsive 3D carousel geometry with adaptive ~3:4 portrait prize cards
 * and synchronized per-step timings for normal prizes (2s hold) and the Grand Prize (4s spotlight hold).
 */
export function resolvePrizeOrbitGeometry(
  rawSettings?: Partial<DrawAnimationSettings> | null,
  prizeCount: number = 4,
  stageScale: number = 1,
  arenaWidth: number = PRIZE_ORBIT_ARENA_WIDTH,
  arenaHeight: number = PRIZE_ORBIT_ARENA_HEIGHT,
  grandOrbitIndex: number = -1
): PrizeOrbitGeometry {
  const cfg = sanitizeAnimationSettings(rawSettings);
  const safeCount = Math.max(1, prizeCount);
  const perspectivePx = PRIZE_ORBIT_PERSPECTIVE_PX;
  const isFullscreen = arenaWidth > 1000;

  // Fixed large 3:4 portrait card dimensions across all prize counts (matching overview.mp4 reference cylinder)
  const basePortraitUnit = isFullscreen ? 108 : 98;
  const portraitUnit = Math.round(basePortraitUnit * (stageScale < 0.82 ? 1.02 : 1));
  const cardWidth = portraitUnit * 3; // 324px fullscreen / 294px standard
  const cardHeight = portraitUnit * 4; // 432px fullscreen / 392px standard

  const frontScale = 1.0;
  const backScale = 0.78;

  // Compact 6-slot (60°) cylinder radius `rx` & `depth`:
  // At ±60°, sin(60°)*rx places the left & right neighbor cards right alongside the center card
  // with their inner edges separated by only ~14-20px while angled outward along the cylinder tangent.
  const rx = Number((isFullscreen ? cardWidth * 0.91 : cardWidth * 0.88).toFixed(2));
  const depth = Number((isFullscreen ? 176 : 154).toFixed(2));
  const elevation = 12;
  const ry = Number((isFullscreen ? 44 : 38).toFixed(2));
  const emergePx = 16;
  const grandEmergePx = 28;

  const mFront = perspectiveMagnification(depth + emergePx, perspectivePx);
  const frontCssScale = (frontScale * 1.05) / mFront;
  const frontVisualScale = Number((mFront * frontCssScale).toFixed(4));

  const grandScaleMultiplier = Number(Math.max(1.0, Math.min(1.08, cfg.grandPrizeScaleMultiplier)).toFixed(4));
  const maxSafeGrandVisualScale = Math.min(
    (arenaHeight - 44) / cardHeight,
    (arenaWidth - 40) / cardWidth
  );
  const grandVisualScale = Number(
    Math.min(maxSafeGrandVisualScale, frontVisualScale * grandScaleMultiplier).toFixed(4)
  );

  const centerX = arenaWidth * 0.5;
  const centerY = Number((arenaHeight * 0.5 + 4).toFixed(2));

  const speedMultiplier = Math.max(0.25, cfg.prizeOrbitSpeed / 100);
  // Continuous, smooth rotation per card slot (~3.2s at 100% speed, scaling smoothly up to 250% speed)
  const continuousStepSec = Number(
    Math.max(0.65, (cfg.prizeOrbitTransitionDuration + 2.0) / speedMultiplier).toFixed(4)
  );
  const effectiveTransitionSec = continuousStepSec;
  const holdSec = 0;
  const stepCycleSec = continuousStepSec;

  const enableGrandPrizeAnimation = Boolean(cfg.enableGrandPrizeAnimation);
  const effectiveGrandIndex =
    enableGrandPrizeAnimation && grandOrbitIndex >= 0 && grandOrbitIndex < safeCount
      ? grandOrbitIndex
      : -1;

  const grandHoldSec = 0;
  const grandEntranceSec = Number(Math.max(0.2, cfg.grandCardEntranceDuration).toFixed(4));
  const grandLightSweepSec = Number(Math.max(0.25, cfg.grandLightSweepDuration).toFixed(4));
  const grandExitSec = Number(Math.max(0.2, cfg.grandPrizeExitDuration).toFixed(4));

  // Keep continuous uniform rotation speed across all steps including Grand Prize
  const grandApproachTransitionSec = effectiveTransitionSec;
  const grandDepartureTransitionSec = effectiveTransitionSec;

  const grandSpotlightIntensity = Number((cfg.grandSpotlightIntensity / 100).toFixed(4));
  const grandRingIntensity = Number((cfg.grandRingIntensity / 100).toFixed(4));
  const grandParticleIntensity = Number((cfg.grandParticleIntensity / 100).toFixed(4));

  const { stepSchedules, fullLoopSec } = buildStepSchedules(
    safeCount,
    effectiveGrandIndex,
    holdSec,
    grandHoldSec,
    effectiveTransitionSec,
    grandApproachTransitionSec,
    grandDepartureTransitionSec
  );

  return {
    arenaWidth,
    arenaHeight,
    perspectivePx,
    centerX,
    centerY,
    rx,
    ry,
    elevation,
    depth,
    emergePx,
    grandEmergePx,
    cardWidth,
    cardHeight,
    frontScale,
    backScale,
    frontVisualScale,
    grandVisualScale,
    holdSec,
    effectiveTransitionSec,
    stepCycleSec,
    fullLoopSec,
    enableGrandPrizeAnimation,
    grandOrbitIndex: effectiveGrandIndex,
    grandHoldSec,
    grandScaleMultiplier,
    grandEntranceSec,
    grandLightSweepSec,
    grandExitSec,
    grandApproachTransitionSec,
    grandDepartureTransitionSec,
    grandSpotlightIntensity,
    grandRingIntensity,
    grandParticleIntensity,
    stepSchedules,
  };
}

/**
 * Returns the exact loop timestamp (`elapsedSec`) where the Grand Prize Approach phase begins,
 * so CRM preview or tests can jump directly to the Grand Prize Approach -> Entrance -> 4s Hold -> Exit sequence.
 */
export function getGrandPrizeApproachStartSec(geom: PrizeOrbitGeometry): number {
  if (geom.grandOrbitIndex < 0 || geom.stepSchedules.length <= 1) {
    return 0;
  }
  const count = geom.stepSchedules.length;
  const approachStepIdx = (geom.grandOrbitIndex - 1 + count) % count;
  const step = geom.stepSchedules[approachStepIdx];
  if (!step) return 0;
  return Number((step.startTimeSec + step.holdSec).toFixed(4));
}

/**
 * Depth hierarchy driven by `depthFactor = (z + radiusZ) / (2 * radiusZ)`:
 *  - Back of carousel (`cos = -1` -> `depthFactor = 0`): smaller, darker, lowest z-index
 *  - Sides of carousel (`cos = 0` -> `depthFactor = 0.5`): medium scale, intermediate z-index
 *  - Front of carousel (`cos = +1` -> `depthFactor = 1`): largest, 100% opaque, highest z-index
 */
export function computePrizeOrbitDepth(
  angleRad: number,
  frontScale: number,
  backScale: number
): PrizeOrbitDepthMetrics {
  const cosVal = Math.cos(angleRad); // +1 at front (0 rad), -1 at back (PI rad)
  const depthFactor = Math.min(1, Math.max(0, (cosVal + 1) * 0.5));

  const scale = backScale + depthFactor * (frontScale - backScale);
  const opacity = 0.78 + 0.22 * Math.pow(depthFactor, 0.75);
  const dimOverlayOpacity = (1 - depthFactor) * 0.42;
  const zIndex = 100 + Math.round(depthFactor * 100);

  return {
    depth: depthFactor,
    scale,
    opacity,
    dimOverlayOpacity,
    zIndex,
  };
}

/** Proximity to the frontmost position (`angle = 0`) -> smooth spotlight intensity & Z emergence. */
export function computePrizeFrontHighlight(
  angleRad: number,
  stepAngleRad: number,
  isHoldingAtFront: boolean = false,
  emergePx: number = 56
): PrizeFrontHighlightMetrics {
  const angularDistanceRad = Math.abs(normalizeSignedAngle(angleRad - FRONT_ANCHOR_ANGLE_RAD));
  const captureHalfAngle = Math.max(0.28, Math.min(Math.PI * 0.48, stepAngleRad * 0.68));

  let highlightStrength = 0;
  if (angularDistanceRad < captureHalfAngle) {
    const q = 1 - angularDistanceRad / captureHalfAngle;
    highlightStrength = q * q * (3 - 2 * q);
  }

  const isFrontCard =
    angularDistanceRad <= Math.max(0.08, stepAngleRad * 0.24) ||
    (isHoldingAtFront && angularDistanceRad < 0.02);

  return {
    angularDistanceRad,
    highlightStrength,
    foregroundOffsetPx: emergePx * highlightStrength,
    isFrontCard,
  };
}

interface GrandEnvelopeState {
  grandPhase: GrandPrizeSpotlightPhase;
  isGrandFrontActive: boolean;
  grandStageBlend: number;
  grandApproachProgress: number;
  grandEntranceProgress: number;
  grandLabelProgress: number;
  grandRingProgress: number;
  grandRingScale: number;
  grandRingOpacity: number;
  grandSpotlightOpacity: number;
  grandParticleOpacity: number;
  grandOrbitGoldAccent: number;
  grandCardBoost: number;
  grandRotateXDeg: number;
  grandFloatOffsetY: number;
  grandLightSweepProgress: number;
  grandLightSweepOpacity: number;
}

const ZERO_GRAND_ENVELOPE: GrandEnvelopeState = {
  grandPhase: 'none',
  isGrandFrontActive: false,
  grandStageBlend: 0,
  grandApproachProgress: 0,
  grandEntranceProgress: 0,
  grandLabelProgress: 0,
  grandRingProgress: 0,
  grandRingScale: 0.88,
  grandRingOpacity: 0,
  grandSpotlightOpacity: 0,
  grandParticleOpacity: 0,
  grandOrbitGoldAccent: 0,
  grandCardBoost: 0,
  grandRotateXDeg: 0,
  grandFloatOffsetY: 0,
  grandLightSweepProgress: 0,
  grandLightSweepOpacity: 0,
};

function buildCard(
  orbitIndex: number,
  angleRad: number,
  stepAngle: number,
  isHolding: boolean,
  holdProgress: number,
  geom: PrizeOrbitGeometry,
  grandEnv: GrandEnvelopeState = ZERO_GRAND_ENVELOPE
): PrizeOrbitCardTransform {
  const isGrandCard = geom.grandOrbitIndex >= 0 && orbitIndex === geom.grandOrbitIndex;
  const cardBoost = isGrandCard ? grandEnv.grandCardBoost : 0;

  const effectiveEmergePx = isGrandCard
    ? geom.emergePx + (geom.grandEmergePx - geom.emergePx) * cardBoost
    : geom.emergePx;

  const depthMetrics = computePrizeOrbitDepth(angleRad, geom.frontScale, geom.backScale);
  const front = computePrizeFrontHighlight(angleRad, stepAngle, isHolding, effectiveEmergePx);

  // When the Grand Prize is actively boosted, ensure its Z-offset reflects its physical emergence
  const foregroundOffsetPx = isGrandCard
    ? Math.max(front.foregroundOffsetPx, effectiveEmergePx * cardBoost)
    : front.foregroundOffsetPx;

  const p3 = computePrizeOrbitPosition(
    angleRad,
    geom.rx,
    geom.elevation,
    geom.depth,
    foregroundOffsetPx
  );

  // Subtle vertical optical centering during Grand Prize foreground emergence so 1.15x scale stays within arena bounds
  if (isGrandCard && cardBoost > 0) {
    p3.y -= 26 * cardBoost;
  }

  const proj = projectOrbitPoint(p3, geom.perspectivePx);
  const h = isGrandCard ? Math.max(front.highlightStrength, cardBoost) : front.highlightStrength;

  // Desired total on-screen scale keeps side cards large (~90% of center card) like overview.mp4
  const baseVisualScale =
    geom.backScale * 0.94 +
    depthMetrics.depth * (geom.frontScale - geom.backScale * 0.94);
  const effectiveFrontVisualScale = isGrandCard
    ? geom.frontVisualScale + (geom.grandVisualScale - geom.frontVisualScale) * cardBoost
    : geom.frontVisualScale;
  const targetVisualScale =
    baseVisualScale * (1 - h) + effectiveFrontVisualScale * h;

  const cssScale = targetVisualScale / Math.max(0.4, proj.magnification);

  // All 6 cylinder slots stay visible around the 360° ring; overflow queue cards (>6 prizes) hide at PI
  let deckVisibility = 1;
  if (geom.stepSchedules.length > 6) {
    const absDeg = Math.abs((angleRad * 180) / Math.PI);
    if (absDeg > 165) {
      deckVisibility = Math.max(0, (179 - absDeg) / 14);
    }
  }

  const rawOpacity = Math.min(1, depthMetrics.opacity * (1 - h) + 1.0 * h);
  const opacity = Number((rawOpacity * deckVisibility).toFixed(4));

  const dimOverlayOpacity = depthMetrics.dimOverlayOpacity * (1 - h);

  // True 3D Convex Cylinder Tangent Rotation (`rotateYDeg`):
  // - Front card (angleRad = 0°): 0°
  // - Right card (angleRad = +60°): +51.6° (inner/left edge closer to viewer, outer/right edge receding)
  // - Left card (angleRad = -60°): -51.6° (inner/right edge closer to viewer, outer/left edge receding)
  // - Side cards (angleRad = ±90°): ±78° (nearly edge-on as they turn around the cylinder)
  // - Rear cards (|angleRad| > 90°): continues smoothly to ±180° so the dark backplate faces the viewer
  const angleDeg = (angleRad * 180) / Math.PI;
  const sign = angleDeg >= 0 ? 1 : -1;
  const absDeg = Math.abs(angleDeg);
  const rotateYDeg = Number(
    (
      sign *
      (absDeg <= 90
        ? absDeg * 0.86
        : 77.4 + ((absDeg - 90) / 90) * 102.6)
    ).toFixed(2)
  );

  // Subtle outward Z-axis roll on side cards matching reference video
  const sideRollDeg = Math.sin(angleRad) * 1.6;
  const rotateZDeg = Number((sideRollDeg * (1 - h)).toFixed(2));

  const rotateXDeg = isGrandCard ? grandEnv.grandRotateXDeg : 0;
  const floatOffsetY = isGrandCard ? grandEnv.grandFloatOffsetY : 0;

  return {
    orbitIndex,
    angleRad,
    tx: p3.x,
    ty: p3.y,
    tz: p3.z,
    rotateYDeg,
    rotateXDeg,
    rotateZDeg,
    cssScale,
    x: proj.x,
    y: proj.y + floatOffsetY,
    scale: proj.magnification * cssScale,
    opacity,
    dimOverlayOpacity,
    zIndex: isGrandCard && h > 0.65 ? 225 : h > 0.65 ? 220 : depthMetrics.zIndex,
    depth: depthMetrics.depth,
    highlightStrength: h,
    isFrontCard: front.isFrontCard,
    isGrandCard,
    holdProgress: isHolding ? holdProgress : 0,
    floatOffsetY,
    grandCardBoost: cardBoost,
    grandLightSweepProgress: isGrandCard ? grandEnv.grandLightSweepProgress : 0,
    grandLightSweepOpacity: isGrandCard ? grandEnv.grandLightSweepOpacity : 0,
  };
}

/**
 * Evaluates all card transforms for a continuous `virtualStep`.
 * At integer `virtualStep = k`, card `k % count` is locked at the front (`angle = 0`).
 * As `virtualStep` advances `0 -> count`, every card completes a full 360° revolution.
 */
export function evaluatePrizeOrbitAtVirtualStep(
  virtualStep: number,
  isHoldingFront: boolean,
  holdProgress: number,
  prizeCount: number,
  geom: PrizeOrbitGeometry,
  grandEnv: GrandEnvelopeState = ZERO_GRAND_ENVELOPE
): PrizeOrbitFrameSnapshot {
  if (prizeCount <= 0) {
    return {
      virtualStep: 0,
      activeFrontIndex: -1,
      isHoldingFront: false,
      holdProgress: 0,
      grandPhase: 'none',
      isGrandFrontActive: false,
      grandStageBlend: 0,
      grandApproachProgress: 0,
      grandEntranceProgress: 0,
      grandLabelProgress: 0,
      grandRingProgress: 0,
      grandRingScale: 0.88,
      grandRingOpacity: 0,
      grandSpotlightOpacity: 0,
      grandParticleOpacity: 0,
      grandOrbitGoldAccent: 0,
      cards: [],
    };
  }

  if (prizeCount === 1) {
    return {
      virtualStep: 0,
      activeFrontIndex: 0,
      isHoldingFront: true,
      holdProgress,
      grandPhase: grandEnv.grandPhase,
      isGrandFrontActive: grandEnv.isGrandFrontActive,
      grandStageBlend: grandEnv.grandStageBlend,
      grandApproachProgress: grandEnv.grandApproachProgress,
      grandEntranceProgress: grandEnv.grandEntranceProgress,
      grandLabelProgress: grandEnv.grandLabelProgress,
      grandRingProgress: grandEnv.grandRingProgress,
      grandRingScale: grandEnv.grandRingScale,
      grandRingOpacity: grandEnv.grandRingOpacity,
      grandSpotlightOpacity: grandEnv.grandSpotlightOpacity,
      grandParticleOpacity: grandEnv.grandParticleOpacity,
      grandOrbitGoldAccent: grandEnv.grandOrbitGoldAccent,
      cards: [
        buildCard(0, FRONT_ANCHOR_ANGLE_RAD, Math.PI * 2, true, holdProgress, geom, grandEnv),
      ],
    };
  }

  const stepAngle = (Math.PI * 2) / prizeCount;
  const nearestStep = Math.round(virtualStep);
  const activeFrontIndex = ((nearestStep % prizeCount) + prizeCount) % prizeCount;

  const cards: PrizeOrbitCardTransform[] = [];
  for (let i = 0; i < prizeCount; i++) {
    let angleRad: number;
    let cardStepAngle = stepAngle;
    if (prizeCount > 6) {
      // Arrange visible active cards in a 6-slot 360° cylinder (60° apart) rotating left-to-right across the front
      cardStepAngle = (Math.PI * 2) / 6;
      const stepDiff = ((virtualStep - i) % prizeCount + prizeCount) % prizeCount;
      const signedSlot = stepDiff > prizeCount / 2 ? stepDiff - prizeCount : stepDiff;
      if (Math.abs(signedSlot) <= 2.95) {
        angleRad = normalizeSignedAngle(signedSlot * cardStepAngle);
      } else {
        angleRad = Math.PI;
      }
    } else {
      // Left-to-right front rotation matching overview.mp4 (-60° -> 0° -> +60°)
      angleRad = normalizeSignedAngle(FRONT_ANCHOR_ANGLE_RAD + (virtualStep - i) * stepAngle);
    }
    cards.push(
      buildCard(
        i,
        angleRad,
        cardStepAngle,
        isHoldingFront && i === activeFrontIndex,
        holdProgress,
        geom,
        grandEnv
      )
    );
  }

  return {
    virtualStep,
    activeFrontIndex,
    isHoldingFront,
    holdProgress,
    grandPhase: grandEnv.grandPhase,
    isGrandFrontActive: grandEnv.isGrandFrontActive,
    grandStageBlend: grandEnv.grandStageBlend,
    grandApproachProgress: grandEnv.grandApproachProgress,
    grandEntranceProgress: grandEnv.grandEntranceProgress,
    grandLabelProgress: grandEnv.grandLabelProgress,
    grandRingProgress: grandEnv.grandRingProgress,
    grandRingScale: grandEnv.grandRingScale,
    grandRingOpacity: grandEnv.grandRingOpacity,
    grandSpotlightOpacity: grandEnv.grandSpotlightOpacity,
    grandParticleOpacity: grandEnv.grandParticleOpacity,
    grandOrbitGoldAccent: grandEnv.grandOrbitGoldAccent,
    cards,
  };
}

function computeGrandHoldEnvelope(
  localStepTime: number,
  stepHoldSec: number,
  geom: PrizeOrbitGeometry,
  cameFromApproach: boolean
): GrandEnvelopeState {
  const holdProgress = stepHoldSec > 0 ? Math.min(1, Math.max(0, localStepTime / stepHoldSec)) : 1;
  const rawEntU = Math.min(1, Math.max(0, localStepTime / Math.max(0.15, geom.grandEntranceSec)));
  const entEase = 1 - Math.pow(1 - rawEntU, 3);

  const preBoost = cameFromApproach ? 0.42 : 0;
  const preBlend = cameFromApproach ? 0.68 : 0;
  const preRing = cameFromApproach ? 0.35 : 0;

  const grandCardBoost = preBoost + (1 - preBoost) * entEase;
  const grandStageBlend = preBlend + (1 - preBlend) * entEase;
  const grandRingProgress = preRing + (1 - preRing) * entEase;

  // Elegant GRAND PRIZE label reveal during entrance
  const labelU = Math.min(
    1,
    Math.max(0, (localStepTime - 0.06) / Math.max(0.18, geom.grandEntranceSec * 0.85))
  );
  const grandLabelProgress = quinticEaseInOut(labelU);

  // Controlled one-shot light sweep across card surface during entrance (never continuous)
  const sweepU = Math.min(1, Math.max(0, localStepTime / Math.max(0.2, geom.grandLightSweepSec)));
  const grandLightSweepProgress = quinticEaseInOut(sweepU);
  const grandLightSweepOpacity =
    localStepTime < geom.grandLightSweepSec ? Math.sin(sweepU * Math.PI) : 0;

  // Expanding concentric golden rings behind the foreground card
  const grandRingScale = 0.88 + 0.16 * grandRingProgress + 0.03 * Math.sin(holdProgress * Math.PI);
  const grandRingOpacity = geom.grandRingIntensity * (0.28 + 0.56 * grandRingProgress);

  // Focused golden spotlight & restrained particle accents
  const grandSpotlightOpacity = geom.grandSpotlightIntensity * (0.65 + 0.35 * entEase);
  const grandParticleOpacity =
    geom.grandParticleIntensity *
    quinticEaseInOut(Math.min(1, localStepTime / Math.max(0.2, geom.grandEntranceSec * 0.9)));

  // Subtle vertical floating motion during hold (starts at 0, peaks ~±2.8px mid-hold, returns to 0 at end of hold)
  const floatEnvelope = Math.sin(holdProgress * Math.PI);
  const grandFloatOffsetY = -3.2 * Math.sin(holdProgress * Math.PI * 2) * floatEnvelope;

  // Subtle 3D entrance pitch tilt settling flat to 0°
  const grandRotateXDeg = 3.2 * (1 - entEase);

  return {
    grandPhase: rawEntU < 0.999 ? 'entering' : 'holding',
    isGrandFrontActive: true,
    grandStageBlend,
    grandApproachProgress: 1,
    grandEntranceProgress: entEase,
    grandLabelProgress,
    grandRingProgress,
    grandRingScale,
    grandRingOpacity,
    grandSpotlightOpacity,
    grandParticleOpacity,
    grandOrbitGoldAccent: 0.88 + 0.12 * entEase,
    grandCardBoost,
    grandRotateXDeg,
    grandFloatOffsetY,
    grandLightSweepProgress,
    grandLightSweepOpacity,
  };
}

/**
 * Pure time-domain evaluator across infinite seamless loops.
 * - Normal prizes: pause for `geom.holdSec` (2.0s) at front-center, then transition via `quinticEaseInOut`.
 * - Grand Prize (when `geom.grandOrbitIndex >= 0` and `geom.enableGrandPrizeAnimation`):
 *   1) Approach (`approaching`): gradual carousel slowdown (`grandApproachEaseInOut`), teal-to-gold lighting transition, golden orbit trails.
 *   2) Entrance (`entering`): physical foreground Z emergence, `grandScaleMultiplier` (1.15x), one-shot golden light sweep, golden rings, `GRAND PRIZE` label, restrained gold particles.
 *   3) Extended Hold (`holding`): stationary 4.0s hold at front-center with subtle vertical floating motion.
 *   4) Smooth Exit (`exiting`): spotlight/rings/label fade out, card returns to normal carousel scale, and rotation resumes without jumping.
 */
export function samplePrizeOrbitTimeline(
  elapsedSec: number,
  prizeCount: number,
  geom: PrizeOrbitGeometry
): PrizeOrbitFrameSnapshot {
  if (prizeCount <= 0) {
    return evaluatePrizeOrbitAtVirtualStep(0, false, 0, 0, geom, ZERO_GRAND_ENVELOPE);
  }

  const hasGrand =
    geom.enableGrandPrizeAnimation &&
    geom.grandOrbitIndex >= 0 &&
    geom.grandOrbitIndex < prizeCount;

  if (prizeCount === 1) {
    const cycleSec = Math.max(2, geom.stepCycleSec);
    const localTime = Math.max(0, elapsedSec) % cycleSec;
    const hp = localTime / cycleSec;
    const grandEnv = hasGrand
      ? computeGrandHoldEnvelope(localTime, cycleSec, geom, false)
      : ZERO_GRAND_ENVELOPE;
    return evaluatePrizeOrbitAtVirtualStep(0, false, hp, 1, geom, grandEnv);
  }

  // Continuous, slow, uniform 360-degree rotation without stopping at each card
  const loopDur = Math.max(0.5, prizeCount * geom.stepCycleSec);
  const wrappedTime = ((Math.max(0, elapsedSec) % loopDur) + loopDur) % loopDur;
  const continuousVirtualStep = (wrappedTime / loopDur) * prizeCount;

  if (!hasGrand) {
    return evaluatePrizeOrbitAtVirtualStep(
      continuousVirtualStep,
      false,
      0,
      prizeCount,
      geom,
      ZERO_GRAND_ENVELOPE
    );
  }

  // Smooth proximity-based Grand Prize spotlight envelope as the Grand Prize revolves past front (0 rad)
  const rawGrandDiff =
    ((geom.grandOrbitIndex - continuousVirtualStep) % prizeCount + prizeCount) % prizeCount;
  const signedGrandSteps =
    rawGrandDiff > prizeCount * 0.5 ? rawGrandDiff - prizeCount : rawGrandDiff;
  const absGrandSteps = Math.abs(signedGrandSteps);

  let grandEnv: GrandEnvelopeState = ZERO_GRAND_ENVELOPE;
  if (absGrandSteps < 0.95) {
    const proximity = quinticEaseInOut(1 - absGrandSteps / 0.95);
    const isApproaching = signedGrandSteps > 0.15;
    const isExiting = signedGrandSteps < -0.15;
    grandEnv = {
      grandPhase: isApproaching ? 'approaching' : isExiting ? 'exiting' : 'holding',
      isGrandFrontActive: proximity > 0.35,
      grandStageBlend: proximity,
      grandApproachProgress: proximity,
      grandEntranceProgress: proximity,
      grandLabelProgress: quinticEaseInOut(Math.max(0, (proximity - 0.25) / 0.75)),
      grandRingProgress: proximity,
      grandRingScale: 0.88 + 0.16 * proximity,
      grandRingOpacity: geom.grandRingIntensity * 0.75 * proximity,
      grandSpotlightOpacity: geom.grandSpotlightIntensity * proximity,
      grandParticleOpacity: geom.grandParticleIntensity * proximity,
      grandOrbitGoldAccent: proximity,
      grandCardBoost: proximity,
      grandRotateXDeg: 0,
      grandFloatOffsetY: 0,
      grandLightSweepProgress: Math.min(1, Math.max(0, 0.5 - signedGrandSteps)),
      grandLightSweepOpacity: proximity > 0.45 ? Math.sin(proximity * Math.PI) * 0.65 : 0,
    };
  }

  return evaluatePrizeOrbitAtVirtualStep(
    continuousVirtualStep,
    false,
    0,
    prizeCount,
    geom,
    grandEnv
  );
}
