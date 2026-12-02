import type { DrawAnimationPresetId, OrbitDirection } from '@/types';
import {
  ORBIT_PERSPECTIVE_FOCAL_LENGTH,
  STAGE_CENTER_X,
  STAGE_LOGICAL_HEIGHT,
  STAGE_LOGICAL_WIDTH,
  type BoxApertureGeometry,
  type OrbitCardTransform,
} from './orbitReelMath';

export type PresetTimelinePhaseId =
  | 'PREPARATION'
  | 'IGNITION'
  | 'BUILD_UP'
  | 'SUSPENSE'
  | 'SELECTION_TRANSITION'
  | 'REVEAL';

export interface PresetTimelinePhaseState {
  id: PresetTimelinePhaseId;
  index: number; // 0..5
  label: string;
  progress: number; // 0..1 within current phase
  overallProgress: number; // 0..1 across intake
}

export interface DrawAnimationPresetMetadata {
  id: DrawAnimationPresetId;
  code: 'A' | 'B' | 'C' | 'D' | 'E' | 'F' | 'G' | 'H' | 'I';
  name: string;
  shortName: string;
  badgeLabel: string;
  description: string;
  motionSignature: string;
  recommendedFor: string;
  primaryColor: string;
  secondaryColor: string;
  isDefault?: boolean;
}

export const DRAW_ANIMATION_PRESETS: readonly DrawAnimationPresetMetadata[] = [
  {
    id: 'floating-bib-cards',
    code: 'A',
    name: 'Floating Bib Cards',
    shortName: 'Floating Cards',
    badgeLabel: 'Default Classic',
    description:
      'Dual-stream marathon bib cards arch with 3D perspective and depth around the central prize box before gathering smoothly inside.',
    motionSignature: 'Dual-Arch 3D Stream & Elliptical Gather',
    recommendedFor: 'All Draw Tiers (Default)',
    primaryColor: '#0068B5',
    secondaryColor: '#10A97D',
    isDefault: true,
  },
  {
    id: 'stadium-tornado',
    code: 'B',
    name: 'Stadium Tornado',
    shortName: 'Stadium Tornado',
    badgeLabel: 'High Velocity Vortex',
    description:
      'Multi-layered helical cyclone swirls around the prize box with accelerating counter-rotating rings that funnel dramatically into the center.',
    motionSignature: '4-Tier 3D Helical Vortex & Funnel Drop',
    recommendedFor: 'Major & High-Energy Draws',
    primaryColor: '#25C6C0',
    secondaryColor: '#0068B5',
  },
  {
    id: 'bib-explosion',
    code: 'C',
    name: 'Bib Explosion',
    shortName: 'Bib Explosion',
    badgeLabel: 'Shockwave Burst',
    description:
      'Staggered shockwave bursts launch participant bibs outward through 3D depth before magnetic gravity pulls them back into the open box.',
    motionSignature: '3-Wave Radial Burst & Magnetic Implosion',
    recommendedFor: 'Crowd Hype & Lucky Draws',
    primaryColor: '#F59E0B',
    secondaryColor: '#38BDF8',
  },
  {
    id: 'hyperspace-tunnel',
    code: 'D',
    name: 'Hyperspace / Tunnel',
    shortName: 'Hyperspace Tunnel',
    badgeLabel: '3D Warp Speed',
    description:
      'Bib cards surge from deep space through glowing concentric warp rings toward the camera, accelerating into an intense reveal flash.',
    motionSignature: 'Deep-Z Perspective Warp & Hyper-Jump',
    recommendedFor: 'Special & Tech Prizes',
    primaryColor: '#38BDF8',
    secondaryColor: '#818CF8',
  },
  {
    id: 'roulette-orbit',
    code: 'E',
    name: 'Roulette Orbit',
    shortName: 'Roulette Orbit',
    badgeLabel: 'Suspense Wheel',
    description:
      'Three concentric tilted stadium roulette rings spin at harmonic speeds and progressively decelerate with mechanical suspense before locking in.',
    motionSignature: 'Concentric Tilted Wheel & Suspense Slowdown',
    recommendedFor: 'High-Suspense Single Winner Draws',
    primaryColor: '#F5B942',
    secondaryColor: '#10A97D',
  },
  {
    id: 'meteor-shower',
    code: 'F',
    name: 'Meteor Shower',
    shortName: 'Meteor Shower',
    badgeLabel: 'Celestial Streaks',
    description:
      'Glowing bib cards streak diagonally across the stadium sky with luminous comet tails, intensifying before curving into the prize box.',
    motionSignature: 'Diagonal Comet Barrage & Gravity Curve',
    recommendedFor: 'Multi-Winner & Fast Draws',
    primaryColor: '#60A5FA',
    secondaryColor: '#FDE68A',
  },
  {
    id: 'neon-pulse-arena',
    code: 'G',
    name: 'Neon Pulse / Cyber Arena',
    shortName: 'Neon Cyber Arena',
    badgeLabel: 'Esports Arena',
    description:
      'Futuristic championship arena with sweeping laser trusses, synchronized neon energy waves, coordinated card formations, and a dramatic flash.',
    motionSignature: 'Synchronized Beat Pulse & Laser Sweep',
    recommendedFor: 'Esports / Night Stadium Atmosphere',
    primaryColor: '#00F0FF',
    secondaryColor: '#EC4899',
  },
  {
    id: 'golden-celebration',
    code: 'H',
    name: 'Golden Celebration',
    shortName: 'Golden Celebration',
    badgeLabel: 'Grand Gala',
    description:
      'Luxurious award-show presentation with shimmering royal gold particles, glowing halo rings, and silk-smooth BCA × CitraLand crown orbits.',
    motionSignature: 'Royal Crown Figure-8 & Golden Halo',
    recommendedFor: 'Grand Prize & Podium Awards',
    primaryColor: '#F5B942',
    secondaryColor: '#25C6C0',
  },
  {
    id: 'bib-card-explosion',
    code: 'I',
    name: 'BIB CARD EXPLOSION',
    shortName: 'Bib Card Explosion',
    badgeLabel: 'Cinematic 7-Phase Story',
    description:
      'A prize box opens, bib cards rise from within, the box dissolves, and the cards explode into a cinematic storm before the winner reveal.',
    motionSignature: 'Box Opens → Cards Rise → Box Dissolves → 3D Explosion & Storm',
    recommendedFor: 'Main Event & Feature Broadcast Draws',
    primaryColor: '#F97316',
    secondaryColor: '#38BDF8',
  },
] as const;

export function getDrawAnimationPresetMeta(
  presetId?: DrawAnimationPresetId | string | null
): DrawAnimationPresetMetadata {
  const found = DRAW_ANIMATION_PRESETS.find((p) => p.id === presetId);
  return found ?? DRAW_ANIMATION_PRESETS[0];
}

function clamp01(v: number): number {
  return Math.max(0, Math.min(1, v));
}

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp01((x - edge0) / Math.max(0.0001, edge1 - edge0));
  return t * t * (3 - 2 * t);
}

function easeOutCubic(t: number): number {
  const c = clamp01(t);
  return 1 - Math.pow(1 - c, 3);
}

function easeInOutCubic(t: number): number {
  const c = clamp01(t);
  return c < 0.5 ? 4 * c * c * c : 1 - Math.pow(-2 * c + 2, 3) / 2;
}

function easeInCubic(t: number): number {
  const c = clamp01(t);
  return c * c * c;
}

/**
 * 7-Phase Storytelling Sequence for Preset I: `BIB CARD EXPLOSION` (`'bib-card-explosion'`).
 * Strict storytelling order:
 * 1. Prize Box Entrance and Suspense (Box closed & visible, vibrating with seam glow; 0 cards)
 * 2. Box Opening (Lid physically pivots & lifts open, light rays & particles emerge; box visible; 0 cards)
 * 3. Bib Cards Rising From the Box (Cards originate inside box cavity, rise & swirl into cluster above; box visible underneath)
 * 4. Box Disappearance (Box dissolves into upward-flowing golden/cyan particles; box completely gone by end of Phase 4)
 * 5. Card Explosion (ONLY after box is gone: hovering card cluster explodes outward in 3D across entire screen with 3D flips)
 * 6. Card Storm and Suspense (Cards float, spin, and drift across depth layers while pulling into central vortex)
 * 7. Final Convergence and Winner Reveal (Cards accelerate into center, trigger flash/shockwave, clear into winner reveal)
 */
export type BibCardExplosionPhaseId =
  | 'PHASE_1_BOX_SUSPENSE'
  | 'PHASE_2_BOX_OPENING'
  | 'PHASE_3_CARDS_RISING'
  | 'PHASE_4_BOX_DISAPPEARANCE'
  | 'PHASE_5_CARD_EXPLOSION'
  | 'PHASE_6_CARD_STORM'
  | 'PHASE_7_CONVERGENCE';

export interface BibCardExplosionSchedule {
  totalSec: number;
  tPhase1End: number; // End of Phase 1 (Box Suspense) / Start of Phase 2 (Box Opening)
  tPhase2End: number; // End of Phase 2 (Box Opening) / Start of Phase 3 (Cards Rising)
  tPhase3End: number; // End of Phase 3 (Cards Rising) / Start of Phase 4 (Box Disappearance)
  tPhase4End: number; // End of Phase 4 (Box Gone!) / Start of Phase 5 (Card Explosion!)
  tPhase5End: number; // End of Phase 5 (Card Explosion) / Start of Phase 6 (Card Storm)
  tPhase6End: number; // End of Phase 6 (Card Storm) / Start of Phase 7 (Final Convergence)
  tPhase7End: number; // End of Phase 7 (Final Flash & Clear)
}

export interface BibCardExplosionPhaseState {
  phaseId: BibCardExplosionPhaseId;
  phaseNumber: 1 | 2 | 3 | 4 | 5 | 6 | 7;
  label: string;
  phaseProgress: number;
  overallProgress: number;
  boxVisible: boolean;
  boxOpen: boolean;
  explosionTriggered: boolean;
}

export function resolveBibCardExplosionSchedule(
  orbitSec: number = 9.0,
  convergenceSec: number = 2.25,
  boxShakeSec: number = 2.2
): BibCardExplosionSchedule {
  const totalSec = Math.max(
    3.2,
    Math.max(1.5, orbitSec) + Math.max(0.6, convergenceSec) + Math.max(0.5, boxShakeSec)
  );
  // Default totalSec = 13.45s (or 12.2s in Control Room Preview):
  // Phase 1: 0.000 .. 0.115 (~1.55s live / ~1.40s preview) — Box Entrance & Suspense (1–2s)
  // Phase 2: 0.115 .. 0.200 (~1.14s live / ~1.04s preview) — Box Opening (0.8–1.5s)
  // Phase 3: 0.200 .. 0.365 (~2.22s live / ~2.01s preview) — Bib Cards Rising From Box (1.5–2.5s)
  // Phase 4: 0.365 .. 0.425 (~0.81s live / ~0.73s preview) — Box Disappearance (0.5–1.0s)
  // Phase 5: 0.425 .. 0.720 (~3.96s live / ~3.60s preview) — Card Explosion (3–6s)
  // Phase 6: 0.720 .. 0.910 (~2.56s live / ~2.32s preview) — Card Storm & Suspense (2–5s)
  // Phase 7: 0.910 .. 1.000 (~1.21s live / ~1.10s preview) — Final Convergence & Flash
  return {
    totalSec,
    tPhase1End: totalSec * 0.115,
    tPhase2End: totalSec * 0.2,
    tPhase3End: totalSec * 0.365,
    tPhase4End: totalSec * 0.425,
    tPhase5End: totalSec * 0.72,
    tPhase6End: totalSec * 0.91,
    tPhase7End: totalSec,
  };
}

