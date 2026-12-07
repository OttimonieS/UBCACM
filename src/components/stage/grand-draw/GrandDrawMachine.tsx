import React, { useEffect, useRef, useCallback } from 'react';
import gsap from 'gsap';
import type {
  CanonicalStageScene,
  DrawAnimationSettings,
  Prize,
  StageAudioCueMeta,
  StageAudioCueName,
  StageCelebrationAction,
  StageLiveEffectOverrides,
  WinningCandidate,
} from '@/types';
import {
  DEFAULT_ANIMATION_SETTINGS,
  isGrandPrizeExperienceActive,
  resolveDrawSchedule,
  resolveGrandPrizeExperienceSettings,
  sanitizeAnimationSettings,
} from '@/constants/animationSettings';
import { burst } from '@/components/stage/bca/celebrate';
import { stageSync } from '@/services/stageSync';
import { PrizePreviewPage } from '@/components/stage/bca/PrizePreviewPage';
import {
  STAGE_BG_8K,
  STAGE_BG_FHD,
  useIsEmbeddedPreview,
} from '@/components/stage/bca/stageBrandAssets';
import { GrandGiftBox } from './GrandGiftBox';
import { BibAndParticleCanvas } from './BibAndParticleCanvas';
import {
  type GrandBoxRefs,
  type BibOrbitState,
  createInitialBibOrbitState,
  killActiveBoxTweens,
  resetBoxToClosedPosture,
  prepareBoxForSeamlessTransition,
  PrizeAndBoxStageIntroTimeline,
  BoxEntranceTimeline,
  BoxCountdownAnticipationTimeline,
  BibGatherTimeline,
  BoxShakeTimeline,
  BibCardExplosionBoxTimeline,
  BoxOpeningTimeline,
  WinnerTicketRevealTimeline,
  WinnerConfirmationTimeline,
  NextDrawTransitionTimeline,
  BoxIdleTimeline,
  BoxPresentationOpeningTimeline,
  BoxPresentationResetTimeline,
} from './timelines';

const PRELOAD_GIFT_BOX_ASSETS = [
  '/assets/gift-box/Box_Closed.png',
  '/assets/gift-box/Box_Bottom_Open.png',
  '/assets/gift-box/Box_Lid_Open.png',
  '/assets/gift-box/Gold_Elipse.png',
];

export interface GrandDrawMachineProps {
  scene: CanonicalStageScene;
  prize: Prize;
  prizes?: Prize[];
  confirmedDrawsCount?: number;
  poolSize?: number;
  countdown: number;
  drawNumber: number;
  totalDraws?: number;
  completedDraws?: number;
  winner: WinningCandidate | null;
  winners?: WinningCandidate[];
  sampleBibs: string[];
  animationSettings?: DrawAnimationSettings;
  previewRunNonce?: number;
  previewOnlyBoxShake?: boolean;
  previewStartAtDigitPhase?: boolean;
  isPaused?: boolean;
  celebrationAction?: StageCelebrationAction;
  celebrationNonce?: number;
  celebrationOrigin?: { x: number; y: number } | null;
  celebrationIsGrand?: boolean;
  liveEffectOverrides?: StageLiveEffectOverrides;
  onTriggerConfetti?: (opts: {
    isGrand: boolean;
    originX?: number | null;
    originY?: number | null;
  }) => void;
  onResetConfetti?: () => void;
  onAudioCue?: (cue: StageAudioCueName, meta?: StageAudioCueMeta) => void;
}

