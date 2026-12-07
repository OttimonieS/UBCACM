import type {
  DrawOrchestratorState,
  DrawRecord,
  DrawShowTimelineStepId,
  DrawStatus,
  Prize,
  WinningCandidate,
} from '@/types';
import {
  isGrandPrizeExperienceActive,
  resolveDrawSchedule,
  resolveGrandPrizeExperienceSettings,
  sanitizeAnimationSettings,
} from '@/constants/animationSettings';
import { StorageService } from '@/services/storage';
import { stageSync } from '@/services/stageSync';

export type DrawShowStepStatus = 'completed' | 'active' | 'upcoming';

export interface DrawShowTimelineStep {
  id: DrawShowTimelineStepId;
  label: string;
  shortLabel: string;
  status: DrawShowStepStatus;
}

export interface DrawShowChecklistItem {
  id: DrawShowTimelineStepId;
  label: string;
  status: DrawShowStepStatus;
}

export interface DrawShowOrchestratorSnapshot {
  state: DrawOrchestratorState;
  activeStateBeforePause: DrawOrchestratorState | null;
  isRunning: boolean;
  isPaused: boolean;
  activePrize: Prize | null;
  drawNumber: number;
  drawMode: 'single' | 'multiple';
  multiDrawQuantity: number;
  winners: WinningCandidate[];
  records: DrawRecord[];
  elapsedMs: number;
  errorMessage: string | null;
  timelineSteps: DrawShowTimelineStep[];
  checklistItems: DrawShowChecklistItem[];
  startDrawButtonLabel: string;
  progressPercent: number;
}

const SHOW_TIMELINE_DEFINITION: Array<{
  id: DrawShowTimelineStepId;
  label: string;
  shortLabel: string;
}> = [
  { id: 'PREPARE', label: 'Prepare', shortLabel: 'Prepare' },
  { id: 'PRIZE_SHOWCASE', label: 'Prize Showcase', shortLabel: 'Showcase' },
  { id: 'BOX_ENTRANCE', label: 'Box Entrance', shortLabel: 'Box Drop' },
  { id: 'BOX_OPENING', label: 'Box Opening', shortLabel: 'Opening' },
  { id: 'NUMBER_ROLLING', label: 'Number Rolling', shortLabel: 'Rolling' },
  { id: 'WINNER_REVEAL', label: 'Winner Reveal', shortLabel: 'Reveal' },
  { id: 'CELEBRATION', label: 'Celebration', shortLabel: 'Celebrate' },
  { id: 'COMPLETED', label: 'Completed', shortLabel: 'Completed' },
];

export function recordToWinningCandidate(
  record: DrawRecord,
  totalBatchCount = 1
): WinningCandidate {
  return {
    drawId: record.id,
    bibNumber: record.bib_number_snapshot || record.bib_number || '000000',
    participantName: record.participant_name_snapshot || record.participant_name || 'Runner',
    category: record.category_snapshot || record.category || '10K',
    prizeName: record.prize_name,
    prizeTier: record.prize_tier,
    batchId: record.draw_batch_id,
    batchIndex: record.batch_index ?? 1,
    batchTotal: record.batch_total ?? totalBatchCount,
    drawStatus: record.draw_status,
  };
}

function resolveActiveStepIndex(
  state: DrawOrchestratorState,
  activeStateBeforePause: DrawOrchestratorState | null
): number {
  const effectiveState =
    state === 'PAUSED' && activeStateBeforePause ? activeStateBeforePause : state;
  switch (effectiveState) {
    case 'IDLE':
    case 'ERROR':
      return -1;
    case 'PREPARING':
    case 'PRIZE_PREVIEW':
      return 0; // PREPARE
    case 'PRIZE_SHOWCASE':
      return 1; // PRIZE_SHOWCASE
    case 'BOX_ENTRANCE':
    case 'BOX_IDLE':
      return 2; // BOX_ENTRANCE
    case 'BOX_OPENING':
      return 3; // BOX_OPENING
    case 'NUMBER_ROLLING':
      return 4; // NUMBER_ROLLING
    case 'WINNER_REVEAL':
      return 5; // WINNER_REVEAL
    case 'CELEBRATION':
      return 6; // CELEBRATION
    case 'WINNER_IDLE':
    case 'COMPLETED':
      return 7; // COMPLETED
    default:
      return -1;
  }
}

export function resolveStartDrawButtonLabel(
  state: DrawOrchestratorState,
  _activeStateBeforePause: DrawOrchestratorState | null
): string {
  if (state === 'PAUSED') {
    return 'Paused';
  }
  switch (state) {
    case 'PREPARING':
      return 'Preparing...';
    case 'PRIZE_SHOWCASE':
      return 'Starting...';
    case 'BOX_ENTRANCE':
    case 'BOX_IDLE':
    case 'BOX_OPENING':
    case 'NUMBER_ROLLING':
      return 'Drawing...';
    case 'WINNER_REVEAL':
      return 'Revealing...';
    case 'CELEBRATION':
      return 'Celebrating...';
    case 'WINNER_IDLE':
    case 'COMPLETED':
      return 'Completed';
    default:
      return 'Start Draw';
  }
}

class DrawShowOrchestratorService {
  private state: DrawOrchestratorState = 'IDLE';
  private activeStateBeforePause: DrawOrchestratorState | null = null;
  private isRunning = false;
  private isPaused = false;
  private activePrize: Prize | null = null;
  private drawNumber = 1;
  private drawMode: 'single' | 'multiple' = 'single';
  private multiDrawQuantity = 3;
  private winners: WinningCandidate[] = [];
  private records: DrawRecord[] = [];
  private errorMessage: string | null = null;

