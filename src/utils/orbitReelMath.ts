import type { DigitRevealDirection, DrawAnimationSettings } from '@/types';
import { sanitizeAnimationSettings } from '@/constants/animationSettings';

export const STAGE_WIDTH = 1920;
export const STAGE_HEIGHT = 1080;
export const STAGE_LOGICAL_WIDTH = 1920;
export const STAGE_LOGICAL_HEIGHT = 920;
export const STAGE_CENTER_X = 960;
export const STAGE_CENTER_Y = 488;
export const ORBIT_ANCHOR_Y = 488;

export type Point2D = [number, number];

export interface BoxOpeningQuad {
  left: Point2D;
  back: Point2D;
  right: Point2D;
  front: Point2D;
}

export const BOX_OPENED_IMAGE_SIZE = {
  width: 698,
  height: 564,
} as const;

export const BOX_LID_IMAGE_SIZE = {
  width: 821,
  height: 671,
} as const;

/**
 * Exact normalized pixel measurements from `public/assets/gift-box/Box_Bottom_Open.png` (698x564)
 * and `public/assets/gift-box/Box_Lid_Open.png` (821x671):
 * - Left cavity corner:  (26, 102)
 * - Back cavity corner:  (360, 34)
 * - Right cavity corner: (678, 86)
 * - Front V-rim apex:    (366, 180)
 * - Lid opaque Y span (`Box_Lid_Open.png`): 145..541 / 671
 */
export const BOX_OPENED_NORMALIZED_CAVITY = {
  left: [26 / 698, 102 / 564] as const,
  back: [360 / 698, 34 / 564] as const,
  right: [678 / 698, 86 / 564] as const,
  front: [366 / 698, 180 / 564] as const,
  anchor: [357.5 / 698, 100.5 / 564] as const,
  throatInside: [358 / 698, 250 / 564] as const,
  lidOpaqueTopNormY: 145 / 671,
  lidOpaqueBottomNormY: 541 / 671,
  frontWallMask: [
    [10 / 698, 98 / 564] as const,
    [366 / 698, 180 / 564] as const,
    [690 / 698, 82 / 564] as const,
    [692 / 698, 455 / 564] as const,
    [368 / 698, 554 / 564] as const,
    [8 / 698, 465 / 564] as const,
  ] as const,
} as const;