export function getBibCardExplosionPhaseState(
  rawElapsedSec: number,
  orbitSec: number = 9.0,
  convergenceSec: number = 2.25,
  boxShakeSec: number = 2.2
): BibCardExplosionPhaseState {
  const elapsedSec = Math.max(0, rawElapsedSec);
  const s = resolveBibCardExplosionSchedule(orbitSec, convergenceSec, boxShakeSec);
  const overallProgress = clamp01(elapsedSec / s.totalSec);

  if (elapsedSec < s.tPhase1End) {
    return {
      phaseId: 'PHASE_1_BOX_SUSPENSE',
      phaseNumber: 1,
      label: '1. Box Suspense',
      phaseProgress: clamp01(elapsedSec / Math.max(0.05, s.tPhase1End)),
      overallProgress,
      boxVisible: true,
      boxOpen: false,
      explosionTriggered: false,
    };
  }
  if (elapsedSec < s.tPhase2End) {
    return {
      phaseId: 'PHASE_2_BOX_OPENING',
      phaseNumber: 2,
      label: '2. Box Opening',
      phaseProgress: clamp01((elapsedSec - s.tPhase1End) / Math.max(0.05, s.tPhase2End - s.tPhase1End)),
      overallProgress,
      boxVisible: true,
      boxOpen: true,
      explosionTriggered: false,
    };
  }
  if (elapsedSec < s.tPhase3End) {
    return {
      phaseId: 'PHASE_3_CARDS_RISING',
      phaseNumber: 3,
      label: '3. Bib Cards Rising',
      phaseProgress: clamp01((elapsedSec - s.tPhase2End) / Math.max(0.05, s.tPhase3End - s.tPhase2End)),
      overallProgress,
      boxVisible: true,
      boxOpen: true,
      explosionTriggered: false,
    };
  }
  if (elapsedSec < s.tPhase4End) {
    return {
      phaseId: 'PHASE_4_BOX_DISAPPEARANCE',
      phaseNumber: 4,
      label: '4. Box Dissolving',
      phaseProgress: clamp01((elapsedSec - s.tPhase3End) / Math.max(0.05, s.tPhase4End - s.tPhase3End)),
      overallProgress,
      boxVisible: true,
      boxOpen: true,
      explosionTriggered: false,
    };
  }
  if (elapsedSec < s.tPhase5End) {
    return {
      phaseId: 'PHASE_5_CARD_EXPLOSION',
      phaseNumber: 5,
      label: '5. Card Explosion',
      phaseProgress: clamp01((elapsedSec - s.tPhase4End) / Math.max(0.05, s.tPhase5End - s.tPhase4End)),
      overallProgress,
      boxVisible: false,
      boxOpen: false,
      explosionTriggered: true,
    };
  }
  if (elapsedSec < s.tPhase6End) {
    return {
      phaseId: 'PHASE_6_CARD_STORM',
      phaseNumber: 6,
      label: '6. Card Storm & Suspense',
      phaseProgress: clamp01((elapsedSec - s.tPhase5End) / Math.max(0.05, s.tPhase6End - s.tPhase5End)),
      overallProgress,
      boxVisible: false,
      boxOpen: false,
      explosionTriggered: true,
    };
  }
  return {
    phaseId: 'PHASE_7_CONVERGENCE',
    phaseNumber: 7,
    label: '7. Final Convergence',
    phaseProgress: clamp01((elapsedSec - s.tPhase6End) / Math.max(0.05, s.tPhase7End - s.tPhase6End)),
    overallProgress,
    boxVisible: false,
    boxOpen: false,
    explosionTriggered: true,
  };
}

/**
 * Computes the active 6-phase animation timeline state for UI progress & synchronized kinematics.
 */
export function getPresetPhaseState(
  elapsedSec: number,
  orbitSec: number,
  convergenceSec: number,
  activeScene: string
): PresetTimelinePhaseState {
  if (activeScene === 'DRAW_PREPARATION' || activeScene === 'READY' || activeScene === 'COUNTDOWN') {
    return {
      id: 'PREPARATION',
      index: 0,
      label: '1. Preparation',
      progress: 1,
      overallProgress: 0.08,
    };
  }
  if (
    activeScene === 'BOX_REVEAL' ||
    activeScene === 'NUMBER_SELECTION' ||
    activeScene === 'WINNER_REVEAL' ||
    activeScene === 'WINNER_CONFIRMED'
  ) {
    return {
      id: 'REVEAL',
      index: 5,
      label: '6. Winner Reveal',
      progress: 1,
      overallProgress: 1,
    };
  }

  const totalOrbit = Math.max(1, orbitSec);
  const totalConv = Math.max(0.5, convergenceSec);
  const totalIntake = totalOrbit + totalConv;
  const overall = clamp01(elapsedSec / totalIntake);

  const ignitionEnd = totalOrbit * 0.22;
  const buildUpEnd = totalOrbit * 0.7;

  if (elapsedSec < ignitionEnd) {
    return {
      id: 'IGNITION',
      index: 1,
      label: '2. Ignition',
      progress: clamp01(elapsedSec / Math.max(0.1, ignitionEnd)),
      overallProgress: overall,
    };
  }
  if (elapsedSec < buildUpEnd) {
    return {
      id: 'BUILD_UP',
      index: 2,
      label: '3. Build-up',
      progress: clamp01((elapsedSec - ignitionEnd) / Math.max(0.1, buildUpEnd - ignitionEnd)),
      overallProgress: overall,
    };
  }
  if (elapsedSec < totalOrbit) {
    return {
      id: 'SUSPENSE',
      index: 3,
      label: '4. Suspense',
      progress: clamp01((elapsedSec - buildUpEnd) / Math.max(0.1, totalOrbit - buildUpEnd)),
      overallProgress: overall,
    };
  }
  return {
    id: 'SELECTION_TRANSITION',
    index: 4,
    label: '5. Convergence',
    progress: clamp01((elapsedSec - totalOrbit) / totalConv),
    overallProgress: overall,
  };
}

/**
 * Helper that blends any 3D orbital card state smoothly into the open Gift Box cavity
 * during the `SELECTION_TRANSITION` (convergence) phase so every preset feeds cards
 * cleanly into the box throat before the lid seals.
 */
function blendIntoBoxCavity(
  rawX: number,
  rawY: number,
  rawZ: number,
  rawScale: number,
  rawRot: number,
  rawAlpha: number,
  convProgress: number,
  cardStagger: number,
  activeGeom: BoxApertureGeometry
): OrbitCardTransform | null {
  // Stagger each card's final dive window within [0 .. 1] of convergence
  const startT = cardStagger * 0.52;
  const endT = startT + 0.46;
  const localConv = clamp01((convProgress - startT) / Math.max(0.08, endT - startT));

  if (localConv >= 0.995) {
    return null; // Card has fully entered inside the box cavity
  }

  const anchorX = activeGeom.anchor[0];
  const anchorY = activeGeom.anchor[1];
  const throatX = activeGeom.throatInside[0];
  const throatY = activeGeom.throatInside[1];

  if (localConv <= 0.001) {
    const isBehind = rawZ < 0 && rawY < activeGeom.frontRimY + 60;
    return {
      x: rawX,
      y: rawY,
      z3d: rawZ,
      scale: rawScale,
      rotationRad: rawRot,
      alpha: rawAlpha,
      depthZ: rawZ / 260,
      isBehindBox: isBehind,
      clipToBoxInterior: false,
      occlusionState: isBehind ? 'behind-lid' : 'approach',
    };
  }

  // Two-stage dive: 0..0.68 arches above box opening (anchor), 0.68..1.0 plunges into throatInside
  const approachT = clamp01(localConv / 0.68);
  const plungeT = clamp01((localConv - 0.68) / 0.32);
  const easeA = easeInOutCubic(approachT);
  const easeP = easeInCubic(plungeT);

  const highArcY = Math.min(rawY, anchorY - 125) - Math.sin(approachT * Math.PI) * 95;
  const midX = rawX + (anchorX - rawX) * easeA;
  const midY = rawY + (highArcY - rawY) * Math.sin(approachT * Math.PI * 0.5) + (anchorY - rawY) * easeA;

  const x = plungeT > 0 ? anchorX + (throatX - anchorX) * easeP : midX;
  const y = plungeT > 0 ? anchorY + (throatY - anchorY) * easeP : midY;
  const z3d = rawZ * (1 - easeA);
  const scale = rawScale * (1 - easeA * 0.42) * (1 - easeP * 0.45);
  const rotationRad = rawRot * (1 - easeA * 0.85);
  const alpha = rawAlpha * (plungeT > 0.55 ? 1 - (plungeT - 0.55) / 0.45 : 1);

  const inCavity = plungeT > 0.05;
  const isBehind = !inCavity && z3d < -15 && y < activeGeom.frontRimY + 30;

  return {
    x,
    y,
    z3d,
    scale: Math.max(0.16, scale),
    rotationRad,
    alpha: clamp01(alpha),
    depthZ: inCavity ? 0.1 : z3d / 260,
    isBehindBox: isBehind,
    clipToBoxInterior: inCavity,
    occlusionState: inCavity ? 'cavity-descent' : isBehind ? 'behind-lid' : 'aligning',
  };
}

/**
 * Dedicated 7-Phase 3D Kinematics Engine for Preset I (`'bib-card-explosion'`):
 * - Phase 1 (Box Suspense) & Phase 2 (Box Opening): Returns `null` (0 cards on screen; box owns the stage).
 * - Phase 3 (Cards Rising From Box): Cards emerge progressively from inside `activeGeom.throatInside`,
 *   rising vertically and spiraling outward into a floating cluster above the open box (while the box stays visible underneath).
 * - Phase 4 (Box Disappearance): The floating cluster coils above the dissolving box, absorbing upward disintegration energy.
 * - Phase 5 (Card Explosion): Strictly AFTER the box has disappeared (`elapsedSec >= tPhase4End`), the cluster detonates
 *   outward in 360° across the entire 1920x1080 screen with 5 depth layers, camera-rushing foreground cards, 3D tumbling,
 *   and front/back flipping (`showCardBack`).
 * - Phase 6 (Card Storm & Suspense): Cards drift, spin, and flip across depth layers while a central gravitational vortex
 *   gradually pulls them inward.
 * - Phase 7 (Final Convergence): Remaining cards accelerate into stage center, flash, and clear cleanly before winner reveal.
 */