  private preparedAt = 0;
  private preparedPrizeId: string | null = null;

  private showStartedAt = 0;
  private accumulatedElapsedMs = 0;
  private lastResumeAt = 0;
  private elapsedTickerId: number | null = null;

  private currentRunId = 0;
  private activePhaseTimeoutId: number | null = null;
  private activePhaseResolve: (() => void) | null = null;
  private activePhaseStartedAt = 0;
  private activePhaseDurationMs = 0;
  private pausedRemainingPhaseMs: number | null = null;

  private listeners = new Set<(snap: DrawShowOrchestratorSnapshot) => void>();
  private elapsedListeners = new Set<(elapsedMs: number) => void>();

  private clearPhaseTimer() {
    if (this.activePhaseTimeoutId !== null && typeof window !== 'undefined') {
      window.clearTimeout(this.activePhaseTimeoutId);
    }
    this.activePhaseTimeoutId = null;
    this.activePhaseResolve = null;
    this.pausedRemainingPhaseMs = null;
  }

  private notifyElapsed() {
    if (this.elapsedListeners.size === 0) return;
    const ms = this.getCurrentElapsedMs();
    this.elapsedListeners.forEach((cb) => cb(ms));
  }

  private startElapsedTicker() {
    this.stopElapsedTicker();
    if (typeof window === 'undefined') return;
    this.elapsedTickerId = window.setInterval(() => {
      if (this.isRunning && !this.isPaused) {
        this.notifyElapsed();
      }
    }, 250);
  }

  private stopElapsedTicker() {
    if (this.elapsedTickerId !== null && typeof window !== 'undefined') {
      window.clearInterval(this.elapsedTickerId);
      this.elapsedTickerId = null;
    }
  }

  private getCurrentElapsedMs(): number {
    if (this.showStartedAt === 0) return 0;
    if (this.isRunning && !this.isPaused && this.lastResumeAt > 0) {
      return this.accumulatedElapsedMs + Math.max(0, Date.now() - this.lastResumeAt);
    }
    return this.accumulatedElapsedMs;
  }

  private waitPhaseDuration(durationMs: number, runId: number): Promise<boolean> {
    this.clearPhaseTimer();
    if (runId !== this.currentRunId) {
      return Promise.resolve(false);
    }

    const clampedMs = Math.max(80, Math.round(durationMs));
    this.activePhaseDurationMs = clampedMs;
    this.activePhaseStartedAt = Date.now();

    return new Promise<boolean>((resolve) => {
      this.activePhaseResolve = () => {
        this.activePhaseTimeoutId = null;
        this.activePhaseResolve = null;
        this.pausedRemainingPhaseMs = null;
        resolve(runId === this.currentRunId);
      };

      if (this.isPaused) {
        this.pausedRemainingPhaseMs = clampedMs;
        return;
      }

      if (typeof window !== 'undefined') {
        this.activePhaseTimeoutId = window.setTimeout(() => {
          if (this.activePhaseResolve) {
            this.activePhaseResolve();
          }
        }, clampedMs);
      } else {
        this.activePhaseResolve();
      }
    });
  }

  private setState(nextState: DrawOrchestratorState) {
    this.state = nextState;
    if (nextState !== 'PAUSED') {
      this.activeStateBeforePause = nextState;
    }
    this.notify();
  }

  private notify() {
    const snap = this.getSnapshot();
    this.listeners.forEach((cb) => cb(snap));
    this.notifyElapsed();
  }

  public getSnapshot(): DrawShowOrchestratorSnapshot {
    const activeIdx = resolveActiveStepIndex(this.state, this.activeStateBeforePause);
    const isCompletedState = this.state === 'COMPLETED' || this.state === 'WINNER_IDLE';

    const timelineSteps: DrawShowTimelineStep[] = SHOW_TIMELINE_DEFINITION.map((step, idx) => {
      let status: DrawShowStepStatus = 'upcoming';
      if (activeIdx >= 0) {
        if (isCompletedState || idx < activeIdx) {
          status = 'completed';
        } else if (idx === activeIdx) {
          status = 'active';
        }
      }
      return {
        ...step,
        status,
      };
    });

    const checklistItems: DrawShowChecklistItem[] = timelineSteps
      .filter((s) => s.id !== 'PREPARE')
      .map((s) => ({
        id: s.id,
        label: s.label,
        status: s.status,
      }));

    let progressPercent = 0;
    if (isCompletedState) {
      progressPercent = 100;
    } else if (activeIdx > 0) {
      progressPercent = Math.min(95, Math.round((activeIdx / (SHOW_TIMELINE_DEFINITION.length - 1)) * 100));
    } else if (activeIdx === 0) {
      progressPercent = 10;
    }

    return {
      state: this.state,
      activeStateBeforePause: this.activeStateBeforePause,
      isRunning: this.isRunning,
      isPaused: this.isPaused,
      activePrize: this.activePrize,
      drawNumber: this.drawNumber,
      drawMode: this.drawMode,
      multiDrawQuantity: this.multiDrawQuantity,
      winners: this.winners,
      records: this.records,
      elapsedMs: this.getCurrentElapsedMs(),
      errorMessage: this.errorMessage,
      timelineSteps,
      checklistItems,
      startDrawButtonLabel: resolveStartDrawButtonLabel(this.state, this.activeStateBeforePause),
      progressPercent,
    };
  }