export const GrandDrawMachine: React.FC<GrandDrawMachineProps> = ({
  scene,
  prize,
  prizes,
  confirmedDrawsCount,
  drawNumber,
  winner,
  winners,
  sampleBibs,
  animationSettings = DEFAULT_ANIMATION_SETTINGS,
  previewRunNonce = 0,
  previewOnlyBoxShake = false,
  previewStartAtDigitPhase = false,
  isPaused = false,
  celebrationAction = null,
  celebrationNonce = 0,
  celebrationOrigin = null,
  celebrationIsGrand,
  liveEffectOverrides,
  onTriggerConfetti,
  onResetConfetti,
  onAudioCue,
}) => {
  const boxRefs = useRef<GrandBoxRefs>({
    stageGroup: null,
    backdropDimVeil: null,
    boxAssembly: null,
    boxShaker: null,
    boxGlow: null,
    boxRays: null,
    boxRays2: null,
    boxBody: null,
    boxLid: null,
    boxBow: null,
    ribbonVertical: null,
    seamGlow: null,
    cavityGlow: null,
    burstFlash: null,
    floorShadow: null,
    spotlight: null,
    boxClosedLayer: null,
    boxOpenedLayer: null,
    boxOpenedBodyLayer: null,
    boxLidLayer: null,
    boxRadianceLayer: null,
    boxSheenLayer: null,
    boxDynamicLightLayer: null,
    boxOpeningParticlesLayer: null,
    boxLandingShockwave: null,
    boxOuterHaloLayer: null,
    boxFloatingGoldParticlesLayer: null,
    boxEnergyWaveLayer: null,
    boxGrandExplosionRing: null,
    prizeShowcaseWrapper: null,
    prizeShowcaseHeader: null,
    prizeShowcaseCard: null,
    prizeShowcaseFloat: null,
    prizeTrailGlow: null,
    prizeGlossSweep: null,
    persistentPrizeDisplay: null,
    reelStageContainer: null,
    winnerTicket: null,
    winnerBibText: null,
    winnerMeta: null,
    winnerHeaderLabel: null,
    winnerCongratsLabel: null,
    confirmedBadge: null,
    winnerCategoryBadge: null,
    winnerGrandBadge: null,
    winnerOdometerRow: null,
    winnerBibSweep: null,
    winnerDividerEl: null,
    winnerNameEl: null,
    winnerNameShimmer: null,
    winnerPrizeRowEl: null,
    winnerPrizeLabelEl: null,
    winnerPrizeValueEl: null,
    winnerPrizeAccents: null,
    winnerAmbientGlow: null,
    winnerBorderSweep: null,
    winnerCardParticles: null,
    winnerSparkleStars: null,
  });

  const orbitStateRef = useRef<BibOrbitState>(createInitialBibOrbitState());
  const latestCelebrationOriginRef = useRef(celebrationOrigin);
  latestCelebrationOriginRef.current = celebrationOrigin;
  const latestCelebrationIsGrandRef = useRef(celebrationIsGrand);
  latestCelebrationIsGrandRef.current = celebrationIsGrand;
  const onTriggerConfettiRef = useRef(onTriggerConfetti);
  onTriggerConfettiRef.current = onTriggerConfetti;
  const onResetConfettiRef = useRef(onResetConfetti);
  onResetConfettiRef.current = onResetConfetti;
  const onAudioCueRef = useRef(onAudioCue);
  onAudioCueRef.current = onAudioCue;
  const emitAudioCue = useCallback(
    (cue: StageAudioCueName, meta?: StageAudioCueMeta) => {
      onAudioCueRef.current?.(cue, meta);
    },
    []
  );
  const prevSceneRef = useRef<CanonicalStageScene | null>(null);
  const prevPrizeIdRef = useRef<string>(prize.id);
  const hasCompletedIntroForPrizeRef = useRef<string | null>(null);
  const prevNonceRef = useRef<number>(previewRunNonce);
  const openingHasStartedForDrawRef = useRef<string | null>(null);
  const confirmedCelebratedKeyRef = useRef<string | null>(null);
  const presentationStateRef = useRef<'IDLE_CLOSED' | 'IDLE_INTRO' | 'OPENING' | 'OPENED' | 'CLOSING'>('IDLE_CLOSED');
  const lastHandledBoxNonceRef = useRef<number>(0);
  const activeTimelinesRef = useRef<gsap.core.Timeline[]>([]);
  const lastCelebrationNonceRef = useRef<number>(0);
  const celebrationActionRef = useRef<StageCelebrationAction>(celebrationAction);
  const isPausedRef = useRef<boolean>(Boolean(isPaused));
  isPausedRef.current = Boolean(isPaused);
  const sampleBibsRef = useRef<string[]>(sampleBibs);
  sampleBibsRef.current = sampleBibs;
  const settingsRef = useRef<DrawAnimationSettings>(sanitizeAnimationSettings(animationSettings));

  useEffect(() => {
    settingsRef.current = sanitizeAnimationSettings(animationSettings);
  }, [animationSettings]);

  useEffect(() => {
    celebrationActionRef.current = celebrationAction;
  }, [celebrationAction]);

  const isEmbedded = useIsEmbeddedPreview();

  // Preload box assets and prize image to prevent frame stutter or blank textures during animations
  useEffect(() => {
    if (typeof Image === 'undefined') return;
    const assetsToPreload = [
      isEmbedded ? STAGE_BG_FHD : STAGE_BG_8K,
      ...PRELOAD_GIFT_BOX_ASSETS,
    ];
    for (const src of assetsToPreload) {
      const img = new Image();
      img.decoding = 'async';
      img.src = src;
    }
    const trimmedPrizeImg = (prize.image_path || '').trim();
    if (trimmedPrizeImg) {
      const prizeImg = new Image();
      prizeImg.decoding = 'async';
      prizeImg.src = trimmedPrizeImg;
    }
  }, [prize.image_path, isEmbedded]);

  const isGrandPrize = isGrandPrizeExperienceActive(prize, animationSettings);
  const gpSettings = resolveGrandPrizeExperienceSettings(animationSettings);
  const effectiveMultiWinners = winners && winners.length > 1 ? winners : undefined;
  const isMultiDraw = Boolean(effectiveMultiWinners && effectiveMultiWinners.length > 1);
  const multiWinnerCount = effectiveMultiWinners?.length ?? 1;
  const winningBib = effectiveMultiWinners?.[0]?.bibNumber || winner?.bibNumber || '000000';
  const winnerName = effectiveMultiWinners?.[0]?.participantName || winner?.participantName || 'MARATHON RUNNER';
  const winnerCategory = effectiveMultiWinners?.[0]?.category || winner?.category || 'FULL MARATHON';
  const batchDrawKey = effectiveMultiWinners
    ? effectiveMultiWinners.map((w) => w.drawId).join(',')
    : winner?.drawId || `${prize.id}-${drawNumber}`;

  // Interactive Presentation Hotspot Handler (strictly visual — NEVER triggers a draw)
  const handleBoxClick = useCallback(() => {
    // Only permit visual opening in non-rolling scenes (READY / DRAW_PREPARATION)
    if (scene !== 'DRAW_PREPARATION' && scene !== 'READY') return;
    const refs = boxRefs.current;
    if (presentationStateRef.current === 'IDLE_CLOSED') {
      presentationStateRef.current = 'OPENING';
      killActiveBoxTweens(refs);
      emitAudioCue('box_pop', { isGrand: isGrandPrize });
      BoxPresentationOpeningTimeline(refs, () => {
        presentationStateRef.current = 'OPENED';
      });
    } else if (presentationStateRef.current === 'OPENED') {
      presentationStateRef.current = 'CLOSING';
      killActiveBoxTweens(refs);
      emitAudioCue('box_seal_snap', { isGrand: isGrandPrize });
      BoxPresentationResetTimeline(refs, () => {
        presentationStateRef.current = 'IDLE_CLOSED';
        BoxIdleTimeline(refs, settingsRef.current, isGrandPrize);
      });
    }
  }, [scene, isGrandPrize, emitAudioCue]);

  // Subscribe to operator box presentation commands ('open' | 'reset' | 'preview')
  useEffect(() => {
    const unsub = stageSync.subscribe((payload) => {
      if (!payload.boxPresentationAction) return;
      if (payload.boxPresentationNonce && payload.boxPresentationNonce === lastHandledBoxNonceRef.current) {
        return;
      }
      if (payload.boxPresentationNonce) {
        lastHandledBoxNonceRef.current = payload.boxPresentationNonce;
      }

      const action = payload.boxPresentationAction;
      // Run on next animation frame so any React scene effect from the same broadcast settles first
      requestAnimationFrame(() => {
        const refs = boxRefs.current;
        if (action === 'open' || action === 'preview') {
          presentationStateRef.current = 'OPENING';
          killActiveBoxTweens(refs);
          emitAudioCue('box_pop', { isGrand: isGrandPrize });
          BoxPresentationOpeningTimeline(refs, () => {
            presentationStateRef.current = 'OPENED';
          });
        } else if (action === 'reset') {
          presentationStateRef.current = 'CLOSING';
          killActiveBoxTweens(refs);
          emitAudioCue('box_seal_snap', { isGrand: isGrandPrize });
          BoxPresentationResetTimeline(refs, () => {
            presentationStateRef.current = 'IDLE_CLOSED';
            BoxIdleTimeline(refs, settingsRef.current, isGrandPrize);
          });
        }
      });
    });

    return unsub;
  }, [isGrandPrize, emitAudioCue]);

  // Drive reusable GSAP timelines strictly from authoritative scene transitions
  useEffect(() => {
    const refs = boxRefs.current;
    const orbit = orbitStateRef.current;
    const cfg = settingsRef.current;
    const sched = resolveDrawSchedule(cfg, winningBib.length, isGrandPrize);
    const prevScene = prevSceneRef.current;
    const prevPrizeId = prevPrizeIdRef.current;
    const prizeChanged = prevPrizeId !== prize.id;
    const nonceChanged = prevNonceRef.current !== previewRunNonce;
    prevSceneRef.current = scene;
    prevPrizeIdRef.current = prize.id;
    prevNonceRef.current = previewRunNonce;

    if (nonceChanged || prizeChanged) {
      openingHasStartedForDrawRef.current = null;
      confirmedCelebratedKeyRef.current = null;
      orbit.celebratedDrawKey = null;
      orbit.winnerIdleCelebrationActive = false;
    }

    const activeTimelines: gsap.core.Timeline[] = [];
    activeTimelinesRef.current = activeTimelines;
    const drawKey = `${batchDrawKey}-${previewRunNonce}`;

    // Strictly guarantee the flying prize showcase card can NEVER stay stuck on screen once draw begins
    if (scene !== 'DRAW_PREPARATION' && scene !== 'READY' && scene !== 'COUNTDOWN') {
      if (refs.prizeShowcaseWrapper) {
        gsap.set(refs.prizeShowcaseWrapper, { opacity: 0 });
      }
      if (refs.prizeShowcaseCard) {
        gsap.set(refs.prizeShowcaseCard, { opacity: 0 });
      }
    }

    switch (scene) {
      case 'DRAW_PREPARATION':
      case 'READY': {
        openingHasStartedForDrawRef.current = null;
        confirmedCelebratedKeyRef.current = null;
        // PREPARE DRAW: Shows ONLY the closed gift box with subtle idle float. ZERO bib cards on stage.
        orbit.active = false;
        orbit.streamAlpha = 0;
        orbit.cardAlpha = 0;
        orbit.gatherProgress = 0;
        orbit.convergence = 0;
        orbit.celebratedDrawKey = null;
        orbit.winnerIdleCelebrationActive = false;
        if (
          scene === 'DRAW_PREPARATION' &&
          celebrationActionRef.current !== 'replay-box-entrance' &&
          (prevScene === null ||
            prevScene === 'WELCOME' ||
            nonceChanged ||
            prizeChanged ||
            hasCompletedIntroForPrizeRef.current !== prize.id)
        ) {
          presentationStateRef.current = 'IDLE_CLOSED';
          hasCompletedIntroForPrizeRef.current = prize.id;
          activeTimelines.push(
            PrizeAndBoxStageIntroTimeline(refs, orbit, cfg, isGrandPrize, emitAudioCue)
          );
        } else if (prevScene === null || prevScene === 'WELCOME' || nonceChanged || prizeChanged) {
          presentationStateRef.current = 'IDLE_CLOSED';
          const enterTl = BoxEntranceTimeline(refs, orbit, cfg, false, isGrandPrize, emitAudioCue);
          enterTl.add(BoxIdleTimeline(refs, cfg, isGrandPrize));
          activeTimelines.push(enterTl);
        } else if (prevScene !== 'DRAW_PREPARATION' && prevScene !== 'READY') {
          presentationStateRef.current = 'IDLE_CLOSED';
          resetBoxToClosedPosture(refs, orbit);
          const enterTl = BoxEntranceTimeline(refs, orbit, cfg, true, isGrandPrize, emitAudioCue);
          enterTl.add(BoxIdleTimeline(refs, cfg, isGrandPrize));
          activeTimelines.push(enterTl);
        } else if (presentationStateRef.current === 'IDLE_CLOSED' && !prizeChanged && prevScene !== 'DRAW_PREPARATION') {
          BoxIdleTimeline(refs, cfg, isGrandPrize);
        }
        break;
      }

      case 'COUNTDOWN': {
        openingHasStartedForDrawRef.current = null;
        // COUNTDOWN: Minimal 2s anticipation period on the closed gift box. ZERO bib cards yet.
        orbit.active = false;
        orbit.streamAlpha = 0;
        orbit.cardAlpha = 0;
        activeTimelines.push(BoxCountdownAnticipationTimeline(refs, orbit, cfg, emitAudioCue));
        break;
      }

      case 'BOX_ANIMATION': {
        // Scenes 01 & 02 + Scene 03 Seal & Shake (`ShuffleState`):
        // Floating-lid Orbit -> Gather into open DrawBox -> Lid snaps shut -> Box shakes with seam leak
        openingHasStartedForDrawRef.current = null;
        if (
          prevScene === 'COUNTDOWN' ||
          prevScene === 'READY' ||
          prevScene === 'DRAW_PREPARATION'
        ) {
          prepareBoxForSeamlessTransition(refs, orbit);
        } else {
          resetBoxToClosedPosture(refs, orbit);
        }

        if (previewOnlyBoxShake) {
          activeTimelines.push(BoxShakeTimeline(refs, cfg, 0, isGrandPrize, emitAudioCue));
        } else if (cfg.animationPreset === 'bib-card-explosion') {
          activeTimelines.push(BibGatherTimeline(orbit, cfg));
          activeTimelines.push(
            BibCardExplosionBoxTimeline(refs, orbit, cfg, isGrandPrize, emitAudioCue)
          );
        } else {
          const sealAtSec = sched.orbitSec + sched.convergenceSec;
          activeTimelines.push(BibGatherTimeline(orbit, cfg));
          activeTimelines.push(
            BoxShakeTimeline(refs, cfg, sealAtSec, isGrandPrize, emitAudioCue)
          );
        }
        break;
      }

      case 'BOX_REVEAL': {
        // Scene 03 Opening (`ShuffleState` `open`): Lid pops off (-520, -32deg, opacity 0) with rays & flash -> 3-Card Slot emerges
        if (openingHasStartedForDrawRef.current !== drawKey) {
          openingHasStartedForDrawRef.current = drawKey;
          killActiveBoxTweens(refs);
          emitAudioCue('box_charge_rumble_stop');

          const openTl = BoxOpeningTimeline(
            refs,
            () => {
              orbit.burstTriggerCount += 1;
            },
            cfg,
            orbit,
            isGrandPrize,
            emitAudioCue
          );
          activeTimelines.push(openTl);
        }
        break;
      }

      case 'NUMBER_SELECTION': {
        // Scene 04 (3-Card Vertical Reel) + Scene 05 (Progressive Digit Odometer Lock)
        orbit.active = false;
        orbit.streamAlpha = 0;
        orbit.seamSparkIntensity = 0;
        emitAudioCue('box_charge_rumble_stop');

        if (openingHasStartedForDrawRef.current !== drawKey) {
          // Entered directly (e.g. CRM Quick Reel / Digit Preview): set open sunburst framing immediately
          openingHasStartedForDrawRef.current = drawKey;
          emitAudioCue('card_out_whoosh', { isMulti: isMultiDraw, isGrand: isGrandPrize });
          killActiveBoxTweens(refs, orbit);
          if (refs.boxAssembly) {
            gsap.set(refs.boxAssembly, {
              x: 0,
              y: 44,
              rotation: 0,
              scaleX: 0.9,
              scaleY: 0.9,
              opacity: 0,
            });
          }
          if (refs.boxLid) {
            gsap.set(refs.boxLid, {
              x: -44,
              y: -520,
              rotation: -32,
              opacity: 0,
            });
          }
          if (refs.boxGlow) {
            gsap.set(refs.boxGlow, { opacity: 0.72, scale: 1.04 });
          }
          if (refs.boxRays) {
            gsap.set(refs.boxRays, { opacity: 0.26, scale: 1, rotation: 16 });
          }
          if (refs.floorShadow) {
            gsap.set(refs.floorShadow, { y: 28, scaleX: 0.92, opacity: 0.42 });
          }
          if (refs.reelStageContainer) {
            gsap.fromTo(
              refs.reelStageContainer,
              { y: 64, scale: 0.9, opacity: 0 },
              {
                y: 0,
                scale: 1,
                opacity: 1,
                duration: cfg.cardTransitionDuration,
                ease: 'expo.out',
              }
            );
          }
        }
        break;
      }

      case 'WINNER_REVEAL': {
        // Scene 06: Final Winner Reveal (PREVIOUS & NEXT fade out, Hero Card expands, Spotlight blooms)
        const alreadyOpened = openingHasStartedForDrawRef.current === drawKey;
        openingHasStartedForDrawRef.current = drawKey;
        killActiveBoxTweens(refs, orbit);
        orbit.active = false;
        orbit.streamAlpha = 0;
        orbit.cardAlpha = 0;
        orbit.seamSparkIntensity = 0;
        emitAudioCue('spin_drum_roll_stop', { withLockAccent: false });
        emitAudioCue('number_reveal', { isGrand: isGrandPrize, isMulti: isMultiDraw });

        const revealTl = WinnerTicketRevealTimeline(refs, winningBib, sampleBibsRef.current, {
          immediateLock: !alreadyOpened,
          durationSec: cfg.winnerCardEntranceDuration,
          settings: cfg,
          orbitState: orbit,
          drawKey,
          isGrandPrize,
          isMultiDraw,
          multiWinnerCount,
        });
        activeTimelines.push(revealTl);
        break;
      }

      case 'WINNER_CONFIRMED': {
        orbit.active = false;
        orbit.streamAlpha = 0;
        orbit.cardAlpha = 0;
        orbit.seamSparkIntensity = 0;
        activeTimelines.push(
          WinnerConfirmationTimeline(refs, winningBib, orbit, cfg, isGrandPrize, {
            isMultiDraw,
          })
        );
        if (confirmedCelebratedKeyRef.current !== drawKey) {
          confirmedCelebratedKeyRef.current = drawKey;
          orbit.celebratedDrawKey = drawKey;
          emitAudioCue(isGrandPrize ? 'grand_winner_fanfare' : 'winner_fanfare', {
            isGrand: isGrandPrize,
            isMulti: isMultiDraw,
          });
          if (onTriggerConfettiRef.current) {
            onTriggerConfettiRef.current({ isGrand: isGrandPrize });
          } else {
            burst(isGrandPrize, { gpSettings });
          }
        }
        break;
      }

      case 'NEXT_DRAW': {
        openingHasStartedForDrawRef.current = null;
        confirmedCelebratedKeyRef.current = null;
        orbit.celebratedDrawKey = null;
        orbit.winnerIdleCelebrationActive = false;
        presentationStateRef.current = 'IDLE_CLOSED';
        emitAudioCue('box_charge_rumble_stop');
        emitAudioCue('spin_drum_roll_stop');
        const nextTl = NextDrawTransitionTimeline(refs, orbit, undefined, cfg);
        nextTl.add(BoxIdleTimeline(refs, cfg, isGrandPrize));
        activeTimelines.push(nextTl);
        break;
      }

      default:
        break;
    }

    if (isPausedRef.current) {
      activeTimelines.forEach((tl) => tl.paused(true));
    }

    return () => {
      void activeTimelines;
    };
  }, [
    scene,
    prize.id,
    drawNumber,
    winner?.drawId,
    batchDrawKey,
    winningBib,
    isGrandPrize,
    isMultiDraw,
    multiWinnerCount,
    previewRunNonce,
    previewOnlyBoxShake,
  ]);

  // Pause / resume active GSAP timelines cleanly
  useEffect(() => {
    activeTimelinesRef.current.forEach((tl) => {
      if (tl && typeof tl.paused === 'function') {
        tl.paused(Boolean(isPaused));
      }
    });
  }, [isPaused]);

  // Handle live celebration actions dispatched from Control Room without altering DB/settings
  useEffect(() => {
    if (!celebrationAction || !celebrationNonce) return;
    if (celebrationNonce === lastCelebrationNonceRef.current) return;
    lastCelebrationNonceRef.current = celebrationNonce;

    const orbit = orbitStateRef.current;
    if (celebrationAction === 'confetti' || celebrationAction === 'grand-celebration') {
      orbit.celebrationRunId += 1;
      orbit.winnerIdleCelebrationActive = true;
      const useGrand =
        typeof latestCelebrationIsGrandRef.current === 'boolean'
          ? latestCelebrationIsGrandRef.current
          : celebrationAction === 'grand-celebration' || isGrandPrize;
      const ox = latestCelebrationOriginRef.current?.x ?? null;
      const oy = latestCelebrationOriginRef.current?.y ?? null;
      if (onTriggerConfettiRef.current) {
        onTriggerConfettiRef.current({
          isGrand: useGrand,
          originX: ox,
          originY: oy,
        });
      } else {
        burst(useGrand, { originX: ox, originY: oy, gpSettings });
      }
    } else if (celebrationAction === 'reset-celebration') {
      orbit.winnerIdleCelebrationActive = false;
      orbit.celebratedDrawKey = null;
      confirmedCelebratedKeyRef.current = null;
      onResetConfettiRef.current?.();
    }
  }, [celebrationAction, celebrationNonce, isGrandPrize, gpSettings]);

  // Full cleanup on unmount
  useEffect(() => {
    const refs = boxRefs.current;
    const orbit = orbitStateRef.current;
    return () => {
      emitAudioCue('box_charge_rumble_stop');
      emitAudioCue('spin_drum_roll_stop');
      killActiveBoxTweens(refs, orbit);
    };
  }, [emitAudioCue]);

  const sectionTestId =
    scene === 'WINNER_CONFIRMED'
      ? 'winner-confirmation-state'
      : scene === 'WINNER_REVEAL'
      ? 'winner-reveal-state'
      : 'grand-draw-state';

  const isRevealBrandScene =
    scene === 'BOX_REVEAL' ||
    scene === 'NUMBER_SELECTION' ||
    scene === 'WINNER_REVEAL' ||
    scene === 'WINNER_CONFIRMED';

  const isPrizeDockedTop =
    scene === 'NUMBER_SELECTION' ||
    scene === 'WINNER_REVEAL' ||
    scene === 'WINNER_CONFIRMED';

  const resolvedStagePrizeName = (prize?.name || '').trim() || 'Official Marathon Prize';
  const prizeLengthTier =
    resolvedStagePrizeName.length > 52
      ? 'is-very-long-prize'
      : resolvedStagePrizeName.length > 30
        ? 'is-long-prize'
        : 'is-standard-prize';

  const grandCssVars = isGrandPrize
    ? ({
        '--gp-primary-color': gpSettings.primaryCelebrationColor,
        '--gp-secondary-color': gpSettings.secondaryCelebrationColor,
        '--gp-glow-color': gpSettings.glowColor,
        '--gp-winner-accent-color': gpSettings.winnerCardAccentColor,
        '--gp-radial-glow-scale': String(gpSettings.radialGlowSize / 100),
      } as React.CSSProperties)
    : undefined;

  const disableAmbientParticles = liveEffectOverrides?.enableAmbientParticles === false;
  const disableCardGlow = liveEffectOverrides?.enableCardGlow === false;
  const disableLightSweep = liveEffectOverrides?.enableLightSweep === false;

  return (
    <section
      className={`gdm-arena gdm-cinematic-stage scene-${scene.toLowerCase()} ${
        isGrandPrize ? 'is-grand-arena is-grand-prize-exclusive' : ''
      } is-live-draw-brand-scene ${
        isRevealBrandScene ? 'is-reveal-brand-scene' : ''
      }`.trim()}
      style={grandCssVars}
      data-testid={sectionTestId}
      data-machine-scene={scene}
      data-animation-preset={animationSettings.animationPreset ?? 'floating-bib-cards'}
      data-paused={isPaused ? 'true' : 'false'}
      data-grand-prize-exclusive={isGrandPrize ? 'true' : 'false'}
      data-disable-ambient-particles={disableAmbientParticles ? 'true' : 'false'}
      data-disable-card-glow={disableCardGlow ? 'true' : 'false'}
      data-disable-light-sweep={disableLightSweep ? 'true' : 'false'}
    >
      {/* Grand Prize Exclusive Atmospheric Lighting & Gold Vignette Layer */}
      {isGrandPrize && gpSettings.enableBackgroundLightingEffects && (
        <div
          className="grand-prize-atmosphere-layer"
          data-testid="grand-prize-atmosphere-layer"
          aria-hidden="true"
        >
          <span className="grand-atmosphere-beam beam-left" />
          <span className="grand-atmosphere-beam beam-right" />
          <span className="grand-atmosphere-crown" />
        </div>
      )}
      {/* Official BCA x CitraLand Marathon 2026 Brand Backdrop across Live Draw & Reveal */}
      <div
        className="gdm-reveal-brand-chrome"
        data-testid="reveal-brand-chrome"
      >
        <div className="brand-welcome-bg gdm-reveal-brand-bg" aria-hidden="true">
          <img
            src={isEmbedded ? STAGE_BG_FHD : STAGE_BG_8K}
            alt=""
            decoding={isEmbedded ? 'async' : undefined}
            className="brand-welcome-bg-image"
            draggable={false}
          />
          {isRevealBrandScene && <div className="gdm-reveal-ambient-glow" />}
        </div>
      </div>
      {/* Dual-Depth 1920x1080 / 4K Canvas for Elliptical Bib Orbit, Convergence & Gold Particles */}
      <BibAndParticleCanvas
        orbitStateRef={orbitStateRef}
        sampleBibs={sampleBibs}
        winningBib={winningBib}
        winnerCategory={winnerCategory}
        activeScene={scene}
        animationSettings={animationSettings}
        isGrandPrize={isGrandPrize}
        multiWinnerCount={multiWinnerCount}
        isPaused={isPaused}
      />

      {/* Persistent Active Prize Display Above Box (Docks Smoothly to Header During Rolling & Reveal) */}
      <div
        ref={(el) => {
          boxRefs.current.persistentPrizeDisplay = el;
        }}
        className={`gdm-persistent-prize-display ${
          isPrizeDockedTop ? 'is-docked-top' : 'is-above-box'
        } ${isGrandPrize ? 'is-grand-prize' : ''} ${
          multiWinnerCount > 1 ? 'is-multi-draw' : ''
        } ${multiWinnerCount > 3 ? 'is-crowded-multi-draw' : ''} ${prizeLengthTier}`.trim()}
        data-testid="persistent-stage-prize-display"
        data-prize-position={isPrizeDockedTop ? 'docked-top' : 'above-box'}
        data-prize-name={resolvedStagePrizeName}
      >
        <span className="gdm-persistent-prize-kicker" data-testid="persistent-stage-prize-kicker">
          CURRENT PRIZE
        </span>
        <h2
          className="gdm-persistent-prize-title"
          data-testid="persistent-stage-prize-name"
          title={resolvedStagePrizeName}
        >
          {resolvedStagePrizeName}
        </h2>
      </div>

      {/* Full-Viewport Cinematic Flying Prize Presentation Sequence (Left Entrance -> 5s Hold & Glossy Sweep -> Right Exit) */}
      <PrizePreviewPage
        prize={prize}
        prizes={prizes}
        confirmedDrawsCount={confirmedDrawsCount}
        drawNumber={drawNumber}
        boxRefs={boxRefs}
        embeddedInStage
      />

      {/* Simplified Cinematic Center Stage: Anchor Gift Box + Single Winning Bib Card */}
      <div className="gdm-center-stage">
        {/* Preserved data-testid for contract tests; visually hidden (pure 3D stage with zero captions/headlines) */}
        <div className="gdm-minimal-prize-caption hidden" data-testid="board-prize-name" style={{ display: 'none' }}>
          {prize.name}
        </div>

        <GrandGiftBox
          refs={boxRefs}
          scene={scene}
          winningBib={winningBib}
          winnerName={winnerName}
          winnerCategory={winnerCategory}
          prizeName={prize.name}
          winners={effectiveMultiWinners}
          sampleBibs={sampleBibs}
          batchIndex={winner?.batchIndex}
          batchTotal={winner?.batchTotal}
          isGrandPrize={isGrandPrize}
          animationSettings={animationSettings}
          previewRunNonce={previewRunNonce}
          previewStartAtDigitPhase={previewStartAtDigitPhase}
          onBoxClick={handleBoxClick}
          onAudioCue={emitAudioCue}
        />
      </div>
    </section>
  );
};