function sampleBibCardExplosionTransform(
  cardIndex: number,
  totalCards: number,
  elapsedSec: number,
  orbitSec: number,
  convergenceSec: number,
  boxShakeSec: number,
  speedMul: number,
  dirSign: 1 | -1,
  activeGeom: BoxApertureGeometry
): OrbitCardTransform | null {
  const sched = resolveBibCardExplosionSchedule(orbitSec, convergenceSec, boxShakeSec);

  // Phase 1 (Box Entrance & Suspense) and Phase 2 (Box Opening):
  // Strictly ZERO bib cards visible yet — the closed/opening box is the sole focus!
  if (elapsedSec < sched.tPhase2End || elapsedSec >= sched.tPhase7End) {
    return null;
  }

  const safeTotal = Math.max(1, totalCards);
  const normIdx = cardIndex / safeTotal;
  const goldenHash = (cardIndex * 0.61803398875) % 1;
  const hash2 = (cardIndex * 0.7548776662) % 1;
  const hash3 = (cardIndex * 0.5698402909) % 1;

  const anchorX = activeGeom.anchor[0];
  const anchorY = activeGeom.anchor[1];
  const throatX = activeGeom.throatInside[0];
  const throatY = activeGeom.throatInside[1];

  // Shared hovering cluster target coordinates above the open box (used at end of Phase 3 & during Phase 4)
  const heightBand = hash2; // 0 = lower cluster near box mouth, 1 = high cluster crown above box
  const clusterRadiusBaseX = 58 + heightBand * 188;
  const clusterRadiusBaseZ = 48 + heightBand * 140;

  // ===========================================================================
  // PHASE 3: BIB CARDS RISING FROM THE BOX (tPhase2End .. tPhase3End)
  // ===========================================================================
  if (elapsedSec < sched.tPhase3End) {
    const riseDur = Math.max(0.1, sched.tPhase3End - sched.tPhase2End);
    const riseNorm = clamp01((elapsedSec - sched.tPhase2End) / riseDur);

    // Progressive emergence: initially only a few pioneer cards emerge, then density ramps up smoothly
    const spawnThreshold = Math.pow(normIdx, 1.55) * 0.76;
    if (riseNorm < spawnThreshold) {
      return null;
    }

    const cardAge = clamp01((riseNorm - spawnThreshold) / Math.max(0.18, 1 - spawnThreshold));
    const riseEase = easeOutCubic(cardAge);
    const fadeIn = smoothstep(0, 0.16, cardAge);

    // Origin deep inside the open box cavity
    const originX = throatX + (goldenHash - 0.5) * 68;
    const originY = throatY + 24;

    // Swirling upward vortex position above the open box
    const swirlOmega = (1.85 + (cardIndex % 3) * 0.42) * speedMul * dirSign;
    const swirlAngle =
      cardIndex * 2.399963229728653 + (elapsedSec - sched.tPhase2End) * swirlOmega;
    const rx = clusterRadiusBaseX * smoothstep(0.05, 0.9, cardAge);
    const rz = clusterRadiusBaseZ * smoothstep(0.05, 0.9, cardAge);

    const clusterX = anchorX + Math.sin(swirlAngle) * rx;
    const clusterY =
      (anchorY - 40) - heightBand * 225 + Math.cos(swirlAngle * 1.3) * 22;
    const z3d = Math.cos(swirlAngle) * rz;

    const persp = ORBIT_PERSPECTIVE_FOCAL_LENGTH / (ORBIT_PERSPECTIVE_FOCAL_LENGTH - z3d);
    const x = originX + (clusterX - originX) * Math.pow(cardAge, 1.15);
    const y = originY + (clusterY - originY) * riseEase;

    const scale = Math.max(
      0.22,
      Math.min(0.88, (0.24 + riseEase * 0.42) * persp)
    );
    const rotationRad =
      Math.sin(elapsedSec * 2.6 + cardIndex * 1.1) * 0.28 * dirSign * riseEase;

    // Gentle 3D tumble as cards rise out of the energy stream
    const flipAngleY = Math.sin(elapsedSec * 2.1 + cardIndex * 0.7) * 0.45 * riseEase;
    const flipScaleX = Math.max(0.55, Math.abs(Math.cos(flipAngleY)));
    const flipScaleY = Math.max(
      0.72,
      0.85 + 0.15 * Math.cos(elapsedSec * 1.8 + cardIndex * 0.5)
    );

    const inBoxThroat = cardAge < 0.28;
    const isBehind = !inBoxThroat && z3d < -25 && y > anchorY - 95;

    return {
      x,
      y,
      z3d,
      scale,
      rotationRad,
      alpha: fadeIn * (z3d < 0 ? 0.88 : 0.98),
      depthZ: inBoxThroat ? 0.15 : z3d / 260,
      isBehindBox: isBehind,
      clipToBoxInterior: inBoxThroat,
      occlusionState: inBoxThroat ? 'cavity-descent' : isBehind ? 'behind-lid' : 'approach',
      flipScaleX,
      flipScaleY,
      showCardBack: false,
    };
  }

  // ===========================================================================
  // PHASE 4: BOX DISAPPEARANCE (tPhase3End .. tPhase4End)
  // Cards hover & swirl in an energized cluster above as the box dissolves underneath
  // ===========================================================================
  const dissolveDur = Math.max(0.1, sched.tPhase4End - sched.tPhase3End);
  const swirlOmegaP3 = (1.85 + (cardIndex % 3) * 0.42) * speedMul * dirSign;

  // Compute exact cluster state at tPhase4End so Phase 5 explosion launches with zero positional jump
  const angleAtExplosion =
    cardIndex * 2.399963229728653 +
    (sched.tPhase4End - sched.tPhase2End) * swirlOmegaP3 +
    0.85 * dirSign;
  const coilAtExplosion = 0.74;
  const clusterEndX = anchorX + Math.sin(angleAtExplosion) * clusterRadiusBaseX * coilAtExplosion;
  const clusterEndY =
    (anchorY - 62) - heightBand * 210 + Math.cos(angleAtExplosion * 1.3) * 18;
  const clusterEndZ = Math.cos(angleAtExplosion) * clusterRadiusBaseZ * coilAtExplosion;

  if (elapsedSec < sched.tPhase4End) {
    const dissolveNorm = clamp01((elapsedSec - sched.tPhase3End) / dissolveDur);
    // Cluster coils slightly tighter and spins faster while absorbing the dissolving box's energy
    const coil = 1 - easeInOutCubic(dissolveNorm) * (1 - coilAtExplosion);
    const swirlAngle =
      cardIndex * 2.399963229728653 +
      (elapsedSec - sched.tPhase2End) * swirlOmegaP3 +
      easeInCubic(dissolveNorm) * 0.85 * dirSign;

    const z3d = Math.cos(swirlAngle) * clusterRadiusBaseZ * coil;
    const persp = ORBIT_PERSPECTIVE_FOCAL_LENGTH / (ORBIT_PERSPECTIVE_FOCAL_LENGTH - z3d);
    const x = anchorX + Math.sin(swirlAngle) * clusterRadiusBaseX * coil;
    const y =
      (anchorY - 40 - dissolveNorm * 22) -
      heightBand * (225 - dissolveNorm * 15) +
      Math.cos(swirlAngle * 1.3) * 20;

    const scale = Math.max(0.32, Math.min(0.92, 0.66 * persp));
    const rotationRad =
      Math.sin(elapsedSec * 3.4 + cardIndex * 1.1) * (0.28 + dissolveNorm * 0.18) * dirSign;
    const flipAngleY =
      Math.sin(elapsedSec * 2.8 + cardIndex * 0.7) * (0.45 + dissolveNorm * 0.35);

    return {
      x,
      y,
      z3d,
      scale,
      rotationRad,
      alpha: z3d < 0 ? 0.9 : 0.99,
      depthZ: z3d / 260,
      isBehindBox: false,
      clipToBoxInterior: false,
      occlusionState: 'approach',
      flipScaleX: Math.max(0.25, Math.abs(Math.cos(flipAngleY))),
      flipScaleY: Math.max(0.68, 0.84 + 0.16 * Math.cos(elapsedSec * 2.2 + cardIndex)),
      showCardBack: false,
    };
  }

  // ===========================================================================
  // SHARED 3D EXPLOSION VECTOR TARGETS (Used across Phases 5, 6, and 7)
  // ===========================================================================
  // Distribute blast angles across 360° so cards fill center, edges, and all 4 corners
  const blastAngle =
    cardIndex * 2.399963229728653 + (hash3 - 0.5) * 0.38;
  // Wide radial reach across the 1920x1080 arena (320px .. 1080px)
  const blastRadiusX = 320 + hash2 * 760;
  const blastRadiusY = 210 + hash3 * 460;

  // 5 distinct 3D depth layers:
  // Layers 0 & 1 fly away from camera (-520 .. -180, becoming smaller);
  // Layer 2 is mid-depth (-110 .. +110);
  // Layers 3 & 4 fly TOWARD the camera (+150 .. +345, becoming significantly larger!)
  const depthLayer = cardIndex % 5;
  const targetZ3d =
    depthLayer === 0
      ? -510 + goldenHash * 140
      : depthLayer === 1
      ? -320 + goldenHash * 130
      : depthLayer === 2
      ? -95 + goldenHash * 190
      : depthLayer === 3
      ? 145 + goldenHash * 95
      : 245 + goldenHash * 95;

  const spinSign = cardIndex % 2 === 0 ? dirSign : (-dirSign as 1 | -1);
  const angularVelZ = (1.55 + goldenHash * 2.85) * speedMul * spinSign;
  const flipVelY = (2.6 + (cardIndex % 4) * 1.15) * speedMul * spinSign;
  const pitchVelX = (1.85 + (cardIndex % 3) * 0.85) * speedMul;

  // ===========================================================================
  // PHASE 5: CARD EXPLOSION (tPhase4End .. tPhase5End)
  // Triggered strictly AFTER the prize box has completely disappeared!
  // ===========================================================================
  const p5Dur = Math.max(0.1, sched.tPhase5End - sched.tPhase4End);
  if (elapsedSec < sched.tPhase5End) {
    const blastSec = elapsedSec - sched.tPhase4End;
    const blastNorm = clamp01(blastSec / p5Dur);

    // Explosive impulse curve: violent initial shockwave launch + air-drag float
    const shockImpulse = 1 - Math.pow(1 - clamp01(blastNorm * 1.28), 3.2);
    const driftContinue = blastNorm * 0.16;
    const radialFactor = Math.min(1.08, shockImpulse * 0.92 + driftContinue);

    const turbX =
      Math.sin(blastSec * (2.5 + (cardIndex % 4) * 0.55) + cardIndex) * 46 * shockImpulse;
    const turbY =
      Math.cos(blastSec * (2.2 + (cardIndex % 3) * 0.65) + cardIndex * 1.4) * 38 * shockImpulse;

    const rawX3d = Math.cos(blastAngle) * blastRadiusX * radialFactor + turbX;
    const rawY3d = Math.sin(blastAngle) * blastRadiusY * radialFactor + turbY;
    const z3d = clusterEndZ + (targetZ3d - clusterEndZ) * shockImpulse;

    const persp = ORBIT_PERSPECTIVE_FOCAL_LENGTH / (ORBIT_PERSPECTIVE_FOCAL_LENGTH - z3d);
    const x = clusterEndX + rawX3d * (0.72 + persp * 0.28);
    const y = clusterEndY + rawY3d * (0.72 + persp * 0.28);

    // Perspective-based scaling: foreground cards flying toward camera become large (up to ~1.34);
    // background cards flying away become small (~0.24)
    const baseDepthScale =
      depthLayer >= 3
        ? 0.76 + ((z3d - 140) / 220) * 0.34
        : depthLayer <= 1
        ? 0.34 + ((z3d + 520) / 360) * 0.18
        : 0.58;
    const scale = Math.max(
      0.22,
      Math.min(1.34, (0.58 + (baseDepthScale - 0.58) * shockImpulse) * persp * 0.92)
    );

    const rotationRad =
      Math.sin(sched.tPhase4End * 3.4 + cardIndex * 1.1) * 0.42 * dirSign +
      blastSec * angularVelZ;

    // 3D rotation & front-to-back flipping
    const flipAngleY = cardIndex * 1.3 + blastSec * flipVelY;
    const cosFlipY = Math.cos(flipAngleY);
    const flipScaleX = Math.max(0.07, Math.abs(cosFlipY));
    const showCardBack = cosFlipY < 0;

    const pitchAngleX = cardIndex * 0.85 + blastSec * pitchVelX;
    const flipScaleY = Math.max(0.46, 0.72 + 0.28 * Math.cos(pitchAngleX));

    // Directional velocity vector for luminous motion trails during explosive outward burst
    const trailMag = (1 - blastNorm * 0.65) * 95 * scale;
    const trailVec: [number, number] = [
      -Math.cos(blastAngle - rotationRad) * trailMag,
      -Math.sin(blastAngle - rotationRad) * trailMag,
    ];

    return {
      x,
      y,
      z3d,
      scale,
      rotationRad,
      alpha: depthLayer === 0 ? 0.84 : 0.98,
      depthZ: z3d / 260,
      isBehindBox: false,
      clipToBoxInterior: false,
      occlusionState: 'approach',
      flipScaleX,
      flipScaleY,
      showCardBack,
      trailVec,
    };
  }

  // Exact card state at the end of Phase 5 (t = tPhase5End) for seamless handoff to Phase 6
  const p5TurbX =
    Math.sin(p5Dur * (2.5 + (cardIndex % 4) * 0.55) + cardIndex) * 46;
  const p5TurbY =
    Math.cos(p5Dur * (2.2 + (cardIndex % 3) * 0.65) + cardIndex * 1.4) * 38;
  const p5Persp =
    ORBIT_PERSPECTIVE_FOCAL_LENGTH / (ORBIT_PERSPECTIVE_FOCAL_LENGTH - targetZ3d);
  const p5EndX =
    clusterEndX +
    (Math.cos(blastAngle) * blastRadiusX * 1.08 + p5TurbX) * (0.72 + p5Persp * 0.28);
  const p5EndY =
    clusterEndY +
    (Math.sin(blastAngle) * blastRadiusY * 1.08 + p5TurbY) * (0.72 + p5Persp * 0.28);

  const stageCenterX = STAGE_CENTER_X;
  const stageCenterY = anchorY - 18;
  const startOffsetX = p5EndX - stageCenterX;
  const startOffsetY = p5EndY - stageCenterY;
  const startRadius = Math.hypot(startOffsetX, startOffsetY);
  const startPolarAngle = Math.atan2(startOffsetY, startOffsetX);

  // ===========================================================================
  // PHASE 6: CARD STORM AND SUSPENSE (tPhase5End .. tPhase6End)
  // Chaotic multi-depth floating storm that gradually pulls into a central vortex
  // ===========================================================================
  const p6Dur = Math.max(0.1, sched.tPhase6End - sched.tPhase5End);
  const totalSinceExplosion = elapsedSec - sched.tPhase4End;

  if (elapsedSec < sched.tPhase6End) {
    const stormSec = elapsedSec - sched.tPhase5End;
    const stormNorm = clamp01(stormSec / p6Dur);

    // Chaos dampens smoothly while central vortex pull strengthens
    const vortexPull = smoothstep(0.12, 1.0, stormNorm);
    const chaosDamp = 1 - vortexPull * 0.62;

    // Varying storm speeds: foreground cards float slowly, inner cards swirl faster
    const stormSpeedTier = depthLayer >= 3 ? 0.68 : depthLayer <= 1 ? 1.15 : 1.42;
    const polarAngle =
      startPolarAngle +
      stormSec * (1.25 + vortexPull * 1.35) * stormSpeedTier * speedMul * dirSign;

    // Radius contracts from wide screen storm toward a central suspense vortex (~38% radius)
    const contractedRadius = startRadius * (1 - vortexPull * 0.62);
    const stormDriftX =
      Math.sin(stormSec * 2.4 + cardIndex * 1.7) * 54 * chaosDamp;
    const stormDriftY =
      Math.cos(stormSec * 2.1 + cardIndex * 2.3) * 42 * chaosDamp;

    const x =
      stageCenterX + Math.cos(polarAngle) * contractedRadius + stormDriftX;
    const y =
      stageCenterY + Math.sin(polarAngle) * contractedRadius * 0.64 + stormDriftY;
    const z3d =
      targetZ3d * (1 - vortexPull * 0.35) +
      Math.sin(polarAngle * 2 + stormSec) * 65;

    const persp = ORBIT_PERSPECTIVE_FOCAL_LENGTH / (ORBIT_PERSPECTIVE_FOCAL_LENGTH - z3d);
    const baseDepthScale =
      depthLayer >= 3 ? 0.88 : depthLayer <= 1 ? 0.42 : 0.62;
    const scale = Math.max(
      0.24,
      Math.min(1.22, baseDepthScale * (1 - vortexPull * 0.18) * persp * 0.9)
    );

    const rotationRad =
      totalSinceExplosion * angularVelZ * (1 - vortexPull * 0.35);
    const flipAngleY =
      cardIndex * 1.3 + totalSinceExplosion * flipVelY * (1 - vortexPull * 0.3);
    const cosFlipY = Math.cos(flipAngleY);
    const pitchAngleX = cardIndex * 0.85 + totalSinceExplosion * pitchVelX;

    return {
      x,
      y,
      z3d,
      scale,
      rotationRad,
      alpha: depthLayer === 0 ? 0.84 : 0.98,
      depthZ: z3d / 260,
      isBehindBox: false,
      clipToBoxInterior: false,
      occlusionState: 'approach',
      flipScaleX: Math.max(0.08, Math.abs(cosFlipY)),
      flipScaleY: Math.max(0.5, 0.74 + 0.26 * Math.cos(pitchAngleX)),
      showCardBack: cosFlipY < 0,
    };
  }

  // ===========================================================================
  // PHASE 7: FINAL CONVERGENCE AND WINNER REVEAL (tPhase6End .. tPhase7End)
  // Remaining cards accelerate into the center, trigger a dramatic flash, and clear
  // ===========================================================================
  const p7Dur = Math.max(0.1, sched.tPhase7End - sched.tPhase6End);
  const convSec = elapsedSec - sched.tPhase6End;
  const convNorm = clamp01(convSec / p7Dur);

  // Staggered final clearance so cards whip into the singularity and vanish cleanly before tPhase7End
  const clearCutoff = 0.72 + goldenHash * 0.24;
  if (convNorm >= clearCutoff) {
    return null;
  }

  const localConv = clamp01(convNorm / clearCutoff);
  const implode = Math.pow(1 - localConv, 2.35);

  const stormEndSpeedTier = depthLayer >= 3 ? 0.68 : depthLayer <= 1 ? 1.15 : 1.42;
  const p6EndAngle =
    startPolarAngle + p6Dur * 2.6 * stormEndSpeedTier * speedMul * dirSign;
  const p6EndRadius = startRadius * 0.38;

  // Accelerate angular spin dramatically as cards spiral into the center point
  const convAngle =
    p6EndAngle + (convSec * 3.8 + Math.pow(localConv, 2) * 5.4) * dirSign;
  const radius = p6EndRadius * implode;

  const z3d = targetZ3d * 0.65 * implode;
  const persp = ORBIT_PERSPECTIVE_FOCAL_LENGTH / (ORBIT_PERSPECTIVE_FOCAL_LENGTH - z3d);

  const x = stageCenterX + Math.cos(convAngle) * radius;
  const y = stageCenterY + Math.sin(convAngle) * radius * 0.58;
  const scale = Math.max(0.12, 0.62 * persp * (0.25 + 0.75 * implode));
  const rotationRad = convAngle + Math.PI * 0.5 * dirSign;
  const alpha = smoothstep(1.0, 0.62, localConv) * 0.96;

  const trailMag = (1 - implode) * 75 * scale;
  const trailVec: [number, number] = [
    Math.sin(convAngle) * dirSign * trailMag,
    -Math.cos(convAngle) * dirSign * trailMag,
  ];

  return {
    x,
    y,
    z3d,
    scale,
    rotationRad,
    alpha,
    depthZ: z3d / 260,
    isBehindBox: false,
    clipToBoxInterior: false,
    occlusionState: 'approach',
    flipScaleX: Math.max(0.25, implode),
    flipScaleY: 1,
    showCardBack: false,
    trailVec,
  };
}