  public subscribe(listener: (snap: DrawShowOrchestratorSnapshot) => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  public subscribeElapsed(listener: (elapsedMs: number) => void): () => void {
    this.elapsedListeners.add(listener);
    return () => {
      this.elapsedListeners.delete(listener);
    };
  }

  /**
   * Step 1: Prepare Draw (strictly visual preparation on stage — NEVER selects a winner)
   */
  public prepareDraw(params: {
    prize: Prize;
    poolSize: number;
    sampleBibs: string[];
    drawMode?: 'single' | 'multiple';
    multiDrawQuantity?: number;
  }): DrawShowOrchestratorSnapshot {
    const { prize, poolSize, sampleBibs, drawMode, multiDrawQuantity } = params;

    this.currentRunId += 1;
    this.clearPhaseTimer();
    this.stopElapsedTicker();

    this.isRunning = false;
    this.isPaused = false;
    this.errorMessage = null;
    this.activePrize = prize;
    if (drawMode) this.drawMode = drawMode;
    if (multiDrawQuantity) this.multiDrawQuantity = multiDrawQuantity;

    const completedCount = Math.max(0, prize.quantity - prize.remaining_quantity);
    this.drawNumber = Math.min(prize.quantity, completedCount + 1);
    this.showStartedAt = 0;
    this.accumulatedElapsedMs = 0;
    this.lastResumeAt = 0;

    this.setState('PREPARING');

    const animSnapshot = sanitizeAnimationSettings(stageSync.getAnimationSettings());
    const now = Date.now();
    this.preparedAt = now;
    this.preparedPrizeId = prize.id;

    stageSync.publish('DRAW_PREPARATION', {
      prize,
      upcomingPrize: prize,
      poolSize,
      countdown: 0,
      drawNumber: this.drawNumber,
      totalDrawsForPrize: prize.quantity,
      completedDrawsForPrize: completedCount,
      winner: null,
      winners: [],
      multiWinnersQueue: [],
      currentMultiWinnerIndex: 0,
      totalMultiWinners: 0,
      sampleBibs,
      animationSettingsSnapshot: animSnapshot,
      isPreviewSimulation: false,
      isPaused: false,
      celebrationAction: null,
      orchestratorState: 'PRIZE_PREVIEW',
      replayNonce: now,
    });

    this.setState('PRIZE_PREVIEW');
    return this.getSnapshot();
  }

  /**
   * Step 2: Start Automated Draw
   * - Selects random winner(s) ONCE
   * - Automatically executes all 7 presentation phases in sequence
   * - Automatically confirms winner(s) and triggers celebration
   */
  public async startAutomatedDraw(params: {
    prize: Prize;
    drawMode: 'single' | 'multiple';
    multiDrawQuantity: number;
    poolSize: number;
    sampleBibs: string[];
    onDataUpdated?: () => Promise<void> | void;
    onPhaseChange?: (state: DrawOrchestratorState, detail: string) => void;
  }): Promise<DrawRecord[]> {
    const {
      prize,
      drawMode,
      multiDrawQuantity,
      poolSize,
      sampleBibs,
      onDataUpdated,
      onPhaseChange,
    } = params;

    if (this.isRunning) {
      throw new Error('Automated draw show is already in progress.');
    }
    if (prize.remaining_quantity <= 0) {
      throw new Error(`"${prize.name}" has 0 remaining quantity.`);
    }
    if (poolSize <= 0) {
      throw new Error('No eligible participants remaining in pool.');
    }

    const runId = ++this.currentRunId;
    this.clearPhaseTimer();
    this.isRunning = true;
    this.isPaused = false;
    this.errorMessage = null;
    this.activePrize = prize;
    this.drawMode = drawMode;
    this.multiDrawQuantity = multiDrawQuantity;

    this.showStartedAt = Date.now();
    this.accumulatedElapsedMs = 0;
    this.lastResumeAt = Date.now();
    this.startElapsedTicker();

    const completedBefore = Math.max(0, prize.quantity - prize.remaining_quantity);
    this.drawNumber = Math.min(prize.quantity, completedBefore + 1);

    const effectiveQty =
      drawMode === 'multiple'
        ? Math.max(1, Math.min(multiDrawQuantity, prize.remaining_quantity, poolSize, 9))
        : 1;

    let drawnRecords: DrawRecord[] = [];
    try {
      // 1. Execute secure random winner selection ONCE
      if (effectiveQty > 1) {
        drawnRecords = await StorageService.executeMultiDraw(prize.id, effectiveQty);
      } else {
        const single = await StorageService.executeSecureDraw(prize.id);
        drawnRecords = [single];
      }

      if (runId !== this.currentRunId) return drawnRecords;

      this.records = drawnRecords;
      const candidates = drawnRecords.map((rec) =>
        recordToWinningCandidate(rec, drawnRecords.length)
      );
      this.winners = candidates;

      await onDataUpdated?.();

      // Now run the visual sequence up through WINNER_REVEAL (holding for MC call verification)
      await this.executePresentationPhases({
        runId,
        prize,
        candidates,
        recordsToAutoConfirm: drawnRecords,
        poolSize,
        sampleBibs,
        completedBefore,
        onDataUpdated,
        onPhaseChange,
        forceFullShowcase: false,
        autoCelebrate: false,
      });

      return drawnRecords;
    } catch (err) {
      const msg = err instanceof Error ? err.message : 'Automated draw failed';
      this.errorMessage = msg;
      this.isRunning = false;
      this.stopElapsedTicker();
      this.setState('ERROR');
      throw err;
    }
  }

  private async executePresentationPhases(params: {
    runId: number;
    prize: Prize;
    candidates: WinningCandidate[];
    recordsToAutoConfirm: DrawRecord[];
    poolSize: number;
    sampleBibs: string[];
    completedBefore: number;
    onDataUpdated?: () => Promise<void> | void;
    onPhaseChange?: (state: DrawOrchestratorState, detail: string) => void;
    forceFullShowcase: boolean;
    autoCelebrate?: boolean;
  }): Promise<void> {
    const {
      runId,
      prize,
      candidates,
      recordsToAutoConfirm,
      poolSize,
      sampleBibs,
      completedBefore,
      onDataUpdated,
      onPhaseChange,
      forceFullShowcase,
      autoCelebrate = true,
    } = params;

    const animSnapshot = sanitizeAnimationSettings(stageSync.getAnimationSettings());
    const grandActive = isGrandPrizeExperienceActive(prize, animSnapshot);
    const gpSettings = resolveGrandPrizeExperienceSettings(animSnapshot);
    const primary = candidates[0] || null;
    const sched = resolveDrawSchedule(animSnapshot, primary?.bibNumber.length ?? 6, grandActive);

    const drawNumber = Math.min(prize.quantity, completedBefore + 1);
    const currentStageScene = stageSync.getSnapshot().scene;
    const alreadyPreparedThisPrize =
      !forceFullShowcase &&
      currentStageScene === 'DRAW_PREPARATION' &&
      this.preparedPrizeId === prize.id &&
      this.preparedAt > 0;

    // Showcase duration: 1.32s entrance + configurable center hold + 1.18s exit (0s skips showcase)
    const configuredHoldSec =
      typeof animSnapshot.prizePreviewHoldDuration === 'number' &&
      Number.isFinite(animSnapshot.prizePreviewHoldDuration)
        ? Math.max(0, animSnapshot.prizePreviewHoldDuration)
        : 5.0;
    const holdSec = grandActive
      ? Math.max(0, Math.min(15, gpSettings.prizeRevealDuration ?? 4.5))
      : configuredHoldSec;
    const fullShowcaseMs =
      holdSec <= 0 ? 0 : Math.round((1.32 + holdSec + 1.18) * 1000);
    const fullBoxEntranceMs = 1280;
    const fullBoxIdleMs = 550;

    const elapsedSincePrepare = alreadyPreparedThisPrize
      ? Math.max(0, Date.now() - this.preparedAt)
      : 0;

    // =========================================================================
    // PHASE 1: PRIZE_SHOWCASE
    // =========================================================================
    this.setState('PRIZE_SHOWCASE');
    onPhaseChange?.('PRIZE_SHOWCASE', `Showcasing ${prize.name}`);

    if (!alreadyPreparedThisPrize) {
      const showcaseNonce = Date.now();
      this.preparedAt = showcaseNonce;
      this.preparedPrizeId = prize.id;
      stageSync.publish('DRAW_PREPARATION', {
        prize,
        upcomingPrize: prize,
        poolSize,
        countdown: 0,
        drawNumber,
        totalDrawsForPrize: prize.quantity,
        completedDrawsForPrize: completedBefore,
        winner: null,
        winners: [],
        multiWinnersQueue: [],
        currentMultiWinnerIndex: 0,
        totalMultiWinners: 0,
        sampleBibs,
        animationSettingsSnapshot: animSnapshot,
        isPreviewSimulation: false,
        isPaused: this.isPaused,
        celebrationAction: null,
        orchestratorState: 'PRIZE_SHOWCASE',
        replayNonce: showcaseNonce,
      });
    } else {
      stageSync.publish('DRAW_PREPARATION', {
        orchestratorState: 'PRIZE_SHOWCASE',
      });
    }

    const remainingShowcaseMs =
      fullShowcaseMs <= 0
        ? 0
        : alreadyPreparedThisPrize
        ? Math.max(450, fullShowcaseMs - elapsedSincePrepare)
        : fullShowcaseMs;

    if (remainingShowcaseMs > 0) {
      if (!(await this.waitPhaseDuration(remainingShowcaseMs, runId))) return;
    }

    // =========================================================================
    // PHASE 2: BOX_ENTRANCE & BOX_IDLE
    // =========================================================================
    this.setState('BOX_ENTRANCE');
    onPhaseChange?.('BOX_ENTRANCE', 'Prize box entrance & landing');
    stageSync.publish('DRAW_PREPARATION', {
      orchestratorState: 'BOX_ENTRANCE',
    });

    const elapsedAfterShowcase = alreadyPreparedThisPrize
      ? Math.max(0, Date.now() - this.preparedAt)
      : fullShowcaseMs;
    const remainingBoxEntranceMs = alreadyPreparedThisPrize
      ? Math.max(400, fullShowcaseMs + fullBoxEntranceMs - elapsedAfterShowcase)
      : fullBoxEntranceMs;

    if (!(await this.waitPhaseDuration(remainingBoxEntranceMs, runId))) return;

    this.setState('BOX_IDLE');
    stageSync.publish('DRAW_PREPARATION', {
      orchestratorState: 'BOX_IDLE',
    });
    const remainingBoxIdleMs = alreadyPreparedThisPrize ? 300 : fullBoxIdleMs;
    if (!(await this.waitPhaseDuration(remainingBoxIdleMs, runId))) return;

    // =========================================================================
    // PHASE 3: BOX_OPENING (BOX_ANIMATION gather/shake -> BOX_REVEAL lid open)
    // =========================================================================
    this.setState('BOX_OPENING');
    onPhaseChange?.('BOX_OPENING', 'Opening prize box');

    const openBoxAnimSnapshot = sanitizeAnimationSettings(stageSync.getAnimationSettings());

    const sharedBase = {
      prize,
      upcomingPrize: prize,
      poolSize,
      countdown: 0,
      drawNumber,
      totalDrawsForPrize: prize.quantity,
      completedDrawsForPrize: completedBefore,
      winner: primary,
      winners: candidates,
      multiWinnersQueue: candidates,
      currentMultiWinnerIndex: 0,
      totalMultiWinners: candidates.length,
      sampleBibs,
      animationSettingsSnapshot: openBoxAnimSnapshot,
      isPreviewSimulation: false,
      isPaused: this.isPaused,
      celebrationAction: null,
    };

    stageSync.publish('BOX_ANIMATION', {
      ...sharedBase,
      orchestratorState: 'BOX_OPENING',
    });

    const boxShakeMs = Math.max(1800, Math.round(sched.boxPhaseTotalSec * 1000));
    if (!(await this.waitPhaseDuration(boxShakeMs, runId))) return;

    stageSync.publish('BOX_REVEAL', {
      ...sharedBase,
      orchestratorState: 'BOX_OPENING',
    });

    const boxOpenLidMs = Math.max(800, Math.round(sched.boxOpeningSec * 1000));
    if (!(await this.waitPhaseDuration(boxOpenLidMs, runId))) return;

    // =========================================================================
    // PHASE 4: NUMBER_ROLLING (6-digit odometer rolling for 1 or N winners)
    // =========================================================================
    this.setState('NUMBER_ROLLING');
    onPhaseChange?.(
      'NUMBER_ROLLING',
      candidates.length > 1
        ? `Rolling ${candidates.length} winning numbers simultaneously`
        : 'Rolling 6-digit winning bib number'
    );

    stageSync.publish('NUMBER_SELECTION', {
      ...sharedBase,
      orchestratorState: 'NUMBER_ROLLING',
    });

    const multiStaggerExtraSec =
      candidates.length > 1 ? Math.min(candidates.length - 1, 8) * 0.14 : 0;
    const numberRollingMs = Math.max(
      2400,
      Math.round((sched.selectionPhaseTotalSec + multiStaggerExtraSec + 0.55) * 1000)
    );
    if (!(await this.waitPhaseDuration(numberRollingMs, runId))) return;

    // =========================================================================
    // PHASE 5: WINNER_REVEAL (Bib -> Challenge Badge -> Name -> Prize Won)
    // =========================================================================
    this.setState('WINNER_REVEAL');
    onPhaseChange?.(
      'WINNER_REVEAL',
      candidates.length > 1
        ? `Revealing ${candidates.length} winners`
        : `Revealing Winner #${primary?.bibNumber || ''}`
    );

    stageSync.publish('WINNER_REVEAL', {
      ...sharedBase,
      orchestratorState: 'WINNER_REVEAL',
    });

    const winnerRevealMs = grandActive ? 3400 : 2800;
    if (!(await this.waitPhaseDuration(winnerRevealMs, runId))) return;

    if (!autoCelebrate) {
      // Hold cleanly in WINNER_REVEAL so the MC can call the winner(s) and Operator clicks "Pemenang" or "Lewati"
      this.isRunning = false;
      this.accumulatedElapsedMs = this.getCurrentElapsedMs();
      this.lastResumeAt = 0;
      this.stopElapsedTicker();
      this.notify();
      onPhaseChange?.(
        'WINNER_REVEAL',
        'Menunggu pemanggilan MC — tekan "Pemenang" jika hadir atau "Lewati" jika tidak hadir'
      );
      return;
    }

    // =========================================================================
    // PHASE 6: CELEBRATION (Auto-confirm winners + Confetti & Light Waves)
    // =========================================================================
    this.setState('CELEBRATION');
    onPhaseChange?.(
      'CELEBRATION',
      grandActive ? 'Grand Prize Exclusive Celebration' : 'Winner Celebration'
    );

    // Auto-confirm any pending draw records in StorageService so no manual button click is required
    for (const rec of recordsToAutoConfirm) {
      if (rec.draw_status === 'pending_confirmation') {
        try {
          await StorageService.confirmWinner(rec.id);
          rec.draw_status = 'confirmed';
        } catch {
          // Continue celebration even if already confirmed
        }
      }
    }

    const confirmedCandidates: WinningCandidate[] = candidates.map((c) => ({
      ...c,
      drawStatus: 'confirmed' as DrawStatus,
    }));
    this.winners = confirmedCandidates;
    const completedAfter = Math.min(prize.quantity, completedBefore + confirmedCandidates.length);

    stageSync.publish('WINNER_CONFIRMED', {
      ...sharedBase,
      completedDrawsForPrize: completedAfter,
      winner: confirmedCandidates[0] || null,
      winners: confirmedCandidates,
      multiWinnersQueue: confirmedCandidates,
      orchestratorState: 'CELEBRATION',
    });

    await onDataUpdated?.();

    const celebrationMs = grandActive ? 3600 : 2600;
    if (!(await this.waitPhaseDuration(celebrationMs, runId))) return;

    // =========================================================================
    // PHASE 7: WINNER_IDLE -> COMPLETED
    // =========================================================================
    this.setState('WINNER_IDLE');
    stageSync.publish('WINNER_CONFIRMED', {
      ...sharedBase,
      completedDrawsForPrize: completedAfter,
      winner: confirmedCandidates[0] || null,
      winners: confirmedCandidates,
      multiWinnersQueue: confirmedCandidates,
      orchestratorState: 'WINNER_IDLE',
    });

    if (!(await this.waitPhaseDuration(450, runId))) return;

    this.isRunning = false;
    this.accumulatedElapsedMs = this.getCurrentElapsedMs();
    this.lastResumeAt = 0;
    this.stopElapsedTicker();

    stageSync.publish('WINNER_CONFIRMED', {
      ...sharedBase,
      completedDrawsForPrize: completedAfter,
      winner: confirmedCandidates[0] || null,
      winners: confirmedCandidates,
      multiWinnersQueue: confirmedCandidates,
      orchestratorState: 'COMPLETED',
    });

    this.setState('COMPLETED');
    onPhaseChange?.('COMPLETED', 'Draw presentation completed');
  }

  /**
   * Safety & Emergency Controls
   */
  public pause(): void {
    if (this.isPaused) return;
    this.isPaused = true;

    if (this.lastResumeAt > 0) {
      this.accumulatedElapsedMs += Math.max(0, Date.now() - this.lastResumeAt);
      this.lastResumeAt = 0;
    }

    if (this.activePhaseTimeoutId !== null && typeof window !== 'undefined') {
      window.clearTimeout(this.activePhaseTimeoutId);
      this.activePhaseTimeoutId = null;
      const elapsedPhase = Math.max(0, Date.now() - this.activePhaseStartedAt);
      this.pausedRemainingPhaseMs = Math.max(120, this.activePhaseDurationMs - elapsedPhase);
    }

    if (this.state !== 'PAUSED') {
      this.activeStateBeforePause = this.state;
    }
    this.state = 'PAUSED';
    stageSync.setAnimationPaused(true);
    this.notify();
  }

  public resume(): void {
    if (!this.isPaused) return;
    this.isPaused = false;
    if (this.isRunning) {
      this.lastResumeAt = Date.now();
    }

    if (this.activeStateBeforePause) {
      this.state = this.activeStateBeforePause;
    } else {
      this.state = this.isRunning ? 'NUMBER_ROLLING' : 'IDLE';
    }

    stageSync.setAnimationPaused(false);

    if (this.activePhaseResolve && this.pausedRemainingPhaseMs !== null && typeof window !== 'undefined') {
      const remaining = this.pausedRemainingPhaseMs;
      this.activePhaseDurationMs = remaining;
      this.activePhaseStartedAt = Date.now();
      this.pausedRemainingPhaseMs = null;
      this.activePhaseTimeoutId = window.setTimeout(() => {
        if (this.activePhaseResolve) {
          this.activePhaseResolve();
        }
      }, remaining);
    }

    this.notify();
  }

  public skipCurrentPhase(): void {
    if (this.isPaused) {
      this.resume();
    }
    if (this.activePhaseResolve) {
      const resolver = this.activePhaseResolve;
      this.clearPhaseTimer();
      resolver();
    }
  }

  public emergencyStop(): void {
    this.currentRunId += 1;
    this.clearPhaseTimer();
    this.stopElapsedTicker();
    this.isRunning = false;
    this.isPaused = false;
    this.errorMessage = null;
    this.winners = [];
    this.records = [];
    this.showStartedAt = 0;
    this.accumulatedElapsedMs = 0;
    this.lastResumeAt = 0;
    this.preparedAt = 0;
    this.preparedPrizeId = null;

    stageSync.publish('WELCOME', {
      winner: null,
      winners: [],
      multiWinnersQueue: [],
      currentMultiWinnerIndex: 0,
      totalMultiWinners: 0,
      isPreviewSimulation: false,
      isPaused: false,
      animationSettingsSnapshot: undefined,
      activeWelcomeSlide: undefined,
      slideshowManualNonce: undefined,
      celebrationAction: 'reset-celebration',
      celebrationNonce: Date.now(),
      orchestratorState: 'IDLE',
    });

    this.setState('IDLE');
  }

  public returnToStandby(): void {
    this.emergencyStop();
  }

  /**
   * Manual Override Controls (Advanced Section)
   * Strictly visual — re-runs animations using existing winner data without selecting a new winner
   */
  public replayPhase(
    phase:
      | 'PRIZE_SHOWCASE'
      | 'BOX_ENTRANCE'
      | 'BOX_OPENING'
      | 'NUMBER_ROLLING'
      | 'WINNER_REVEAL'
      | 'CELEBRATION',
    fallbackPrize?: Prize | null,
    fallbackWinners?: WinningCandidate[]
  ): void {
    const targetPrize = fallbackPrize || this.activePrize || stageSync.getSnapshot().prize;
    const targetWinners =
      fallbackWinners && fallbackWinners.length > 0 ? fallbackWinners : this.winners;

    this.currentRunId += 1;
    this.clearPhaseTimer();
    this.stopElapsedTicker();
    this.isRunning = false;
    this.isPaused = false;

    const now = Date.now();
    switch (phase) {
      case 'PRIZE_SHOWCASE': {
        this.setState('PRIZE_SHOWCASE');
        this.preparedAt = now;
        this.preparedPrizeId = targetPrize?.id || null;
        stageSync.triggerCelebrationAction('replay-prize-showcase', {
          scene: 'DRAW_PREPARATION',
          prize: targetPrize ?? null,
          upcomingPrize: targetPrize ?? null,
          orchestratorState: 'PRIZE_SHOWCASE',
          isPaused: false,
        });
        break;
      }
      case 'BOX_ENTRANCE': {
        this.setState('BOX_ENTRANCE');
        stageSync.triggerCelebrationAction('replay-box-entrance', {
          scene: 'DRAW_PREPARATION',
          prize: targetPrize ?? null,
          upcomingPrize: targetPrize ?? null,
          orchestratorState: 'BOX_ENTRANCE',
          isPaused: false,
        });
        break;
      }
      case 'BOX_OPENING': {
        this.setState('BOX_OPENING');
        const animSnap = sanitizeAnimationSettings(stageSync.getAnimationSettings());
        stageSync.triggerCelebrationAction('replay-box-opening', {
          scene: 'BOX_ANIMATION',
          prize: targetPrize ?? null,
          upcomingPrize: targetPrize ?? null,
          winner: targetWinners[0] || null,
          winners: targetWinners,
          multiWinnersQueue: targetWinners,
          totalMultiWinners: targetWinners.length,
          animationSettingsSnapshot: animSnap,
          orchestratorState: 'BOX_OPENING',
          isPaused: false,
        });
        if (typeof window !== 'undefined') {
          const runId = this.currentRunId;
          window.setTimeout(() => {
            if (this.currentRunId === runId) {
              stageSync.publish('BOX_REVEAL', {
                prize: targetPrize ?? null,
                upcomingPrize: targetPrize ?? null,
                winner: targetWinners[0] || null,
                winners: targetWinners,
                multiWinnersQueue: targetWinners,
                totalMultiWinners: targetWinners.length,
                orchestratorState: 'BOX_OPENING',
                isPaused: false,
              });
            }
          }, 1800);
        }
        break;
      }
      case 'NUMBER_ROLLING': {
        this.setState('NUMBER_ROLLING');
        stageSync.triggerCelebrationAction('replay-number', {
          scene: 'NUMBER_SELECTION',
          prize: targetPrize ?? null,
          upcomingPrize: targetPrize ?? null,
          winner: targetWinners[0] || null,
          winners: targetWinners,
          multiWinnersQueue: targetWinners,
          totalMultiWinners: targetWinners.length,
          orchestratorState: 'NUMBER_ROLLING',
          isPaused: false,
        });
        break;
      }
      case 'WINNER_REVEAL': {
        this.setState('WINNER_REVEAL');
        stageSync.triggerCelebrationAction('replay-reveal', {
          scene: 'WINNER_REVEAL',
          prize: targetPrize ?? null,
          upcomingPrize: targetPrize ?? null,
          winner: targetWinners[0] || null,
          winners: targetWinners,
          multiWinnersQueue: targetWinners,
          totalMultiWinners: targetWinners.length,
          orchestratorState: 'WINNER_REVEAL',
          isPaused: false,
        });
        break;
      }
      case 'CELEBRATION': {
        this.setState('CELEBRATION');
        const grandActive = targetPrize
          ? isGrandPrizeExperienceActive(targetPrize, stageSync.getAnimationSettings())
          : false;
        stageSync.triggerCelebrationAction(
          grandActive ? 'grand-celebration' : 'confetti',
          {
            scene:
              stageSync.getSnapshot().scene === 'WINNER_REVEAL' ||
              stageSync.getSnapshot().scene === 'WINNER_CONFIRMED'
                ? stageSync.getSnapshot().scene
                : 'WINNER_CONFIRMED',
            prize: targetPrize ?? null,
            upcomingPrize: targetPrize ?? null,
            winner: targetWinners[0] || null,
            winners: targetWinners,
            multiWinnersQueue: targetWinners,
            totalMultiWinners: targetWinners.length,
            orchestratorState: 'CELEBRATION',
            isPaused: false,
          }
        );
        break;
      }
    }
  }

  /**
   * Replays the full 7-phase presentation using existing winner(s) without selecting a new winner
   */
  public async restartCurrentPresentation(params: {
    prize: Prize;
    candidates: WinningCandidate[];
    poolSize: number;
    sampleBibs: string[];
    onPhaseChange?: (state: DrawOrchestratorState, detail: string) => void;
  }): Promise<void> {
    const { prize, candidates, poolSize, sampleBibs, onPhaseChange } = params;
    if (candidates.length === 0) return;

    const runId = ++this.currentRunId;
    this.clearPhaseTimer();
    this.isRunning = true;
    this.isPaused = false;
    this.errorMessage = null;
    this.activePrize = prize;
    this.winners = candidates;

    this.showStartedAt = Date.now();
    this.accumulatedElapsedMs = 0;
    this.lastResumeAt = Date.now();
    this.startElapsedTicker();

    const completedBefore = Math.max(0, prize.quantity - prize.remaining_quantity);

    await this.executePresentationPhases({
      runId,
      prize,
      candidates,
      recordsToAutoConfirm: [],
      poolSize,
      sampleBibs,
      completedBefore,
      onPhaseChange,
      forceFullShowcase: true,
      autoCelebrate: true,
    });
  }

  /**
   * Called from Control Room MC Verification when Operator clicks "Pemenang" (Present).
   * Confirms the present winner(s) in DB, shows the congratulatory Stage celebration ("SELAMAT!"),
   * triggers confetti/grand-celebration, and returns the stage cleanly to Standby (WELCOME).
   */
  public async confirmWinnersAndCelebrate(params: {
    prize: Prize;
    recordsToConfirm: DrawRecord[];
    poolSize: number;
    sampleBibs: string[];
    onDataUpdated?: () => Promise<void> | void;
    onPhaseChange?: (state: DrawOrchestratorState, detail: string) => void;
  }): Promise<void> {
    const { prize, recordsToConfirm, poolSize, sampleBibs, onDataUpdated, onPhaseChange } = params;
    const activeToConfirm = recordsToConfirm.filter(
      (r) => r.draw_status !== 'invalidated' && r.call_status !== 'skipped'
    );
    if (activeToConfirm.length === 0) return;

    const runId = ++this.currentRunId;
    this.clearPhaseTimer();
    this.isRunning = true;
    this.isPaused = false;
    this.errorMessage = null;
    this.activePrize = prize;
    if (this.showStartedAt === 0) {
      this.showStartedAt = Date.now();
      this.accumulatedElapsedMs = 0;
    }
    this.lastResumeAt = Date.now();
    this.startElapsedTicker();

    const animSnapshot = sanitizeAnimationSettings(stageSync.getAnimationSettings());
    const grandActive = isGrandPrizeExperienceActive(prize, animSnapshot);
    const completedBefore = Math.max(0, prize.quantity - prize.remaining_quantity);
    const drawNumber = Math.min(prize.quantity, completedBefore + 1);
    const openBoxAnimSnapshot = sanitizeAnimationSettings(stageSync.getAnimationSettings());

    // 1. Confirm winner presence & claim in backend database
    for (const rec of activeToConfirm) {
      if (rec.draw_status === 'pending_confirmation') {
        await StorageService.confirmWinner(rec.id);
        rec.draw_status = 'confirmed';
        rec.call_status = 'confirmed';
      } else if (rec.call_status !== 'confirmed') {
        await StorageService.updateWinnerCallStatus(
          rec.id,
          'confirmed',
          'Dikonfirmasi hadir saat pemanggilan MC di Control Room.'
        );
        rec.call_status = 'confirmed';
      }
    }

    const confirmedCandidates = activeToConfirm.map((rec) =>
      recordToWinningCandidate(rec, activeToConfirm.length)
    );
    this.records = activeToConfirm;
    this.winners = confirmedCandidates;
    const completedAfter = Math.min(prize.quantity, completedBefore + confirmedCandidates.length);

    this.setState('CELEBRATION');
    onPhaseChange?.(
      'CELEBRATION',
      grandActive ? 'Grand Prize Exclusive Celebration' : 'Selamat kepada Pemenang!'
    );

    const sharedBase = {
      prize,
      upcomingPrize: prize,
      poolSize,
      countdown: 0,
      drawNumber,
      totalDrawsForPrize: prize.quantity,
      completedDrawsForPrize: completedAfter,
      winner: confirmedCandidates[0] || null,
      winners: confirmedCandidates,
      multiWinnersQueue: confirmedCandidates,
      currentMultiWinnerIndex: 0,
      totalMultiWinners: confirmedCandidates.length,
      sampleBibs,
      animationSettingsSnapshot: openBoxAnimSnapshot,
      isPreviewSimulation: false,
      isPaused: this.isPaused,
      celebrationAction: grandActive ? ('grand-celebration' as const) : ('confetti' as const),
    };

    stageSync.publish('WINNER_CONFIRMED', {
      ...sharedBase,
      orchestratorState: 'CELEBRATION',
    });

    await onDataUpdated?.();

    const celebrationMs = grandActive ? 3600 : 2600;
    if (!(await this.waitPhaseDuration(celebrationMs, runId))) return;

    this.setState('WINNER_IDLE');
    stageSync.publish('WINNER_CONFIRMED', {
      ...sharedBase,
      orchestratorState: 'WINNER_IDLE',
    });

    if (!(await this.waitPhaseDuration(450, runId))) return;

    this.returnToStandby();
    onPhaseChange?.('IDLE', 'Pemenang terkonfirmasi — layar kembali ke Standby');
  }

  /**
   * Synchronizes Stage Screen after an Operator clicks "Lewati" (No-Show) in Control Room MC Verification.
   */
  public syncAfterWinnerSkipped(params: {
    prize: Prize;
    remainingRecords: DrawRecord[];
    poolSize: number;
    sampleBibs: string[];
  }): void {
    const { prize, remainingRecords, poolSize, sampleBibs } = params;
    const activeRecords = remainingRecords.filter(
      (r) => r.draw_status !== 'invalidated' && r.call_status !== 'skipped'
    );
    this.clearPhaseTimer();
    this.isRunning = false;
    this.isPaused = false;
    this.lastResumeAt = 0;
    this.stopElapsedTicker();

    if (activeRecords.length === 0) {
      this.returnToStandby();
      return;
    }

    const updatedCandidates = activeRecords.map((rec) =>
      recordToWinningCandidate(rec, activeRecords.length)
    );
    this.records = activeRecords;
    this.winners = updatedCandidates;
    const anyPending = activeRecords.some(
      (r) => r.draw_status === 'pending_confirmation' || r.call_status !== 'confirmed'
    );
    stageSync.publish(anyPending ? 'WINNER_REVEAL' : 'WINNER_CONFIRMED', {
      prize,
      upcomingPrize: prize,
      poolSize,
      winner: updatedCandidates[0] || null,
      winners: updatedCandidates,
      multiWinnersQueue: updatedCandidates,
      totalMultiWinners: updatedCandidates.length,
      sampleBibs,
      orchestratorState: anyPending ? 'WINNER_REVEAL' : 'COMPLETED',
      isPaused: false,
    });
    this.setState(anyPending ? 'WINNER_REVEAL' : 'COMPLETED');
  }
}

export const drawShowOrchestrator = new DrawShowOrchestratorService();
