import React, { useEffect, useMemo, useRef } from 'react';
import gsap from 'gsap';
import PrizeIcon from './PrizeIcon';
import { PrizeCutoutImage } from './PrizeCutoutImage';
import type { DrawAnimationSettings, Prize } from '@/types';
import { computePrizeImageStyle } from '@/utils/imageAdjustments';
import { DEFAULT_ANIMATION_SETTINGS } from '@/constants/animationSettings';
import {
  PRIZE_ORBIT_ARENA_HEIGHT,
  PRIZE_ORBIT_ARENA_WIDTH,
  buildProjectedOrbitPaths,
  findGrandPrizeOrbitIndex,
  getGrandPrizeApproachStartSec,
  preparePrizeOrbitItems,
  resolvePrizeOrbitGeometry,
  samplePrizeOrbitTimeline,
  resolvePrizeIconQuery,
  type PrizeOrbitFrameSnapshot,
} from '@/utils/prizeOrbitMath';

export interface PrizeOrbitProps {
  prizes: Prize[];
  animationSettings?: Partial<DrawAnimationSettings> | null;
  stageScale?: number;
  staticFallback?: boolean;
  /** Nonce incremented by CRM "Preview Grand Prize Animation" to seek directly to the Grand Prize Approach */
  previewGrandNonce?: number;
  /** Custom arena width for fullscreen presentation (defaults to PRIZE_ORBIT_ARENA_WIDTH = 780) */
  arenaWidth?: number;
  /** Custom arena height for fullscreen presentation (defaults to PRIZE_ORBIT_ARENA_HEIGHT = 680) */
  arenaHeight?: number;
  /** Optional class name modifier */
  className?: string;
  /** Whether the carousel animation is paused (e.g. when inactive slide) */
  isPaused?: boolean;
  /** Optional custom empty state message when filtered group has no prizes */
  emptyMessage?: string;
  /** Hide floating GRAND PRIZE spotlight label when an outer tier header is already shown */
  hideGrandLabel?: boolean;
}

interface GrandParticleSeed {
  id: number;
  baseAngleRad: number;
  radiusXFactor: number;
  radiusYFactor: number;
  driftRangePx: number;
  speedHz: number;
  phaseOffset: number;
  sizePx: number;
}

/**
 * Pre-computed deterministic seeds for 16 lightweight golden stage motes around the Grand Prize card.
 * Zero dynamic allocations or React re-renders occur during animation frames.
 */
const GRAND_PARTICLE_SEEDS: readonly GrandParticleSeed[] = Array.from({ length: 16 }, (_, idx) => {
  const angle = (idx / 16) * Math.PI * 2 + (idx % 2 === 0 ? 0.14 : -0.11);
  return {
    id: idx,
    baseAngleRad: angle,
    radiusXFactor: 0.56 + (idx % 3) * 0.08,
    radiusYFactor: 0.48 + ((idx + 1) % 3) * 0.07,
    driftRangePx: 14 + (idx % 4) * 5,
    speedHz: 0.32 + (idx % 5) * 0.07,
    phaseOffset: idx * 0.78,
    sizePx: 4 + (idx % 3) * 1.5,
  };
});

/**
 * 3D ROTATING PRIZE CARD CAROUSEL & GRAND PRIZE SPOTLIGHT EXPERIENCE
 * Large 3:4 portrait prize cards revolve a complete 360° around a fixed central vertical axis
 * while the 3D reference orbit ring remains completely stationary.
 * When the Grand Prize reaches the frontmost position, it receives a coordinated spotlight
 * sequence (gradual approach slowdown, 1.15x foreground emergence, volumetric gold lighting,
 * expanding golden orbit rings, one-shot light sweep, GRAND PRIZE stage label, restrained gold
 * particles, subtle floating motion, and a 4-second extended hold).
 * All per-frame transforms are applied directly to DOM nodes from a single GSAP timeline —
 * zero React state updates during animation frames.
 */
