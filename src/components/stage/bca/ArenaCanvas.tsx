import React, { useEffect, useRef } from 'react';
import type { RenderingQuality } from '@/types';
import { useIsEmbeddedPreview } from './stageBrandAssets';

export interface ArenaCanvasProps {
  phase: string;
  enableAtmosphericParticles?: boolean;
  renderingQuality?: RenderingQuality;
}

interface AtmosphericMote {
  x: number;
  y: number;
  vx: number;
  vy: number;
  size: number;
  color: string;
  alpha: number;
  alphaDelta: number;
}

const LOGICAL_W = 1920;
const LOGICAL_H = 1080;

function buildStaticGridSprite(): HTMLCanvasElement {
  const off = document.createElement('canvas');
  off.width = LOGICAL_W;
  off.height = LOGICAL_H;
  const c = off.getContext('2d');
  if (!c) return off;

  const vanishingX = LOGICAL_W / 2;
  const vanishingY = LOGICAL_H * 0.54;
  const bottomY = LOGICAL_H + 80;
  const laneCount = 10;

  c.lineWidth = 1;
  for (let i = -laneCount / 2; i <= laneCount / 2; i++) {
    const bottomX = LOGICAL_W / 2 + (i / (laneCount / 2)) * (LOGICAL_W * 0.82);
    const grad = c.createLinearGradient(vanishingX, vanishingY, bottomX, bottomY);
    grad.addColorStop(0, 'rgba(37, 198, 192, 0)');
    grad.addColorStop(0.4, 'rgba(0, 104, 181, 0.08)');
    grad.addColorStop(1, 'rgba(37, 198, 192, 0.18)');
    c.strokeStyle = grad;
    c.beginPath();
    c.moveTo(vanishingX + i * 2, vanishingY);
    c.lineTo(bottomX, bottomY);
    c.stroke();
  }

  return off;
}

function buildBeamSprite(innerRgba: string, midRgba: string): HTMLCanvasElement {
  const off = document.createElement('canvas');
  off.width = 520;
  off.height = 980;
  const c = off.getContext('2d');
  if (!c) return off;

  const g = c.createRadialGradient(260, 20, 15, 260, 620, 440);
  g.addColorStop(0, innerRgba);
  g.addColorStop(0.5, midRgba);
  g.addColorStop(1, 'rgba(7, 17, 31, 0)');

  c.fillStyle = g;
  c.beginPath();
  c.moveTo(220, 0);
  c.lineTo(300, 0);
  c.lineTo(510, 980);
  c.lineTo(10, 980);
  c.closePath();
  c.fill();

  return off;
}