/**
 * Samples the 3D transform of card `cardIndex` for Presets B through I.
 * (Preset A `'floating-bib-cards'` uses the original dual-stream engine directly.)
 */
export function samplePresetCardTransform(
  presetId: DrawAnimationPresetId,
  cardIndex: number,
  totalCards: number,
  rawElapsedSec: number,
  orbitSec: number,
  convergenceSec: number,
  orbitSpeedMultiplier: number,
  orbitDirection: OrbitDirection,
  activeGeom: BoxApertureGeometry,
  boxShakeSec: number = 2.2
): OrbitCardTransform | null {
  const elapsedSec = Math.max(0, rawElapsedSec);
  const dirSign = orbitDirection === 'counterclockwise' ? -1 : 1;
  const speedMul = Math.max(0.35, Math.min(2.5, orbitSpeedMultiplier));

  if (presetId === 'bib-card-explosion') {
    return sampleBibCardExplosionTransform(
      cardIndex,
      totalCards,
      elapsedSec,
      orbitSec,
      convergenceSec,
      boxShakeSec,
      speedMul,
      dirSign,
      activeGeom
    );
  }

  const safeOrbitSec = Math.max(1.5, orbitSec);
  const safeConvSec = Math.max(0.6, convergenceSec);
  const totalIntakeSec = safeOrbitSec + safeConvSec;

  if (elapsedSec >= totalIntakeSec + 0.15) {
    return null;
  }

  const normIdx = cardIndex / Math.max(1, totalCards);
  const goldenHash = (cardIndex * 0.61803398875) % 1;
  const convProgress = elapsedSec > safeOrbitSec ? clamp01((elapsedSec - safeOrbitSec) / safeConvSec) : 0;
  const orbitNorm = clamp01(elapsedSec / safeOrbitSec);
  const cx = STAGE_CENTER_X;
  const cy = activeGeom.anchor[1] - 18;

  switch (presetId) {
    // =========================================================================
    // PRESET B: STADIUM TORNADO (Multi-layer 3D helical vortex around the box)
    // =========================================================================
    case 'stadium-tornado': {
      const entranceDelay = goldenHash * 0.55;
      const lifeSec = elapsedSec - entranceDelay;
      if (lifeSec <= 0) return null;
      const fadeIn = smoothstep(0, 0.38, lifeSec);

      const layer = cardIndex % 4; // 4 vertical vortex bands
      const layerSign = layer === 1 ? -dirSign : dirSign; // Layer 1 counter-rotates for visual depth
      // Angular speed ramps up dramatically from Ignition -> Build-up -> Suspense
      const accelCurve = 1 + Math.pow(orbitNorm, 1.85) * 2.25;
      const baseOmega = (1.35 + layer * 0.28) * speedMul * layerSign;
      const theta =
        normIdx * Math.PI * 2 +
        elapsedSec * baseOmega * accelCurve +
        layer * 0.9;

      // Funnel narrows progressively as it approaches convergence
      const tighten = 1 - Math.pow(orbitNorm, 2.2) * 0.46;
      const layerHeightNorm = (layer + ((cardIndex * 0.37) % 1)) / 4; // 0 (bottom near box) .. 1 (high stadium crown)
      const funnelRadiusX = (240 + layerHeightNorm * 540) * tighten;
      const funnelRadiusZ = (150 + layerHeightNorm * 320) * tighten;

      const x3d = Math.sin(theta) * funnelRadiusX;
      const z3d = Math.cos(theta) * funnelRadiusZ;
      const verticalWave = Math.sin(elapsedSec * 2.8 + cardIndex * 0.5) * 22;
      const y3d =
        (activeGeom.anchor[1] + 95) -
        layerHeightNorm * 450 +
        verticalWave -
        (z3d / Math.max(1, funnelRadiusZ)) * 38;

      const persp = ORBIT_PERSPECTIVE_FOCAL_LENGTH / (ORBIT_PERSPECTIVE_FOCAL_LENGTH - z3d);
      const screenX = cx + x3d * persp;
      const screenY = y3d;
      const scale = Math.max(0.32, Math.min(1.08, (0.48 + (z3d + 360) / 920) * persp * 0.72));
      const bankTilt = Math.cos(theta) * 0.26 * layerSign;

      return blendIntoBoxCavity(
        screenX,
        screenY,
        z3d,
        scale,
        bankTilt,
        fadeIn * (z3d < 0 ? 0.82 : 0.98),
        convProgress,
        goldenHash,
        activeGeom
      );
    }

    // =========================================================================
    // PRESET C: BIB EXPLOSION (Multi-wave radial shockwave burst -> implosion)
    // =========================================================================
    case 'bib-explosion': {
      const waveCount = 3;
      const waveIdx = cardIndex % waveCount;
      const waveStart = waveIdx * (safeOrbitSec * 0.14);
      const localSec = elapsedSec - waveStart;
      if (localSec <= 0) return null;

      const waveDuration = Math.max(1.2, safeOrbitSec - waveStart);
      const waveProgress = clamp01(localSec / waveDuration);
      const fadeIn = smoothstep(0, 0.12, waveProgress);

      // Explosion angle distributed via golden ratio + wave offset
      const phi = cardIndex * 2.399963229728653 + waveIdx * 0.75;
      const radialTier = 0.52 + ((cardIndex * 0.418) % 0.62);

      // Fast outward blast (0..0.48), hovering apogee with turbulence (0.48..0.82), pre-convergence pull (0.82..1.0)
      const blastOut = easeOutCubic(clamp01(waveProgress / 0.52));
      const pullBack = smoothstep(0.76, 1.0, waveProgress) * 0.32;
      const radiusFactor = (blastOut - pullBack) * radialTier;

      const maxRx = 780;
      const maxRy = 390;
      const turbulenceX = Math.sin(elapsedSec * 3.1 + cardIndex) * 28 * blastOut;
      const turbulenceY = Math.cos(elapsedSec * 2.7 + cardIndex * 1.3) * 24 * blastOut;
      const gravityDrop = Math.pow(waveProgress, 1.7) * 68 * (1 - pullBack);

      const x = cx + Math.cos(phi) * maxRx * radiusFactor + turbulenceX;
      const y = (cy - 30) + Math.sin(phi) * maxRy * radiusFactor + turbulenceY + gravityDrop;
      const z3d = Math.sin(phi * 2 + waveIdx) * 260 * blastOut;

      const scale = Math.max(
        0.3,
        Math.min(1.06, 0.34 + blastOut * 0.46 + (z3d / 520) * 0.24)
      );
      const spin =
        (Math.cos(phi) * 0.35 + Math.sin(elapsedSec * 2.4 + cardIndex) * 0.18) * dirSign;

      return blendIntoBoxCavity(
        x,
        y,
        z3d,
        scale,
        spin,
        fadeIn * 0.96,
        convProgress,
        (waveIdx + goldenHash) / waveCount,
        activeGeom
      );
    }

    // =========================================================================
    // PRESET D: HYPERSPACE / TUNNEL (3D warp tunnel rushing toward camera)
    // =========================================================================
    case 'hyperspace-tunnel': {
      // Tunnel accelerates from 1x to 2.8x as draw approaches convergence
      const warpSpeed = (0.55 + Math.pow(orbitNorm, 1.65) * 1.45) * speedMul;
      const cyclePos = (normIdx + elapsedSec * warpSpeed * 0.42) % 1;
      // zDepth: 1.0 = far vanishing point, 0.0 = passing camera plane
      const zDepth = 1 - cyclePos;

      const tunnelAngle =
        cardIndex * 2.399963229728653 +
        elapsedSec * 0.48 * dirSign * (cardIndex % 2 === 0 ? 1 : -0.7);
      const focal = 420;
      const zWorld = zDepth * 1950 + 80;
      const proj = focal / (focal + zWorld);

      const tunnelWallRadiusX = 980;
      const tunnelWallRadiusY = 560;
      const screenX = cx + Math.cos(tunnelAngle) * tunnelWallRadiusX * proj * 1.85;
      const screenY = (cy - 24) + Math.sin(tunnelAngle) * tunnelWallRadiusY * proj * 1.85;

      const scale = Math.max(0.18, Math.min(1.18, proj * 1.38));
      // Fade in at far vanishing point and fade out gracefully as cards rush past camera edges
      const farFade = smoothstep(0.98, 0.78, zDepth);
      const nearFade = smoothstep(0.02, 0.18, zDepth);
      const alpha = farFade * nearFade;

      const z3d = (0.45 - zDepth) * 420;
      const bankRad = Math.sin(tunnelAngle) * 0.24;

      return blendIntoBoxCavity(
        screenX,
        screenY,
        z3d,
        scale,
        bankRad,
        alpha,
        convProgress,
        goldenHash,
        activeGeom
      );
    }

    // =========================================================================
    // PRESET E: ROULETTE ORBIT (3 concentric tilted rings with suspense slowdown)
    // =========================================================================
    case 'roulette-orbit': {
      const fadeIn = smoothstep(0, 0.45, elapsedSec - goldenHash * 0.35);
      if (fadeIn <= 0.01) return null;

      const ringIdx = cardIndex % 3; // 0 = inner, 1 = middle, 2 = outer
      const ringDir = ringIdx === 1 ? -dirSign : dirSign;
      const ringRadiiX = [340, 540, 740];
      const ringRadiiY = [145, 235, 325];
      const ringSpeeds = [2.4, 1.65, 1.15];

      // Roulette velocity profile: fast spin during Ignition/Build-up, progressive suspense deceleration before convergence!
      const decelProgress = smoothstep(0.55, 1.0, orbitNorm);
      const instVel = 1 - decelProgress * 0.72;
      // Integrated angle so deceleration is silky smooth without jumping backwards
      const integratedTime =
        elapsedSec * (1 - decelProgress * 0.36);

      const slotCountInRing = Math.max(6, Math.ceil(totalCards / 3));
      const slotIdx = Math.floor(cardIndex / 3);
      const baseSlotAngle = (slotIdx / slotCountInRing) * Math.PI * 2;
      const theta =
        baseSlotAngle + integratedTime * ringSpeeds[ringIdx] * speedMul * ringDir;

      const rx = ringRadiiX[ringIdx];
      const ry = ringRadiiY[ringIdx];

      // Subtle 3D wheel tilt
      const wheelTiltX = Math.cos(theta) * rx;
      const wheelTiltY = Math.sin(theta) * ry;
      const z3d = Math.sin(theta) * (130 + ringIdx * 55);
      const persp = ORBIT_PERSPECTIVE_FOCAL_LENGTH / (ORBIT_PERSPECTIVE_FOCAL_LENGTH - z3d);

      const screenX = cx + wheelTiltX * persp;
      const screenY = (cy - 12) + wheelTiltY * persp - ringIdx * 12;
      const scale = Math.max(
        0.34,
        Math.min(1.04, (0.58 + ringIdx * 0.06) * persp * (0.92 + 0.08 * instVel))
      );
      const tangentTilt = Math.cos(theta) * 0.18 * ringDir;

      return blendIntoBoxCavity(
        screenX,
        screenY,
        z3d,
        scale,
        tangentTilt,
        fadeIn * (z3d < 0 ? 0.84 : 0.98),
        convProgress,
        (ringIdx + goldenHash) / 3,
        activeGeom
      );
    }

    // =========================================================================
    // PRESET F: METEOR SHOWER (Diagonal glowing streaks curving into box)
    // =========================================================================
    case 'meteor-shower': {
      // Intensify meteor speed as build-up progresses
      const showerRate = (0.62 + Math.pow(orbitNorm, 1.35) * 0.85) * speedMul;
      const flightPhase = (normIdx * 1.7 + elapsedSec * showerRate * 0.55 + goldenHash * 0.4) % 1;

      const depthBand = cardIndex % 3; // 0 = far, 1 = mid, 2 = foreground
      const z3d = (depthBand - 1) * 165;
      const depthScale = 0.48 + depthBand * 0.16;

      // Diagonal entry from top-left / top-center sweeping toward bottom-right, curving toward box as orbitNorm grows
      const laneOffset = ((cardIndex * 137.5) % 1680) - 720;
      const startX = cx + laneOffset - 460 * dirSign;
      const startY = -120 - (cardIndex % 5) * 45;
      const endX = cx + laneOffset * 0.45 + 520 * dirSign;
      const endY = STAGE_LOGICAL_HEIGHT + 90;

      // Gravitational pull toward the Gift Box intensifies during Suspense (orbitNorm > 0.65)
      const gravityLens = smoothstep(0.58, 1.0, orbitNorm) * smoothstep(0.25, 0.85, flightPhase);
      const linearX = startX + (endX - startX) * flightPhase;
      const linearY = startY + (endY - startY) * flightPhase;

      const x = linearX + (activeGeom.anchor[0] - linearX) * gravityLens * 0.78;
      const y = linearY + (activeGeom.anchor[1] - linearY) * gravityLens * 0.78;

      const edgeFade =
        smoothstep(0.0, 0.12, flightPhase) * smoothstep(1.0, 0.86, flightPhase);
      const diagonalTilt = (0.28 * dirSign) * (1 - gravityLens * 0.65);

      return blendIntoBoxCavity(
        x,
        y,
        z3d,
        depthScale * (1 - gravityLens * 0.18),
        diagonalTilt,
        edgeFade * (depthBand === 0 ? 0.78 : 0.96),
        convProgress,
        goldenHash,
        activeGeom
      );
    }

    // =========================================================================
    // PRESET G: NEON PULSE / CYBER ARENA (Synchronized beat formations & rings)
    // =========================================================================
    case 'neon-pulse-arena': {
      const fadeIn = smoothstep(0, 0.35, elapsedSec - goldenHash * 0.3);
      if (fadeIn <= 0.01) return null;

      // 128 BPM stadium beat pulse (2.133 Hz)
      const beatWave = Math.pow(0.5 + 0.5 * Math.sin(elapsedSec * Math.PI * 4.26), 2);
      const intensity = 0.4 + orbitNorm * 0.6;

      const formationWing = cardIndex % 2 === 0 ? 1 : -1;
      const tier = Math.floor(cardIndex / 2) % 3;
      const omega = (1.45 + tier * 0.32) * speedMul * dirSign * formationWing;
      const theta = normIdx * Math.PI * 2 + elapsedSec * omega;

      // Coordinated geometric wave modulation + beat expansion
      const harmonic = Math.sin(theta * 3 + elapsedSec * 3.2) * 42 * intensity;
      const beatPulsePx = beatWave * 36 * intensity;
      const rx = 380 + tier * 155 + harmonic + beatPulsePx;
      const ry = 175 + tier * 72 + beatPulsePx * 0.45;

      const x3d = Math.cos(theta) * rx;
      const z3d = Math.sin(theta) * (180 + tier * 65);
      const persp = ORBIT_PERSPECTIVE_FOCAL_LENGTH / (ORBIT_PERSPECTIVE_FOCAL_LENGTH - z3d);

      const screenX = cx + x3d * persp;
      const screenY =
        (cy - 20) +
        Math.sin(theta) * ry * persp +
        Math.cos(theta * 2 + elapsedSec * 2.5) * 26;

      const scale = Math.max(
        0.34,
        Math.min(1.08, (0.56 + beatWave * 0.09) * persp)
      );
      const tilt = Math.sin(theta + elapsedSec * 2) * 0.22 * formationWing;

      // Dramatic brief blackout dip right at 94..99% of orbit before convergence flash
      const preFlashDip =
        orbitNorm > 0.92 && convProgress === 0
          ? 1 - smoothstep(0.92, 0.97, orbitNorm) * 0.55
          : 1;

      return blendIntoBoxCavity(
        screenX,
        screenY,
        z3d,
        scale,
        tilt,
        fadeIn * preFlashDip * (z3d < 0 ? 0.85 : 0.99),
        convProgress,
        goldenHash,
        activeGeom
      );
    }

    // =========================================================================
    // PRESET H: GOLDEN CELEBRATION (Luxurious royal crown figure-8 & gold halo)
    // =========================================================================
    case 'golden-celebration':
    default: {
      const fadeIn = smoothstep(0, 0.55, elapsedSec - goldenHash * 0.45);
      if (fadeIn <= 0.01) return null;

      const ribbonIdx = cardIndex % 2; // Dual interwoven royal silk ribbons
      const omega = (1.05 + orbitNorm * 0.55) * speedMul * dirSign;
      const t = normIdx * Math.PI * 2 + elapsedSec * omega + ribbonIdx * Math.PI;

      // Lemniscate / Royal Crown 3D Figure-8 trajectory around the central Gift Box
      const crownSpanX = 680 * (1 - smoothstep(0.78, 1.0, orbitNorm) * 0.22);
      const crownSpanY = 235;
      const x3d = Math.sin(t) * crownSpanX;
      const yWave =
        Math.sin(t * 2) * crownSpanY * (ribbonIdx === 0 ? 1 : -0.82) -
        Math.cos(t) * 42;
      const z3d = Math.cos(t) * 265;

      const persp = ORBIT_PERSPECTIVE_FOCAL_LENGTH / (ORBIT_PERSPECTIVE_FOCAL_LENGTH - z3d);
      const screenX = cx + x3d * persp;
      const screenY = (cy - 28) + yWave * persp;
      const scale = Math.max(0.36, Math.min(1.08, 0.64 * persp));
      const gracefulTilt = Math.cos(t * 2) * 0.16 * dirSign;

      return blendIntoBoxCavity(
        screenX,
        screenY,
        z3d,
        scale,
        gracefulTilt,
        fadeIn * (z3d < 0 ? 0.84 : 0.99),
        convProgress,
        goldenHash,
        activeGeom
      );
    }
  }
}

