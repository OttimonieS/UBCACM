import React, { memo, useState, useEffect, useMemo, useRef, useCallback } from 'react';
import { AnimatePresence, motion, MotionConfig } from 'framer-motion';
import { Backdrop } from './Backdrop';
import { EmbeddedPreviewContext } from './stageBrandAssets';
import { subscribeConfettiEvents } from './celebrate';
import { StageHeader, StageFooter } from './Chrome';
import { FinalState } from './Scenes';
import { FinalCeremonyBackground, FinalCeremonyHeader } from './FinalCeremonyTheme';
import { FullScreenConfettiLayer, type ConfettiBurstRequest } from './FullScreenConfettiLayer';
import { WelcomeSlideshow } from './WelcomeSlideshow';
import { useStageScale, useViewportExpansion, useIdle } from './useStage';
import { GrandDrawMachine } from '@/components/stage/grand-draw/GrandDrawMachine';
import { getAuthToken, subscribeConnectivity, type ConnectivitySnapshot } from '@/services/apiClient';
import { realtimeClient } from '@/services/realtimeClient';
import { stageSync, normalizeStageScene } from '@/services/stageSync';
import { soundEngine } from '@/services/audio';
import {
  dispatchStageAudioCue,
  resolveStageAudioState,
  syncStageAudioMix,
} from '@/services/stageAudioDirector';
import { isTauriEnvironment } from '@/services/tauri';
import type {
  StageScene,
  CanonicalStageScene,
  Prize,
  DrawRecord,
  DrawSettings,
  WinningCandidate,
  DrawAnimationSettings,
  StageAudioCueMeta,
  StageAudioCueName,
  StageBrandingSettings,
  StageCelebrationAction,
  StageLiveEffectOverrides,
  WelcomeSlideId,
} from '@/types';
import { StorageService } from '@/services/storage';
import {
  DEFAULT_ANIMATION_SETTINGS,
  resolveGrandPrizeExperienceSettings,
  sanitizeAnimationSettings,
  sanitizeStageBranding,
} from '@/constants/animationSettings';

export type PresentationPhase =
  | 'idle'
  | 'intro'
  | 'countdown'
  | 'shuffle'
  | 'draw'
  | 'reveal'
  | 'confirm'
  | 'next'
  | 'final';

export interface BcaStageDisplayProps {
  currentScene?: StageScene;
  activePrize?: Prize | null;
  poolSize?: number;
  countdown?: number;
  drawNumber?: number;
  totalDrawsForPrize?: number;
  completedDrawsForPrize?: number;
  sampleBibs?: string[];
  winner?: WinningCandidate | null;
  winners?: WinningCandidate[];
  prizes?: Prize[];
  allConfirmedWinners?: DrawRecord[];
  animationSettings?: DrawAnimationSettings;
  brandingSettings?: StageBrandingSettings;
  isPreviewSimulation?: boolean;
  previewRunNonce?: number;
  overrideScale?: number;
  isEmbeddedPreview?: boolean;
  enableAudioPreview?: boolean;
  isPaused?: boolean;
  celebrationAction?: StageCelebrationAction;
  celebrationNonce?: number;
  celebrationOrigin?: { x: number; y: number } | null;
  celebrationIsGrand?: boolean;
  liveEffectOverrides?: StageLiveEffectOverrides;
  orbitalShowcaseTierFilter?: string | null;
  onBackToDashboard?: () => void;
}

function mapCanonicalToPhase(scene: CanonicalStageScene): PresentationPhase {
  switch (scene) {
    case 'WELCOME':
      return 'idle';
    case 'DRAW_PREPARATION':
    case 'READY':
      return 'intro';
    case 'COUNTDOWN':
      return 'countdown';
    case 'BOX_ANIMATION':
      return 'shuffle';
    case 'NUMBER_SELECTION':
    case 'BOX_REVEAL':
      return 'draw';
    case 'WINNER_REVEAL':
      return 'reveal';
    case 'WINNER_CONFIRMED':
      return 'confirm';
    case 'NEXT_DRAW':
      return 'next';
    case 'FINAL_CELEBRATION':
      return 'final';
    default:
      return 'idle';
  }
}