export const ArenaCanvas: React.FC<ArenaCanvasProps> = ({
  phase,
  enableAtmosphericParticles = true,
  renderingQuality = 'balanced',
}) => {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const phaseRef = useRef<string>(phase);
  const particlesEnabledRef = useRef<boolean>(enableAtmosphericParticles);
  const qualityRef = useRef<RenderingQuality>(renderingQuality);
  const isEmbedded = useIsEmbeddedPreview();
  const isEmbeddedRef = useRef<boolean>(isEmbedded);

  useEffect(() => {
    isEmbeddedRef.current = isEmbedded;
  }, [isEmbedded]);

  useEffect(() => {
    phaseRef.current = phase;
  }, [phase]);

  useEffect(() => {
    particlesEnabledRef.current = enableAtmosphericParticles;
  }, [enableAtmosphericParticles]);

  useEffect(() => {
    qualityRef.current = renderingQuality;
  }, [renderingQuality]);

  useEffect(() => {
    const canvas = canvasRef.current;
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    if (!ctx) return;

    // Pre-cached static background & volumetric searchlight sprites (zero per-frame gradient allocation!)
    const staticGrid = buildStaticGridSprite();
    const blueBeam = buildBeamSprite(
      'rgba(0, 104, 181, 0.16)',
      'rgba(37, 198, 192, 0.05)'
    );
    const greenBeam = buildBeamSprite(
      'rgba(16, 169, 125, 0.14)',
      'rgba(37, 198, 192, 0.04)'
    );
    const goldBeam = buildBeamSprite(
      'rgba(245, 185, 66, 0.18)',
      'rgba(245, 185, 66, 0.05)'
    );

    const palette = [
      '#25c6c0',
      '#0068B5',
      '#10A97D',
      '#f5b942',
      '#e2e8f0',
    ];

    const motes: AtmosphericMote[] = Array.from({ length: 34 }, (_, idx) => ({
      x: ((idx * 197) % LOGICAL_W),
      y: ((idx * 131) % LOGICAL_H),
      vx: ((idx % 5) - 2) * 0.12,
      vy: -0.22 - (idx % 4) * 0.11,
      size: 1.4 + (idx % 3) * 0.85,
      color: palette[idx % palette.length],
      alpha: 0.16 + (idx % 5) * 0.08,
      alphaDelta: 0.003 + (idx % 3) * 0.002,
    }));

    const runtime = {
      rafId: 0,
      lastTime: performance.now(),
      lastDrawTime: 0,
      angleA: 0,
      angleB: Math.PI,
      tieOffset: 0,
      scaleX: 1,
      scaleY: 1,
      qualityCap: 1.5, // Background atmosphere needs max 1.5x (2880x1620) on 4K to stay ultra-fast while crisp
      slowCount: 0,
    };

    const syncSize = () => {
      if (isEmbeddedRef.current) {
        const targetW = 640;
        const targetH = 360;
        if (canvas.width !== targetW || canvas.height !== targetH) {
          canvas.width = targetW;
          canvas.height = targetH;
        }
        runtime.scaleX = canvas.width / LOGICAL_W;
        runtime.scaleY = canvas.height / LOGICAL_H;
        return;
      }
      const q = qualityRef.current;
      const cap = q === 'performance' ? 1.0 : q === 'high' ? 2.0 : runtime.qualityCap;
      const dpr = Math.min(window.devicePixelRatio || 1, 2);
      const viewFactor = Math.max(
        window.innerWidth / LOGICAL_W,
        window.innerHeight / LOGICAL_H
      );
      const mult = Math.min(cap, Math.max(1, viewFactor * dpr * 0.9));
      const targetW = Math.min(3840, Math.round(LOGICAL_W * mult));
      const targetH = Math.min(2160, Math.round(LOGICAL_H * mult));
      if (canvas.width !== targetW || canvas.height !== targetH) {
        canvas.width = targetW;
        canvas.height = targetH;
      }
      runtime.scaleX = canvas.width / LOGICAL_W;
      runtime.scaleY = canvas.height / LOGICAL_H;
    };

    syncSize();
    window.addEventListener('resize', syncSize);

    const render = (now: number) => {
      if (typeof document !== 'undefined' && document.hidden) {
        runtime.lastTime = now;
        runtime.rafId = window.requestAnimationFrame(render);
        return;
      }
      if (isEmbeddedRef.current && now - runtime.lastDrawTime < 42) {
        runtime.rafId = window.requestAnimationFrame(render);
        return;
      }
      runtime.lastDrawTime = now;
      const dtMs = Math.min(50, Math.max(4, now - runtime.lastTime));
      runtime.lastTime = now;
      const dt = dtMs / 16.667;

      if (dtMs > 22 && runtime.qualityCap > 1) {
        runtime.slowCount += 1;
        if (runtime.slowCount > 20) {
          runtime.qualityCap = 1;
          runtime.slowCount = 0;
          syncSize();
        }
      }

      const p = phaseRef.current;
      const isEnergetic =
        p === 'draw' ||
        p === 'shuffle' ||
        p === 'BOX_ANIMATION' ||
        p === 'NUMBER_SELECTION' ||
        p === 'BOX_REVEAL';
      const isGolden =
        p === 'reveal' ||
        p === 'confirm' ||
        p === 'WINNER_REVEAL' ||
        p === 'WINNER_CONFIRMED' ||
        p === 'BOX_REVEAL';

      const speedMult = isEnergetic ? 2.1 : 1.0;

      ctx.setTransform(runtime.scaleX, 0, 0, runtime.scaleY, 0, 0);
      ctx.clearRect(0, 0, LOGICAL_W, LOGICAL_H);

      // 1. Draw cached perspective lane grid
      ctx.globalAlpha = isEnergetic ? 0.95 : 0.65;
      ctx.drawImage(staticGrid, 0, 0);

      // 2. Smooth perspective cross-ties (8 lines, zero gradient allocations)
      runtime.tieOffset = (runtime.tieOffset + 0.0022 * speedMult * dt) % 1;
      const vanishingY = LOGICAL_H * 0.54;
      const bottomY = LOGICAL_H + 80;
      ctx.strokeStyle = isGolden
        ? 'rgba(245, 185, 66, 0.14)'
        : 'rgba(37, 198, 192, 0.13)';
      ctx.lineWidth = 1.2;

      for (let j = 0; j < 8; j++) {
        const prog = (j / 8 + runtime.tieOffset) % 1;
        const depth = prog * prog * prog;
        const y = vanishingY + depth * (bottomY - vanishingY);
        const halfSpread = depth * LOGICAL_W * 0.82;
        ctx.globalAlpha = Math.min(0.85, depth * 1.2);
        ctx.beginPath();
        ctx.moveTo(LOGICAL_W / 2 - halfSpread, y);
        ctx.lineTo(LOGICAL_W / 2 + halfSpread, y);
        ctx.stroke();
      }

      // 3. Cached volumetric searchlights
      runtime.angleA += 0.0045 * dt * speedMult;
      runtime.angleB -= 0.0038 * dt * speedMult;
      const beamX1 = LOGICAL_W * 0.24 + Math.sin(runtime.angleA) * 140 - 260;
      const beamX2 = LOGICAL_W * 0.76 + Math.cos(runtime.angleB) * 140 - 260;

      ctx.globalAlpha = 0.85;
      ctx.drawImage(blueBeam, beamX1, -60);
      ctx.drawImage(isGolden ? goldBeam : greenBeam, beamX2, -60);

      // 4. Calm atmospheric motes (optional via CRM enableAtmosphericParticles)
      if (particlesEnabledRef.current) {
        const moteLimit = qualityRef.current === 'performance' ? 16 : motes.length;
        for (let i = 0; i < moteLimit; i++) {
          const m = motes[i];
          m.x += m.vx * speedMult * dt;
          m.y += m.vy * speedMult * dt;
          m.alpha += m.alphaDelta * dt;

          if (m.alpha > 0.62 || m.alpha < 0.12) {
            m.alphaDelta = -m.alphaDelta;
          }
          if (m.y < -10) m.y = LOGICAL_H + 10;
          if (m.x < -10) m.x = LOGICAL_W + 10;
          if (m.x > LOGICAL_W + 10) m.x = -10;

          ctx.globalAlpha = Math.max(0.05, Math.min(0.7, m.alpha));
          ctx.fillStyle = m.color;
          ctx.beginPath();
          ctx.arc(m.x, m.y, m.size, 0, Math.PI * 2);
          ctx.fill();
        }
      }

      ctx.globalAlpha = 1;
      runtime.rafId = window.requestAnimationFrame(render);
    };

    runtime.lastTime = performance.now();
    runtime.rafId = window.requestAnimationFrame(render);

    return () => {
      if (runtime.rafId) {
        window.cancelAnimationFrame(runtime.rafId);
      }
      window.removeEventListener('resize', syncSize);
    };
  }, []);

  return (
    <canvas
      ref={canvasRef}
      className="arena-canvas"
      style={{
        position: 'absolute',
        inset: 0,
        width: '100%',
        height: '100%',
        pointerEvents: 'none',
        zIndex: 1,
      }}
    />
  );
};

export default ArenaCanvas;