/**
 * Renders preset-specific stadium lighting, rings, speed lines, vortexes, and energy effects
 * onto `backCtx` (behind the Gift Box) and `frontCtx` (in front of the Gift Box).
 * Note: For Preset A (`'floating-bib-cards'`), this is a no-op so Preset A remains 100% unchanged.
 */
export function renderPresetAtmosphere(
  backCtx: CanvasRenderingContext2D,
  frontCtx: CanvasRenderingContext2D,
  presetId: DrawAnimationPresetId,
  rawElapsedSec: number,
  orbitSec: number,
  convergenceSec: number,
  masterAlpha: number,
  activeGeom: BoxApertureGeometry,
  boxShakeSec: number = 2.2
): void {
  if (presetId === 'floating-bib-cards' || masterAlpha <= 0.01) {
    return;
  }

  const elapsedSec = Math.max(0, rawElapsedSec);
  const cx = activeGeom.anchor[0];
  const cy = activeGeom.anchor[1] + 24;
  const orbitNorm = clamp01(elapsedSec / Math.max(1, orbitSec));
  const convNorm =
    elapsedSec > orbitSec
      ? clamp01((elapsedSec - orbitSec) / Math.max(0.5, convergenceSec))
      : 0;

  backCtx.save();
  frontCtx.save();

  switch (presetId) {
    case 'stadium-tornado': {
      // Swirling conical vortex rings + rising cyclone wind streaks
      const ringCount = 6;
      const tighten = 1 - convNorm * 0.65;
      for (let r = 0; r < ringCount; r++) {
        const frac = r / (ringCount - 1);
        const rx = Math.max(1, (180 + frac * 520) * tighten);
        const ry = Math.max(1, (54 + frac * 135) * tighten);
        const ringY = (cy + 110) - frac * 390;
        const rot = elapsedSec * (2.6 - frac * 0.9) + r * 0.8;

        backCtx.strokeStyle =
          r % 2 === 0
            ? `rgba(37, 198, 192, ${0.24 * masterAlpha})`
            : `rgba(56, 189, 248, ${0.2 * masterAlpha})`;
        backCtx.lineWidth = 2.2;
        backCtx.beginPath();
        backCtx.ellipse(cx, ringY, rx, ry, 0, rot, rot + Math.PI * 1.45);
        backCtx.stroke();

        frontCtx.strokeStyle = `rgba(245, 185, 66, ${0.18 * masterAlpha * (1 - frac * 0.5)})`;
        frontCtx.lineWidth = 1.8;
        frontCtx.beginPath();
        frontCtx.ellipse(cx, ringY, Math.max(1, rx * 0.96), Math.max(1, ry * 0.96), 0, rot + Math.PI, rot + Math.PI * 1.85);
        frontCtx.stroke();
      }
      break;
    }

    case 'bib-explosion': {
      // Expanding multi-wave shockwave rings + radial energy rays
      for (let w = 0; w < 3; w++) {
        const wavePhase = clamp01((elapsedSec * 0.68 + w * 0.33) % 1);
        const radius = Math.max(
          1,
          convNorm > 0
            ? (1 - convNorm) * 680 + w * 90
            : wavePhase * 760
        );
        const ringAlpha =
          convNorm > 0
            ? (1 - convNorm * 0.7) * 0.34 * masterAlpha
            : (1 - wavePhase) * 0.36 * masterAlpha;

        backCtx.strokeStyle =
          w % 2 === 0
            ? `rgba(245, 185, 66, ${ringAlpha})`
            : `rgba(56, 189, 248, ${ringAlpha})`;
        backCtx.lineWidth = 3 * (1 - wavePhase * 0.5);
        backCtx.beginPath();
        backCtx.ellipse(cx, cy - 30, radius, Math.max(1, radius * 0.52), 0, 0, Math.PI * 2);
        backCtx.stroke();
      }
      break;
    }

    case 'hyperspace-tunnel': {
      // Glowing 3D perspective tunnel rings + radial warp speed streaks
      const ringCount = 7;
      const speed = 0.65 + orbitNorm * 1.25;
      for (let i = 0; i < ringCount; i++) {
        const p = ((i / ringCount) + elapsedSec * speed * 0.45) % 1;
        const rx = 90 + Math.pow(p, 2.1) * 920;
        const ry = 55 + Math.pow(p, 2.1) * 520;
        const alpha = Math.sin(p * Math.PI) * 0.38 * masterAlpha;

        backCtx.strokeStyle =
          i % 2 === 0
            ? `rgba(56, 189, 248, ${alpha})`
            : `rgba(129, 140, 248, ${alpha})`;
        backCtx.lineWidth = 1.5 + p * 3.2;
        backCtx.beginPath();
        backCtx.ellipse(cx, cy - 36, rx, ry, 0, 0, Math.PI * 2);
        backCtx.stroke();
      }

      // Radial warp streaks
      backCtx.lineWidth = 1.6;
      for (let s = 0; s < 24; s++) {
        const ang = (s / 24) * Math.PI * 2 + elapsedSec * 0.15;
        const streakP = ((s * 0.19 + elapsedSec * speed * 0.9) % 1);
        const r0 = 130 + streakP * 520;
        const r1 = r0 + 85 + orbitNorm * 110;
        backCtx.strokeStyle = `rgba(186, 230, 253, ${(1 - streakP) * 0.32 * masterAlpha})`;
        backCtx.beginPath();
        backCtx.moveTo(cx + Math.cos(ang) * r0, (cy - 36) + Math.sin(ang) * r0 * 0.58);
        backCtx.lineTo(cx + Math.cos(ang) * r1, (cy - 36) + Math.sin(ang) * r1 * 0.58);
        backCtx.stroke();
      }
      break;
    }

    case 'roulette-orbit': {
      // Tilted concentric roulette wheel rings + 36 tick markers around the arena
      const radii = [
        [340, 145],
        [540, 235],
        [740, 325],
      ];
      const decel = 1 - smoothstep(0.55, 1.0, orbitNorm) * 0.36;
      const wheelAngle = elapsedSec * 1.4 * decel;

      for (let r = 0; r < radii.length; r++) {
        const [rx, ry] = radii[r];
        backCtx.strokeStyle =
          r === 1
            ? `rgba(16, 169, 125, ${0.32 * masterAlpha})`
            : `rgba(245, 185, 66, ${0.34 * masterAlpha})`;
        backCtx.lineWidth = r === 2 ? 3 : 2;
        backCtx.beginPath();
        backCtx.ellipse(cx, cy - 20, rx, ry, 0, 0, Math.PI * 2);
        backCtx.stroke();
      }

      // Roulette wheel tick markers on outer ring
      const ticks = 36;
      for (let t = 0; t < ticks; t++) {
        const a = (t / ticks) * Math.PI * 2 + wheelAngle;
        const x0 = cx + Math.cos(a) * 718;
        const y0 = (cy - 20) + Math.sin(a) * 314;
        const x1 = cx + Math.cos(a) * 748;
        const y1 = (cy - 20) + Math.sin(a) * 329;
        backCtx.strokeStyle =
          t % 3 === 0
            ? `rgba(245, 185, 66, ${0.55 * masterAlpha})`
            : `rgba(226, 232, 240, ${0.24 * masterAlpha})`;
        backCtx.lineWidth = t % 3 === 0 ? 2.6 : 1.4;
        backCtx.beginPath();
        backCtx.moveTo(x0, y0);
        backCtx.lineTo(x1, y1);
        backCtx.stroke();
      }
      break;
    }

    case 'meteor-shower': {
      // Diagonal celestial light streaks across the sky
      const streakCount = 18;
      for (let i = 0; i < streakCount; i++) {
        const p = ((i * 0.23 + elapsedSec * (0.75 + (i % 3) * 0.22)) % 1);
        const sx = ((i * 173) % STAGE_LOGICAL_WIDTH) - 220 + p * 680;
        const sy = -60 + p * (STAGE_LOGICAL_HEIGHT + 120);
        const tailX = sx - 135;
        const tailY = sy - 95;

        const grad = backCtx.createLinearGradient(tailX, tailY, sx, sy);
        grad.addColorStop(0, 'rgba(56, 189, 248, 0)');
        grad.addColorStop(0.7, `rgba(96, 165, 250, ${0.26 * masterAlpha})`);
        grad.addColorStop(1, `rgba(253, 230, 138, ${0.65 * masterAlpha})`);
        backCtx.strokeStyle = grad;
        backCtx.lineWidth = 2.4;
        backCtx.beginPath();
        backCtx.moveTo(tailX, tailY);
        backCtx.lineTo(sx, sy);
        backCtx.stroke();
      }
      break;
    }

    case 'neon-pulse-arena': {
      // Sweeping cyber stadium laser beams + synchronized neon pulse rings
      const beat = Math.pow(0.5 + 0.5 * Math.sin(elapsedSec * Math.PI * 4.26), 2);
      const beamCount = 6;
      for (let b = 0; b < beamCount; b++) {
        const pivotX = 240 + (b / (beamCount - 1)) * (STAGE_LOGICAL_WIDTH - 480);
        const sweepAngle =
          Math.sin(elapsedSec * 2.1 + b * 1.1) * 0.42 + (pivotX < cx ? 0.18 : -0.18);
        const targetX = pivotX + Math.sin(sweepAngle) * 760;
        const targetY = STAGE_LOGICAL_HEIGHT;

        const beamGrad = backCtx.createLinearGradient(pivotX, 0, targetX, targetY);
        const isCyan = b % 2 === 0;
        beamGrad.addColorStop(
          0,
          isCyan
            ? `rgba(0, 240, 255, ${(0.22 + beat * 0.18) * masterAlpha})`
            : `rgba(236, 72, 153, ${(0.2 + beat * 0.16) * masterAlpha})`
        );
        beamGrad.addColorStop(1, 'rgba(0, 240, 255, 0)');

        backCtx.strokeStyle = beamGrad;
        backCtx.lineWidth = 26 + beat * 18;
        backCtx.beginPath();
        backCtx.moveTo(pivotX, 0);
        backCtx.lineTo(targetX, targetY);
        backCtx.stroke();
      }

      // Pulsing neon arena floor rings
      for (let r = 0; r < 3; r++) {
        const pulseP = ((elapsedSec * 1.06 + r * 0.33) % 1);
        const rx = 220 + pulseP * 640;
        const ry = 85 + pulseP * 240;
        backCtx.strokeStyle =
          r % 2 === 0
            ? `rgba(0, 240, 255, ${(1 - pulseP) * 0.48 * masterAlpha})`
            : `rgba(236, 72, 153, ${(1 - pulseP) * 0.42 * masterAlpha})`;
        backCtx.lineWidth = 2.5 + beat * 2;
        backCtx.beginPath();
        backCtx.ellipse(cx, cy + 55, rx, ry, 0, 0, Math.PI * 2);
        backCtx.stroke();
      }

      // Dramatic brief cyber flash right as convergence begins
      if (convNorm > 0 && convNorm < 0.24) {
        const flashAlpha = (1 - convNorm / 0.24) * 0.28 * masterAlpha;
        frontCtx.fillStyle = `rgba(0, 240, 255, ${flashAlpha})`;
        frontCtx.fillRect(0, 0, STAGE_LOGICAL_WIDTH, STAGE_LOGICAL_HEIGHT);
      }
      break;
    }

    case 'golden-celebration': {
      // Luxurious golden halo rings + rising royal gold bokeh orbs
      const haloGrad = backCtx.createRadialGradient(cx, cy - 10, 40, cx, cy - 10, 560);
      haloGrad.addColorStop(0, `rgba(245, 185, 66, ${0.28 * masterAlpha})`);
      haloGrad.addColorStop(0.55, `rgba(37, 198, 192, ${0.1 * masterAlpha})`);
      haloGrad.addColorStop(1, 'rgba(7, 27, 50, 0)');
      backCtx.fillStyle = haloGrad;
      backCtx.beginPath();
      backCtx.arc(cx, cy - 10, 560, 0, Math.PI * 2);
      backCtx.fill();

      for (let r = 0; r < 2; r++) {
        const rx = 460 + r * 175 + Math.sin(elapsedSec * 1.8 + r) * 18;
        const ry = 185 + r * 70;
        backCtx.strokeStyle = `rgba(253, 230, 138, ${(0.34 - r * 0.1) * masterAlpha})`;
        backCtx.lineWidth = 2;
        backCtx.beginPath();
        backCtx.ellipse(cx, cy - 16, rx, ry, (r === 0 ? 1 : -1) * 0.12, 0, Math.PI * 2);
        backCtx.stroke();
      }

      for (let p = 0; p < 28; p++) {
        const cycle = ((p * 0.17 + elapsedSec * (0.18 + (p % 4) * 0.05)) % 1);
        const px = cx + Math.sin(p * 2.1 + elapsedSec * 0.7) * 720;
        const py = STAGE_LOGICAL_HEIGHT - cycle * (STAGE_LOGICAL_HEIGHT - 80);
        const radius = 3 + (p % 4) * 2.2;
        const orbAlpha = Math.sin(cycle * Math.PI) * 0.46 * masterAlpha;
        frontCtx.fillStyle = p % 4 === 0 ? `rgba(37, 198, 192, ${orbAlpha})` : `rgba(253, 230, 138, ${orbAlpha})`;
        frontCtx.beginPath();
        frontCtx.arc(px, py, radius, 0, Math.PI * 2);
        frontCtx.fill();
      }
      break;
    }

    case 'bib-card-explosion': {
      const sched = resolveBibCardExplosionSchedule(orbitSec, convergenceSec, boxShakeSec);
      const boxCx = activeGeom.anchor[0];
      const boxCy = activeGeom.anchor[1];

      // Phase 1 & Phase 2: Anticipation halo & upward light rays emerging from box opening
      if (elapsedSec < sched.tPhase4End) {
        const openProgress = clamp01(
          (elapsedSec - sched.tPhase1End) / Math.max(0.1, sched.tPhase2End - sched.tPhase1End)
        );
        const dissolveProgress =
          elapsedSec >= sched.tPhase3End
            ? clamp01(
                (elapsedSec - sched.tPhase3End) / Math.max(0.1, sched.tPhase4End - sched.tPhase3End)
              )
            : 0;

        // Grounded energy ring around the prize box during Phases 1..3, dissolving in Phase 4
        const boxRingAlpha = (1 - dissolveProgress) * 0.36 * masterAlpha;
        if (boxRingAlpha > 0.01) {
          backCtx.strokeStyle = `rgba(245, 185, 66, ${boxRingAlpha})`;
          backCtx.lineWidth = 2.4;
          backCtx.beginPath();
          backCtx.ellipse(
            boxCx,
            boxCy + 115,
            Math.max(10, 220 + Math.sin(elapsedSec * 6) * 14),
            Math.max(5, 68 + Math.sin(elapsedSec * 6) * 5),
            0,
            0,
            Math.PI * 2
          );
          backCtx.stroke();
        }

        // Phase 2 & 3: Upward volumetric light rays and energy motes streaming out of the open box
        if (openProgress > 0.02) {
          const rayFade = openProgress * (1 - dissolveProgress * 0.6) * masterAlpha;
          for (let r = 0; r < 7; r++) {
            const spread = ((r / 6) - 0.5) * 0.95;
            const topX = boxCx + Math.sin(spread) * 340;
            const topY = Math.max(40, boxCy - 310);
            const rayGrad = backCtx.createLinearGradient(boxCx, boxCy + 20, topX, topY);
            rayGrad.addColorStop(
              0,
              r % 2 === 0
                ? `rgba(253, 230, 138, ${0.42 * rayFade})`
                : `rgba(56, 189, 248, ${0.34 * rayFade})`
            );
            rayGrad.addColorStop(1, 'rgba(56, 189, 248, 0)');
            backCtx.strokeStyle = rayGrad;
            backCtx.lineWidth = 18 + (r % 2) * 10;
            backCtx.beginPath();
            backCtx.moveTo(boxCx + spread * 65, boxCy + 16);
            backCtx.lineTo(topX, topY);
            backCtx.stroke();
          }
        }

        // Phase 4: Box Disappearance — Upward disintegration particle fountain flowing from box into cards
        if (dissolveProgress > 0) {
          const fountainAlpha = Math.sin(dissolveProgress * Math.PI) * 0.92 * masterAlpha;
          for (let p = 0; p < 44; p++) {
            const pNorm = ((p * 0.19 + dissolveProgress * 1.45) % 1);
            const startX = boxCx + ((p * 73) % 240) - 120;
            const startY = boxCy + 130 - ((p * 41) % 160);
            const targetX = boxCx + Math.sin(p * 1.7 + elapsedSec * 3) * 145;
            const targetY = boxCy - 60 - ((p * 29) % 180);
            const px = startX + (targetX - startX) * pNorm;
            const py = startY + (targetY - startY) * pNorm;
            const pRadius = Math.max(1.2, (1 - pNorm * 0.4) * (2.5 + (p % 4) * 1.6));

            frontCtx.fillStyle =
              p % 3 === 0
                ? `rgba(56, 189, 248, ${fountainAlpha * (1 - pNorm * 0.5)})`
                : `rgba(253, 230, 138, ${fountainAlpha * (1 - pNorm * 0.5)})`;
            frontCtx.beginPath();
            frontCtx.arc(px, py, pRadius, 0, Math.PI * 2);
            frontCtx.fill();
          }
        }
      } else {
        // Phase 5, 6, 7: Card Explosion Shockwaves, Storm Lighting & Final Convergence Pulse
        const sinceBlastSec = elapsedSec - sched.tPhase4End;
        const p5Dur = Math.max(0.1, sched.tPhase5End - sched.tPhase4End);
        const blastNorm = clamp01(sinceBlastSec / p5Dur);

        // Phase 5: Expanding dual shockwave rings + detonation flash right as cards explode
        if (blastNorm < 0.85) {
          for (let w = 0; w < 3; w++) {
            const wNorm = clamp01((blastNorm - w * 0.12) / 0.68);
            if (wNorm <= 0 || wNorm >= 1) continue;
            const rx = Math.max(2, easeOutCubic(wNorm) * 980);
            const ry = Math.max(2, easeOutCubic(wNorm) * 560);
            const rAlpha = (1 - wNorm) * 0.55 * masterAlpha;
            backCtx.strokeStyle =
              w % 2 === 0
                ? `rgba(249, 115, 22, ${rAlpha})`
                : `rgba(56, 189, 248, ${rAlpha})`;
            backCtx.lineWidth = Math.max(1.5, (1 - wNorm) * 6);
            backCtx.beginPath();
            backCtx.ellipse(STAGE_CENTER_X, boxCy - 20, rx, ry, 0, 0, Math.PI * 2);
            backCtx.stroke();
          }

          if (blastNorm < 0.16) {
            const flashAlpha = (1 - blastNorm / 0.16) * 0.34 * masterAlpha;
            frontCtx.fillStyle = `rgba(254, 243, 199, ${flashAlpha})`;
            frontCtx.fillRect(0, 0, STAGE_LOGICAL_WIDTH, STAGE_LOGICAL_HEIGHT);
          }
        }

        // Phase 6 & 7: Central vortex spotlight & converging energy rings
        if (elapsedSec >= sched.tPhase5End) {
          const stormAndConvProgress = clamp01(
            (elapsedSec - sched.tPhase5End) / Math.max(0.1, sched.tPhase7End - sched.tPhase5End)
          );
          const spotRadius = Math.max(90, 580 - stormAndConvProgress * 340);
          const spotGrad = backCtx.createRadialGradient(
            STAGE_CENTER_X,
            boxCy - 20,
            15,
            STAGE_CENTER_X,
            boxCy - 20,
            spotRadius
          );
          spotGrad.addColorStop(0, `rgba(245, 185, 66, ${(0.18 + stormAndConvProgress * 0.28) * masterAlpha})`);
          spotGrad.addColorStop(0.55, `rgba(56, 189, 248, ${0.12 * masterAlpha})`);
          spotGrad.addColorStop(1, 'rgba(4, 16, 34, 0)');
          backCtx.fillStyle = spotGrad;
          backCtx.beginPath();
          backCtx.arc(STAGE_CENTER_X, boxCy - 20, spotRadius, 0, Math.PI * 2);
          backCtx.fill();

          // Phase 7: Final dramatic convergence shockwave & flash right before winner reveal
          if (elapsedSec >= sched.tPhase6End) {
            const convP = clamp01(
              (elapsedSec - sched.tPhase6End) / Math.max(0.1, sched.tPhase7End - sched.tPhase6End)
            );
            const implosionRadius = Math.max(4, (1 - convP) * 460);
            frontCtx.strokeStyle = `rgba(253, 230, 138, ${Math.sin(convP * Math.PI) * 0.72 * masterAlpha})`;
            frontCtx.lineWidth = 3.5;
            frontCtx.beginPath();
            frontCtx.arc(STAGE_CENTER_X, boxCy - 20, implosionRadius, 0, Math.PI * 2);
            frontCtx.stroke();

            if (convP > 0.72) {
              const finalFlash = Math.sin(((convP - 0.72) / 0.28) * Math.PI) * 0.42 * masterAlpha;
              frontCtx.fillStyle = `rgba(255, 251, 235, ${finalFlash})`;
              frontCtx.fillRect(0, 0, STAGE_LOGICAL_WIDTH, STAGE_LOGICAL_HEIGHT);
            }
          }
        }
      }
      break;
    }
  }

  backCtx.restore();
  frontCtx.restore();
}

