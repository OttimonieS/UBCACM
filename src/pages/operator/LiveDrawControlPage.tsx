import React, { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import {
  Play,
  Eye,
  CheckCircle2,
  XCircle,
  ArrowLeft,
  ArrowRight,
  RotateCcw,
  ExternalLink,
  Award,
  AlertTriangle,
  RefreshCw,
  Box,
  Layers,
  Sparkles,
} from 'lucide-react';
import type {
  Prize,
  DrawRecord,
  DrawStatus,
  DrawSettings,
  CanonicalStageScene,
  WinningCandidate,
  OperatorRoute,
} from '@/types';
import { StorageService } from '@/services/storage';
import { realtimeClient } from '@/services/realtimeClient';
import { stageSync } from '@/services/stageSync';
import {
  isGrandPrizeExperienceActive,
  resolveDrawSchedule,
  sanitizeAnimationSettings,
} from '@/constants/animationSettings';
import { Button } from '@/components/common/Button';
import { ConfirmModal } from '@/components/common/ConfirmModal';
import { PrizeVisual } from '@/components/common/PrizeVisual';
import { formatPrizeTierLabel, usePrizeTiers } from '@/utils/prizeTierCatalog';

function toWinningCandidate(
  record: DrawRecord,
  fallbackBatchTotal?: number,
  overrideStatus?: DrawStatus
): WinningCandidate {
  return {
    drawId: record.id,
    bibNumber: record.bib_number_snapshot,
    participantName: record.participant_name_snapshot,
    category: record.category_snapshot,
    prizeName: record.prize_name,
    prizeTier: record.prize_tier,
    batchId: record.draw_batch_id,
    batchIndex: record.batch_index,
    batchTotal: record.batch_total ?? fallbackBatchTotal,
    drawStatus: overrideStatus ?? record.draw_status,
  };
}
import {
  Badge,
  EmptyState,
  FormField,
  Input,
  Panel,
  PanelHeader,
  Select,
} from '@/components/ui';

export interface LiveDrawControlPageProps {
  preparedPrize: Prize | null;
  currentStageScene: CanonicalStageScene;
  isProjectorConnected: boolean;
  drawMode?: 'single' | 'multiple';
  multiDrawQuantity?: number;
  onChangeDrawMode?: (mode: 'single' | 'multiple') => void;
  onChangeMultiDrawQuantity?: (qty: number) => void;
  onSelectPreparedPrize: (prize: Prize | null) => void;
  onLaunchStageWindow: () => void;
  onNavigate: (route: OperatorRoute) => void;
  onDataChanged?: () => void;
}

const SEQUENCE_STEPS: { id: CanonicalStageScene; label: string }[] = [
  { id: 'WELCOME', label: 'Welcome' },
  { id: 'READY', label: 'Box Ready' },
  { id: 'COUNTDOWN', label: 'Countdown' },
  { id: 'BOX_ANIMATION', label: 'Orbit & Converge' },
  { id: 'BOX_REVEAL', label: 'Vertical Box Open' },
  { id: 'NUMBER_SELECTION', label: '3-Card Reel & Digits' },
  { id: 'WINNER_REVEAL', label: 'Winner Revealed' },
  { id: 'WINNER_CONFIRMED', label: 'Confirmed' },
];

const INVALIDATION_REASONS = [
  'Winner absent from marathon venue',
  'Runner disqualified by race officials',
  'Identity / Bib verification mismatch',
  'Duplicate or ineligible registration',
];

export const LiveDrawControlPage: React.FC<LiveDrawControlPageProps> = ({
  preparedPrize,
  currentStageScene,
  isProjectorConnected,
  drawMode: externalDrawMode,
  multiDrawQuantity: externalMultiQuantity,
  onChangeDrawMode,
  onChangeMultiDrawQuantity,
  onSelectPreparedPrize,
  onLaunchStageWindow,
  onNavigate,
  onDataChanged,
}) => {
  const { tiers: prizeTiers } = usePrizeTiers();
  const [activePrize, setActivePrize] = useState<Prize | null>(preparedPrize);
  const [allPrizes, setAllPrizes] = useState<Prize[]>([]);
  const [orbitalTierFilterRaw, setOrbitalTierFilterRaw] = useState<string | null>(
    () => stageSync.getSnapshot().orbitalShowcaseTierFilter ?? null
  );
  const [eligiblePoolCount, setEligiblePoolCount] = useState<number>(0);
  const [sampleBibs, setSampleBibs] = useState<string[]>([]);
  const [settings, setSettings] = useState<DrawSettings | null>(null);
  const [recentPrizeDraws, setRecentPrizeDraws] = useState<DrawRecord[]>([]);

  // Active or recovered draw record
  const [pendingDraw, setPendingDraw] = useState<DrawRecord | null>(null);
  const [lastConfirmedDraw, setLastConfirmedDraw] = useState<DrawRecord | null>(null);
  const [lastConfirmedBatch, setLastConfirmedBatch] = useState<DrawRecord[]>([]);
  const [isRecoveredCrashDraw, setIsRecoveredCrashDraw] = useState(false);

  // Multi-Winner Draw Controls & Batch Queue (lifted to App when provided so Back / Edit preserves config)
  const [localDrawMode, setLocalDrawMode] = useState<'single' | 'multiple'>('single');
  const [localMultiDrawQuantity, setLocalMultiDrawQuantity] = useState<number>(2);
  const drawMode = externalDrawMode ?? localDrawMode;
  const setDrawMode = onChangeDrawMode ?? setLocalDrawMode;
  const multiDrawQuantity = externalMultiQuantity ?? localMultiDrawQuantity;
  const setMultiDrawQuantity = onChangeMultiDrawQuantity ?? setLocalMultiDrawQuantity;
  const [multiBatchQueue, setMultiBatchQueue] = useState<DrawRecord[]>([]);

  // Operation & lock state
  const [isBusy, setIsBusy] = useState(false);
  const [isAnimatingSequence, setIsAnimatingSequence] = useState(false);
  const [countdownDisplay, setCountdownDisplay] = useState<number>(0);
  const [errorBanner, setErrorBanner] = useState<string | null>(null);

  // Destructive confirmation modals
  const [isInvalidateModalOpen, setIsInvalidateModalOpen] = useState(false);
  const [invalidationReason, setInvalidationReason] = useState(INVALIDATION_REASONS[0]);
  const [customReason, setCustomReason] = useState('');
  const [isResetModalOpen, setIsResetModalOpen] = useState(false);

  // Active sequence timer handles for safe interruption / unmount cleanup
  const timersRef = useRef<number[]>([]);
  const activeWinnerRef = useRef<WinningCandidate | null>(null);
  const preparedPrizeRef = useRef<Prize | null>(preparedPrize);
  const activePrizeRef = useRef<Prize | null>(activePrize);
  const onSelectPreparedPrizeRef = useRef(onSelectPreparedPrize);
  const isAnimatingSequenceRef = useRef(isAnimatingSequence);
  const pendingDrawIdRef = useRef<string | null>(pendingDraw?.id ?? null);

  useEffect(() => {
    preparedPrizeRef.current = preparedPrize;
    activePrizeRef.current = activePrize;
    onSelectPreparedPrizeRef.current = onSelectPreparedPrize;
    isAnimatingSequenceRef.current = isAnimatingSequence;
    pendingDrawIdRef.current = pendingDraw?.id ?? null;
  }, [preparedPrize, activePrize, onSelectPreparedPrize, isAnimatingSequence, pendingDraw?.id]);

  const isSamePrizeSnapshot = (a: Prize | null, b: Prize | null): boolean => {
    if (a === b) return true;
    if (!a || !b) return false;
    return (
      a.id === b.id &&
      a.name === b.name &&
      a.prize_tier === b.prize_tier &&
      a.quantity === b.quantity &&
      a.remaining_quantity === b.remaining_quantity &&
      a.status === b.status &&
      a.display_order === b.display_order &&
      a.image_path === b.image_path
    );
  };

  const clearSequenceTimers = useCallback(() => {
    timersRef.current.forEach((id) => window.clearTimeout(id));
    timersRef.current = [];
    isAnimatingSequenceRef.current = false;
    setIsAnimatingSequence(false);
  }, []);

  useEffect(() => {
    return () => {
      timersRef.current.forEach((id) => window.clearTimeout(id));
      timersRef.current = [];
    };
  }, []);

  useEffect(() => {
    if (preparedPrize && !isSamePrizeSnapshot(activePrizeRef.current, preparedPrize)) {
      setActivePrize(preparedPrize);
    }
  }, [preparedPrize]);

  const refreshLiveTelemetry = useCallback(async () => {
    try {
      const [prizes, draws, cfg, eligibleList] = await Promise.all([
        StorageService.getPrizes(),
        StorageService.getDrawHistory(),
        StorageService.getSettings(),
        StorageService.getParticipants(undefined, undefined, 'eligible'),
      ]);

      setAllPrizes(prizes);
      setSettings(cfg);

      const confirmedIds = new Set(
        draws.filter((d) => d.draw_status === 'confirmed').map((d) => d.participant_id)
      );
      const validPool = cfg.allow_multiple_wins
        ? eligibleList
        : eligibleList.filter((p) => !confirmedIds.has(p.id));

      setEligiblePoolCount(validPool.length);

      // Extract up to 240 real participant bib numbers for authentic stage visual orbit sprites
      const bibs = validPool.slice(0, 240).map((p) => p.bib_number);
      setSampleBibs(bibs);

      // Crash / Interrupted Draw Recovery Check:
      // Look for any unconfirmed pending_confirmation draw (and sibling multi-draw batch) in persistent DB
      const unconfirmed = draws.find((d) => d.draw_status === 'pending_confirmation') || null;

      let resolvedPrize: Prize | null = null;
      if (unconfirmed) {
        resolvedPrize = prizes.find((p) => p.id === unconfirmed.prize_id) || null;
        const recoveredBatch = unconfirmed.draw_batch_id
          ? draws
              .filter(
                (d) =>
                  d.draw_status === 'pending_confirmation' &&
                  d.draw_batch_id === unconfirmed.draw_batch_id
              )
              .sort((a, b) => (a.batch_index ?? 0) - (b.batch_index ?? 0))
          : [];
        if (pendingDrawIdRef.current !== unconfirmed.id && !isAnimatingSequenceRef.current) {
          pendingDrawIdRef.current = unconfirmed.id;
          setIsRecoveredCrashDraw(true);
          setPendingDraw(unconfirmed);
          setMultiBatchQueue(recoveredBatch.length > 1 ? recoveredBatch : []);
        }
        activeWinnerRef.current = toWinningCandidate(
          unconfirmed,
          recoveredBatch.length > 1 ? recoveredBatch.length : unconfirmed.batch_total
        );
      } else if (!isAnimatingSequenceRef.current) {
        pendingDrawIdRef.current = null;
        setPendingDraw(null);
        setMultiBatchQueue([]);
        setIsRecoveredCrashDraw(false);
      }

      const currentPrepared = preparedPrizeRef.current;
      if (!resolvedPrize && currentPrepared) {
        resolvedPrize = prizes.find((p) => p.id === currentPrepared.id) || currentPrepared;
      }

      if (resolvedPrize) {
        if (!isSamePrizeSnapshot(activePrizeRef.current, resolvedPrize)) {
          setActivePrize(resolvedPrize);
        }
        if (!isSamePrizeSnapshot(preparedPrizeRef.current, resolvedPrize)) {
          onSelectPreparedPrizeRef.current(resolvedPrize);
        }
        setRecentPrizeDraws(
          draws.filter(
            (d) => d.prize_id === resolvedPrize!.id && d.draw_status === 'confirmed'
          )
        );
      } else {
        setRecentPrizeDraws([]);
      }
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : 'Failed to load live draw state');
    }
  }, []);

  useEffect(() => {
    Promise.resolve().then(() => refreshLiveTelemetry());
    const unsubAnim = stageSync.subscribeAnimationSettings((nextAnim) => {
      setSettings((prev) =>
        prev
          ? {
              ...prev,
              animation_duration_seconds: Math.round(
                resolveDrawSchedule(nextAnim).totalSequenceAfterCountdownSec
              ),
              animation_settings: nextAnim,
              animation_config_json: JSON.stringify(nextAnim),
            }
          : prev
      );
    });
    const unsubWs = realtimeClient.subscribeMany(
      [
        'winner.created',
        'winner.confirmed',
        'winner.invalidated',
        'winner.skipped',
        'prize.updated',
        'participant.updated',
        'settings.updated',
        '__reconnected__',
      ],
      (env) => {
        // Never trigger background telemetry state resets while draw animation is actively running
        if (
          isAnimatingSequenceRef.current &&
          (env.event === 'winner.created' || env.event === 'draw.completed')
        ) {
          return;
        }
        void refreshLiveTelemetry();
      }
    );
    return () => {
      unsubAnim();
      unsubWs();
    };
  }, [refreshLiveTelemetry]);

  // Computed progress metrics for the selected prize
  const totalQuantity = activePrize?.quantity ?? 0;
  const remainingWinners = activePrize?.remaining_quantity ?? 0;
  const completedWinners = Math.max(0, totalQuantity - remainingWinners);
  // Current 1-based draw index: e.g. if 0 completed out of 5 -> Draw 01 of 05
  // When WINNER_CONFIRMED is showing for the winner just confirmed, keep showing that draw number
  const currentDrawNumber =
    currentStageScene === 'WINNER_CONFIRMED' && lastConfirmedDraw
      ? Math.max(1, completedWinners)
      : Math.min(totalQuantity, completedWinners + 1);

  /**
   * Drives the deterministic stage animation state sequence for an ALREADY-SELECTED winner:
   * READY -> COUNTDOWN -> BOX_ANIMATION (Orbit & Convergence) -> BOX_REVEAL (Vertical Lid Lift)
   *       -> NUMBER_SELECTION (3-Card Vertical Reel & Progressive Digit Lock) -> WINNER_REVEAL
   */
  const runPresentationTimelineForWinner = useCallback(
    (
      prize: Prize,
      winnerCandidate: WinningCandidate,
      poolCount: number,
      drawIdx: number,
      completedCount: number,
      batchDraws?: DrawRecord[]
    ) => {
      clearSequenceTimers();
      isAnimatingSequenceRef.current = true;
      setIsAnimatingSequence(true);
      activeWinnerRef.current = winnerCandidate;

      const countdownSecs = Math.max(1, Math.min(10, settings?.countdown_seconds ?? 2));

      // Freeze an immutable animation settings snapshot for this draw so mid-draw CRM edits never warp an active draw!
      const animSnapshot = sanitizeAnimationSettings(
        settings?.animation_settings ?? stageSync.getAnimationSettings()
      );
      const isGrand = isGrandPrizeExperienceActive(prize, animSnapshot);
      const sched = resolveDrawSchedule(animSnapshot, winnerCandidate.bibNumber.length, isGrand);

      const boxRevealAtMs = Math.round(sched.tBoxRevealStartSec * 1000);
      const selectionAtMs = Math.round(sched.tSelectionStartSec * 1000);
      const winnerRevealAtMs = Math.round(sched.tWinnerRevealStartSec * 1000);

      const winnersList: WinningCandidate[] =
        batchDraws && batchDraws.length > 0
          ? batchDraws.map((rec) => toWinningCandidate(rec, batchDraws.length))
          : [winnerCandidate];

      const commonMeta = {
        prize,
        poolSize: poolCount,
        drawNumber: drawIdx,
        totalDrawsForPrize: prize.quantity,
        completedDrawsForPrize: completedCount,
        winner: winnerCandidate,
        winners: winnersList,
        multiWinnersQueue: winnersList,
        sampleBibs,
        animationSettingsSnapshot: animSnapshot,
        isPreviewSimulation: false,
      };

      // Step 1: Countdown ticks
      setCountdownDisplay(countdownSecs);
      stageSync.publish('COUNTDOWN', {
        ...commonMeta,
        countdown: countdownSecs,
      });

      for (let step = 1; step < countdownSecs; step++) {
        const remainingSec = countdownSecs - step;
        const tid = window.setTimeout(() => {
          setCountdownDisplay(remainingSec);
          stageSync.publish('COUNTDOWN', {
            ...commonMeta,
            countdown: remainingSec,
          });
        }, step * 1000);
        timersRef.current.push(tid);
      }

      const afterCountdownMs = countdownSecs * 1000;

      // Step 2: BOX_ANIMATION (Scene 01 Orbit + Scene 02 Convergence + Scene 03 Box Shake Anticipation)
      const tBoxAnim = window.setTimeout(() => {
        setCountdownDisplay(0);
        stageSync.publish('BOX_ANIMATION', {
          ...commonMeta,
          countdown: 0,
        });
      }, afterCountdownMs);
      timersRef.current.push(tBoxAnim);

      // Step 3: BOX_REVEAL (Scene 03 Vertical Gift Box Opening + Emerging 3-Card Slot)
      const tBoxReveal = window.setTimeout(() => {
        stageSync.publish('BOX_REVEAL', {
          ...commonMeta,
          countdown: 0,
        });
      }, afterCountdownMs + boxRevealAtMs);
      timersRef.current.push(tBoxReveal);

      // Step 4: NUMBER_SELECTION (Scene 04 Three-Card Vertical Reel + Scene 05 Progressive Digit Lock)
      const tNumSelect = window.setTimeout(() => {
        stageSync.publish('NUMBER_SELECTION', {
          ...commonMeta,
          countdown: 0,
        });
      }, afterCountdownMs + selectionAtMs);
      timersRef.current.push(tNumSelect);

      // Step 5: WINNER_REVEAL (Scene 06 Final Hero Winner Expansion, Spotlight & Gold Particles)
      const tWinnerReveal = window.setTimeout(() => {
        isAnimatingSequenceRef.current = false;
        setIsAnimatingSequence(false);
        stageSync.publish('WINNER_REVEAL', {
          ...commonMeta,
          countdown: 0,
        });
      }, afterCountdownMs + winnerRevealAtMs);
      timersRef.current.push(tWinnerReveal);
    },
    [clearSequenceTimers, sampleBibs, settings]
  );

  /**
   * ACTION: START DRAW
   * Selects & persists winner(s) via authoritative CSPRNG BEFORE animation begins.
   * Supports Single Draw (1 winner) and Multiple Draw (2, 3, 5... N winners).
   */
  const maxAllowedMultiDraw = Math.max(1, Math.min(activePrize?.remaining_quantity ?? 1, eligiblePoolCount));
  const effectiveMultiQuantity = Math.max(2, Math.min(multiDrawQuantity, maxAllowedMultiDraw));

  const handleStartDraw = async () => {
    if (!activePrize || isBusy || isAnimatingSequence || pendingDraw) return;
    setErrorBanner(null);

    if (activePrize.remaining_quantity <= 0) {
      setErrorBanner('This prize has no remaining winners to draw.');
      return;
    }
    if (eligiblePoolCount <= 0) {
      setErrorBanner('No eligible participants available for drawing.');
      return;
    }

    setIsBusy(true);
    try {
      setLastConfirmedDraw(null);
      setIsRecoveredCrashDraw(false);

      if (drawMode === 'multiple' && maxAllowedMultiDraw >= 2) {
        const qty = effectiveMultiQuantity;
        // 1. Authoritative backend CSPRNG multi-draw persisted atomically in one transaction
        const batchDraws = await StorageService.executeMultiDraw(activePrize.id, qty);
        setMultiBatchQueue(batchDraws);
        setLastConfirmedBatch([]);

        const firstDraw = batchDraws[0];
        pendingDrawIdRef.current = firstDraw.id;
        isAnimatingSequenceRef.current = true;
        setPendingDraw(firstDraw);

        const winnerCandidate = toWinningCandidate(firstDraw, batchDraws.length);

        const completedCount = Math.max(
          0,
          activePrize.quantity - activePrize.remaining_quantity
        );
        const drawIdx = Math.min(activePrize.quantity, completedCount + 1);

        // 2. Drive synchronized simultaneous grid presentation states for all N winners
        runPresentationTimelineForWinner(
          activePrize,
          winnerCandidate,
          firstDraw.candidate_pool_size,
          drawIdx,
          completedCount,
          batchDraws
        );
      } else {
        // Single draw
        setMultiBatchQueue([]);
        setLastConfirmedBatch([]);

        const drawRecord = await StorageService.executeSecureDraw(activePrize.id);
        pendingDrawIdRef.current = drawRecord.id;
        isAnimatingSequenceRef.current = true;
        setPendingDraw(drawRecord);

        const winnerCandidate: WinningCandidate = {
          drawId: drawRecord.id,
          bibNumber: drawRecord.bib_number_snapshot,
          participantName: drawRecord.participant_name_snapshot,
          category: drawRecord.category_snapshot,
          prizeName: drawRecord.prize_name,
          prizeTier: drawRecord.prize_tier,
          batchIndex: 1,
          batchTotal: 1,
        };

        const completedCount = Math.max(
          0,
          activePrize.quantity - activePrize.remaining_quantity
        );
        const drawIdx = Math.min(activePrize.quantity, completedCount + 1);

        runPresentationTimelineForWinner(
          activePrize,
          winnerCandidate,
          drawRecord.candidate_pool_size,
          drawIdx,
          completedCount
        );
      }
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : String(err));
    } finally {
      setIsBusy(false);
    }
  };

  /**
   * ACTION: REPLAY RECOVERED DRAW (Crash Recovery)
   * Replays the box animation for an already-persisted pending_confirmation winner without generating a new draw!
   */
  const handleReplayRecoveredWinner = () => {
    if (!activePrize || !pendingDraw || isBusy || isAnimatingSequence) return;
    setIsRecoveredCrashDraw(false);

    const activeBatch = multiBatchQueue.length > 1 ? multiBatchQueue : undefined;
    const winnerCandidate = toWinningCandidate(pendingDraw, activeBatch?.length);

    const completedCount = Math.max(
      0,
      activePrize.quantity - activePrize.remaining_quantity
    );
    const drawIdx = Math.min(activePrize.quantity, completedCount + 1);

    runPresentationTimelineForWinner(
      activePrize,
      winnerCandidate,
      pendingDraw.candidate_pool_size,
      drawIdx,
      completedCount,
      activeBatch
    );
  };

  /**
   * ACTION: REVEAL WINNER (Immediate lock to WINNER_REVEAL for current pending winner or batch)
   */
  const handleRevealWinnerNow = () => {
    if (!activePrize || !pendingDraw) return;
    clearSequenceTimers();
    isAnimatingSequenceRef.current = false;
    setIsAnimatingSequence(false);
    setIsRecoveredCrashDraw(false);

    const activeBatch = multiBatchQueue.length > 1 ? multiBatchQueue : [pendingDraw];
    const winnersList = activeBatch.map((rec) => toWinningCandidate(rec, activeBatch.length));
    const winnerCandidate = winnersList[0];

    const completedCount = Math.max(
      0,
      activePrize.quantity - activePrize.remaining_quantity
    );
    const drawIdx = Math.min(activePrize.quantity, completedCount + 1);

    stageSync.publish('WINNER_REVEAL', {
      prize: activePrize,
      poolSize: pendingDraw.candidate_pool_size,
      countdown: 0,
      drawNumber: drawIdx,
      totalDrawsForPrize: activePrize.quantity,
      completedDrawsForPrize: completedCount,
      winner: winnerCandidate,
      winners: winnersList,
      multiWinnersQueue: winnersList,
      sampleBibs,
    });
  };

  /**
   * ACTION: CONFIRM WINNER (Single or Full Multi-Draw Batch)
   */
  const handleConfirmWinner = async () => {
    if (!pendingDraw || !activePrize || isBusy) return;
    setIsBusy(true);
    setErrorBanner(null);

    try {
      clearSequenceTimers();
      isAnimatingSequenceRef.current = false;
      setIsAnimatingSequence(false);

      const activeBatch = multiBatchQueue.length > 1 ? multiBatchQueue : [pendingDraw];
      const confirmedAtIso = new Date().toISOString();
      const confirmedRecords: DrawRecord[] = [];

      for (const rec of activeBatch) {
        if (rec.draw_status === 'pending_confirmation') {
          await StorageService.confirmWinner(rec.id);
        }
        confirmedRecords.push({
          ...rec,
          draw_status: 'confirmed',
          confirmed_at: confirmedAtIso,
        });
      }

      const confirmedCount = confirmedRecords.length;
      const updatedRemaining = Math.max(0, activePrize.remaining_quantity - confirmedCount);
      const updatedPrize: Prize = {
        ...activePrize,
        remaining_quantity: updatedRemaining,
      };
      const updatedCompleted = Math.max(0, updatedPrize.quantity - updatedRemaining);

      const confirmedWinnersList = confirmedRecords.map((rec) =>
        toWinningCandidate(rec, confirmedCount, 'confirmed')
      );
      const primaryConfirmed = confirmedRecords[0];

      setPendingDraw(null);
      setMultiBatchQueue([]);
      setLastConfirmedDraw(primaryConfirmed);
      setLastConfirmedBatch(confirmedRecords.length > 1 ? confirmedRecords : []);
      setIsRecoveredCrashDraw(false);
      setActivePrize(updatedPrize);
      onSelectPreparedPrize(updatedPrize);

      await refreshLiveTelemetry();
      const latestPrizes = await StorageService.getPrizes();
      stageSync.publishPrizesUpdated(latestPrizes, 'winner-confirmed');
      onDataChanged?.();

      stageSync.publish('WINNER_CONFIRMED', {
        prize: updatedPrize,
        poolSize: Math.max(0, eligiblePoolCount - confirmedCount),
        countdown: 0,
        drawNumber: updatedCompleted,
        totalDrawsForPrize: updatedPrize.quantity,
        completedDrawsForPrize: updatedCompleted,
        winner: confirmedWinnersList[0],
        winners: confirmedWinnersList,
        multiWinnersQueue: confirmedWinnersList,
        sampleBibs,
      });
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : String(err));
    } finally {
      setIsBusy(false);
    }
  };

  /**
   * ACTION: INVALIDATE WINNER & RETURN TO CLOSED BOX READY STATE
   */
  const handleConfirmInvalidate = async () => {
    if (!pendingDraw || !activePrize || isBusy) return;
    const reasonText =
      invalidationReason === '__custom__'
        ? customReason.trim() || 'Invalidated by operator'
        : invalidationReason;

    setIsBusy(true);
    setErrorBanner(null);
    try {
      clearSequenceTimers();
      isAnimatingSequenceRef.current = false;
      setIsAnimatingSequence(false);

      const activeBatch = multiBatchQueue.length > 1 ? multiBatchQueue : [pendingDraw];
      for (const rec of activeBatch) {
        if (rec.draw_status === 'pending_confirmation') {
          await StorageService.invalidateWinner(rec.id, reasonText);
        }
      }

      setPendingDraw(null);
      setMultiBatchQueue([]);
      setLastConfirmedBatch([]);
      setIsRecoveredCrashDraw(false);
      setIsInvalidateModalOpen(false);

      await refreshLiveTelemetry();
      const latestPrizes = await StorageService.getPrizes();
      stageSync.publishPrizesUpdated(latestPrizes, 'winner-confirmed');
      onDataChanged?.();

      const completedCount = Math.max(
        0,
        activePrize.quantity - activePrize.remaining_quantity
      );

      stageSync.publish('READY', {
        prize: activePrize,
        poolSize: eligiblePoolCount,
        countdown: 0,
        drawNumber: Math.min(activePrize.quantity, completedCount + 1),
        totalDrawsForPrize: activePrize.quantity,
        completedDrawsForPrize: completedCount,
        winner: null,
        winners: [],
        multiWinnersQueue: [],
        sampleBibs,
      });
    } catch (err) {
      setErrorBanner(err instanceof Error ? err.message : String(err));
    } finally {
      setIsBusy(false);
    }
  };

  /**
   * ACTION: NEXT DRAW
   * Resets stage cleanly to the closed Grand Gift Box for Draw X+1 of Y, or navigates to Prize Selection if prize complete.
   */
  const handleNextDraw = () => {
    if (!activePrize || isBusy) return;
    clearSequenceTimers();
    setLastConfirmedDraw(null);
    setLastConfirmedBatch([]);
    setMultiBatchQueue([]);

    if (activePrize.remaining_quantity <= 0) {
      onNavigate('/operator/prizes');
      return;
    }

    const completedCount = Math.max(
      0,
      activePrize.quantity - activePrize.remaining_quantity
    );
    const nextDrawNum = Math.min(activePrize.quantity, completedCount + 1);

    stageSync.publish('NEXT_DRAW', {
      prize: activePrize,
      poolSize: eligiblePoolCount,
      countdown: 0,
      drawNumber: nextDrawNum,
      totalDrawsForPrize: activePrize.quantity,
      completedDrawsForPrize: completedCount,
      winner: null,
      winners: [],
      multiWinnersQueue: [],
      sampleBibs,
    });

    const transitionMs = Math.max(
      260,
      Math.round(
        sanitizeAnimationSettings(settings?.animation_settings).transitionDuration * 650
      )
    );

    const tid = window.setTimeout(() => {
      stageSync.publish('READY', {
        prize: activePrize,
        poolSize: eligiblePoolCount,
        countdown: 0,
        drawNumber: nextDrawNum,
        totalDrawsForPrize: activePrize.quantity,
        completedDrawsForPrize: completedCount,
        winner: null,
        sampleBibs,
        isPreviewSimulation: false,
      });
    }, transitionMs);
    timersRef.current.push(tid);
  };

  /**
   * ACTION: PREPARE / SYNC BOX ON STAGE (if stage is currently on WELCOME)
   */
  const handlePrepareBoxOnStage = (prizeToPrep: Prize) => {
    clearSequenceTimers();
    setActivePrize(prizeToPrep);
    onSelectPreparedPrize(prizeToPrep);
    setLastConfirmedDraw(null);

    const completedCount = Math.max(
      0,
      prizeToPrep.quantity - prizeToPrep.remaining_quantity
    );
    const nextDrawNum = Math.min(prizeToPrep.quantity, completedCount + 1);

    stageSync.publish('DRAW_PREPARATION', {
      prize: prizeToPrep,
      poolSize: eligiblePoolCount,
      countdown: 0,
      drawNumber: nextDrawNum,
      totalDrawsForPrize: prizeToPrep.quantity,
      completedDrawsForPrize: completedCount,
      winner: null,
      sampleBibs,
    });
  };

  /**
   * ACTION: RESET PRESENTATION (Destructive confirmation required)
   */
  const handleConfirmResetPresentation = () => {
    clearSequenceTimers();
    setIsResetModalOpen(false);
    setLastConfirmedDraw(null);
    stageSync.publish('WELCOME', {
      prize: activePrize,
      upcomingPrize: activePrize,
      poolSize: eligiblePoolCount,
      countdown: 0,
      winner: null,
      sampleBibs,
    });
  };

  useEffect(() => {
    const unsubStage = stageSync.subscribe((payload) => {
      setOrbitalTierFilterRaw(payload.orbitalShowcaseTierFilter ?? null);
    });
    return unsubStage;
  }, []);

  const activeShowcasePrizes = useMemo(
    () => allPrizes.filter((p) => p.status !== 'archived'),
    [allPrizes]
  );

  const orbitalShowcaseTierOptions = useMemo(() => {
    const countsByCode = new Map<string, number>();
    for (const p of activeShowcasePrizes) {
      const key = (p.prize_tier || '').trim().toLowerCase();
      if (!key) continue;
      countsByCode.set(key, (countsByCode.get(key) ?? 0) + 1);
    }

    const seen = new Set<string>();
    const options: Array<{ code: string; label: string; count: number }> = [];

    for (const tier of prizeTiers) {
      const normalized = tier.code.trim().toLowerCase();
      if (!normalized || seen.has(normalized)) continue;
      seen.add(normalized);
      options.push({
        code: tier.code,
        label: tier.label,
        count: countsByCode.get(normalized) ?? 0,
      });
    }

    for (const p of activeShowcasePrizes) {
      const rawCode = (p.prize_tier || '').trim();
      const normalized = rawCode.toLowerCase();
      if (!normalized || seen.has(normalized)) continue;
      seen.add(normalized);
      options.push({
        code: rawCode,
        label: formatPrizeTierLabel(rawCode),
        count: countsByCode.get(normalized) ?? 0,
      });
    }

    return options;
  }, [activeShowcasePrizes, prizeTiers]);

  const activeOrbitalTierFilter = useMemo(() => {
    const raw = (orbitalTierFilterRaw || '').trim();
    if (!raw || raw.toLowerCase() === 'all') return 'all';
    const matched = orbitalShowcaseTierOptions.find(
      (opt) => opt.code.trim().toLowerCase() === raw.toLowerCase()
    );
    return matched ? matched.code : raw;
  }, [orbitalTierFilterRaw, orbitalShowcaseTierOptions]);

  const activeOrbitalTierMeta = useMemo(() => {
    if (activeOrbitalTierFilter === 'all') {
      return {
        label: 'Semua Hadiah',
        count: activeShowcasePrizes.length,
        isFiltered: false,
      };
    }
    const matched = orbitalShowcaseTierOptions.find(
      (opt) => opt.code.trim().toLowerCase() === activeOrbitalTierFilter.trim().toLowerCase()
    );
    return {
      label: matched?.label ?? formatPrizeTierLabel(activeOrbitalTierFilter),
      count: matched?.count ?? 0,
      isFiltered: true,
    };
  }, [activeOrbitalTierFilter, activeShowcasePrizes.length, orbitalShowcaseTierOptions]);

  const handleChangeOrbitalShowcaseTier = useCallback((nextTierValue: string) => {
    const normalized = nextTierValue.trim();
    const isAll = !normalized || normalized.toLowerCase() === 'all';
    stageSync.setOrbitalShowcaseTierFilter(isAll ? null : normalized);
  }, []);

  const handleShowOrbitalShowcase = useCallback(() => {
    if (isAnimatingSequence || isBusy) return;
    clearSequenceTimers();
    const isAll =
      !activeOrbitalTierFilter || activeOrbitalTierFilter.toLowerCase() === 'all';
    stageSync.setOrbitalShowcaseTierFilter(isAll ? null : activeOrbitalTierFilter, {
      showOrbitalSlide: true,
    });
  }, [activeOrbitalTierFilter, clearSequenceTimers, isAnimatingSequence, isBusy]);

  // Determine valid operator actions for the current state
  const canStartDraw =
    Boolean(activePrize) &&
    !pendingDraw &&
    !isAnimatingSequence &&
    !isBusy &&
    remainingWinners > 0 &&
    eligiblePoolCount > 0 &&
    currentStageScene !== 'WINNER_CONFIRMED';

  const canRevealWinner =
    Boolean(pendingDraw) &&
    (isAnimatingSequence || currentStageScene !== 'WINNER_REVEAL');

  const canConfirmWinner =
    Boolean(pendingDraw) &&
    !isAnimatingSequence &&
    !isBusy &&
    (currentStageScene === 'WINNER_REVEAL' || isRecoveredCrashDraw);

  const canNextDraw =
    !pendingDraw &&
    !isAnimatingSequence &&
    currentStageScene === 'WINNER_CONFIRMED';

  return (
    <div className="space-y-3" data-testid="live-draw-control-page">
      {/* Compact Live Draw Telemetry & Stage Stepper */}
      <Panel className="p-3">
        <div className="flex flex-wrap items-center justify-between gap-2.5 pb-2.5 border-b border-[#1B3654]">
          <div className="flex flex-wrap items-center gap-2">
            <Badge
              tone={isProjectorConnected ? 'teal' : 'neutral'}
              dot
              data-testid="projector-connection-badge"
            >
              Projector: {isProjectorConnected ? 'Connected' : 'Standby'}
            </Badge>
            <div className="px-2 py-0.5 rounded bg-[#091D35] border border-[#1B3654] text-[11px] font-mono text-[#9BAFC2]">
              State: <strong className="text-[#F5F8FC]" data-testid="operator-stage-scene">{currentStageScene}</strong>
              {countdownDisplay > 0 && currentStageScene === 'COUNTDOWN' && (
                <span className="ml-1.5 text-[#F5B942]">({countdownDisplay}s)</span>
              )}
            </div>
            <div className="px-2 py-0.5 rounded bg-[#091D35] border border-[#1B3654] text-[11px] font-mono text-[#9BAFC2]">
              Eligible Pool: <strong className="text-[#20B8A0]">{eligiblePoolCount.toLocaleString()}</strong>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Button
              variant="secondary"
              size="xs"
              onClick={() => onNavigate('/operator/display')}
            >
              Display Settings
            </Button>
            <Button
              variant="secondary"
              size="xs"
              leftIcon={<ExternalLink className="w-3.5 h-3.5" />}
              onClick={onLaunchStageWindow}
              data-testid="launch-stage-btn"
            >
              Launch Stage
            </Button>
            <Button
              variant="destructive"
              size="xs"
              leftIcon={<RotateCcw className="w-3.5 h-3.5" />}
              disabled={currentStageScene === 'WELCOME' && !isAnimatingSequence}
              onClick={() => setIsResetModalOpen(true)}
              data-testid="reset-presentation-btn"
            >
              Reset Stage
            </Button>
          </div>
        </div>

        {/* Compact State Stepper */}
        <div className="pt-2.5 flex flex-wrap items-center gap-1">
          {SEQUENCE_STEPS.map((step, idx) => {
            const normalizedCurrent =
              currentStageScene === 'DRAW_PREPARATION' || currentStageScene === 'NEXT_DRAW'
                ? 'READY'
                : currentStageScene;
            const isActive = normalizedCurrent === step.id;
            return (
              <React.Fragment key={step.id}>
                <span
                  className={`px-2 py-0.5 rounded text-[10px] font-mono transition-colors ${
                    isActive
                      ? 'bg-[#20B8A0]/20 text-[#20B8A0] border border-[#20B8A0]/50 font-semibold'
                      : 'bg-[#091D35] text-[#7D95AD] border border-[#1B3654]'
                  }`}
                >
                  {step.label}
                </span>
                {idx < SEQUENCE_STEPS.length - 1 && (
                  <span className="text-[#3C5878] text-[10px]">→</span>
                )}
              </React.Fragment>
            );
          })}
        </div>
      </Panel>

      {/* 3D Orbital Prize Showcase — Filter Grouping Hadiah */}
      <Panel
        className={`p-3 ${
          activeOrbitalTierMeta.isFiltered
            ? 'border-[#38BDF8]/50 bg-[#071D38]'
            : ''
        }`}
        data-testid="live-draw-orbital-showcase-controls"
      >
        <div className="flex flex-wrap items-center justify-between gap-2.5">
          <div className="flex flex-wrap items-center gap-2">
            <Layers className="w-4 h-4 text-[#38BDF8] shrink-0" />
            <span className="text-xs font-semibold text-[#F5F8FC]">
              3D Orbital Prize Showcase
            </span>
            <Badge
              tone={
                activeOrbitalTierMeta.count === 0
                  ? 'gold'
                  : activeOrbitalTierMeta.isFiltered
                    ? 'blue'
                    : 'neutral'
              }
            >
              {activeOrbitalTierMeta.label} ({activeOrbitalTierMeta.count} Hadiah)
            </Badge>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <Select
              aria-label="Filter grup hadiah untuk 3D Orbital Showcase"
              data-testid="live-draw-orbital-tier-filter"
              value={activeOrbitalTierFilter}
              onChange={(e) => handleChangeOrbitalShowcaseTier(e.target.value)}
              className="w-56"
            >
              <option value="all">
                Semua Hadiah ({activeShowcasePrizes.length} Hadiah)
              </option>
              {orbitalShowcaseTierOptions.map((opt) => (
                <option key={opt.code} value={opt.code}>
                  {opt.label} ({opt.count} Hadiah)
                </option>
              ))}
            </Select>

            <Button
              variant="primary"
              size="xs"
              leftIcon={<Eye className="w-3.5 h-3.5" />}
              disabled={isAnimatingSequence || isBusy}
              onClick={handleShowOrbitalShowcase}
              data-testid="live-draw-show-orbital-showcase"
            >
              Tampilkan 3D Orbit
            </Button>

            {activeOrbitalTierMeta.isFiltered && (
              <Button
                variant="tertiary"
                size="xs"
                onClick={() => handleChangeOrbitalShowcaseTier('all')}
                data-testid="live-draw-reset-orbital-tier"
              >
                Semua
              </Button>
            )}
          </div>
        </div>
      </Panel>

      {/* Error Alert */}
      {errorBanner && (
        <div className="px-3 py-2 rounded-md bg-[#2B1014] border border-[#DC2626]/50 text-xs text-[#FCA5A5] flex items-center justify-between gap-3">
          <div className="flex items-center gap-2">
            <AlertTriangle className="w-4 h-4 flex-shrink-0" />
            <span>{errorBanner}</span>
          </div>
          <Button variant="tertiary" size="xs" onClick={() => setErrorBanner(null)}>
            Dismiss
          </Button>
        </div>
      )}

      {/* Crash / Interrupted Draw Recovery Banner */}
      {pendingDraw && isRecoveredCrashDraw && (
        <div
          className="p-3 rounded-lg bg-[#261D09] border border-[#F5B942]/50 flex flex-col md:flex-row md:items-center justify-between gap-3"
          data-testid="crash-recovery-banner"
        >
          <div className="space-y-0.5">
            <div className="flex items-center gap-1.5 text-xs font-semibold text-[#F5B942]">
              <AlertTriangle className="w-3.5 h-3.5" />
              <span>Unconfirmed Winner Recovered</span>
            </div>
            <p className="text-xs text-[#F5E6C4]">
              Bib <strong className="font-mono">{pendingDraw.bib_number_snapshot}</strong> (
              {pendingDraw.participant_name_snapshot}) was already selected for{' '}
              <strong>{pendingDraw.prize_name}</strong>. Replay animation or reveal immediately.
            </p>
          </div>
          <div className="flex items-center gap-2 flex-shrink-0">
            <Button
              variant="secondary"
              size="sm"
              leftIcon={<RefreshCw className="w-3.5 h-3.5" />}
              onClick={handleReplayRecoveredWinner}
            >
              Replay Box
            </Button>
            <Button
              variant="warning"
              size="sm"
              leftIcon={<Eye className="w-3.5 h-3.5" />}
              onClick={handleRevealWinnerNow}
            >
              Reveal Now
            </Button>
          </div>
        </div>
      )}

      {/* Empty State if No Prize Prepared Yet */}
      {!activePrize ? (
        <Panel>
          <EmptyState
            icon={<Award className="w-4 h-4 text-[#20B8A0]" />}
            title="No Prize Prepared for Stage"
            description="Choose a prize on Prize Selection and click PREPARE DRAW to display the Prize Preview on stage."
            action={
              <div className="flex flex-wrap items-center justify-center gap-2">
                <Button
                  variant="primary"
                  size="sm"
                  rightIcon={<ArrowRight className="w-3.5 h-3.5" />}
                  onClick={() => onNavigate('/operator/prize-selection')}
                >
                  Go to Prize Selection
                </Button>
                {allPrizes
                  .filter((p) => p.remaining_quantity > 0)
                  .slice(0, 2)
                  .map((p) => (
                    <Button
                      key={p.id}
                      variant="secondary"
                      size="sm"
                      onClick={() => handlePrepareBoxOnStage(p)}
                    >
                      Quick Prepare: {p.name}
                    </Button>
                  ))}
              </div>
            }
          />
        </Panel>
      ) : (
        <div className="grid grid-cols-1 lg:grid-cols-12 gap-4 items-start">
          {/* Left 5 Columns: Selected Prize Summary & Winner Log */}
          <Panel className="lg:col-span-5 overflow-hidden">
            <PanelHeader
              title="Selected Prize Summary"
              action={
                <Button
                  variant="tertiary"
                  size="xs"
                  leftIcon={<ArrowLeft className="w-3 h-3" />}
                  disabled={Boolean(pendingDraw) || isAnimatingSequence}
                  onClick={() => onNavigate('/operator/prize-selection')}
                >
                  Back / Edit Prize
                </Button>
              }
            />

            <div className="p-3.5 space-y-3">
              <div className="flex items-start gap-3">
                <div className="w-24 h-20 rounded-md overflow-hidden border border-[#1B3654] bg-[#071B32] flex-shrink-0">
                  <PrizeVisual prize={activePrize} className="w-full h-full border-0" iconSize={34} />
                </div>
                <div className="min-w-0 flex-1">
                  <Badge tone={activePrize.prize_tier === 'grand' ? 'gold' : 'blue'}>
                    {activePrize.prize_tier.toUpperCase()} TIER
                  </Badge>
                  <h2
                    className={`text-base font-bold mt-1 truncate ${
                      activePrize.prize_tier === 'grand' ? 'text-[#F5B942]' : 'text-[#F5F8FC]'
                    }`}
                    data-testid="active-prize-name"
                  >
                    {activePrize.name}
                  </h2>
                  <p className="text-[11px] text-[#9BAFC2] line-clamp-2 mt-0.5">
                    {activePrize.description}
                  </p>
                </div>
              </div>

              {/* Compact 4-Metric Bar */}
              <div className="grid grid-cols-4 gap-2 font-mono">
                <div className="p-2 rounded bg-[#091D35] border border-[#1B3654]">
                  <div className="text-[10px] text-[#9BAFC2]">Draw</div>
                  <div
                    className="text-sm font-bold text-[#F5F8FC]"
                    data-testid="draw-progress-counter"
                  >
                    {remainingWinners === 0 && currentStageScene !== 'WINNER_CONFIRMED'
                      ? 'DONE'
                      : `${String(currentDrawNumber).padStart(2, '0')}/${String(
                          totalQuantity
                        ).padStart(2, '0')}`}
                  </div>
                </div>
                <div className="p-2 rounded bg-[#091D35] border border-[#1B3654]">
                  <div className="text-[10px] text-[#9BAFC2]">Total</div>
                  <div className="text-sm font-bold text-[#F5F8FC]">{totalQuantity}</div>
                </div>
                <div className="p-2 rounded bg-[#091D35] border border-[#1B3654]">
                  <div className="text-[10px] text-[#9BAFC2]">Drawn</div>
                  <div className="text-sm font-bold text-[#9BAFC2]">{completedWinners}</div>
                </div>
                <div className="p-2 rounded bg-[#091D35] border border-[#1B3654]">
                  <div className="text-[10px] text-[#9BAFC2]">Left</div>
                  <div
                    className={`text-sm font-bold ${
                      remainingWinners > 0 ? 'text-[#20B8A0]' : 'text-[#6D859E]'
                    }`}
                  >
                    {remainingWinners}
                  </div>
                </div>
              </div>

              {recentPrizeDraws.length > 0 && (
                <div className="space-y-1.5 pt-1">
                  <div className="text-[11px] font-medium text-[#9BAFC2]">
                    Confirmed for {activePrize.name} ({recentPrizeDraws.length})
                  </div>
                  <div className="max-h-36 overflow-y-auto rounded bg-[#091D35] border border-[#1B3654] divide-y divide-[#142B47]">
                    {recentPrizeDraws.map((w, idx) => (
                      <div
                        key={w.id}
                        className="px-2.5 py-1.5 flex items-center justify-between text-xs"
                      >
                        <div className="flex items-center gap-2 min-w-0">
                          <span className="font-mono text-[10px] text-[#7D95AD]">
                            #{recentPrizeDraws.length - idx}
                          </span>
                          <span className="font-mono font-semibold text-[#F5F8FC] bg-[#071B32] px-1.5 py-0.5 rounded border border-[#1B3654]">
                            {w.bib_number_snapshot}
                          </span>
                          <span className="text-[#E2ECF7] truncate">
                            {w.participant_name_snapshot}
                          </span>
                        </div>
                        <span className="text-[10px] text-[#9BAFC2] flex-shrink-0 ml-2">
                          {w.category_snapshot}
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>
          </Panel>

          {/* Right 7 Columns: Primary Execution Command Deck */}
          <div className="lg:col-span-7 space-y-3">
            <Panel className="p-4 space-y-4">
              <div className="flex flex-wrap items-center justify-between gap-2 pb-3 border-b border-[#1B3654]">
                <div>
                  <h3 className="text-sm font-semibold text-[#F5F8FC]">Draw Execution Controls</h3>
                  <p className="text-xs text-[#9BAFC2] mt-0.5">
                    {currentStageScene === 'WELCOME'
                      ? 'Projector on Welcome. Open Prize Preview or start draw.'
                      : currentStageScene === 'DRAW_PREPARATION'
                      ? 'Prize Preview is displayed on projector. Review the prize, then click Start Draw or Back / Edit Prize.'
                      : isAnimatingSequence
                      ? 'Draw sequence running on projector…'
                      : pendingDraw
                      ? 'Winner selected. Verify runner presence and confirm or invalidate.'
                      : currentStageScene === 'WINNER_CONFIRMED'
                      ? 'Winner confirmed. Advance to Next Draw when ready.'
                      : 'Closed Grand Gift Box is staged and ready to draw.'}
                  </p>
                </div>

                {currentStageScene === 'WELCOME' && !pendingDraw && !isAnimatingSequence && (
                  <Button
                    variant="secondary"
                    size="sm"
                    leftIcon={<Eye className="w-3.5 h-3.5" />}
                    onClick={() => handlePrepareBoxOnStage(activePrize)}
                  >
                    Show Prize Preview
                  </Button>
                )}
              </div>

              {/* Active / Confirmed Winner Highlight Card */}
              {(pendingDraw || lastConfirmedDraw) && (() => {
                const displayBatch = pendingDraw
                  ? multiBatchQueue.length > 1
                    ? multiBatchQueue
                    : [pendingDraw]
                  : lastConfirmedBatch.length > 1
                  ? lastConfirmedBatch
                  : lastConfirmedDraw
                  ? [lastConfirmedDraw]
                  : [];
                const isBatchMulti = displayBatch.length > 1;
                const primaryRec = pendingDraw ?? lastConfirmedDraw;
                return (
                  <div
                    className={`p-3.5 rounded-md border ${
                      pendingDraw
                        ? 'bg-[#091D35] border-[#005BAC]'
                        : 'bg-[#082B20] border-[#20B8A0]/60'
                    }`}
                    data-testid="operator-winner-card"
                  >
                    <div className="flex items-center justify-between gap-2 mb-2">
                      <Badge
                        tone={
                          pendingDraw ? (isAnimatingSequence ? 'gold' : 'blue') : 'teal'
                        }
                      >
                        {pendingDraw
                          ? isAnimatingSequence
                            ? isBatchMulti
                              ? `${displayBatch.length} WINNERS SELECTED · ANIMATING`
                              : 'DRAW SELECTED · ANIMATING'
                            : isBatchMulti
                            ? `${displayBatch.length} WINNERS AWAITING CONFIRMATION`
                            : 'AWAITING CONFIRMATION'
                          : isBatchMulti
                          ? `${displayBatch.length} OFFICIAL CONFIRMED WINNERS`
                          : 'OFFICIAL CONFIRMED WINNER'}
                      </Badge>
                      <span className="font-mono text-[11px] text-[#9BAFC2]">
                        Pool:{' '}
                        {(primaryRec?.candidate_pool_size ?? 0).toLocaleString()}
                      </span>
                    </div>

                    {!isBatchMulti ? (
                      <div className="flex flex-wrap items-center justify-between gap-3">
                        <div>
                          <div className="text-[10px] uppercase tracking-wider text-[#9BAFC2]">
                            Winning Bib
                          </div>
                          <div
                            className="font-mono text-3xl font-extrabold tracking-wider text-[#F5B942]"
                            data-testid="operator-winning-bib"
                          >
                            {primaryRec?.bib_number_snapshot}
                          </div>
                        </div>

                        <div className="sm:text-right">
                          <div className="text-base font-bold text-[#F5F8FC]">
                            {primaryRec?.participant_name_snapshot}
                          </div>
                          <div className="text-xs text-[#9BAFC2]">
                            {primaryRec?.category_snapshot}
                          </div>
                        </div>
                      </div>
                    ) : (
                      <div className="space-y-2">
                        <div className="sr-only" data-testid="operator-winning-bib">
                          {primaryRec?.bib_number_snapshot}
                        </div>
                        <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-3 gap-2">
                          {displayBatch.map((rec, idx) => (
                            <div
                              key={rec.id || `${rec.bib_number_snapshot}-${idx}`}
                              className="px-2.5 py-2 rounded border border-[#1B3654] bg-[#07162A] flex items-center justify-between gap-2"
                            >
                              <div className="min-w-0">
                                <div className="font-mono text-sm font-extrabold text-[#F5B942]">
                                  #{rec.bib_number_snapshot}
                                </div>
                                <div className="text-xs font-semibold text-[#F5F8FC] truncate">
                                  {rec.participant_name_snapshot}
                                </div>
                              </div>
                              <Badge tone="blue">{rec.category_snapshot}</Badge>
                            </div>
                          ))}
                        </div>
                      </div>
                    )}
                  </div>
                );
              })()}

              {/* Draw Mode (Single vs Multiple) & Quantity Selector */}
              {!pendingDraw && currentStageScene !== 'WINNER_CONFIRMED' && remainingWinners > 0 && (
                <div className="p-3 rounded-md bg-[#091D35] border border-[#1B3654] space-y-2.5">
                  <div className="flex items-center justify-between">
                    <span className="text-xs font-semibold text-[#F5F8FC]">Draw Mode</span>
                    <span className="text-[11px] font-mono text-[#20B8A0]">
                      Max Batch: {maxAllowedMultiDraw}
                    </span>
                  </div>

                  <div className="grid grid-cols-2 gap-2">
                    <button
                      type="button"
                      onClick={() => setDrawMode('single')}
                      className={`h-8 px-3 rounded text-xs font-medium transition-colors border cursor-pointer ${
                        drawMode === 'single'
                          ? 'bg-[#005BAC] border-[#1976D2] text-[#F5F8FC]'
                          : 'bg-[#071B32] border-[#1B3654] text-[#9BAFC2] hover:text-[#F5F8FC]'
                      }`}
                    >
                      Single Draw (1 Winner)
                    </button>
                    <button
                      type="button"
                      disabled={maxAllowedMultiDraw < 2}
                      onClick={() => setDrawMode('multiple')}
                      className={`h-8 px-3 rounded text-xs font-medium transition-colors border ${
                        drawMode === 'multiple'
                          ? 'bg-[#007A53] border-[#20B8A0]/60 text-[#F5F8FC] cursor-pointer'
                          : maxAllowedMultiDraw < 2
                          ? 'opacity-40 cursor-not-allowed bg-[#071B32] border-[#1B3654] text-[#6D859E]'
                          : 'bg-[#071B32] border-[#1B3654] text-[#9BAFC2] hover:text-[#F5F8FC] cursor-pointer'
                      }`}
                    >
                      Multiple Draw (Batch)
                    </button>
                  </div>

                  {drawMode === 'multiple' && maxAllowedMultiDraw >= 2 && (
                    <div className="pt-2 border-t border-[#1B3654] space-y-2">
                      <div className="flex items-center justify-between text-xs">
                        <span className="text-[#9BAFC2]">Winner Quantity:</span>
                        <span className="font-mono font-bold text-[#F5B942]">
                          {effectiveMultiQuantity} Winners
                        </span>
                      </div>
                      <div className="flex flex-wrap items-center gap-1.5">
                        {[2, 3, 5, 10]
                          .filter((q) => q <= maxAllowedMultiDraw)
                          .map((q) => (
                            <Button
                              key={q}
                              type="button"
                              size="xs"
                              variant={effectiveMultiQuantity === q ? 'warning' : 'secondary'}
                              onClick={() => setMultiDrawQuantity(q)}
                            >
                              {q}
                            </Button>
                          ))}
                        <Button
                          type="button"
                          size="xs"
                          variant={
                            effectiveMultiQuantity === maxAllowedMultiDraw
                              ? 'warning'
                              : 'secondary'
                          }
                          onClick={() => setMultiDrawQuantity(maxAllowedMultiDraw)}
                        >
                          Max ({maxAllowedMultiDraw})
                        </Button>
                      </div>
                      <input
                        type="range"
                        min={2}
                        max={maxAllowedMultiDraw}
                        value={effectiveMultiQuantity}
                        onChange={(e) => setMultiDrawQuantity(parseInt(e.target.value, 10))}
                        className="w-full h-1.5 bg-[#071B32] rounded-full accent-[#20B8A0] cursor-pointer"
                      />
                    </div>
                  )}
                </div>
              )}

              {/* Simultaneous Multi-Draw Batch Indicator */}
              {multiBatchQueue.length > 1 && (
                <div className="p-2.5 rounded-md bg-[#092342] border border-[#005BAC]/60 flex items-center justify-between text-xs">
                  <div className="flex items-center gap-2">
                    <Badge tone="blue" dot>
                      Multi-Draw Grid ({multiBatchQueue.length} Winners)
                    </Badge>
                    <span className="text-[#E2ECF7]">
                      All {multiBatchQueue.length} Winner Cards Displayed Simultaneously on Stage
                    </span>
                  </div>
                </div>
              )}

              {/* Primary Draw Buttons */}
              {!pendingDraw && currentStageScene !== 'WINNER_CONFIRMED' && (
                <div className="flex flex-wrap items-center gap-2.5">
                  <Button
                    variant="secondary"
                    size="lg"
                    disabled={isBusy || isAnimatingSequence}
                    leftIcon={<ArrowLeft className="w-4 h-4" />}
                    onClick={() => onNavigate('/operator/prize-selection')}
                    data-testid="back-edit-prize-btn"
                  >
                    Back / Edit Prize
                  </Button>

                  <Button
                    variant="primary"
                    size="lg"
                    className="flex-1 min-w-[220px] font-semibold"
                    disabled={!canStartDraw}
                    isLoading={isBusy}
                    leftIcon={<Play className="w-4 h-4" />}
                    onClick={handleStartDraw}
                    data-testid="start-draw-btn"
                  >
                    {remainingWinners <= 0
                      ? 'ALL WINNERS DRAWN'
                      : drawMode === 'multiple' && maxAllowedMultiDraw >= 2
                      ? `START MULTI-DRAW (${effectiveMultiQuantity} WINNERS)`
                      : `START DRAW (${String(currentDrawNumber).padStart(2, '0')} OF ${String(
                          totalQuantity
                        ).padStart(2, '0')})`}
                  </Button>

                  {remainingWinners <= 0 && (
                    <Button
                      variant="secondary"
                      size="lg"
                      rightIcon={<ArrowRight className="w-4 h-4" />}
                      onClick={() => onNavigate('/operator/prize-selection')}
                    >
                      Select Next Prize
                    </Button>
                  )}
                </div>
              )}

              {pendingDraw && (
                <div className="flex flex-wrap items-center gap-2.5">
                  {canRevealWinner && (
                    <Button
                      variant="secondary"
                      size="lg"
                      className="flex-1 min-w-[180px]"
                      leftIcon={<Eye className="w-4 h-4" />}
                      onClick={handleRevealWinnerNow}
                      data-testid="reveal-winner-btn"
                    >
                      Reveal Immediately
                    </Button>
                  )}

                  <Button
                    variant="success"
                    size="lg"
                    className="flex-1 min-w-[200px] font-semibold"
                    disabled={!canConfirmWinner}
                    isLoading={isBusy}
                    leftIcon={<CheckCircle2 className="w-4 h-4" />}
                    onClick={handleConfirmWinner}
                    data-testid="confirm-winner-btn"
                  >
                    {multiBatchQueue.length > 1
                      ? `CONFIRM ALL ${multiBatchQueue.length} WINNERS`
                      : 'CONFIRM WINNER'}
                  </Button>

                  <Button
                    variant="destructive"
                    size="lg"
                    disabled={isAnimatingSequence || isBusy}
                    leftIcon={<XCircle className="w-4 h-4" />}
                    onClick={() => setIsInvalidateModalOpen(true)}
                    data-testid="invalidate-winner-btn"
                  >
                    Invalidate & Redraw
                  </Button>
                </div>
              )}

              {canNextDraw && (
                <div className="flex flex-wrap items-center gap-2.5">
                  {remainingWinners > 0 ? (
                    <Button
                      variant="primary"
                      size="lg"
                      className="flex-1 min-w-[220px] font-semibold"
                      rightIcon={<ArrowRight className="w-4 h-4" />}
                      onClick={handleNextDraw}
                      data-testid="next-draw-btn"
                    >
                      NEXT DRAW ({String(completedWinners + 1).padStart(2, '0')} OF{' '}
                      {String(totalQuantity).padStart(2, '0')})
                    </Button>
                  ) : (
                    <>
                      <Button
                        variant="primary"
                        size="lg"
                        className="flex-1 min-w-[220px] font-semibold"
                        rightIcon={<ArrowRight className="w-4 h-4" />}
                        onClick={() => onNavigate('/operator/prize-selection')}
                        data-testid="select-next-prize-btn"
                      >
                        Prize Complete · Select Next Prize
                      </Button>
                      <Button
                        variant="secondary"
                        size="lg"
                        leftIcon={<Sparkles className="w-4 h-4" />}
                        onClick={() =>
                          stageSync.publish('FINAL_CELEBRATION', {
                            prize: activePrize,
                            winner: null,
                          })
                        }
                      >
                        Final Ceremony Screen
                      </Button>
                    </>
                  )}
                </div>
              )}

              {/* Visual-Only Stage Box Actions */}
              <div className="pt-3 border-t border-[#1B3654] flex flex-wrap items-center gap-2">
                <span className="text-[11px] font-medium text-[#9BAFC2] mr-1">
                  Stage Box Check:
                </span>
                <Button
                  variant="secondary"
                  size="xs"
                  leftIcon={<Box className="w-3.5 h-3.5 text-[#F5B942]" />}
                  onClick={() => stageSync.triggerBoxOpening()}
                  data-testid="trigger-box-opening-btn"
                >
                  Trigger Box Opening
                </Button>
                <Button
                  variant="secondary"
                  size="xs"
                  leftIcon={<RefreshCw className="w-3.5 h-3.5 text-[#20B8A0]" />}
                  onClick={() => stageSync.resetGiftBox()}
                  data-testid="reset-gift-box-btn"
                >
                  Reset Gift Box
                </Button>
                <Button
                  variant="tertiary"
                  size="xs"
                  leftIcon={<Eye className="w-3.5 h-3.5 text-[#7CC4FA]" />}
                  onClick={() => stageSync.previewBoxOpening()}
                  data-testid="preview-opening-animation-btn"
                >
                  Preview Opening Animation
                </Button>
              </div>
            </Panel>
          </div>
        </div>
      )}

      {/* Invalidate Winner Confirmation Modal */}
      <ConfirmModal
        open={isInvalidateModalOpen}
        title="Invalidate Selected Winner?"
        description={
          pendingDraw
            ? `Invalidate Bib ${pendingDraw.bib_number_snapshot} (${pendingDraw.participant_name_snapshot})? Prize remaining quantity will NOT be decremented, and the stage returns to the closed Gift Box.`
            : ''
        }
        confirmLabel="Invalidate Winner"
        variant="destructive"
        isBusy={isBusy}
        onConfirm={handleConfirmInvalidate}
        onCancel={() => setIsInvalidateModalOpen(false)}
      >
        <div className="space-y-2 pt-1">
          <FormField label="Official Audit Reason">
            <Select
              value={invalidationReason}
              onChange={(e) => setInvalidationReason(e.target.value)}
            >
              {INVALIDATION_REASONS.map((r) => (
                <option key={r} value={r}>
                  {r}
                </option>
              ))}
              <option value="__custom__">Other reason...</option>
            </Select>
          </FormField>
          {invalidationReason === '__custom__' && (
            <Input
              type="text"
              placeholder="Specify invalidation reason..."
              value={customReason}
              onChange={(e) => setCustomReason(e.target.value)}
            />
          )}
        </div>
      </ConfirmModal>

      {/* Reset Presentation Confirmation Modal */}
      <ConfirmModal
        open={isResetModalOpen}
        title="Reset Stage Presentation?"
        description={
          pendingDraw
            ? `A selected winner (Bib ${pendingDraw.bib_number_snapshot}) is awaiting confirmation. Resetting returns the projector to Welcome while keeping this winner recoverable.`
            : 'Return the projector presentation to the idle Welcome screen?'
        }
        confirmLabel="Reset to Welcome"
        variant="destructive"
        onConfirm={handleConfirmResetPresentation}
        onCancel={() => setIsResetModalOpen(false)}
      />
    </div>
  );
};