export const PrizeOrbit: React.FC<PrizeOrbitProps> = ({
  prizes,
  animationSettings = DEFAULT_ANIMATION_SETTINGS,
  stageScale = 1,
  staticFallback = false,
  previewGrandNonce = 0,
  arenaWidth,
  arenaHeight,
  className,
  isPaused = false,
  emptyMessage,
  hideGrandLabel = false,
}) => {
  const rawItems = useMemo(() => preparePrizeOrbitItems(prizes), [prizes]);
  // Expand 2..5 prizes into a 6-slot 360° cylinder (60° per slot) matching overview.mp4
  const items = useMemo(() => {
    if (staticFallback || rawItems.length < 2 || rawItems.length >= 6) {
      return rawItems;
    }
    return Array.from({ length: 6 }, (_, idx) => {
      const base = rawItems[idx % rawItems.length];
      return {
        ...base,
        orbitIndex: idx,
      };
    });
  }, [rawItems, staticFallback]);
  const grandOrbitIndex = useMemo(() => findGrandPrizeOrbitIndex(items), [items]);

  const effectiveArenaWidth = arenaWidth ?? PRIZE_ORBIT_ARENA_WIDTH;
  const effectiveArenaHeight = arenaHeight ?? PRIZE_ORBIT_ARENA_HEIGHT;

  const geom = useMemo(
    () =>
      resolvePrizeOrbitGeometry(
        animationSettings,
        items.length || 4,
        stageScale,
        effectiveArenaWidth,
        effectiveArenaHeight,
        grandOrbitIndex
      ),
    [animationSettings, items.length, stageScale, effectiveArenaWidth, effectiveArenaHeight, grandOrbitIndex]
  );

  const tlRef = useRef<gsap.core.Timeline | null>(null);
  const elapsedSecRef = useRef<number>(0);
  const lastPreviewGrandNonceRef = useRef<number>(previewGrandNonce);
  const itemsSignature = useMemo(() => items.map((it) => it.prize.id).join('|'), [items]);
  const lastItemsSignatureRef = useRef<string>(itemsSignature);

  const cardRefs = useRef<Array<HTMLDivElement | null>>([]);
  const glowLayerRefs = useRef<Array<HTMLDivElement | null>>([]);
  const dimVeilRefs = useRef<Array<HTMLDivElement | null>>([]);
  const holdBarRefs = useRef<Array<HTMLSpanElement | null>>([]);
  const lightSweepRefs = useRef<Array<HTMLDivElement | null>>([]);

  const spotlightRef = useRef<HTMLDivElement | null>(null);
  const grandBackdropVeilRef = useRef<HTMLDivElement | null>(null);
  const grandSpotlightRef = useRef<HTMLDivElement | null>(null);
  const grandRingsRef = useRef<HTMLDivElement | null>(null);
  const grandLabelRef = useRef<HTMLDivElement | null>(null);
  const grandParticlesContainerRef = useRef<HTMLDivElement | null>(null);
  const grandParticleRefs = useRef<Array<HTMLSpanElement | null>>([]);
  const grandOrbitFarGroupRef = useRef<SVGGElement | null>(null);
  const grandOrbitNearGroupRef = useRef<SVGGElement | null>(null);

  useEffect(() => {
    if (tlRef.current) {
      tlRef.current.kill();
      tlRef.current = null;
    }

    // Truncate DOM ref arrays to match current active prize count so deleted cards leave zero stale refs
    cardRefs.current.length = items.length;
    glowLayerRefs.current.length = items.length;
    dimVeilRefs.current.length = items.length;
    holdBarRefs.current.length = items.length;
    lightSweepRefs.current.length = items.length;

    if (staticFallback || items.length === 0) {
      return undefined;
    }

    if (itemsSignature !== lastItemsSignatureRef.current) {
      lastItemsSignatureRef.current = itemsSignature;
      elapsedSecRef.current = 0;
    }

    // If the operator clicked "Preview Grand Prize Animation", seek directly to the Grand Prize Approach phase
    if (previewGrandNonce !== lastPreviewGrandNonceRef.current) {
      lastPreviewGrandNonceRef.current = previewGrandNonce;
      elapsedSecRef.current = getGrandPrizeApproachStartSec(geom);
    }

    const applyFrame = (snap: PrizeOrbitFrameSnapshot, currentElapsedSec: number) => {
      let maxHighlight = 0;
      for (let i = 0; i < snap.cards.length; i++) {
        const c = snap.cards[i];
        const cardEl = cardRefs.current[i];
        if (!cardEl) continue;
        if (c.highlightStrength > maxHighlight) maxHighlight = c.highlightStrength;

        cardEl.style.transform =
          `translate3d(${c.tx.toFixed(2)}px, ${(c.ty + c.floatOffsetY).toFixed(2)}px, ${c.tz.toFixed(2)}px) ` +
          `rotateY(${c.rotateYDeg.toFixed(2)}deg) rotateX(${c.rotateXDeg.toFixed(2)}deg) rotateZ(${c.rotateZDeg.toFixed(2)}deg) scale(${c.cssScale.toFixed(4)})`;
        cardEl.style.opacity = c.opacity.toFixed(3);
        cardEl.style.zIndex = String(c.zIndex);
        cardEl.style.pointerEvents = c.opacity > 0.1 ? 'auto' : 'none';

        if (c.isFrontCard) {
          if (!cardEl.hasAttribute('data-front-active')) {
            cardEl.setAttribute('data-front-active', 'true');
            cardEl.classList.add('is-front-card');
          }
        } else if (cardEl.hasAttribute('data-front-active')) {
          cardEl.removeAttribute('data-front-active');
          cardEl.classList.remove('is-front-card');
        }

        if (c.isGrandCard && c.grandCardBoost > 0.35) {
          if (!cardEl.hasAttribute('data-grand-spotlight-active')) {
            cardEl.setAttribute('data-grand-spotlight-active', 'true');
            cardEl.classList.add('is-grand-spotlight');
          }
        } else if (cardEl.hasAttribute('data-grand-spotlight-active')) {
          cardEl.removeAttribute('data-grand-spotlight-active');
          cardEl.classList.remove('is-grand-spotlight');
        }

        const glowEl = glowLayerRefs.current[i];
        if (glowEl) glowEl.style.opacity = c.highlightStrength.toFixed(3);

        const dimEl = dimVeilRefs.current[i];
        if (dimEl) dimEl.style.opacity = c.dimOverlayOpacity.toFixed(3);

        const holdBarEl = holdBarRefs.current[i];
        if (holdBarEl) {
          holdBarEl.style.opacity = c.isFrontCard && snap.isHoldingFront ? '1' : '0';
          holdBarEl.style.transform = `scaleX(${c.holdProgress.toFixed(4)})`;
        }

        const sweepEl = lightSweepRefs.current[i];
        if (sweepEl) {
          sweepEl.style.opacity = c.grandLightSweepOpacity.toFixed(3);
          if (c.grandLightSweepOpacity > 0.002) {
            const sweepTranslatePct = c.grandLightSweepProgress * 220 - 110;
            sweepEl.style.transform = `translate3d(${sweepTranslatePct.toFixed(1)}%, 0, 0) rotate(22deg)`;
          }
        }
      }

      // Standard BCA Blue/Teal front spotlight (blends softly into Golden Spotlight during Grand Prize moment)
      if (spotlightRef.current) {
        const baseSpot = maxHighlight * (snap.isHoldingFront ? 1 : 0.78);
        const normalSpotOpacity = baseSpot * (1 - 0.55 * snap.grandStageBlend);
        spotlightRef.current.style.opacity = normalSpotOpacity.toFixed(3);
      }

      // Grand Prize Environment Backdrop Dimming
      if (grandBackdropVeilRef.current) {
        grandBackdropVeilRef.current.style.opacity = (snap.grandStageBlend * 0.34).toFixed(3);
      }

      // Stationary 3D Orbit Ring Golden Accents & Light Trails
      const goldOrbitOpacity = snap.grandOrbitGoldAccent.toFixed(3);
      if (grandOrbitFarGroupRef.current) {
        grandOrbitFarGroupRef.current.style.opacity = goldOrbitOpacity;
      }
      if (grandOrbitNearGroupRef.current) {
        grandOrbitNearGroupRef.current.style.opacity = goldOrbitOpacity;
      }

      // Focused Volumetric Golden Spotlight behind the Grand Prize Card
      if (grandSpotlightRef.current) {
        grandSpotlightRef.current.style.opacity = snap.grandSpotlightOpacity.toFixed(3);
        const spotScale = 0.92 + 0.14 * snap.grandEntranceProgress;
        grandSpotlightRef.current.style.transform = `scale(${spotScale.toFixed(4)})`;
      }

      // Expanding Golden Elliptical Orbit Rings behind the Grand Prize Card
      if (grandRingsRef.current) {
        grandRingsRef.current.style.opacity = snap.grandRingOpacity.toFixed(3);
        grandRingsRef.current.style.transform =
          `translate3d(-50%, -50%, 0) scale(${snap.grandRingScale.toFixed(4)})`;
      }

      // Prestigious GRAND PRIZE Stage Label above the Foreground Card
      if (grandLabelRef.current) {
        grandLabelRef.current.style.opacity = snap.grandLabelProgress.toFixed(3);
        const labelLiftPx = (1 - snap.grandLabelProgress) * 12;
        const labelScale = 0.94 + 0.06 * snap.grandLabelProgress;
        grandLabelRef.current.style.transform =
          `translate3d(-50%, ${labelLiftPx.toFixed(2)}px, 0) scale(${labelScale.toFixed(4)})`;
      }

      // Restrained Golden Particle Accents around the Foreground Card
      if (grandParticlesContainerRef.current) {
        grandParticlesContainerRef.current.style.opacity = snap.grandParticleOpacity.toFixed(3);
        if (snap.grandParticleOpacity > 0.005) {
          const halfW = geom.cardWidth * geom.grandVisualScale * 0.5;
          const halfH = geom.cardHeight * geom.grandVisualScale * 0.5;
          for (let p = 0; p < GRAND_PARTICLE_SEEDS.length; p++) {
            const pEl = grandParticleRefs.current[p];
            if (!pEl) continue;
            const seed = GRAND_PARTICLE_SEEDS[p];
            const phase = currentElapsedSec * seed.speedHz * Math.PI * 2 + seed.phaseOffset;
            const px =
              Math.cos(seed.baseAngleRad) * (halfW * seed.radiusXFactor) +
              Math.sin(phase) * (seed.driftRangePx * 0.55);
            const py =
              Math.sin(seed.baseAngleRad) * (halfH * seed.radiusYFactor) -
              ((currentElapsedSec * 18 + seed.id * 9) % seed.driftRangePx);
            const pScale = 0.72 + 0.38 * Math.sin(phase);
            const pAlpha = 0.45 + 0.55 * Math.pow(0.5 + 0.5 * Math.sin(phase), 1.4);
            pEl.style.transform = `translate3d(${px.toFixed(1)}px, ${py.toFixed(1)}px, 0) scale(${pScale.toFixed(3)})`;
            pEl.style.opacity = pAlpha.toFixed(3);
          }
        }
      }
    };

    const startOffsetSec =
      geom.fullLoopSec > 0 ? elapsedSecRef.current % geom.fullLoopSec : 0;

    applyFrame(samplePrizeOrbitTimeline(startOffsetSec, items.length, geom), startOffsetSec);

    if (items.length === 1 && geom.grandOrbitIndex < 0) {
      return undefined;
    }

    const cycleDurationSec =
      items.length === 1 ? Math.max(1, geom.grandHoldSec) : geom.fullLoopSec;
    const driver = { deltaSec: 0 };
    const tl = gsap.timeline({ repeat: -1 });
    tlRef.current = tl;

    tl.to(driver, {
      deltaSec: cycleDurationSec,
      duration: cycleDurationSec,
      ease: 'none',
      onUpdate: () => {
        const currentElapsed = (startOffsetSec + driver.deltaSec) % cycleDurationSec;
        elapsedSecRef.current = currentElapsed;
        applyFrame(
          samplePrizeOrbitTimeline(currentElapsed, items.length, geom),
          currentElapsed
        );
      },
    });

    return () => {
      tl.kill();
      if (tlRef.current === tl) {
        tlRef.current = null;
      }
    };
  }, [items, itemsSignature, geom, staticFallback, previewGrandNonce]);

  // Stationary 3D reference orbit ring path (never animated or rotated)
  const ringCore = useMemo(() => buildProjectedOrbitPaths(geom, 0), [geom]);

  const grandLabelTopPx = Math.max(
    6,
    Math.round(geom.centerY - geom.cardHeight * geom.grandVisualScale * 0.5 - 30)
  );

  useEffect(() => {
    if (tlRef.current) {
      if (isPaused) {
        tlRef.current.pause();
      } else {
        tlRef.current.resume();
      }
    }
  }, [isPaused]);

  return (
    <div
      className={`prize-orbit-showcase ${className ?? ''}`}
      data-testid="prize-orbit"
      data-orbit-mode={staticFallback ? 'static' : '3d-ellipse'}
      data-active-prize-count={items.length}
      data-grand-orbit-index={geom.grandOrbitIndex}
    >
      {items.length === 0 ? (
        <div className="prize-orbit-empty" data-testid="prize-orbit-empty">
          <span>{emptyMessage || 'NO ACTIVE PRIZES CONFIGURED'}</span>
        </div>
      ) : staticFallback ? (
        <div className="prize-orbit-static-list" data-testid="prize-orbit-static">
          {items.map((item) => (
            <div
              key={item.prize.id}
              className={`ladder-row ${item.isGrand ? 'grand' : ''}`}
              data-testid="prize-orbit-card"
            >
              <span className="ladder-icon">
                <PrizeIcon name={resolvePrizeIconQuery(item.prize)} size={26} />
              </span>
              <span className="ladder-name">
                {item.prize.name}
              </span>
              <span className="ladder-count">{item.quantityLabel}</span>
            </div>
          ))}
        </div>
      ) : (
        <div
          className="prize-orbit-arena"
          style={{
            width: `${geom.arenaWidth}px`,
            height: `${geom.arenaHeight}px`,
            perspective: `${geom.perspectivePx}px`,
            perspectiveOrigin: `${geom.centerX}px ${geom.centerY}px`,
          }}
          data-testid="prize-orbit-arena"
        >
          {/* Subtle Stage Environment Dimming Layer during Grand Prize Spotlight */}
          <div
            ref={grandBackdropVeilRef}
            className="prize-orbit-grand-backdrop-veil"
            data-testid="grand-prize-backdrop-veil"
            aria-hidden="true"
          />

          {/* Stationary 3D Orbit Ring & Fixed Central Axis Reference (Rear Layer) */}
          <svg
            className="prize-orbit-track-svg"
            viewBox={`0 0 ${geom.arenaWidth} ${geom.arenaHeight}`}
            aria-hidden="true"
          >
            <defs>
              <radialGradient id="prizeOrbitFloorGlow" cx="50%" cy="54%" r="50%">
                <stop offset="0%" stopColor="#20B8A0" stopOpacity="0.12" />
                <stop offset="60%" stopColor="#005BAC" stopOpacity="0.04" />
                <stop offset="100%" stopColor="#20B8A0" stopOpacity="0" />
              </radialGradient>
              <linearGradient id="prizeAxisBeam" x1="0%" y1="0%" x2="0%" y2="100%">
                <stop offset="0%" stopColor="#20B8A0" stopOpacity="0" />
                <stop offset="30%" stopColor="#20B8A0" stopOpacity="0.14" />
                <stop offset="50%" stopColor="#D4AF37" stopOpacity="0.24" />
                <stop offset="70%" stopColor="#005BAC" stopOpacity="0.14" />
                <stop offset="100%" stopColor="#005BAC" stopOpacity="0" />
              </linearGradient>
            </defs>
            <ellipse
              cx={geom.centerX}
              cy={geom.centerY + 40}
              rx={geom.rx * 1.32}
              ry={geom.ry * 1.5}
              fill="url(#prizeOrbitFloorGlow)"
              style={{ mixBlendMode: 'screen' }}
            />
            {/* Clean single-line rear arc of the 3D orbit */}
            <path d={ringCore.far} className="poc-ring-far poc-ring-core" />
            {/* Subtle gold rear orbit accent during Grand Prize approach & hold */}
            <g ref={grandOrbitFarGroupRef} className="poc-ring-grand-gold-group">
              <path d={ringCore.far} className="poc-ring-far poc-ring-grand-gold-core" />
            </g>
          </svg>

          {/* Stationary Near Arc of the 3D Orbit (sits in front of rear card, behind front card) */}
          <svg
            className="prize-orbit-track-svg is-near"
            viewBox={`0 0 ${geom.arenaWidth} ${geom.arenaHeight}`}
            aria-hidden="true"
          >
            <defs>
              <linearGradient
                id="prizeOrbitNearGrad"
                gradientUnits="userSpaceOnUse"
                x1={geom.centerX - geom.rx * 1.4}
                y1="0"
                x2={geom.centerX + geom.rx * 1.4}
                y2="0"
              >
                <stop offset="0%" stopColor="#005BAC" stopOpacity="0.1" />
                <stop offset="30%" stopColor="#20B8A0" stopOpacity="0.45" />
                <stop offset="50%" stopColor="#D4AF37" stopOpacity="0.68" />
                <stop offset="70%" stopColor="#20B8A0" stopOpacity="0.45" />
                <stop offset="100%" stopColor="#005BAC" stopOpacity="0.1" />
              </linearGradient>
              <linearGradient
                id="prizeOrbitGrandGoldGrad"
                gradientUnits="userSpaceOnUse"
                x1={geom.centerX - geom.rx * 1.4}
                y1="0"
                x2={geom.centerX + geom.rx * 1.4}
                y2="0"
              >
                <stop offset="0%" stopColor="#005BAC" stopOpacity="0.12" />
                <stop offset="28%" stopColor="#D4AF37" stopOpacity="0.55" />
                <stop offset="50%" stopColor="#F3DC92" stopOpacity="0.82" />
                <stop offset="72%" stopColor="#D4AF37" stopOpacity="0.55" />
                <stop offset="100%" stopColor="#005BAC" stopOpacity="0.12" />
              </linearGradient>
            </defs>
            <path d={ringCore.near} className="poc-ring-near-glow" stroke="url(#prizeOrbitNearGrad)" />
            <path d={ringCore.near} className="poc-ring-near-core" stroke="url(#prizeOrbitNearGrad)" />
            {/* Subtle gold near orbit accent during Grand Prize approach & hold */}
            <g ref={grandOrbitNearGroupRef} className="poc-ring-grand-gold-group">
              <path
                d={ringCore.near}
                className="poc-ring-near-grand-glow"
                stroke="url(#prizeOrbitGrandGoldGrad)"
              />
              <path
                d={ringCore.near}
                className="poc-ring-near-grand-core"
                stroke="url(#prizeOrbitGrandGoldGrad)"
              />
            </g>
          </svg>

          {/* Subtle BCA Blue + Victory Gold Spotlight behind Normal Front Cards */}
          <div
            ref={spotlightRef}
            className="prize-orbit-spotlight"
            style={{ left: `${geom.centerX}px`, top: `${geom.centerY + 12}px` }}
            aria-hidden="true"
          />

          {/* Focused Volumetric Golden Spotlight behind the Grand Prize Front Card */}
          <div
            ref={grandSpotlightRef}
            className="prize-orbit-grand-spotlight"
            style={{ left: `${geom.centerX}px`, top: `${geom.centerY - 8}px` }}
            data-testid="grand-prize-spotlight"
            aria-hidden="true"
          />

          {/* Subtle Single Architectural Halo Ring behind the Grand Prize Card */}
          <div
            ref={grandRingsRef}
            className="prize-orbit-grand-rings"
            style={{
              left: `${geom.centerX}px`,
              top: `${geom.centerY - 6}px`,
              width: `${Math.round(geom.cardWidth * 1.38)}px`,
              height: `${Math.round(geom.cardHeight * 1.24)}px`,
            }}
            data-testid="grand-prize-gold-rings"
            aria-hidden="true"
          >
            <svg viewBox="0 0 520 620" className="prize-orbit-grand-rings-svg">
              <defs>
                <linearGradient id="grandRingGoldStroke" x1="0%" y1="0%" x2="100%" y2="100%">
                  <stop offset="0%" stopColor="#F3DC92" stopOpacity="0.48" />
                  <stop offset="50%" stopColor="#D4AF37" stopOpacity="0.28" />
                  <stop offset="100%" stopColor="#D4AF37" stopOpacity="0.45" />
                </linearGradient>
              </defs>
              <ellipse
                cx="260"
                cy="310"
                rx="222"
                ry="268"
                fill="none"
                stroke="url(#grandRingGoldStroke)"
                strokeWidth="1"
              />
            </svg>
          </div>

          {/* Lightweight Golden Particle Accents around the Grand Prize Card */}
          <div
            ref={grandParticlesContainerRef}
            className="prize-orbit-grand-particles"
            style={{ left: `${geom.centerX}px`, top: `${geom.centerY - 8}px` }}
            data-testid="grand-prize-particles"
            aria-hidden="true"
          >
            {GRAND_PARTICLE_SEEDS.map((seed, idx) => (
              <span
                key={seed.id}
                ref={(el) => {
                  grandParticleRefs.current[idx] = el;
                }}
                className="prize-orbit-grand-mote"
                style={{
                  width: `${seed.sizePx}px`,
                  height: `${seed.sizePx}px`,
                  marginLeft: `${-seed.sizePx * 0.5}px`,
                  marginTop: `${-seed.sizePx * 0.5}px`,
                }}
              />
            ))}
          </div>

          {/* Prestigious GRAND PRIZE Stage Label above the Foreground Card */}
          <div
            ref={grandLabelRef}
            className="prize-orbit-grand-label"
            style={{
              left: `${geom.centerX}px`,
              top: `${grandLabelTopPx}px`,
              display: hideGrandLabel ? 'none' : undefined,
            }}
            data-testid="grand-prize-spotlight-label"
            aria-hidden="true"
          >
            <span className="grand-label-rule" />
            <span className="grand-label-text">GRAND PRIZE</span>
            <span className="grand-label-rule" />
          </div>

          {/* Revolving 3:4 Portrait Prize Cards (ONE single card per prize) */}
          {items.map((item, idx) => {
            const rawDesc = item.prize.description ? item.prize.description.trim() : '';
            const detailSubtext =
              rawDesc.length > 0 &&
              rawDesc.toLowerCase() !== 'distribution: today at main stage'
                ? rawDesc
                : '';

            const imgStyles = item.prize.image_path
              ? computePrizeImageStyle(item.prize.image_settings)
              : null;

            return (
              <div
                key={`${item.prize.id}-slot-${idx}`}
                ref={(el) => {
                  cardRefs.current[idx] = el;
                }}
                style={{
                  width: `${geom.cardWidth}px`,
                  height: `${geom.cardHeight}px`,
                  left: `${geom.centerX - geom.cardWidth / 2}px`,
                  top: `${geom.centerY - geom.cardHeight / 2}px`,
                }}
                className={`prize-orbit-card ${item.isGrand ? 'is-grand-tier' : 'is-standard-tier'}`}
                data-testid="prize-orbit-card"
                data-prize-id={item.prize.id}
                data-is-grand-prize={item.isGrand ? 'true' : 'false'}
              >
                {/* 3D Backplate visible when card travels across the rear half of the cylinder (|rotateY| > 90°) */}
                <div className="prize-orbit-card-back" aria-hidden="true" />

                {/* Front surface of the 3D card */}
                <div className="prize-orbit-card-front">
                  <span className="prize-orbit-qty sr-only">{item.quantityLabel}</span>

                  {/* 1. Seamless Cutout Product Visual */}
                  <div
                    className="prize-orbit-visual"
                    style={imgStyles?.containerStyle}
                  >
                    {item.prize.image_path && item.prize.image_path.trim().length > 0 ? (
                      <PrizeCutoutImage
                        src={item.prize.image_path}
                        alt={item.prize.name}
                        className="prize-orbit-thumb-img"
                        style={imgStyles?.imageStyle}
                      />
                    ) : (
                      <div
                        className="prize-orbit-icon-emblem"
                        style={{
                          width: `${Math.round(geom.cardWidth * 0.44)}px`,
                          height: `${Math.round(geom.cardWidth * 0.44)}px`,
                        }}
                      >
                        <PrizeIcon
                          name={resolvePrizeIconQuery(item.prize)}
                          size={Math.round(geom.cardWidth * 0.22)}
                          strokeWidth={1.5}
                        />
                      </div>
                    )}
                  </div>

                  {/* 2. Centered Bottom Block: Title & Optional Description */}
                  <div className="prize-orbit-body">
                    <h4 className="prize-orbit-name" title={item.prize.name}>
                      {item.prize.name}
                    </h4>
                    {detailSubtext && (
                      <div className="prize-orbit-winner-count">{detailSubtext}</div>
                    )}
                    <span className="prize-orbit-rem sr-only">{item.remainingLabel}</span>
                  </div>

                  {/* Controlled one-shot golden light sweep across card surface */}
                  <div
                    ref={(el) => {
                      lightSweepRefs.current[idx] = el;
                    }}
                    className="prize-orbit-light-sweep"
                    data-testid={item.isGrand ? 'grand-prize-light-sweep' : undefined}
                    aria-hidden="true"
                  />

                  <div
                    ref={(el) => {
                      glowLayerRefs.current[idx] = el;
                    }}
                    className="prize-orbit-card-highlight"
                    aria-hidden="true"
                  />

                  <span
                    ref={(el) => {
                      holdBarRefs.current[idx] = el;
                    }}
                    className="prize-orbit-hold-bar"
                    aria-hidden="true"
                  />

                  <div
                    ref={(el) => {
                      dimVeilRefs.current[idx] = el;
                    }}
                    className="prize-orbit-depth-veil"
                    aria-hidden="true"
                  />
                </div>
              </div>
            );
        })}
        </div>
      )}
    </div>
  );
};

export default PrizeOrbit;
