import React from 'react';
import type {
  CanonicalStageScene,
  DrawAnimationSettings,
  StageAudioCueMeta,
  StageAudioCueName,
  WinningCandidate,
} from '@/types';
import type { GrandBoxRefs } from './timelines';
import { VerticalThreeCardReel } from './VerticalThreeCardReel';

export interface GrandGiftBoxProps {
  refs: React.RefObject<GrandBoxRefs>;
  scene: CanonicalStageScene;
  winningBib: string;
  winnerName: string;
  winnerCategory: string;
  prizeName: string;
  winners?: WinningCandidate[];
  sampleBibs: string[];
  batchIndex?: number;
  batchTotal?: number;
  isGrandPrize: boolean;
  animationSettings: DrawAnimationSettings;
  previewRunNonce?: number;
  previewStartAtDigitPhase?: boolean;
  onBoxClick?: () => void;
  onAudioCue?: (cue: StageAudioCueName, meta?: StageAudioCueMeta) => void;
}

export const GrandGiftBox: React.FC<GrandGiftBoxProps> = ({
  refs: boxRefsObj,
  scene,
  winningBib,
  winnerName,
  winnerCategory,
  prizeName,
  winners,
  sampleBibs,
  batchIndex,
  batchTotal,
  isGrandPrize,
  animationSettings,
  previewRunNonce = 0,
  previewStartAtDigitPhase = false,
  onBoxClick,
  onAudioCue,
}) => {
  const assignRef = <K extends keyof GrandBoxRefs>(key: K) => {
    return (el: GrandBoxRefs[K]) => {
      if (boxRefsObj.current) {
        boxRefsObj.current[key] = el;
      }
    };
  };

  const isMultiDraw = Boolean(winners && winners.length > 1);
  const isMultiReelActive =
    isMultiDraw &&
    (scene === 'NUMBER_SELECTION' ||
      scene === 'WINNER_REVEAL' ||
      scene === 'WINNER_CONFIRMED');

  return (
    <div
      ref={assignRef('stageGroup')}
      className={`gdm-stage-group${isMultiDraw ? ' is-multi-draw-group' : ''}${
        isMultiReelActive ? ' is-multi-reel-active' : ''
      }`}
      data-testid="grand-gift-box"
    >
      {/* Scene 06 Backdrop Darkening Veil */}
      <div
        ref={assignRef('backdropDimVeil')}
        className="gdm-backdrop-dim-veil"
        aria-hidden="true"
      />

      {/* Environmental Studio Lighting Behind Gift Box (Deep Navy, BCA Blue & Restrained Teal — No Yellow Circle) */}
      <div
        ref={assignRef('boxGlow')}
        className="box-glow gdm-draw-box-glow"
        data-testid="box-ambient-lighting"
        aria-hidden="true"
      >
        <span className="gdm-ambient-plane ambient-plane-blue" />
        <span className="gdm-ambient-plane ambient-plane-teal" />
        <span className="gdm-ambient-plane ambient-plane-rim" />
      </div>

      {/* Grand Prize Exclusive: Broad Directional Studio Lighting Planes Behind the Box */}
      <div
        ref={assignRef('boxOuterHaloLayer')}
        className="grand-box-multi-glow"
        data-testid="grand-box-multi-glow"
        style={{ opacity: 0, display: isGrandPrize ? 'block' : 'none' }}
        aria-hidden="true"
      >
        <span className="grand-box-halo-ring halo-ring-outer" />
        <span className="grand-box-halo-ring halo-ring-mid" />
        <span className="grand-box-halo-ring halo-ring-core" />
      </div>

      {/* Grand Prize Exclusive: Golden Shockwave / Light Burst on Box Landing */}
      <div
        ref={assignRef('boxLandingShockwave')}
        className="grand-box-landing-shockwave"
        data-testid="grand-box-landing-shockwave"
        style={{ opacity: 0, display: isGrandPrize ? 'block' : 'none' }}
        aria-hidden="true"
      />

      {/* Grand Prize Exclusive: Large Golden Light Explosion on Box Opening */}
      <div
        ref={assignRef('boxGrandExplosionRing')}
        className="grand-box-opening-explosion"
        data-testid="grand-box-opening-explosion"
        style={{ opacity: 0, display: isGrandPrize ? 'block' : 'none' }}
        aria-hidden="true"
      />

      {/* Non-rendered structural refs preserved cleanly without radial conic beams; grounded floorShadow active */}
      <div ref={assignRef('boxRays')} className="box-rays gdm-draw-box-rays" aria-hidden="true" style={{ display: 'none' }} />
      {isGrandPrize && (
        <div ref={assignRef('boxRays2')} className="box-rays rays-2 gdm-draw-box-rays" aria-hidden="true" style={{ display: 'none' }} />
      )}
      <div ref={assignRef('floorShadow')} className="gdm-floor-shadow" data-testid="box-floor-shadow" aria-hidden="true" />

      {/* Scenes 04, 05 & 06: Emerging Vertical Three-Card Slot Reel -> Progressive Digit Lock -> Hero Winner */}
      <VerticalThreeCardReel
        boxRefsRef={boxRefsObj}
        scene={scene}
        winningBib={winningBib}
        winnerName={winnerName}
        winnerCategory={winnerCategory}
        prizeName={prizeName}
        winners={winners}
        sampleBibs={sampleBibs}
        batchIndex={batchIndex}
        batchTotal={batchTotal}
        isGrandPrize={isGrandPrize}
        animationSettings={animationSettings}
        previewRunNonce={previewRunNonce}
        previewStartAtDigitPhase={previewStartAtDigitPhase}
        onAudioCue={onAudioCue}
      />

      {/* Official Layered Gift Box (`Box_Closed.png`, `Box_Bottom_Open.png`, `Box_Lid_Open.png`, `Gold_Elipse.png`) */}
      <div
        ref={assignRef('boxAssembly')}
        className={`draw-box gdm-draw-box ${isGrandPrize ? 'grand-box' : ''}`}
        data-testid="draw-box"
      >
        <div ref={assignRef('boxShaker')} className="box-shaker">
          <div className="gift-box-image-assembly" aria-hidden="true">
            {/* Subtle Dynamic Rim & Top Lighting Layer */}
            <div
              ref={assignRef('boxDynamicLightLayer')}
              className="gift-box-dynamic-light"
              data-testid="box-dynamic-light"
            />

            {/* Grand Prize Exclusive: Subtle Emerging Energy Effects Around the Box */}
            <div
              ref={assignRef('boxEnergyWaveLayer')}
              className="grand-box-energy-waves"
              data-testid="grand-box-energy-waves"
              style={{ opacity: 0, display: isGrandPrize ? 'block' : 'none' }}
              aria-hidden="true"
            >
              <span className="grand-box-energy-ring energy-ring-1" />
              <span className="grand-box-energy-ring energy-ring-2" />
            </div>

            {/* Grand Prize Exclusive: Animated Gold Particles Floating Around the Box */}
            <div
              ref={assignRef('boxFloatingGoldParticlesLayer')}
              className="grand-box-floating-particles"
              data-testid="grand-box-floating-particles"
              style={{ opacity: 0, display: isGrandPrize ? 'block' : 'none' }}
              aria-hidden="true"
            >
              <span className="grand-box-gold-orb gold-orb-1" />
              <span className="grand-box-gold-orb gold-orb-2" />
              <span className="grand-box-gold-orb gold-orb-3" />
              <span className="grand-box-gold-orb gold-orb-4" />
              <span className="grand-box-gold-orb gold-orb-5" />
              <span className="grand-box-gold-orb gold-orb-6" />
              <span className="grand-box-gold-orb gold-orb-7" />
              <span className="grand-box-gold-orb gold-orb-8" />
            </div>

            {/* Layer 3: Subtle Interior Golden Glow Scoped Inside Open Box Cavity */}
            <div
              ref={assignRef('boxRadianceLayer')}
              className={`gift-box-cavity-radiance ${isGrandPrize ? 'gift-box-cavity-radiance-grand' : ''}`}
              style={{ opacity: 0 }}
            >
              <img
                src="/assets/gift-box/Gold_Elipse.png"
                alt=""
                className="gift-box-radiance-img"
                draggable={false}
              />
            </div>

            {/* Layer 3B: Subtle Emerging Energy & Golden Light Motes From Inside Open Cavity */}
            <div
              ref={assignRef('boxOpeningParticlesLayer')}
              className="gift-box-opening-particles"
              data-testid="box-opening-particles"
              style={{ opacity: 0 }}
            >
              <span className="gift-box-particle-mote mote-1" />
              <span className="gift-box-particle-mote mote-2" />
              <span className="gift-box-particle-mote mote-3" />
              <span className="gift-box-particle-mote mote-4" />
              <span className="gift-box-particle-mote mote-5" />
              <span className="gift-box-particle-mote mote-6" />
              <span className="gift-box-particle-mote mote-7" />
              <span className="gift-box-particle-mote mote-8" />
            </div>

            {/* Layer 4: Stationary Open Box Body (`Box_Bottom_Open.png`) */}
            <div
              ref={assignRef('boxOpenedBodyLayer')}
              className="gift-box-layer gift-box-opened-body-layer"
              style={{ opacity: 0 }}
            >
              <img
                src="/assets/gift-box/Box_Bottom_Open.png"
                alt=""
                className="gift-box-img"
                draggable={false}
              />
            </div>

            {/* Layer 7: Independently Animated Gift Box Lid (`Box_Lid_Open.png`) */}
            <div
              ref={assignRef('boxLidLayer')}
              className="gift-box-layer gift-box-lid-layer"
              style={{ opacity: 0 }}
            >
              <img
                src="/assets/gift-box/Box_Lid_Open.png"
                alt=""
                className="gift-box-img"
                draggable={false}
              />
            </div>

            {/* Closed Gift Box State (`Box_Closed.png`) + Periodic Specular Surface Reflection */}
            <div
              ref={assignRef('boxClosedLayer')}
              className="gift-box-layer gift-box-closed-layer"
              style={{ opacity: 1 }}
            >
              <img
                src="/assets/gift-box/Box_Closed.png"
                alt="BCA Gift Box"
                className="gift-box-img"
                draggable={false}
              />
              <div className="gift-box-sheen-clip">
                <div
                  ref={assignRef('boxSheenLayer')}
                  className="gift-box-sheen-layer"
                  data-testid="box-surface-sheen"
                />
              </div>
            </div>
          </div>

          {/* Presentation Interactive Hotspot (Click/Touch anywhere on the box) */}
          <button
            type="button"
            ref={assignRef('boxHitArea')}
            className="gift-box-hit-area"
            onClick={onBoxClick}
            aria-label="Interactive Presentation Gift Box"
            title="Click to open or close gift box"
          />

          {/* Legacy elements preserved for backward compatibility */}
          <div ref={assignRef('boxLid')} className="box-lid" aria-hidden="true" style={{ display: 'none' }}>
            <span className="ribbon" />
            <span ref={assignRef('boxBow')} className="bow" />
          </div>

          <div ref={assignRef('boxBody')} className="box-body" style={{ display: 'none' }}>
            <div
              ref={assignRef('cavityGlow')}
              className="gdm-box-mouth-glow"
              aria-hidden="true"
            />
            <span ref={assignRef('seamGlow')} className="box-seam" aria-hidden="true" />
            <span ref={assignRef('ribbonVertical')} className="ribbon" aria-hidden="true" />
            <div className="box-label">
              <small>BCA × CITRALAND</small>
              <b>{isGrandPrize ? 'GRAND PRIZE' : 'GRAND DRAW'}</b>
            </div>
          </div>
        </div>
      </div>

      {/* Golden-White Burst Flash Overlay when DrawBox Lid Pops Off */}
      <div
        ref={assignRef('burstFlash')}
        className="shuffle-flash gdm-shuffle-flash"
        aria-hidden="true"
      />
    </div>
  );
};

export default GrandGiftBox;
