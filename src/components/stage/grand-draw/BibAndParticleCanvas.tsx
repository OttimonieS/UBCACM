import React, { useEffect, useRef, useState } from 'react';
import type { DrawAnimationSettings } from '@/types';
import { getAuthToken } from '@/services/apiClient';
import { StorageService } from '@/services/storage';
import {
  DEFAULT_ANIMATION_SETTINGS,
  resolveBurstParticleCount,
  resolveDrawSchedule,
  resolveGrandPrizeExperienceSettings,
  sanitizeAnimationSettings,
} from '@/constants/animationSettings';
import {
  BOX_THROAT_Y,
  STAGE_CENTER_X,
  STAGE_LOGICAL_HEIGHT,
  STAGE_LOGICAL_WIDTH,
  computeBoxOpeningGeometryFromRects,
  computeOrbitPhaseKinematics,
  createCanonicalBoxApertureGeometry,
  createOrbitCardPool,
  createDualStreamCardPool,
  getDualStreamIntakeStats,
  resolveVisualOrbitCardCount,
  sampleStreamCardTransform,
  type BoxApertureGeometry,
  type DualStreamCard,
  type OrbitCardConfig,
  type OrbitCardTransform,
} from '@/utils/orbitReelMath';
import {
  renderPresetAtmosphere,
  renderPresetCardAccent,
  samplePresetCardTransform,
} from '@/utils/presetAnimations';
import type { BibOrbitState } from './timelines';
import { useIsEmbeddedPreview } from '@/components/stage/bca/stageBrandAssets';

export interface BibAndParticleCanvasProps {
  orbitStateRef: React.RefObject<BibOrbitState>;
  sampleBibs: string[];
  winningBib?: string;
  winnerCategory?: string;
  activeScene: string;
  animationSettings?: DrawAnimationSettings;
  isGrandPrize?: boolean;
  multiWinnerCount?: number;
  isPaused?: boolean;
}

interface BurstParticle {
  active: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  alpha: number;
  decay: number;
  color: string;
  rotation: number;
  vRot: number;
  isRibbonShard: boolean;
  shapeType: 'ribbon' | 'circle' | 'star' | 'gold-shower';
  gravityFactor: number;
  swayPhase: number;
  swayAmp: number;
}

interface SeamSpark {
  active: boolean;
  x: number;
  y: number;
  vx: number;
  vy: number;
  alpha: number;
  size: number;
}

interface PooledRenderItem {
  spriteIdx: number;
  prevSpriteIdx: number;
  transitionProgress: number;
  transform: OrbitCardTransform;
}

/** Real-time participant bib randomization interval (500 ms) */
export const BIB_SHUFFLE_INTERVAL_MS = 500;
const BIB_SHUFFLE_INTERVAL_SEC = BIB_SHUFFLE_INTERVAL_MS / 1000;
const BIB_TRANSITION_DURATION_SEC = 0.14;

const SHORT_CATEGORIES = [
  '42K MARATHON',
  '21K HALF',
  '10K RUN',
  '5K FUN RUN',
];

const CONFETTI_COLORS = ['#0068B5', '#25C6C0', '#10A97D', '#F5B942', '#FDE68A', '#FFFFFF'];
const BURST_COLORS = CONFETTI_COLORS;

const LOGICAL_WIDTH = STAGE_LOGICAL_WIDTH; // 1920
const LOGICAL_HEIGHT = STAGE_LOGICAL_HEIGHT; // 920

const CARD_LOGICAL_W = 228;
const CARD_LOGICAL_H = 138;
const SPRITE_PAD = 12;
const SPRITE_SCALE = 1.5; // 1.5x supersampled offscreen cache (sharp at 1080p/4K with ~44% less VRAM than 2x)

/**
 * Pre-renders an authentic BCA × CitraLand Marathon race bib onto an offscreen canvas.
 * Alternates BCA Blue (#0068B5) and CitraLand Green (#10A97D) accent stripes with zero runtime shadowBlur.
 */
function createBibSprite(
  bibNumber: string,
  _category?: string,
  useGreenStripe: boolean = false
): HTMLCanvasElement {
  const fullW = (CARD_LOGICAL_W + SPRITE_PAD * 2) * SPRITE_SCALE;
  const fullH = (CARD_LOGICAL_H + SPRITE_PAD * 2) * SPRITE_SCALE;

  const off = document.createElement('canvas');
  off.width = fullW;
  off.height = fullH;
  const c = off.getContext('2d');
  if (!c) return off;

  c.scale(SPRITE_SCALE, SPRITE_SCALE);
  const x0 = SPRITE_PAD;
  const y0 = SPRITE_PAD;
  const w = CARD_LOGICAL_W;
  const h = CARD_LOGICAL_H;

  // Baked subtle depth shadow (zero per-frame shadowBlur cost)
  c.fillStyle = 'rgba(2, 8, 20, 0.46)';
  c.beginPath();
  c.roundRect(x0 + 2, y0 + 7, w - 2, h - 1, 10);
  c.fill();

  // Crisp white -> light gray race bib body
  const bodyGrad = c.createLinearGradient(x0, y0, x0, y0 + h);
  bodyGrad.addColorStop(0, '#ffffff');
  bodyGrad.addColorStop(1, '#eef2f7');
  c.fillStyle = bodyGrad;
  c.beginPath();
  c.roundRect(x0, y0, w, h, 9);
  c.fill();

  // Top accent stripe (BCA Blue or CitraLand Green dominant) — clean, no decorative text
  const headerGrad = c.createLinearGradient(x0, y0, x0 + w, y0);
  if (useGreenStripe) {
    headerGrad.addColorStop(0, '#10A97D');
    headerGrad.addColorStop(0.58, '#0d8a68');
    headerGrad.addColorStop(1, '#0068B5');
  } else {
    headerGrad.addColorStop(0, '#0068B5');
    headerGrad.addColorStop(0.62, '#05518f');
    headerGrad.addColorStop(1, '#10A97D');
  }
  c.fillStyle = headerGrad;
  c.beginPath();
  c.roundRect(x0, y0, w, 22, [9, 9, 0, 0]);
  c.fill();

  // Bottom accent stripe
  c.fillStyle = useGreenStripe ? '#0068B5' : '#10A97D';
  c.beginPath();
  c.roundRect(x0 + 14, y0 + h - 8, w - 28, 4, 2);
  c.fill();

  // Subtle gold/slate card border
  c.lineWidth = 1.6;
  c.strokeStyle = 'rgba(15, 23, 42, 0.22)';
  c.beginPath();
  c.roundRect(x0, y0, w, h, 9);
  c.stroke();

  // ONLY THE NUMERIC BIB NUMBER (Prominent, Bold, Centered — No headlines, no category text, no slogans)
  c.fillStyle = '#07111f';
  c.font = '800 66px "Barlow Condensed", sans-serif';
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.fillText(String(bibNumber), x0 + w / 2, y0 + h / 2 + 10);

  // Corner bib safety-pin grommets
  c.fillStyle = '#64748b';
  const pins: Array<[number, number]> = [
    [x0 + 10, y0 + 36],
    [x0 + w - 10, y0 + 36],
    [x0 + 10, y0 + h - 10],
    [x0 + w - 10, y0 + h - 10],
  ];
  for (const [px, py] of pins) {
    c.beginPath();
    c.arc(px, py, 2.2, 0, Math.PI * 2);
    c.fill();
  }

  return off;
}

/**
 * Pre-renders the official BCA × CitraLand Marathon 2026 Card Back sprite onto an offscreen canvas
 * so 3D flipping cards in `BIB CARD EXPLOSION` show an authentic marathon reverse face at 60 FPS
 * with zero per-frame allocation cost.
 */
function createBibCardBackSprite(): HTMLCanvasElement {
  const fullW = (CARD_LOGICAL_W + SPRITE_PAD * 2) * SPRITE_SCALE;
  const fullH = (CARD_LOGICAL_H + SPRITE_PAD * 2) * SPRITE_SCALE;

  const off = document.createElement('canvas');
  off.width = fullW;
  off.height = fullH;
  const c = off.getContext('2d');
  if (!c) return off;

  c.scale(SPRITE_SCALE, SPRITE_SCALE);
  const x0 = SPRITE_PAD;
  const y0 = SPRITE_PAD;
  const w = CARD_LOGICAL_W;
  const h = CARD_LOGICAL_H;

  // Baked depth shadow
  c.fillStyle = 'rgba(2, 8, 20, 0.48)';
  c.beginPath();
  c.roundRect(x0 + 2, y0 + 7, w - 2, h - 1, 10);
  c.fill();

  // Light ivory-silver reverse card base with BCA × CitraLand championship trim
  const backGrad = c.createLinearGradient(x0, y0, x0 + w, y0 + h);
  backGrad.addColorStop(0, '#f8fafc');
  backGrad.addColorStop(0.5, '#e2e8f0');
  backGrad.addColorStop(1, '#cbd5e1');
  c.fillStyle = backGrad;
  c.beginPath();
  c.roundRect(x0, y0, w, h, 9);
  c.fill();

  // Top & bottom brand accent strips
  const stripGrad = c.createLinearGradient(x0, y0, x0 + w, y0);
  stripGrad.addColorStop(0, '#0068B5');
  stripGrad.addColorStop(0.5, '#25C6C0');
  stripGrad.addColorStop(1, '#10A97D');
  c.fillStyle = stripGrad;
  c.beginPath();
  c.roundRect(x0, y0, w, 18, [9, 9, 0, 0]);
  c.fill();
  c.beginPath();
  c.roundRect(x0, y0 + h - 14, w, 14, [0, 0, 9, 9]);
  c.fill();

  // Inner gold championship frame
  c.strokeStyle = 'rgba(245, 185, 66, 0.78)';
  c.lineWidth = 1.8;
  c.beginPath();
  c.roundRect(x0 + 10, y0 + 24, w - 20, h - 44, 6);
  c.stroke();

  // Central BCA × CitraLand emblem bar
  c.fillStyle = '#0f172a';
  c.font = '800 18px "Plus Jakarta Sans", sans-serif';
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  c.fillText('BCA × CITRALAND', x0 + w / 2, y0 + h / 2 - 6);
  c.fillStyle = '#0068B5';
  c.font = '700 13px "Plus Jakarta Sans", sans-serif';
  c.fillText('MARATHON 2026', x0 + w / 2, y0 + h / 2 + 14);

  return off;
}