/**
 * Draws a subtle preset-specific motion trail behind each card on the canvas (e.g. meteor comet tail,
 * hyperspace warp streak, or golden shimmer) without hurting readability or GPU budget.
 */
export function renderPresetCardAccent(
  ctx: CanvasRenderingContext2D,
  presetId: DrawAnimationPresetId,
  tx: OrbitCardTransform
): void {
  if (presetId === 'floating-bib-cards' || tx.alpha <= 0.08) return;

  if (presetId === 'meteor-shower') {
    ctx.save();
    const tailLen = 135 * tx.scale;
    ctx.lineCap = 'round';
    ctx.globalAlpha = tx.alpha * 0.24;
    ctx.strokeStyle = '#38BDF8';
    ctx.lineWidth = Math.max(3, 16 * tx.scale);
    ctx.beginPath();
    ctx.moveTo(-tailLen, -tailLen * 0.55);
    ctx.lineTo(0, 0);
    ctx.stroke();

    ctx.globalAlpha = tx.alpha * 0.46;
    ctx.strokeStyle = '#FDE68A';
    ctx.lineWidth = Math.max(2, 8 * tx.scale);
    ctx.beginPath();
    ctx.moveTo(-tailLen * 0.45, -tailLen * 0.25);
    ctx.lineTo(0, 0);
    ctx.stroke();
    ctx.restore();
  } else if (presetId === 'neon-pulse-arena' || presetId === 'golden-celebration') {
    ctx.save();
    ctx.globalAlpha = tx.alpha * 0.35;
    ctx.strokeStyle = presetId === 'golden-celebration' ? '#F5B942' : '#00F0FF';
    ctx.lineWidth = 2.4;
    ctx.strokeRect(-116, -71, 232, 142);
    ctx.restore();
  } else if (presetId === 'bib-card-explosion' && tx.trailVec) {
    const [txVec, tyVec] = tx.trailVec;
    const len = Math.hypot(txVec, tyVec);
    if (len > 4) {
      ctx.save();
      ctx.lineCap = 'round';
      ctx.globalAlpha = tx.alpha * 0.22;
      ctx.strokeStyle = '#38BDF8';
      ctx.lineWidth = Math.max(2.5, 13 * tx.scale);
      ctx.beginPath();
      ctx.moveTo(txVec, tyVec);
      ctx.lineTo(0, 0);
      ctx.stroke();

      ctx.globalAlpha = tx.alpha * 0.42;
      ctx.strokeStyle = '#F97316';
      ctx.lineWidth = Math.max(2, 7 * tx.scale);
      ctx.beginPath();
      ctx.moveTo(txVec * 0.45, tyVec * 0.45);
      ctx.lineTo(0, 0);
      ctx.stroke();
      ctx.restore();
    }
  }
}