export const BcaStageDisplay: React.FC<BcaStageDisplayProps> = memo(({
  currentScene = 'WELCOME',
  activePrize = null,
  prizes: externalPrizes,
  poolSize: initialPoolSize = 0,
  countdown: initialCountdown = 3,
  drawNumber,
  totalDrawsForPrize,
  completedDrawsForPrize,
  sampleBibs: externalSampleBibs,
  winner = null,
  winners,
  allConfirmedWinners = [],
  animationSettings = DEFAULT_ANIMATION_SETTINGS,
  brandingSettings,
  isPreviewSimulation: _isPreviewSimulation = false,
  previewRunNonce = 0,
  overrideScale,
  isEmbeddedPreview = false,
  enableAudioPreview = false,
  isPaused = false,
  celebrationAction = null,
  celebrationNonce = 0,
  celebrationOrigin = null,
  celebrationIsGrand,
  liveEffectOverrides,
  orbitalShowcaseTierFilter = null,
}) => {
  const stageViewportRef = useRef<HTMLElement | null>(null);
  const [confettiRequest, setConfettiRequest] = useState<ConfettiBurstRequest | null>(null);
  const [confettiResetNonce, setConfettiResetNonce] = useState<number>(0);
  const confettiSeqRef = useRef<number>(1);
  const latestCelebrationOriginRef = useRef(celebrationOrigin);
  latestCelebrationOriginRef.current = celebrationOrigin;
  const latestCelebrationIsGrandRef = useRef(celebrationIsGrand);
  latestCelebrationIsGrandRef.current = celebrationIsGrand;
  const resolvedAnimSettings = useMemo(
    () => sanitizeAnimationSettings(animationSettings),
    [animationSettings]
  );
  const resolvedBranding = useMemo(
    () => sanitizeStageBranding(brandingSettings ?? resolvedAnimSettings),
    [brandingSettings, resolvedAnimSettings]
  );
  const windowScale = useStageScale(overrideScale !== undefined || isEmbeddedPreview);
  const scale = overrideScale !== undefined && overrideScale > 0 ? overrideScale : windowScale;
  const viewportExpansion = useViewportExpansion(
    scale,
    overrideScale !== undefined || isEmbeddedPreview
  );
  const idle = useIdle(2500, isEmbeddedPreview);
  const [activeWelcomeSlide, setActiveWelcomeSlide] = useState<WelcomeSlideId>('brand-welcome');
  const [finalEntranceNonce, setFinalEntranceNonce] = useState<number>(0);
  const lastBcaCelebrationNonceRef = useRef<number>(0);

  const [dbPrizes, setDbPrizes] = useState<Prize[]>([]);
  const prizes = useMemo(
    () =>
      externalPrizes && externalPrizes.length > 0
        ? externalPrizes.filter((p) => p.status !== 'archived')
        : dbPrizes,
    [externalPrizes, dbPrizes]
  );
  const [stageConfirmedWinners, setStageConfirmedWinners] = useState<DrawRecord[] | null>(null);
  const [totalRunners, setTotalRunners] = useState<number>(0);
  const [dbSampleBibs, setDbSampleBibs] = useState<string[]>([]);
  const [dbDrawSettings, setDbDrawSettings] = useState<Partial<DrawSettings> | null>(null);
  const [localStageMuted, setLocalStageMuted] = useState<boolean>(false);
  const [autoplayBlocked, setAutoplayBlocked] = useState<boolean>(false);
  const isStageAudioActive = !isEmbeddedPreview || enableAudioPreview;
  const [connectivity, setConnectivity] = useState<ConnectivitySnapshot>({
    status: 'connecting',
    serverUrl: '',
    lastError: null,
    lastSuccessAt: null,
    lastLatencyMs: null,
  });
  const frozenActiveDrawPrizeRef = useRef<Prize | null>(null);

  useEffect(() => {
    return subscribeConnectivity(setConnectivity);
  }, []);

  // Ensure dedicated Tauri stage window is borderless and fullscreen on mount
  useEffect(() => {
    if (!isTauriEnvironment()) return;
    import('@tauri-apps/api/webviewWindow')
      .then(async ({ getCurrentWebviewWindow }) => {
        const currentWin = getCurrentWebviewWindow();
        if (currentWin && currentWin.label === 'stage') {
          await currentWin.setDecorations(false).catch(() => {});
          await currentWin.setFullscreen(true).catch(() => {});
        }
      })
      .catch(() => {});
  }, []);

  const refreshAuthoritativePrizes = useCallback(
    async (revision?: number, fallbackPrizes?: Prize[]) => {
      if (isEmbeddedPreview && externalPrizes) return;
      try {
        const dbList = await StorageService.getActiveShowcasePrizes();
        const activePrizes = dbList.filter((p) => p.status !== 'archived');
        setDbPrizes(activePrizes);
        if (!isEmbeddedPreview) {
          stageSync.acknowledgePrizesRevision(revision, activePrizes.length);
          realtimeClient.send('prizes.ack', { revision, activeCount: activePrizes.length });
        }
      } catch {
        if (fallbackPrizes) {
          const activeFallback = fallbackPrizes.filter((p) => p.status !== 'archived');
          setDbPrizes(activeFallback);
          if (!isEmbeddedPreview) {
            stageSync.acknowledgePrizesRevision(revision, activeFallback.length);
            realtimeClient.send('prizes.ack', { revision, activeCount: activeFallback.length });
          }
        }
      }
    },
    [isEmbeddedPreview, externalPrizes]
  );

  // Load real prizes and public runner/winner data from Central Server
  const loadStageFeed = useCallback(async () => {
    if (isEmbeddedPreview && externalPrizes) return;
    try {
      const [prizeRows, publicData, drawCfg] = await Promise.all([
        getAuthToken() ? StorageService.getPrizes() : StorageService.getActiveShowcasePrizes(),
        StorageService.getStagePublicData(),
        StorageService.getSettings().catch(() => null),
      ]);
      if (drawCfg) {
        setDbDrawSettings(drawCfg);
      }
      const activePrizes = prizeRows.filter((p) => p.status !== 'archived');
      setDbPrizes(activePrizes);
      if (!isEmbeddedPreview) {
        stageSync.acknowledgePrizesRevision(stageSync.getPrizesRevision(), activePrizes.length);
        realtimeClient.send('prizes.ack', {
          revision: stageSync.getPrizesRevision(),
          activeCount: activePrizes.length,
        });
      }
      setStageConfirmedWinners(
        (publicData.confirmed_winners ?? []).filter((d) => d.draw_status === 'confirmed')
      );
      setTotalRunners(publicData.eligible_pool_count);
      if (publicData.sample_bibs.length > 0) {
        setDbSampleBibs(publicData.sample_bibs.slice(0, 36));
      }
    } catch {
      // Offline / server temporarily unreachable
    }
  }, [isEmbeddedPreview, externalPrizes]);

  useEffect(() => {
    if (isEmbeddedPreview && externalPrizes) return;
    if (
      currentScene === 'WELCOME' ||
      currentScene === 'DRAW_PREPARATION' ||
      currentScene === 'READY' ||
      currentScene === 'WINNER_CONFIRMED' ||
      currentScene === 'FINAL_CELEBRATION'
    ) {
      void loadStageFeed();
    }
  }, [currentScene, loadStageFeed, isEmbeddedPreview, externalPrizes]);

  // Subscribe to real-time CRM mutations (`prizes:updated` & central WebSocket events)
  useEffect(() => {
    if (isEmbeddedPreview && externalPrizes) return undefined;
    const unsubPrizes = stageSync.subscribePrizes((event) => {
      void refreshAuthoritativePrizes(event.revision, event.prizes);
    });
    const unsubWsPrizes = realtimeClient.subscribe<{ prizes?: Prize[] }>('prize.updated', (env) => {
      void refreshAuthoritativePrizes(env.revision, env.data?.prizes);
      void loadStageFeed();
    });
    const unsubWsOverview = realtimeClient.subscribeMany(
      [
        'winner.created',
        'winner.confirmed',
        'winner.invalidated',
        'winner.called',
        'winner.skipped',
        'draw.completed',
        'receipt.created',
        'receipt.issued',
        'receipt.handed_over',
        'participant.updated',
        '__reconnected__',
      ],
      () => {
        void loadStageFeed();
      }
    );

    const onStorageChange = (e: StorageEvent) => {
      if (e.key === 'gbd_sim_prizes') {
        void refreshAuthoritativePrizes(stageSync.getPrizesRevision());
      } else if (e.key === 'gbd_sim_draws' || e.key === 'gbd_sim_participants') {
        void loadStageFeed();
      }
    };
    window.addEventListener('storage', onStorageChange);

    return () => {
      unsubPrizes();
      unsubWsPrizes();
      unsubWsOverview();
      window.removeEventListener('storage', onStorageChange);
    };
  }, [refreshAuthoritativePrizes, loadStageFeed, isEmbeddedPreview, externalPrizes]);

  const canonicalScene = useMemo<CanonicalStageScene>(
    () => normalizeStageScene(currentScene),
    [currentScene]
  );

  const phase = useMemo<PresentationPhase>(
    () => mapCanonicalToPhase(canonicalScene),
    [canonicalScene]
  );

  const isDrawRolling =
    canonicalScene === 'COUNTDOWN' ||
    canonicalScene === 'BOX_ANIMATION' ||
    canonicalScene === 'NUMBER_SELECTION' ||
    canonicalScene === 'BOX_REVEAL';

  const currentPrize = useMemo<Prize>(() => {
    // Active draw protection: freeze prize snapshot while a draw is actively rolling
    if (isDrawRolling && frozenActiveDrawPrizeRef.current) {
      return frozenActiveDrawPrizeRef.current;
    }

    let resolved: Prize;
    if (activePrize) {
      // Reconcile with latest database metadata when not rolling
      const liveMatch = prizes.find((p) => p.id === activePrize.id);
      resolved = liveMatch || activePrize;
    } else if (prizes.length > 0) {
      const remaining = prizes.find((p) => p.remaining_quantity > 0);
      resolved = remaining || prizes[0];
    } else {
      resolved = {
        id: 'default-grand',
        name: 'Brand-New Electric Car',
        description: 'The pinnacle podium award presented by BCA × CitraLand Marathon 2026.',
        prize_tier: 'grand',
        quantity: 1,
        remaining_quantity: 1,
        display_order: 0,
        created_at: '2026-01-01T00:00:00.000Z',
      };
    }

    if (isDrawRolling) {
      frozenActiveDrawPrizeRef.current = resolved;
    } else {
      frozenActiveDrawPrizeRef.current = null;
    }
    return resolved;
  }, [activePrize, prizes, isDrawRolling]);

  const tierIndex = useMemo(() => {
    if (prizes.length === 0) return 0;
    const idx = prizes.findIndex((p) => p.id === currentPrize.id);
    return idx >= 0 ? idx : 0;
  }, [prizes, currentPrize]);

  const totalWinnersCount = useMemo(() => {
    if (prizes.length === 0) return 14;
    return prizes.reduce((acc, p) => acc + p.quantity, 0);
  }, [prizes]);

  const effectiveTotalDraws = Math.max(1, totalDrawsForPrize || currentPrize.quantity);
  const effectiveCompleted =
    completedDrawsForPrize !== undefined
      ? completedDrawsForPrize
      : Math.max(0, currentPrize.quantity - currentPrize.remaining_quantity);
  const effectiveDrawNumber =
    drawNumber !== undefined
      ? drawNumber
      : canonicalScene === 'WINNER_CONFIRMED'
      ? Math.max(1, effectiveCompleted)
      : Math.min(effectiveTotalDraws, effectiveCompleted + 1);

  const effectivePoolSize = initialPoolSize > 0 ? initialPoolSize : totalRunners;
  const effectiveSampleBibs =
    externalSampleBibs && externalSampleBibs.length > 0
      ? externalSampleBibs
      : dbSampleBibs;

  // Keep GrandDrawMachine continuously mounted across all box states so the box never unmounts!
  const topLevelViewKey =
    canonicalScene === 'WELCOME'
      ? 'welcome'
      : canonicalScene === 'FINAL_CELEBRATION'
      ? 'final'
      : 'grand-draw-machine';

  const isGrand = currentPrize.prize_tier === 'grand';
  const effectiveConfirmedWinners = stageConfirmedWinners ?? allConfirmedWinners;
  const isBrandWelcomeActive =
    topLevelViewKey === 'welcome' &&
    (activeWelcomeSlide === 'brand-welcome' ||
      activeWelcomeSlide === 'orbital-prize-showcase' ||
      activeWelcomeSlide === 'prize-winner-overview' ||
      activeWelcomeSlide === 'prizes');
  const isPrizePreviewActive = canonicalScene === 'DRAW_PREPARATION';
  const isLiveDrawBrandActive = topLevelViewKey === 'grand-draw-machine';
  const isRevealBrandActive =
    isLiveDrawBrandActive &&
    (canonicalScene === 'BOX_REVEAL' ||
      canonicalScene === 'NUMBER_SELECTION' ||
      canonicalScene === 'WINNER_REVEAL' ||
      canonicalScene === 'WINNER_CONFIRMED');
  const isFinalCeremonyActive = topLevelViewKey === 'final';
  const isOfficialBrandThemeActive =
    isBrandWelcomeActive || isPrizePreviewActive || isLiveDrawBrandActive;

  const resolvedGpSettings = useMemo(
    () => resolveGrandPrizeExperienceSettings(resolvedAnimSettings),
    [resolvedAnimSettings]
  );

  const resolvedAudioState = useMemo(
    () =>
      resolveStageAudioState({
        liveEffectOverrides,
        animationSettings: resolvedAnimSettings,
        drawSettings: dbDrawSettings,
        localStageMuted,
      }),
    [liveEffectOverrides, resolvedAnimSettings, dbDrawSettings, localStageMuted]
  );
  const resolvedAudioStateRef = useRef(resolvedAudioState);
  resolvedAudioStateRef.current = resolvedAudioState;

  useEffect(() => {
    if (!isStageAudioActive) return undefined;
    soundEngine.primeContext();
    const unsubAutoplay = soundEngine.subscribeAutoplayBlocked(setAutoplayBlocked);
    return () => {
      unsubAutoplay();
      soundEngine.stopAllLoops(false);
    };
  }, [isStageAudioActive]);

  useEffect(() => {
    if (!isStageAudioActive) return;
    syncStageAudioMix(resolvedAudioState, isPaused);
  }, [isStageAudioActive, resolvedAudioState, isPaused]);

  useEffect(() => {
    if (isEmbeddedPreview) return undefined;
    const onStageAudioKey = (e: KeyboardEvent) => {
      if (e.key === 'm' || e.key === 'M') {
        void soundEngine.unlock();
        setLocalStageMuted((prev) => !prev);
      }
    };
    window.addEventListener('keydown', onStageAudioKey);
    return () => window.removeEventListener('keydown', onStageAudioKey);
  }, [isEmbeddedPreview]);

  const handleStageAudioCue = useCallback(
    (cue: StageAudioCueName, meta?: StageAudioCueMeta) => {
      if (!isStageAudioActive) return;
      dispatchStageAudioCue(cue, meta, resolvedAudioStateRef.current);
    },
    [isStageAudioActive]
  );

  const handleTriggerConfetti = useCallback(
    (opts: { isGrand: boolean; originX?: number | null; originY?: number | null }) => {
      handleStageAudioCue('confetti_pop', { isGrand: opts.isGrand });
      confettiSeqRef.current += 1;
      setConfettiRequest({
        nonce: confettiSeqRef.current,
        isGrand: opts.isGrand,
        originX: opts.originX ?? null,
        originY: opts.originY ?? null,
        gpSettings: resolvedGpSettings,
      });
    },
    [resolvedGpSettings, handleStageAudioCue]
  );

  const handleResetConfetti = useCallback(() => {
    setConfettiResetNonce((prev) => prev + 1);
  }, []);

  // Reset active celebration particles & stop looping audio cues when transitioning into a fresh reset/prep/draw start
  const prevCanonicalSceneRef = useRef<CanonicalStageScene>(canonicalScene);
  useEffect(() => {
    const prevScene = prevCanonicalSceneRef.current;
    prevCanonicalSceneRef.current = canonicalScene;
    if (prevScene !== canonicalScene) {
      if (
        canonicalScene === 'WELCOME' ||
        canonicalScene === 'DRAW_PREPARATION' ||
        canonicalScene === 'READY' ||
        canonicalScene === 'FINAL_CELEBRATION'
      ) {
        soundEngine.stopAllLoops(false);
      }
      if (
        canonicalScene === 'WELCOME' ||
        canonicalScene === 'DRAW_PREPARATION' ||
        canonicalScene === 'BOX_ANIMATION'
      ) {
        handleResetConfetti();
      }
    }
  }, [canonicalScene, handleResetConfetti]);

  // Countdown tick cue on COUNTDOWN scene ticks
  useEffect(() => {
    if (!isStageAudioActive) return;
    if (canonicalScene === 'COUNTDOWN' && initialCountdown > 0) {
      handleStageAudioCue('countdown', {
        countdownNumber: initialCountdown,
        isGrand,
      });
    }
  }, [isStageAudioActive, canonicalScene, initialCountdown, isGrand, handleStageAudioCue]);

  // Listen to fallback dispatch events when rendered on real projector window
  useEffect(() => {
    if (isEmbeddedPreview) return undefined;
    return subscribeConfettiEvents((payload) => {
      confettiSeqRef.current += 1;
      setConfettiRequest({
        nonce: confettiSeqRef.current,
        isGrand: payload.isGrand,
        originX: payload.originX ?? null,
        originY: payload.originY ?? null,
        gpSettings: payload.gpSettings ?? resolvedGpSettings,
      });
    });
  }, [isEmbeddedPreview, resolvedGpSettings]);

  // Handle celebration overlay triggers cleanly across Welcome / Final Ceremony without remounting or restarting timelines
  useEffect(() => {
    if (!celebrationAction || !celebrationNonce) return;
    if (celebrationNonce === lastBcaCelebrationNonceRef.current) return;
    lastBcaCelebrationNonceRef.current = celebrationNonce;

    if (celebrationAction === 'final-ceremony-entrance') {
      setFinalEntranceNonce(celebrationNonce);
      return;
    }

    if (topLevelViewKey !== 'grand-draw-machine') {
      if (celebrationAction === 'confetti' || celebrationAction === 'grand-celebration') {
        const useGrand =
          typeof latestCelebrationIsGrandRef.current === 'boolean'
            ? latestCelebrationIsGrandRef.current
            : celebrationAction === 'grand-celebration' || isGrand;
        handleTriggerConfetti({
          isGrand: useGrand,
          originX: latestCelebrationOriginRef.current?.x ?? null,
          originY: latestCelebrationOriginRef.current?.y ?? null,
        });
      } else if (celebrationAction === 'reset-celebration') {
        handleResetConfetti();
      }
    }
  }, [
    celebrationAction,
    celebrationNonce,
    topLevelViewKey,
    isGrand,
    handleTriggerConfetti,
    handleResetConfetti,
  ]);

  return (
    <EmbeddedPreviewContext.Provider value={isEmbeddedPreview}>
      <MotionConfig reducedMotion="never">
        <main
        ref={stageViewportRef}
        className={`stage-viewport ${isEmbeddedPreview ? 'is-embedded-preview' : ''} ${
          idle ? 'is-idle' : ''
        } ${isFinalCeremonyActive ? 'is-final-ceremony' : ''} ${
          isOfficialBrandThemeActive ? 'is-brand-welcome' : ''
        } ${isLiveDrawBrandActive ? 'is-brand-live-draw' : ''} ${
          isRevealBrandActive ? 'is-brand-reveal' : ''
        }`.trim()}
        data-testid="projector-stage-display"
        data-phase={phase}
        data-scene={canonicalScene}
      >
        <div
          className={`stage phase-${phase} has-stage-header ${isGrand ? 'is-grand' : ''} ${
            isFinalCeremonyActive ? 'is-final-ceremony' : ''
          } ${isBrandWelcomeActive ? 'is-brand-welcome-active' : ''} ${
            isPrizePreviewActive ? 'is-prize-preview-active' : ''
          } ${isLiveDrawBrandActive ? 'is-brand-live-draw-active' : ''} ${
            isRevealBrandActive ? 'is-brand-reveal-active' : ''
          }`.trim()}
          style={
            {
              '--stage-scale': scale,
              '--stage-extra-x': `${viewportExpansion.extraX}px`,
              '--stage-extra-y': `${viewportExpansion.extraY}px`,
              transform: `translate(-50%, -50%) scale(${scale})`,
            } as React.CSSProperties
          }
          data-testid="stage-canvas"
        >
          {!isFinalCeremonyActive ? (
            <Backdrop
              phase={canonicalScene}
              enableAtmosphericParticles={resolvedAnimSettings.enableAtmosphericParticles}
              renderingQuality={resolvedAnimSettings.renderingQuality}
            />
          ) : (
            <FinalCeremonyBackground
              enableAtmosphericParticles={resolvedAnimSettings.enableAtmosphericParticles}
              renderingQuality={resolvedAnimSettings.renderingQuality}
            />
          )}

          {!isFinalCeremonyActive ? (
            <StageHeader
              phase={phase}
              tierIndex={tierIndex}
              drawIndex={effectiveDrawNumber - 1}
              prizes={prizes}
              eventName="BCA × CitraLand"
              eventYear="2026"
            />
          ) : (
            <FinalCeremonyHeader eventName="MARATHON" eventYear="2026" />
          )}

          <div
            className="scene-area"
            data-testid="presentation-state"
            data-state={canonicalScene}
          >
            {!isFinalCeremonyActive ? (
              <AnimatePresence mode="wait">
                <motion.div
                  key={topLevelViewKey}
                  className="scene"
                  initial={{ opacity: 0 }}
                  animate={{ opacity: 1 }}
                  exit={{ opacity: 0 }}
                  transition={{
                    duration: Math.min(1.5, Math.max(0.18, resolvedAnimSettings.transitionDuration * 0.45)),
                    ease: 'easeOut',
                  }}
                >
                  {topLevelViewKey === 'welcome' && (
                    <WelcomeSlideshow
                      runnerCount={effectivePoolSize}
                      totalWinners={totalWinnersCount}
                      prizes={prizes}
                      confirmedWinners={effectiveConfirmedWinners}
                      preparedPrize={activePrize}
                      branding={resolvedBranding}
                      tagline={resolvedBranding.tagline}
                      showTagline={resolvedBranding.showTagline}
                      animationSettings={resolvedAnimSettings}
                      stageScale={scale}
                      activeScene={canonicalScene}
                      orbitalShowcaseTierFilter={orbitalShowcaseTierFilter}
                      onActiveSlideChange={setActiveWelcomeSlide}
                    />
                  )}

                  {topLevelViewKey === 'grand-draw-machine' && (
                    <GrandDrawMachine
                      scene={canonicalScene}
                      prize={currentPrize}
                      prizes={prizes}
                      confirmedDrawsCount={effectiveConfirmedWinners.length}
                      poolSize={effectivePoolSize}
                      countdown={initialCountdown}
                      drawNumber={effectiveDrawNumber}
                      totalDraws={effectiveTotalDraws}
                      completedDraws={effectiveCompleted}
                      winner={winner}
                      winners={winners}
                      sampleBibs={effectiveSampleBibs}
                      animationSettings={resolvedAnimSettings}
                      previewRunNonce={previewRunNonce}
                      isPaused={isPaused}
                      celebrationAction={celebrationAction}
                      celebrationNonce={celebrationNonce}
                      celebrationOrigin={celebrationOrigin}
                      celebrationIsGrand={celebrationIsGrand}
                      liveEffectOverrides={liveEffectOverrides}
                      onTriggerConfetti={handleTriggerConfetti}
                      onResetConfetti={handleResetConfetti}
                      onAudioCue={handleStageAudioCue}
                    />
                  )}
                </motion.div>
              </AnimatePresence>
            ) : (
              <motion.div
                key={finalEntranceNonce ? `final-${finalEntranceNonce}` : 'final-steady'}
                className="scene scene-final-entrance-frame"
                initial={{ opacity: 0 }}
                animate={{ opacity: 1 }}
                transition={{ duration: 0.32, ease: 'easeOut' }}
              >
                <FinalState
                  prizes={prizes}
                  allWinners={effectiveConfirmedWinners}
                />
              </motion.div>
            )}
          </div>

          <StageFooter
            remaining={effectivePoolSize}
            eventName="BCA × CITRALAND MARATHON"
            eventYear="2026"
          />

          {!isEmbeddedPreview &&
            autoplayBlocked &&
            resolvedAudioState.masterEnabled &&
            resolvedAudioState.sfxEnabled &&
            !resolvedAudioState.muted && (
              <button
                type="button"
                data-testid="stage-audio-unlock-hint"
                onClick={() => {
                  void soundEngine.unlock().then((ok) => {
                    if (ok) {
                      soundEngine.playClick();
                    }
                  });
                }}
                style={{
                  position: 'fixed',
                  bottom: '16px',
                  left: '16px',
                  zIndex: 60,
                  padding: '8px 14px',
                  borderRadius: '9999px',
                  background: 'rgba(7, 27, 50, 0.88)',
                  border: '1px solid rgba(245, 185, 66, 0.55)',
                  color: '#fde68a',
                  fontSize: '12px',
                  fontWeight: 700,
                  letterSpacing: '0.02em',
                  backdropFilter: 'blur(8px)',
                  cursor: 'pointer',
                }}
              >
                🔊 Click anywhere on stage to enable audio
              </button>
            )}

          {connectivity.status === 'offline' && (
            <div
              className="fixed bottom-3 right-4 z-50 px-3 py-1 rounded-full bg-red-950/85 border border-red-400/50 text-red-100 text-xs font-medium tracking-wide backdrop-blur-sm"
              title={connectivity.lastError || 'Server Connection Lost'}
            >
              Server Disconnected — Reconnecting...
            </div>
          )}
        </div>

        <FullScreenConfettiLayer
          triggerRequest={confettiRequest}
          resetNonce={confettiResetNonce}
          isEmbeddedPreview={isEmbeddedPreview}
          isPaused={isPaused}
          containerRef={stageViewportRef}
        />
      </main>
    </MotionConfig>
    </EmbeddedPreviewContext.Provider>
  );
});

export default BcaStageDisplay;