export const BibAndParticleCanvas: React.FC<BibAndParticleCanvasProps> = ({
  orbitStateRef,
  sampleBibs,
  winningBib = '000000',
  activeScene,
  animationSettings = DEFAULT_ANIMATION_SETTINGS,
  isGrandPrize = false,
  multiWinnerCount = 1,
  isPaused = false,
}) => {
  const backCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const frontCanvasRef = useRef<HTMLCanvasElement | null>(null);
  const isEmbedded = useIsEmbeddedPreview();
  const isEmbeddedRef = useRef<boolean>(isEmbedded);
  useEffect(() => {
    isEmbeddedRef.current = isEmbedded;
  }, [isEmbedded]);
  const spritePoolRef = useRef<HTMLCanvasElement[]>([]);
  const spriteCacheRef = useRef<Map<string, HTMLCanvasElement>>(new Map());
  const cardBackSpriteRef = useRef<HTMLCanvasElement | null>(null);
  const orbitPoolRef = useRef<OrbitCardConfig[]>([]);
  const streamPoolRef = useRef<DualStreamCard[]>([]);
  const activeBoxGeomRef = useRef<BoxApertureGeometry>(
    createCanonicalBoxApertureGeometry(Boolean(isGrandPrize), LOGICAL_WIDTH, LOGICAL_HEIGHT)
  );
  const cachedFrontWallClipRef = useRef<{
    geom: BoxApertureGeometry | null;
    path: Path2D | null;
  }>({ geom: null, path: null });
  const settingsRef = useRef<DrawAnimationSettings>(sanitizeAnimationSettings(animationSettings));
  const isGrandPrizeRef = useRef<boolean>(Boolean(isGrandPrize));
  isGrandPrizeRef.current = Boolean(isGrandPrize);
  const multiWinnerCountRef = useRef<number>(Math.max(1, multiWinnerCount));
  multiWinnerCountRef.current = Math.max(1, multiWinnerCount);
  const isPausedRef = useRef<boolean>(Boolean(isPaused));
  isPausedRef.current = Boolean(isPaused);
  const [preloadedDbBibs, setPreloadedDbBibs] = useState<string[]>([]);

  const safeOrbitDirection =
    animationSettings.orbitDirection === 'counterclockwise' ? 'counterclockwise' : 'clockwise';
  const shouldPreloadDbBibs =
    activeScene === 'DRAW_PREPARATION' || activeScene === 'READY';

  // Preload actual participant bib numbers locally in memory from Central Server once per draw preparation
  useEffect(() => {
    if (isEmbedded && sampleBibs.length > 0) return undefined;
    let cancelled = false;
    const loadBibs = async () => {
      try {
        if (getAuthToken() && !isEmbedded) {
          const participants = await StorageService.getParticipants(undefined, undefined, 'eligible');
          if (cancelled || !Array.isArray(participants)) return;
          const bibs = participants
            .map((p) => String(p.bib_number ?? '').trim())
            .filter(Boolean);
          if (bibs.length > 0) setPreloadedDbBibs(bibs);
        } else {
          const pub = await StorageService.getStagePublicData();
          if (cancelled || !pub) return;
          const bibs = (pub.sample_bibs || []).map((b) => String(b).trim()).filter(Boolean);
          if (bibs.length > 0) setPreloadedDbBibs(bibs);
        }
      } catch {
        // Ignore storage read errors in isolated preview contexts
      }
    };
    void loadBibs();
    return () => {
      cancelled = true;
    };
  }, [shouldPreloadDbBibs, isEmbedded, sampleBibs.length]);

  useEffect(() => {
    const clean = sanitizeAnimationSettings(animationSettings);
    settingsRef.current = clean;
    const mergedBibs = Array.from(
      new Set([...sampleBibs, ...preloadedDbBibs].map((b) => String(b).trim()).filter(Boolean))
    );
    const visualCount = resolveVisualOrbitCardCount(clean, mergedBibs.length || undefined);
    orbitPoolRef.current = createOrbitCardPool(
      visualCount,
      mergedBibs,
      Math.max(1, spritePoolRef.current.length || 96)
    );
    const sched = resolveDrawSchedule(clean);
    const totalIntakeSec = sched.orbitSec + sched.convergenceSec;
    const canonicalGeom = createCanonicalBoxApertureGeometry(
      Boolean(isGrandPrize),
      LOGICAL_WIDTH,
      LOGICAL_HEIGHT
    );
    activeBoxGeomRef.current = canonicalGeom;
    streamPoolRef.current = createDualStreamCardPool(
      Math.max(48, Math.min(240, visualCount)),
      mergedBibs,
      Math.max(1, spritePoolRef.current.length || 96),
      totalIntakeSec,
      canonicalGeom,
      clean.orbitSpeed / 100
    );
  }, [
    animationSettings.orbitDuration,
    animationSettings.orbitSpeed,
    animationSettings.convergenceDuration,
    animationSettings.bibCardDensity,
    animationSettings.orbitalBibDensity,
    animationSettings.renderingQuality,
    animationSettings.animationPreset,
    animationSettings.orbitDirection,
    animationSettings.boxShakeDuration,
    animationSettings.boxLightIntensity,
    animationSettings.goldParticleIntensity,
    animationSettings.celebrationDuration,
    animationSettings,
    sampleBibs,
    preloadedDbBibs,
    isGrandPrize,
  ]);

  // Pre-render up to 96 distinct real participant bib sprites using persistent cache (zero main-thread freeze per draw)
  useEffect(() => {
    if (typeof document === 'undefined') return;
    const uniqueRealBibs = Array.from(
      new Set(
        [...sampleBibs, ...preloadedDbBibs]
          .map((b) => String(b).trim())
          .filter(Boolean)
      )
    );

    const maxSprites = 96;
    let selectedBibs: string[];

    if (uniqueRealBibs.length > 0) {
      // Sample evenly across the entire real participant database list
      if (uniqueRealBibs.length <= maxSprites) {
        selectedBibs = uniqueRealBibs;
      } else {
        selectedBibs = [];
        const step = uniqueRealBibs.length / maxSprites;
        for (let i = 0; i < maxSprites; i++) {
          selectedBibs.push(uniqueRealBibs[Math.floor(i * step)]);
        }
      }
    } else {
      selectedBibs = Array.from({ length: 48 }, (_, idx) =>
        String(idx + 1).padStart(6, '0')
      );
    }

    // Ensure the actual winningBib is also represented among the real participant bibs
    const combined =
      winningBib && winningBib !== '000000' && !selectedBibs.includes(winningBib)
        ? [winningBib, ...selectedBibs.slice(0, maxSprites - 1)]
        : selectedBibs;

    const cache = spriteCacheRef.current;
    // Evict oldest cache entries if cache grows beyond 180 bibs across many draws
    if (cache.size > 180) {
      const keys = Array.from(cache.keys());
      for (let k = 0; k < keys.length - 120; k++) {
        cache.delete(keys[k]);
      }
    }

    const sprites = combined.map((bib, idx) => {
      const useGreenStripe = idx % 2 === 1;
      const cacheKey = `${bib}:${useGreenStripe ? 'g' : 'b'}`;
      let sprite = cache.get(cacheKey);
      if (!sprite) {
        sprite = createBibSprite(bib, SHORT_CATEGORIES[idx % SHORT_CATEGORIES.length], useGreenStripe);
        cache.set(cacheKey, sprite);
      }
      return sprite;
    });
    spritePoolRef.current = sprites;
    const visualCount = resolveVisualOrbitCardCount(settingsRef.current, combined.length);
    orbitPoolRef.current = createOrbitCardPool(
      visualCount,
      combined,
      sprites.length
    );
    const totalIntakeSec =
      settingsRef.current.orbitDuration + settingsRef.current.convergenceDuration;
    streamPoolRef.current = createDualStreamCardPool(
      Math.max(48, Math.min(240, visualCount)),
      combined,
      sprites.length,
      totalIntakeSec,
      activeBoxGeomRef.current,
      settingsRef.current.orbitSpeed / 100
    );
  }, [sampleBibs, preloadedDbBibs, winningBib]);

  useEffect(() => {
    const backCanvas = backCanvasRef.current;
    const frontCanvas = frontCanvasRef.current;
    if (!backCanvas || !frontCanvas) return;

    const backCtx = backCanvas.getContext('2d');
    const frontCtx = frontCanvas.getContext('2d');
    if (!backCtx || !frontCtx) return;

    // Pre-allocated burst particle pool (zero GC churn during 4K playback; 260 slots for Epic Grand Prize waves)
    const burstPool: BurstParticle[] = Array.from({ length: 260 }, (_, i) => ({
      active: false,
      x: STAGE_CENTER_X,
      y: BOX_THROAT_Y,
      vx: 0,
      vy: 0,
      size: 4,
      alpha: 0,
      decay: 0.012,
      color: BURST_COLORS[i % BURST_COLORS.length],
      rotation: 0,
      vRot: 0,
      isRibbonShard: i % 3 !== 0,
      shapeType: i % 5 === 0 ? 'star' : i % 3 !== 0 ? 'ribbon' : 'circle',
      gravityFactor: 1,
      swayPhase: (i * 0.73) % (Math.PI * 2),
      swayAmp: i % 3 !== 0 ? 0.55 : 0.28,
    }));

    // Pre-allocated subtle rising golden seam sparks for Scene 03 Box Anticipation
    const sparkPool: SeamSpark[] = Array.from({ length: 28 }, () => ({
      active: false,
      x: STAGE_CENTER_X,
      y: BOX_THROAT_Y,
      vx: 0,
      vy: 0,
      alpha: 0,
      size: 2.5,
    }));

    // Pre-allocated render sort buffers (reused every frame without allocating arrays)
    const backItems: PooledRenderItem[] = Array.from({ length: 240 }, () => ({
      spriteIdx: 0,
      prevSpriteIdx: 0,
      transitionProgress: 1,
      transform: {
        x: 0,
        y: 0,
        z3d: 0,
        scale: 1,
        rotationRad: 0,
        alpha: 0,
        depthZ: 0,
        isBehindBox: true,
      },
    }));
    const frontItems: PooledRenderItem[] = Array.from({ length: 240 }, () => ({
      spriteIdx: 0,
      prevSpriteIdx: 0,
      transitionProgress: 1,
      transform: {
        x: 0,
        y: 0,
        z3d: 0,
        scale: 1,
        rotationRad: 0,
        alpha: 0,
        depthZ: 0,
        isBehindBox: false,
      },
    }));

    // Per-card sprite assignment buffers for 500ms non-duplicate real participant bib randomization
    const currentCardSprites = new Int32Array(240);
    const previousCardSprites = new Int32Array(240);
    for (let i = 0; i < 240; i++) {
      currentCardSprites[i] = i;
      previousCardSprites[i] = i;
    }

    const shuffleCardBibSprites = (spriteCount: number, cardCount: number, stepSeed: number) => {
      if (spriteCount <= 0) return;
      for (let i = 0; i < cardCount; i++) {
        previousCardSprites[i] = currentCardSprites[i];
      }
      // Build a non-duplicate permutation of [0 .. spriteCount - 1] so no two visible cards show the same bib in the same frame
      const indices: number[] = Array.from({ length: spriteCount }, (_, idx) => idx);
      let seed = (stepSeed * 1664525 + 1013904223) >>> 0;
      for (let i = indices.length - 1; i > 0; i--) {
        seed = (seed * 1664525 + 1013904223) >>> 0;
        const j = seed % (i + 1);
        const tmp = indices[i];
        indices[i] = indices[j];
        indices[j] = tmp;
      }
      for (let i = 0; i < cardCount; i++) {
        let nextIdx = indices[i % indices.length];
        if (spriteCount > cardCount && nextIdx === previousCardSprites[i]) {
          nextIdx = indices[(i + 1) % indices.length];
        }
        currentCardSprites[i] = nextIdx;
      }
    };

    const engine = {
      rafId: 0,
      adaptiveFactor: 1,
      slowFramesCount: 0,
      lastFrameTime: performance.now(),
      runStartTimeMs: performance.now(),
      lastSeenRunId: -1,
      lastGeomMeasureTimeMs: -1000,
      lastGeomRunId: -1,
      cachedBoxEl: null as HTMLElement | null,
      cachedLidEl: null as HTMLElement | null,
      wasDirtyBack: true,
      wasDirtyFront: true,
      orbitElapsedSec: 0,
      lastBibShuffleStep: -1,
      lastSeenBurstCount: orbitStateRef.current?.burstTriggerCount ?? 0,
      lastSeenCelebrationId: orbitStateRef.current?.celebrationRunId ?? 0,
      celebrationRemainingSec: 0,
      celebrationElapsedSec: 99,
      grandWavesFiredCount: 0,
      grandTopShowerActiveSec: 0,
      grandTopShowerAccumulator: 0,
      celebrationSpawnAccumulator: 0,
      idleSecondaryBurstAccumulator: 0,
      idleAmbientShimmerAccumulator: 0,
      sparkSpawnAccumulator: 0,
      backingScaleX: 1,
      backingScaleY: 1,
      lastQualitySetting: settingsRef.current.renderingQuality,
    };

    const getCachedFrontWallClipPath = (boxGeom: BoxApertureGeometry): Path2D | null => {
      if (typeof Path2D === 'undefined' || boxGeom.frontWallMask.length < 3) {
        return null;
      }
      if (cachedFrontWallClipRef.current.geom === boxGeom) {
        return cachedFrontWallClipRef.current.path;
      }
      const mask = boxGeom.frontWallMask;
      const path = new Path2D();
      path.rect(0, 0, LOGICAL_WIDTH, LOGICAL_HEIGHT);
      path.moveTo(mask[0][0], mask[0][1]);
      for (let m = 1; m < mask.length; m++) {
        path.lineTo(mask[m][0], mask[m][1]);
      }
      path.closePath();
      cachedFrontWallClipRef.current = { geom: boxGeom, path };
      return path;
    };

    const measureActiveBoxGeom = (nowMs: number, runId: number, force: boolean = false): BoxApertureGeometry => {
      // Throttle DOM bounding-box reads (max 4 Hz + immediate on run start / resize) to avoid 60 FPS forced layout thrashing
      if (
        !force &&
        runId === engine.lastGeomRunId &&
        nowMs - engine.lastGeomMeasureTimeMs < 250
      ) {
        return activeBoxGeomRef.current;
      }
      engine.lastGeomMeasureTimeMs = nowMs;
      engine.lastGeomRunId = runId;

      if (!engine.cachedBoxEl || !engine.cachedBoxEl.isConnected) {
        const host = frontCanvas.parentElement;
        engine.cachedBoxEl = host?.querySelector('[data-testid="draw-box"]') as HTMLElement | null;
        engine.cachedLidEl = engine.cachedBoxEl?.querySelector('.gift-box-lid-layer') as HTMLElement | null;
      }
      const boxEl = engine.cachedBoxEl;
      if (boxEl) {
        const boxRect = boxEl.getBoundingClientRect();
        const canvasRect = frontCanvas.getBoundingClientRect();
        if (boxRect.width > 10 && canvasRect.width > 10) {
          const lidEl = engine.cachedLidEl;
          const lidRect = lidEl && lidEl.isConnected ? lidEl.getBoundingClientRect() : null;
          const geom = computeBoxOpeningGeometryFromRects(
            boxRect,
            canvasRect,
            LOGICAL_WIDTH,
            LOGICAL_HEIGHT,
            lidRect
          );
          activeBoxGeomRef.current = geom;
          return geom;
        }
      }
      return activeBoxGeomRef.current;
    };

    const syncCanvasResolution = () => {
      if (isEmbeddedRef.current) {
        const targetW = 768;
        const targetH = 368;
        for (const cv of [backCanvas, frontCanvas]) {
          if (cv.width !== targetW || cv.height !== targetH) {
            cv.width = targetW;
            cv.height = targetH;
          }
        }
        engine.backingScaleX = frontCanvas.width / LOGICAL_WIDTH;
        engine.backingScaleY = frontCanvas.height / LOGICAL_HEIGHT;
        engine.lastQualitySetting = settingsRef.current.renderingQuality;
        engine.lastGeomMeasureTimeMs = -1000;
        return;
      }
      const q = settingsRef.current.renderingQuality;
      const qualityCap = q === 'performance' ? 0.85 : q === 'high' ? 1.5 : 1.15;
      const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
      const viewportRatio = Math.max(
        window.innerWidth / LOGICAL_WIDTH,
        window.innerHeight / 1080
      );
      const effectiveScale = Math.min(
        qualityCap,
        Math.max(0.75, viewportRatio * dpr * engine.adaptiveFactor)
      );
      const targetW = Math.min(2560, Math.round(LOGICAL_WIDTH * effectiveScale));
      const targetH = Math.min(1228, Math.round(LOGICAL_HEIGHT * effectiveScale));

      for (const cv of [backCanvas, frontCanvas]) {
        if (cv.width !== targetW || cv.height !== targetH) {
          cv.width = targetW;
          cv.height = targetH;
        }
      }
      engine.backingScaleX = frontCanvas.width / LOGICAL_WIDTH;
      engine.backingScaleY = frontCanvas.height / LOGICAL_HEIGHT;
      engine.lastQualitySetting = q;
      engine.lastGeomMeasureTimeMs = -1000;
    };

    syncCanvasResolution();
    window.addEventListener('resize', syncCanvasResolution);

    const spawnBurstParticles = (originY: number, spreadWide: boolean) => {
      const cfg = settingsRef.current;
      const isGrand = isGrandPrizeRef.current;
      const gp = resolveGrandPrizeExperienceSettings(cfg);
      const grandActive = isGrand && gp.enabled;

      if (grandActive && !gp.confettiEnabled) {
        for (let i = 0; i < burstPool.length; i++) {
          burstPool[i].active = false;
        }
        return;
      }

      const requestedCount = resolveBurstParticleCount(cfg, isGrand);
      const maxCount = Math.min(
        burstPool.length,
        engine.adaptiveFactor < 0.85 ? Math.round(requestedCount * 0.65) : requestedCount
      );

      const confettiPalette =
        grandActive && gp.confettiColorPalette.length > 0
          ? gp.confettiColorPalette
          : BURST_COLORS;
      const particlePalette =
        grandActive && gp.particleColorPalette.length > 0
          ? gp.particleColorPalette
          : BURST_COLORS;
      const sizeScale = grandActive ? Math.max(0.5, gp.confettiSize / 100) : 1;
      const spreadScale = grandActive ? Math.max(0.5, gp.confettiSpreadIntensity / 100) : 1;
      const rotScale = grandActive ? Math.max(0.3, gp.confettiRotationSpeed / 100) : 1;
      const fallScale = grandActive ? Math.max(0.4, gp.confettiFallingSpeed / 100) : 1;
      const durScale = grandActive ? Math.max(0.45, gp.confettiDuration / 4.2) : 1;

      for (let i = 0; i < burstPool.length; i++) {
        const p = burstPool[i];
        if (i >= maxCount || maxCount <= 0) {
          p.active = false;
          continue;
        }
        const isStar = grandActive && i % 5 === 0;
        const isRibbon = !isStar && i % 3 !== 0;
        const isFlankCannon = spreadWide && i % 2 === 0;
        const sideSign = i % 4 < 2 ? -1 : 1;
        const spreadAngle =
          -Math.PI / 2 +
          (Math.random() - 0.5) * (spreadWide ? 2.1 * spreadScale : 1.55 * spreadScale);
        const speed = ((spreadWide ? 7.2 : 6.0) + Math.random() * 12.5) * spreadScale;
        p.active = true;
        p.shapeType = isStar ? 'star' : isRibbon ? 'ribbon' : 'circle';
        p.isRibbonShard = isRibbon;
        p.gravityFactor = fallScale;
        p.x = isFlankCannon
          ? STAGE_CENTER_X + sideSign * (340 + Math.random() * 220 * spreadScale)
          : STAGE_CENTER_X + (Math.random() - 0.5) * (spreadWide ? 560 * spreadScale : 150);
        p.y = (spreadWide ? 180 + Math.random() * 140 : originY) + (Math.random() - 0.5) * 28;
        p.vx = Math.cos(spreadAngle) * speed;
        p.vy = Math.sin(spreadAngle) * speed - (spreadWide ? 1.8 : 2.4);
        p.size =
          (isStar
            ? 5.2 + Math.random() * 4.4
            : isRibbon
            ? 5.5 + Math.random() * 5.0
            : 3.2 + Math.random() * 3.8) * sizeScale;
        p.alpha = 0.96;
        p.decay =
          (spreadWide ? 0.0065 + Math.random() * 0.006 : 0.009 + Math.random() * 0.009) /
          durScale;
        p.color = isStar
          ? particlePalette[i % particlePalette.length]
          : confettiPalette[i % confettiPalette.length];
        p.rotation = Math.random() * Math.PI * 2;
        p.vRot = (Math.random() - 0.5) * 0.14 * rotScale;
        p.swayPhase = Math.random() * Math.PI * 2;
        p.swayAmp = isRibbon ? 0.62 * spreadScale : 0.28;
      }
    };

    // Grand Prize Exclusive Phase 6: Secondary Confetti Waves Entering from Both Left & Right Sides
    const spawnGrandSideConfettiWave = () => {
      const cfg = settingsRef.current;
      const gp = resolveGrandPrizeExperienceSettings(cfg);
      if (!isGrandPrizeRef.current || !gp.enabled || !gp.confettiEnabled) return;

      const palette =
        gp.confettiColorPalette.length > 0 ? gp.confettiColorPalette : BURST_COLORS;
      const sizeScale = Math.max(0.5, gp.confettiSize / 100);
      const spreadScale = Math.max(0.5, gp.confettiSpreadIntensity / 100);
      const rotScale = Math.max(0.3, gp.confettiRotationSpeed / 100);
      const fallScale = Math.max(0.4, gp.confettiFallingSpeed / 100);
      const durScale = Math.max(0.45, gp.confettiDuration / 4.2);
      const waveBatch = Math.min(54, Math.max(16, Math.round(gp.confettiParticleQuantity * 0.34)));

      let spawned = 0;
      for (let i = 0; i < burstPool.length && spawned < waveBatch; i++) {
        const p = burstPool[i];
        if (p.active) continue;
        const fromLeft = spawned % 2 === 0;
        const isRibbon = spawned % 3 !== 0;
        p.active = true;
        p.shapeType = isRibbon ? 'ribbon' : 'circle';
        p.isRibbonShard = isRibbon;
        p.gravityFactor = fallScale;
        p.x = fromLeft ? 40 + Math.random() * 140 : LOGICAL_WIDTH - 40 - Math.random() * 140;
        p.y = 140 + Math.random() * 340;
        const dirSign = fromLeft ? 1 : -1;
        const baseVx = (6.8 + Math.random() * 7.5) * spreadScale * dirSign;
        const baseVy = -(4.8 + Math.random() * 6.2) * spreadScale;
        p.vx = baseVx;
        p.vy = baseVy;
        p.size = (isRibbon ? 5.8 + Math.random() * 4.5 : 3.6 + Math.random() * 3.2) * sizeScale;
        p.alpha = 0.96;
        p.decay = (0.0058 + Math.random() * 0.005) / durScale;
        p.color = palette[(i + spawned) % palette.length];
        p.rotation = Math.random() * Math.PI * 2;
        p.vRot = (Math.random() - 0.5) * 0.16 * rotScale;
        p.swayPhase = Math.random() * Math.PI * 2;
        p.swayAmp = isRibbon ? 0.65 : 0.3;
        spawned += 1;
      }
    };

    // Grand Prize Exclusive Phase 7: Golden Particle Showers from the Top & Sparkling Stars
    const spawnGrandGoldenTopShower = () => {
      const cfg = settingsRef.current;
      const gp = resolveGrandPrizeExperienceSettings(cfg);
      if (!isGrandPrizeRef.current || !gp.enabled || gp.goldenParticleQuantity <= 0) return;

      const palette =
        gp.particleColorPalette.length > 0 ? gp.particleColorPalette : ['#F5B942', '#FDE68A', '#FFFFFF'];
      const fallScale = Math.max(0.4, gp.confettiFallingSpeed / 100);
      const sizeScale = Math.max(0.5, gp.confettiSize / 100);
      const sparkleAlpha = Math.max(0.35, gp.sparkleIntensity / 100);

      for (let i = 0; i < burstPool.length; i++) {
        const p = burstPool[i];
        if (!p.active) {
          const isStar = i % 2 === 0;
          p.active = true;
          p.shapeType = isStar ? 'star' : 'gold-shower';
          p.isRibbonShard = false;
          p.gravityFactor = fallScale * 0.55;
          p.x = 120 + Math.random() * (LOGICAL_WIDTH - 240);
          p.y = -12 + Math.random() * 64;
          p.vx = (Math.random() - 0.5) * 1.2;
          p.vy = (1.6 + Math.random() * 2.4) * fallScale;
          p.size = (isStar ? 5.2 + Math.random() * 4.2 : 3.2 + Math.random() * 2.8) * sizeScale;
          p.alpha = Math.min(1, (0.78 + Math.random() * 0.22) * sparkleAlpha);
          p.decay = 0.0052 + Math.random() * 0.0045;
          p.color = palette[i % palette.length];
          p.rotation = Math.random() * Math.PI * 2;
          p.vRot = (Math.random() - 0.5) * 0.06;
          p.swayPhase = Math.random() * Math.PI * 2;
          p.swayAmp = 0.42;
          break;
        }
      }
    };

    const spawnCelebrationShimmer = (subtleIdleMode: boolean = false) => {
      const cfg = settingsRef.current;
      const isGrand = isGrandPrizeRef.current;
      const gp = resolveGrandPrizeExperienceSettings(cfg);
      const grandActive = isGrand && gp.enabled;

      if (grandActive && subtleIdleMode && !gp.enableContinuousAmbientParticles) return;
      if (!grandActive && cfg.goldParticleIntensity <= 0) return;
      if (grandActive && gp.goldenParticleQuantity <= 0 && !gp.confettiEnabled) return;

      const palette =
        grandActive && gp.particleColorPalette.length > 0
          ? gp.particleColorPalette
          : BURST_COLORS;
      const intensityRatio = grandActive
        ? Math.max(0.35, gp.sparkleIntensity / 100)
        : cfg.goldParticleIntensity / 100;

      for (let i = 0; i < burstPool.length; i++) {
        const p = burstPool[i];
        if (!p.active) {
          const sideSign = i % 2 === 0 ? -1 : 1;
          const isStar = grandActive && i % 3 === 0;
          p.active = true;
          p.shapeType = isStar ? 'star' : p.isRibbonShard ? 'ribbon' : 'circle';
          p.gravityFactor = grandActive ? Math.max(0.4, gp.confettiFallingSpeed / 100) : 1;
          // Position ambient celebration particles around the outer flanks so they frame the Winner Card
          p.x = subtleIdleMode
            ? STAGE_CENTER_X + sideSign * (340 + Math.random() * 320)
            : STAGE_CENTER_X + (Math.random() - 0.5) * 760;
          p.y = subtleIdleMode ? 120 + Math.random() * 480 : 100 + Math.random() * 420;
          p.vx = (Math.random() - 0.5) * (subtleIdleMode ? 0.9 : 1.6);
          p.vy = subtleIdleMode ? 0.9 + Math.random() * 1.4 : 1.2 + Math.random() * 2.0;
          p.size = p.isRibbonShard ? 4.8 + Math.random() * 3.6 : 2.6 + Math.random() * 2.8;
          p.alpha = (subtleIdleMode ? 0.68 : 0.88) * intensityRatio;
          p.decay = subtleIdleMode ? 0.007 + Math.random() * 0.005 : 0.009 + Math.random() * 0.007;
          p.color = palette[i % palette.length];
          p.rotation = Math.random() * Math.PI * 2;
          p.vRot = (Math.random() - 0.5) * 0.08;
          p.swayPhase = Math.random() * Math.PI * 2;
          p.swayAmp = p.isRibbonShard ? 0.48 : 0.22;
          break;
        }
      }
    };

    const spawnSecondaryMicroBurst = () => {
      const cfg = settingsRef.current;
      const isGrand = isGrandPrizeRef.current;
      const gp = resolveGrandPrizeExperienceSettings(cfg);
      const grandActive = isGrand && gp.enabled;

      if (grandActive && !gp.enableContinuousAmbientParticles) return;
      if (!grandActive && cfg.goldParticleIntensity <= 0) return;

      const palette =
        grandActive && gp.confettiColorPalette.length > 0
          ? gp.confettiColorPalette
          : BURST_COLORS;
      let spawned = 0;
      const targetMicroCount = grandActive ? 22 : 14;
      for (let i = 0; i < burstPool.length && spawned < targetMicroCount; i++) {
        const p = burstPool[i];
        if (p.active) continue;
        const sideSign = spawned % 2 === 0 ? -1 : 1;
        const angle = -Math.PI / 2 + sideSign * (0.22 + Math.random() * 0.35);
        const speed = 4.2 + Math.random() * 4.8;
        p.active = true;
        p.shapeType = grandActive && spawned % 3 === 0 ? 'star' : p.isRibbonShard ? 'ribbon' : 'circle';
        p.gravityFactor = grandActive ? Math.max(0.4, gp.confettiFallingSpeed / 100) : 1;
        p.x = STAGE_CENTER_X + sideSign * (350 + Math.random() * 140);
        p.y = 260 + (Math.random() - 0.5) * 60;
        p.vx = Math.cos(angle) * speed;
        p.vy = Math.sin(angle) * speed;
        p.size = p.isRibbonShard ? 4.8 + Math.random() * 3.2 : 2.8 + Math.random() * 2.4;
        p.alpha = 0.82 * (grandActive ? Math.max(0.45, gp.sparkleIntensity / 100) : cfg.goldParticleIntensity / 100);
        p.decay = 0.008 + Math.random() * 0.006;
        p.color = palette[(i + spawned) % palette.length];
        p.rotation = Math.random() * Math.PI * 2;
        p.vRot = (Math.random() - 0.5) * 0.1;
        p.swayPhase = Math.random() * Math.PI * 2;
        p.swayAmp = p.isRibbonShard ? 0.52 : 0.25;
        spawned += 1;
      }
    };

    const drawOrbitSpriteList = (
      ctx: CanvasRenderingContext2D,
      items: PooledRenderItem[],
      count: number,
      sprites: HTMLCanvasElement[],
      boxGeom: BoxApertureGeometry
    ) => {
      if (count <= 0 || sprites.length === 0) return;

      // Insertion sort on depthZ (-1 back -> +1 front) — zero allocations and O(N) on nearly-sorted pools
      for (let i = 1; i < count; i++) {
        const keySprite = items[i].spriteIdx;
        const keyPrevSprite = items[i].prevSpriteIdx;
        const keyTransProg = items[i].transitionProgress;
        const keyTx = items[i].transform;
        let j = i - 1;
        while (j >= 0 && items[j].transform.depthZ > keyTx.depthZ) {
          items[j + 1].spriteIdx = items[j].spriteIdx;
          items[j + 1].prevSpriteIdx = items[j].prevSpriteIdx;
          items[j + 1].transitionProgress = items[j].transitionProgress;
          items[j + 1].transform = items[j].transform;
          j--;
        }
        items[j + 1].spriteIdx = keySprite;
        items[j + 1].prevSpriteIdx = keyPrevSprite;
        items[j + 1].transitionProgress = keyTransProg;
        items[j + 1].transform = keyTx;
      }

      const baseDrawW = CARD_LOGICAL_W + SPRITE_PAD * 2;
      const baseDrawH = CARD_LOGICAL_H + SPRITE_PAD * 2;
      const activePreset = settingsRef.current.animationPreset ?? 'floating-bib-cards';
      const hasClipMask = boxGeom.frontWallMask.length >= 3;
      const cachedClipPath = hasClipMask ? getCachedFrontWallClipPath(boxGeom) : null;
      let isClipActive = false;

      const enterClip = () => {
        if (isClipActive || !hasClipMask) return;
        ctx.save();
        if (cachedClipPath) {
          ctx.clip(cachedClipPath, 'evenodd');
        } else {
          const mask = boxGeom.frontWallMask;
          ctx.beginPath();
          ctx.rect(0, 0, LOGICAL_WIDTH, LOGICAL_HEIGHT);
          ctx.moveTo(mask[0][0], mask[0][1]);
          for (let m = 1; m < mask.length; m++) {
            ctx.lineTo(mask[m][0], mask[m][1]);
          }
          ctx.closePath();
          ctx.clip('evenodd');
        }
        isClipActive = true;
      };

      const exitClip = () => {
        if (!isClipActive) return;
        ctx.restore();
        isClipActive = false;
      };

      for (let i = 0; i < count; i++) {
        const item = items[i];
        const t = item.transform;
        if (t.alpha <= 0.01 || t.scale <= 0.04) continue;

        const wantClip = Boolean(t.clipToBoxInterior && hasClipMask);
        if (wantClip !== isClipActive) {
          if (wantClip) enterClip();
          else exitClip();
        }

        const img = sprites[item.spriteIdx % sprites.length];
        const trProg = item.transitionProgress;
        // Subtle smooth scale pulse during 500ms number transition
        const pulseScale =
          trProg < 1 ? 1 + Math.sin(trProg * Math.PI) * 0.035 : 1;

        ctx.save();
        ctx.translate(t.x, t.y);
        if (Math.abs(t.rotationRad) > 0.002) {
          ctx.rotate(t.rotationRad);
        }
        if (activePreset !== 'floating-bib-cards') {
          renderPresetCardAccent(ctx, activePreset, t);
        }
        if (t.flipScaleX !== undefined || t.flipScaleY !== undefined) {
          ctx.scale(t.flipScaleX ?? 1, t.flipScaleY ?? 1);
        }
        const w = baseDrawW * t.scale * pulseScale;
        const h = baseDrawH * t.scale * pulseScale;

        if (t.showCardBack) {
          if (!cardBackSpriteRef.current) {
            cardBackSpriteRef.current = createBibCardBackSprite();
          }
          ctx.globalAlpha = t.alpha;
          ctx.drawImage(cardBackSpriteRef.current, -w * 0.5, -h * 0.5, w, h);
        } else if (trProg < 1 && item.prevSpriteIdx !== item.spriteIdx) {
          const prevImg = sprites[item.prevSpriteIdx % sprites.length];
          ctx.globalAlpha = t.alpha * (1 - trProg);
          ctx.drawImage(prevImg, -w * 0.5, -h * 0.5, w, h);
          ctx.globalAlpha = t.alpha * trProg;
          ctx.drawImage(img, -w * 0.5, -h * 0.5, w, h);
        } else {
          ctx.globalAlpha = t.alpha;
          ctx.drawImage(img, -w * 0.5, -h * 0.5, w, h);
        }

        // Subtle specular edge glint when a 3D flipping card rotates nearly edge-on to stage lights
        if (t.flipScaleX !== undefined && t.flipScaleX < 0.24) {
          ctx.globalAlpha = t.alpha * ((0.24 - t.flipScaleX) / 0.24) * 0.55;
          ctx.fillStyle = '#fde68a';
          ctx.fillRect(-w * 0.46, -h * 0.46, w * 0.92, h * 0.92);
        }
        ctx.restore();
      }

      exitClip();
    };

    let lastEmbeddedTickMs = 0;
    const tick = (now: number) => {
      if (isPausedRef.current || (typeof document !== 'undefined' && document.hidden)) {
        engine.lastFrameTime = now;
        engine.rafId = window.requestAnimationFrame(tick);
        return;
      }
      if (isEmbeddedRef.current && now - lastEmbeddedTickMs < 33) {
        engine.rafId = window.requestAnimationFrame(tick);
        return;
      }
      lastEmbeddedTickMs = now;
      const dtMs = Math.min(50, Math.max(2, now - engine.lastFrameTime));
      engine.lastFrameTime = now;
      const dtSec = dtMs / 1000;
      const dtNorm = dtMs / 16.667;

      const cfg = settingsRef.current;
      if (cfg.renderingQuality !== engine.lastQualitySetting) {
        syncCanvasResolution();
      }

      // Adaptive performance guard for high-DPI / 4K displays
      if (dtMs > 22 && engine.adaptiveFactor > 0.72) {
        engine.slowFramesCount += 1;
        if (engine.slowFramesCount > 18) {
          engine.adaptiveFactor = 0.75;
          engine.slowFramesCount = 0;
          syncCanvasResolution();
        }
      } else if (dtMs < 17.5 && engine.slowFramesCount > 0) {
        engine.slowFramesCount -= 1;
      }

      const orbit = orbitStateRef.current;

      // Opt-in dev/verification debug overlay (?debugIntake=true or window.__DEBUG_INTAKE__ = true)
      const isDebugIntake =
        typeof window !== 'undefined' &&
        ((window as unknown as { __DEBUG_INTAKE__?: boolean }).__DEBUG_INTAKE__ === true ||
          (typeof window.location !== 'undefined' &&
            (() => {
              const param = new URLSearchParams(window.location.search).get('debugIntake');
              return param === 'true' || param === '1';
            })()));

      const hasOrbitStream = Boolean(orbit && orbit.active && orbit.streamAlpha > 0.01);
      const hasSparkWork = (orbit?.seamSparkIntensity ?? 0) > 0.05;

      if (engine.wasDirtyBack || hasOrbitStream) {
        backCtx.setTransform(engine.backingScaleX, 0, 0, engine.backingScaleY, 0, 0);
        backCtx.clearRect(0, 0, LOGICAL_WIDTH, LOGICAL_HEIGHT);
        engine.wasDirtyBack = hasOrbitStream;
      }

      if (engine.wasDirtyFront || hasOrbitStream || hasSparkWork || isDebugIntake) {
        frontCtx.setTransform(engine.backingScaleX, 0, 0, engine.backingScaleY, 0, 0);
        frontCtx.clearRect(0, 0, LOGICAL_WIDTH, LOGICAL_HEIGHT);
        engine.wasDirtyFront = hasOrbitStream || hasSparkWork || isDebugIntake;
      }

      const currentRunId = orbit?.conveyorRunId ?? -1;
      const activeGeom =
        hasOrbitStream || isDebugIntake
          ? measureActiveBoxGeom(now, currentRunId, currentRunId !== engine.lastSeenRunId)
          : activeBoxGeomRef.current;

      // Trigger particle burst on vertical lid opening
      if (orbit && orbit.burstTriggerCount !== engine.lastSeenBurstCount) {
        engine.lastSeenBurstCount = orbit.burstTriggerCount;
        spawnBurstParticles(activeGeom.centerY + 42, false);
      }

      // Trigger celebratory confetti burst ONLY when Stage E (CELEBRATION) increments celebrationRunId
      const isGrand = isGrandPrizeRef.current;
      const gp = resolveGrandPrizeExperienceSettings(cfg);
      const grandActive = isGrand && gp.enabled;

      if (orbit && orbit.celebrationRunId !== engine.lastSeenCelebrationId) {
        engine.lastSeenCelebrationId = orbit.celebrationRunId;
        engine.celebrationElapsedSec = 0;
        engine.grandWavesFiredCount = 0;
        engine.celebrationRemainingSec = grandActive
          ? Math.max(1.0, gp.initialCelebrationDuration)
          : Math.min(2.2, cfg.celebrationDuration * 0.65);
        engine.grandTopShowerActiveSec = grandActive
          ? Math.max(1.2, gp.confettiDuration)
          : 0;
        engine.grandTopShowerAccumulator = 0;
        engine.idleSecondaryBurstAccumulator = 0;
        engine.idleAmbientShimmerAccumulator = 0;
        spawnBurstParticles(280, true);
      }

      if (engine.celebrationElapsedSec < 20) {
        engine.celebrationElapsedSec += dtSec;

        // Grand Prize Phase 6: Secondary Confetti Waves from Left & Right Sides
        if (
          grandActive &&
          gp.confettiEnabled &&
          engine.grandWavesFiredCount < gp.celebrationWavesCount
        ) {
          const nextWaveTriggerSec =
            gp.confettiWaveTiming + engine.grandWavesFiredCount * gp.confettiWaveInterval;
          if (engine.celebrationElapsedSec >= nextWaveTriggerSec) {
            engine.grandWavesFiredCount += 1;
            spawnGrandSideConfettiWave();
          }
        }

        // Grand Prize Phase 7: Golden Particle Showers from the Top & Sparkling Stars
        if (
          grandActive &&
          engine.celebrationElapsedSec >= gp.secondaryParticleTiming &&
          engine.grandTopShowerActiveSec > 0
        ) {
          engine.grandTopShowerActiveSec = Math.max(0, engine.grandTopShowerActiveSec - dtSec);
          const showerRate = Math.max(4, Math.round(gp.goldenParticleQuantity * 0.35));
          engine.grandTopShowerAccumulator += dtSec * showerRate;
          while (engine.grandTopShowerAccumulator >= 1) {
            engine.grandTopShowerAccumulator -= 1;
            spawnGrandGoldenTopShower();
          }
        }
      }

      if (engine.celebrationRemainingSec > 0) {
        engine.celebrationRemainingSec = Math.max(0, engine.celebrationRemainingSec - dtSec);
        engine.celebrationSpawnAccumulator += dtSec;
        const pIntensity = grandActive ? gp.sparkleIntensity : cfg.goldParticleIntensity;
        const spawnEvery = Math.max(0.05, 0.16 - (pIntensity / 100) * 0.09);
        while (engine.celebrationSpawnAccumulator >= spawnEvery) {
          engine.celebrationSpawnAccumulator -= spawnEvery;
          spawnCelebrationShimmer(false);
        }
      } else if (orbit?.winnerIdleCelebrationActive) {
        // Post-celebration WINNER_IDLE: subtle ambient celebration + small secondary bursts at long intervals (~5.8s)
        engine.idleAmbientShimmerAccumulator += dtSec;
        const idleInterval = grandActive ? 0.24 : 0.34;
        if (engine.idleAmbientShimmerAccumulator >= idleInterval) {
          engine.idleAmbientShimmerAccumulator -= idleInterval;
          spawnCelebrationShimmer(true);
        }
        engine.idleSecondaryBurstAccumulator += dtSec;
        const microBurstPeriod = grandActive ? 4.4 : 5.8;
        if (engine.idleSecondaryBurstAccumulator >= microBurstPeriod) {
          engine.idleSecondaryBurstAccumulator -= microBurstPeriod;
          spawnSecondaryMicroBurst();
        }
      } else {
        engine.idleSecondaryBurstAccumulator = 0;
        engine.idleAmbientShimmerAccumulator = 0;
      }

      // -----------------------------------------------------------------------
      // 1. SCENES 01 & 02: INWARD DUAL-STREAM BIB FLIGHT INTO REAL BOX CAVITY
      // -----------------------------------------------------------------------
      if (orbit && orbit.active && orbit.streamAlpha > 0.01) {
        if (orbit.conveyorRunId !== engine.lastSeenRunId) {
          engine.lastSeenRunId = orbit.conveyorRunId;
          engine.runStartTimeMs = now;
          engine.orbitElapsedSec = 0;
          engine.lastBibShuffleStep = -1;
        } else {
          // Wall-clock synchronized elapsed time so all cards enter before tSeal even under frame drops
          engine.orbitElapsedSec = Math.max(0, (now - engine.runStartTimeMs) / 1000);
        }

        const kinematics = computeOrbitPhaseKinematics(engine.orbitElapsedSec, cfg);
        orbit.convergence = kinematics.convergenceProgress;

        const pool = orbitPoolRef.current;
        const streamPool = streamPoolRef.current;
        const sprites = spritePoolRef.current;

        // Every 500 ms (`BIB_SHUFFLE_INTERVAL_SEC = 0.5`), randomize displayed participant bib numbers
        // across all visible cards without duplicates in the same animation frame!
        const totalCards = Math.max(pool.length, streamPool.length);
        const shuffleStep = Math.floor(engine.orbitElapsedSec / BIB_SHUFFLE_INTERVAL_SEC);
        if (shuffleStep !== engine.lastBibShuffleStep && sprites.length > 0) {
          engine.lastBibShuffleStep = shuffleStep;
          shuffleCardBibSprites(
            sprites.length,
            totalCards,
            shuffleStep + orbit.conveyorRunId * 97
          );
        }
        const stepElapsedSec =
          engine.orbitElapsedSec - shuffleStep * BIB_SHUFFLE_INTERVAL_SEC;
        const transitionProgress =
          shuffleStep === 0
            ? 1
            : Math.min(1, Math.max(0, stepElapsedSec / BIB_TRANSITION_DURATION_SEC));

        const masterAlpha = Math.min(1, Math.max(0, orbit.streamAlpha));
        const activePreset = cfg.animationPreset ?? 'floating-bib-cards';
        const stats = getDualStreamIntakeStats(streamPool, engine.orbitElapsedSec);

        let backCount = 0;
        let frontCount = 0;

        if (activePreset === 'floating-bib-cards') {
          // Preset A (Default): Original Inward Dual-Stream Cards arching from left and right into the real rectangular top cavity
          for (let i = 0; i < streamPool.length; i++) {
            const card = streamPool[i];
            const tx = sampleStreamCardTransform(card, engine.orbitElapsedSec, activeGeom);
            if (!tx) continue;

            const activeAlpha = tx.alpha * masterAlpha;
            if (activeAlpha <= 0.01) continue;
            tx.alpha = activeAlpha;

            const activeSpriteIdx =
              sprites.length > 0
                ? currentCardSprites[i % currentCardSprites.length] % sprites.length
                : card.spriteIdx;
            const prevSpriteIdx =
              sprites.length > 0
                ? previousCardSprites[i % previousCardSprites.length] % sprites.length
                : card.spriteIdx;

            if (tx.isBehindBox) {
              if (backCount < backItems.length) {
                backItems[backCount].spriteIdx = activeSpriteIdx;
                backItems[backCount].prevSpriteIdx = prevSpriteIdx;
                backItems[backCount].transitionProgress = transitionProgress;
                backItems[backCount].transform = tx;
                backCount++;
              }
            } else {
              if (frontCount < frontItems.length) {
                frontItems[frontCount].spriteIdx = activeSpriteIdx;
                frontItems[frontCount].prevSpriteIdx = prevSpriteIdx;
                frontItems[frontCount].transitionProgress = transitionProgress;
                frontItems[frontCount].transform = tx;
                frontCount++;
              }
            }
          }

          orbit.intakeComplete = stats.isComplete;
        } else {
          // Presets B–I: Render stadium atmosphere + sample 3D preset kinematics
          renderPresetAtmosphere(
            backCtx,
            frontCtx,
            activePreset,
            engine.orbitElapsedSec,
            cfg.orbitDuration,
            cfg.convergenceDuration,
            masterAlpha,
            activeGeom,
            cfg.boxShakeDuration
          );

          const cardCount = Math.max(48, streamPool.length);
          let activeVisible = 0;
          for (let i = 0; i < cardCount; i++) {
            const tx = samplePresetCardTransform(
              activePreset,
              i,
              cardCount,
              engine.orbitElapsedSec,
              cfg.orbitDuration,
              cfg.convergenceDuration,
              cfg.orbitSpeed / 100,
              cfg.orbitDirection,
              activeGeom,
              cfg.boxShakeDuration
            );
            if (!tx) continue;

            const activeAlpha = tx.alpha * masterAlpha;
            if (activeAlpha <= 0.01) continue;
            tx.alpha = activeAlpha;
            activeVisible++;

            const fallbackSpriteIdx = streamPool[i % Math.max(1, streamPool.length)]?.spriteIdx ?? i;
            const activeSpriteIdx =
              sprites.length > 0
                ? currentCardSprites[i % currentCardSprites.length] % sprites.length
                : fallbackSpriteIdx;
            const prevSpriteIdx =
              sprites.length > 0
                ? previousCardSprites[i % previousCardSprites.length] % sprites.length
                : fallbackSpriteIdx;

            if (tx.isBehindBox) {
              if (backCount < backItems.length) {
                backItems[backCount].spriteIdx = activeSpriteIdx;
                backItems[backCount].prevSpriteIdx = prevSpriteIdx;
                backItems[backCount].transitionProgress = transitionProgress;
                backItems[backCount].transform = tx;
                backCount++;
              }
            } else {
              if (frontCount < frontItems.length) {
                frontItems[frontCount].spriteIdx = activeSpriteIdx;
                frontItems[frontCount].prevSpriteIdx = prevSpriteIdx;
                frontItems[frontCount].transitionProgress = transitionProgress;
                frontItems[frontCount].transform = tx;
                frontCount++;
              }
            }
          }

          orbit.intakeComplete =
            engine.orbitElapsedSec >= cfg.orbitDuration + cfg.convergenceDuration ||
            (engine.orbitElapsedSec > cfg.orbitDuration && activeVisible === 0);
        }

        drawOrbitSpriteList(backCtx, backItems, backCount, sprites, activeGeom);
        drawOrbitSpriteList(frontCtx, frontItems, frontCount, sprites, activeGeom);

        if (isDebugIntake) {
          frontCtx.save();

          // 1. Real Rectangular Opening Quad (Left -> Back -> Right -> Front)
          const q = activeGeom.openingQuad;
          frontCtx.lineWidth = 2;
          frontCtx.setLineDash([6, 4]);
          frontCtx.strokeStyle = '#00F0FF';
          frontCtx.beginPath();
          frontCtx.moveTo(q.left[0], q.left[1]);
          frontCtx.lineTo(q.back[0], q.back[1]);
          frontCtx.lineTo(q.right[0], q.right[1]);
          frontCtx.lineTo(q.front[0], q.front[1]);
          frontCtx.closePath();
          frontCtx.stroke();

          const quadPoints: Array<[string, [number, number]]> = [
            ['L', q.left],
            ['B', q.back],
            ['R', q.right],
            ['F', q.front],
          ];
          frontCtx.font = '700 11px "DM Mono", monospace';
          for (const [label, pt] of quadPoints) {
            frontCtx.fillStyle = '#00F0FF';
            frontCtx.beginPath();
            frontCtx.arc(pt[0], pt[1], 4, 0, Math.PI * 2);
            frontCtx.fill();
            frontCtx.fillText(label, pt[0] + 6, pt[1] - 4);
          }

          // 2. Front Wall Occlusion Mask outline
          if (activeGeom.frontWallMask.length >= 3) {
            frontCtx.strokeStyle = 'rgba(236, 72, 153, 0.85)';
            frontCtx.lineWidth = 1.6;
            frontCtx.setLineDash([4, 3]);
            frontCtx.beginPath();
            frontCtx.moveTo(activeGeom.frontWallMask[0][0], activeGeom.frontWallMask[0][1]);
            for (let m = 1; m < activeGeom.frontWallMask.length; m++) {
              frontCtx.lineTo(activeGeom.frontWallMask[m][0], activeGeom.frontWallMask[m][1]);
            }
            frontCtx.closePath();
            frontCtx.stroke();
          }

          // 3. Lid Bottom Line, boxOpeningAnchor Crosshair, Plunge Target
          frontCtx.strokeStyle = 'rgba(56, 189, 248, 0.65)';
          frontCtx.beginPath();
          frontCtx.moveTo(activeGeom.anchor[0] - 210, activeGeom.lidBottomY);
          frontCtx.lineTo(activeGeom.anchor[0] + 210, activeGeom.lidBottomY);
          frontCtx.stroke();

          frontCtx.setLineDash([]);
          frontCtx.strokeStyle = '#F5B942';
          frontCtx.lineWidth = 2;
          frontCtx.beginPath();
          frontCtx.moveTo(activeGeom.anchor[0] - 14, activeGeom.anchor[1]);
          frontCtx.lineTo(activeGeom.anchor[0] + 14, activeGeom.anchor[1]);
          frontCtx.moveTo(activeGeom.anchor[0], activeGeom.anchor[1] - 10);
          frontCtx.lineTo(activeGeom.anchor[0], activeGeom.anchor[1] + 10);
          frontCtx.stroke();

          frontCtx.fillStyle = '#10A97D';
          frontCtx.beginPath();
          frontCtx.arc(activeGeom.throatInside[0], activeGeom.throatInside[1], 5, 0, Math.PI * 2);
          frontCtx.fill();

          // 4. Sample Left & Right Trajectories + Waypoints
          if (streamPool.length >= 2) {
            const sampleLeft = streamPool.find((c) => c.stream === 'left');
            const sampleRight = streamPool.find((c) => c.stream === 'right');

            for (const sample of [sampleLeft, sampleRight].filter(Boolean)) {
              if (!sample) continue;
              const sx = activeGeom.anchor[0] - sample.anchorOrigin[0];
              const sy = activeGeom.anchor[1] - sample.anchorOrigin[1];
              frontCtx.strokeStyle =
                sample.stream === 'left' ? 'rgba(0, 240, 255, 0.5)' : 'rgba(245, 185, 66, 0.5)';
              frontCtx.lineWidth = 1.5;
              frontCtx.beginPath();
              frontCtx.moveTo(sample.p0[0], sample.p0[1]);
              frontCtx.bezierCurveTo(
                sample.p1[0] + sx * 0.25, sample.p1[1] + sy * 0.25,
                sample.p2[0] + sx * 0.65, sample.p2[1] + sy * 0.65,
                sample.p3[0] + sx, sample.p3[1] + sy
              );
              frontCtx.lineTo(sample.p4[0] + sx, sample.p4[1] + sy);
              frontCtx.stroke();

              const waypoints: Array<[number, number]> = [
                sample.p0,
                [sample.p1[0] + sx * 0.25, sample.p1[1] + sy * 0.25],
                [sample.p2[0] + sx * 0.65, sample.p2[1] + sy * 0.65],
                [sample.p3[0] + sx, sample.p3[1] + sy],
                [sample.p4[0] + sx, sample.p4[1] + sy],
              ];
              for (let wIdx = 0; wIdx < waypoints.length; wIdx++) {
                const [wx, wy] = waypoints[wIdx];
                frontCtx.fillStyle = wIdx === 3 ? '#00F0FF' : wIdx === 4 ? '#10A97D' : '#FDE68A';
                frontCtx.beginPath();
                frontCtx.arc(wx, wy, 4, 0, Math.PI * 2);
                frontCtx.fill();
              }
            }
          }

          let behindLidCount = 0;
          let descentCount = 0;
          for (let i = 0; i < backCount; i++) {
            if (backItems[i].transform.occlusionState === 'behind-lid') behindLidCount++;
          }
          for (let i = 0; i < frontCount; i++) {
            const st = frontItems[i].transform.occlusionState;
            if (st === 'cavity-descent' || st === 'inside-occluded') descentCount++;
          }

          const hudText = `INTAKE ${stats.enteredCount}/${stats.totalCount} | Active:${stats.activeCount} BehindLid:${behindLidCount} InCavity:${descentCount} | Anchor(${activeGeom.anchor[0].toFixed(0)},${activeGeom.anchor[1].toFixed(0)}) | Complete:${stats.isComplete}`;
          frontCtx.font = '600 13px "DM Mono", monospace';
          const textW = frontCtx.measureText(hudText).width;
          frontCtx.fillStyle = 'rgba(7, 17, 31, 0.9)';
          frontCtx.fillRect(LOGICAL_WIDTH - textW - 36, 16, textW + 24, 28);
          frontCtx.strokeStyle = stats.isComplete ? '#10A97D' : '#00F0FF';
          frontCtx.strokeRect(LOGICAL_WIDTH - textW - 36, 16, textW + 24, 28);
          frontCtx.fillStyle = stats.isComplete ? '#10A97D' : '#FDE68A';
          frontCtx.fillText(hudText, LOGICAL_WIDTH - textW - 24, 34);

          frontCtx.restore();
        }
      } else if (isDebugIntake) {
        const q = activeGeom.openingQuad;
        frontCtx.save();
        frontCtx.lineWidth = 2;
        frontCtx.setLineDash([6, 4]);
        frontCtx.strokeStyle = '#00F0FF';
        frontCtx.beginPath();
        frontCtx.moveTo(q.left[0], q.left[1]);
        frontCtx.lineTo(q.back[0], q.back[1]);
        frontCtx.lineTo(q.right[0], q.right[1]);
        frontCtx.lineTo(q.front[0], q.front[1]);
        frontCtx.closePath();
        frontCtx.stroke();
        frontCtx.setLineDash([]);
        frontCtx.strokeStyle = '#F5B942';
        frontCtx.beginPath();
        frontCtx.moveTo(activeGeom.anchor[0] - 14, activeGeom.anchor[1]);
        frontCtx.lineTo(activeGeom.anchor[0] + 14, activeGeom.anchor[1]);
        frontCtx.moveTo(activeGeom.anchor[0], activeGeom.anchor[1] - 10);
        frontCtx.lineTo(activeGeom.anchor[0], activeGeom.anchor[1] + 10);
        frontCtx.stroke();
        frontCtx.restore();
      }

      // -----------------------------------------------------------------------
      // 2. SCENE 03 ANTICIPATION: SMALL GOLDEN SPARKS EMERGING FROM LID SEAM
      // -----------------------------------------------------------------------
      const sparkIntensity = orbit?.seamSparkIntensity ?? 0;
      if (sparkIntensity > 0.05 && cfg.boxLightIntensity > 0) {
        engine.sparkSpawnAccumulator += dtSec * (8 + sparkIntensity * 18);
        while (engine.sparkSpawnAccumulator >= 1) {
          engine.sparkSpawnAccumulator -= 1;
          for (let i = 0; i < sparkPool.length; i++) {
            const sp = sparkPool[i];
            if (!sp.active) {
              sp.active = true;
              sp.x = activeGeom.centerX + (Math.random() - 0.5) * (activeGeom.radiusX * 1.85);
              sp.y = activeGeom.centerY + (Math.random() - 0.5) * 14;
              sp.vx = (Math.random() - 0.5) * 1.4;
              sp.vy = -1.2 - Math.random() * 2.4;
              sp.alpha = 0.85 * (cfg.boxLightIntensity / 100);
              sp.size = 2 + Math.random() * 2.5;
              break;
            }
          }
        }
      }

      let drewFrontParticles = false;
      for (let i = 0; i < sparkPool.length; i++) {
        const sp = sparkPool[i];
        if (!sp.active) continue;
        sp.x += sp.vx * dtNorm;
        sp.y += sp.vy * dtNorm;
        sp.alpha -= 0.022 * dtNorm;
        if (sp.alpha <= 0.02) {
          sp.active = false;
          continue;
        }
        drewFrontParticles = true;
        frontCtx.globalAlpha = sp.alpha;
        frontCtx.fillStyle = '#fde68a';
        frontCtx.beginPath();
        frontCtx.arc(sp.x, sp.y, sp.size, 0, Math.PI * 2);
        frontCtx.fill();
      }

      // -----------------------------------------------------------------------
      // 3. CONFETTI & PARTICLE BURSTS (Vertical Box Opening & Final Winner Celebration)
      //    Never obstructs the Winner Card bib number, name, or prize information!
      // -----------------------------------------------------------------------
      const protectWinnerCardReadingZone =
        orbit?.winnerIdleCelebrationActive === true ||
        engine.celebrationRemainingSec > 0 ||
        engine.grandTopShowerActiveSec > 0;

      if (protectWinnerCardReadingZone) {
        frontCtx.save();
        frontCtx.beginPath();
        frontCtx.rect(0, 0, LOGICAL_WIDTH, LOGICAL_HEIGHT);
        const gridCount = multiWinnerCountRef.current;
        if (gridCount <= 1) {
          // Safe reading zone for the central Winner Card (bib digits, winner name, prize info)
          frontCtx.roundRect(STAGE_CENTER_X - 316, 240, 632, 418, 16);
        } else if (gridCount <= 3) {
          const zoneW = gridCount === 2 ? 1140 : 1580;
          frontCtx.roundRect(STAGE_CENTER_X - zoneW / 2, 300, zoneW, 470, 18);
        } else if (gridCount <= 6) {
          frontCtx.roundRect(STAGE_CENTER_X - 740, 230, 1480, 620, 18);
        } else if (gridCount <= 9) {
          frontCtx.roundRect(STAGE_CENTER_X - 680, 175, 1360, 760, 18);
        } else {
          frontCtx.roundRect(STAGE_CENTER_X - 630, 145, 1260, 820, 18);
        }
        frontCtx.clip('evenodd');
      }

      for (let i = 0; i < burstPool.length; i++) {
        const p = burstPool[i];
        if (!p.active) continue;
        drewFrontParticles = true;

        const sway = Math.sin(now * 0.0038 + p.swayPhase) * p.swayAmp;
        p.x += (p.vx + sway) * dtNorm;
        p.y += p.vy * dtNorm;
        p.vy += 0.18 * p.gravityFactor * dtNorm;
        p.vx *= 0.99;
        p.rotation += p.vRot * dtNorm;
        p.alpha -= p.decay * dtNorm;

        if (p.alpha <= 0.02 || p.y > LOGICAL_HEIGHT + 40) {
          p.active = false;
          continue;
        }

        frontCtx.save();
        frontCtx.globalAlpha = Math.max(0, p.alpha);
        frontCtx.translate(p.x, p.y);
        frontCtx.rotate(p.rotation);
        frontCtx.fillStyle = p.color;

        if (p.shapeType === 'star') {
          const r = p.size * 1.15;
          const inner = r * 0.28;
          frontCtx.beginPath();
          frontCtx.moveTo(0, -r);
          frontCtx.lineTo(inner, -inner);
          frontCtx.lineTo(r, 0);
          frontCtx.lineTo(inner, inner);
          frontCtx.lineTo(0, r);
          frontCtx.lineTo(-inner, inner);
          frontCtx.lineTo(-r, 0);
          frontCtx.lineTo(-inner, -inner);
          frontCtx.closePath();
          frontCtx.fill();
        } else if (p.isRibbonShard || p.shapeType === 'ribbon') {
          frontCtx.fillRect(-p.size, -p.size * 0.38, p.size * 2, p.size * 0.76);
        } else {
          frontCtx.beginPath();
          frontCtx.arc(0, 0, p.size * 0.55, 0, Math.PI * 2);
          frontCtx.fill();
        }
        frontCtx.restore();
      }

      if (protectWinnerCardReadingZone) {
        frontCtx.restore();
      }

      if (drewFrontParticles) {
        engine.wasDirtyFront = true;
      }

      frontCtx.globalAlpha = 1;
      backCtx.globalAlpha = 1;
      engine.rafId = window.requestAnimationFrame(tick);
    };

    engine.lastFrameTime = performance.now();
    engine.rafId = window.requestAnimationFrame(tick);

    return () => {
      if (engine.rafId) {
        window.cancelAnimationFrame(engine.rafId);
      }
      window.removeEventListener('resize', syncCanvasResolution);
    };
  }, [orbitStateRef]);

  return (
    <>
      <canvas
        ref={backCanvasRef}
        className="grand-draw-orbit-back-canvas"
        data-testid="grand-draw-orbit-back-canvas"
        aria-hidden="true"
      />
      <canvas
        ref={frontCanvasRef}
        className="grand-draw-fx-canvas"
        data-testid="grand-draw-fx-canvas"
        data-orbit-direction={safeOrbitDirection}
        data-animation-preset={animationSettings.animationPreset ?? 'floating-bib-cards'}
        data-active-scene={activeScene}
        aria-hidden="true"
      />
    </>
  );
};