/**
 * Renders a lightweight, self-contained miniature preview frame onto a thumbnail `<canvas>`
 * inside the Control Room `"Draw Animation Style"` preset cards.
 */
export function renderPresetMiniPreviewFrame(
  ctx: CanvasRenderingContext2D,
  width: number,
  height: number,
  presetId: DrawAnimationPresetId,
  rawTimeSec: number
): void {
  const timeSec = Math.max(0, rawTimeSec);
  ctx.clearRect(0, 0, width, height);

  // Dark stadium background
  const bg = ctx.createLinearGradient(0, 0, 0, height);
  bg.addColorStop(0, '#041022');
  bg.addColorStop(1, '#092242');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, width, height);

  const cx = width * 0.5;
  const cy = height * 0.56;

  // Draw miniature central Gift Box anchor
  const drawMiniBox = () => {
    ctx.save();
    ctx.translate(cx, cy + 8);
    // Glow
    const g = ctx.createRadialGradient(0, 0, 2, 0, 0, 28);
    g.addColorStop(0, 'rgba(245, 185, 66, 0.55)');
    g.addColorStop(1, 'rgba(245, 185, 66, 0)');
    ctx.fillStyle = g;
    ctx.beginPath();
    ctx.arc(0, 0, 28, 0, Math.PI * 2);
    ctx.fill();
    // Box body
    ctx.fillStyle = '#005BAC';
    ctx.strokeStyle = '#F5B942';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.roundRect(-14, -10, 28, 22, 3);
    ctx.fill();
    ctx.stroke();
    // Gold vertical ribbon
    ctx.fillStyle = '#F5B942';
    ctx.fillRect(-2.5, -10, 5, 22);
    ctx.restore();
  };

  const drawMiniBibCard = (x: number, y: number, scale: number, rot: number, accent: string, alpha = 0.92) => {
    ctx.save();
    ctx.globalAlpha = alpha;
    ctx.translate(x, y);
    ctx.rotate(rot);
    ctx.scale(scale, scale);
    ctx.fillStyle = '#F8FAFC';
    ctx.beginPath();
    ctx.roundRect(-12, -7.5, 24, 15, 2.5);
    ctx.fill();
    ctx.fillStyle = accent;
    ctx.fillRect(-12, -7.5, 24, 3.5);
    ctx.fillStyle = '#0F172A';
    ctx.fillRect(-7, -1, 14, 2.5);
    ctx.restore();
  };

  switch (presetId) {
    case 'floating-bib-cards': {
      drawMiniBox();
      for (let i = 0; i < 8; i++) {
        const side = i % 2 === 0 ? -1 : 1;
        const p = ((timeSec * 0.45 + i * 0.125) % 1);
        const x = cx + side * (1 - p) * (width * 0.44);
        const y = cy - Math.sin(p * Math.PI) * 34 + (p - 0.5) * 14;
        drawMiniBibCard(x, y, 0.85 - p * 0.3, side * (0.25 - p * 0.25), i % 2 === 0 ? '#0068B5' : '#10A97D', 1 - p * 0.25);
      }
      break;
    }

    case 'stadium-tornado': {
      for (let r = 0; r < 3; r++) {
        ctx.strokeStyle = 'rgba(37, 198, 192, 0.28)';
        ctx.lineWidth = 1.2;
        ctx.beginPath();
        ctx.ellipse(cx, cy - r * 14 + 10, 24 + r * 26, 7 + r * 7, 0, 0, Math.PI * 2);
        ctx.stroke();
      }
      drawMiniBox();
      for (let i = 0; i < 9; i++) {
        const h = (i / 9);
        const a = timeSec * (2.6 - h * 0.8) + i * 1.1;
        const rx = 18 + h * 58;
        const ry = 6 + h * 15;
        const x = cx + Math.cos(a) * rx;
        const y = (cy + 14) - h * 44 + Math.sin(a) * ry;
        drawMiniBibCard(x, y, 0.62 + (Math.sin(a) + 1) * 0.14, Math.cos(a) * 0.25, '#25C6C0');
      }
      break;
    }

    case 'bib-explosion': {
      const wave = clamp01((timeSec * 0.65) % 1);
      ctx.strokeStyle = `rgba(245, 158, 11, ${1 - wave})`;
      ctx.lineWidth = 1.6;
      ctx.beginPath();
      ctx.arc(cx, cy, Math.max(0.5, wave * 75), 0, Math.PI * 2);
      ctx.stroke();
      drawMiniBox();
      const burst = Math.sin(wave * Math.PI);
      for (let i = 0; i < 10; i++) {
        const ang = (i / 10) * Math.PI * 2 + timeSec * 0.4;
        const dist = burst * (26 + (i % 3) * 18);
        drawMiniBibCard(
          cx + Math.cos(ang) * dist,
          cy + Math.sin(ang) * dist * 0.68,
          0.55 + burst * 0.28,
          ang * 0.3,
          i % 2 === 0 ? '#F59E0B' : '#38BDF8'
        );
      }
      break;
    }

    case 'hyperspace-tunnel': {
      for (let r = 0; r < 4; r++) {
        const p = ((timeSec * 0.6 + r * 0.25) % 1);
        ctx.strokeStyle = `rgba(56, 189, 248, ${(1 - p) * 0.55})`;
        ctx.lineWidth = 1 + p * 1.5;
        ctx.beginPath();
        ctx.ellipse(cx, cy - 4, 10 + p * 78, 6 + p * 42, 0, 0, Math.PI * 2);
        ctx.stroke();
      }
      drawMiniBox();
      for (let i = 0; i < 7; i++) {
        const p = ((timeSec * 0.55 + i / 7) % 1);
        const ang = i * 2.4 + timeSec * 0.3;
        const x = cx + Math.cos(ang) * p * 74;
        const y = (cy - 4) + Math.sin(ang) * p * 40;
        drawMiniBibCard(x, y, 0.35 + p * 0.65, Math.sin(ang) * 0.2, '#38BDF8', Math.sin(p * Math.PI));
      }
      break;
    }

    case 'roulette-orbit': {
      ctx.strokeStyle = 'rgba(245, 185, 66, 0.38)';
      ctx.lineWidth = 1.4;
      ctx.beginPath();
      ctx.ellipse(cx, cy - 2, 68, 28, 0, 0, Math.PI * 2);
      ctx.stroke();
      ctx.beginPath();
      ctx.ellipse(cx, cy - 2, 42, 17, 0, 0, Math.PI * 2);
      ctx.stroke();
      drawMiniBox();
      for (let i = 0; i < 8; i++) {
        const outer = i % 2 === 0;
        const a = timeSec * (outer ? 1.4 : -2.1) + (i / 8) * Math.PI * 2;
        const rx = outer ? 68 : 42;
        const ry = outer ? 28 : 17;
        drawMiniBibCard(
          cx + Math.cos(a) * rx,
          (cy - 2) + Math.sin(a) * ry,
          outer ? 0.72 : 0.6,
          Math.cos(a) * 0.18,
          outer ? '#F5B942' : '#10A97D'
        );
      }
      break;
    }

    case 'meteor-shower': {
      drawMiniBox();
      for (let i = 0; i < 7; i++) {
        const p = ((timeSec * 0.65 + i * 0.15) % 1);
        const x = (i * 29) % width - 25 + p * 95;
        const y = -10 + p * (height + 18);
        ctx.strokeStyle = 'rgba(253, 230, 138, 0.55)';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(x - 22, y - 14);
        ctx.lineTo(x, y);
        ctx.stroke();
        drawMiniBibCard(x, y, 0.66, 0.28, '#60A5FA', Math.sin(p * Math.PI));
      }
      break;
    }

    case 'neon-pulse-arena': {
      const beat = 0.5 + 0.5 * Math.sin(timeSec * Math.PI * 4);
      ctx.strokeStyle = `rgba(0, 240, 255, ${0.3 + beat * 0.35})`;
      ctx.lineWidth = 1.8;
      ctx.beginPath();
      ctx.ellipse(cx, cy, 56 + beat * 8, 22 + beat * 4, 0, 0, Math.PI * 2);
      ctx.stroke();
      drawMiniBox();
      for (let i = 0; i < 8; i++) {
        const a = timeSec * 1.8 + (i / 8) * Math.PI * 2;
        const rx = 56 + beat * 8;
        const ry = 22 + beat * 4;
        drawMiniBibCard(
          cx + Math.cos(a) * rx,
          cy + Math.sin(a) * ry,
          0.66 + beat * 0.12,
          Math.sin(a) * 0.2,
          i % 2 === 0 ? '#00F0FF' : '#EC4899'
        );
      }
      break;
    }

    case 'golden-celebration': {
      const g = ctx.createRadialGradient(cx, cy - 2, 4, cx, cy - 2, 68);
      g.addColorStop(0, 'rgba(245, 185, 66, 0.34)');
      g.addColorStop(1, 'rgba(245, 185, 66, 0)');
      ctx.fillStyle = g;
      ctx.fillRect(0, 0, width, height);
      drawMiniBox();
      for (let i = 0; i < 8; i++) {
        const t = timeSec * 1.45 + (i / 8) * Math.PI * 2;
        const x = cx + Math.sin(t) * 66;
        const y = (cy - 4) + Math.sin(t * 2) * 22;
        drawMiniBibCard(x, y, 0.7, Math.cos(t * 2) * 0.16, '#F5B942');
      }
      break;
    }

    case 'bib-card-explosion': {
      // 4-second looping miniature story:
      // 0.0..0.9s: Box closed -> opens with golden rays
      // 0.9..1.9s: Bib cards rise out of the open box while box remains visible underneath
      // 1.9..2.3s: Box dissolves into golden particles
      // 2.3..4.0s: Cards explode outward across the entire thumbnail with shockwaves & 3D flips
      const cycle = timeSec % 4.0;
      if (cycle < 2.2) {
        const boxAlpha = cycle < 1.85 ? 1 : Math.max(0, 1 - (cycle - 1.85) / 0.35);
        ctx.save();
        ctx.globalAlpha = boxAlpha;
        drawMiniBox();
        if (cycle >= 0.45) {
          // Lifted open lid
          ctx.fillStyle = '#0068B5';
          ctx.strokeStyle = '#F5B942';
          ctx.lineWidth = 1.2;
          ctx.beginPath();
          ctx.roundRect(cx - 15, cy - 12, 30, 6, 2);
          ctx.fill();
          ctx.stroke();
        }
        ctx.restore();
      }

      if (cycle >= 0.85 && cycle < 2.25) {
        // Rising cards above box
        const riseP = clamp01((cycle - 0.85) / 1.15);
        for (let i = 0; i < 7; i++) {
          const cardP = clamp01((riseP - i * 0.08) / 0.65);
          if (cardP <= 0) continue;
          const swirlX = cx + Math.sin(timeSec * 3.5 + i * 1.2) * (6 + cardP * 22);
          const swirlY = (cy + 4) - cardP * (18 + (i % 3) * 9);
          drawMiniBibCard(swirlX, swirlY, 0.45 + cardP * 0.25, Math.sin(i + timeSec * 2) * 0.22, i % 2 === 0 ? '#0068B5' : '#10A97D');
        }
      } else if (cycle >= 2.25) {
        // Explosive 360° burst after box is gone
        const blastP = clamp01((cycle - 2.25) / 1.75);
        const shockR = Math.max(1, easeOutCubic(blastP) * 92);
        ctx.strokeStyle = `rgba(249, 115, 22, ${(1 - blastP) * 0.75})`;
        ctx.lineWidth = 1.8;
        ctx.beginPath();
        ctx.arc(cx, cy - 8, shockR, 0, Math.PI * 2);
        ctx.stroke();

        for (let i = 0; i < 12; i++) {
          const ang = i * 2.39996 + 0.3;
          const dist = easeOutCubic(blastP) * (28 + (i % 4) * 22);
          const x = cx + Math.cos(ang) * dist;
          const y = (cy - 8) + Math.sin(ang) * dist * 0.62;
          const scale = (i % 3 === 0 ? 0.88 : 0.54) * (1 - blastP * 0.15);
          drawMiniBibCard(
            x,
            y,
            scale,
            ang + blastP * 2.8,
            i % 2 === 0 ? '#F97316' : '#38BDF8',
            1 - Math.max(0, (blastP - 0.78) / 0.22)
          );
        }
      }
      break;
    }
  }
}
