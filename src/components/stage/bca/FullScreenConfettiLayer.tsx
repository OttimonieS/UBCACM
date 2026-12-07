import React, { useEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import type { GrandPrizeExperienceSettings } from '@/types';
import { DEFAULT_GRAND_PRIZE_EXPERIENCE_SETTINGS } from '@/constants/animationSettings';

export interface ConfettiBurstRequest {
  nonce: number;
  isGrand: boolean;
  originX?: number | null;
  originY?: number | null;
  gpSettings?: GrandPrizeExperienceSettings;
}

export interface FullScreenConfettiLayerProps {
  triggerRequest: ConfettiBurstRequest | null;
  resetNonce?: number;
  isEmbeddedPreview?: boolean;
  isPaused?: boolean;
  containerRef?: React.RefObject<HTMLElement | null>;
}

type ParticleShape = 'rect' | 'circle' | 'sparkle';

interface ConfettiParticle {
  x: number; // Virtual 1920 coordinate space
  y: number; // Virtual 1080 coordinate space
  vx: number;
  vy: number;
  gravity: number;
  drag: number;
  windPhase: number;
  windFreq: number;
  windAmp: number;
  size: number;
  aspect: number;
  rotation: number;
  rotSpeed: number;
  tiltPhase: number;
  tiltSpeed: number;
  shape: ParticleShape;
  color: string;
  alpha: number;
  age: number;
  life: number;
  depth: number; // 0.6..1.35 depth layer
}

const VIRTUAL_W = 1920;
const VIRTUAL_H = 1080;
const MAX_ACTIVE_PARTICLES = 920;

const STANDARD_PALETTE = [
  '#F5B942', // Gold
  '#FDE68A', // Champagne
  '#005BAC', // BCA Blue
  '#20B8A0', // CitraLand Teal
  '#FFFFFF', // Crisp White
];

const clamp = (v: number, lo: number, hi: number): number => Math.max(lo, Math.min(hi, v));
const randRange = (min: number, max: number): number => min + Math.random() * (max - min);

function pickColor(palette: string[]): string {
  if (!palette || palette.length === 0) return '#F5B942';
  return palette[Math.floor(Math.random() * palette.length)];
}

function buildGrandPalette(gp: GrandPrizeExperienceSettings): string[] {
  const base =
    Array.isArray(gp.confettiColorPalette) && gp.confettiColorPalette.length > 0
      ? gp.confettiColorPalette
      : DEFAULT_GRAND_PRIZE_EXPERIENCE_SETTINGS.confettiColorPalette;
  const merged = new Set<string>([
    gp.primaryCelebrationColor || '#F5B942',
    gp.secondaryCelebrationColor || '#FDE68A',
    '#005BAC',
    '#20B8A0',
    '#FFFFFF',
    ...base,
  ]);
  return Array.from(merged);
}

/**
 * Draws a 4-point sparkle star centered at local (0, 0).
 */
function drawSparkleStar(ctx: CanvasRenderingContext2D, r: number): void {
  ctx.beginPath();
  for (let i = 0; i < 8; i++) {
    const angle = (i * Math.PI) / 4;
    const rad = i % 2 === 0 ? r : r * 0.28;
    const px = Math.cos(angle) * rad;
    const py = Math.sin(angle) * rad;
    if (i === 0) ctx.moveTo(px, py);
    else ctx.lineTo(px, py);
  }
  ctx.closePath();
  ctx.fill();
}

export const FullScreenConfettiLayer: React.FC<FullScreenConfettiLayerProps> = ({
  triggerRequest,
  resetNonce = 0,
  isEmbeddedPreview = false,
  isPaused = false,
  containerRef,
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const particlesRef = useRef<ConfettiParticle[]>([]);
  const rafRef = useRef<number | null>(null);
  const timersRef = useRef<number[]>([]);
  const lastFrameTimeRef = useRef<number>(0);
  const lastHandledNonceRef = useRef<number>(0);
  const isPausedRef = useRef<boolean>(isPaused);
  const viewportSizeRef = useRef<{ width: number; height: number; dpr: number }>({
    width: VIRTUAL_W,
    height: VIRTUAL_H,
    dpr: 1,
  });

  const [activeMode, setActiveMode] = useState<'idle' | 'standard' | 'grand'>('idle');
  const activeModeRef = useRef<'idle' | 'standard' | 'grand'>('idle');

  useEffect(() => {
    isPausedRef.current = Boolean(isPaused);
  }, [isPaused]);

  const pushParticle = (p: ConfettiParticle) => {
    const arr = particlesRef.current;
    if (arr.length >= MAX_ACTIVE_PARTICLES) {
      arr.shift();
    }
    arr.push(p);
  };

  const clearScheduledTimers = () => {
    timersRef.current.forEach((id) => window.clearTimeout(id));
    timersRef.current = [];
  };

  // Sync backing canvas pixel dimensions for HD (1920x1080), 4K (3840x2160), or embedded monitor bounds
  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;

    const syncCanvasSize = () => {
      let cssW = window.innerWidth || VIRTUAL_W;
      let cssH = window.innerHeight || VIRTUAL_H;

      if (isEmbeddedPreview) {
        const host = containerRef?.current ?? canvas.parentElement;
        if (host) {
          const rect = host.getBoundingClientRect();
          if (rect.width > 0 && rect.height > 0) {
            cssW = rect.width;
            cssH = rect.height;
          }
        }
      }

      const dpr = isEmbeddedPreview ? 1 : Math.min(window.devicePixelRatio || 1, 2);
      viewportSizeRef.current = { width: cssW, height: cssH, dpr };

      const targetW = Math.max(1, Math.round(cssW * dpr));
      const targetH = Math.max(1, Math.round(cssH * dpr));
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }
    };

    syncCanvasSize();

    let ro: ResizeObserver | null = null;
    if (isEmbeddedPreview && typeof ResizeObserver !== 'undefined') {
      const host = containerRef?.current ?? canvas.parentElement;
      if (host) {
        ro = new ResizeObserver(syncCanvasSize);
        ro.observe(host);
      }
    }

    window.addEventListener('resize', syncCanvasSize);
    document.addEventListener('fullscreenchange', syncCanvasSize);
    return () => {
      window.removeEventListener('resize', syncCanvasSize);
      document.removeEventListener('fullscreenchange', syncCanvasSize);
      ro?.disconnect();
    };
  }, [isEmbeddedPreview, containerRef]);

  // Animation tick loop
  const startLoop = () => {
    if (rafRef.current !== null) return;
    lastFrameTimeRef.current = performance.now();

    const step = (now: number) => {
      const dtRaw = (now - lastFrameTimeRef.current) / 1000;
      lastFrameTimeRef.current = now;
      const dt = Math.min(0.05, Math.max(0.001, dtRaw));

      const canvas = canvasRef.current;
      const ctx = canvas?.getContext('2d');
      const { width: cssW, height: cssH, dpr } = viewportSizeRef.current;
      const scaleX = cssW / VIRTUAL_W;
      const scaleY = cssH / VIRTUAL_H;
      const uniformScale = Math.min(scaleX, scaleY);

      if (canvas && ctx) {
        ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
        ctx.clearRect(0, 0, cssW, cssH);

        const particles = particlesRef.current;
        for (let i = particles.length - 1; i >= 0; i--) {
          const p = particles[i];
          if (!isPausedRef.current) {
            p.age += dt;
            if (p.age >= p.life || p.y > VIRTUAL_H + 90) {
              particles.splice(i, 1);
              continue;
            }
            const airDrag = Math.pow(p.drag, dt * 60);
            p.vx *= airDrag;
            p.vy = p.vy * airDrag + p.gravity * dt;
            const flutter = Math.sin(p.windPhase + p.age * p.windFreq) * p.windAmp * dt;
            p.x += p.vx * dt + flutter;
            p.y += p.vy * dt;
            p.rotation += p.rotSpeed * dt;
            p.tiltPhase += p.tiltSpeed * dt;
          }

          // Fade gracefully in final 22% of lifespan
          const lifeProgress = p.age / p.life;
          const fadeOut = lifeProgress > 0.78 ? clamp((1 - lifeProgress) / 0.22, 0, 1) : 1;
          const fadeIn = p.age < 0.12 ? clamp(p.age / 0.12, 0, 1) : 1;

          // Slightly attenuate opacity across central Winner Card readability zone
          const inCardZone =
            p.x > 640 && p.x < 1280 && p.y > 330 && p.y < 760;
          const cardReadabilityFactor = inCardZone ? 0.72 : 1.0;

          const finalAlpha = clamp(p.alpha * fadeIn * fadeOut * cardReadabilityFactor, 0, 1);
          if (finalAlpha <= 0.01) continue;

          const drawX = p.x * scaleX;
          const drawY = p.y * scaleY;
          const drawSize = Math.max(2.2, p.size * uniformScale * p.depth);

          ctx.save();
          ctx.translate(drawX, drawY);
          ctx.rotate(p.rotation);
          ctx.globalAlpha = finalAlpha;
          ctx.fillStyle = p.color;

          if (p.shape === 'rect') {
            const flipScale = 0.28 + Math.abs(Math.cos(p.tiltPhase)) * 0.72;
            const w = drawSize * p.aspect;
            const h = drawSize * flipScale;
            ctx.fillRect(-w * 0.5, -h * 0.5, w, h);
          } else if (p.shape === 'circle') {
            ctx.beginPath();
            ctx.arc(0, 0, drawSize * 0.36, 0, Math.PI * 2);
            ctx.fill();
          } else {
            drawSparkleStar(ctx, drawSize * 0.62);
          }
          ctx.restore();
        }
      }

      if (particlesRef.current.length > 0 || timersRef.current.length > 0) {
        rafRef.current = window.requestAnimationFrame(step);
      } else {
        rafRef.current = null;
        if (activeModeRef.current !== 'idle') {
          activeModeRef.current = 'idle';
          setActiveMode('idle');
        }
      }
    };

    rafRef.current = window.requestAnimationFrame(step);
  };

  // Emit confetti according to emitter configuration
  const fireConfettiSequence = (req: ConfettiBurstRequest) => {
    const isGrand = req.isGrand;
    const gp = req.gpSettings ?? DEFAULT_GRAND_PRIZE_EXPERIENCE_SETTINGS;

    if (isGrand && !gp.confettiEnabled) {
      return;
    }

    activeModeRef.current = isGrand ? 'grand' : 'standard';
    setActiveMode(activeModeRef.current);

    if (isGrand) {
      const palette = buildGrandPalette(gp);
      const qtyScale = clamp((gp.confettiParticleQuantity || 160) / 160, 0.35, 1.85);
      const sizeScale = clamp((gp.confettiSize || 115) / 100, 0.55, 1.9);
      const fallScale = clamp((gp.confettiFallingSpeed || 100) / 100, 0.45, 2.0);
      const spreadScale = clamp((gp.confettiSpreadIntensity || 135) / 135, 0.5, 1.8);
      const rotScale = clamp((gp.confettiRotationSpeed || 120) / 120, 0.3, 2.2);
      const waves = clamp(Math.round(gp.celebrationWavesCount || 3), 1, 6);
      const waveIntervalMs = clamp((gp.confettiWaveInterval || 0.85) * 1000, 280, 2800);
      const durationSec = clamp(gp.confettiDuration || 6.5, 2.2, 15.0);

      const spawnParticle = (
        x: number,
        y: number,
        vx: number,
        vy: number,
        overrides?: Partial<ConfettiParticle>
      ) => {
        const roll = Math.random();
        const shape: ParticleShape =
          roll < 0.72 ? 'rect' : roll < 0.9 ? 'circle' : 'sparkle';
        const depth = randRange(0.68, 1.38);
        pushParticle({
          x,
          y,
          vx,
          vy,
          gravity: randRange(165, 290) * fallScale,
          drag: shape === 'sparkle' ? 0.985 : randRange(0.976, 0.989),
          windPhase: randRange(0, Math.PI * 2),
          windFreq: randRange(2.4, 5.4),
          windAmp: randRange(36, 98),
          size: randRange(9.5, 16.5) * sizeScale,
          aspect: randRange(1.3, 2.25),
          rotation: randRange(0, Math.PI * 2),
          rotSpeed: randRange(-6.2, 6.2) * rotScale,
          tiltPhase: randRange(0, Math.PI * 2),
          tiltSpeed: randRange(4.0, 9.5) * rotScale,
          shape,
          color: shape === 'sparkle' ? pickColor(['#FDE68A', '#F5B942', '#FFFFFF']) : pickColor(palette),
          alpha: shape === 'sparkle' ? randRange(0.75, 0.98) : randRange(0.76, 0.95),
          age: 0,
          life: randRange(Math.max(2.4, durationSec * 0.55), durationSec * 1.05),
          depth,
          ...overrides,
        });
      };

      // Emitter 1: Full-Width Top Edge Emitter (0% -> 100% X coverage, stratified so extreme left/right match center)
      const fireTopEdgeWave = (count: number) => {
        const bands = 12;
        for (let i = 0; i < count; i++) {
          const bandIdx = i % bands;
          const xStart = (bandIdx / bands) * VIRTUAL_W;
          const xEnd = ((bandIdx + 1) / bands) * VIRTUAL_W;
          const x = randRange(xStart, xEnd);
          const y = randRange(-48, 22);
          spawnParticle(
            x,
            y,
            randRange(-140, 140) * spreadScale,
            randRange(120, 340) * fallScale
          );
        }
      };

      // Emitter 2: Extreme Left Edge Cannon (sweeps across left -> center -> right)
      const fireLeftEdgeCannon = (count: number) => {
        for (let i = 0; i < count; i++) {
          const y = randRange(140, 920);
          spawnParticle(
            randRange(-18, 28),
            y,
            randRange(460, 1380) * spreadScale,
            randRange(-680, -140)
          );
        }
      };

      // Emitter 3: Extreme Right Edge Cannon (sweeps across right -> center -> left)
      const fireRightEdgeCannon = (count: number) => {
        for (let i = 0; i < count; i++) {
          const y = randRange(140, 920);
          spawnParticle(
            randRange(VIRTUAL_W - 28, VIRTUAL_W + 18),
            y,
            randRange(-1380, -460) * spreadScale,
            randRange(-680, -140)
          );
        }
      };

      // Emitter 4: Full-Screen Ambient Emitter (upper, middle, lower viewport zones)
      const fireAmbientFullScreen = (count: number) => {
        if (!gp.enableContinuousAmbientParticles) return;
        for (let i = 0; i < count; i++) {
          const x = randRange(18, VIRTUAL_W - 18);
          const y = randRange(40, VIRTUAL_H * 0.94);
          const isSparkle = Math.random() < 0.42;
          spawnParticle(
            x,
            y,
            randRange(-110, 110),
            randRange(-90, 130),
            {
              shape: isSparkle ? 'sparkle' : Math.random() < 0.6 ? 'rect' : 'circle',
              gravity: randRange(45, 135) * fallScale,
              life: randRange(2.4, Math.min(6.2, durationSec)),
            }
          );
        }
      };

      // Emitter 5: Optional Localized Focal Coordinate Burst (Monitor click OR dual flank fountains)
      const fireLocalizedFocalBurst = (normX?: number | null, normY?: number | null) => {
        const hasExplicitClick =
          typeof normX === 'number' &&
          Number.isFinite(normX) &&
          typeof normY === 'number' &&
          Number.isFinite(normY);

        if (hasExplicitClick) {
          const cx = clamp(normX, 0.01, 0.99) * VIRTUAL_W;
          const cy = clamp(normY, 0.01, 0.99) * VIRTUAL_H;
          const count = Math.round(78 * qtyScale);
          for (let i = 0; i < count; i++) {
            const angle = randRange(0, Math.PI * 2);
            const speed = randRange(160, 980) * spreadScale;
            spawnParticle(
              cx + randRange(-14, 14),
              cy + randRange(-14, 14),
              Math.cos(angle) * speed,
              Math.sin(angle) * speed - 180
            );
          }
        } else {
          // Automatic symmetrical dual flank bursts framing center card without obscuring winner bib
          const flanks = [0.2, 0.8];
          const perFlank = Math.round(48 * qtyScale);
          for (const fx of flanks) {
            const cx = fx * VIRTUAL_W;
            const cy = 0.64 * VIRTUAL_H;
            for (let i = 0; i < perFlank; i++) {
              const angle = randRange(-Math.PI * 0.92, -Math.PI * 0.08);
              const speed = randRange(360, 1080) * spreadScale;
              spawnParticle(
                cx + randRange(-24, 24),
                cy + randRange(-18, 18),
                Math.cos(angle) * speed,
                Math.sin(angle) * speed
              );
            }
          }
        }
      };

      // Wave 0 — Immediate Full-Screen Opening Explosion
      fireTopEdgeWave(Math.round(96 * qtyScale));
      fireLeftEdgeCannon(Math.round(52 * qtyScale));
      fireRightEdgeCannon(Math.round(52 * qtyScale));
      fireAmbientFullScreen(Math.round(46 * qtyScale));
      fireLocalizedFocalBurst(req.originX, req.originY);

      // Additional Cascading Full-Width Waves
      for (let w = 1; w < waves; w++) {
        const t = window.setTimeout(() => {
          const timerIdx = timersRef.current.indexOf(t);
          if (timerIdx !== -1) timersRef.current.splice(timerIdx, 1);
          fireTopEdgeWave(Math.round(76 * qtyScale));
          fireLeftEdgeCannon(Math.round(38 * qtyScale));
          fireRightEdgeCannon(Math.round(38 * qtyScale));
          fireAmbientFullScreen(Math.round(32 * qtyScale));
        }, w * waveIntervalMs);
        timersRef.current.push(t);
      }

      startLoop();
      return;
    }

    // Standard Prize Tier Celebration (refined focal + clean side pops, unclipped)
    const cx =
      typeof req.originX === 'number' && Number.isFinite(req.originX)
        ? clamp(req.originX, 0.02, 0.98) * VIRTUAL_W
        : VIRTUAL_W * 0.5;
    const cy =
      typeof req.originY === 'number' && Number.isFinite(req.originY)
        ? clamp(req.originY, 0.02, 0.98) * VIRTUAL_H
        : VIRTUAL_H * 0.6;

    const spawnStandard = (x: number, y: number, vx: number, vy: number) => {
      const shape: ParticleShape = Math.random() < 0.78 ? 'rect' : 'circle';
      pushParticle({
        x,
        y,
        vx,
        vy,
        gravity: randRange(230, 340),
        drag: 0.982,
        windPhase: randRange(0, Math.PI * 2),
        windFreq: randRange(2.5, 4.5),
        windAmp: randRange(28, 65),
        size: randRange(9, 13.5),
        aspect: randRange(1.3, 2.0),
        rotation: randRange(0, Math.PI * 2),
        rotSpeed: randRange(-5, 5),
        tiltPhase: randRange(0, Math.PI * 2),
        tiltSpeed: randRange(4, 8),
        shape,
        color: pickColor(STANDARD_PALETTE),
        alpha: randRange(0.75, 0.92),
        age: 0,
        life: randRange(2.1, 3.3),
        depth: randRange(0.85, 1.15),
      });
    };

    for (let i = 0; i < 64; i++) {
      const angle = randRange(-Math.PI * 0.92, -Math.PI * 0.08);
      const speed = randRange(320, 920);
      spawnStandard(
        cx + randRange(-18, 18),
        cy + randRange(-14, 14),
        Math.cos(angle) * speed,
        Math.sin(angle) * speed
      );
    }

    const tSide = window.setTimeout(() => {
      const idx = timersRef.current.indexOf(tSide);
      if (idx !== -1) timersRef.current.splice(idx, 1);
      for (let i = 0; i < 24; i++) {
        spawnStandard(VIRTUAL_W * 0.14, VIRTUAL_H * 0.65, randRange(240, 620), randRange(-620, -260));
        spawnStandard(VIRTUAL_W * 0.86, VIRTUAL_H * 0.65, randRange(-620, -240), randRange(-620, -260));
      }
    }, 180);
    timersRef.current.push(tSide);

    startLoop();
  };

  // Trigger on incoming request nonce changes
  useEffect(() => {
    if (!triggerRequest || !triggerRequest.nonce) return;
    if (triggerRequest.nonce === lastHandledNonceRef.current) return;
    lastHandledNonceRef.current = triggerRequest.nonce;
    fireConfettiSequence(triggerRequest);
  });

  // Reset celebration immediately when requested or when switching scenes away from reveal
  useEffect(() => {
    if (!resetNonce) return;
    clearScheduledTimers();
    particlesRef.current = [];
    const canvas = canvasRef.current;
    const ctx = canvas?.getContext('2d');
    if (canvas && ctx) {
      const { width: cssW, height: cssH, dpr } = viewportSizeRef.current;
      ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
      ctx.clearRect(0, 0, cssW, cssH);
    }
    if (rafRef.current !== null) {
      window.cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    activeModeRef.current = 'idle';
    setActiveMode('idle');
  }, [resetNonce]);

  // Full cleanup on unmount
  useEffect(() => {
    return () => {
      clearScheduledTimers();
      particlesRef.current = [];
      if (rafRef.current !== null) {
        window.cancelAnimationFrame(rafRef.current);
        rafRef.current = null;
      }
    };
  }, []);

  const canvasElement = (
    <canvas
      ref={canvasRef}
      data-testid={isEmbeddedPreview ? 'monitor-confetti-canvas' : 'fullscreen-confetti-canvas'}
      data-confetti-mode={activeMode}
      data-emitter-count={activeMode === 'grand' ? '5' : activeMode === 'standard' ? '3' : '0'}
      aria-hidden="true"
      style={
        isEmbeddedPreview
          ? {
              position: 'absolute',
              inset: 0,
              width: '100%',
              height: '100%',
              pointerEvents: 'none',
              zIndex: 45,
            }
          : {
              position: 'fixed',
              inset: 0,
              width: '100vw',
              height: '100vh',
              pointerEvents: 'none',
              zIndex: 9995,
            }
      }
    />
  );

  if (!isEmbeddedPreview && typeof document !== 'undefined' && document.body) {
    return createPortal(canvasElement, document.body);
  }

  return canvasElement;
};

export default FullScreenConfettiLayer;