export interface DomRectLike {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface BoxApertureGeometry {
  centerX: number;
  centerY: number;
  radiusX: number;
  radiusY: number;
  backRimY: number;
  frontRimY: number;
  throatY: number;
  anchor: Point2D;
  throatInside: Point2D;
  openingQuad: BoxOpeningQuad;
  frontWallMask: Point2D[];
  lidBottomY: number;
  boxBounds: DomRectLike;
}

/**
 * Computes the calibrated box cavity opening quadrilateral, centroid anchor,
 * and front wall occlusion polygon in canvas logical coordinates from DOM bounding boxes.
 */
export function computeBoxOpeningGeometryFromRects(
  boxRect: DomRectLike,
  canvasRect: DomRectLike,
  logicalWidth: number = STAGE_LOGICAL_WIDTH,
  logicalHeight: number = STAGE_LOGICAL_HEIGHT,
  lidRect?: DomRectLike | null
): BoxApertureGeometry {
  const safeCanvasW = Math.max(1, canvasRect.width);
  const safeCanvasH = Math.max(1, canvasRect.height);
  const toLogX = (px: number) => ((px - canvasRect.left) / safeCanvasW) * logicalWidth;
  const toLogY = (py: number) => ((py - canvasRect.top) / safeCanvasH) * logicalHeight;

  const bx = toLogX(boxRect.left);
  const by = toLogY(boxRect.top);
  const bw = (boxRect.width / safeCanvasW) * logicalWidth;
  const bh = (boxRect.height / safeCanvasH) * logicalHeight;

  const containScale = Math.min(
    bw / BOX_OPENED_IMAGE_SIZE.width,
    bh / BOX_OPENED_IMAGE_SIZE.height
  );
  const renderedW = BOX_OPENED_IMAGE_SIZE.width * containScale;
  const renderedH = BOX_OPENED_IMAGE_SIZE.height * containScale;
  const imgLeft = bx + (bw - renderedW) * 0.5;
  const imgTop = by + (bh - renderedH) * 0.5;

  const mapNorm = ([nx, ny]: readonly [number, number]): Point2D => [
    imgLeft + nx * renderedW,
    imgTop + ny * renderedH,
  ];

  const left = mapNorm(BOX_OPENED_NORMALIZED_CAVITY.left);
  const back = mapNorm(BOX_OPENED_NORMALIZED_CAVITY.back);
  const right = mapNorm(BOX_OPENED_NORMALIZED_CAVITY.right);
  const front = mapNorm(BOX_OPENED_NORMALIZED_CAVITY.front);
  const anchor = mapNorm(BOX_OPENED_NORMALIZED_CAVITY.anchor);
  const throatInside = mapNorm(BOX_OPENED_NORMALIZED_CAVITY.throatInside);
  const frontWallMask = BOX_OPENED_NORMALIZED_CAVITY.frontWallMask.map(mapNorm);

  let lidBottomY =
    imgTop -
    renderedH * 1.117 +
    BOX_OPENED_NORMALIZED_CAVITY.lidOpaqueBottomNormY * (renderedH * (671 / 564));
  if (lidRect && lidRect.width > 0 && lidRect.height > 0) {
    const lby = toLogY(lidRect.top);
    const lbw = (lidRect.width / safeCanvasW) * logicalWidth;
    const lbh = (lidRect.height / safeCanvasH) * logicalHeight;
    const lidScale = Math.min(
      lbw / BOX_LID_IMAGE_SIZE.width,
      lbh / BOX_LID_IMAGE_SIZE.height
    );
    const lidRenderedH = BOX_LID_IMAGE_SIZE.height * lidScale;
    const lidImgTop = lby + (lbh - lidRenderedH) * 0.5;
    lidBottomY =
      lidImgTop + BOX_OPENED_NORMALIZED_CAVITY.lidOpaqueBottomNormY * lidRenderedH;
  }

  return {
    centerX: anchor[0],
    centerY: anchor[1],
    radiusX: (right[0] - left[0]) * 0.5,
    radiusY: (front[1] - back[1]) * 0.5,
    backRimY: back[1],
    frontRimY: front[1],
    throatY: throatInside[1],
    anchor,
    throatInside,
    openingQuad: { left, back, right, front },
    frontWallMask,
    lidBottomY,
    boxBounds: { left: bx, top: by, width: bw, height: bh },
  };
}

/**
 * Returns the calibrated box opening geometry matching `bca-stage.css` `.gdm-draw-box`
 * inside the 1920x920 `.scene-area` (accounting for `.gdm-stage-group` scale(1.06) origin 50% 90%).
 */
export function createCanonicalBoxApertureGeometry(
  isGrandPrize: boolean = false,
  logicalWidth: number = STAGE_LOGICAL_WIDTH,
  logicalHeight: number = STAGE_LOGICAL_HEIGHT
): BoxApertureGeometry {
  const stageScale = 1.06;
  const rawW = isGrandPrize ? 460 : 420;
  const rawH = isGrandPrize ? 372 : 339;
  const rawTop = isGrandPrize ? 268 : 292;
  const bw = rawW * stageScale;
  const bh = rawH * stageScale;
  const left = 960 - bw * 0.5;
  const top = 832 + (rawTop - 684) * stageScale;
  return computeBoxOpeningGeometryFromRects(
    { left, top, width: bw, height: bh },
    { left: 0, top: 0, width: logicalWidth, height: logicalHeight },
    logicalWidth,
    logicalHeight,
    {
      left: left - bw * 0.0086,
      top: top - bh * 1.117,
      width: bw * (821 / 698),
      height: bh * (671 / 564),
    }
  );
}

export const GRAND_BOX_APERTURE_GEOMETRY: BoxApertureGeometry =
  createCanonicalBoxApertureGeometry(true);
export const STANDARD_BOX_APERTURE_GEOMETRY: BoxApertureGeometry =
  createCanonicalBoxApertureGeometry(false);

export const BOX_CENTER_X = 960;
export const APERTURE_CENTER_X = GRAND_BOX_APERTURE_GEOMETRY.centerX;
export const APERTURE_CENTER_Y = GRAND_BOX_APERTURE_GEOMETRY.centerY;
export const APERTURE_RADIUS_X = GRAND_BOX_APERTURE_GEOMETRY.radiusX;
export const APERTURE_RADIUS_Y = GRAND_BOX_APERTURE_GEOMETRY.radiusY;
export const APERTURE_BACK_RIM_Y = GRAND_BOX_APERTURE_GEOMETRY.backRimY;
export const APERTURE_FRONT_RIM_Y = GRAND_BOX_APERTURE_GEOMETRY.frontRimY;
export const APERTURE_THROAT_Y = GRAND_BOX_APERTURE_GEOMETRY.throatY;

/** Backward-compatible aliases */
export const BOX_TOP_OPENING_Y = APERTURE_CENTER_Y;
export const BOX_THROAT_Y = APERTURE_THROAT_Y;

export const BOX_APERTURE_GEOMETRY: BoxApertureGeometry = GRAND_BOX_APERTURE_GEOMETRY;

/**
 * 3D Perspective camera focal length for projecting orbital cards in 3D space.
 */
export const ORBIT_PERSPECTIVE_FOCAL_LENGTH = 1150;

const GOLDEN_ANGLE_RAD = Math.PI * (3 - Math.sqrt(5)); // ~2.399963229728653 rad (137.508 deg)

export interface OrbitCardConfig {
  id: number;
  participantId: string;
  bib: string;
  bibNumber: string;
  category: string;
  spriteIndex: number;
  /** Initial orbital azimuth angle in radians */
  angle: number;
  /** Alias for backward compatibility */
  baseAngle: number;
  /** Horizontal orbital radius multiplier (0.72..1.24) */
  radiusX: number;
  /** Vertical orbital radius multiplier (0.48..0.88) */
  radiusY: number;
  /** Alias for average radius factor */
  radiusFactor: number;
  /** Individual 3D depth offset in camera Z space (-140..+140 px) */
  depthOffset: number;
  /** Individual vertical elevation offset (-170..+170 px) preventing horizontal midline pile-ups */
  verticalOffset: number;
  /** 3D orbital plane inclination (-0.48..+0.48 rad) so cards travel on tilted 3D planes */
  orbitInclinationRad: number;
  /** Per-card orbital major-axis rotation in screen space (-0.32..+0.32 rad) */
  orbitAzimuthRad: number;
  /** Modest clockwise/counterclockwise card tilt in radians (-0.21..+0.21 rad, ~±12 deg) */
  rotation: number;
  /** Alias for backward compatibility */
  baseTiltRad: number;
  /** Subtle dynamic tilt oscillation amplitude (radians) */
  rotationAmplitude: number;
  /** Individual card scale (0.78..1.08) */
  scale: number;
  /** Alias for backward compatibility */
  baseScale: number;
  /** Individual angular velocity multiplier (0.85..1.18) */
  speedMultiplier: number;
  /** Alias for backward compatibility */
  speedFactor: number;
  /** Individual oscillation phase offset (0..2π) */
  phaseOffset: number;
  /** Radial breathing oscillation amplitude (px) */
  radialOscillation: number;
  /** Vertical floating oscillation amplitude (px) */
  verticalFloatAmp: number;
  /** Base card opacity (0.78..1.0) */
  opacity: number;
  /** Entrance fade delay (0..0.45s) */
  entranceDelay: number;
  /** Staggered convergence timing into the gift box throat (0..1) */
  intakeStagger: number;
  /** Depth band index (0 = inner, 1 = mid, 2 = outer) */
  ringIndex: number;
  /** 3D orbital lane index (0 = upper sky, 1 = left wing, 2 = right wing, 3 = lower ground, 4 = background, 5 = foreground) */
  lane?: number;
  /** Total count of cards in the pool for adaptive scale normalization */
  totalCount?: number;
}

/**
 * Dual-Stream Marathon Bib Card for Cinematic Inward Flight Animation:
 * Continuous streams from outer left and outer right arching into the open top of the central Gift Box.
 */
export interface DualStreamCard {
  id: number;
  stream: 'left' | 'right';
  lane: number;
  bib: string;
  category: string;
  spriteIdx: number;
  spawnTimeSec: number;
  flightDurationSec: number;
  p0: [number, number]; // Outer start position [x, y]
  p1: [number, number]; // High arch apex [x, y]
  p2: [number, number]; // Approach / alignment guide [x, y]
  p3: [number, number]; // Directly above real top opening [x, y]
  p4: [number, number]; // Deep inside cavity throat below front V-rim [x, y]
  anchorOrigin: [number, number]; // Calibrated opening anchor when trajectory was built
  startScale: number;
  targetScale: number;
  baseTiltRad: number;
  tiltJitter: number;
}

export type OrbitBibDescriptor = OrbitCardConfig;

export interface OrbitPhaseKinematics {
  phase: 'orbit' | 'convergence' | 'sealed';
  elapsedSec: number;
  emergenceProgress: number;
  orbitProgress: number;
  convergenceProgress: number;
  sealedProgress: number;
  angularDisplacementRad: number;
  instantaneousAngularVel: number;
}

export type IntakeOcclusionState =
  | 'approach'
  | 'behind-lid'
  | 'aligning'
  | 'cavity-descent'
  | 'inside-occluded';

export interface OrbitCardTransform {
  x: number;
  y: number;
  z3d: number;
  scale: number;
  rotationRad: number;
  alpha: number;
  /** Depth normalized in [-1.5, +1.5]: < 0 is behind the Gift Box, >= 0 is in front */
  depthZ: number;
  isBehindBox: boolean;
  /** When true on frontCanvas, clips pixels crossing inside `frontWallMask` so front rim/wall occludes the card */
  clipToBoxInterior?: boolean;
  occlusionState?: IntakeOcclusionState;
  /** Optional 3D horizontal foreshortening (|cos(rotateY)|) in [0.06, 1] for 3D card flipping */
  flipScaleX?: number;
  /** Optional 3D vertical foreshortening (|cos(rotateX)|) in [0.45, 1] for 3D card pitch tumble */
  flipScaleY?: number;
  /** When true (rotateY has flipped to back face), renders the official marathon card back sprite */
  showCardBack?: boolean;
  /** Optional directional velocity vector [vx, vy] for motion trail streaks during explosion */
  trailVec?: [number, number];
}

export interface AdjacentBibNeighbors {
  previousBib: string;
  activeBib: string;
  nextBib: string;
}

export interface StaticThreeCardSlotItem {
  role: 'previous' | 'active' | 'next';
  slotOffset: -1 | 0 | 1;
  bib: string;
  category: string;
  label: string;
  yOffsetPx: number;
  zOffsetPx: number;
  scale: number;
  opacity: number;
  isStatic: true;
}

export interface StaticThreeCardStackPlan {
  neighbors: AdjacentBibNeighbors;
  cardHeightPx: number;
  stridePx: number;
  cards: [StaticThreeCardSlotItem, StaticThreeCardSlotItem, StaticThreeCardSlotItem];
}

export interface VerticalReelCardEntry {
  slotIndex: number;
  bib: string;
  category: string;
  role: 'filler' | 'previous' | 'active' | 'next';
}

export interface VerticalReelPlan {
  entries: VerticalReelCardEntry[];
  landingSlotIndex: number;
  cardHeightPx: number;
  cardGapPx: number;
  stridePx: number;
  accelSec: number;
  cruiseSec: number;
  decelSec: number;
  totalSpinSec: number;
  neighbors: AdjacentBibNeighbors;
}

export interface VerticalReelSample {
  phase: 'accelerating' | 'cruising' | 'decelerating' | 'locked';
  elapsedSec: number;
  progress: number;
  slotPosition: number;
  pixelOffset: number;
  velocityPxPerSec: number;
  normalizedSpeed: number;
}

export interface DigitColumnPlan {
  columnIndex: number;
  revealOrderIndex: number;
  targetChar: string;
  stripChars: string[];
  targetStripIndex: number;
  spinStartTimeSec: number;
  focusStartTimeSec: number;
  lockTimeSec: number;
  lockDurationSec: number;
}

export interface DigitRevealPlan {
  bib: string;
  direction: DigitRevealDirection;
  columns: DigitColumnPlan[];
  totalRevealSec: number;
}

export interface DigitColumnSample {
  columnIndex: number;
  phase: 'waiting' | 'spinning' | 'decelerating' | 'locked';
  stripPosition: number;
  currentChar: string;
  isLocked: boolean;
  isActive: boolean;
  isFocusing: boolean;
  isWaiting: boolean;
  lockPulseProgress: number;
}

const DEFAULT_CATEGORIES = [
  '42K FULL MARATHON',
  '21K HALF MARATHON',
  '10K RUN',
  '5K FUN RUN',
] as const;

/**
 * Deterministic low-discrepancy radical inverse (Halton sequence in base `b`).
 * Guarantees organic, non-periodic spatial distribution without `Math.random()`.
 */
function halton(index: number, base: number): number {
  let result = 0;
  let f = 1 / base;
  let i = index + 1;
  while (i > 0) {
    result += f * (i % base);
    i = Math.floor(i / base);
    f /= base;
  }
  return result;
}

/**
 * Resolves the bounded visual card count for the 3D orbital field based on
 * `orbitalBibDensity` preset and `bibCardDensity`:
 * - `performance`: 72 cards
 * - `balanced`: 96 cards (default)
 * - `high`: 144 cards
 * - `ultra`: 180 cards
 * - `maximum`: 240 cards
 * There is NO hardcoded 72-card cap.
 */
export function resolveVisualOrbitCardCount(
  rawSettings?: Partial<DrawAnimationSettings> | null,
  availablePoolCount?: number
): number {
  const densityPreset = rawSettings?.orbitalBibDensity;
  if (densityPreset === 'performance') {
    const target = 72;
    return typeof availablePoolCount === 'number' && availablePoolCount > 0
      ? Math.min(target, availablePoolCount)
      : target;
  }
  if (densityPreset === 'balanced') {
    const target = 96;
    return typeof availablePoolCount === 'number' && availablePoolCount > 0
      ? Math.min(target, availablePoolCount)
      : target;
  }
  if (densityPreset === 'high') {
    const target = 144;
    return typeof availablePoolCount === 'number' && availablePoolCount > 0
      ? Math.min(target, availablePoolCount)
      : target;
  }
  if (densityPreset === 'ultra') {
    const target = 180;
    return typeof availablePoolCount === 'number' && availablePoolCount > 0
      ? Math.min(target, availablePoolCount)
      : target;
  }
  if (densityPreset === 'maximum') {
    const target = 240;
    return typeof availablePoolCount === 'number' && availablePoolCount > 0
      ? Math.min(target, availablePoolCount)
      : target;
  }

  const quality = rawSettings?.renderingQuality ?? 'balanced';
  const requestedDensity =
    typeof rawSettings?.bibCardDensity === 'number' && Number.isFinite(rawSettings.bibCardDensity)
      ? rawSettings.bibCardDensity
      : 28;

  // If density is configured in high-density spectrum (> 72), scale up to 240
  if (requestedDensity > 72) {
    const boundedHigh = Math.max(72, Math.min(240, Math.round(requestedDensity)));
    if (typeof availablePoolCount === 'number' && availablePoolCount > 0) {
      return Math.min(boundedHigh, availablePoolCount);
    }
    return boundedHigh;
  }

  // Standard quality-bounded mode [12..18], [20..28], [28..36]
  let minCards = 20;
  let maxCards = 28;
  if (quality === 'performance') {
    minCards = 12;
    maxCards = 18;
  } else if (quality === 'high') {
    minCards = 28;
    maxCards = 36;
  }

  const normalized = Math.max(0, Math.min(1, (requestedDensity - 16) / (72 - 16)));
  const mapped = Math.round(minCards + normalized * (maxCards - minCards));
  const bounded = Math.max(minCards, Math.min(maxCards, mapped));

  if (typeof availablePoolCount === 'number' && availablePoolCount > 0) {
    return Math.max(Math.min(minCards, availablePoolCount), Math.min(bounded, availablePoolCount));
  }
  return bounded;
}

/**
 * Builds a deterministic, organically distributed 3D orbital pool of marathon bib cards.
 * Uses a 6-Lane Multi-Shell 3D Geometry:
 * - Lane 0: Upper Sky Field (elevated upward -220..-120px filling top screen)
 * - Lane 1: Left Wing Depth Spiral (inclined +25 deg, spans left flank)
 * - Lane 2: Right Wing Depth Spiral (inclined -25 deg, spans right flank)
 * - Lane 3: Lower Ground Float Arc (spaced horizontally, prevents bottom piling)
 * - Lane 4: Deep Background Shell (negative Z, passes behind box on backCanvas)
 * - Lane 5: Foreground Dynamic Volume (positive Z, passes in front of box on frontCanvas)
 *
 * Golden-Angle azimuth spacing + multi-base Halton sequences guarantee an organic,
 * non-symmetrical field that populates the full 3D space with zero bottom-heavy piling.
 */
export function createOrbitCardPool(
  count: number,
  sampleBibs: string[],
  spriteBucketCount: number = 96
): OrbitCardConfig[] {
  const safeCount = Math.max(16, Math.min(240, Math.round(count || 96)));
  const safeBuckets = Math.max(4, Math.min(240, spriteBucketCount));

  // Deduplicate incoming sample bibs while preserving leading zeros
  const uniqueSampleBibs: string[] = [];
  const seenBibs = new Set<string>();
  for (const raw of sampleBibs) {
    const cleaned = String(raw ?? '').trim();
    if (cleaned.length > 0 && !seenBibs.has(cleaned)) {
      seenBibs.add(cleaned);
      uniqueSampleBibs.push(cleaned);
    }
  }

  const cards: OrbitCardConfig[] = [];

  for (let i = 0; i < safeCount; i++) {
    const h2 = halton(i, 2);
    const h3 = halton(i, 3);
    const h5 = halton(i, 5);
    const h7 = halton(i, 7);
    const h11 = halton(i, 11);
    const h13 = halton(i, 13);
    const h17 = halton(i, 17);

    // Ensure every card in the active orbit represents a unique participant ID & bib
    let bib: string;
    if (i < uniqueSampleBibs.length) {
      bib = uniqueSampleBibs[i];
    } else {
      let candidateNum = ((i * 137 + 101) % 999) + 1;
      let candidateBib = String(candidateNum).padStart(6, '0');
      while (seenBibs.has(candidateBib)) {
        candidateNum = (candidateNum % 999) + 1;
        candidateBib = String(candidateNum).padStart(6, '0');
      }
      seenBibs.add(candidateBib);
      bib = candidateBib;
    }

    const participantId = `orbit-runner-${i + 1}-${bib}`;

    // 6-Lane Multi-Shell 3D Geometry
    const lane = i % 6;
    const ringIndex = lane % 3;

    // Golden-angle azimuth + multi-base Halton offsets
    const baseAngle =
      (i * GOLDEN_ANGLE_RAD + (h2 - 0.5) * 0.35 + lane * 1.047) % (Math.PI * 2);

    let radiusX = 1.0;
    let radiusY = 0.85;
    let verticalOffset = 0;
    let depthOffset = 0;
    let orbitInclinationRad = 0;
    let orbitAzimuthRad = (h5 - 0.5) * 0.35;
    let baseScale = 0.95;

    if (lane === 0) {
      // Upper Sky Field: fills upper screen space (Y in [80, 280])
      radiusX = 1.08 + (h3 - 0.5) * 0.28;
      radiusY = 0.88 + (h5 - 0.5) * 0.22;
      verticalOffset = -220 + (h11 - 0.5) * 80;
      depthOffset = (h7 - 0.5) * 160;
      orbitInclinationRad = (i % 2 === 0 ? 1 : -1) * (0.12 + h13 * 0.18);
      baseScale = 0.85 + h7 * 0.20;
    } else if (lane === 1) {
      // Left Wing Volume: spans left flank with diagonal crossing
      radiusX = 0.98 + (h3 - 0.5) * 0.22;
      radiusY = 0.82 + (h5 - 0.5) * 0.20;
      verticalOffset = ((i % 5) - 2) * 58 + (h11 - 0.5) * 45;
      depthOffset = (h7 - 0.5) * 200;
      orbitInclinationRad = 0.32 + h13 * 0.20;
      orbitAzimuthRad = -0.35 + (h5 - 0.5) * 0.20;
      baseScale = 0.88 + h7 * 0.22;
    } else if (lane === 2) {
      // Right Wing Volume: spans right flank with diagonal crossing
      radiusX = 0.98 + (h3 - 0.5) * 0.22;
      radiusY = 0.82 + (h5 - 0.5) * 0.20;
      verticalOffset = ((i % 5) - 2) * 58 + (h11 - 0.5) * 45;
      depthOffset = (h7 - 0.5) * 200;
      orbitInclinationRad = -0.32 - h13 * 0.20;
      orbitAzimuthRad = 0.35 + (h5 - 0.5) * 0.20;
      baseScale = 0.88 + h7 * 0.22;
    } else if (lane === 3) {
      // Lower Ground Float Arc: spaced horizontally, prevents single-pile accumulation
      radiusX = 1.16 + (h3 - 0.5) * 0.30;
      radiusY = 0.74 + (h5 - 0.5) * 0.18;
      verticalOffset = 180 + (h11 - 0.5) * 75;
      depthOffset = (h7 - 0.5) * 180;
      orbitInclinationRad = (i % 2 === 0 ? 1 : -1) * 0.14;
      baseScale = 0.86 + h7 * 0.22;
    } else if (lane === 4) {
      // Deep Background Shell: negative depth behind box on backCanvas
      radiusX = 1.02 + (h3 - 0.5) * 0.25;
      radiusY = 0.84 + (h5 - 0.5) * 0.24;
      verticalOffset = -80 + ((i % 7) - 3) * 52;
      depthOffset = -220 - h7 * 130;
      orbitInclinationRad = (i % 2 === 0 ? 1 : -1) * (0.20 + h13 * 0.22);
      baseScale = 0.68 + h7 * 0.16;
    } else {
      // Foreground Dynamic Volume: positive depth in front of box on frontCanvas
      radiusX = 1.05 + (h3 - 0.5) * 0.24;
      radiusY = 0.80 + (h5 - 0.5) * 0.22;
      verticalOffset = -40 + ((i % 5) - 2) * 65;
      depthOffset = 150 + h7 * 120;
      orbitInclinationRad = (i % 2 === 0 ? 1 : -1) * (0.18 + h13 * 0.20);
      baseScale = 1.02 + h7 * 0.16;
    }

    const radiusFactor = (radiusX + radiusY) * 0.5;

    // Readable card rotation (-14 deg to +14 deg) so numbers are crisp and readable
    const rotation = ((h2 - 0.5) * 24 * Math.PI) / 180;
    const rotationAmplitude = ((2.0 + h3 * 4.0) * Math.PI) / 180;

    // Speed multiplier (0.84..1.18) & organic float amplitudes
    const speedMultiplier = 0.84 + h17 * 0.32;
    const phaseOffset = h11 * Math.PI * 2;
    const radialOscillation = 12 + h5 * 24;
    const verticalFloatAmp = 10 + h13 * 22;
    const opacity = 0.84 + h2 * 0.16;
    const entranceDelay = h7 * 0.35;
    const intakeStagger = (i / safeCount) * 0.65 + h3 * 0.15;

    cards.push({
      id: i,
      participantId,
      bib,
      bibNumber: bib,
      category: DEFAULT_CATEGORIES[i % DEFAULT_CATEGORIES.length],
      spriteIndex: i % safeBuckets,
      angle: baseAngle,
      baseAngle,
      radiusX,
      radiusY,
      radiusFactor,
      depthOffset,
      verticalOffset,
      orbitInclinationRad,
      orbitAzimuthRad,
      rotation,
      baseTiltRad: rotation,
      rotationAmplitude,
      scale: baseScale,
      baseScale,
      speedMultiplier,
      speedFactor: speedMultiplier,
      phaseOffset,
      radialOscillation,
      verticalFloatAmp,
      opacity,
      entranceDelay,
      intakeStagger: Math.min(0.85, intakeStagger),
      ringIndex,
      lane,
      totalCount: safeCount,
    });
  }

  return cards;
}

/**
 * Builds a deterministic pool of marathon bib cards for the dual-stream inward flight animation.
 * Emits continuous, organically staggered streams of bib cards from both the outer left and outer right sides,
 * arching high into the air and plunging through the open top aperture of the central Gift Box.
 */
export function createDualStreamCardPool(
  count: number,
  sampleBibs: string[],
  spriteBucketCount: number = 32,
  totalIntakeSec: number = 3.8,
  boxGeometry: BoxApertureGeometry = GRAND_BOX_APERTURE_GEOMETRY,
  orbitSpeedMultiplier: number = 1
): DualStreamCard[] {
  const safeCount = Math.max(24, Math.min(240, Math.round(count || 48)));
  const speedMul = Math.max(0.35, Math.min(2.5, Number.isFinite(orbitSpeedMultiplier) ? orbitSpeedMultiplier : 1));
  const uniqueBibs: string[] = [];
  const seen = new Set<string>();
  for (const raw of sampleBibs) {
    const c = String(raw ?? '').trim();
    if (c.length > 0 && !seen.has(c)) {
      seen.add(c);
      uniqueBibs.push(c);
    }
  }

  // Ensure every single card finishes entering the cavity cleanly BEFORE lid closing (empty-box buffer >= 0.42s)
  const intakeFinishTarget = Math.max(1.0, totalIntakeSec - 0.42);
  const maxFlightDur = Math.min(1.42 / Math.sqrt(speedMul), Math.max(0.45, intakeFinishTarget * 0.45));
  const emissionStart = 0.08;
  const emissionEnd = Math.max(emissionStart + 0.3, intakeFinishTarget - maxFlightDur);
  const emissionSpan = emissionEnd - emissionStart;
  const step = emissionSpan / safeCount;

  const anchorX = boxGeometry.anchor[0];
  const anchorY = boxGeometry.anchor[1];
  const cavityW = Math.max(
    140,
    boxGeometry.openingQuad.right[0] - boxGeometry.openingQuad.left[0]
  );
  const slotMaxSpread = Math.min(24, cavityW * 0.11);
  const alignY = boxGeometry.backRimY - 22;
  const lidBottomY = boxGeometry.lidBottomY;
  const throatY = boxGeometry.throatInside[1];

  const cards: DualStreamCard[] = [];

  for (let i = 0; i < safeCount; i++) {
    const stream: 'left' | 'right' = i % 2 === 0 ? 'left' : 'right';
    const sideSign = stream === 'left' ? -1 : 1;
    const lane = Math.floor(i / 2) % 5; // 5 distinct flight lanes per side
    const h2 = halton(i, 2);
    const h3 = halton(i, 3);
    const h5 = halton(i, 5);

    const rawSpawn = emissionStart + i * step + (h2 - 0.5) * step * 0.36;
    const spawnTimeSec = Math.max(0.05, Math.min(emissionEnd, rawSpawn));
    const maxRemaining = Math.max(0.45, intakeFinishTarget - spawnTimeSec);
    const nominalFlight = (1.24 + h3 * 0.16) / Math.pow(speedMul, 0.72);
    const flightDurationSec = Math.max(0.42, Math.min(nominalFlight, maxRemaining));

    const bib =
      uniqueBibs.length > 0
        ? uniqueBibs[i % uniqueBibs.length]
        : String(i + 1).padStart(6, '0');
    const category = DEFAULT_CATEGORIES[i % DEFAULT_CATEGORIES.length];
    const spriteIdx = i % Math.max(1, spriteBucketCount);

    const tiltJitter = (h5 - 0.5) * 0.14;
    const slotNormalized = Math.max(-1, Math.min(1, (h2 - 0.5) * 2));

    // Outer start p0 -> graceful arch p1 -> vertical funnel guide p2 -> aligned above cavity p3 -> plunge into p4
    const startX =
      sideSign < 0
        ? -75 + lane * 12 + h2 * 70
        : STAGE_LOGICAL_WIDTH + 75 - lane * 12 - h2 * 70;
    const startY = 215 + lane * 74 + (h3 - 0.5) * 42;

    const apexX = anchorX + sideSign * (450 - lane * 26 + (h2 - 0.5) * 52);
    const apexY = 128 + lane * 46 + (h3 - 0.5) * 32;

    const isHighLane = lane <= 1;
    const openX = anchorX + slotNormalized * slotMaxSpread + sideSign * (2 + h3 * 3);
    const openY = alignY + (h3 - 0.5) * 8;

    // Place p2 near-vertically above p3 so arrival velocity points downward straight into the cavity
    const guideX = isHighLane
      ? openX + sideSign * (28 + h2 * 20)
      : openX + sideSign * (54 + (lane - 2) * 14 + (h2 - 0.5) * 16);
    const guideY = isHighLane
      ? lidBottomY - 42 - lane * 14
      : Math.max(lidBottomY + 42, openY - 62) + (h3 - 0.5) * 14;

    const plungeX = anchorX + (openX - anchorX) * 0.25;
    const plungeY = throatY + (h2 - 0.5) * 8;

    const startScale = 0.92 + h2 * 0.16;
    const targetScale = 0.35 + h3 * 0.04;
    const baseTiltRad = stream === 'left' ? -0.1 : 0.1;

    cards.push({
      id: i,
      stream,
      lane,
      bib,
      category,
      spriteIdx,
      spawnTimeSec,
      flightDurationSec,
      p0: [startX, startY],
      p1: [apexX, apexY],
      p2: [guideX, guideY],
      p3: [openX, openY],
      p4: [plungeX, plungeY],
      anchorOrigin: [anchorX, anchorY],
      startScale,
      targetScale,
      baseTiltRad,
      tiltJitter,
    });
  }

  return cards;
}

/**
 * Samples the 3D position, banking angle, perspective scale, occlusion mask state, and depth
 * for a card flying along its curved trajectory directly into the rectangular cavity of the Gift Box.
 */
export function sampleStreamCardTransform(
  card: DualStreamCard,
  elapsedSec: number,
  boxGeometry: BoxApertureGeometry = GRAND_BOX_APERTURE_GEOMETRY
): OrbitCardTransform | null {
  const dt = elapsedSec - card.spawnTimeSec;
  if (dt < 0) return null; // not launched yet
  if (dt > card.flightDurationSec) return null; // fully inside box and collected

  const u = dt / card.flightDurationSec; // 0..1
  const shiftX = boxGeometry.anchor[0] - card.anchorOrigin[0];
  const shiftY = boxGeometry.anchor[1] - card.anchorOrigin[1];
  const axLive = boxGeometry.anchor[0];
  const lidBottomY = boxGeometry.lidBottomY;
  const frontRimY = boxGeometry.frontRimY;
  const sideSign = card.stream === 'left' ? -1 : 1;

  const U_ALIGN = 0.68;

  if (u < U_ALIGN) {
    // Phase A: Curved approach along cubic Bezier p0 -> p1 -> p2 -> p3
    const p = u / U_ALIGN;
    const invP = 1 - p;
    const invP2 = invP * invP;
    const invP3 = invP2 * invP;
    const p2 = p * p;
    const p3 = p2 * p;

    const [x0, y0] = card.p0;
    const [x1, y1] = card.p1;
    const [x2, y2] = card.p2;
    const [x3, y3] = card.p3;

    const bx = invP3 * x0 + 3 * invP2 * p * x1 + 3 * invP * p2 * x2 + p3 * x3;
    const by = invP3 * y0 + 3 * invP2 * p * y1 + 3 * invP * p2 * y2 + p3 * y3;
    const anchorWeight = p2;
    const x = bx + shiftX * anchorWeight;
    const y = by + shiftY * anchorWeight;

    // Tangent derivatives for smooth aerodynamic banking that levels cleanly before entry
    const dx = 3 * invP2 * (x1 - x0) + 6 * invP * p * (x2 - x1) + 3 * p2 * (x3 - x2);
    const dy = 3 * invP2 * (y1 - y0) + 6 * invP * p * (y2 - y1) + 3 * p2 * (y3 - y2);
    const tangentAngle = Math.atan2(dy, dx);
    const normalizedHeading =
      card.stream === 'left'
        ? tangentAngle
        : tangentAngle > 0
          ? tangentAngle - Math.PI
          : tangentAngle + Math.PI;

    const alignBlend = p > 0.62 ? (p - 0.62) / 0.38 : 0;
    const levelSmooth = alignBlend * alignBlend * (3 - 2 * alignBlend);
    const settleTilt = sideSign * -0.04;
    const flightTilt =
      normalizedHeading * 0.32 + card.tiltJitter * Math.sin(p * Math.PI);
    const rotationRad = flightTilt * (1 - levelSmooth) + settleTilt * levelSmooth;

    const scale = card.startScale * (1 - p) + card.targetScale * p;
    const approxHalfH = 69 * scale;
    const isNearLidX = Math.abs(x - axLive) < 225;
    const passesBehindLid = isNearLidX && y - approxHalfH <= lidBottomY + 10;
    const isBelowLidInGap = y - approxHalfH > lidBottomY + 10;

    if (passesBehindLid) {
      return {
        x,
        y,
        z3d: -130,
        scale,
        rotationRad,
        alpha: 1.0,
        depthZ: -0.65,
        isBehindBox: true,
        clipToBoxInterior: false,
        occlusionState: 'behind-lid',
      };
    }

    const depthZ = isBelowLidInGap && p >= 0.78 ? -0.25 : 0.82 * (1 - p) - 0.1 * p;
    return {
      x,
      y,
      z3d: depthZ * 200,
      scale,
      rotationRad,
      alpha: 1.0, // Zero fade-out in mid-air
      depthZ,
      isBehindBox: false,
      clipToBoxInterior: isBelowLidInGap && p >= 0.72,
      occlusionState: p >= 0.78 ? 'aligning' : 'approach',
    };
  } else {
    // Phase B: Vertical descent directly through boxOpeningAnchor into cavity behind front V-rim
    const q = (u - U_ALIGN) / (1 - U_ALIGN);
    const qEase = q * (0.86 + 0.14 * q);
    const x3 = card.p3[0] + shiftX;
    const y3 = card.p3[1] + shiftY;
    const x4 = card.p4[0] + shiftX;
    const y4 = card.p4[1] + shiftY;

    const x = x3 + (x4 - x3) * qEase;
    const y = y3 + (y4 - y3) * qEase;

    const scale = card.targetScale * (1 - qEase * 0.44);
    const settleTilt = sideSign * -0.04;
    const rotationRad = settleTilt * (1 - qEase);

    const approxHalfH = 69 * scale;
    const insideBehindWall = y - approxHalfH >= frontRimY - 2;
    const alpha = q >= 0.94 ? Math.max(0, (1 - q) / 0.06) : 1.0;

    return {
      x,
      y,
      z3d: -220 - qEase * 120,
      scale,
      rotationRad,
      alpha,
      depthZ: -0.55 - qEase * 0.45,
      isBehindBox: false, // Render on frontCanvas with evenodd frontWallMask so front V-rim slices card cleanly
      clipToBoxInterior: true,
      occlusionState: insideBehindWall ? 'inside-occluded' : 'cavity-descent',
    };
  }
}

export interface DualStreamIntakeStats {
  totalCount: number;
  activeCount: number;
  enteredCount: number;
  isComplete: boolean;
  progress: number;
}

/**
 * Tracks physical intake progress: count of active cards in flight, cards fully inside the box,
 * and whether all scheduled cards have physically crossed the aperture plane.
 */
export function getDualStreamIntakeStats(
  cards: DualStreamCard[],
  elapsedSec: number
): DualStreamIntakeStats {
  let activeCount = 0;
  let enteredCount = 0;
  const totalCount = cards.length;

  for (let i = 0; i < totalCount; i++) {
    const c = cards[i];
    const dt = elapsedSec - c.spawnTimeSec;
    if (dt >= c.flightDurationSec) {
      enteredCount++;
    } else if (dt >= 0) {
      activeCount++;
    }
  }

  const isComplete = totalCount > 0 && enteredCount === totalCount;
  const progress = totalCount > 0 ? enteredCount / totalCount : 1;

  return {
    totalCount,
    activeCount,
    enteredCount,
    isComplete,
    progress,
  };
}

/**
 * Evaluates Scene 01 (Orbit), Scene 02 (Convergence), and Scene 03a (Box Shake/Seal)
 * kinematics as a continuous, smooth C1 function of elapsed time.
 */
export function computeOrbitPhaseKinematics(
  elapsedSec: number,
  rawSettings?: DrawAnimationSettings | null
): OrbitPhaseKinematics {
  const cfg = sanitizeAnimationSettings(rawSettings);
  const t = Math.max(0, elapsedSec);
  const orbitDur = Math.max(1, cfg.orbitDuration);
  const convDur = Math.max(0.5, cfg.convergenceDuration);
  const sealDur = Math.max(0.3, cfg.boxShakeDuration);

  const dirSign = cfg.orbitDirection === 'counterclockwise' ? -1 : 1;
  // Base angular velocity in rad/sec (100% -> ~1.18 rad/s)
  const omega0 = (cfg.orbitSpeed / 100) * 1.18;
  // Smooth acceleration gain across Scene 01 (reaches ~2.1x speed by end of orbit)
  const accelGain = 1.1;

  if (t <= orbitDur) {
    const u = t / orbitDur;
    const uCubic = u * u * u;
    const thetaMag = omega0 * t * (1 + (accelGain / 4) * uCubic);
    const omegaNow = omega0 * (1 + accelGain * uCubic);
    const emergenceProgress = Math.min(1, t / 1.35);

    return {
      phase: 'orbit',
      elapsedSec: t,
      emergenceProgress,
      orbitProgress: u,
      convergenceProgress: 0,
      sealedProgress: 0,
      angularDisplacementRad: dirSign * thetaMag,
      instantaneousAngularVel: dirSign * omegaNow,
    };
  }

  const thetaAtOrbitEnd = omega0 * orbitDur * (1 + accelGain / 4);
  const omegaAtOrbitEnd = omega0 * (1 + accelGain);

  if (t <= orbitDur + convDur) {
    const dt = t - orbitDur;
    const v = Math.min(1, dt / convDur);
    // Vortex swirl intensifies as cards spiral inward toward the Gift Box throat
    const swirlBoost = 0.65;
    const thetaConv = omegaAtOrbitEnd * dt * (1 + (swirlBoost / 2) * v * v);
    const omegaNow = omegaAtOrbitEnd * (1 + swirlBoost * v * v);

    return {
      phase: 'convergence',
      elapsedSec: t,
      emergenceProgress: 1,
      orbitProgress: 1,
      convergenceProgress: v,
      sealedProgress: 0,
      angularDisplacementRad: dirSign * (thetaAtOrbitEnd + thetaConv),
      instantaneousAngularVel: dirSign * omegaNow,
    };
  }

  const thetaAtConvEnd =
    thetaAtOrbitEnd + omegaAtOrbitEnd * convDur * (1 + 0.65 / 2);
  const dtSeal = t - (orbitDur + convDur);
  const w = Math.min(1, dtSeal / sealDur);

  return {
    phase: 'sealed',
    elapsedSec: t,
    emergenceProgress: 1,
    orbitProgress: 1,
    convergenceProgress: 1,
    sealedProgress: w,
    angularDisplacementRad: dirSign * thetaAtConvEnd,
    instantaneousAngularVel: 0,
  };
}

/**
 * Computes the exact 3D-projected screen transform (x, y, z3d, scale, rotationRad, alpha, depthZ)
 * for a single orbiting bib card at the current `OrbitPhaseKinematics` instant.
 *
 * Key 3D geometry features:
 * 1. Second-harmonic Keplerian angle warping (`theta + 0.19 * sin(2 * theta)`) so cards sweep
 *    broadly across the upper and lower arcs instead of lingering at the left/right edges.
 * 2. Tilted 3D orbital planes (`orbitInclinationRad`) + stratified `verticalOffset` so cards
 *    never collapse into two symmetrical horizontal piles.
 * 3. True 3D perspective projection (`focalLength / (focalLength - z3d)`) with foreground and
 *    background depth sorting around the central Gift Box.
 */
export function sampleOrbitCardTransform(
  card: OrbitCardConfig,
  kinematics: OrbitPhaseKinematics,
  scaleFactor: number = 1,
  rawSettings?: DrawAnimationSettings | null
): OrbitCardTransform {
  const cfg = sanitizeAnimationSettings(rawSettings);

  // Staggered convergence per card so cards stream into the Gift Box organically
  const rawConv = kinematics.convergenceProgress;
  let cardConv = 0;
  if (rawConv > 0) {
    if (rawConv >= 1) {
      cardConv = 1;
    } else {
      const span = 1 - card.intakeStagger * 0.45;
      const shifted = Math.max(0, (rawConv - card.intakeStagger * 0.45) / Math.max(0.2, span));
      cardConv = Math.min(1, shifted);
    }
  }

  // Smooth C1 quintic ease-in-out for convergence spiral
  const convEase =
    cardConv <= 0
      ? 0
      : cardConv >= 1
      ? 1
      : cardConv * cardConv * cardConv * (cardConv * (cardConv * 6 - 15) + 10);

  const radiusScale = Math.max(0, 1 - convEase);

  // Base horizontal & vertical orbital semi-axes in 1920x1080 stage coordinates
  const baseRx = cfg.orbitRadius * card.radiusX * radiusScale;
  const baseRy = cfg.orbitRadius * card.radiusY * radiusScale;

  // Individual card phase progression with extra swirl as card spirals into the box
  const extraVortexSpin =
    (cfg.orbitDirection === 'counterclockwise' ? -1 : 1) * convEase * 2.4;
  const rawTheta =
    card.angle +
    kinematics.angularDisplacementRad * card.speedMultiplier +
    extraVortexSpin;

  // Anti-bunching harmonic warp: accelerates traversal through left/right apsides (cos = ±1)
  // and expands dwell across the upper and lower 3D arcs
  const theta = rawTheta + 0.19 * Math.sin(2 * rawTheta + card.orbitAzimuthRad);

  // Radial breathing + vertical floating oscillation for organic weightlessness
  const t = kinematics.elapsedSec;
  const radialBreath =
    Math.sin(t * 1.65 * card.speedMultiplier + card.phaseOffset) *
    card.radialOscillation *
    radiusScale;
  const floatY =
    Math.cos(t * 1.35 + card.phaseOffset * 1.3) *
    card.verticalFloatAmp *
    radiusScale;

  const rx = baseRx + radialBreath;
  const ry = baseRy + radialBreath * 0.55;

  // Unrotated orbital coordinates
  const u = Math.cos(theta) * rx;
  const v = Math.sin(theta) * ry;

  // Apply 3D orbital plane inclination so trajectories cross diagonally in 3D space
  const cosInc = Math.cos(card.orbitInclinationRad);
  const sinInc = Math.sin(card.orbitInclinationRad);
  const xTilted = u * cosInc - v * sinInc;
  const yTilted = u * sinInc + v * cosInc + card.verticalOffset * radiusScale + floatY;

  // 3D depth coordinate: sin(theta) < 0 is behind the Gift Box; sin(theta) >= 0 is in front
  const orbitDepthWave = Math.sin(theta + card.orbitAzimuthRad * 0.35);
  const z3dRaw = orbitDepthWave * 240 + card.depthOffset * 0.45;
  const z3d = z3dRaw * radiusScale;
  const depthZ = z3d / 240; // normalized depth (~ -1.2 to +1.2)

  // True 3D perspective projection factor
  const perspectiveScale =
    ORBIT_PERSPECTIVE_FOCAL_LENGTH /
    Math.max(420, ORBIT_PERSPECTIVE_FOCAL_LENGTH - z3d);

  // Project 3D coordinates around the orbital center (stage logical height = 856, vertical center = 428)
  const orbitCenterY = 422;
  let projX = STAGE_CENTER_X + xTilted * perspectiveScale;
  let projY = Math.max(76, Math.min(STAGE_LOGICAL_HEIGHT - 76, orbitCenterY + yTilted * perspectiveScale));

  // Central Gift Box framing envelope: ensures the central gift box remains clearly visible,
  // unobstructed, and the clean focal point in the composition
  if (z3d >= -20 && convEase < 0.35) {
    const dxBox = projX - STAGE_CENTER_X;
    const dyBox = projY - (BOX_THROAT_Y + 10);
    const boxHalfW = 215;
    const boxHalfH = 175;
    const nx = dxBox / boxHalfW;
    const ny = dyBox / boxHalfH;
    const distSq = nx * nx + ny * ny;
    if (distSq < 1.0) {
      const dist = Math.max(0.01, Math.sqrt(distSq));
      const overlap = 1.12 - dist;
      const dirX = dist > 0.05 ? nx / dist : (card.id % 2 === 0 ? 1 : -1);
      const dirY = dist > 0.05 ? ny / dist : -1;
      projX += dirX * overlap * boxHalfW * (1 - convEase);
      projY += dirY * overlap * boxHalfH * (1 - convEase);
    }
  }

  // ---------------------------------------------------------------------------
  // 1. EMERGENCE FROM TOP OPENING OF GIFT BOX (Start of Scene 01)
  // Cards visibly fly upward out of the open top mouth of the box (`BOX_TOP_OPENING_Y = 368`)
  // and spread outward with randomized trajectory, rotation, timing, and depth.
  // ---------------------------------------------------------------------------
  const emergeDelay = 0.08 + card.entranceDelay * 0.78;
  const emergeDuration = 0.86;
  const rawEmerge =
    kinematics.phase === 'orbit'
      ? Math.max(0, Math.min(1, (t - emergeDelay) / emergeDuration))
      : 1;
  const oneMinusEmerge = 1 - rawEmerge;
  const emergeEase = 1 - oneMinusEmerge * oneMinusEmerge * oneMinusEmerge;

  const slotOffsetX = ((card.id % 7) - 3) * 16;
  const emergeOriginX = BOX_CENTER_X + slotOffsetX;
  const emergeOriginY = BOX_THROAT_Y + 8;
  const upwardFountainArcY =
    rawEmerge > 0 && rawEmerge < 1
      ? -Math.sin(rawEmerge * Math.PI) * (128 + (card.id % 4) * 24)
      : 0;

  const orbitPosX = emergeOriginX * (1 - emergeEase) + projX * emergeEase;
  const orbitPosY =
    emergeOriginY * (1 - emergeEase) +
    projY * emergeEase +
    upwardFountainArcY * (1 - emergeEase * 0.42);

  // ---------------------------------------------------------------------------
  // 2. TOP-OPENING CARD COLLECTION ANIMATION (Scene 02 Convergence)
  // Cards travel upward, arc above the TOP OPENING (`y = 295..330` above `BOX_TOP_OPENING_Y = 368`),
  // align perspective with the opening, shrink proportionally, and move downward into the box interior
  // (`BOX_THROAT_Y + 14`) on `backCanvas` (`isBehindBox = true`) so they disappear inside the top edge.
  // ---------------------------------------------------------------------------
  const s = convEase;
  const oms = 1 - s;
  const funnelX = STAGE_CENTER_X + slotOffsetX * 0.65;
  const funnelY = BOX_TOP_OPENING_Y - 72 - (card.id % 3) * 14;
  const p1X = orbitPosX * 0.42 + funnelX * 0.58;
  const p1Y = Math.min(orbitPosY, funnelY) - 48;
  const p2X = STAGE_CENTER_X + slotOffsetX * 0.35;
  const p2Y = BOX_TOP_OPENING_Y - 64;
  const targetX = STAGE_CENTER_X;
  const targetY = BOX_THROAT_Y + 14;

  const bezierX =
    oms * oms * oms * orbitPosX +
    3 * oms * oms * s * p1X +
    3 * oms * s * s * p2X +
    s * s * s * targetX;
  const bezierY =
    oms * oms * oms * orbitPosY +
    3 * oms * oms * s * p1Y +
    3 * oms * s * s * p2Y +
    s * s * s * targetY;

  const x = bezierX * scaleFactor;
  const y = bezierY * scaleFactor;

  // Depth Layer Assignment (`isBehindBox` renders on `backCanvas` z-index 11 < `.box-body` z-index 15):
  // - While emerging out of the top opening (`rawEmerge < 0.38`), card is inside the box throat (`isBehindBox = true`).
  // - While descending into the top opening during convergence (`convEase >= 0.42`), card is on `backCanvas` (`isBehindBox = true`)
  //   so it stays 100% visible above the top rim (`y < 368`) and physically slips BEHIND the front wall of `.box-body` as `y` crosses `368`!
  const isBehindBox =
    rawEmerge < 0.38 || convEase >= 0.42 || z3d < 0;

  // Perspective scale + emergence grow + top-opening convergence shrink
  const emergeScale = 0.22 + 0.78 * emergeEase;
  const shrinkScale = Math.max(0.18, 1 - convEase * 0.78);
  // Adaptive scale down based on total card count to prevent visual clutter at high density
  const count = card.totalCount ?? 96;
  const countFactor =
    count >= 180 ? 0.78 : count >= 144 ? 0.85 : count >= 96 ? 0.92 : 1.0;
  const scale =
    card.scale * perspectiveScale * emergeScale * shrinkScale * scaleFactor * countFactor;

  // Modest readable card rotation (-14 deg to +14 deg in orbit, aligning cleanly with top slot on entry)
  const dynamicWobble =
    Math.sin(t * 1.9 + card.phaseOffset) * card.rotationAmplitude * (1 - convEase * 0.75);
  const bankAngle = Math.cos(theta) * 0.08 * (1 - convEase);
  const emergeSpin = (1 - emergeEase) * ((card.id % 2 === 0 ? 1 : -1) * 0.38);
  const slotAlignmentRot = slotOffsetX * 0.0025;
  const orbitRot = card.rotation + dynamicWobble + bankAngle + emergeSpin;
  const rotationRad = orbitRot * (1 - convEase) + slotAlignmentRot * convEase;

  // Depth-aware opacity with smooth emergence from top opening and clean vanish inside the box interior
  const emergeAlpha =
    rawEmerge <= 0 ? 0 : Math.min(1, rawEmerge / 0.22);
  const depthAlpha = Math.max(0.74, Math.min(1, 0.86 + depthZ * 0.14));
  let alpha = card.opacity * depthAlpha * emergeAlpha;

  if (cardConv > 0.8) {
    alpha *= Math.max(0, 1 - (cardConv - 0.8) / 0.2);
  }
  if (kinematics.convergenceProgress >= 1 || kinematics.phase === 'sealed') {
    alpha = 0;
  }

  return {
    x,
    y,
    z3d,
    scale,
    rotationRad,
    alpha: Math.max(0, Math.min(1, alpha)),
    depthZ,
    isBehindBox,
  };
}

/**
 * Formats a numeric or string bib into a leading-zero-preserved string matching `targetWidth`.
 */
function formatBibWithWidth(num: number, targetWidth: number): string {
  const safeNum = Math.max(1, Math.round(num));
  return String(safeNum).padStart(Math.max(1, targetWidth), '0');
}

/**
 * Computes the adjacent neighbor bibs (`previousBib`, `activeBib`, `nextBib`)
 * for the Static Three-Card Display:
 * - Numeric bibs (e.g. `"000969"`) resolve to `"000968"`, `"000969"`, `"000970"` with leading zeros preserved.
 * - Non-numeric or boundary bibs fall back cleanly to adjacent sorted pool neighbors.
 */
export function computeAdjacentBibNeighbors(
  winningBib: string,
  poolBibs: string[] = []
): AdjacentBibNeighbors {
  const activeBib = String(winningBib ?? '').trim() || '000001';
  const width = activeBib.length;

  if (/^\d+$/.test(activeBib)) {
    const n = parseInt(activeBib, 10);
    const nextBib = formatBibWithWidth(n + 1, width);

    if (n > 1) {
      const previousBib = formatBibWithWidth(n - 1, width);
      return { previousBib, activeBib, nextBib };
    }

    const sortedNumeric = poolBibs
      .map((b) => String(b).trim())
      .filter((b) => /^\d+$/.test(b) && b !== activeBib && b !== nextBib)
      .sort((a, b) => parseInt(a, 10) - parseInt(b, 10));

    const wrapPrev =
      sortedNumeric.length > 0
        ? sortedNumeric[sortedNumeric.length - 1].padStart(width, '0')
        : formatBibWithWidth(1000, width);

    return {
      previousBib: wrapPrev,
      activeBib,
      nextBib,
    };
  }

  const uniqueSorted = Array.from(
    new Set([activeBib, ...poolBibs.map((b) => String(b).trim()).filter(Boolean)])
  ).sort((a, b) => a.localeCompare(b, undefined, { numeric: true }));

  const idx = uniqueSorted.indexOf(activeBib);
  const prevIdx = (idx - 1 + uniqueSorted.length) % uniqueSorted.length;
  const nextIdx = (idx + 1) % uniqueSorted.length;

  return {
    previousBib:
      uniqueSorted[prevIdx] === activeBib ? `${activeBib}-A` : uniqueSorted[prevIdx],
    activeBib,
    nextBib:
      uniqueSorted[nextIdx] === activeBib ? `${activeBib}-B` : uniqueSorted[nextIdx],
  };
}

/**
 * Builds the Static Three-Card Stack plan (`TOP = previousBib`, `CENTER = activeBib`, `BOTTOM = nextBib`).
 * None of these three cards scroll vertically; only the digit columns inside the center card spin.
 */
export function buildStaticThreeCardStack(
  winningBib: string,
  winningCategory: string,
  poolBibs: string[],
  rawSettings?: DrawAnimationSettings | null
): StaticThreeCardStackPlan {
  const cfg = sanitizeAnimationSettings(rawSettings);
  const neighbors = computeAdjacentBibNeighbors(winningBib, poolBibs);
  const cardHeightPx = cfg.reelCardHeight;
  const stridePx = cardHeightPx + 18;
  const category = winningCategory || 'FULL MARATHON';

  return {
    neighbors,
    cardHeightPx,
    stridePx,
    cards: [
      {
        role: 'previous',
        slotOffset: -1,
        bib: neighbors.previousBib,
        category,
        label: 'PREVIOUS BIB',
        yOffsetPx: -stridePx,
        zOffsetPx: -42,
        scale: 0.85,
        opacity: 0.42,
        isStatic: true,
      },
      {
        role: 'active',
        slotOffset: 0,
        bib: neighbors.activeBib,
        category,
        label: 'ACTIVE DRAW TICKET',
        yOffsetPx: 0,
        zOffsetPx: 0,
        scale: 1.0,
        opacity: 1.0,
        isStatic: true,
      },
      {
        role: 'next',
        slotOffset: 1,
        bib: neighbors.nextBib,
        category,
        label: 'NEXT BIB',
        yOffsetPx: stridePx,
        zOffsetPx: -42,
        scale: 0.85,
        opacity: 0.42,
        isStatic: true,
      },
    ],
  };
}

/**
 * Builds the 3-card vertical plan (`previousBib` at `K - 1`, `activeBib` at `K`, `nextBib` at `K + 1`).
 */
export function buildVerticalReelPlan(
  winningBib: string,
  winningCategory: string,
  poolBibs: string[],
  rawSettings?: DrawAnimationSettings | null
): VerticalReelPlan {
  const cfg = sanitizeAnimationSettings(rawSettings);
  const neighbors = computeAdjacentBibNeighbors(winningBib, poolBibs);

  const cardHeightPx = cfg.reelCardHeight;
  const cardGapPx = 18;
  const stridePx = cardHeightPx + cardGapPx;

  const totalSpinSec = Math.max(0.35, cfg.reelSpinDuration);
  const rawAccel = cfg.reelAcceleration;
  const rawDecel = cfg.reelDeceleration;
  const sumAD = rawAccel + rawDecel;
  const adScale = sumAD > totalSpinSec * 0.92 ? (totalSpinSec * 0.92) / Math.max(0.1, sumAD) : 1;

  const accelSec = Math.max(0.15, rawAccel * adScale);
  const decelSec = Math.max(0.4, rawDecel * adScale);
  const cruiseSec = Math.max(0, totalSpinSec - accelSec - decelSec);

  const effectiveDuration = 0.5 * accelSec + cruiseSec + 0.5 * decelSec;
  const targetDistancePx = Math.max(stridePx * 8, cfg.reelSpeed * effectiveDuration);
  const landingSlotIndex = Math.max(8, Math.min(96, Math.round(targetDistancePx / stridePx)));

  const totalSlots = landingSlotIndex + 3;
  const entries: VerticalReelCardEntry[] = [];

  const cleanPool = poolBibs
    .map((b) => String(b).trim())
    .filter((b) => b.length > 0 && b !== neighbors.activeBib);

  for (let i = 0; i < totalSlots; i++) {
    if (i === landingSlotIndex - 1) {
      entries.push({
        slotIndex: i,
        bib: neighbors.previousBib,
        category: winningCategory || 'FULL MARATHON',
        role: 'previous',
      });
    } else if (i === landingSlotIndex) {
      entries.push({
        slotIndex: i,
        bib: neighbors.activeBib,
        category: winningCategory || 'FULL MARATHON',
        role: 'active',
      });
    } else if (i === landingSlotIndex + 1) {
      entries.push({
        slotIndex: i,
        bib: neighbors.nextBib,
        category: winningCategory || 'FULL MARATHON',
        role: 'next',
      });
    } else {
      const fillerBib =
        cleanPool.length > 0
          ? cleanPool[(i * 7 + 3) % cleanPool.length]
          : formatBibWithWidth(((i * 73 + 19) % 999) + 1, neighbors.activeBib.length);
      entries.push({
        slotIndex: i,
        bib: fillerBib,
        category: DEFAULT_CATEGORIES[i % DEFAULT_CATEGORIES.length],
        role: 'filler',
      });
    }
  }

  return {
    entries,
    landingSlotIndex,
    cardHeightPx,
    cardGapPx,
    stridePx,
    accelSec,
    cruiseSec,
    decelSec,
    totalSpinSec,
    neighbors,
  };
}

/**
 * Samples vertical reel kinematics with C1 velocity continuity and zero overshoot.
 */
export function sampleVerticalReel(
  plan: VerticalReelPlan,
  elapsedSec: number
): VerticalReelSample {
  const t = Math.max(0, elapsedSec);
  const { accelSec, cruiseSec, decelSec, totalSpinSec, landingSlotIndex, stridePx } = plan;
  const totalDistancePx = landingSlotIndex * stridePx;

  if (t >= totalSpinSec || totalSpinSec <= 0) {
    return {
      phase: 'locked',
      elapsedSec: t,
      progress: 1,
      slotPosition: landingSlotIndex,
      pixelOffset: totalDistancePx,
      velocityPxPerSec: 0,
      normalizedSpeed: 0,
    };
  }

  const effectiveTime = 0.5 * accelSec + cruiseSec + 0.5 * decelSec;
  const vPeak = totalDistancePx / Math.max(0.05, effectiveTime);

  let distPx = 0;
  let velPx = 0;
  let phase: VerticalReelSample['phase'] = 'accelerating';

  if (t < accelSec) {
    const u = t / accelSec;
    velPx = vPeak * (3 * u * u - 2 * u * u * u);
    distPx = vPeak * accelSec * (u * u * u - 0.5 * u * u * u * u);
    phase = 'accelerating';
  } else if (t < accelSec + cruiseSec) {
    const dt = t - accelSec;
    const distAccelEnd = 0.5 * vPeak * accelSec;
    velPx = vPeak;
    distPx = distAccelEnd + vPeak * dt;
    phase = 'cruising';
  } else {
    const dt = t - (accelSec + cruiseSec);
    const w = Math.min(1, dt / decelSec);
    const distCruiseEnd = 0.5 * vPeak * accelSec + vPeak * cruiseSec;
    const oneMinusW = 1 - w;
    velPx = vPeak * (oneMinusW * oneMinusW * (1 + 2 * w));
    distPx =
      distCruiseEnd +
      vPeak * decelSec * (w - w * w * w + 0.5 * w * w * w * w);
    phase = 'decelerating';
  }

  const clampedDistPx = Math.max(0, Math.min(totalDistancePx, distPx));
  const slotPosition = clampedDistPx / stridePx;

  return {
    phase,
    elapsedSec: t,
    progress: clampedDistPx / Math.max(1, totalDistancePx),
    slotPosition,
    pixelOffset: clampedDistPx,
    velocityPxPerSec: Math.max(0, velPx),
    normalizedSpeed: vPeak > 0 ? Math.max(0, Math.min(1, velPx / vPeak)) : 0,
  };
}

/**
 * Builds the Progressive Mechanical Digit Roller Plan for the single winning bib card.
 *
 * Key behavior:
 * - Each digit on the winning bib card rolls independently like a mechanical number roller (`0..9`).
 * - Digits stop progressively from left to right (default `revealDirection = 'left-to-right'`):
 *   - Digit 1 (`revealOrderIndex = 0`) rolls during `[0, 1 * digitSpinDuration]` and locks at `1 * digitSpinDuration`.
 *   - Digit 2 (`revealOrderIndex = 1`) rolls continuously during `[0, 2 * digitSpinDuration]` and locks at `2 * digitSpinDuration`.
 *   - Digit `k` (`revealOrderIndex = k - 1`) rolls continuously during `[0, k * digitSpinDuration]` and locks at `k * digitSpinDuration`.
 * - While earlier digits are locked, the remaining unlocked digits continue rolling smoothly to build suspense.
 */
export function buildDigitRevealPlan(
  winningBib: string,
  rawSettings?: DrawAnimationSettings | null
): DigitRevealPlan {
  const cfg = sanitizeAnimationSettings(rawSettings);
  const bib = String(winningBib ?? '').trim() || '000001';
  const chars = Array.from(bib);
  const count = chars.length;

  const spinDurSec = cfg.digitSpinDuration;
  const lockDurSec = cfg.digitLockDuration;
  const direction = cfg.revealDirection;

  const columns: DigitColumnPlan[] = chars.map((targetChar, columnIndex) => {
    const revealOrderIndex =
      direction === 'right-to-left' ? count - 1 - columnIndex : columnIndex;

    // Each step rolls through 2 full revolutions of 0..9 so later columns keep rolling
    // continuously while earlier columns lock into place.
    const cyclesPerStep = 2;
    const totalCycles = (revealOrderIndex + 1) * cyclesPerStep;
    // Initial resting slot is a neutral placeholder dot so unrevealed columns never show premature values
    const stripChars: string[] = ['·'];

    if (/^\d$/.test(targetChar)) {
      for (let c = 0; c < totalCycles; c++) {
        for (let d = 0; d <= 9; d++) {
          stripChars.push(String((d + columnIndex * 3 + c) % 10));
        }
      }
      const targetDigit = parseInt(targetChar, 10);
      for (let d = 0; d <= targetDigit; d++) {
        stripChars.push(String(d));
      }
    } else if (/^[mf]$/i.test(targetChar)) {
      const normalizedTarget = targetChar.toUpperCase();
      const opposite = normalizedTarget === 'M' ? 'F' : 'M';
      for (let c = 0; c < totalCycles; c++) {
        for (let d = 0; d <= 9; d++) {
          stripChars.push((d + c) % 2 === 0 ? 'M' : 'F');
        }
      }
      stripChars.push(opposite, targetChar);
    } else {
      const letters = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ';
      for (let c = 0; c < totalCycles; c++) {
        for (let d = 0; d <= 9; d++) {
          stripChars.push(letters[(d * 3 + columnIndex * 5 + c) % letters.length]);
        }
      }
      stripChars.push('A', 'B', targetChar);
    }

    const targetStripIndex = stripChars.length - 1;
    // Progressive left-to-right odometer locking:
    // All columns begin spinning smoothly at t = 0 from neutral placeholder '·',
    // earlier columns lock sequentially at lockTimeSec, while remaining columns continue rolling until their own lock step.
    const focusStartTimeSec = Number((revealOrderIndex * spinDurSec).toFixed(4));
    const lockTimeSec = Number(((revealOrderIndex + 1) * spinDurSec).toFixed(4));

    return {
      columnIndex,
      revealOrderIndex,
      targetChar,
      stripChars,
      targetStripIndex,
      spinStartTimeSec: 0,
      focusStartTimeSec,
      lockTimeSec,
      lockDurationSec: lockDurSec,
    };
  });

  const maxLockTime = columns.reduce((acc, col) => Math.max(acc, col.lockTimeSec), 0);

  return {
    bib,
    direction,
    columns,
    totalRevealSec: Number((maxLockTime + lockDurSec + 0.18).toFixed(4)),
  };
}

/**
 * Samples a single digit column's mechanical roller strip position at `elapsedSec`:
 * - `elapsedSec < 0`: column is poised at start of strip (`isWaiting = true`, placeholder `'·'`).
 * - `0 <= elapsedSec < col.lockTimeSec`: column is actively rolling (`isActive = true`, `isLocked = false`).
 *   While earlier digits lock, remaining digits continue rolling; during its own locking window, it smoothly decelerates.
 * - `elapsedSec >= col.lockTimeSec`: column is locked (`isLocked = true`, `stripPosition = targetStripIndex` -> `targetChar`, stationary)
 *   with a `lockPulseProgress` (`0 -> 1`) for the lock/flash/scale effect.
 */
export function sampleDigitColumnState(
  col: DigitColumnPlan,
  elapsedSec: number
): DigitColumnSample {
  if (elapsedSec >= col.lockTimeSec) {
    const dtAfterLock = elapsedSec - col.lockTimeSec;
    const lockPulseProgress = Math.min(
      1,
      dtAfterLock / Math.max(0.1, col.lockDurationSec)
    );
    return {
      columnIndex: col.columnIndex,
      phase: 'locked',
      stripPosition: col.targetStripIndex,
      currentChar: col.targetChar,
      isLocked: true,
      isActive: false,
      isFocusing: false,
      isWaiting: false,
      lockPulseProgress,
    };
  }

  if (elapsedSec < 0) {
    return {
      columnIndex: col.columnIndex,
      phase: 'waiting',
      stripPosition: 0,
      currentChar: '·',
      isLocked: false,
      isActive: false,
      isFocusing: false,
      isWaiting: true,
      lockPulseProgress: 0,
    };
  }

  const totalRollWindowSec = Math.max(0.08, col.lockTimeSec);
  const u = Math.max(0, Math.min(1, elapsedSec / totalRollWindowSec));
  const isFocusing = elapsedSec >= col.focusStartTimeSec;

  // Roll from index 1 (past the neutral placeholder dot) to targetStripIndex
  const startRollIndex = 1;
  const rollSpan = Math.max(1, col.targetStripIndex - startRollIndex);
  const oneMinusU = 1 - u;
  const easeOut = 1 - oneMinusU * oneMinusU * (1 - 0.35 * u);
  const stripPosition = startRollIndex + easeOut * rollSpan;
  const nearestIdx = Math.max(
    startRollIndex,
    Math.min(col.targetStripIndex, Math.round(stripPosition))
  );

  return {
    columnIndex: col.columnIndex,
    phase: isFocusing ? 'decelerating' : 'spinning',
    stripPosition,
    currentChar: col.stripChars[nearestIdx] ?? col.targetChar,
    isLocked: false,
    isActive: true,
    isFocusing,
    isWaiting: false,
    lockPulseProgress: 0,
  };
}

/** Maximum number of Winner Cards permitted in a single row of Multiple Draw Grid. */
export const MAX_WINNER_CARDS_PER_ROW = 3;

/**
 * Partitions an array of drawn winners into balanced grid rows with:
 * - Maximum `maxPerRow` (3) cards per row
 * - Incomplete remainder row placed at the TOP when `N % maxPerRow !== 0`
 * - Complete rows of `maxPerRow` (3) cards filling from the BOTTOM
 *
 * Examples (`maxPerRow = 3`):
 * - 1 -> [1]
 * - 2 -> [2]
 * - 3 -> [3]
 * - 4 -> [1, 3]
 * - 5 -> [2, 3]
 * - 6 -> [3, 3]
 * - 7 -> [1, 3, 3]
 * - 8 -> [2, 3, 3]
 * - 9 -> [3, 3, 3]
 */
export function partitionWinnersIntoRows<T>(
  winners: readonly T[],
  maxPerRow: number = MAX_WINNER_CARDS_PER_ROW
): T[][] {
  if (!winners || winners.length === 0) return [];
  const total = winners.length;
  const safeMax = Math.max(1, Math.floor(maxPerRow));
  const remainder = total % safeMax;
  const rows: T[][] = [];

  if (remainder > 0) {
    rows.push(winners.slice(0, remainder));
  }

  for (let i = remainder; i < total; i += safeMax) {
    rows.push(winners.slice(i, i + safeMax));
  }

  return rows;
}

export type MultiWinnerGridSizeTier =
  | 'single'
  | 'row-1-multi'
  | 'row-2'
  | 'row-3'
  | 'row-4-plus';

export interface MultiWinnerGridMetrics {
  winnerCount: number;
  rowCount: number;
  maxColsInAnyRow: number;
  rowSizes: number[];
  sizeTier: MultiWinnerGridSizeTier;
  cardWidthPx: number;
  digitCellHeightPx: number;
  digitDrumWidthPx: number;
  digitFontSizePx: number;
  rowGapPx: number;
  colGapPx: number;
  staggerIntervalSec: number;
}

/**
 * Computes responsive dimensions and staggered animation cadence for the Multiple Draw
 * Winner Cards Grid so 1..9+ cards fit simultaneously inside 1920x1080 and 3840x2160 stages
 * with balanced symmetry and crisp readability.
 */
export function computeMultiWinnerGridMetrics(winnerCount: number): MultiWinnerGridMetrics {
  const safeCount = Math.max(1, Math.floor(winnerCount || 1));
  const rowSizes: number[] = [];
  const remainder = safeCount % MAX_WINNER_CARDS_PER_ROW;
  if (remainder > 0) {
    rowSizes.push(remainder);
  }
  for (let i = remainder; i < safeCount; i += MAX_WINNER_CARDS_PER_ROW) {
    rowSizes.push(Math.min(MAX_WINNER_CARDS_PER_ROW, safeCount - i));
  }

  const rowCount = rowSizes.length;
  const maxColsInAnyRow = rowSizes.reduce((acc, n) => Math.max(acc, n), 1);

  if (safeCount <= 1) {
    return {
      winnerCount: safeCount,
      rowCount,
      maxColsInAnyRow,
      rowSizes,
      sizeTier: 'single',
      cardWidthPx: 620,
      digitCellHeightPx: 104,
      digitDrumWidthPx: 72,
      digitFontSizePx: 84,
      rowGapPx: 0,
      colGapPx: 0,
      staggerIntervalSec: 0,
    };
  }

  if (rowCount === 1) {
    const isTwoCards = safeCount === 2;
    return {
      winnerCount: safeCount,
      rowCount,
      maxColsInAnyRow,
      rowSizes,
      sizeTier: 'row-1-multi',
      cardWidthPx: isTwoCards ? 620 : 564,
      digitCellHeightPx: isTwoCards ? 104 : 98,
      digitDrumWidthPx: isTwoCards ? 72 : 68,
      digitFontSizePx: isTwoCards ? 84 : 80,
      rowGapPx: 22,
      colGapPx: isTwoCards ? 52 : 28,
      staggerIntervalSec: 0.07,
    };
  }

  if (rowCount === 2) {
    return {
      winnerCount: safeCount,
      rowCount,
      maxColsInAnyRow,
      rowSizes,
      sizeTier: 'row-2',
      cardWidthPx: 540,
      digitCellHeightPx: 86,
      digitDrumWidthPx: 64,
      digitFontSizePx: 70,
      rowGapPx: 20,
      colGapPx: 28,
      staggerIntervalSec: 0.06,
    };
  }

  if (rowCount === 3) {
    return {
      winnerCount: safeCount,
      rowCount,
      maxColsInAnyRow,
      rowSizes,
      sizeTier: 'row-3',
      cardWidthPx: 516,
      digitCellHeightPx: 70,
      digitDrumWidthPx: 56,
      digitFontSizePx: 56,
      rowGapPx: 14,
      colGapPx: 24,
      staggerIntervalSec: 0.05,
    };
  }

  return {
    winnerCount: safeCount,
    rowCount,
    maxColsInAnyRow,
    rowSizes,
    sizeTier: 'row-4-plus',
    cardWidthPx: 472,
    digitCellHeightPx: 54,
    digitDrumWidthPx: 46,
    digitFontSizePx: 44,
    rowGapPx: 10,
    colGapPx: 20,
    staggerIntervalSec: 0.04,
  };
}
